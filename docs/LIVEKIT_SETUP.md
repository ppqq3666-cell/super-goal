# LiveKit voice setup for SUPER GOAL

The native app and Supabase token endpoint are prepared for 1:1 voice on accepted friend matches.

## Create the LiveKit project

1. Open https://cloud.livekit.io/ and create a LiveKit Cloud account.
2. Create a project (a free/development project is enough to begin).
3. Open the project's API keys/settings and copy its WebSocket URL, API key, and API secret.

## Add server credentials to Supabase

Open https://supabase.com/dashboard/project/awhcwgjkgduidsxxgdga/settings/functions and add these Edge Function secrets:

- `LIVEKIT_URL` — the project's `wss://...` URL.
- `LIVEKIT_API_KEY` — LiveKit API key.
- `LIVEKIT_API_SECRET` — LiveKit API secret.

Never put the API secret in the mobile app, GitHub source, or chat messages. The `livekit-token` Edge Function uses it server-side and only issues a short-lived room token to either participant in an accepted, unexpired `game_invites` match.

## Rebuild

LiveKit uses native WebRTC code and cannot run inside Expo Go. Install and test a new EAS development/preview APK after adding the secrets. Existing installed APKs do not contain the new native module.

## Test

1. Sign in on two physical Android devices with two different accounts.
2. Add each other as friends and send a game invitation.
3. Accept the invitation on the second device.
4. Both devices should receive the in-match voice screen.
5. Allow microphone access, confirm each participant can hear the other, then mute/unmute and end the call.

## Current scope

Audio-only, two-player match room. Voice is not enabled for guests or public chat rooms. A production release should add rate limits, user voice-block controls, moderation/reporting, and operational monitoring.
