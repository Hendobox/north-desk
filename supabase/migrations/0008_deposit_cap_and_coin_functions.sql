-- Daily deposit allowance uses the same steps as the loss cap:
-- tier 1: 200, tier 2: 500, tier 3: 2,000, tier 4: 10,000, tier 5: 50,000.
-- The amount already deposited is counted from public.wat_day_start(), which is midnight WAT.
-- A player can set a lower daily deposit. They cannot set one above the tier cap.
-- Monthly deposit is raised to the tier cap when it would otherwise sit below that daily allowance.
--
-- purchase_coins and withdraw_coins are the ledger functions.
-- The provider call does not live here. It belongs in src/services/payments.ts,
-- in the FEATURE_REAL_MONEY branch, before these functions run.

create or replace function public.tier_deposit_cap(p_tier smallint)
returns integer
language sql
immutable
as $$
  select public.tier_loss_cap(p_tier);
$$;

create or replace function public.effective_daily_deposit_limit(p_user uuid)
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
  select daily_deposit_limit_pc into v_chosen
    from public.responsible_gaming_settings
    where user_id = p_user;
  v_cap := public.tier_deposit_cap(coalesce(v_tier, 1)::smallint);
  return least(coalesce(v_chosen, v_cap), v_cap);
end;
$$;

create or replace function public.guard_loss_limit()
returns trigger
language plpgsql
as $$
declare
  v_tier smallint;
  v_loss_cap integer;
  v_deposit_cap integer;
begin
  select bot_tier into v_tier from public.profiles where id = new.user_id;
  v_loss_cap := public.tier_loss_cap(coalesce(v_tier, 1)::smallint);
  v_deposit_cap := public.tier_deposit_cap(coalesce(v_tier, 1)::smallint);
  if new.daily_loss_limit_pc > v_loss_cap then
    raise exception 'A responsible-gaming limit can be lower than the tier cap, not higher.';
  end if;
  if new.daily_deposit_limit_pc > v_deposit_cap then
    raise exception 'A daily deposit limit can be lower than the tier cap, not higher.';
  end if;
  return new;
end;
$$;

alter table public.responsible_gaming_settings
  alter column daily_deposit_limit_pc set default 200;

update public.responsible_gaming_settings as settings
  set daily_deposit_limit_pc = public.tier_deposit_cap(profiles.bot_tier),
      monthly_deposit_limit_pc = greatest(settings.monthly_deposit_limit_pc, public.tier_deposit_cap(profiles.bot_tier)),
      updated_at = now()
  from public.profiles
  where profiles.id = settings.user_id;

create or replace function public.sync_deposit_allowance()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cap integer;
begin
  if new.bot_tier is distinct from old.bot_tier then
    v_cap := public.tier_deposit_cap(coalesce(new.bot_tier, 1)::smallint);
    update public.responsible_gaming_settings
      set daily_deposit_limit_pc = v_cap,
          monthly_deposit_limit_pc = greatest(monthly_deposit_limit_pc, v_cap),
          daily_loss_limit_pc = least(daily_loss_limit_pc, v_cap),
          updated_at = now()
      where user_id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_sync_deposit_allowance on public.profiles;
create trigger profiles_sync_deposit_allowance
  after update of bot_tier on public.profiles
  for each row execute function public.sync_deposit_allowance();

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
  -- Staging credit. The payment provider is not called from the database.
  -- src/services/payments.ts purchase_coins is where that call will go.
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
  if v_user is null then
    raise exception 'Sign in before you withdraw.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Enter an amount to withdraw.';
  end if;
  -- Server gate. A hidden button cannot skip this. The debit below does not run
  -- unless both checks pass.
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
  -- Staging debit. The payout provider is not called from the database.
  -- src/services/payments.ts withdraw_coins is where that call will go.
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

create or replace function public.stage_coin_purchase(p_pc integer, p_ngn integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  select id into v_id from public.coin_packages where pc = p_pc and ngn = p_ngn and active;
  if v_id is null then
    raise exception 'That coin package is not for sale.';
  end if;
  return public.purchase_coins(v_id);
end;
$$;

create or replace function public.stage_withdrawal(p_amount integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.withdraw_coins(p_amount);
end;
$$;

revoke all on function public.tier_deposit_cap(smallint) from public, anon, authenticated;
revoke all on function public.effective_daily_deposit_limit(uuid) from public, anon, authenticated;
revoke all on function public.purchase_coins(uuid) from public, anon;
revoke all on function public.withdraw_coins(integer) from public, anon;
grant execute on function public.purchase_coins(uuid) to authenticated;
grant execute on function public.withdraw_coins(integer) to authenticated;

create or replace function public.seed_staging_account(
  p_email text,
  p_tier smallint,
  p_balance_pc integer,
  p_disconnect_review boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid;
  v_handle text;
  v_name text;
  v_number text;
  v_cap integer;
  v_old_tier smallint;
  v_old_limit integer;
  v_old_balance integer;
  v_delta integer;
begin
  if p_email is null or position('@' in p_email) = 0 then
    raise exception 'A staging account needs an email.';
  end if;
  if p_tier is null or p_tier < 1 or p_tier > 5 then
    raise exception 'Bot tier must be from 1 to 5.';
  end if;
  if p_balance_pc is null or p_balance_pc < 0 then
    raise exception 'Balance cannot be negative.';
  end if;

  select id into v_user from auth.users where lower(email) = lower(p_email);
  if v_user is null then
    raise exception 'No login exists for %. Create that auth user, then call seed_staging_account.', p_email;
  end if;

  v_handle := regexp_replace(split_part(lower(p_email), '@', 1), '^arenathron\.', '');
  v_number := substring(v_handle from 'player([0-9]+)$');
  if v_number is null then
    v_name := 'Staging Player';
  else
    v_name := 'Staging Player ' || v_number;
  end if;

  v_cap := public.tier_loss_cap(p_tier);
  select bot_tier into v_old_tier from public.profiles where id = v_user;
  select daily_loss_limit_pc into v_old_limit
    from public.responsible_gaming_settings where user_id = v_user;
  if v_cap < coalesce(v_old_limit, v_cap)
     and v_cap <= public.tier_loss_cap(coalesce(v_old_tier, 1)::smallint) then
    update public.responsible_gaming_settings
      set daily_loss_limit_pc = v_cap,
          daily_deposit_limit_pc = least(daily_deposit_limit_pc, v_cap),
          updated_at = now()
      where user_id = v_user;
  end if;

  update public.profiles
    set handle = v_handle,
        display_name = v_name,
        bot_tier = p_tier,
        disconnect_review = p_disconnect_review,
        disconnect_lock_step = case when p_disconnect_review then 5 else 0 end,
        stake_locked_until = case when p_disconnect_review then now() + interval '24 hours' else null end,
        disconnect_warning = case
          when p_disconnect_review then
            'Staked play is locked for 24 hours after a fifth disconnect in a day. This account is flagged for review. Fun mode is still open.'
          else null
        end
    where id = v_user;

  update public.responsible_gaming_settings
    set daily_loss_limit_pc = v_cap,
        daily_deposit_limit_pc = v_cap,
        monthly_deposit_limit_pc = greatest(monthly_deposit_limit_pc, v_cap),
        updated_at = now()
    where user_id = v_user;

  select balance_pc into v_old_balance from public.wallets where user_id = v_user for update;
  if (select in_play_pc from public.wallets where user_id = v_user) <> 0 then
    raise exception 'This staging account still has coins in play.';
  end if;
  v_delta := p_balance_pc - coalesce(v_old_balance, 0);
  update public.wallets
    set balance_pc = p_balance_pc, updated_at = now()
    where user_id = v_user;
  if v_delta > 0 then
    insert into public.wallet_transactions (user_id, kind, amount_pc, status, note, staging)
    values (v_user, 'staging_purchase', v_delta, 'complete', 'Staging account reset.', true);
  elsif v_delta < 0 then
    insert into public.wallet_transactions (user_id, kind, amount_pc, status, note, staging)
    values (v_user, 'staging_withdrawal', -v_delta, 'complete', 'Staging account reset.', true);
  end if;

  insert into public.age_verifications (
    user_id, date_of_birth, country_code, location_label, declared_legal_age, location_check_allowed
  )
  values (v_user, date '1998-06-14', 'NG', 'Lagos, Nigeria', true, true)
  on conflict (user_id) do update
    set declared_legal_age = true,
        location_check_allowed = true,
        country_code = 'NG';

  update auth.users
    set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb)
      || jsonb_build_object('display_name', v_name, 'handle', v_handle)
    where id = v_user;

  return v_user;
end;
$$;
