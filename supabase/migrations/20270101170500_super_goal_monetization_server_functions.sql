create or replace function public.apply_verified_purchase(p_user_id uuid,p_product_id text,p_purchase_token_sha256 text,p_platform_order_id text default null,p_purchased_at timestamptz default now(),p_platform_metadata jsonb default '{}'::jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare v_product_type text; v_transaction_id uuid;
begin
 if p_user_id is null or p_product_id is null or p_purchase_token_sha256 is null or p_purchase_token_sha256 !~ '^[0-9a-f]{64}$' then raise exception 'invalid_purchase_payload'; end if;
 select product_type into v_product_type from public.store_products where product_id=p_product_id and is_active=true;
 if v_product_type is null then raise exception 'product_not_available'; end if;
 insert into public.purchase_transactions(user_id,product_id,purchase_token_sha256,platform_order_id,purchase_state,verification_status,purchased_at,verified_at,platform_metadata,updated_at)
 values(p_user_id,p_product_id,p_purchase_token_sha256,p_platform_order_id,'purchased','verified',coalesce(p_purchased_at,now()),now(),coalesce(p_platform_metadata,'{}'::jsonb),now())
 on conflict(purchase_token_sha256) do update set platform_order_id=coalesce(excluded.platform_order_id,public.purchase_transactions.platform_order_id),purchase_state='purchased',verification_status='verified',purchased_at=coalesce(public.purchase_transactions.purchased_at,excluded.purchased_at),verified_at=now(),platform_metadata=excluded.platform_metadata,updated_at=now()
 where public.purchase_transactions.user_id=excluded.user_id and public.purchase_transactions.product_id=excluded.product_id
 returning id into v_transaction_id;
 if v_transaction_id is null then raise exception 'purchase_token_already_assigned'; end if;
 if v_product_type='cosmetic' then
  insert into public.player_inventory(user_id,product_id,acquisition_source,source_reference) values(p_user_id,p_product_id,'purchase',v_transaction_id::text) on conflict(user_id,product_id) do nothing;
 else
  insert into public.player_entitlements(user_id,product_id,source_transaction_id,is_active,granted_at,expires_at,revoked_at) values(p_user_id,p_product_id,v_transaction_id,true,now(),null,null)
  on conflict(user_id,product_id) do update set source_transaction_id=excluded.source_transaction_id,is_active=true,granted_at=now(),expires_at=null,revoked_at=null;
 end if;
 return v_transaction_id;
end; $$;
revoke all on function public.apply_verified_purchase(uuid,text,text,text,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.apply_verified_purchase(uuid,text,text,text,timestamptz,jsonb) to service_role;

create or replace function public.grant_rewarded_ad_coins(p_user_id uuid,p_transaction_id text,p_ad_unit_id text,p_reward_item text,p_reward_amount integer,p_verification_metadata jsonb default '{}'::jsonb) returns bigint language plpgsql security definer set search_path='' as $$
declare v_existing public.rewarded_ad_events%rowtype; v_balance bigint;
begin
 if p_user_id is null or coalesce(p_transaction_id,'')='' or coalesce(p_ad_unit_id,'')='' or p_reward_item<>'coins' or p_reward_amount<>50 then raise exception 'invalid_reward_payload'; end if;
 insert into public.rewarded_ad_events(transaction_id,user_id,ad_unit_id,reward_item,reward_amount,verification_metadata) values(p_transaction_id,p_user_id,p_ad_unit_id,p_reward_item,p_reward_amount,coalesce(p_verification_metadata,'{}'::jsonb)) on conflict(transaction_id) do nothing;
 if not found then
  select * into v_existing from public.rewarded_ad_events where transaction_id=p_transaction_id;
  if v_existing.user_id<>p_user_id then raise exception 'ad_transaction_already_assigned'; end if;
  select coins into v_balance from public.player_wallets where user_id=p_user_id;
  return coalesce(v_balance,0);
 end if;
 insert into public.player_wallets(user_id) values(p_user_id) on conflict(user_id) do nothing;
 insert into public.wallet_ledger(user_id,delta,event_type,event_id,metadata) values(p_user_id,p_reward_amount,'rewarded_ad',p_transaction_id,jsonb_build_object('ad_unit_id',p_ad_unit_id));
 update public.player_wallets set coins=coins+p_reward_amount,updated_at=now() where user_id=p_user_id returning coins into v_balance;
 return v_balance;
end; $$;
revoke all on function public.grant_rewarded_ad_coins(uuid,text,text,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.grant_rewarded_ad_coins(uuid,text,text,text,integer,jsonb) to service_role;

create or replace function public.add_season_xp(p_user_id uuid,p_event_id text,p_xp integer default 10) returns boolean language plpgsql security definer set search_path='' as $$
declare v_season_id text; v_count integer; v_added integer;
begin
 if p_user_id is null or coalesce(p_event_id,'')='' or p_xp<1 or p_xp>50 then raise exception 'invalid_season_xp_payload'; end if;
 select season_id into v_season_id from public.game_seasons where is_active=true and starts_at<=now() and ends_at>now() order by starts_at desc limit 1;
 if v_season_id is null then return false; end if;
 select count(*) into v_count from public.season_xp_events where user_id=p_user_id and season_id=v_season_id and created_at>=now()-interval '24 hours';
 if v_count>=20 then return false; end if;
 insert into public.season_xp_events(user_id,season_id,event_id,xp) values(p_user_id,v_season_id,p_event_id,p_xp) on conflict(user_id,season_id,event_id) do nothing;
 get diagnostics v_added=row_count;
 if v_added=0 then return false; end if;
 insert into public.season_progress(user_id,season_id,xp,updated_at) values(p_user_id,v_season_id,p_xp,now()) on conflict(user_id,season_id) do update set xp=public.season_progress.xp+excluded.xp,updated_at=now();
 return true;
end; $$;
revoke all on function public.add_season_xp(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.add_season_xp(uuid,text,integer) to service_role;

create or replace function public.claim_season_reward(p_user_id uuid,p_season_id text,p_track text,p_level integer) returns jsonb language plpgsql security definer set search_path='' as $$
declare v_reward public.season_rewards%rowtype; v_xp bigint; v_balance bigint; v_pass_product text;
begin
 if p_user_id is null or p_track not in ('free','premium') or p_level<1 then raise exception 'invalid_season_claim'; end if;
 if not exists(select 1 from public.game_seasons s where s.season_id=p_season_id and s.is_active=true and s.starts_at<=now() and s.ends_at>now()) then raise exception 'season_not_active'; end if;
 select xp into v_xp from public.season_progress where user_id=p_user_id and season_id=p_season_id;
 if coalesce(v_xp,0)<p_level*100 then raise exception 'season_level_not_reached'; end if;
 if p_track='premium' then
  v_pass_product:='season_pass_s'||right(p_season_id,2);
  if not exists(select 1 from public.player_entitlements e where e.user_id=p_user_id and e.product_id=v_pass_product and e.is_active=true and e.revoked_at is null and (e.expires_at is null or e.expires_at>now())) then raise exception 'premium_pass_required'; end if;
 end if;
 select * into v_reward from public.season_rewards where season_id=p_season_id and track=p_track and level=p_level;
 if v_reward.id is null then raise exception 'season_reward_not_found'; end if;
 insert into public.season_claims(user_id,season_id,track,level,reward_id) values(p_user_id,p_season_id,p_track,p_level,v_reward.id) on conflict(user_id,season_id,track,level) do nothing;
 if not found then raise exception 'season_reward_already_claimed'; end if;
 if v_reward.reward_type='coins' then
  insert into public.player_wallets(user_id) values(p_user_id) on conflict(user_id) do nothing;
  insert into public.wallet_ledger(user_id,delta,event_type,event_id,metadata) values(p_user_id,v_reward.coins,'season_reward',p_season_id||':'||p_track||':'||p_level::text,jsonb_build_object('season_id',p_season_id,'track',p_track,'level',p_level));
  update public.player_wallets set coins=coins+v_reward.coins,updated_at=now() where user_id=p_user_id returning coins into v_balance;
  return jsonb_build_object('ok',true,'reward_type','coins','amount',v_reward.coins,'balance',v_balance);
 else
  insert into public.player_inventory(user_id,product_id,acquisition_source,source_reference) values(p_user_id,v_reward.product_id,'season_reward',p_season_id||':'||p_track||':'||p_level::text) on conflict(user_id,product_id) do nothing;
  return jsonb_build_object('ok',true,'reward_type','cosmetic','product_id',v_reward.product_id);
 end if;
end; $$;
revoke all on function public.claim_season_reward(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.claim_season_reward(uuid,text,text,integer) to service_role;
