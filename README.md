# SUPER GOAL WORLD

Arabic-first arcade football game prototype.

## Run locally

Open `index.html` in a modern browser. For best compatibility, serve this folder over HTTP rather than opening the file directly.

## Publish with GitHub Pages

1. Create a **public** GitHub repository named `super-goal`.
2. Upload `index.html` and `README.md` to the repository root on the `main` branch.
3. Open **Settings → Pages**.
4. Under **Build and deployment**, select **Deploy from a branch**, branch `main`, folder `/ (root)`, then Save.
5. Wait for GitHub Pages to publish. The site URL is usually `https://YOUR-USERNAME.github.io/super-goal/`.

## Latest update — V7

Added daily missions with progress tracking for goals, completed matches, and shots. Players can claim up to 300 coins in daily mission rewards. The game remains an HTML build and still requires full device testing and Android packaging before Google Play release.

## Status

The Android app uses Expo + WebView and Supabase as its only backend. Supabase Auth handles accounts, Postgres stores player profiles, cloud save data, match history and statistics, and private Supabase Realtime channels handle online rooms and gameplay state. The browser-only HTML preview can still use local storage, but the signed-in Android app synchronizes progress to Supabase. Claude room transport has been removed; no Lovable database integration was present in this repository.
