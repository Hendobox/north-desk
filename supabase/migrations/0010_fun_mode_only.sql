-- Fun mode is the shipping default. The database flag is the gate.
-- A hidden client button cannot buy, withdraw, stake, bet, or pay a weekly prize.
-- Gifts and tips still broadcast. In fun mode they move no coins.

create table if not exists public.app_config (
  key text primary key,
  value jsonb not null
);

alter table public.app_config enable row level security;

revoke all on table public.app_config from public, anon, authenticated;

insert into public.app_config (key, value)
values ('fun_mode_only', 'true'::jsonb)
on conflict (key) do update set value = excluded.value;

create or replace function public.fun_mode_only()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select value = 'true'::jsonb from public.app_config where key = 'fun_mode_only'),
    false
  );
$$;

create or replace function public.refuse_if_fun_mode(p_message text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.fun_mode_only() then
    raise exception '%', p_message;
  end if;
end;
$$;

revoke all on function public.fun_mode_only() from public, anon, authenticated;
revoke all on function public.refuse_if_fun_mode(text) from public, anon, authenticated;

do $$
declare
  v_name text;
begin
  select conname into v_name
    from pg_constraint
    where conrelid = 'public.tips'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%amount_pc > 0%';
  if v_name is not null then
    execute format('alter table public.tips drop constraint %I', v_name);
  end if;
end $$;

alter table public.tips drop constraint if exists tips_amount_pc_check;
alter table public.tips add constraint tips_amount_pc_check check (amount_pc >= 0);

create or replace function public.purchase_coins(p_package_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_pc integer;
  v_ngn integer;
  v_declared boolean;
  v_location boolean;
  v_country text;
  v_excluded timestamptz;
  v_monthly integer;
  v_today integer;
  v_month integer;
  v_daily_cap integer;
  v_balance integer;
  v_month_start timestamptz := timezone('Africa/Lagos', date_trunc('month', timezone('Africa/Lagos', now())));
begin
  perform public.refuse_if_fun_mode('Purchases are turned off.');
  if v_user is null then
    raise exception 'Sign in before you buy coins.';
  end if;
  select pc, ngn into v_pc, v_ngn
    from public.coin_packages
    where id = p_package_id and active;
  if not found then
    raise exception 'That coin package is not for sale.';
  end if;
  select declared_legal_age, location_check_allowed, country_code
    into v_declared, v_location, v_country
    from public.age_verifications
    where user_id = v_user;
  if not found or not v_declared or not v_location or v_country is distinct from 'NG' then
    raise exception 'Funds play needs an age and location check.';
  end if;
  select self_excluded_until, monthly_deposit_limit_pc
    into v_excluded, v_monthly
    from public.responsible_gaming_settings
    where user_id = v_user;
  if v_excluded is not null and v_excluded > now() then
    raise exception 'Funds play is paused until self-exclusion ends.';
  end if;
  v_daily_cap := public.effective_daily_deposit_limit(v_user);
  select coalesce(sum(amount_pc), 0) into v_today
    from public.wallet_transactions
    where user_id = v_user
      and kind in ('purchase', 'staging_purchase')
      and status = 'complete'
      and coalesce(note, '') <> 'Staging account reset.'
      and created_at >= public.wat_day_start();
  select coalesce(sum(amount_pc), 0) into v_month
    from public.wallet_transactions
    where user_id = v_user
      and kind in ('purchase', 'staging_purchase')
      and status = 'complete'
      and coalesce(note, '') <> 'Staging account reset.'
      and created_at >= v_month_start;
  if v_today + v_pc > v_daily_cap then
    raise exception 'That purchase is past the daily deposit limit.';
  end if;
  if v_month + v_pc > coalesce(v_monthly, 0) then
    raise exception 'That purchase is past the monthly deposit limit.';
  end if;
  update public.wallets
    set balance_pc = balance_pc + v_pc, updated_at = now()
    where user_id = v_user
    returning balance_pc into v_balance;
  if v_balance is null then
    raise exception 'The wallet does not exist.';
  end if;
  insert into public.wallet_transactions (user_id, kind, amount_pc, amount_ngn, status, note, staging)
  values (v_user, 'staging_purchase', v_pc, v_ngn, 'complete', 'Test mode - no real payment.', true);
  return v_balance;
end;
$$;

create or replace function public.withdraw_coins(p_amount integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_declared boolean;
  v_location boolean;
  v_country text;
  v_balance integer;
begin
  perform public.refuse_if_fun_mode('Withdrawals are turned off.');
  if v_user is null then
    raise exception 'Sign in before you withdraw.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter an amount to withdraw.';
  end if;
  select declared_legal_age, location_check_allowed, country_code
    into v_declared, v_location, v_country
    from public.age_verifications
    where user_id = v_user;
  if not found or not v_declared or not v_location or v_country is distinct from 'NG' then
    raise exception 'Funds play needs an age and location check.';
  end if;
  if not exists (
    select 1 from public.responsible_gaming_settings
    where user_id = v_user and daily_loss_limit_pc > 0
  ) then
    raise exception 'Set a responsible-gaming limit before you withdraw.';
  end if;
  update public.wallets
    set balance_pc = balance_pc - p_amount, updated_at = now()
    where user_id = v_user and balance_pc >= p_amount
    returning balance_pc into v_balance;
  if v_balance is null then
    raise exception 'The wallet does not have that amount.';
  end if;
  insert into public.wallet_transactions (user_id, kind, amount_pc, status, note, staging)
  values (v_user, 'staging_withdrawal', p_amount, 'complete', 'Test mode - no real payment.', true);
  return v_balance;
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
  perform public.refuse_if_fun_mode('Staked matches are turned off.');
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

create or replace function public.open_funds_match(
  p_match_id text,
  p_game text,
  p_seats integer,
  p_stake integer,
  p_holds uuid[],
  p_colors text[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hold public.stake_holds;
  v_count integer := 0;
  v_index integer := 0;
begin
  perform public.refuse_if_fun_mode('Staked matches are turned off.');
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the game server can open a funds table.';
  end if;
  if p_match_id is null or p_game not in ('ludo', 'chess', 'whot', 'draft') or coalesce(array_length(p_holds, 1), 0) <> p_seats then
    raise exception 'That table cannot open.';
  end if;
  if coalesce(array_length(p_colors, 1), 0) <> p_seats then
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

  for v_hold in
    select held.*
    from unnest(p_holds) with ordinality as listed(hold_id, ordinality)
    join public.stake_holds held on held.id = listed.hold_id
    order by listed.ordinality
  loop
    v_index := v_index + 1;
    insert into public.match_players (match_id, user_id, seat, color)
      values (p_match_id, v_hold.user_id, v_index - 1, p_colors[v_index]);
  end loop;
end;
$$;

create or replace function public.place_spectator_bet(
  p_match_id text,
  p_backed_user_id uuid,
  p_stake_pc integer
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_match public.matches;
  v_locked timestamptz;
  v_declared boolean;
  v_location boolean;
  v_country text;
  v_excluded timestamptz;
  v_limit integer;
  v_lost integer;
  v_open integer;
  v_balance integer;
  v_id uuid;
begin
  perform public.refuse_if_fun_mode('Spectator bets are turned off.');
  if v_user is null then
    raise exception 'Sign in before you wager.';
  end if;
  if p_stake_pc is null or p_stake_pc not in (10, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10000) then
    raise exception 'Choose one of the ten stake tiers.';
  end if;
  select * into v_match from public.matches where id = p_match_id;
  if v_match.id is null or v_match.status <> 'live' or v_match.mode <> 'funds' then
    raise exception 'A wager needs a live funds table.';
  end if;
  if exists (
    select 1 from public.match_players
    where match_id = p_match_id and user_id = v_user
  ) then
    raise exception 'You cannot bet on your own match.';
  end if;
  if not exists (
    select 1 from public.match_players
    where match_id = p_match_id and user_id = p_backed_user_id
  ) then
    raise exception 'That player is not at this table.';
  end if;
  select stake_locked_until into v_locked from public.profiles where id = v_user;
  if v_locked is not null and v_locked > now() then
    raise exception 'Staked play is locked until % WAT because of repeated disconnects. Fun mode is still open.',
      to_char(v_locked at time zone 'Africa/Lagos', 'YYYY-MM-DD HH24:MI');
  end if;
  select declared_legal_age, location_check_allowed, country_code
    into v_declared, v_location, v_country
    from public.age_verifications
    where user_id = v_user;
  if not found or not v_declared or not v_location or v_country is distinct from 'NG' then
    raise exception 'Funds play needs an age and location check.';
  end if;
  select self_excluded_until into v_excluded
    from public.responsible_gaming_settings
    where user_id = v_user;
  if v_excluded is not null and v_excluded > now() then
    raise exception 'Funds play is paused until self-exclusion ends.';
  end if;
  v_limit := public.effective_daily_loss_limit(v_user);
  v_lost := public.net_daily_loss_pc(v_user);
  select coalesce(sum(stake_pc), 0) into v_open
    from public.stake_holds
    where user_id = v_user and status = 'held';
  v_open := v_open + coalesce((
    select sum(stake_pc) from public.spectator_bets
    where user_id = v_user and status = 'pending'
  ), 0);
  if v_lost + v_open + p_stake_pc > v_limit then
    raise exception 'That stake is past the daily loss limit.';
  end if;
  select balance_pc into v_balance from public.wallets where user_id = v_user for update;
  if v_balance is null or v_balance < p_stake_pc then
    raise exception 'The wallet does not have that stake.';
  end if;

  update public.wallets
    set balance_pc = balance_pc - p_stake_pc,
        in_play_pc = in_play_pc + p_stake_pc,
        updated_at = now()
    where user_id = v_user;

  insert into public.spectator_bets (match_id, user_id, backed_user_id, stake_pc, odds, status)
    values (p_match_id, v_user, p_backed_user_id, p_stake_pc, null, 'pending')
    returning id into v_id;

  insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
    values (v_user, 'spectator_bet', p_stake_pc, 'pending', v_id::text);

  return v_id;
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
  perform public.refuse_if_fun_mode('Weekly prizes are turned off.');
  if coalesce(auth.role(), '') in ('anon', 'authenticated') then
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

create or replace function public.send_table_transfer(
  p_match_id text,
  p_from uuid,
  p_to uuid,
  p_amount integer,
  p_emoji text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_match public.matches;
  v_excluded timestamptz;
  v_balance integer;
  v_kind text;
  v_from_name text;
  v_to_name text;
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the game server can move a gift.';
  end if;
  if p_from is null or p_to is null or p_from = p_to then
    raise exception 'Choose another player at the table.';
  end if;
  select * into v_match from public.matches where id = p_match_id;
  if v_match.id is null or v_match.status <> 'live' then
    raise exception 'That table is not live.';
  end if;
  if not exists (select 1 from public.match_players where match_id = p_match_id and user_id = p_from)
     or not exists (select 1 from public.match_players where match_id = p_match_id and user_id = p_to) then
    raise exception 'That player is not at this table.';
  end if;
  if p_emoji is null then
    v_kind := 'tip';
    if p_amount is null or p_amount not in (10, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10000) then
      raise exception 'Choose one of the ten stake tiers.';
    end if;
  else
    v_kind := 'gift';
    if p_amount is distinct from 10 then
      raise exception 'A reaction gift is 10 PC.';
    end if;
  end if;
  select self_excluded_until into v_excluded
    from public.responsible_gaming_settings
    where user_id = p_from;
  if v_excluded is not null and v_excluded > now() then
    raise exception 'Funds play is paused until self-exclusion ends.';
  end if;
  if public.fun_mode_only() then
    insert into public.tips (match_id, from_user_id, to_user_id, amount_pc, emoji, kind)
      values (p_match_id, p_from, p_to, 0, p_emoji, v_kind);
    select display_name into v_from_name from public.profiles where id = p_from;
    select display_name into v_to_name from public.profiles where id = p_to;
    return jsonb_build_object(
      'kind', v_kind,
      'amountPc', 0,
      'emoji', p_emoji,
      'fromUserId', p_from,
      'toUserId', p_to,
      'fromName', coalesce(v_from_name, 'Player'),
      'toName', coalesce(v_to_name, 'Player')
    );
  end if;
  select balance_pc into v_balance from public.wallets where user_id = p_from for update;
  if v_balance is null or v_balance < p_amount then
    raise exception 'The wallet does not have that amount.';
  end if;
  update public.wallets
    set balance_pc = balance_pc - p_amount, updated_at = now()
    where user_id = p_from;
  update public.wallets
    set balance_pc = balance_pc + p_amount, updated_at = now()
    where user_id = p_to;
  insert into public.tips (match_id, from_user_id, to_user_id, amount_pc, emoji, kind)
    values (p_match_id, p_from, p_to, p_amount, p_emoji, v_kind);
  insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
    values
      (p_from, 'tip', p_amount, 'complete', case when v_kind = 'gift' then 'Gift sent' else 'Tip sent' end),
      (p_to, 'tip', p_amount, 'complete', case when v_kind = 'gift' then 'Gift received' else 'Tip received' end);
  select display_name into v_from_name from public.profiles where id = p_from;
  select display_name into v_to_name from public.profiles where id = p_to;
  return jsonb_build_object(
    'kind', v_kind,
    'amountPc', p_amount,
    'emoji', p_emoji,
    'fromUserId', p_from,
    'toUserId', p_to,
    'fromName', coalesce(v_from_name, 'Player'),
    'toName', coalesce(v_to_name, 'Player')
  );
end;
$$;
