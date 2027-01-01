create table if not exists public.game_invites (
 id uuid primary key default gen_random_uuid(),
 inviter_id uuid not null references auth.users(id) on delete cascade,
 invitee_id uuid not null references auth.users(id) on delete cascade,
 status text not null default 'pending' check(status in ('pending','accepted','declined','expired')),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default (now()+interval '3 minutes'),
 constraint game_invites_not_self check(inviter_id<>invitee_id)
);
create index if not exists game_invites_invitee_pending_idx on public.game_invites(invitee_id,status,created_at desc);
create index if not exists game_invites_inviter_idx on public.game_invites(inviter_id,created_at desc);
alter table public.game_invites enable row level security;
drop policy if exists "Players read own game invites" on public.game_invites;
create policy "Players read own game invites" on public.game_invites for select to authenticated using((select auth.uid())=inviter_id or (select auth.uid())=invitee_id);
drop policy if exists "Players send game invites to friends" on public.game_invites;
create policy "Players send game invites to friends" on public.game_invites for insert to authenticated with check((select auth.uid())=inviter_id and status='pending' and exists(select 1 from public.friendships f where f.status='accepted' and ((f.requester_id=inviter_id and f.addressee_id=invitee_id) or (f.requester_id=invitee_id and f.addressee_id=inviter_id))));
drop policy if exists "Invitee responds to game invites" on public.game_invites;
create policy "Invitee responds to game invites" on public.game_invites for update to authenticated using((select auth.uid())=invitee_id and status='pending' and expires_at>now()) with check((select auth.uid())=invitee_id and status in ('accepted','declined'));
grant select,insert,update on public.game_invites to authenticated;
do $$
begin
 if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='game_invites') then
  alter publication supabase_realtime add table public.game_invites;
 end if;
end $$;
