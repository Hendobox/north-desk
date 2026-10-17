-- A disconnected winner's own stake is paid back inside the payout. The 5% fee
-- stays on the opponent exposure only. retained_pc is 0 for new settlements.
--
-- Daily loss cap follows profiles.bot_tier and resets at midnight Africa/Lagos (WAT).
-- The stored responsible-gaming limit can be lower, never higher.
-- Tier 1: 200. Tier 2: 500. Tier 3: 2000. Tier 4: 10000. Tier 5: 50000.
--
-- Repeat disconnects, counted only after a bot covers a live staked seat and
-- plays at least one move while that player is still away:
--   1st in a rolling hour: log only
--   2nd different match within an hour: store a warning (not shown in the app yet)
--   3rd different match within an hour: lock staked play for 1 hour
--   4th after that lock expires: lock staked play for 6 hours
--   5th within 24 hours: lock staked play for 24 hours and flag disconnect_review
-- Fun mode is not locked. Brief returns before any bot move do not count.

alter table public.profiles
  add column if not exists stake_locked_until timestamptz,
  add column if not exists disconnect_lock_step smallint not null default 0 check (disconnect_lock_step between 0 and 5),
  add column if not exists disconnect_review boolean not null default false,
  add column if not exists disconnect_warning text;

alter table public.disconnect_events
  add column if not exists bot_moves integer not null default 0 check (bot_moves >= 0),
  add column if not exists counts_toward_policy boolean not null default false;

comment on column public.profiles.stake_locked_until is
  'Staked play is refused until this time. Fun mode stays open. The 2nd-disconnect warning lives in disconnect_warning and is not rendered in the client yet.';

create or replace function public.tier_loss_cap(p_tier smallint)
returns integer
language sql
immutable
as $$
  select case p_tier
    when 1 then 200
    when 2 then 500
    when 3 then 2000
    when 4 then 10000
    when 5 then 50000
    else 200
  end;
$$;

create or replace function public.wat_day_start()
returns timestamptz
language sql
stable
as $$
  select timezone('Africa/Lagos', date_trunc('day', timezone('Africa/Lagos', now())));
$$;

create or replace function public.effective_daily_loss_limit(p_user uuid)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_tier smallint;
  v_chosen integer;
  v_cap integer;
begin
  select bot_tier into v_tier from public.profiles where id = p_user;
  select daily_loss_limit_pc into v_chosen
    from public.responsible_gaming_settings
    where user_id = p_user;
  v_cap := public.tier_loss_cap(coalesce(v_tier, 1)::smallint);
  return least(coalesce(v_chosen, v_cap), v_cap);
end;
$$;

-- Net loss since midnight WAT: stakes placed, minus match payouts and stake refunds.
-- Spectator wins are excluded. Open search holds are added by the caller.
create or replace function public.net_daily_loss_pc(p_user uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select greatest(0, coalesce(sum(
    case
      when kind = 'stake' and status = 'complete' then amount_pc
      when kind = 'payout' and status = 'complete' and coalesce(note, '') not in ('Spectator win', 'Draw refund') then -amount_pc
      when kind = 'refund' and status = 'complete' and coalesce(note, '') <> 'Draw refund' then -amount_pc
      else 0
    end
  ), 0))::integer
  from public.wallet_transactions
  where user_id = p_user
    and created_at >= public.wat_day_start();
$$;

create or replace function public.lock_bot_tier()
returns trigger
language plpgsql
as $$
begin
  if auth.uid() is not null and coalesce(auth.role(), '') <> 'service_role' then
    if new.bot_tier is distinct from old.bot_tier
      or new.stake_locked_until is distinct from old.stake_locked_until
      or new.disconnect_lock_step is distinct from old.disconnect_lock_step
      or new.disconnect_review is distinct from old.disconnect_review
      or new.disconnect_warning is distinct from old.disconnect_warning then
      raise exception 'The game server sets the account tier and stake locks.';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.guard_loss_limit()
returns trigger
language plpgsql
as $$
declare
  v_tier smallint;
  v_cap integer;
begin
  select bot_tier into v_tier from public.profiles where id = new.user_id;
  v_cap := public.tier_loss_cap(coalesce(v_tier, 1)::smallint);
  if new.daily_loss_limit_pc > v_cap then
    raise exception 'A responsible-gaming limit can be lower than the tier cap, not higher.';
  end if;
  return new;
end;
$$;

drop trigger if exists responsible_gaming_guard_loss_limit on public.responsible_gaming_settings;
create trigger responsible_gaming_guard_loss_limit
  before insert or update on public.responsible_gaming_settings
  for each row execute function public.guard_loss_limit();

create or replace function public.assert_funds_player(p_user uuid, p_stake integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_declared boolean;
  v_location boolean;
  v_country text;
  v_excluded timestamptz;
  v_locked timestamptz;
  v_limit integer;
  v_lost integer;
  v_open integer;
  v_balance integer;
begin
  if p_stake is null or p_stake not in (10, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10000) then
    raise exception 'Choose one of the ten stake tiers.';
  end if;
  select stake_locked_until into v_locked from public.profiles where id = p_user;
  -- Locks are enforced here, when the stake is held. Fun mode does not call this.
  -- The 2nd disconnect in an hour only fills profiles.disconnect_warning.
  -- That warning is deliberately not shown in the app yet.
  if v_locked is not null and v_locked > now() then
    raise exception 'Staked play is locked until % WAT because of repeated disconnects. Fun mode is still open.',
      to_char(v_locked at time zone 'Africa/Lagos', 'YYYY-MM-DD HH24:MI');
  end if;
  select declared_legal_age, location_check_allowed, country_code
    into v_declared, v_location, v_country
    from public.age_verifications
    where user_id = p_user;
  if not found or not v_declared or not v_location or v_country is distinct from 'NG' then
    raise exception 'Funds play needs an age and location check.';
  end if;
  select self_excluded_until into v_excluded
    from public.responsible_gaming_settings
    where user_id = p_user;
  if v_excluded is not null and v_excluded > now() then
    raise exception 'Funds play is paused until self-exclusion ends.';
  end if;
  v_limit := public.effective_daily_loss_limit(p_user);
  v_lost := public.net_daily_loss_pc(p_user);
  select coalesce(sum(stake_pc), 0) into v_open
    from public.stake_holds
    where user_id = p_user and status = 'held';
  if v_lost + v_open + p_stake > v_limit then
    raise exception 'That stake is past the daily loss limit.';
  end if;
  select balance_pc into v_balance from public.wallets where user_id = p_user for update;
  if v_balance is null or v_balance < p_stake then
    raise exception 'The wallet does not have that stake.';
  end if;
end;
$$;

create or replace function public.apply_disconnect_policy(p_user uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hour integer;
  v_day integer;
  v_step smallint;
  v_locked timestamptz;
  v_until timestamptz;
  v_warning text;
begin
  select disconnect_lock_step, stake_locked_until
    into v_step, v_locked
    from public.profiles
    where id = p_user
    for update;
  if not found then
    return null;
  end if;

  select count(distinct match_id) into v_hour
    from public.disconnect_events
    where user_id = p_user
      and counts_toward_policy
      and disconnected_at > now() - interval '1 hour';
  select count(distinct match_id) into v_day
    from public.disconnect_events
    where user_id = p_user
      and counts_toward_policy
      and disconnected_at > now() - interval '24 hours';

  if v_day <= 1 then
    update public.profiles
      set disconnect_lock_step = 0, disconnect_warning = null
      where id = p_user;
    return null;
  end if;

  if v_day >= 5 then
    v_until := now() + interval '24 hours';
    v_warning := 'Staked play is locked for 24 hours after a fifth disconnect in a day. This account is flagged for review. Fun mode is still open.';
    update public.profiles
      set stake_locked_until = v_until,
          disconnect_lock_step = 5,
          disconnect_review = true,
          disconnect_warning = v_warning
      where id = p_user;
    return v_warning;
  end if;

  if v_step = 3 and (v_locked is null or v_locked <= now()) then
    v_until := now() + interval '6 hours';
    v_warning := 'Staked play is locked for 6 hours after another disconnect once the earlier lock ended. Fun mode is still open.';
    update public.profiles
      set stake_locked_until = v_until,
          disconnect_lock_step = 4,
          disconnect_warning = v_warning
      where id = p_user;
    return v_warning;
  end if;

  if v_hour >= 3 and v_step < 3 then
    v_until := now() + interval '1 hour';
    v_warning := 'Staked play is locked for 1 hour after a third disconnect within an hour. Fun mode is still open.';
    update public.profiles
      set stake_locked_until = v_until,
          disconnect_lock_step = 3,
          disconnect_warning = v_warning
      where id = p_user;
    return v_warning;
  end if;

  if v_hour >= 2 and v_step < 3 then
    v_warning := 'You disconnected during a second staked match within an hour. One more locks staked play for an hour.';
    update public.profiles
      set disconnect_lock_step = 1,
          disconnect_warning = v_warning
      where id = p_user;
    return v_warning;
  end if;

  return null;
end;
$$;

create or replace function public.record_bot_cover_move(p_user uuid, p_match text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_moves integer;
  v_returned timestamptz;
  v_counts boolean;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the game server can log a bot move.';
  end if;
  select id, bot_moves, returned_at, counts_toward_policy
    into v_id, v_moves, v_returned, v_counts
    from public.disconnect_events
    where user_id = p_user and match_id = p_match and player_result is null
    order by disconnected_at desc
    limit 1
    for update;
  if v_id is null then
    return null;
  end if;
  update public.disconnect_events
    set bot_moves = bot_moves + 1
    where id = v_id
    returning bot_moves into v_moves;
  -- A return before this move, including one under 5 seconds, leaves the row uncounted.
  if v_moves <> 1 or v_returned is not null or v_counts then
    return null;
  end if;
  update public.disconnect_events
    set counts_toward_policy = true
    where id = v_id;
  return public.apply_disconnect_policy(p_user);
end;
$$;

-- Own stake is added to the payout. Fee stays on v_live, the opponent exposure.
create or replace function public.settle_funds_pot(p_match_id text, p_players jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hold public.stake_holds;
  v_stake integer;
  v_count integer;
  v_player jsonb;
  v_user uuid;
  v_result text;
  v_completed boolean;
  v_wins integer := 0;
  v_draws integer := 0;
  v_winner uuid;
  v_winner_completed boolean := false;
  v_pool integer;
  v_live integer := 0;
  v_fee integer := 0;
  v_payout integer := 0;
  v_retained integer := 0;
  v_half integer;
  v_saved integer;
  v_returned integer;
  v_lost integer;
  v_notice text;
  v_line_payout integer;
  v_lines jsonb := '[]'::jsonb;
  v_saved_total integer := 0;
  v_lost_total integer := 0;
  v_mode text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the game server can settle a table.';
  end if;
  select count(*) into v_count
    from public.stake_holds
    where match_id = p_match_id and status = 'in_pot';
  select min(stake_pc) into v_stake
    from public.stake_holds
    where match_id = p_match_id and status = 'in_pot';
  if v_count < 2 or v_stake is null then
    raise exception 'That table has no pot.';
  end if;
  if exists (
    select 1 from public.stake_holds
    where match_id = p_match_id and status = 'in_pot' and stake_pc <> v_stake
  ) then
    raise exception 'The held stakes do not match.';
  end if;
  if (select count(*) from jsonb_array_elements(coalesce(p_players, '[]'::jsonb))) <> v_count then
    raise exception 'The table does not match the held stakes.';
  end if;

  for v_player in select value from jsonb_array_elements(p_players)
  loop
    v_user := (v_player ->> 'user_id')::uuid;
    v_result := v_player ->> 'result';
    if v_player -> 'completed' is null or jsonb_typeof(v_player -> 'completed') <> 'boolean' then
      raise exception 'The server must say who finished the match.';
    end if;
    v_completed := (v_player ->> 'completed')::boolean;
    if not exists (
      select 1 from public.stake_holds
      where match_id = p_match_id and user_id = v_user and status = 'in_pot'
    ) then
      raise exception 'The table does not match the held stakes.';
    end if;
    if v_result = 'win' then
      v_wins := v_wins + 1;
      v_winner := v_user;
      v_winner_completed := v_completed;
    elsif v_result = 'draw' then
      v_draws := v_draws + 1;
    elsif v_result is distinct from 'loss' then
      raise exception 'That match cannot be recorded.';
    end if;
  end loop;
  if v_draws > 0 and v_draws <> v_count then
    raise exception 'A draw needs every player to draw.';
  end if;
  if v_draws = 0 and v_wins <> 1 then
    raise exception 'A match has one winner.';
  end if;

  v_pool := v_stake * v_count;
  v_half := v_stake / 2;
  if v_draws = v_count then
    v_mode := 'draw';
  elsif v_winner_completed then
    v_mode := 'connected';
    v_live := v_pool;
    v_fee := round(v_pool * 0.05)::integer;
    v_payout := v_pool - v_fee;
  else
    v_mode := 'disconnected';
    for v_player in select value from jsonb_array_elements(p_players)
    loop
      if (v_player ->> 'user_id')::uuid = v_winner then
        continue;
      end if;
      if (v_player ->> 'completed')::boolean then
        v_live := v_live + (v_stake - v_half);
      else
        v_live := v_live + v_stake;
      end if;
    end loop;
    v_fee := round(v_live * 0.05)::integer;
    v_payout := v_live - v_fee + v_stake;
    v_retained := 0;
  end if;

  for v_hold in
    select * from public.stake_holds
    where match_id = p_match_id and status = 'in_pot'
    for update
  loop
    select value ->> 'result', (value ->> 'completed')::boolean
      into v_result, v_completed
      from jsonb_array_elements(p_players) value
      where (value ->> 'user_id')::uuid = v_hold.user_id;
    v_line_payout := 0;
    v_returned := 0;
    v_saved := 0;
    v_lost := 0;
    if v_mode = 'draw' then
      v_returned := v_stake;
      v_saved := v_stake;
      v_notice := 'The match was a draw. Your stake is back in your wallet.';
    elsif v_hold.user_id = v_winner and v_mode = 'connected' then
      v_line_payout := v_payout;
      v_notice := 'You won ' || v_payout || ' PC after fee.';
    elsif v_hold.user_id = v_winner and v_mode = 'disconnected' then
      v_line_payout := v_payout;
      v_lost := 0;
      v_notice := 'Your bot won, but disconnected players only collect half exposure. You received ' || v_payout || ' PC.';
    elsif v_mode = 'disconnected' and v_completed then
      v_returned := v_half;
      v_saved := v_half;
      v_lost := v_stake - v_half;
      v_notice := 'You lost, but completed the match. 50% of your stake (' || v_half || ' PC) was returned.';
    elsif not v_completed then
      v_lost := v_stake;
      v_notice := 'You disconnected. Your bot lost. Full stake lost.';
    else
      v_lost := v_stake;
      v_notice := 'You lost. Your stake stays in the pot.';
    end if;

    update public.wallets
      set in_play_pc = in_play_pc - v_hold.stake_pc, updated_at = now()
      where user_id = v_hold.user_id;
    if v_returned > 0 then
      update public.wallets
        set balance_pc = balance_pc + v_returned, updated_at = now()
        where user_id = v_hold.user_id;
      insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
        values (v_hold.user_id, 'refund', v_returned, 'complete', v_notice);
    end if;
    if v_line_payout > 0 then
      update public.wallets
        set balance_pc = balance_pc + v_line_payout, updated_at = now()
        where user_id = v_hold.user_id;
      insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
        values (v_hold.user_id, 'payout', v_line_payout, 'complete', v_notice);
    end if;
    insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
      values (v_hold.user_id, 'notice', 0, 'complete', v_notice);
    update public.stake_holds set status = 'settled' where id = v_hold.id;

    v_saved_total := v_saved_total + v_saved;
    v_lost_total := v_lost_total + v_lost;
    v_lines := v_lines || jsonb_build_array(jsonb_build_object(
      'userId', v_hold.user_id,
      'result', v_result,
      'completed', v_completed,
      'payoutPc', v_line_payout,
      'returnedPc', v_returned,
      'savedPc', v_saved,
      'lostPc', v_lost,
      'notice', v_notice
    ));
  end loop;

  update public.disconnect_events as event
    set player_result = line ->> 'result',
        completed_match = (line ->> 'completed')::boolean,
        saved_pc = (line ->> 'savedPc')::integer,
        lost_pc = (line ->> 'lostPc')::integer,
        match_saved_pc = v_saved_total,
        match_lost_pc = v_lost_total,
        repeat_within_hour = exists (
          select 1 from public.disconnect_events as other
          where other.user_id = event.user_id
            and other.match_id <> event.match_id
            and other.disconnected_at > event.disconnected_at - interval '1 hour'
            and other.disconnected_at < event.disconnected_at + interval '1 hour'
        )
    from jsonb_array_elements(v_lines) as line
    where event.match_id = p_match_id
      and event.user_id = (line ->> 'userId')::uuid
      and event.player_result is null;

  return jsonb_build_object(
    'stakePc', v_stake,
    'poolPc', v_pool,
    'livePc', v_live,
    'feePc', v_fee,
    'payoutPc', v_payout,
    'retainedPc', v_retained,
    'savedPc', v_saved_total,
    'lostPc', v_lost_total,
    'lines', v_lines
  );
end;
$$;

create or replace function public.record_finished_match(payload jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match_id text := payload ->> 'match_id';
  v_game_id text := payload ->> 'game_id';
  v_mode text := payload ->> 'mode';
  v_stake integer := coalesce((payload ->> 'stake_pc')::integer, 0);
  v_table text := payload ->> 'table_code';
  v_week date := (payload ->> 'week_start')::date;
  v_player jsonb;
  v_user uuid;
  v_result text;
  v_color text;
  v_seat integer;
  v_xp integer;
  v_winner uuid;
  v_humans integer := 0;
  v_wins integer := 0;
  v_draws integer := 0;
  v_holds integer := 0;
  v_pool integer;
  v_fee integer := 0;
  v_payout integer;
  v_bet record;
  v_settlement jsonb := null;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the game server can record a match.';
  end if;
  if v_match_id is null or v_game_id not in ('ludo', 'chess', 'whot', 'draft') then
    raise exception 'That match cannot be recorded.';
  end if;
  if v_mode not in ('fun', 'funds') or v_stake < 0 or v_table is null or v_week is null then
    raise exception 'That match cannot be recorded.';
  end if;
  if v_mode = 'fun' then
    v_stake := 0;
  end if;
  if exists (select 1 from public.matches where id = v_match_id and status in ('settled', 'refunded')) then
    return;
  end if;

  for v_player in select value from jsonb_array_elements(coalesce(payload -> 'players', '[]'::jsonb))
  loop
    v_humans := v_humans + 1;
    v_result := v_player ->> 'result';
    if v_result = 'win' then
      v_wins := v_wins + 1;
      v_winner := (v_player ->> 'user_id')::uuid;
    elsif v_result = 'draw' then
      v_draws := v_draws + 1;
    elsif v_result is distinct from 'loss' then
      raise exception 'That match cannot be recorded.';
    end if;
  end loop;
  if v_humans = 0 then
    return;
  end if;
  if v_draws > 0 and (v_draws <> v_humans or v_wins > 0) then
    raise exception 'A draw needs every player to draw.';
  end if;
  if v_draws = 0 and v_wins > 1 then
    raise exception 'A match has one winner.';
  end if;

  select count(*) into v_holds from public.stake_holds where match_id = v_match_id and status = 'in_pot';

  if v_mode = 'funds' and v_stake > 0 and v_holds > 0 then
    if v_holds <> v_humans then
      raise exception 'The table does not match the held stakes.';
    end if;
    v_settlement := public.settle_funds_pot(v_match_id, coalesce(payload -> 'players', '[]'::jsonb));
    v_fee := coalesce((v_settlement ->> 'feePc')::integer, 0);
    v_stake := coalesce((v_settlement ->> 'stakePc')::integer, v_stake);
  elsif v_mode = 'funds' and v_stake > 0 and v_draws = 0 then
    for v_player in select value from jsonb_array_elements(payload -> 'players')
    loop
      v_user := (v_player ->> 'user_id')::uuid;
      perform public.assert_funds_player(v_user, v_stake);
    end loop;

    v_pool := v_stake * v_humans;
    v_fee := round(v_pool * 0.05);
    v_payout := v_pool - v_fee;
    for v_player in select value from jsonb_array_elements(payload -> 'players')
    loop
      v_user := (v_player ->> 'user_id')::uuid;
      update public.wallets
        set balance_pc = balance_pc - v_stake, updated_at = now()
        where user_id = v_user;
      insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
        values (v_user, 'stake', v_stake, 'complete', v_table);
    end loop;
    if v_winner is not null then
      update public.wallets
        set balance_pc = balance_pc + v_payout, updated_at = now()
        where user_id = v_winner;
      insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
        values (v_winner, 'payout', v_payout, 'complete', v_table);
    end if;
  end if;

  if exists (select 1 from public.matches where id = v_match_id) then
    update public.matches
      set status = 'settled',
          winner_user_id = v_winner,
          finished_at = now(),
          fee_pc = v_fee,
          stake_pc = v_stake,
          mode = v_mode,
          retained_pc = coalesce((v_settlement ->> 'retainedPc')::integer, 0)
      where id = v_match_id;
  else
    insert into public.matches (id, game_id, mode, stake_pc, status, table_code, winner_user_id, finished_at, fee_pc, retained_pc)
    values (v_match_id, v_game_id, v_mode, v_stake, 'settled', v_table, v_winner, now(), v_fee, coalesce((v_settlement ->> 'retainedPc')::integer, 0));
  end if;

  if v_settlement is not null then
    insert into public.funds_settlements (match_id, payload)
    values (v_match_id, v_settlement)
    on conflict (match_id) do update set payload = excluded.payload;
  end if;

  if v_fee > 0 then
    insert into public.platform_fees (match_id, fee_pc, week_start)
    values (v_match_id, v_fee, v_week)
    on conflict (match_id) do nothing;
  end if;

  for v_player in select value from jsonb_array_elements(payload -> 'players')
  loop
    v_user := (v_player ->> 'user_id')::uuid;
    v_result := v_player ->> 'result';
    v_color := v_player ->> 'color';
    v_seat := (v_player ->> 'seat')::integer;
    v_xp := case v_result when 'win' then 100 when 'draw' then 40 else 15 end;
    insert into public.match_players (match_id, user_id, seat, color, result)
      values (v_match_id, v_user, v_seat, v_color, v_result);
    insert into public.leaderboard_entries (user_id, scope, game_id, period, week_start, xp)
      values
        (v_user, 'global', null, 'week', v_week, v_xp),
        (v_user, 'global', null, 'all_time', date '1970-01-01', v_xp),
        (v_user, 'game', v_game_id, 'week', v_week, v_xp),
        (v_user, 'game', v_game_id, 'all_time', date '1970-01-01', v_xp)
    on conflict (user_id, scope, game_id, period, week_start)
      do update set xp = public.leaderboard_entries.xp + excluded.xp;
  end loop;

  update public.leaderboard_entries as entry
    set rank = ranked.next_rank
    from (
      select id, row_number() over (
        partition by scope, game_id, period, week_start
        order by xp desc, user_id
      ) as next_rank
      from public.leaderboard_entries
      where (period = 'week' and week_start = v_week) or (period = 'all_time' and week_start = date '1970-01-01')
    ) as ranked
    where entry.id = ranked.id;

  for v_bet in
    select id, user_id, backed_user_id, stake_pc, odds
    from public.spectator_bets
    where match_id = v_match_id and status = 'pending'
    for update
  loop
    if v_draws > 0 then
      update public.wallets set balance_pc = balance_pc + v_bet.stake_pc, updated_at = now() where user_id = v_bet.user_id;
      insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
        values (v_bet.user_id, 'payout', v_bet.stake_pc, 'complete', 'Draw refund');
      update public.spectator_bets set status = 'refunded' where id = v_bet.id;
    elsif v_winner is not null and v_bet.backed_user_id = v_winner then
      v_payout := round(v_bet.stake_pc * v_bet.odds);
      update public.wallets set balance_pc = balance_pc + v_payout, updated_at = now() where user_id = v_bet.user_id;
      insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
        values (v_bet.user_id, 'payout', v_payout, 'complete', 'Spectator win');
      update public.spectator_bets set status = 'won' where id = v_bet.id;
    else
      update public.spectator_bets set status = 'lost' where id = v_bet.id;
    end if;
  end loop;
end;
$$;

revoke all on function public.tier_loss_cap(smallint) from public, anon, authenticated;
revoke all on function public.effective_daily_loss_limit(uuid) from public, anon, authenticated;
revoke all on function public.net_daily_loss_pc(uuid) from public, anon, authenticated;
revoke all on function public.apply_disconnect_policy(uuid) from public, anon, authenticated;
revoke all on function public.record_bot_cover_move(uuid, text) from public, anon, authenticated;
revoke all on function public.assert_funds_player(uuid, integer) from public, anon, authenticated;
revoke all on function public.settle_funds_pot(text, jsonb) from public, anon, authenticated;
revoke all on function public.record_finished_match(jsonb) from public, anon, authenticated;

grant execute on function public.record_bot_cover_move(uuid, text) to service_role;
grant execute on function public.settle_funds_pot(text, jsonb) to service_role;
grant execute on function public.record_finished_match(jsonb) to service_role;

alter table public.profiles disable trigger profiles_lock_bot_tier;
update public.profiles
  set bot_tier = 5
  where handle in ('seed.player1', 'seed.player2', 'seed.player3', 'seed.player4', 'seed.player5');
alter table public.profiles enable trigger profiles_lock_bot_tier;

update public.responsible_gaming_settings
  set daily_loss_limit_pc = 50000
  where user_id in (
    select id from public.profiles
    where handle in ('seed.player1', 'seed.player2', 'seed.player3', 'seed.player4', 'seed.player5')
  );
