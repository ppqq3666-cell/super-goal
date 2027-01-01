create table if not exists public.store_products (
 product_id text primary key, product_type text not null check(product_type in ('cosmetic','season_pass','ad_free_lifetime')),
 title text not null, description text not null default '', is_active boolean not null default false,
 sort_order integer not null default 0, metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(metadata)='object'),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 constraint store_products_id_length check(char_length(product_id) between 3 and 100)
);
create table if not exists public.player_wallets (
 user_id uuid primary key references auth.users(id) on delete cascade,
 coins bigint not null default 0 check(coins>=0), updated_at timestamptz not null default now()
);
create table if not exists public.wallet_ledger (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 delta bigint not null check(delta<>0), event_type text not null check(event_type in ('rewarded_ad','season_reward','mission_reward','admin_adjustment')),
 event_id text not null, metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(metadata)='object'),
 created_at timestamptz not null default now(), constraint wallet_ledger_event_unique unique(user_id,event_type,event_id)
);
create index if not exists wallet_ledger_user_created_idx on public.wallet_ledger(user_id,created_at desc);
create table if not exists public.purchase_transactions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 platform text not null default 'google_play' check(platform in ('google_play')),
 product_id text not null references public.store_products(product_id),
 purchase_token_sha256 text not null unique check(purchase_token_sha256 ~ '^[0-9a-f]{64}$'),
 platform_order_id text, purchase_state text not null default 'pending' check(purchase_state in ('pending','purchased','cancelled','refunded','revoked')),
 verification_status text not null default 'pending' check(verification_status in ('pending','verified','rejected')),
 purchased_at timestamptz, verified_at timestamptz,
 platform_metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(platform_metadata)='object'),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index if not exists purchase_transactions_user_created_idx on public.purchase_transactions(user_id,created_at desc);
create index if not exists purchase_transactions_order_idx on public.purchase_transactions(platform_order_id) where platform_order_id is not null;
create table if not exists public.player_entitlements (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade,
 product_id text not null references public.store_products(product_id),
 source_transaction_id uuid references public.purchase_transactions(id) on delete set null,
 is_active boolean not null default true, granted_at timestamptz not null default now(),
 expires_at timestamptz, revoked_at timestamptz, constraint player_entitlements_user_product_unique unique(user_id,product_id)
);
create index if not exists player_entitlements_user_active_idx on public.player_entitlements(user_id,product_id) where is_active=true;
create table if not exists public.player_inventory (
 user_id uuid not null references auth.users(id) on delete cascade, product_id text not null references public.store_products(product_id),
 acquisition_source text not null check(acquisition_source in ('purchase','season_reward','admin_grant')),
 source_reference text, acquired_at timestamptz not null default now(), primary key(user_id,product_id)
);
create index if not exists player_inventory_product_idx on public.player_inventory(product_id);
create table if not exists public.rewarded_ad_events (
 transaction_id text primary key, user_id uuid not null references auth.users(id) on delete cascade,
 ad_unit_id text not null, reward_item text not null, reward_amount integer not null check(reward_amount>0),
 verified_at timestamptz not null default now(),
 verification_metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(verification_metadata)='object')
);
create index if not exists rewarded_ad_events_user_verified_idx on public.rewarded_ad_events(user_id,verified_at desc);
create table if not exists public.game_seasons (
 season_id text primary key, title text not null, starts_at timestamptz not null, ends_at timestamptz not null,
 is_active boolean not null default false, created_at timestamptz not null default now(),
 constraint game_seasons_dates_check check(ends_at>starts_at)
);
create index if not exists game_seasons_active_dates_idx on public.game_seasons(is_active,starts_at,ends_at);
create table if not exists public.season_rewards (
 id uuid primary key default gen_random_uuid(), season_id text not null references public.game_seasons(season_id) on delete cascade,
 track text not null check(track in ('free','premium')), level integer not null check(level>0),
 reward_type text not null check(reward_type in ('coins','cosmetic')), coins integer, product_id text references public.store_products(product_id),
 created_at timestamptz not null default now(),
 constraint season_rewards_shape_check check((reward_type='coins' and coins is not null and coins>0 and product_id is null) or (reward_type='cosmetic' and coins is null and product_id is not null)),
 constraint season_rewards_level_unique unique(season_id,track,level)
);
create table if not exists public.season_progress (
 user_id uuid not null references auth.users(id) on delete cascade, season_id text not null references public.game_seasons(season_id) on delete cascade,
 xp bigint not null default 0 check(xp>=0), updated_at timestamptz not null default now(), primary key(user_id,season_id)
);
create index if not exists season_progress_season_xp_idx on public.season_progress(season_id,xp desc);
create table if not exists public.season_xp_events (
 user_id uuid not null references auth.users(id) on delete cascade, season_id text not null references public.game_seasons(season_id) on delete cascade,
 event_id text not null, xp integer not null check(xp>0), created_at timestamptz not null default now(), primary key(user_id,season_id,event_id)
);
create table if not exists public.season_claims (
 user_id uuid not null references auth.users(id) on delete cascade, season_id text not null references public.game_seasons(season_id) on delete cascade,
 track text not null check(track in ('free','premium')), level integer not null check(level>0),
 reward_id uuid not null references public.season_rewards(id), claimed_at timestamptz not null default now(),
 primary key(user_id,season_id,track,level)
);
create index if not exists season_claims_user_season_idx on public.season_claims(user_id,season_id);
alter table public.store_products enable row level security;
alter table public.player_wallets enable row level security;
alter table public.wallet_ledger enable row level security;
alter table public.purchase_transactions enable row level security;
alter table public.player_entitlements enable row level security;
alter table public.player_inventory enable row level security;
alter table public.rewarded_ad_events enable row level security;
alter table public.game_seasons enable row level security;
alter table public.season_rewards enable row level security;
alter table public.season_progress enable row level security;
alter table public.season_xp_events enable row level security;
alter table public.season_claims enable row level security;
drop policy if exists "Active store products are public" on public.store_products;
create policy "Active store products are public" on public.store_products for select to anon,authenticated using(is_active=true);
drop policy if exists "Active seasons are public" on public.game_seasons;
create policy "Active seasons are public" on public.game_seasons for select to anon,authenticated using(is_active=true);
drop policy if exists "Rewards for active seasons are public" on public.season_rewards;
create policy "Rewards for active seasons are public" on public.season_rewards for select to anon,authenticated using(exists(select 1 from public.game_seasons s where s.season_id=season_rewards.season_id and s.is_active=true));
drop policy if exists "Players read own wallet" on public.player_wallets;
create policy "Players read own wallet" on public.player_wallets for select to authenticated using((select auth.uid())=user_id);
drop policy if exists "Players read own wallet ledger" on public.wallet_ledger;
create policy "Players read own wallet ledger" on public.wallet_ledger for select to authenticated using((select auth.uid())=user_id);
drop policy if exists "Players read own entitlements" on public.player_entitlements;
create policy "Players read own entitlements" on public.player_entitlements for select to authenticated using((select auth.uid())=user_id);
drop policy if exists "Players read own inventory" on public.player_inventory;
create policy "Players read own inventory" on public.player_inventory for select to authenticated using((select auth.uid())=user_id);
drop policy if exists "Players read own season progress" on public.season_progress;
create policy "Players read own season progress" on public.season_progress for select to authenticated using((select auth.uid())=user_id);
drop policy if exists "Players read own season claims" on public.season_claims;
create policy "Players read own season claims" on public.season_claims for select to authenticated using((select auth.uid())=user_id);
revoke all on public.store_products,public.player_wallets,public.wallet_ledger,public.purchase_transactions,public.player_entitlements,public.player_inventory,public.rewarded_ad_events,public.game_seasons,public.season_rewards,public.season_progress,public.season_xp_events,public.season_claims from anon,authenticated;
grant select on public.store_products,public.game_seasons,public.season_rewards to anon,authenticated;
grant select on public.player_wallets,public.wallet_ledger,public.player_entitlements,public.player_inventory,public.season_progress,public.season_claims to authenticated;
create schema if not exists private;
revoke all on schema private from public,anon,authenticated;
grant usage on schema private to service_role;
create or replace function private.create_player_wallet_for_new_user() returns trigger language plpgsql security definer set search_path='' as $$
begin insert into public.player_wallets(user_id) values(new.id) on conflict(user_id) do nothing; return new; end; $$;
revoke all on function private.create_player_wallet_for_new_user() from public,anon,authenticated;
drop trigger if exists on_auth_user_created_player_wallet on auth.users;
create trigger on_auth_user_created_player_wallet after insert on auth.users for each row execute function private.create_player_wallet_for_new_user();
insert into public.player_wallets(user_id) select id from auth.users on conflict(user_id) do nothing;
insert into public.store_products(product_id,product_type,title,description,sort_order,is_active) values
('skin_legend_01','cosmetic','Legendary Player Skin','مظهر تجميلي أسطوري لا يمنح أفضلية في اللعب.',10,false),
('goal_effect_01','cosmetic','Golden Goal Effect','مؤثر بصري للهدف فقط.',20,false),
('celebration_01','cosmetic','Signature Celebration','احتفال خاص بعد تسجيل الهدف.',30,false),
('season_pass_s01','season_pass','Season 01 Premium Pass','يفتح مسار المكافآت المميز للموسم الأول.',40,false),
('ad_free_lifetime','ad_free_lifetime','Ad-free Supporter','تعطيل عروض الإعلانات الاختيارية مع شارة وزي داعم دائم.',50,false)
on conflict(product_id) do nothing;
insert into public.game_seasons(season_id,title,starts_at,ends_at,is_active) values('season_01','SUPER GOAL — Season 01',now(),now()+interval '30 days',true) on conflict(season_id) do nothing;
insert into public.season_rewards(season_id,track,level,reward_type,coins,product_id) values
('season_01','free',1,'coins',50,null),('season_01','free',5,'cosmetic',null,'skin_legend_01'),('season_01','free',10,'coins',250,null),
('season_01','premium',1,'cosmetic',null,'celebration_01'),('season_01','premium',5,'cosmetic',null,'goal_effect_01'),('season_01','premium',10,'coins',500,null)
on conflict(season_id,track,level) do nothing;
