-- Prevent a refunded purchase token from ever restoring its entitlement.
create or replace function public.apply_verified_purchase(
 p_user_id uuid,p_product_id text,p_purchase_token_sha256 text,
 p_platform_order_id text default null,p_purchased_at timestamptz default now(),
 p_platform_metadata jsonb default '{}'::jsonb
) returns uuid language plpgsql security definer set search_path=''
as $$
declare v_product_type text; v_transaction_id uuid;
begin
 if p_user_id is null or p_product_id is null or p_purchase_token_sha256 is null
    or p_purchase_token_sha256 !~ '^[0-9a-f]{64}$' then raise exception 'invalid_purchase_payload'; end if;
 select product_type into v_product_type from public.store_products
 where product_id=p_product_id and is_active=true;
 if v_product_type is null then raise exception 'product_not_available'; end if;
 insert into public.purchase_transactions(user_id,product_id,purchase_token_sha256,platform_order_id,
  purchase_state,verification_status,purchased_at,verified_at,platform_metadata,updated_at)
 values(p_user_id,p_product_id,p_purchase_token_sha256,p_platform_order_id,'purchased','verified',
  coalesce(p_purchased_at,now()),now(),coalesce(p_platform_metadata,'{}'::jsonb),now())
 on conflict(purchase_token_sha256) do update set
  platform_order_id=coalesce(excluded.platform_order_id,public.purchase_transactions.platform_order_id),
  purchase_state='purchased',verification_status='verified',
  purchased_at=coalesce(public.purchase_transactions.purchased_at,excluded.purchased_at),
  verified_at=now(),platform_metadata=excluded.platform_metadata,updated_at=now()
 where public.purchase_transactions.user_id=excluded.user_id
   and public.purchase_transactions.product_id=excluded.product_id
   and public.purchase_transactions.purchase_state not in ('revoked','refunded')
   and public.purchase_transactions.verification_status<>'rejected'
 returning id into v_transaction_id;
 if v_transaction_id is null then raise exception 'purchase_token_already_assigned_or_revoked'; end if;
 if v_product_type='cosmetic' then
  insert into public.player_inventory(user_id,product_id,acquisition_source,source_reference)
  values(p_user_id,p_product_id,'purchase',v_transaction_id::text)
  on conflict(user_id,product_id) do nothing;
 else
  insert into public.player_entitlements(user_id,product_id,source_transaction_id,is_active,granted_at,expires_at,revoked_at)
  values(p_user_id,p_product_id,v_transaction_id,true,now(),null,null)
  on conflict(user_id,product_id) do update set source_transaction_id=excluded.source_transaction_id,
   is_active=true,granted_at=now(),expires_at=null,revoked_at=null;
 end if;
 return v_transaction_id;
end;
$$;
revoke all on function public.apply_verified_purchase(uuid,text,text,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.apply_verified_purchase(uuid,text,text,text,timestamptz,jsonb) to service_role;

-- Let players inspect only their own receipts and XP event history.
drop policy if exists "Players read own purchase history" on public.purchase_transactions;
create policy "Players read own purchase history" on public.purchase_transactions
 for select to authenticated using ((select auth.uid())=user_id);
grant select on public.purchase_transactions to authenticated;
drop policy if exists "Players read own season XP events" on public.season_xp_events;
create policy "Players read own season XP events" on public.season_xp_events
 for select to authenticated using ((select auth.uid())=user_id);
grant select on public.season_xp_events to authenticated;

-- Atomically enforce the per-minute match cap inside the database, not only at the API edge.
create index if not exists matches_player_created_at_idx on public.matches(player_id,created_at desc);
create or replace function public.record_match(
 p_player_id uuid,p_opponent_id uuid,p_mode text,p_player_score integer,
 p_opponent_score integer,p_idempotency_key uuid
) returns uuid language plpgsql security definer set search_path=''
as $$
declare v_match_id uuid; v_result text; v_existing_player uuid; v_count integer;
begin
 if p_mode not in ('bot','online','cup') or p_player_score<0 or p_player_score>99
    or p_opponent_score<0 or p_opponent_score>99 or p_player_id is null
    or p_idempotency_key is null or (p_opponent_id is not null and p_opponent_id=p_player_id) then
  raise exception 'invalid_match_payload';
 end if;
 select id,player_id into v_match_id,v_existing_player from public.matches where idempotency_key=p_idempotency_key;
 if v_match_id is not null then
  if v_existing_player<>p_player_id then raise exception 'idempotency_key_already_used'; end if;
  return v_match_id;
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_player_id::text||':match-rate',0));
 select count(*) into v_count from public.matches
 where player_id=p_player_id and created_at>=now()-interval '1 minute';
 if v_count>=8 then raise exception 'too_many_matches'; end if;
 insert into public.matches(idempotency_key,player_id,opponent_id,mode,player_score,opponent_score)
 values(p_idempotency_key,p_player_id,p_opponent_id,p_mode,p_player_score,p_opponent_score)
 on conflict(idempotency_key) do nothing returning id into v_match_id;
 if v_match_id is null then
  select id,player_id into v_match_id,v_existing_player from public.matches where idempotency_key=p_idempotency_key;
  if v_existing_player<>p_player_id then raise exception 'idempotency_key_already_used'; end if;
  return v_match_id;
 end if;
 v_result:=case when p_player_score>p_opponent_score then 'win'
                when p_player_score<p_opponent_score then 'loss' else 'draw' end;
 insert into public.player_stats(user_id) values(p_player_id) on conflict(user_id) do nothing;
 update public.player_stats set
  matches_played=matches_played+1,
  wins=wins+case when v_result='win' then 1 else 0 end,
  losses=losses+case when v_result='loss' then 1 else 0 end,
  draws=draws+case when v_result='draw' then 1 else 0 end,
  goals_for=goals_for+p_player_score,goals_against=goals_against+p_opponent_score,
  win_streak=case when v_result='win' then win_streak+1 else 0 end,
  best_win_streak=greatest(best_win_streak,case when v_result='win' then win_streak+1 else 0 end),
  rating=case when p_mode='online' then greatest(0,rating+case when v_result='win' then 20 when v_result='loss' then -15 else 2 end) else rating end,
  updated_at=now()
 where user_id=p_player_id;
 return v_match_id;
end;
$$;
revoke all on function public.record_match(uuid,uuid,text,integer,integer,uuid) from public,anon,authenticated;
grant execute on function public.record_match(uuid,uuid,text,integer,integer,uuid) to service_role;

-- A modest daily login reward, independent of advertising or purchases.
create or replace function public.claim_daily_login_reward(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_event_id text; v_added integer; v_balance bigint; v_amount integer:=25;
begin
 if p_user_id is null then raise exception 'invalid_user'; end if;
 v_event_id:='daily-login:'||(now() at time zone 'UTC')::date::text;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||':daily-login',0));
 insert into public.player_wallets(user_id) values(p_user_id) on conflict(user_id) do nothing;
 insert into public.wallet_ledger(user_id,delta,event_type,event_id,metadata)
 values(p_user_id,v_amount,'mission_reward',v_event_id,jsonb_build_object('reward','daily_login','timezone','UTC'))
 on conflict(user_id,event_type,event_id) do nothing;
 get diagnostics v_added=row_count;
 if v_added=1 then
  update public.player_wallets set coins=coins+v_amount,updated_at=now()
  where user_id=p_user_id returning coins into v_balance;
 else
  select coins into v_balance from public.player_wallets where user_id=p_user_id;
 end if;
 return jsonb_build_object('ok',true,'claimed',v_added=1,'amount',case when v_added=1 then v_amount else 0 end,
  'balance',coalesce(v_balance,0),'claim_date',(now() at time zone 'UTC')::date);
end;
$$;
revoke all on function public.claim_daily_login_reward(uuid) from public,anon,authenticated;
grant execute on function public.claim_daily_login_reward(uuid) to service_role;
