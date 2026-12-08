# ComRaid React Native example

Expo SDK **57** / React Native **0.86** / New Architecture playground for [`@comraid/react-native`](../README.md).

Use it to learn the public methods: initialize → permission → register → login → Properties/Attributes → receive events → present/ACKs → local schedule/timer → countdown/pinned (iOS shows an ordinary notification).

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

Defaults (shipped with `@comraid/react-native`): Android `io.comraid:comraid:0.1.0`, iOS `ComRaid ~> 0.1.0`.

### Against published / mavenLocal artifacts

1. Publish Android to mavenLocal from a `comraid-android` checkout (skip once Central has `0.1.0`):

   ```bash
   ../scripts/publish-android-local.sh /path/to/comraid-android
   ```

2. Leave `COMRAID_IOS_PATH` unset so CocoaPods uses the released pin (trunk once published). Until trunk exists, use the local iOS override below.

3. Prebuild and run:

   ```bash
   npx expo prebuild
   npx expo run:android
   # or
   npx expo run:ios
   ```

### Local source override (clean checkout before native publish)

**Android:** publish the sibling checkout to mavenLocal (AGP mismatch blocks `includeBuild` into Expo apps):

```bash
../scripts/publish-android-local.sh ../../comraid-Android
```

**iOS:** set `COMRAID_IOS_PATH` (relative to generated `ios/`). Example for a sibling checkout:

```bash
# example/.env
COMRAID_IOS_PATH=../../../comraid-Ios
```

`app.config.ts` forwards that to plugin option `ios.comraidPath` (Podfile + NSE `:path`).

Then:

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

`setBackgroundMessageHandler` is registered in [`index.ts`](./index.ts) before the root component mounts.

## Layout

| Path | Role |
|------|------|
| `App.tsx` | Method playground + event log |
| `index.ts` | Background message handler + root register |
| `app.config.ts` | Expo config + `@comraid/react-native` plugin |
| `src/config.ts` | `EXPO_PUBLIC_*` loader |
| `.env.example` | Required env vars |

## Note

This folder is the reference app shipped with the SDK (`REQUIREMENTS.md` §7). It is not published to npm.
