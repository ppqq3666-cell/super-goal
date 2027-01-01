# SUPER GOAL monetization setup

The monetization foundation is deployed to the existing Supabase project. The native store and rewarded-ad screen is wired into the Expo account screen. Real transactions remain disabled until the developer-owned Google Play and AdMob accounts are configured.

## Product IDs — create as one-time in-app products in Google Play Console

- skin_legend_01 — permanent cosmetic
- goal_effect_01 — permanent cosmetic
- celebration_01 — permanent cosmetic
- season_pass_s01 — non-consumable entitlement for Season 01
- ad_free_lifetime — non-consumable lifetime entitlement

Do not activate database catalog rows until each matching product exists and is available to the test track. Prices are read from Google Play; they are not hardcoded.

After the products are configured, activate only those products in Supabase:

    update public.store_products
    set is_active = true, updated_at = now()
    where product_id in (
      'skin_legend_01',
      'goal_effect_01',
      'celebration_01',
      'season_pass_s01',
      'ad_free_lifetime'
    );

## Google Play purchase verification

1. In Google Play Console, create and link a Google Cloud service account with the required Play Console permissions to view orders and manage purchases.
2. Enable Google Play Android Developer API for that Cloud project.
3. Store the full service-account JSON as a Supabase Edge Function secret named GOOGLE_PLAY_SERVICE_ACCOUNT_JSON.
4. The app package name is com.supergoal.game. The Edge Function uses this value by default; GOOGLE_PLAY_PACKAGE_NAME may override it if the Android package is intentionally changed.
5. Keep SUPABASE_SERVICE_ROLE_KEY server-side only. Never add it to the Expo app.
6. The verify-play-purchase function verifies the token with Google, hashes the token before storage, applies the entitlement idempotently, then acknowledges the purchase. It defaults to `com.supergoal.game`; set `GOOGLE_PLAY_PACKAGE_NAME` only if you intentionally change the Android package.


## Purchase refunds and revocations (RTDN)

1. In Google Cloud, create a Pub/Sub topic for Google Play notifications.
2. Grant google-play-developer-notifications@system.gserviceaccount.com the Pub/Sub Publisher role on that topic.
3. Create a push subscription that sends messages to:

   https://awhcwgjkgduidsxxgdga.supabase.co/functions/v1/play-rtdn

4. Configure OIDC authentication on the push subscription using a dedicated Google service account. Set the token audience to the exact audience string configured on that subscription.
5. Add these Supabase Edge Function secrets:
   - PLAY_PUBSUB_AUDIENCE — the exact OIDC audience.
   - PLAY_PUBSUB_SERVICE_ACCOUNT_EMAIL — the dedicated push-auth service account email.
   - GOOGLE_PLAY_SERVICE_ACCOUNT_JSON — the Android Publisher service account JSON used by purchase verification.
6. Grant the Android Publisher service account the Play Console permission to view financial reports. The function uses the Voided Purchases API to confirm a refund/cancellation before revoking the entitlement.
7. In Play Console, enable real-time developer notifications and select one-time product notifications and voided purchases. Use the Pub/Sub topic created above.

The endpoint verifies the Pub/Sub OIDC token, checks the notification against the Google Play Voided Purchases API, and then revokes the associated entitlement or purchased cosmetic. Duplicate notifications are safe to retry.

## AdMob rewarded ads

1. Create the Android app in AdMob and replace the test Android App ID in mobile/app.json with the real app ID.
2. Create one Rewarded ad unit. Set its reward item to coins and amount to 50.
3. Enable server-side verification on that ad unit.
4. Set the SSV callback URL to:

   https://awhcwgjkgduidsxxgdga.supabase.co/functions/v1/admob-ssv

5. Add the full ad-unit ID as the Supabase Edge Function secret ADMOB_REWARDED_AD_UNIT_ID.
6. Set EXPO_PUBLIC_ADMOB_REWARDED_UNIT_ID in the EAS build environment to the same ad-unit ID. This value is public and may be bundled in the app.
7. The callback verifies the ECDSA signature against Google's rotating public keys (cached for less than 24 hours), checks the user, reward item and amount, and grants coins once per AdMob transaction ID.

The app currently uses Google's official test App IDs and the rewarded test unit by default. Test ads are not a source of real earnings. Do not grant currency from the client-side ad-earned callback; the verified SSV callback is the authority.

## Build and test

- Install dependencies from mobile/package.json.
- Create an EAS development build (the native IAP and Ads modules do not run in Expo Go).
- Add the app to a Google Play internal testing track and install it from the Play Store using a licensed tester account.
- Test a pending purchase, successful purchase, cancellation, duplicate callback, restore, and a refunded/revoked purchase.
- Test AdMob SSV with the AdMob dashboard test tool before releasing real ad traffic.
- Replace all test AdMob IDs before production release.

## Daily login reward

- Each account can claim 25 free coins once per UTC calendar day.
- The reward is granted by an authenticated Edge Function and a server-side idempotent database transaction; reinstalling the app or changing devices does not reset it.
- The daily reward never requires an ad or purchase.

## Purchase history and account safety

- Players can see their latest verified purchase records in the store screen.
- Google Play restore uses the native store's current available purchases and verifies every token with the server before restoring ownership.
- A refunded or revoked purchase token cannot reactivate an entitlement if an old restore callback is replayed.
- Match submission is capped at eight records per rolling minute per account inside an atomic database lock; idempotency keys cannot be reused across accounts.

## Fairness rules

- No interstitials during or between matches.
- Rewarded ads are always user-initiated and capped at 10 verified rewards per rolling 24 hours.
- Cosmetic purchases do not change speed, hit power, stamina, or match outcomes.
- Free and premium season tracks progress through play; the premium track adds cosmetics and convenience, not competitive stats.
- Season XP is capped at 20 accepted match events per rolling 24 hours. Match results are still client-reported by the existing game engine and are not authoritative esports results.
