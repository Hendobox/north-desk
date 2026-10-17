-- Arenathron foundation schema.
-- Wallet credits are not granted to the client. A later security-definer
-- function will apply purchases after a named payment provider is connected.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null,
  handle text not null unique,
  city text,
  country_code text,
  avatar_url text,
  level integer not null default 1,
  level_label text not null default 'New player',
  created_at timestamptz not null default now()
);

create table public.age_verifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (id) on delete cascade,
  date_of_birth date not null,
  country_code text not null,
  location_label text,
  declared_legal_age boolean not null default false,
  location_check_allowed boolean not null default false,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.responsible_gaming_settings (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  daily_deposit_limit_pc integer not null default 1000 check (daily_deposit_limit_pc > 0),
  monthly_deposit_limit_pc integer not null default 5000 check (monthly_deposit_limit_pc > 0),
  daily_loss_limit_pc integer not null default 200 check (daily_loss_limit_pc > 0),
  session_reminder_enabled boolean not null default true,
  session_reminder_minutes integer not null default 30 check (session_reminder_minutes > 0),
  self_excluded_until timestamptz,
  exclusion_label text,
  updated_at timestamptz not null default now()
);

create table public.wallets (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  balance_pc integer not null default 0 check (balance_pc >= 0),
  in_play_pc integer not null default 0 check (in_play_pc >= 0),
  updated_at timestamptz not null default now()
);

create table public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('purchase', 'withdrawal', 'stake', 'payout', 'tip', 'spectator_bet')),
  amount_pc integer not null,
  amount_ngn integer,
  status text not null check (status in ('pending', 'complete', 'failed')),
  note text,
  created_at timestamptz not null default now()
);

create table public.games (
  id text primary key,
  label text not null,
  min_players integer not null,
  max_players integer not null,
  check (min_players > 0 and max_players >= min_players)
);

create table public.matches (
  id text primary key,
  game_id text not null references public.games (id),
  mode text not null check (mode in ('fun', 'funds')),
  stake_pc integer not null default 0 check (stake_pc >= 0),
  status text not null check (status in ('lobby', 'live', 'settled')),
  table_code text not null,
  created_at timestamptz not null default now()
);

create table public.match_players (
  match_id text not null references public.matches (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  seat integer not null check (seat >= 0),
  color text,
  primary key (match_id, user_id)
);

create table public.spectator_bets (
  id uuid primary key default gen_random_uuid(),
  match_id text not null references public.matches (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  backed_user_id uuid references public.profiles (id),
  stake_pc integer not null check (stake_pc > 0),
  odds numeric not null check (odds > 0),
  status text not null default 'pending' check (status in ('pending', 'won', 'lost', 'refunded')),
  created_at timestamptz not null default now()
);

create table public.tips (
  id uuid primary key default gen_random_uuid(),
  match_id text not null references public.matches (id) on delete cascade,
  from_user_id uuid not null references public.profiles (id) on delete cascade,
  to_user_id uuid not null references public.profiles (id) on delete cascade,
  amount_pc integer not null check (amount_pc > 0),
  created_at timestamptz not null default now()
);

create table public.leaderboard_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  scope text not null check (scope in ('global', 'game')),
  game_id text references public.games (id),
  period text not null check (period in ('week', 'all_time')),
  week_start date not null,
  xp integer not null default 0 check (xp >= 0),
  rank integer check (rank is null or rank > 0),
  check (
    (scope = 'global' and game_id is null)
    or (scope = 'game' and game_id is not null)
  ),
  unique nulls not distinct (user_id, scope, game_id, period, week_start)
);

create index leaderboard_entries_period_idx
  on public.leaderboard_entries (period, week_start, rank);

insert into public.games (id, label, min_players, max_players) values
  ('ludo', 'Ludo', 2, 4),
  ('chess', 'Chess', 2, 2),
  ('whot', 'Whot', 2, 4),
  ('draft', 'Draft', 2, 2);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, handle)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'display_name', 'Player'),
    coalesce(new.raw_user_meta_data ->> 'handle', 'player-' || left(new.id::text, 8))
  );
  insert into public.wallets (user_id) values (new.id);
  insert into public.responsible_gaming_settings (user_id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.age_verifications enable row level security;
alter table public.responsible_gaming_settings enable row level security;
alter table public.wallets enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.games enable row level security;
alter table public.matches enable row level security;
alter table public.match_players enable row level security;
alter table public.spectator_bets enable row level security;
alter table public.tips enable row level security;
alter table public.leaderboard_entries enable row level security;

revoke all on public.wallets from anon, authenticated;
revoke all on public.wallet_transactions from anon, authenticated;
grant select on public.wallets to authenticated;
grant select on public.wallet_transactions to authenticated;

grant select on public.profiles to authenticated;
grant update on public.profiles to authenticated;

grant select, insert, update on public.age_verifications to authenticated;
grant select, insert, update on public.responsible_gaming_settings to authenticated;
grant select on public.games to authenticated;
grant select on public.matches to authenticated;
grant select on public.match_players to authenticated;
grant select on public.spectator_bets to authenticated;
grant select on public.tips to authenticated;
grant select on public.leaderboard_entries to authenticated;

create policy profiles_select_authenticated
  on public.profiles for select
  to authenticated
  using (true);

create policy profiles_update_own
  on public.profiles for update
  to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

create policy age_verifications_own
  on public.age_verifications for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy responsible_gaming_own
  on public.responsible_gaming_settings for all
  to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy wallets_select_own
  on public.wallets for select
  to authenticated
  using (user_id = auth.uid());

create policy wallet_transactions_select_own
  on public.wallet_transactions for select
  to authenticated
  using (user_id = auth.uid());

create policy games_select_authenticated
  on public.games for select
  to authenticated
  using (true);

create policy matches_select_authenticated
  on public.matches for select
  to authenticated
  using (true);

create policy match_players_select_authenticated
  on public.match_players for select
  to authenticated
  using (true);

create policy spectator_bets_select_own
  on public.spectator_bets for select
  to authenticated
  using (user_id = auth.uid());

create policy tips_select_own
  on public.tips for select
  to authenticated
  using (from_user_id = auth.uid() or to_user_id = auth.uid());

create policy leaderboard_select_authenticated
  on public.leaderboard_entries for select
  to authenticated
  using (true);
