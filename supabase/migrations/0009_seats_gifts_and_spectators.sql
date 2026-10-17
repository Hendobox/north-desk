-- Seats are written when a funds table opens, before the first move.
-- Spectator stakes are a pool: winners split it after a 5% fee, draws and
-- abandoned tables return every spectator stake, and a bot-covered seat
-- settles on that human's result.
-- Weekly prizes credit play coins. Fiat payout of those prizes waits for a provider.
-- The Monday job runs at 00:00 WAT, which is 23:00 UTC on Sunday.

alter table public.spectator_bets
  alter column odds drop not null;

alter table public.spectator_bets
  drop constraint if exists spectator_bets_odds_check;

alter table public.spectator_bets
  add constraint spectator_bets_odds_check check (odds is null or odds > 0);

alter table public.spectator_bets
  add column if not exists payout_pc integer not null default 0 check (payout_pc >= 0);

alter table public.tips
  add column if not exists emoji text,
  add column if not exists kind text not null default 'tip' check (kind in ('tip', 'gift'));

-- A completed spectator stake counts as loss. A spectator win pays it back.
-- A returned spectator stake uses note 'Spectator stake returned.' and does not change the net.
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
      when kind = 'spectator_bet' and status = 'complete' then amount_pc
      when kind = 'payout' and status = 'complete'
        and coalesce(note, '') not in ('Draw refund') then -amount_pc
      when kind = 'refund' and status = 'complete'
        and coalesce(note, '') not in ('Draw refund', 'Spectator stake returned.') then -amount_pc
      else 0
    end
  ), 0))::integer
  from public.wallet_transactions
  where user_id = p_user
    and created_at >= public.wat_day_start();
$$;

create or replace function public.settle_spectator_pot(
  p_match_id text,
  p_winner uuid,
  p_refund boolean
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bet record;
  v_pot integer := 0;
  v_winning integer := 0;
  v_fee integer := 0;
  v_share integer;
  v_distributable integer := 0;
  v_allocated integer := 0;
  v_remainder integer := 0;
  v_ids uuid[];
  v_id uuid;
begin
  if coalesce(auth.role(), '') in ('anon', 'authenticated') then
    raise exception 'Only the game server can settle spectator stakes.';
  end if;

  perform 1
    from public.spectator_bets
    where match_id = p_match_id and status = 'pending'
    for update;

  select coalesce(sum(stake_pc), 0),
         coalesce(sum(stake_pc) filter (where backed_user_id = p_winner), 0)
    into v_pot, v_winning
    from public.spectator_bets
    where match_id = p_match_id and status = 'pending';

  if v_pot = 0 then
    return 0;
  end if;

  if p_refund then
    for v_bet in
      select * from public.spectator_bets
      where match_id = p_match_id and status = 'pending'
      order by id
    loop
      update public.wallets
        set balance_pc = balance_pc + v_bet.stake_pc,
            in_play_pc = in_play_pc - v_bet.stake_pc,
            updated_at = now()
        where user_id = v_bet.user_id;
      update public.wallet_transactions
        set status = 'failed'
        where user_id = v_bet.user_id
          and kind = 'spectator_bet'
          and status = 'pending'
          and note = v_bet.id::text;
      insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
        values (v_bet.user_id, 'refund', v_bet.stake_pc, 'complete', 'Spectator stake returned.');
      update public.spectator_bets
        set status = 'refunded', payout_pc = v_bet.stake_pc
        where id = v_bet.id;
    end loop;
    return 0;
  end if;

  if p_winner is null then
    raise exception 'A spectator pot needs a winner or a refund.';
  end if;

  if v_winning = 0 then
    v_fee := v_pot;
    for v_bet in
      select * from public.spectator_bets
      where match_id = p_match_id and status = 'pending'
    loop
      update public.wallets
        set in_play_pc = in_play_pc - v_bet.stake_pc, updated_at = now()
        where user_id = v_bet.user_id;
      update public.wallet_transactions
        set status = 'complete'
        where user_id = v_bet.user_id
          and kind = 'spectator_bet'
          and status = 'pending'
          and note = v_bet.id::text;
      update public.spectator_bets
        set status = 'lost', payout_pc = 0
        where id = v_bet.id;
    end loop;
    return v_fee;
  end if;

  v_fee := round(v_pot * 0.05)::integer;
  v_distributable := v_pot - v_fee;

  select array_agg(id order by stake_pc desc, id)
    into v_ids
    from public.spectator_bets
    where match_id = p_match_id and status = 'pending' and backed_user_id = p_winner;

  foreach v_id in array v_ids
  loop
    select stake_pc into v_share from public.spectator_bets where id = v_id;
    v_share := (v_share * v_distributable) / v_winning;
    update public.spectator_bets set payout_pc = v_share where id = v_id;
    v_allocated := v_allocated + v_share;
  end loop;

  v_remainder := v_distributable - v_allocated;
  if v_remainder > 0 then
    foreach v_id in array v_ids
    loop
      exit when v_remainder = 0;
      update public.spectator_bets set payout_pc = payout_pc + 1 where id = v_id;
      v_remainder := v_remainder - 1;
    end loop;
  end if;

  for v_bet in
    select * from public.spectator_bets
    where match_id = p_match_id and status = 'pending'
    order by id
  loop
    update public.wallets
      set in_play_pc = in_play_pc - v_bet.stake_pc, updated_at = now()
      where user_id = v_bet.user_id;
    update public.wallet_transactions
      set status = 'complete'
      where user_id = v_bet.user_id
        and kind = 'spectator_bet'
        and status = 'pending'
        and note = v_bet.id::text;
    if v_bet.backed_user_id = p_winner then
      select payout_pc into v_share from public.spectator_bets where id = v_bet.id;
      if v_share > 0 then
        update public.wallets
          set balance_pc = balance_pc + v_share, updated_at = now()
          where user_id = v_bet.user_id;
        insert into public.wallet_transactions (user_id, kind, amount_pc, status, note)
          values (v_bet.user_id, 'payout', v_share, 'complete', 'Spectator win');
      end if;
      update public.spectator_bets set status = 'won' where id = v_bet.id;
    else
      update public.spectator_bets set status = 'lost', payout_pc = 0 where id = v_bet.id;
    end if;
  end loop;

  return v_fee;
end;
$$;

drop function if exists public.place_spectator_bet(text, uuid, integer, numeric);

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

drop function if exists public.open_funds_match(text, text, integer, integer, uuid[]);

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

  -- One row per seat before the first move. Settlement updates the result.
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
  perform public.settle_spectator_pot(p_match_id, null, true);
  update public.matches set status = 'refunded', finished_at = now() where id = p_match_id and status = 'live';
end;
$$;

create or replace function public.ensure_live_seat(
  p_match_id text,
  p_game text,
  p_user uuid,
  p_seat integer,
  p_color text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Only the game server can open a seat.';
  end if;
  if p_match_id is null or p_user is null or p_game not in ('ludo', 'chess', 'whot', 'draft') then
    return;
  end if;
  if exists (select 1 from public.matches where id = p_match_id and status in ('settled', 'refunded')) then
    return;
  end if;
  insert into public.matches (id, game_id, mode, stake_pc, status, table_code)
    values (p_match_id, p_game, 'fun', 0, 'live', p_match_id)
  on conflict (id) do nothing;
  insert into public.match_players (match_id, user_id, seat, color)
    values (p_match_id, p_user, coalesce(p_seat, 0), p_color)
  on conflict (match_id, user_id) do update
    set color = excluded.color;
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
  v_spectator_fee integer := 0;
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

  v_spectator_fee := public.settle_spectator_pot(
    p_match_id,
    case when v_mode = 'draw' then null else v_winner end,
    v_mode = 'draw'
  );

  return jsonb_build_object(
    'stakePc', v_stake,
    'poolPc', v_pool,
    'livePc', v_live,
    'feePc', v_fee,
    'spectatorFeePc', v_spectator_fee,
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
    v_fee := coalesce((v_settlement ->> 'feePc')::integer, 0) + coalesce((v_settlement ->> 'spectatorFeePc')::integer, 0);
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
      values (v_match_id, v_user, v_seat, v_color, v_result)
    on conflict (match_id, user_id) do update
      set seat = excluded.seat, color = excluded.color, result = excluded.result;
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
  -- Cron has no JWT, so auth.role() is empty. A signed-in player still cannot call this.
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


revoke all on function public.settle_spectator_pot(text, uuid, boolean) from public, anon, authenticated;
revoke all on function public.place_spectator_bet(text, uuid, integer) from public, anon;
revoke all on function public.ensure_live_seat(text, text, uuid, integer, text) from public, anon, authenticated;
revoke all on function public.send_table_transfer(text, uuid, uuid, integer, text) from public, anon, authenticated;
revoke all on function public.open_funds_match(text, text, integer, integer, uuid[], text[]) from public, anon, authenticated;

grant execute on function public.place_spectator_bet(text, uuid, integer) to authenticated;
grant execute on function public.settle_spectator_pot(text, uuid, boolean) to service_role;
grant execute on function public.ensure_live_seat(text, text, uuid, integer, text) to service_role;
grant execute on function public.send_table_transfer(text, uuid, uuid, integer, text) to service_role;
grant execute on function public.open_funds_match(text, text, integer, integer, uuid[], text[]) to service_role;
grant execute on function public.refund_funds_match(text) to service_role;
grant execute on function public.allocate_weekly_prizes(date, numeric) to service_role;

do $$
declare
  v_job bigint;
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron was not enabled: %', sqlerrm;
    return;
  end;
  if not exists (select 1 from pg_namespace where nspname = 'cron') then
    raise notice 'pg_cron schema is missing.';
    return;
  end if;
  select jobid into v_job from cron.job where jobname = 'arenathron_weekly_prizes';
  if v_job is not null then
    perform cron.unschedule(v_job);
  end if;
  perform cron.schedule(
    'arenathron_weekly_prizes',
    '0 23 * * 0',
    'select public.allocate_weekly_prizes(((timezone(''Africa/Lagos'', now()))::date - 7));'
  );
end;
$$;
