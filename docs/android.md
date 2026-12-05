# Orbit for Android

`mobile/` holds a small native Android app (Capacitor 9) that opens Orbit and
adds what a website can't do on a phone.

| Feature | How |
| --- | --- |
| Phone notifications for reminders, deadlines, exams (and optionally classes) | On every launch and resume the app fetches `/api/native/schedule` (next 14 days) and replaces its scheduled local notifications. Edits in Orbit reach the phone on the next open. Notifications fire even when the app is closed. |
| Real alarms in the phone's Clock app (Samsung Clock included) | Alarm icon next to each class on **Timetable** → Android's standard `AlarmClock.ACTION_SET_ALARM`, repeating on that weekday, 15 min before. |
| Back button, tap-to-open | Back navigates inside Orbit; tapping a notification opens the matching page. |

The app loads `https://nustorbit.vercel.app` in a WebView, so web updates
reach the app without reinstalling. Only that origin can use the native
bridge. Your Orbit sign-in lives in the app's own cookie store; Android backup
is disabled for it. Web Push isn't used inside the app (WebViews don't support
it); the web version keeps using Web Push.

## Install on a phone

1. Open the [android-latest release](https://github.com/tehsaad/NustOrbit/releases/tag/android-latest) on the phone and download **Orbit.apk**.
2. Open it and allow your browser to install apps when asked.
3. Sign in to Orbit and allow notifications.

Builds are attached to the release on every push to `main` that touches
`mobile/`. Every workflow run also keeps the APK as an artifact.

## Signing (do this once for painless updates)

Without signing secrets CI builds a **debug-signed** APK. It installs fine, but
each build has a different signature, so installing a newer build requires
uninstalling the old one first. To get updates that install over the top:

```bash
keytool -genkeypair -keystore orbit.jks -storetype PKCS12 -alias orbit -keyalg RSA -keysize 4096 -validity 10000
```

Then add four repository secrets (GitHub → Settings → Secrets and variables → Actions):
`ORBIT_KEYSTORE_BASE64` (output of `base64 -w0 orbit.jks`), `ORBIT_KEYSTORE_PASSWORD`,
`ORBIT_KEY_ALIAS` (`orbit`) and `ORBIT_KEY_PASSWORD`. Keep `orbit.jks` and its
password somewhere safe: losing them means users must reinstall.

## Building locally

Needs Node 24, JDK 21 and the Android SDK.

```bash
cd mobile && npm ci && npx cap sync android && cd android && ./gradlew assembleDebug
```

## iPhone

Not built: an iOS app needs a Mac and a paid Apple developer account. On
iPhone, open Orbit in Safari → Share → **Add to Home Screen**; Web Push works
there once enabled in Integrations.
