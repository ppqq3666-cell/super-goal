create or replace function public.add_season_xp(p_user_id uuid,p_event_id text,p_xp integer default 10)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_season_id text; v_count integer; v_added integer;
begin
 if p_user_id is null or coalesce(p_event_id,'')='' or p_xp<1 or p_xp>50 then raise exception 'invalid_season_xp_payload'; end if;
 select season_id into v_season_id from public.game_seasons
 where is_active=true and starts_at<=now() and ends_at>now() order by starts_at desc limit 1;
 if v_season_id is null then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||':'||v_season_id,0));
 select count(*) into v_count from public.season_xp_events
 where user_id=p_user_id and season_id=v_season_id and created_at>=now()-interval '24 hours';
 if v_count>=20 then return false; end if;
 insert into public.season_xp_events(user_id,season_id,event_id,xp)
 values(p_user_id,v_season_id,p_event_id,p_xp)
 on conflict(user_id,season_id,event_id) do nothing;
 get diagnostics v_added=row_count;
 if v_added=0 then return false; end if;
 insert into public.season_progress(user_id,season_id,xp,updated_at)
 values(p_user_id,v_season_id,p_xp,now())
 on conflict(user_id,season_id) do update set xp=public.season_progress.xp+excluded.xp,updated_at=now();
 return true;
end;
$$;
revoke all on function public.add_season_xp(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.add_season_xp(uuid,text,integer) to service_role;
