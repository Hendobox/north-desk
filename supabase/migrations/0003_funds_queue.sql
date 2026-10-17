-- Funds search holds a stake, then moves it into the pot when the table starts.
-- A bot never opens a money table. The game server refunds the hold when
-- the search window ends, and it refunds the pot if the humans never sit down.
-- After the table starts, a disconnected seat stays that player's stake.
-- Weekly prizes take 10% of that week's platform fees: half to the global
-- leader, half split across the four game leaderboards.

do $$
declare
  r record;
begin
  for r in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'wallet_transactions'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%kind%'
  loop
    execute format('alter table public.wallet_transactions drop constraint %I', r.conname);
  end loop;
  for r in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'matches'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%status%'
  loop
    execute format('alter table public.matches drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.wallet_transactions
  add constraint wallet_transactions_kind_check
  check (kind in ('purchase', 'withdrawal', 'stake', 'payout', 'tip', 'spectator_bet', 'hold', 'refund'));

alter table public.matches
  add constraint matches_status_check
  check (status in ('lobby', 'live', 'settled', 'refunded'));

create table public.stake_holds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  game_id text not null references public.games (id),
  seat_count integer not null check (seat_count in (2, 4)),
  stake_pc integer not null check (stake_pc > 0),
  status text not null check (status in ('held', 'in_pot', 'released', 'settled')),
  match_id text,
  created_at timestamptz not null default now()
);

create index stake_holds_user_status_idx on public.stake_holds (user_id, status);
create index stake_holds_match_idx on public.stake_holds (match_id);

create table public.platform_fees (
  match_id text primary key references public.matches (id),
  fee_pc integer not null check (fee_pc > 0),
  week_start date not null,
  allocated boolean not null default false
);

create table public.weekly_prize_payouts (
  id uuid primary key default gen_random_uuid(),
  week_start date not null,
  scope text not null check (scope in ('global', 'game')),
  game_id text,
  user_id uuid not null references public.profiles (id),
  amount_pc integer not null check (amount_pc > 0),
  created_at timestamptz not null default now(),
  check (
    (scope = 'global' and game_id is null)
    or (scope = 'game' and game_id is not null)
  ),
  unique nulls not distinct (week_start, scope, game_id, user_id)
);

alter table public.stake_holds enable row level security;
alter table public.platform_fees enable row level security;
alter table public.weekly_prize_payouts enable row level security;

grant select on public.weekly_prize_payouts to authenticated;
create policy weekly_prizes_select_authenticated
  on public.weekly_prize_payouts for select
  to authenticated
  using (true);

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
  if p_stake is null or p_stake not in (50, 100, 200) then
    raise exception 'Choose a stake of 50, 100, or 200 PC.';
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

create or replace function public.place_stake_hold(
  p_user uuid,
  p_game text,
  p_seats integer,
  p_stake integer
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the game server can hold a stake.';
  end if;
  if p_game not in ('ludo', 'chess', 'whot', 'draft') or p_seats not in (2, 4) then
    raise exception 'That table cannot be searched.';
  end if;
  if p_game in ('chess', 'draft') and p_seats <> 2 then
    raise exception 'That game seats two players.';
  end if;
  if exists (
    select 1 from public.stake_holds
    where user_id = p_user and status in ('held', 'in_pot')
  ) then
    raise exception 'You already have a stake on hold.';
  end if;
  perform public.assert_funds_player(p_user, p_stake);
  update public.wallets
    set balance_pc = balance_pc - p_stake, in_play_pc = in_play_pc + p_stake, updated_at = now()
    where user_id = p_user;
  insert into public.stake_holds (user_id, game_id, seat_count, stake_pc, status)
    values (p_user, p_game, p_seats, p_stake, 'held')
    returning id into v_id;
  insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
    values (p_user, 'hold', p_stake, 'pending', v_id::text);
  return v_id;
end;
$$;

create or replace function public.release_stake_hold(p_hold uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hold public.stake_holds;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the game server can release a stake.';
  end if;
  select * into v_hold from public.stake_holds where id = p_hold and status = 'held' for update;
  if not found then
    return;
  end if;
  update public.wallets
    set balance_pc = balance_pc + v_hold.stake_pc, in_play_pc = in_play_pc - v_hold.stake_pc, updated_at = now()
    where user_id = v_hold.user_id;
  update public.stake_holds set status = 'released' where id = v_hold.id;
  update public.wallet_transactions
    set status = 'failed'
    where user_id = v_hold.user_id and kind = 'hold' and status = 'pending' and note = v_hold.id::text;
  insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
    values (v_hold.user_id, 'refund', v_hold.stake_pc, 'complete', 'Search ended. Stake returned.');
end;
$$;

create or replace function public.open_funds_match(
  p_match_id text,
  p_game text,
  p_seats integer,
  p_stake integer,
  p_holds uuid[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hold public.stake_holds;
  v_count integer := 0;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the game server can open a funds table.';
  end if;
  if p_match_id is null or p_game not in ('ludo', 'chess', 'whot', 'draft') or coalesce(array_length(p_holds, 1), 0) <> p_seats then
    raise exception 'That table cannot open.';
  end if;
  if exists (select 1 from public.matches where id = p_match_id) then
    raise exception 'That table is already open.';
  end if;
  for v_hold in
    select * from public.stake_holds where id = any (p_holds) for update
  loop
    if v_hold.status <> 'held' or v_hold.game_id <> p_game or v_hold.seat_count <> p_seats or v_hold.stake_pc <> p_stake then
      raise exception 'The held stakes do not match this table.';
    end if;
    v_count := v_count + 1;
  end loop;
  if v_count <> p_seats then
    raise exception 'The held stakes do not match this table.';
  end if;
  insert into public.matches (id, game_id, mode, stake_pc, status, table_code)
    values (p_match_id, p_game, 'funds', p_stake, 'live', p_match_id);
  update public.stake_holds
    set status = 'in_pot', match_id = p_match_id
    where id = any (p_holds);
  insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
    select user_id, 'stake', stake_pc, 'complete', p_match_id
    from public.stake_holds
    where id = any (p_holds);
end;
$$;

create or replace function public.refund_funds_match(p_match_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hold public.stake_holds;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the game server can refund a table.';
  end if;
  if not exists (select 1 from public.matches where id = p_match_id and status = 'live') then
    return;
  end if;
  for v_hold in
    select * from public.stake_holds where match_id = p_match_id and status = 'in_pot' for update
  loop
    update public.wallets
      set balance_pc = balance_pc + v_hold.stake_pc, in_play_pc = in_play_pc - v_hold.stake_pc, updated_at = now()
      where user_id = v_hold.user_id;
    update public.stake_holds set status = 'released' where id = v_hold.id;
    update public.wallet_transactions
      set status = 'failed'
      where user_id = v_hold.user_id and kind = 'stake' and status = 'complete' and note = p_match_id;
    insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
      values (v_hold.user_id, 'refund', v_hold.stake_pc, 'complete', 'The table did not start. Stake returned.');
  end loop;
  update public.matches set status = 'refunded', finished_at = now() where id = p_match_id and status = 'live';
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
  v_hold public.stake_holds;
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
    if v_draws = 0 and v_winner is not null then
      v_pool := v_stake * v_holds;
      v_fee := round(v_pool * 0.05);
      v_payout := v_pool - v_fee;
    end if;
    for v_hold in
      select * from public.stake_holds where match_id = v_match_id and status = 'in_pot' for update
    loop
      update public.wallets
        set in_play_pc = in_play_pc - v_hold.stake_pc, updated_at = now()
        where user_id = v_hold.user_id;
      if v_draws > 0 or v_winner is null then
        update public.wallets
          set balance_pc = balance_pc + v_hold.stake_pc, updated_at = now()
          where user_id = v_hold.user_id;
        insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
          values (v_hold.user_id, 'refund', v_hold.stake_pc, 'complete', v_table);
      end if;
      update public.stake_holds set status = 'settled' where id = v_hold.id;
    end loop;
    if v_draws = 0 and v_winner is not null then
      update public.wallets
        set balance_pc = balance_pc + v_payout, updated_at = now()
        where user_id = v_winner;
      insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
        values (v_winner, 'payout', v_payout, 'complete', v_table);
    end if;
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
      set status = 'settled', winner_user_id = v_winner, finished_at = now(), fee_pc = v_fee, stake_pc = v_stake, mode = v_mode
      where id = v_match_id;
  else
    insert into public.matches (id, game_id, mode, stake_pc, status, table_code, winner_user_id, finished_at, fee_pc)
    values (v_match_id, v_game_id, v_mode, v_stake, 'settled', v_table, v_winner, now(), v_fee);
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
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the game server can pay weekly prizes.';
  end if;
  if p_week is null or p_share is null or p_share < 0 or p_share > 1 then
    raise exception 'That prize week cannot be paid.';
  end if;
  if not exists (select 1 from public.platform_fees where week_start = p_week and allocated = false) then
    return;
  end if;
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
    insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
      values (v_user, 'payout', v_global, 'complete', 'Weekly global prize');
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
      insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
        values (v_user, 'payout', v_each, 'complete', 'Weekly ' || v_game || ' prize');
      insert into public.weekly_prize_payouts (week_start, scope, game_id, user_id, amount_pc)
        values (p_week, 'game', v_game, v_user, v_each);
    end if;
  end loop;

  update public.platform_fees set allocated = true where week_start = p_week and allocated = false;
end;
$$;

revoke all on function public.assert_funds_player(uuid, integer) from public, anon, authenticated;
revoke all on function public.place_stake_hold(uuid, text, integer, integer) from public, anon, authenticated;
revoke all on function public.release_stake_hold(uuid) from public, anon, authenticated;
revoke all on function public.open_funds_match(text, text, integer, integer, uuid[]) from public, anon, authenticated;
revoke all on function public.refund_funds_match(text) from public, anon, authenticated;
revoke all on function public.record_finished_match(jsonb) from public, anon, authenticated;
revoke all on function public.allocate_weekly_prizes(date, numeric) from public, anon, authenticated;

grant execute on function public.place_stake_hold(uuid, text, integer, integer) to service_role;
grant execute on function public.release_stake_hold(uuid) to service_role;
grant execute on function public.open_funds_match(text, text, integer, integer, uuid[]) to service_role;
grant execute on function public.refund_funds_match(text) to service_role;
grant execute on function public.record_finished_match(jsonb) to service_role;
grant execute on function public.allocate_weekly_prizes(date, numeric) to service_role;
