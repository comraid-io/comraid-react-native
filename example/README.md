# ComRaid React Native example

Expo SDK **58** / React Native **0.88** / New Architecture playground for [`@comraid/react-native`](../README.md).

Use it to learn the public methods: initialize → permission → register → login → Properties/Attributes → receive events → present/ACKs → local notifications with action buttons → local schedule/timer → countdown/pinned (iOS shows an ordinary notification).

The example turns on `ios.countdownWidget`, so on an iPhone a timer with `showCountdown` shows a live countdown on the Lock Screen and in the Dynamic Island (iOS 16.2 or later).

Upgrading from an older checkout? Run `npm install`, then `npx expo prebuild --clean`.

Expo Go is **not** supported (native TurboModule). Use a **dev client** / `expo run:*` build.

## Setup

```bash
cd example
cp .env.example .env
# Edit .env — at least EXPO_PUBLIC_COMRAID_APP_ID=cr_app_…

# Android: place Firebase config next to this README
cp /path/to/google-services.json ./google-services.json

# Ensure the sibling package is built
(cd .. && npm run prepare)

npm install   # .npmrc sets legacy-peer-deps (the local file:.. package trips npm's peer resolver)
```

`google-services.json` is gitignored. Without it the app still builds and launches, but Android has no Firebase app, so there is no FCM token or remote push. It can live elsewhere: set `GOOGLE_SERVICES_JSON=/path/to/google-services.json`. Re-run `npx expo prebuild --clean` after adding it.

## Native SDK artifacts

Defaults (shipped with `@comraid/react-native`): Android `com.github.comraid-io:comraid-android:v0.3.0` from JitPack, iOS `ComRaid` `0.3.0` from Swift Package Manager.

### Against the released artifacts

1. Android: nothing to do. The Expo plugin adds JitPack to the generated project, and the released SDK is downloaded on the first build.

2. iOS: nothing to do. The podspec adds the ComRaid Swift package (Xcode 16 or later), and the Notification Service Extension takes the pod from the public GitHub repository.

3. Prebuild and run:

   ```bash
   npx expo prebuild
   npx expo run:android
   # or
   npx expo run:ios
   ```

Metro with the already-built app:

```bash
npx expo start --dev-client
```

## Simulated push on the iOS simulator

After granting notification permission, with a booted simulator:

```bash
cat > /tmp/push.apns <<'JSON'
{ "aps": { "alert": { "title": "Test push", "body": "Hello from simctl" }, "sound": "default", "mutable-content": 1 },
  "cr_delivery_id": "test-delivery", "cr_attribution_token": "test-token" }
JSON
xcrun simctl push booted io.comraid.example /tmp/push.apns
```

The ids are made up, so the server will not accept their ACKs.

## Happy path in the UI

1. **requestNotificationPermission**
2. **register** (especially on iOS after the plugin wires APNs)
3. **setDeviceProperties** (optional; hitchhikes on the next register/token refresh)
4. **login** with `external_user_id` (and optional JWT)
5. Send a Message from the dashboard or `@comraid/node` to that External user ID
6. Watch **onMessage** / **onNotificationOpenedApp** / background logs

Under **Push while the app is open**, choose what the `onMessage` handler does (show it, own popup, Local notification, ignore, or no handler) and the value of `displayForegroundNotifications`, then send a push with the app open.

The native SDKs report the notification permission to ComRaid on **register**, after **requestNotificationPermission**, and
when the app comes back to the front after a change in Settings. The Dashboard shows it on the Contact's Endpoint.

`setBackgroundMessageHandler` is registered in [`index.ts`](./index.ts) before the root component mounts.

## Image and sound

`plugins/with-chime.js` bundles `assets/sounds/chime.wav` into both apps. Run `npx expo prebuild --clean` after adding it.
**presentNotification (image + chime)** shows a picture on both platforms and plays the chime on iOS.

To hear it on a push:

- **iOS:** set the Notification's **Sound** to `chime.wav`.
- **Android 8 and later:** create a Category with the custom sound `chime` and send in that Category. A sound set on the
  Notification itself is ignored.

## Layout

| Path | Role |
|------|------|
| `App.tsx` | Method playground + event log |
| `index.ts` | Background message handler + root register |
| `plugins/with-chime.js` | Bundles the test sound |
| `app.config.ts` | Expo config + `@comraid/react-native` plugin |
| `src/foreground.ts` | What to do with a push while the app is open |
| `src/config.ts` | `EXPO_PUBLIC_*` loader |
| `.env.example` | Required env vars |

## Note

This folder is the reference app shipped with the SDK (`REQUIREMENTS.md` §7). It is not published to npm.
