-- Staging coin purchases and withdrawals. No payment provider is called.
-- FEATURE_REAL_MONEY stays false in the app. These functions are the staging branch.
--
-- Account tier stays manual. New profiles default to bot_tier 1.
-- An admin sets it in SQL. Every change is written to bot_tier_changes.
--
-- Automated promotion is not built. Proposed thresholds, for after launch data:
-- Count settled funds matches only. Fun matches do not count.
-- disconnect_review blocks a promotion.
-- Tier 1 to 2: 20 settled funds matches and 7 days since signup.
-- Tier 2 to 3: 60 settled funds matches and 30 days.
-- Tier 3 to 4: 150 settled funds matches and 90 days.
-- Tier 4 to 5: 400 settled funds matches and 180 days.
-- The function that would apply this is public.promote_bot_tier(uuid).
-- Do not create it until those thresholds are approved.
--
-- Flagged accounts, for a manual review:
-- select p.handle, p.display_name, p.bot_tier, p.stake_locked_until,
--        p.disconnect_lock_step, p.disconnect_warning,
--        e.disconnected_at, e.match_id, e.game_id, e.stake_pc, e.reason,
--        e.returned_at, e.player_result, e.bot_moves, e.counts_toward_policy,
--        e.saved_pc, e.lost_pc, e.match_saved_pc, e.match_lost_pc
-- from public.profiles p
-- join public.disconnect_events e on e.user_id = p.id
-- where p.disconnect_review
-- order by p.handle, e.disconnected_at desc;

comment on column public.profiles.bot_tier is
  'Manual for now. Default 1. Admin sets it in SQL; bot_tier_changes records who, when, and the old and new tier. Automated promotion is not built.';

comment on column public.profiles.disconnect_warning is
  'Shown in a modal the next time this player confirms a staked search, before a lock exists.';

create table if not exists public.bot_tier_changes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  old_tier smallint not null,
  new_tier smallint not null,
  changed_at timestamptz not null default now(),
  changed_by text not null
);

create index if not exists bot_tier_changes_user_idx
  on public.bot_tier_changes (user_id, changed_at desc);

alter table public.bot_tier_changes enable row level security;

create or replace function public.log_bot_tier_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.bot_tier is distinct from old.bot_tier then
    insert into public.bot_tier_changes (user_id, old_tier, new_tier, changed_by)
    values (
      new.id,
      old.bot_tier,
      new.bot_tier,
      coalesce(nullif(auth.jwt() ->> 'email', ''), nullif(auth.uid()::text, ''), session_user)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_log_bot_tier_change on public.profiles;
create trigger profiles_log_bot_tier_change
  after update of bot_tier on public.profiles
  for each row execute function public.log_bot_tier_change();

create table if not exists public.coin_packages (
  id uuid primary key default gen_random_uuid(),
  pc integer not null check (pc > 0),
  ngn integer not null check (ngn > 0),
  active boolean not null default true,
  sort_order integer not null default 0,
  unique (pc, ngn)
);

alter table public.coin_packages enable row level security;

drop policy if exists coin_packages_select_active on public.coin_packages;
create policy coin_packages_select_active
  on public.coin_packages for select
  to authenticated
  using (active);

grant select on public.coin_packages to authenticated;

insert into public.coin_packages (pc, ngn, sort_order)
values
  (100, 1000, 1),
  (250, 2500, 2),
  (500, 5000, 3),
  (1000, 10000, 4),
  (2500, 25000, 5),
  (5000, 50000, 6)
on conflict (pc, ngn) do nothing;

alter table public.wallet_transactions
  add column if not exists staging boolean not null default false;

alter table public.wallet_transactions drop constraint if exists wallet_transactions_kind_check;
alter table public.wallet_transactions add constraint wallet_transactions_kind_check
  check (kind in (
    'purchase', 'withdrawal', 'stake', 'payout', 'tip', 'spectator_bet',
    'hold', 'refund', 'notice', 'staging_purchase', 'staging_withdrawal'
  ));

create or replace function public.stage_coin_purchase(p_pc integer, p_ngn integer)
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
  v_excluded timestamptz;
  v_daily integer;
  v_monthly integer;
  v_today integer;
  v_month integer;
  v_balance integer;
  v_month_start timestamptz := timezone('Africa/Lagos', date_trunc('month', timezone('Africa/Lagos', now())));
begin
  if v_user is null then
    raise exception 'Sign in before you buy coins.';
  end if;
  if not exists (
    select 1 from public.coin_packages
    where pc = p_pc and ngn = p_ngn and active
  ) then
    raise exception 'That coin package is not for sale.';
  end if;
  select declared_legal_age, location_check_allowed, country_code
    into v_declared, v_location, v_country
    from public.age_verifications
    where user_id = v_user;
  if not found or not v_declared or not v_location or v_country is distinct from 'NG' then
    raise exception 'Funds play needs an age and location check.';
  end if;
  select self_excluded_until, daily_deposit_limit_pc, monthly_deposit_limit_pc
    into v_excluded, v_daily, v_monthly
    from public.responsible_gaming_settings
    where user_id = v_user;
  if v_excluded is not null and v_excluded > now() then
    raise exception 'Funds play is paused until self-exclusion ends.';
  end if;
  select coalesce(sum(amount_pc), 0) into v_today
    from public.wallet_transactions
    where user_id = v_user
      and kind in ('purchase', 'staging_purchase')
      and status = 'complete'
      and created_at >= public.wat_day_start();
  select coalesce(sum(amount_pc), 0) into v_month
    from public.wallet_transactions
    where user_id = v_user
      and kind in ('purchase', 'staging_purchase')
      and status = 'complete'
      and created_at >= v_month_start;
  if v_today + p_pc > coalesce(v_daily, 0) then
    raise exception 'That purchase is past the daily deposit limit.';
  end if;
  if v_month + p_pc > coalesce(v_monthly, 0) then
    raise exception 'That purchase is past the monthly deposit limit.';
  end if;
  update public.wallets
    set balance_pc = balance_pc + p_pc, updated_at = now()
    where user_id = v_user
    returning balance_pc into v_balance;
  if v_balance is null then
    raise exception 'The wallet does not exist.';
  end if;
  insert into public.wallet_transactions (user_id, kind, amount_pc, amount_ngn, status, note, staging)
  values (
    v_user,
    'staging_purchase',
    p_pc,
    p_ngn,
    'complete',
    'Test mode - no real payment.',
    true
  );
  return v_balance;
end;
$$;

create or replace function public.stage_withdrawal(p_amount integer)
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
  values (
    v_user,
    'staging_withdrawal',
    p_amount,
    'complete',
    'Test mode - no real payment.',
    true
  );
  return v_balance;
end;
$$;

revoke all on function public.stage_coin_purchase(integer, integer) from public, anon;
revoke all on function public.stage_withdrawal(integer) from public, anon;
grant execute on function public.stage_coin_purchase(integer, integer) to authenticated;
grant execute on function public.stage_withdrawal(integer) to authenticated;
