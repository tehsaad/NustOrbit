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

## Background notifications (Firebase)

Without Firebase, the app shows new marks and submission updates when you
open it. With Firebase Cloud Messaging (free), Orbit pushes them to the phone
**even when the app is closed**, right after the background sync finds them.
Reminders, deadlines, exams and classes stay exact local notifications either way.

One-time setup (about 5 minutes, needs your Google account):

1. Go to <https://console.firebase.google.com> → **Create a project** (any name, e.g. `orbit`). Google Analytics is not needed.
2. In the project: **Add app → Android**. Package name: `io.github.tehsaad.orbit`. Skip the SDK steps.
3. Download **google-services.json**. Either commit it as `mobile/android/app/google-services.json`
   (it identifies the app; it is not a secret) or save its contents as the GitHub secret `GOOGLE_SERVICES_JSON`.
   The next Android build then includes Firebase.
4. **Project settings → Service accounts → Generate new private key.** This JSON *is* a secret:
   in Vercel → Project → Settings → Environment Variables, add `FIREBASE_SERVICE_ACCOUNT`
   (Production, Sensitive) with the whole JSON as the value, then redeploy. Never commit or share it.
5. Install the new APK, open it, sign in and allow notifications. The phone registers itself;
   **Integrations → Browser notifications → Send test** now also reaches the phone.

How it works: the app registers its FCM token at `/api/push/fcm`; the server
sends through the FCM HTTP v1 API with the service account (no Firebase SDK on
the server) and removes tokens Firebase reports as unregistered.

## Install on a phone

1. Open the [android-latest release](https://github.com/tehsaad/NustOrbit/releases/tag/android-latest) on the phone and download **Orbit.apk**.
2. Open it and allow your browser to install apps when asked.
3. Sign in to Orbit and allow notifications.

Builds are attached to the release on every push to `main` that touches
`mobile/`. Every workflow run also keeps the APK as an artifact.

## Updates

- **Most updates need nothing.** The app loads the Orbit website, so new features and fixes appear the next time you open it.
- **New app builds** (native changes) are announced inside the app: an *Update available* banner appears; tap **Update**, open the download and choose **Update**. Android installs it over the old app and keeps your sign-in, because every build is signed with the same key.
- The banner reads `version.json`, which CI publishes next to `Orbit.apk` in the android-latest release, via `/api/app/latest`. It only ever offers APKs from this repository's release.

## Signing (do this once for painless updates)

Add two repository secrets (Settings → Secrets and variables → Actions → New repository secret):
`ORBIT_KEYSTORE_BASE64` (the keystore file, base64) and `ORBIT_KEYSTORE_PASSWORD`. Optional: `ORBIT_KEY_ALIAS` (default `orbit`) and
`ORBIT_KEY_PASSWORD` (default: the keystore password). Every build is then release-signed with the same key. The first signed build
needs one uninstall of the old debug build; after that, updates install in place. Keep a private backup of the keystore: losing it
means one more reinstall. The keystore never goes into the repository.

### Older instructions (own keystore)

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

## Play Protect and Android's developer verification

What the app already does so Android doesn't treat it as suspicious:

- **One permanent release key.** Every build from `main` is release-signed with the same key (APK signature schemes v2/v3), not a debug key. `version.json` shows `"signing": "release"` and the certificate's SHA-256 (`signer`).
- **Release build:** not debuggable, code shrunk with R8, web debugging off, HTTPS only (`usesCleartextTraffic="false"`).
- **Targets the latest Android** (`targetSdkVersion` 37), so there's no "built for an older version of Android" warning.
- **Only ordinary permissions:** internet, notifications, restart (to re-schedule reminders), and adding an alarm to the Clock app when you tap the alarm button. Nothing sensitive: no SMS, contacts, location, accessibility, package installs, or exact alarms (`SCHEDULE_EXACT_ALARM` is removed from the final manifest; notifications are scheduled inexactly).
- **No hidden code:** the app shows the Orbit website and never downloads or installs anything itself. Updates are an ordinary APK download you open yourself.

What code can't control:

- **Installing from outside Google Play:** Android asks you to allow your browser to install apps, and Play Protect may offer to scan an app it hasn't seen before. Let it scan; a clean app installs normally.
- **If Play Protect ever flags Orbit as harmful,** the developer can appeal at <https://support.google.com/googleplay/android-developer/contact/protectappeals>. The form asks for the APK's SHA-256, which is `sha256` in `version.json`. Google may route this through a Play Console account.
- **Android developer verification:**
  - Since 30 September 2026, certified phones in Brazil, Indonesia, Singapore and Thailand install apps only from registered developers.
  - Google plans to extend this worldwide in 2027. Pakistan isn't enforced yet.
  - Unregistered apps then need Android's "advanced flow" (developer mode, a one-day wait) or ADB.
  - To be ready, register in the Android Developer Console. A **limited distribution** account is free, needs no government ID, and covers up to 50 devices. A full account ($25) has no device limit. Register the package `io.github.tehsaad.orbit` with the release certificate's SHA-256.
  - Publishing on Google Play is the surest way to get no warnings at all.



Needs Node 24, JDK 21 and the Android SDK.

```bash
cd mobile && npm ci && npx cap sync android && cd android && ./gradlew assembleDebug
```

## iPhone

Not built: an iOS app needs a Mac and a paid Apple developer account. On
iPhone, open Orbit in Safari → Share → **Add to Home Screen**; Web Push works
there once enabled in Integrations.
