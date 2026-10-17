-- Finished tables are recorded by the game server, not by the phone.
-- Fun play stores the match and XP. Funds play also moves play coins.
-- Purchases and withdrawals stay closed until a payment provider is named.

alter table public.matches
  add column winner_user_id uuid references public.profiles (id),
  add column finished_at timestamptz,
  add column fee_pc integer not null default 0 check (fee_pc >= 0);

alter table public.match_players
  add column result text check (result in ('win', 'loss', 'draw'));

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
  if exists (select 1 from public.matches where id = v_match_id and status = 'settled') then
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

  if v_mode = 'funds' and v_stake > 0 and v_draws = 0 then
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

  insert into public.matches (id, game_id, mode, stake_pc, status, table_code, winner_user_id, finished_at, fee_pc)
  values (v_match_id, v_game_id, v_mode, v_stake, 'settled', v_table, v_winner, now(), v_fee);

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

revoke all on function public.record_finished_match(jsonb) from public, anon, authenticated;
grant execute on function public.record_finished_match(jsonb) to service_role;

create or replace function public.place_spectator_bet(
  p_match_id text,
  p_backed_user_id uuid,
  p_stake_pc integer,
  p_odds numeric
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
  v_match public.matches;
  v_balance integer;
  v_lost integer;
  v_excluded timestamptz;
  v_loss_limit integer;
  v_declared boolean;
  v_location boolean;
  v_country text;
  v_id uuid;
begin
  if v_user is null then
    raise exception 'Sign in before you wager.';
  end if;
  if p_stake_pc is null or p_stake_pc <= 0 or p_odds is null or p_odds <= 0 then
    raise exception 'That wager cannot be placed.';
  end if;
  select * into v_match from public.matches where id = p_match_id;
  if v_match.id is null or v_match.status <> 'live' or v_match.mode <> 'funds' then
    raise exception 'A wager needs a live funds table.';
  end if;
  if not exists (
    select 1 from public.match_players
    where match_id = p_match_id and user_id = p_backed_user_id
  ) then
    raise exception 'That player is not at this table.';
  end if;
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
    where user_id = v_user and kind in ('stake', 'spectator_bet') and status = 'complete' and created_at >= date_trunc('day', now());
  if v_lost + p_stake_pc > coalesce(v_loss_limit, 0) then
    raise exception 'That stake is past the daily loss limit.';
  end if;
  select balance_pc into v_balance from public.wallets where user_id = v_user for update;
  if v_balance is null or v_balance < p_stake_pc then
    raise exception 'The wallet does not have that stake.';
  end if;
  update public.wallets
    set balance_pc = balance_pc - p_stake_pc, updated_at = now()
    where user_id = v_user;
  insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
    values (v_user, 'spectator_bet', p_stake_pc, 'complete', p_match_id);
  insert into public.spectator_bets (match_id, user_id, backed_user_id, stake_pc, odds)
    values (p_match_id, v_user, p_backed_user_id, p_stake_pc, p_odds)
    returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.place_spectator_bet(text, uuid, integer, numeric) from public, anon;
grant execute on function public.place_spectator_bet(text, uuid, integer, numeric) to authenticated;
