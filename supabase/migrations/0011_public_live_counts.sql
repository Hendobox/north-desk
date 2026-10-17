-- The welcome screen and the lobby are open before sign-in.
-- Anon may read who is seated at a live table. Settled matches stay private.

grant select on public.matches to anon;
grant select on public.match_players to anon;
grant select on public.profiles to anon;
grant select on public.coin_packages to anon;

create policy matches_select_live_anon
  on public.matches for select
  to anon
  using (status = 'live');

create policy match_players_select_live_anon
  on public.match_players for select
  to anon
  using (
    exists (
      select 1 from public.matches
      where matches.id = match_players.match_id
        and matches.status = 'live'
    )
  );

create policy coin_packages_select_active_anon
  on public.coin_packages for select
  to anon
  using (active);

create policy profiles_select_live_anon
  on public.profiles for select
  to anon
  using (
    exists (
      select 1
      from public.match_players
      join public.matches on matches.id = match_players.match_id
      where match_players.user_id = profiles.id
        and matches.status = 'live'
    )
  );
