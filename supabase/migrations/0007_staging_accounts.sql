-- One function grants every staging account. There is no separate seed account.
-- New signups still start at tier 1 with 0 PC. This function is only for test logins.
--
-- staging.player    tier 1, 0 PC. New-user path.
-- staging.player1   tier 5, 1,000 PC. Daily loss cap 50,000. Top-tier path.
-- staging.player2   tier 3, 1,000 PC. Mid-tier match.
-- staging.player3   tier 3, 1,000 PC. Mid-tier match.
-- staging.player4   tier 5, 1,000 PC, disconnect review and a 24 hour stake lock.
-- staging.player5   tier 3, 1,000 PC. The fifth renamed login, same mid-tier state.
--
-- Call shape: seed_staging_account(email, tier, balance_pc).
-- The fourth argument flags disconnect review and defaults to false.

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
      set daily_loss_limit_pc = v_cap, updated_at = now()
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
    set daily_loss_limit_pc = v_cap, updated_at = now()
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

revoke all on function public.seed_staging_account(text, smallint, integer, boolean) from public, anon, authenticated;
grant execute on function public.seed_staging_account(text, smallint, integer, boolean) to service_role;

update auth.users
  set email = replace(email, 'arenathron.seed.player', 'arenathron.staging.player'),
      raw_user_meta_data = jsonb_set(
        jsonb_set(
          coalesce(raw_user_meta_data, '{}'::jsonb),
          '{handle}',
          to_jsonb(replace(coalesce(raw_user_meta_data ->> 'handle', ''), 'seed.player', 'staging.player'))
        ),
        '{display_name}',
        to_jsonb(replace(coalesce(raw_user_meta_data ->> 'display_name', ''), 'Seed Player', 'Staging Player'))
      )
  where email like 'arenathron.seed.player%@gmail.com';

update auth.identities
  set identity_data = jsonb_set(
        identity_data,
        '{email}',
        to_jsonb(replace(identity_data ->> 'email', 'arenathron.seed.player', 'arenathron.staging.player'))
      ),
      provider_id = replace(provider_id, 'arenathron.seed.player', 'arenathron.staging.player')
  where identity_data ->> 'email' like 'arenathron.seed.player%'
     or provider_id like 'arenathron.seed.player%';

do $$
begin
  if exists (select 1 from auth.users where email = 'arenathron.staging.player@gmail.com') then
    perform public.seed_staging_account('arenathron.staging.player@gmail.com', 1::smallint, 0, false);
  end if;
  if exists (select 1 from auth.users where email = 'arenathron.staging.player1@gmail.com') then
    perform public.seed_staging_account('arenathron.staging.player1@gmail.com', 5::smallint, 1000, false);
  end if;
  if exists (select 1 from auth.users where email = 'arenathron.staging.player2@gmail.com') then
    perform public.seed_staging_account('arenathron.staging.player2@gmail.com', 3::smallint, 1000, false);
  end if;
  if exists (select 1 from auth.users where email = 'arenathron.staging.player3@gmail.com') then
    perform public.seed_staging_account('arenathron.staging.player3@gmail.com', 3::smallint, 1000, false);
  end if;
  if exists (select 1 from auth.users where email = 'arenathron.staging.player4@gmail.com') then
    perform public.seed_staging_account('arenathron.staging.player4@gmail.com', 5::smallint, 1000, true);
  end if;
  if exists (select 1 from auth.users where email = 'arenathron.staging.player5@gmail.com') then
    perform public.seed_staging_account('arenathron.staging.player5@gmail.com', 3::smallint, 1000, false);
  end if;
end $$;
