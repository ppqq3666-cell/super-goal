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
The gameplay is currently the original HTML/Canvas game running inside a native Expo WebView. This is a real installable Expo Android application, but it is not yet a full React Native rewrite of the game engine. Online multiplayer, accounts, cloud saves, payments, ads, and anti-cheat require separate backend/integration work and are not implied by this wrapper.
