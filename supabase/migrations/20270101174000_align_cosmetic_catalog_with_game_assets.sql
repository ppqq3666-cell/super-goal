update public.store_products
set title='طقم الاحتفال',description='طقم تجميلي حصري لا يغيّر خصائص اللاعب.',updated_at=now()
where product_id='celebration_01';
update public.store_products
set title='كرة الشفق',description='مظهر تجميلي للكرة فقط ولا يغيّر سرعتها أو سلوكها.',updated_at=now()
where product_id='goal_effect_01';
update public.store_products
set description='تعطيل عروض الإعلانات الاختيارية مع شارة وزي داعم دائم.',updated_at=now()
where product_id='ad_free_lifetime';
