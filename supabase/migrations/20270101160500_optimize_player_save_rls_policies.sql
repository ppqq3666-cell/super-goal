drop policy if exists "players can read own save" on public.player_saves;
create policy "players can read own save" on public.player_saves for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "players can insert own save" on public.player_saves;
create policy "players can insert own save" on public.player_saves for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "players can update own save" on public.player_saves;
create policy "players can update own save" on public.player_saves for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
