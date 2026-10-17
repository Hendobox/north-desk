-- Referral credits and the incentives pool are paid out of the existing 5% fee.
-- Referral is 0.5% of the winner's collected amount and the pool is 1%.
-- Both floor to integer play coins. The remainder of the 5% stays with the platform.
-- At small stakes the referral share can floor to 0. That is expected, not a bug.
-- Worked example: 2 players, stake 2,000, both finished. Winner collected = 2,000 (opponent stake only).
-- Fee = floor(2000 * 0.05) = 100. Referral = floor(2000 * 0.005) = 10. Incentive = floor(2000 * 0.01) = 20.
-- Platform net = 100 - 10 - 20 = 70. Payout = 2,000 - 100 + the winner's own 2,000 = 3,900.
-- Rounding example: collected 190. Referral = floor(0.95) = 0. Incentive = floor(1.9) = 1.
-- Fee = floor(9.5) = 9. Platform net = 9 - 0 - 1 = 8.
-- platform_fees.fee_pc stays the full 5% fee so the existing 10% weekly prize is unchanged.
-- The incentives pool is paid on top of that prize, not out of it.

alter table public.profiles
  add column if not exists referral_code text,
  add column if not exists referred_by_user_id uuid references public.profiles (id) on delete set null,
  add column if not exists referred_at timestamptz;

create or replace function public.generate_referral_code()
returns text
language plpgsql
as $$
declare
  alphabet text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  code text := '';
  i integer;
begin
  for i in 1..8 loop
    code := code || substr(alphabet, 1 + floor(random() * 36)::integer, 1);
  end loop;
  return code;
end;
$$;

create or replace function public.assign_referral_code()
returns trigger
language plpgsql
as $$
declare
  v_code text;
  v_try integer := 0;
begin
  if new.referral_code is not null then
    return new;
  end if;
  loop
    v_try := v_try + 1;
    v_code := public.generate_referral_code();
    exit when not exists (select 1 from public.profiles where referral_code = v_code);
    if v_try >= 5 then
      raise exception 'Could not assign a referral code.';
    end if;
  end loop;
  new.referral_code := v_code;
  return new;
end;
$$;

drop trigger if exists profiles_assign_referral_code on public.profiles;
create trigger profiles_assign_referral_code
  before insert on public.profiles
  for each row execute function public.assign_referral_code();

do $$
declare
  v_id uuid;
  v_code text;
  v_try integer;
begin
  for v_id in select id from public.profiles where referral_code is null loop
    v_try := 0;
    loop
      v_try := v_try + 1;
      v_code := public.generate_referral_code();
      exit when not exists (select 1 from public.profiles where referral_code = v_code);
      if v_try >= 5 then
        raise exception 'Could not assign a referral code.';
      end if;
    end loop;
    update public.profiles set referral_code = v_code where id = v_id;
  end loop;
end;
$$;

alter table public.profiles alter column referral_code set not null;
create unique index if not exists profiles_referral_code_key on public.profiles (referral_code);

create or replace function public.lock_referral_columns()
returns trigger
language plpgsql
as $$
begin
  if old.referral_code is not null and new.referral_code is distinct from old.referral_code then
    raise exception 'A referral code cannot change.';
  end if;
  if current_setting('arenathron.referral_write', true) is distinct from '1'
     and coalesce(auth.role(), '') in ('anon', 'authenticated')
     and (
       new.referred_by_user_id is distinct from old.referred_by_user_id
       or new.referred_at is distinct from old.referred_at
     ) then
    raise exception 'Referral details are set by the server.';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_lock_referral_columns on public.profiles;
create trigger profiles_lock_referral_columns
  before update on public.profiles
  for each row execute function public.lock_referral_columns();

create table if not exists public.referral_events (
  id uuid primary key default gen_random_uuid(),
  referrer_user_id uuid not null references public.profiles (id),
  referred_user_id uuid not null references public.profiles (id),
  match_id text not null,
  winner_collected_pc integer not null,
  referral_share_pc integer not null,
  created_at timestamptz not null default now()
);

create index if not exists referral_events_referrer_created_idx
  on public.referral_events (referrer_user_id, created_at desc);
create index if not exists referral_events_match_idx
  on public.referral_events (match_id);

alter table public.referral_events enable row level security;
drop policy if exists referral_events_select_own on public.referral_events;
create policy referral_events_select_own
  on public.referral_events for select
  to authenticated
  using (referrer_user_id = auth.uid());
grant select on public.referral_events to authenticated;

create table if not exists public.incentives_pool (
  id uuid primary key default gen_random_uuid(),
  amount_pc integer not null default 0,
  source text not null check (source in ('incentive_share', 'unreferred_share', 'weekly_payout')),
  match_id text,
  week_start date,
  note text,
  created_at timestamptz not null default now()
);

alter table public.incentives_pool enable row level security;

create or replace view public.incentives_pool_balance as
  select coalesce(sum(amount_pc), 0)::integer as balance_pc
  from public.incentives_pool;

revoke all on public.incentives_pool from anon, authenticated;
revoke all on public.incentives_pool_balance from anon, authenticated;
grant select on public.incentives_pool_balance to service_role;

alter table public.wallet_transactions
  add column if not exists referral_event_id uuid references public.referral_events (id),
  add column if not exists match_id text,
  add column if not exists week_start date;

alter table public.wallet_transactions drop constraint if exists wallet_transactions_kind_check;
alter table public.wallet_transactions add constraint wallet_transactions_kind_check
  check (kind in (
    'purchase', 'withdrawal', 'stake', 'payout', 'tip', 'spectator_bet',
    'hold', 'refund', 'notice', 'staging_purchase', 'staging_withdrawal',
    'referral_credit', 'incentive_prize'
  ));

create or replace function public.apply_referral_code(p_new_user_id uuid, p_code text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_referrer uuid;
  v_existing uuid;
begin
  if coalesce(auth.role(), '') = 'authenticated' and auth.uid() is distinct from p_new_user_id then
    raise exception 'You can only apply a referral code to your own account.';
  end if;
  if coalesce(auth.role(), '') = 'anon' then
    raise exception 'Sign in before using a referral code.';
  end if;
  if p_new_user_id is null or p_code is null or length(trim(p_code)) = 0 then
    raise exception 'Enter a referral code.';
  end if;
  select id into v_referrer
    from public.profiles
    where referral_code = upper(trim(p_code));
  if v_referrer is null then
    raise exception 'That referral code does not exist.';
  end if;
  if v_referrer = p_new_user_id then
    raise exception 'You cannot use your own referral code.';
  end if;
  select referred_by_user_id into v_existing from public.profiles where id = p_new_user_id;
  if v_existing is not null then
    raise exception 'This account already has a referrer.';
  end if;
  if not found then
    raise exception 'That account was not found.';
  end if;
  perform set_config('arenathron.referral_write', '1', true);
  update public.profiles
    set referred_by_user_id = v_referrer,
        referred_at = now()
    where id = p_new_user_id;
end;
$$;

revoke all on function public.apply_referral_code(uuid, text) from public, anon;
grant execute on function public.apply_referral_code(uuid, text) to authenticated, service_role;
revoke all on function public.generate_referral_code() from public, anon, authenticated;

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
  v_collected integer := 0;
  v_fee integer := 0;
  v_referral_share integer := 0;
  v_incentive_share integer := 0;
  v_platform_net integer := 0;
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
  v_spectator_fee integer := 0;
  v_referrer uuid;
  v_winner_handle text;
  v_game text;
  v_game_label text;
  v_event uuid;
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
    v_collected := v_pool - v_stake;
    v_live := v_collected;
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
    v_collected := v_live;
  end if;

  -- Winner collected is opponent money only. The winner's own stake is added back into the payout.
  -- Referral 0.5% and incentives 1% floor. The rest of the 5% is the platform net.
  -- At small stakes the referral share can floor to 0. That is expected, not a bug.
  -- Worked example: collected 2,000 → fee 100, referral 10, incentive 20, platform net 70, payout 3,900 on a 2,000 stake.
  -- Rounding example: collected 190 → referral 0, incentive 1, fee 9, platform net 8.
  v_fee := floor(v_collected * 0.05)::integer;
  v_referral_share := floor(v_collected * 0.005)::integer;
  v_incentive_share := floor(v_collected * 0.01)::integer;
  v_platform_net := v_fee - v_referral_share - v_incentive_share;
  if v_mode in ('connected', 'disconnected') then
    v_payout := v_collected - v_fee + v_stake;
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
      insert into public.wallet_transactions (user_id, kind, amount_pc, status, note, match_id)
        values (v_hold.user_id, 'payout', v_line_payout, 'complete', v_notice, p_match_id);
    end if;
    insert into public.wallet_transactions (user_id, kind, amount_pc, status, note, match_id)
      values (v_hold.user_id, 'notice', 0, 'complete', v_notice, p_match_id);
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

  if v_mode <> 'draw' and v_winner is not null then
    select referred_by_user_id, handle into v_referrer, v_winner_handle
      from public.profiles where id = v_winner;
    select game_id into v_game from public.stake_holds where match_id = p_match_id limit 1;
    v_game_label := case v_game
      when 'ludo' then 'Ludo'
      when 'chess' then 'Chess'
      when 'whot' then 'Whot'
      when 'draft' then 'Draft'
      else 'a match'
    end;
    if v_referrer is not null then
      insert into public.referral_events (referrer_user_id, referred_user_id, match_id, winner_collected_pc, referral_share_pc)
        values (v_referrer, v_winner, p_match_id, v_collected, v_referral_share)
        returning id into v_event;
      update public.wallets
        set balance_pc = balance_pc + v_referral_share, updated_at = now()
        where user_id = v_referrer;
      insert into public.wallet_transactions (user_id, kind, amount_pc, status, note, referral_event_id, match_id)
        values (
          v_referrer,
          'referral_credit',
          v_referral_share,
          'complete',
          'Referral bonus from ' || coalesce(v_winner_handle, 'a player') || '''s win in ' || v_game_label,
          v_event,
          p_match_id
        );
    else
      insert into public.incentives_pool (amount_pc, source, match_id, note)
        values (v_referral_share, 'unreferred_share', p_match_id, 'Winner had no referrer.');
    end if;
    insert into public.incentives_pool (amount_pc, source, match_id, note)
      values (v_incentive_share, 'incentive_share', p_match_id, '1% incentive share.');
  end if;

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

  v_spectator_fee := public.settle_spectator_pot(
    p_match_id,
    case when v_mode = 'draw' then null else v_winner end,
    v_mode = 'draw'
  );

  return jsonb_build_object(
    'stakePc', v_stake,
    'poolPc', v_pool,
    'livePc', v_live,
    'collectedPc', v_collected,
    'feePc', v_fee,
    'referralSharePc', v_referral_share,
    'incentiveSharePc', v_incentive_share,
    'platformNetPc', v_platform_net,
    'spectatorFeePc', v_spectator_fee,
    'payoutPc', v_payout,
    'retainedPc', v_retained,
    'savedPc', v_saved_total,
    'lostPc', v_lost_total,
    'lines', v_lines
  );
end;
$$;

create or replace function public.allocate_weekly_prizes(p_week date, p_share numeric default 0.10)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_fees integer;
  v_prize integer;
  v_global integer;
  v_each integer;
  v_user uuid;
  v_game text;
  v_balance integer;
  v_quarter integer;
  v_paid integer := 0;
  v_carry integer := 0;
  v_first integer;
  v_second integer;
  v_third integer;
  v_game_paid integer;
  v_rank integer;
  v_share integer;
  v_count integer;
begin
  perform public.refuse_if_fun_mode('Weekly prizes are turned off.');
  if coalesce(auth.role(), '') in ('anon', 'authenticated') then
    raise exception 'Only the game server can pay weekly prizes.';
  end if;
  if p_week is null or p_share is null or p_share < 0 or p_share > 1 then
    raise exception 'That prize week cannot be paid.';
  end if;

  if exists (select 1 from public.platform_fees where week_start = p_week and allocated = false) then
    select coalesce(sum(fee_pc), 0) into v_fees
      from public.platform_fees
      where week_start = p_week and allocated = false
      for update;
    v_prize := round(v_fees * p_share)::integer;
    v_global := floor(v_prize / 2.0)::integer;
    v_each := floor((v_prize - v_global) / 4.0)::integer;

    select user_id into v_user
      from public.leaderboard_entries
      where scope = 'global' and game_id is null and period = 'week' and week_start = p_week and rank = 1
      limit 1;
    if v_user is not null and v_global > 0 then
      update public.wallets set balance_pc = balance_pc + v_global, updated_at = now() where user_id = v_user;
      insert into public.wallet_transactions (user_id, kind, amount_pc, status, note, week_start)
        values (v_user, 'payout', v_global, 'complete', 'Weekly global prize', p_week);
      insert into public.weekly_prize_payouts (week_start, scope, game_id, user_id, amount_pc)
        values (p_week, 'global', null, v_user, v_global);
    end if;

    foreach v_game in array array['ludo', 'chess', 'whot', 'draft']
    loop
      v_user := null;
      select user_id into v_user
        from public.leaderboard_entries
        where scope = 'game' and game_id = v_game and period = 'week' and week_start = p_week and rank = 1
        limit 1;
      if v_user is not null and v_each > 0 then
        update public.wallets set balance_pc = balance_pc + v_each, updated_at = now() where user_id = v_user;
        insert into public.wallet_transactions (user_id, kind, amount_pc, status, note, week_start)
          values (v_user, 'payout', v_each, 'complete', 'Weekly ' || v_game || ' prize', p_week);
        insert into public.weekly_prize_payouts (week_start, scope, game_id, user_id, amount_pc)
          values (p_week, 'game', v_game, v_user, v_each);
      end if;
    end loop;

    update public.platform_fees set allocated = true where week_start = p_week and allocated = false;
  end if;

  if exists (select 1 from public.incentives_pool where source = 'weekly_payout' and week_start = p_week) then
    return;
  end if;

  select balance_pc into v_balance from public.incentives_pool_balance;
  if coalesce(v_balance, 0) <= 0 then
    return;
  end if;

  v_quarter := floor(v_balance / 4.0)::integer;
  v_carry := v_balance - (v_quarter * 4);

  foreach v_game in array array['ludo', 'chess', 'whot', 'draft']
  loop
    select count(*) into v_count
      from public.leaderboard_entries
      where scope = 'game' and game_id = v_game and period = 'week' and week_start = p_week and rank in (1, 2, 3);
    if v_count < 3 then
      v_carry := v_carry + v_quarter;
      continue;
    end if;
    v_first := floor(v_quarter * 0.50)::integer;
    v_second := floor(v_quarter * 0.30)::integer;
    v_third := floor(v_quarter * 0.20)::integer;
    v_game_paid := 0;
    for v_rank, v_share in
      select * from (values (1, v_first), (2, v_second), (3, v_third)) as shares(rank, amount)
    loop
      if v_share <= 0 then
        continue;
      end if;
      select user_id into v_user
        from public.leaderboard_entries
        where scope = 'game' and game_id = v_game and period = 'week' and week_start = p_week and rank = v_rank
        limit 1;
      if v_user is null then
        continue;
      end if;
      update public.wallets set balance_pc = balance_pc + v_share, updated_at = now() where user_id = v_user;
      insert into public.wallet_transactions (user_id, kind, amount_pc, status, note, week_start)
        values (
          v_user,
          'incentive_prize',
          v_share,
          'complete',
          'Weekly incentive prize — week of ' || to_char(p_week, 'DD Mon YYYY'),
          p_week
        );
      v_game_paid := v_game_paid + v_share;
    end loop;
    v_paid := v_paid + v_game_paid;
    v_carry := v_carry + (v_quarter - v_game_paid);
  end loop;

  -- The debit takes the whole balance that was up for this week.
  -- Unpaid games are written back on the carry-over row so the pool keeps them.
  insert into public.incentives_pool (amount_pc, source, week_start, note)
    values (-(v_paid + v_carry), 'weekly_payout', p_week, 'Paid ' || v_paid || ' PC. Carry-over is booked separately.');
  if v_carry > 0 then
    insert into public.incentives_pool (amount_pc, source, week_start, note)
      values (v_carry, 'incentive_share', p_week, 'Carry-over from games with fewer than 3 ranked players.');
  end if;
end;
$$;
