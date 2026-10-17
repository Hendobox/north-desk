-- Bot tiers, ten stake tiers, disconnected-winner payout, and the disconnect log.
-- Keep settle_funds_pot equal to settleFundsTable in src/lib/settlement.ts.
-- A bot covers a seat only after a human match has started. If that seat wins,
-- it collects half of each opponent who finished and the full stake of each
-- opponent who was also still disconnected. The winner's own stake is retained
-- and is not part of the 5% fee. Weekly prizes still use the fee only.
--
-- Review disconnects:
-- select disconnected_at, user_id, match_id, game_id, seat_count, stake_pc,
--        reason, returned_at, player_result, completed_match, saved_pc, lost_pc,
--        match_saved_pc, match_lost_pc, repeat_within_hour
-- from public.disconnect_events
-- order by disconnected_at desc;
--
-- Same player, more than one match, inside an hour:
-- select user_id, count(distinct match_id) as matches
-- from public.disconnect_events
-- where disconnected_at > now() - interval '1 hour'
-- group by user_id
-- having count(distinct match_id) > 1;

alter table public.profiles
  add column if not exists bot_tier smallint not null default 1 check (bot_tier between 1 and 5);

alter table public.matches
  add column if not exists retained_pc integer not null default 0 check (retained_pc >= 0);

alter table public.wallet_transactions drop constraint if exists wallet_transactions_kind_check;
alter table public.wallet_transactions add constraint wallet_transactions_kind_check
  check (kind in ('purchase', 'withdrawal', 'stake', 'payout', 'tip', 'spectator_bet', 'hold', 'refund', 'notice'));

create or replace function public.lock_bot_tier()
returns trigger
language plpgsql
as $$
begin
  if new.bot_tier is distinct from old.bot_tier and coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'The game server sets the bot tier.';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_lock_bot_tier on public.profiles;
create trigger profiles_lock_bot_tier
  before update on public.profiles
  for each row execute function public.lock_bot_tier();

create table if not exists public.disconnect_events (
  id uuid primary key default gen_random_uuid(),
  disconnected_at timestamptz not null default now(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  match_id text not null,
  game_id text not null,
  seat_count integer not null,
  stake_pc integer not null,
  seat text not null,
  reason text not null check (reason in ('disconnect', 'timeout')),
  returned_at timestamptz,
  player_result text check (player_result in ('win', 'loss', 'draw')),
  completed_match boolean,
  saved_pc integer,
  lost_pc integer,
  match_saved_pc integer,
  match_lost_pc integer,
  repeat_within_hour boolean
);

create index if not exists disconnect_events_user_time_idx
  on public.disconnect_events (user_id, disconnected_at desc);
create index if not exists disconnect_events_match_idx
  on public.disconnect_events (match_id);

create table if not exists public.funds_settlements (
  match_id text primary key references public.matches (id) on delete cascade,
  payload jsonb not null
);

alter table public.disconnect_events enable row level security;
alter table public.funds_settlements enable row level security;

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
  v_loss_limit integer;
  v_lost integer;
  v_open integer;
  v_balance integer;
begin
  if p_stake is null or p_stake not in (10, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10000) then
    raise exception 'Choose one of the ten stake tiers.';
  end if;
  select declared_legal_age, location_check_allowed, country_code
    into v_declared, v_location, v_country
    from public.age_verifications
    where user_id = p_user;
  if not found or not v_declared or not v_location or v_country is distinct from 'NG' then
    raise exception 'Funds play needs an age and location check.';
  end if;
  select self_excluded_until, daily_loss_limit_pc
    into v_excluded, v_loss_limit
    from public.responsible_gaming_settings
    where user_id = p_user;
  if v_excluded is not null and v_excluded > now() then
    raise exception 'Funds play is paused until self-exclusion ends.';
  end if;
  select coalesce(sum(amount_pc), 0) into v_lost
    from public.wallet_transactions
    where user_id = p_user and kind = 'stake' and status = 'complete' and created_at >= date_trunc('day', now());
  select coalesce(sum(stake_pc), 0) into v_open
    from public.stake_holds
    where user_id = p_user and status = 'held';
  if v_lost + v_open + p_stake > coalesce(v_loss_limit, 0) then
    raise exception 'That stake is past the daily loss limit.';
  end if;
  select balance_pc into v_balance from public.wallets where user_id = p_user for update;
  if v_balance is null or v_balance < p_stake then
    raise exception 'The wallet does not have that stake.';
  end if;
end;
$$;

create or replace function public.log_seat_disconnect(
  p_user uuid,
  p_match text,
  p_game text,
  p_seats integer,
  p_stake integer,
  p_seat text,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the game server can log a disconnect.';
  end if;
  if p_reason not in ('disconnect', 'timeout') then
    raise exception 'That disconnect cannot be logged.';
  end if;
  if exists (
    select 1 from public.disconnect_events
    where user_id = p_user and match_id = p_match and returned_at is null and player_result is null
  ) then
    return;
  end if;
  insert into public.disconnect_events (user_id, match_id, game_id, seat_count, stake_pc, seat, reason)
  values (p_user, p_match, p_game, p_seats, p_stake, p_seat, p_reason);
end;
$$;

create or replace function public.mark_seat_returned(p_user uuid, p_match text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the game server can log a return.';
  end if;
  update public.disconnect_events
    set returned_at = now()
    where id = (
      select id from public.disconnect_events
      where user_id = p_user and match_id = p_match and returned_at is null and player_result is null
      order by disconnected_at desc
      limit 1
    );
end;
$$;

-- Facts in (who won, who was still disconnected). Money out. The client does not send amounts.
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
    v_payout := v_live - v_fee;
    v_retained := v_stake;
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
      v_lost := v_stake;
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
  v_balance integer;
  v_lost integer;
  v_excluded timestamptz;
  v_loss_limit integer;
  v_declared boolean;
  v_location boolean;
  v_country text;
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
      select declared_legal_age, location_check_allowed, country_code
        into v_declared, v_location, v_country
        from public.age_verifications
        where user_id = v_user;
      if not found or not v_declared or not v_location or v_country is distinct from 'NG' then
        raise exception 'Funds play needs an age and location check.';
      end if;
      select self_excluded_until, daily_loss_limit_pc
        into v_excluded, v_loss_limit
        from public.responsible_gaming_settings
        where user_id = v_user;
      if v_excluded is not null and v_excluded > now() then
        raise exception 'Funds play is paused until self-exclusion ends.';
      end if;
      select coalesce(sum(amount_pc), 0) into v_lost
        from public.wallet_transactions
        where user_id = v_user and kind = 'stake' and status = 'complete' and created_at >= date_trunc('day', now());
      if v_lost + v_stake > coalesce(v_loss_limit, 0) then
        raise exception 'That stake is past the daily loss limit.';
      end if;
      select balance_pc into v_balance from public.wallets where user_id = v_user for update;
      if v_balance is null or v_balance < v_stake then
        raise exception 'A player does not have the stake.';
      end if;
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

revoke all on function public.assert_funds_player(uuid, integer) from public, anon, authenticated;
revoke all on function public.log_seat_disconnect(uuid, text, text, integer, integer, text, text) from public, anon, authenticated;
revoke all on function public.mark_seat_returned(uuid, text) from public, anon, authenticated;
revoke all on function public.settle_funds_pot(text, jsonb) from public, anon, authenticated;
revoke all on function public.record_finished_match(jsonb) from public, anon, authenticated;

grant execute on function public.log_seat_disconnect(uuid, text, text, integer, integer, text, text) to service_role;
grant execute on function public.mark_seat_returned(uuid, text) to service_role;
grant execute on function public.settle_funds_pot(text, jsonb) to service_role;
grant execute on function public.record_finished_match(jsonb) to service_role;
