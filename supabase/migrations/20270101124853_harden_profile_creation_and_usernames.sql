alter table public.profiles
  add constraint profiles_username_format check (username ~ '^[a-z0-9_]{3,24}$');

create policy "Users create own profile" on public.profiles
for insert to authenticated
with check ((select auth.uid()) = id);

grant insert (id, username, display_name, avatar_emoji, avatar_url) on public.profiles to authenticated;
