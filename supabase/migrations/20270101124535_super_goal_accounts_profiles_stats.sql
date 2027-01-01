create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null,
  display_name text not null default 'لاعب',
  avatar_emoji text not null default '⚽',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_username_length check (char_length(username) between 3 and 24),
  constraint profiles_display_name_length check (char_length(display_name) between 1 and 24),
  constraint profiles_avatar_emoji_length check (char_length(avatar_emoji) <= 8)
);

create unique index if not exists profiles_username_lower_uidx on public.profiles (lower(username));
create index if not exists profiles_updated_at_idx on public.profiles (updated_at desc);

create table if not exists public.player_stats (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  rating integer not null default 1000 check (rating between 0 and 100000),
  matches_played integer not null default 0 check (matches_played >= 0),
  wins integer not null default 0 check (wins >= 0),
  losses integer not null default 0 check (losses >= 0),
  draws integer not null default 0 check (draws >= 0),
  goals_for integer not null default 0 check (goals_for >= 0),
  goals_against integer not null default 0 check (goals_against >= 0),
  win_streak integer not null default 0 check (win_streak >= 0),
  best_win_streak integer not null default 0 check (best_win_streak >= 0),
  updated_at timestamptz not null default now()
);
create index if not exists player_stats_rating_idx on public.player_stats (rating desc, wins desc, updated_at asc);
create index if not exists player_stats_matches_idx on public.player_stats (matches_played desc);

create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  idempotency_key uuid not null unique,
  player_id uuid not null references public.profiles(id) on delete cascade,
  opponent_id uuid references public.profiles(id) on delete set null,
  mode text not null check (mode in ('bot','online','cup')),
  player_score integer not null check (player_score between 0 and 99),
  opponent_score integer not null check (opponent_score between 0 and 99),
  result text generated always as (
    case when player_score > opponent_score then 'win'
         when player_score < opponent_score then 'loss'
         else 'draw' end
  ) stored,
  created_at timestamptz not null default now()
);
create index if not exists matches_player_created_idx on public.matches (player_id, created_at desc);
create index if not exists matches_opponent_created_idx on public.matches (opponent_id, created_at desc) where opponent_id is not null;
create index if not exists matches_mode_created_idx on public.matches (mode, created_at desc);

alter table public.profiles enable row level security;
alter table public.player_stats enable row level security;
alter table public.matches enable row level security;

create policy "Public profiles are viewable" on public.profiles for select to anon, authenticated using (true);
create policy "Users update own profile" on public.profiles for update to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

create policy "Stats are publicly readable" on public.player_stats for select to anon, authenticated using (true);

create policy "Players read their own match history" on public.matches for select to authenticated
using ((select auth.uid()) = player_id or (select auth.uid()) = opponent_id);

revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant update (username, display_name, avatar_emoji, avatar_url, updated_at) on public.profiles to authenticated;
revoke all on public.player_stats from anon, authenticated;
grant select on public.player_stats to anon, authenticated;
revoke all on public.matches from anon, authenticated;
grant select on public.matches to authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  v_name := left(coalesce(nullif(new.raw_user_meta_data ->> 'display_name',''), 'لاعب'), 24);
  insert into public.profiles (id, username, display_name, avatar_emoji)
  values (new.id, 'player_' || substr(replace(new.id::text,'-',''),1,8), v_name, '⚽')
  on conflict (id) do nothing;
  insert into public.player_stats (user_id) values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_super_goal on auth.users;
create trigger on_auth_user_created_super_goal
after insert on auth.users
for each row execute function public.handle_new_user();

create or replace function public.record_match(
  p_player_id uuid, p_opponent_id uuid, p_mode text,
  p_player_score integer, p_opponent_score integer, p_idempotency_key uuid
) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_match_id uuid;
  v_result text;
begin
  if p_mode not in ('bot','online','cup')
     or p_player_score < 0 or p_player_score > 99
     or p_opponent_score < 0 or p_opponent_score > 99
     or p_player_id is null or p_idempotency_key is null then
    raise exception 'invalid_match_payload';
  end if;

  insert into public.matches (idempotency_key, player_id, opponent_id, mode, player_score, opponent_score)
  values (p_idempotency_key, p_player_id, p_opponent_id, p_mode, p_player_score, p_opponent_score)
  on conflict (idempotency_key) do nothing
  returning id into v_match_id;

  if v_match_id is null then
    select id into v_match_id from public.matches where idempotency_key = p_idempotency_key;
    return v_match_id;
  end if;

  v_result := case when p_player_score > p_opponent_score then 'win'
                   when p_player_score < p_opponent_score then 'loss'
                   else 'draw' end;

  insert into public.player_stats (user_id) values (p_player_id)
  on conflict (user_id) do nothing;

  update public.player_stats
  set matches_played = matches_played + 1,
      wins = wins + case when v_result = 'win' then 1 else 0 end,
      losses = losses + case when v_result = 'loss' then 1 else 0 end,
      draws = draws + case when v_result = 'draw' then 1 else 0 end,
      goals_for = goals_for + p_player_score,
      goals_against = goals_against + p_opponent_score,
      win_streak = case when v_result = 'win' then win_streak + 1 else 0 end,
      best_win_streak = greatest(best_win_streak, case when v_result = 'win' then win_streak + 1 else 0 end),
      rating = case when p_mode = 'online' then greatest(0, rating + case when v_result = 'win' then 20 when v_result = 'loss' then -15 else 2 end) else rating end,
      updated_at = now()
  where user_id = p_player_id;
  return v_match_id;
end;
$$;
revoke all on function public.record_match(uuid,uuid,text,integer,integer,uuid) from public, anon, authenticated;
grant execute on function public.record_match(uuid,uuid,text,integer,integer,uuid) to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars','avatars',true,2097152,array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

create policy "Avatar images are publicly readable" on storage.objects for select to anon, authenticated using (bucket_id = 'avatars');
create policy "Users upload their own avatar" on storage.objects for insert to authenticated
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Users update their own avatar" on storage.objects for update to authenticated
using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Users delete their own avatar" on storage.objects for delete to authenticated
using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
