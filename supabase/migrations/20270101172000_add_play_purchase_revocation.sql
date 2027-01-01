create or replace function public.claim_season_reward(p_user_id uuid,p_season_id text,p_track text,p_level integer)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_reward public.season_rewards%rowtype; v_xp bigint; v_balance bigint; v_pass_product text; v_source text;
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
  v_source:=p_season_id||':'||p_track||':'||p_level::text;
  insert into public.player_inventory(user_id,product_id,acquisition_source,source_reference) values(p_user_id,v_reward.product_id,'season_reward',v_source)
  on conflict(user_id,product_id) do update set acquisition_source='season_reward',source_reference=excluded.source_reference;
  return jsonb_build_object('ok',true,'reward_type','cosmetic','product_id',v_reward.product_id);
 end if;
end;
$$;
revoke all on function public.claim_season_reward(uuid,text,text,integer) from public,anon,authenticated;
grant execute on function public.claim_season_reward(uuid,text,text,integer) to service_role;
create or replace function public.revoke_verified_purchase(p_purchase_token_sha256 text,p_reason text default 'google_play_revoked',p_platform_metadata jsonb default '{}'::jsonb)
returns boolean language plpgsql security definer set search_path=''
as $$
declare v_tx public.purchase_transactions%rowtype;
begin
 select * into v_tx from public.purchase_transactions where purchase_token_sha256=p_purchase_token_sha256 for update;
 if v_tx.id is null then return false; end if;
 update public.purchase_transactions set purchase_state='revoked',verification_status='rejected',
   platform_metadata=coalesce(platform_metadata,'{}'::jsonb)||jsonb_build_object('revocation_reason',p_reason,'revocation_details',coalesce(p_platform_metadata,'{}'::jsonb)),
   updated_at=now() where id=v_tx.id;
 update public.player_entitlements set is_active=false,revoked_at=now() where source_transaction_id=v_tx.id;
 delete from public.player_inventory where user_id=v_tx.user_id and product_id=v_tx.product_id and acquisition_source='purchase' and source_reference=v_tx.id::text;
 return true;
end;
$$;
revoke all on function public.revoke_verified_purchase(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.revoke_verified_purchase(text,text,jsonb) to service_role;
