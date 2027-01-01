import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useIAP } from 'expo-iap';
import mobileAds, { AdsConsent, TestIds, useRewardedAd } from 'react-native-google-mobile-ads';
import { supabase } from '../lib/supabase';

const STORE_ITEMS = [
  { id: 'skin_legend_01', title: 'زي اللاعب الأسطوري', description: 'مظهر فقط، بلا أي أفضلية تنافسية.', kind: 'cosmetic' },
  { id: 'goal_effect_01', title: 'كرة الشفق', description: 'مظهر تجميلي للكرة فقط.', kind: 'cosmetic' },
  { id: 'celebration_01', title: 'طقم الاحتفال', description: 'طقم تجميلي حصري لا يغيّر خصائص اللاعب.', kind: 'cosmetic' },
  { id: 'season_pass_s01', title: 'بطاقة الموسم المميز', description: 'تفتح مسار مكافآت الموسم الأول.', kind: 'season_pass' },
  { id: 'ad_free_lifetime', title: 'داعم SUPER GOAL مدى الحياة', description: 'شارة داعم وزي حصري وتعطيل عروض الإعلانات.', kind: 'ad_free_lifetime' },
];
const STORE_IDS = STORE_ITEMS.map((item) => item.id);

export default function MonetizationScreen({ user, onClose, onInventoryChanged }) {
  const [wallet, setWallet] = useState(0);
  const [adRewardsToday, setAdRewardsToday] = useState(0);
  const [activeProducts, setActiveProducts] = useState([]);
  const [entitlements, setEntitlements] = useState([]);
  const [season, setSeason] = useState(null);
  const [rewards, setRewards] = useState([]);
  const [xp, setXp] = useState(0);
  const [claims, setClaims] = useState([]);
  const [refreshing, setRefreshing] = useState(true);
  const [busyProduct, setBusyProduct] = useState('');
  const [adsReady, setAdsReady] = useState(false);
  const [adMessage, setAdMessage] = useState('');
  const finishTransactionRef = useRef(null);
  const processingPurchases = useRef(new Set());
  const restoreRequested = useRef(false);

  const refresh = useCallback(async () => {
    if (!user?.id) return;
    const [walletResult, productResult, entitlementResult, inventoryResult, adEventsResult, seasonResult, rewardResult, progressResult, claimsResult] = await Promise.all([
      supabase.from('player_wallets').select('coins').eq('user_id', user.id).maybeSingle(),
      supabase.from('store_products').select('product_id').eq('is_active', true),
      supabase.from('player_entitlements').select('product_id,is_active,expires_at,revoked_at').eq('user_id', user.id).eq('is_active', true),
      supabase.from('player_inventory').select('product_id').eq('user_id', user.id),
      supabase.from('rewarded_ad_events').select('transaction_id').eq('user_id', user.id).gte('verified_at', new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()),
      supabase.from('game_seasons').select('season_id,title,starts_at,ends_at').eq('is_active', true).order('starts_at', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('season_rewards').select('id,season_id,track,level,reward_type,coins,product_id').order('level'),
      supabase.from('season_progress').select('xp').eq('user_id', user.id),
      supabase.from('season_claims').select('season_id,track,level').eq('user_id', user.id),
    ]);
    const failed = [walletResult, productResult, entitlementResult, inventoryResult, adEventsResult, seasonResult, rewardResult, progressResult, claimsResult].find((result) => result.error);
    if (failed?.error) throw failed.error;
    setWallet(walletResult.data?.coins || 0);
    setAdRewardsToday((adEventsResult.data || []).length);
    setActiveProducts((productResult.data || []).map((row) => row.product_id));
    setEntitlements(entitlementResult.data || []);
    const ownedProducts = [...new Set([...(inventoryResult.data || []).map((row) => row.product_id), ...(entitlementResult.data || []).map((row) => row.product_id)])];
    onInventoryChanged?.(ownedProducts);
    setSeason(seasonResult.data || null);
    setRewards(rewardResult.data || []);
    setXp((progressResult.data || []).reduce((sum, row) => sum + Number(row.xp || 0), 0));
    setClaims(claimsResult.data || []);
  }, [user?.id, onInventoryChanged]);

  useEffect(() => {
    let active = true;
    refresh().catch((error) => Alert.alert('المتجر', error.message || 'تعذر تحميل بيانات المتجر.'))
      .finally(() => { if (active) setRefreshing(false); });
    return () => { active = false; };
  }, [refresh]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const consent = await AdsConsent.gatherConsent();
        if (consent.canRequestAds) {
          await mobileAds().initialize();
          if (active) setAdsReady(true);
        }
      } catch (error) {
        console.warn('Ad consent / initialization unavailable:', error);
      }
    })();
    return () => { active = false; };
  }, []);

  const processPurchase = useCallback(async (purchase) => {
    const token = purchase?.purchaseToken;
    const productId = purchase?.productId;
    if (!token || !productId) {
      Alert.alert('الشراء', 'لم نستلم رمز عملية الشراء من Google Play. لم نمنح أي عنصر.');
      return;
    }
    const purchaseKey = productId + ':' + token;
    if (processingPurchases.current.has(purchaseKey)) return;
    processingPurchases.current.add(purchaseKey);
    setBusyProduct(productId);
    try {
      const { data, error } = await supabase.functions.invoke('verify-play-purchase', {
        body: { product_id: productId, purchase_token: token },
      });
      if (error || !data?.ok) throw new Error(data?.error || error?.message || 'تعذر التحقق من الشراء.');
      if (finishTransactionRef.current) {
        await finishTransactionRef.current({ purchase, isConsumable: false });
      }
      await refresh();
      Alert.alert('تم الشراء بنجاح', 'تم التحقق من عملية الشراء وإضافة المنتج إلى حسابك.');
      return;
    } catch (error) {
      Alert.alert('التحقق من الشراء', error.message || 'سنحاول التحقق مجدداً عند فتح المتجر.');
      return;
    } finally {
      processingPurchases.current.delete(purchaseKey);
      setBusyProduct('');
    }
  }, [refresh]);

  const {
    connected,
    products: iapProducts,
    availablePurchases,
    fetchProducts,
    requestPurchase,
    finishTransaction,
    getAvailablePurchases,
  } = useIAP({
    onPurchaseSuccess: (purchase) => processPurchase(purchase),
    onPurchaseError: (error) => {
      if (error?.code !== 'UserCancelled' && error?.code !== 'user-cancelled') {
        Alert.alert('تعذر إكمال الشراء', error?.message || 'حاول مرة أخرى.');
      }
    },
  });

  finishTransactionRef.current = finishTransaction;

  useEffect(() => {
    if (connected) fetchProducts({ skus: STORE_IDS, type: 'in-app' }).catch((error) => {
      console.warn('Could not load Google Play products:', error);
    });
  }, [connected, fetchProducts]);

  useEffect(() => {
    if (!restoreRequested.current || !availablePurchases?.length) return;
    restoreRequested.current = false;
    (async () => {
      for (const purchase of availablePurchases) await processPurchase(purchase);
      await refresh();
      Alert.alert('استعادة المشتريات', 'اكتمل فحص مشتريات حساب Google Play.');
    })();
  }, [availablePurchases, processPurchase, refresh]);

  const { status: adStatus, show: showRewardedAd, load: loadRewardedAd, retry: retryRewardedAd, earnedReward } = useRewardedAd({
    adUnitId: process.env.EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID || TestIds.REWARDED,
    autoLoad: false,
    requestOptions: {
      serverSideVerificationOptions: {
        userId: user.id,
        customData: 'supergoal-coins-50-v1',
      },
    },
  });

  useEffect(() => {
    if (adsReady) loadRewardedAd();
  }, [adsReady, loadRewardedAd]);

  useEffect(() => {
    if (!earnedReward) return;
    setAdMessage('تم إكمال الإعلان. يجري التحقق من المكافأة على الخادم...');
    let attempts = 0;
    const poll = async () => {
      attempts += 1;
      await refresh();
      if (attempts < 4) setTimeout(poll, 1800);
      else setAdMessage('إذا لم يظهر الرصيد بعد، أعد فتح المتجر بعد لحظات.');
    };
    setTimeout(poll, 1800);
  }, [earnedReward, refresh]);

  const buy = async (productId) => {
    if (!activeProducts.includes(productId)) {
      Alert.alert('المنتج غير مفعّل بعد', 'يجب أولاً إنشاء هذا المنتج وتفعيله في Google Play Console. لن يتم خصم أي مبلغ.');
      return;
    }
    const product = iapProducts.find((item) => item.id === productId);
    if (!connected || !product) {
      Alert.alert('المتجر غير متاح', 'تعذر جلب سعر المنتج من Google Play. تأكد من تثبيت نسخة اختبار من Play Console.');
      return;
    }
    setBusyProduct(productId);
    try {
      await requestPurchase({ request: { google: { skus: [productId] } }, type: 'in-app' });
    } catch (error) {
      Alert.alert('الشراء', error.message || 'تعذر بدء عملية الشراء.');
      setBusyProduct('');
    }
  };

  const restore = async () => {
    if (!connected) return Alert.alert('استعادة المشتريات', 'اتصل بمتجر Google Play أولاً.');
    restoreRequested.current = true;
    setAdMessage('جارٍ فحص مشتريات Google Play...');
    try {
      await getAvailablePurchases();
      setTimeout(async () => {
        if (!restoreRequested.current) return;
        restoreRequested.current = false;
        await refresh();
        setAdMessage('');
        Alert.alert('استعادة المشتريات', 'انتهى الفحص. تم تحديث المزايا المرتبطة بحسابك.');
      }, 2500);
    } catch (error) {
      restoreRequested.current = false;
      setAdMessage('');
      Alert.alert('استعادة المشتريات', error.message || 'تعذرت الاستعادة.');
    }
  };

  const claimReward = async (track, level) => {
    if (!season) return;
    setBusyProduct('claim:' + track + ':' + level);
    try {
      const { data, error } = await supabase.functions.invoke('claim-season-reward', {
        body: { season_id: season.season_id, track, level },
      });
      if (error || !data?.ok) throw new Error(data?.error || error?.message || 'تعذر استلام المكافأة.');
      await refresh();
      Alert.alert('مبروك!', data.reward_type === 'coins' ? 'أضيفت العملات إلى رصيدك.' : 'تمت إضافة العنصر إلى مخزونك.');
    } catch (error) {
      Alert.alert('مكافآت الموسم', error.message || 'تعذر استلام المكافأة.');
    } finally {
      setBusyProduct('');
    }
  };

  const hasLifetime = entitlements.some((item) => item.product_id === 'ad_free_lifetime' && item.is_active && !item.revoked_at);
  const hasPremium = entitlements.some((item) => item.product_id === 'season_pass_s01' && item.is_active && !item.revoked_at);
  const claimedKey = (track, level) => claims.some((item) => item.season_id === season?.season_id && item.track === track && item.level === level);
  const productPrice = (id) => {
    const product = iapProducts.find((item) => item.id === id);
    return product?.displayPrice || product?.localizedPrice || '';
  };

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.logo}>SUPER GOAL</Text>
        <Text style={styles.title}>المتجر والمكافآت</Text>
        <View style={styles.wallet}>
          <Text style={styles.walletLabel}>رصيد العملات</Text>
          <Text style={styles.walletValue}>🪙 {Number(wallet).toLocaleString('en-US')}</Text>
        </View>

        <Text style={styles.section}>المتجر التجميلي</Text>
        <Text style={styles.note}>كل المنتجات تجميلية ولا تمنح أي أفضلية في المباريات.</Text>
        {STORE_ITEMS.map((item) => {
          const price = productPrice(item.id);
          const enabled = activeProducts.includes(item.id) && Boolean(price);
          return (
            <View key={item.id} style={styles.product}>
              <View style={styles.productInfo}>
                <Text style={styles.productTitle}>{item.title}</Text>
                <Text style={styles.productDescription}>{item.description}</Text>
                <Text style={styles.price}>{price || 'قريباً'}</Text>
              </View>
              <TouchableOpacity style={[styles.buyButton, (!enabled || busyProduct === item.id) && styles.disabled]}
                disabled={!enabled || Boolean(busyProduct)} onPress={() => buy(item.id)}>
                <Text style={styles.buyText}>{busyProduct === item.id ? '...' : enabled ? 'شراء' : 'غير متاح'}</Text>
              </TouchableOpacity>
            </View>
          );
        })}

        <Text style={styles.section}>الإعلانات الاختيارية</Text>
        {hasLifetime ? (
          <Text style={styles.success}>⭐ حسابك داعم مدى الحياة. عروض الإعلانات متوقفة.</Text>
        ) : (
          <View style={styles.adCard}>
            <Text style={styles.productTitle}>شاهد إعلاناً واحصل على 50 عملة ({adRewardsToday}/10 خلال 24 ساعة)</Text>
            <Text style={styles.productDescription}>اختياري بالكامل. لن يظهر إعلان أثناء المباراة أو دون طلبك.</Text>
            <TouchableOpacity style={[styles.adButton, adStatus !== 'loaded' && styles.disabled]}
              disabled={adStatus !== 'loaded' || adRewardsToday >= 10} onPress={() => { setAdMessage(''); showRewardedAd(); }}>
              <Text style={styles.buyText}>{adRewardsToday >= 10 ? 'اكتمل الحد اليومي' : adStatus === 'loaded' ? '▶ مشاهدة الإعلان' : adStatus === 'loading' ? 'جارٍ تحميل الإعلان...' : 'الإعلان غير جاهز'}</Text>
            </TouchableOpacity>
            {(adStatus === 'no-fill' || adStatus === 'error') && (
              <TouchableOpacity onPress={retryRewardedAd}><Text style={styles.link}>إعادة المحاولة</Text></TouchableOpacity>
            )}
            {!!adMessage && <Text style={styles.note}>{adMessage}</Text>}
            {!adsReady && <Text style={styles.note}>الإعلانات غير متاحة قبل اكتمال إعداد الموافقة.</Text>}
          </View>
        )}

        <Text style={styles.section}>الموسم الحالي</Text>
        {season ? (
          <>
            <View style={styles.seasonCard}>
              <Text style={styles.seasonTitle}>{season.title}</Text>
              <Text style={styles.seasonXp}>خبرتك الموسمية: {xp} XP</Text>
              <Text style={styles.productDescription}>كل مستوى يحتاج 100 نقطة خبرة. الحد اليومي يمنع استغلال النظام.</Text>
            </View>
            {['free', 'premium'].map((track) => (
              <View key={track} style={styles.track}>
                <Text style={styles.trackTitle}>{track === 'free' ? 'المسار المجاني' : 'المسار المميز'}</Text>
                {track === 'premium' && !hasPremium && <Text style={styles.note}>افتح بطاقة الموسم لاستلام مكافآت هذا المسار.</Text>}
                {rewards.filter((reward) => reward.season_id === season.season_id && reward.track === track).map((reward) => {
                  const isClaimed = claimedKey(track, reward.level);
                  const reached = xp >= reward.level * 100;
                  const canClaim = reached && !isClaimed && (track === 'free' || hasPremium);
                  const rewardLabel = reward.reward_type === 'coins' ? reward.coins + ' عملة' : STORE_ITEMS.find((item) => item.id === reward.product_id)?.title || reward.product_id;
                  return (
                    <View key={reward.id} style={styles.rewardRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.productTitle}>المستوى {reward.level}</Text>
                        <Text style={styles.productDescription}>{rewardLabel}</Text>
                      </View>
                      <TouchableOpacity disabled={!canClaim || Boolean(busyProduct)}
                        style={[styles.claimButton, !canClaim && styles.disabled]}
                        onPress={() => claimReward(track, reward.level)}>
                        <Text style={styles.buyText}>{isClaimed ? 'تم الاستلام' : canClaim ? 'استلام' : 'مقفل'}</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            ))}
          </>
        ) : <Text style={styles.note}>لا يوجد موسم نشط حالياً.</Text>}

        <TouchableOpacity style={styles.secondary} onPress={restore}><Text style={styles.secondaryText}>استعادة مشترياتي من Google Play</Text></TouchableOpacity>
        <TouchableOpacity style={styles.secondary} onPress={() => refresh().catch((error) => Alert.alert('تحديث', error.message))}><Text style={styles.secondaryText}>تحديث الرصيد والمكافآت</Text></TouchableOpacity>
        <TouchableOpacity style={styles.close} onPress={onClose}><Text style={styles.closeText}>العودة إلى اللعبة</Text></TouchableOpacity>
        {refreshing && <ActivityIndicator color="#ffd23a" style={{ marginTop: 12 }} />}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#080d2b' },
  content: { padding: 18, paddingTop: 42, paddingBottom: 36 },
  logo: { color: '#ffd23a', fontSize: 27, fontWeight: '900', fontStyle: 'italic', textAlign: 'center' },
  title: { color: '#fff', fontSize: 24, fontWeight: '900', textAlign: 'center', marginTop: 8, marginBottom: 16 },
  wallet: { backgroundColor: '#1a2a69', borderRadius: 15, padding: 15, alignItems: 'center' },
  walletLabel: { color: '#c5d0ff', fontWeight: '700' },
  walletValue: { color: '#ffd23a', fontSize: 25, fontWeight: '900', marginTop: 4 },
  section: { color: '#ffd23a', fontSize: 19, fontWeight: '900', textAlign: 'right', marginTop: 23, marginBottom: 8 },
  note: { color: '#b8c5ff', textAlign: 'right', fontSize: 12, lineHeight: 19, marginBottom: 8 },
  product: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#17245e', padding: 13, borderRadius: 13, marginTop: 8, gap: 10 },
  productInfo: { flex: 1 },
  productTitle: { color: '#fff', fontWeight: '900', textAlign: 'right', fontSize: 14 },
  productDescription: { color: '#bdc9ff', textAlign: 'right', fontSize: 11, marginTop: 5, lineHeight: 17 },
  price: { color: '#ffd23a', textAlign: 'right', fontWeight: '900', marginTop: 6 },
  buyButton: { backgroundColor: '#ffca35', paddingHorizontal: 15, paddingVertical: 10, borderRadius: 10 },
  buyText: { color: '#2c1b00', fontWeight: '900', fontSize: 12 },
  disabled: { opacity: 0.45 },
  adCard: { backgroundColor: '#13275c', borderRadius: 14, padding: 14, gap: 9 },
  adButton: { backgroundColor: '#2cba6b', borderRadius: 10, padding: 13, alignItems: 'center' },
  link: { color: '#ffd23a', textAlign: 'center', fontWeight: '800', padding: 8 },
  success: { color: '#69e59a', textAlign: 'right', fontWeight: '800', padding: 12, backgroundColor: '#102e36', borderRadius: 12 },
  seasonCard: { backgroundColor: '#1a2a69', borderRadius: 14, padding: 14, marginBottom: 10 },
  seasonTitle: { color: '#fff', fontSize: 17, fontWeight: '900', textAlign: 'right' },
  seasonXp: { color: '#ffd23a', textAlign: 'right', fontWeight: '900', marginTop: 8 },
  track: { backgroundColor: '#101a49', borderRadius: 14, padding: 12, marginTop: 9 },
  trackTitle: { color: '#ffd23a', fontSize: 16, fontWeight: '900', textAlign: 'right', marginBottom: 8 },
  rewardRow: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: '#34457e', paddingVertical: 10, gap: 10 },
  claimButton: { backgroundColor: '#ffca35', paddingHorizontal: 12, paddingVertical: 9, borderRadius: 9 },
  secondary: { backgroundColor: '#293b86', padding: 14, borderRadius: 12, alignItems: 'center', marginTop: 12 },
  secondaryText: { color: '#fff', fontWeight: '800' },
  close: { padding: 15, alignItems: 'center', marginTop: 12 },
  closeText: { color: '#fff', fontWeight: '900' },
});
