create table if not exists public.player_saves (
  user_id uuid primary key references auth.users(id) on delete cascade,
  save_data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint player_saves_object check (jsonb_typeof(save_data) = 'object')
);
alter table public.player_saves enable row level security;
drop policy if exists "players can read own save" on public.player_saves;
create policy "players can read own save" on public.player_saves for select to authenticated using (auth.uid() = user_id);
drop policy if exists "players can insert own save" on public.player_saves;
create policy "players can insert own save" on public.player_saves for insert to authenticated with check (auth.uid() = user_id);
drop policy if exists "players can update own save" on public.player_saves;
create policy "players can update own save" on public.player_saves for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "authenticated supergoal lobby receive" on realtime.messages;
create policy "authenticated supergoal lobby receive" on realtime.messages for select to authenticated using (realtime.topic() = 'supergoal-lobby-v1');
drop policy if exists "authenticated supergoal lobby send" on realtime.messages;
create policy "authenticated supergoal lobby send" on realtime.messages for insert to authenticated with check (realtime.topic() = 'supergoal-lobby-v1');
