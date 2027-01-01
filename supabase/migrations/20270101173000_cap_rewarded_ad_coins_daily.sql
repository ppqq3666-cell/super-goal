drop policy if exists "Players read own rewarded ad history" on public.rewarded_ad_events;
create policy "Players read own rewarded ad history" on public.rewarded_ad_events
for select to authenticated using ((select auth.uid())=user_id);
grant select on public.rewarded_ad_events to authenticated;

create or replace function public.grant_rewarded_ad_coins(
 p_user_id uuid,p_transaction_id text,p_ad_unit_id text,p_reward_item text,p_reward_amount integer,
 p_verification_metadata jsonb default '{}'::jsonb
) returns bigint language plpgsql security definer set search_path=''
as $$
declare v_existing public.rewarded_ad_events%rowtype; v_balance bigint; v_count integer;
begin
 if p_user_id is null or coalesce(p_transaction_id,'')='' or coalesce(p_ad_unit_id,'')=''
    or p_reward_item<>'coins' or p_reward_amount<>50 then raise exception 'invalid_reward_payload'; end if;
 select * into v_existing from public.rewarded_ad_events where transaction_id=p_transaction_id;
 if found then
  if v_existing.user_id<>p_user_id then raise exception 'ad_transaction_already_assigned'; end if;
  select coins into v_balance from public.player_wallets where user_id=p_user_id;
  return coalesce(v_balance,0);
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user_id::text||':rewarded-ad',0));
 select count(*) into v_count from public.rewarded_ad_events
 where user_id=p_user_id and verified_at>=now()-interval '24 hours';
 if v_count>=10 then raise exception 'daily_ad_reward_limit_reached'; end if;
 insert into public.rewarded_ad_events(transaction_id,user_id,ad_unit_id,reward_item,reward_amount,verification_metadata)
 values(p_transaction_id,p_user_id,p_ad_unit_id,p_reward_item,p_reward_amount,coalesce(p_verification_metadata,'{}'::jsonb))
 on conflict(transaction_id) do nothing;
 if not found then
  select * into v_existing from public.rewarded_ad_events where transaction_id=p_transaction_id;
  if v_existing.user_id<>p_user_id then raise exception 'ad_transaction_already_assigned'; end if;
  select coins into v_balance from public.player_wallets where user_id=p_user_id;
  return coalesce(v_balance,0);
 end if;
 insert into public.player_wallets(user_id) values(p_user_id) on conflict(user_id) do nothing;
 insert into public.wallet_ledger(user_id,delta,event_type,event_id,metadata)
 values(p_user_id,p_reward_amount,'rewarded_ad',p_transaction_id,jsonb_build_object('ad_unit_id',p_ad_unit_id));
 update public.player_wallets set coins=coins+p_reward_amount,updated_at=now()
 where user_id=p_user_id returning coins into v_balance;
 return v_balance;
end;
$$;
revoke all on function public.grant_rewarded_ad_coins(uuid,text,text,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.grant_rewarded_ad_coins(uuid,text,text,text,integer,jsonb) to service_role;
