-- Keep the pre-existing equivalent index and remove the duplicate created by the first hardening pass.
drop index if exists public.matches_player_created_at_idx;

update public.store_products set title='زي اللاعب الأسطوري',updated_at=now() where product_id='skin_legend_01';
update public.store_products set title='بطاقة الموسم المميز',updated_at=now() where product_id='season_pass_s01';
update public.store_products set title='داعم SUPER GOAL مدى الحياة',updated_at=now() where product_id='ad_free_lifetime';
