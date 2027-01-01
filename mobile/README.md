# SUPER GOAL — Expo Android app

This is the Expo application wrapper for the existing SUPER GOAL game. The complete game HTML is bundled locally in `gameHtml.js`; it does not depend on a hosted website at runtime. The native Android shell provides fullscreen presentation, persistent WebView DOM storage for the game's existing local save data, and Android back handling.

## Requirements
- Node.js LTS
- An Expo account for cloud builds
- EAS CLI: `npm install --global eas-cli`

## Run
```bash
cd mobile
npm install
npx expo install --fix
npx expo start
```

## Android builds
Preview APK for device testing:
```bash
eas login
eas build --platform android --profile preview
```

Google Play App Bundle:
```bash
eas build --platform android --profile production
```

The production profile creates an Android App Bundle (.aab). Upload it to Google Play Console after completing store listing, privacy/data safety declarations, content rating, target API requirements, signing, and required testing.

## Important
The gameplay remains the original HTML/Canvas engine inside the Expo WebView. Supabase now provides real email/password accounts, verified sessions stored with Expo SecureStore, cloud player profiles, public leaderboard data, match history, and an authenticated Edge Function for recording results. The in-game bot challenge offers three AI opponents with separate difficulty levels. The current online room transport still uses the existing Claude room integration; it has not yet been replaced with a dedicated authoritative multiplayer server. Client-reported match scores are rate-limited and stored server-side, but are not tamper-proof esports results.
