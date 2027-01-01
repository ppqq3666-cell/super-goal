create index if not exists player_entitlements_product_idx on public.player_entitlements(product_id);
create index if not exists player_entitlements_source_transaction_idx on public.player_entitlements(source_transaction_id) where source_transaction_id is not null;
create index if not exists purchase_transactions_product_idx on public.purchase_transactions(product_id);
create index if not exists season_claims_reward_idx on public.season_claims(reward_id);
create index if not exists season_claims_season_idx on public.season_claims(season_id);
create index if not exists season_rewards_product_idx on public.season_rewards(product_id) where product_id is not null;
create index if not exists season_xp_events_season_idx on public.season_xp_events(season_id);
