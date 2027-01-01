-- SECURITY INVOKER is sufficient because profiles already has a public read policy.
-- This avoids granting the search RPC elevated table privileges.
create or replace function public.search_players(search_term text)
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_emoji text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  q text := btrim(coalesce(search_term, ''));
  q_safe text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if char_length(q) < 2 or char_length(q) > 64 then
    return;
  end if;
  q_safe := replace(replace(q, '%', ''), '_', '');
  return query
  select p.id, p.username, p.display_name, p.avatar_emoji
  from public.profiles p
  where p.id <> auth.uid()
    and (
      p.username ilike '%' || q_safe || '%'
      or p.display_name ilike '%' || q_safe || '%'
      or (q ~* '^[0-9a-f-]{8,36}$' and p.id::text like lower(q) || '%')
    )
  order by case when lower(p.username) = lower(q) then 0 else 1 end, p.display_name asc
  limit 20;
end;
$$;
revoke all on function public.search_players(text) from public, anon;
grant execute on function public.search_players(text) to authenticated;
