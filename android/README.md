# Grouh Management Android app

A thin native shell around the hosted management website (it needs the
internet; it isn't an offline app) that adds call-style urgent task alerts:

| App state | What happens |
|---|---|
| Open, on screen | The incoming-task screen opens straight away: default ringtone, vibration, Answer / Dismiss. |
| In the background, closed, or screen locked | A ringing, vibrating notification (looping until handled, up to 60 s). If Android allows full-screen alerts it opens the incoming-task screen over the lock screen; otherwise it shows as a heads-up notification with Answer / Dismiss. |

Answer opens the task (`/tasks?incomingTask=<id>`); Dismiss stops the sound and vibration.

**Android has the final say.** Silent mode, Do Not Disturb, battery savers and
the user's notification settings can mute or delay alerts. Full-screen alerts
need the user's permission on Android 14+ and are only allowed for alarm and
calling use; the app asks with an explanation and falls back to the heads-up
notification. **If the app is force-stopped** (Settings → Apps → Force stop),
Android delivers no alerts until the app is opened again.

## Build (Android Studio)

1. Install **Android Studio** (it includes the JDK 17+, Android SDK and Gradle).
2. Open the `android/` folder. If it asks to create the Gradle wrapper / sync, accept.
3. Create `android/local.properties` (copy `local.properties.example`):
   ```
   sdk.dir=C\:\\Users\\<you>\\AppData\\Local\\Android\\Sdk
   WEB_APP_URL=https://<your deployed management site>
   ```
4. Firebase (Firebase console → your project → Add app → Android):
   - package name **`com.grouhacademy.management`**
   - download **`google-services.json`** into **`android/app/`** (it's not secret, but keep it out of public repos).
5. Build → **Build APK(s)**. The debug APK is at
   `android/app/build/outputs/apk/debug/app-debug.apk`.
6. Install it on the phone, open it, sign in, and accept the notification
   and full-screen prompts. Signing in registers the phone with your account.

For a release APK / Play Store build you also need a signing key
(Build → Generate Signed App Bundle/APK). Keep the keystore and its
passwords out of the repository.

## Server settings (Vercel → Project → Settings → Environment Variables)

- `FIREBASE_SERVICE_ACCOUNT_JSON`: Firebase console → Project settings →
  Service accounts → Generate new private key; paste the whole JSON file's
  contents as the value. **Never commit it or send it in chat.**
- `FIREBASE_PROJECT_ID`: the Firebase project ID (optional; read from the JSON).
- `CRON_SECRET`, VAPID keys: see `.env.example`.
- The every-minute scheduler: `prisma/sql/urgent-alarm-scheduler.sql`.

## Test checklist

Create an urgent task for the phone's user (immediate, then scheduled 2 min
ahead) with the app: open · in the background · swiped away (closed) ·
screen locked · full-screen permission off (expect the heads-up fallback).
Check Answer opens the task and Dismiss stops sound and vibration.
