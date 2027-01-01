# `@comraid/react-native`

Thin TurboModule bridge over the ComRaid Android and Apple SDKs (ADR 0004). Identity and HTTP live only in the native SDKs; JavaScript forwards arguments. Vocabulary: **Subscription**, `external_user_id`, Identity verification **JWT** (`login(externalUserId, jwt)`), Contact **Attributes**, Subscription **Properties**. Server-side sends use **Message** / **Notification**, **Campaign**, **Single send**, **Broadcast**, and **Multi-send**.

Ship target is this package only (`@comraid/react-native`). Legacy paths (`react-native-comraid`, historical monorepo `packages/react-native`) are not published.

Canonical docs: [docs.comraid.io/sdks/react-native](https://docs.comraid.io/sdks/react-native).

## Requirements

- React Native New Architecture with Codegen
- React Native 0.79 or newer; verified with React Native 0.88.2
- iOS 15 or newer
- **Xcode 27:** use Expo SDK 58 or newer. iOS 27 closes an app built with Xcode 27 at launch unless it uses the scene life cycle, and the Expo SDK 57 template does not. This comes from iOS, not from this package
- Android API 24 or newer
- Android needs Firebase (`google-services.json`); iOS needs an APNs key/cert in your Apple developer account. Expo apps: the config plugin wires Gradle / AppDelegate for the happy path (see below)
- Expo development or production builds for Expo apps; Expo Go cannot load this native module
- Native SDKs: Android `com.github.comraid-io:comraid-android`, iOS `ComRaid`. Contact Attributes require Login (`external_user_id`); delivery ACKs follow the native SDK enqueue/flush path.

## Getting started

```ts
import { ComRaid } from '@comraid/react-native';

await ComRaid.initialize({
  appId: 'cr_app_your_id',
  // apiBaseURL: 'http://localhost:8080',
  android: {
    smallIconResourceName: 'ic_notification',
  },
  ios: {
    apnsEnvironment: 'sandbox', // or 'production'
  },
});

const caps = await ComRaid.getCapabilities();
const granted = await ComRaid.requestNotificationPermission();
// Permission only asks the OS. Register the Subscription once after a grant.
// On iOS with the Expo config plugin, APNs token forwarding is automatic after prebuild.
await ComRaid.register();

await ComRaid.login('user_123');
await ComRaid.login('user_123', jwtFromYourBackend); // Identity verification JWT

await ComRaid.setDeviceProperties({ appVersion: '1.2.0', model: 'Pixel 8' });
await ComRaid.setAttributes({ plan: 'premium' });

await ComRaid.logout(); // Subscription becomes Inactive
```

Logout means Inactive (Endpoint state): native SDKs clear persisted identity and register a fresh Subscription. Native SDKs persist Subscription id, credential, and External user ID across launches; iOS APNs updates via the bridge call `setAPNsDeviceToken`, which refreshes `/token` when a credential exists. Wire field is `external_user_id`. There is no JS HTTP client for mobile routes (ADR 0004).

### SubscribeBanner (optional UI)

After `initialize`, drop in `SubscribeBanner` for permission → register Subscription → optional Login. Host owns visibility / re-prompt via `onDismiss` (no SDK snooze storage). Never calls Channel `optIn` / `optOut`.

```tsx
import { useState } from 'react';
import { ComRaid, SubscribeBanner } from '@comraid/react-native';

await ComRaid.initialize({ /* … */ });

function Prompt() {
  const [visible, setVisible] = useState(true);
  if (!visible) return null;
  return (
    <SubscribeBanner
      externalUserId="user_123" // omit for Anonymous contact after register
      // jwt={jwtFromYourBackend}
      onDismiss={() => setVisible(false)}
      onSuccess={() => setVisible(false)}
      onError={(err) => console.warn(err)}
    />
  );
}
```

## Method reference

Public surface is `ComRaid` from `src/index.ts` (TurboModule `NativeComraid.ts`). Grouped by lifecycle. Examples are clustered per group, not per method.

### Configure

#### `initialize(options: ConfigureOptions): Promise<void>`

Stores settings on the native SDKs. Does not register a Subscription — call `requestNotificationPermission` / `register` after permission is granted.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `options.appId` | `string` | yes | Publishable App ID (`cr_app_…`) |
| `options.apiBaseURL` | `string` | no | API base; native default `https://api.comraid.io` |
| `options.android.defaultChannelId` | `string` | no | Android notification channel id |
| `options.android.defaultChannelName` | `string` | no | Android notification channel name |
| `options.android.smallIconResourceName` | `string` | no | Drawable resource name for the small icon |
| `options.android.accentColor` | `string` | no | `#RRGGBB` / `#AARRGGBB` tint for the small icon and action buttons on SDK-drawn notifications; defaults to the plugin's `defaultNotificationColor` |
| `options.ios.apnsEnvironment` | `'sandbox' \| 'production'` | yes on iOS | APNs environment |
| `options.ios.storageSuiteName` | `string` | no | Optional iOS storage suite |

**Returns:** `Promise<void>`

#### `configure(options: ConfigureOptions): Promise<void>`

Deprecated alias of `initialize`. Prefer `initialize`.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `options` | `ConfigureOptions` | yes | Same as `initialize` |

**Returns:** `Promise<void>`

```ts
await ComRaid.initialize({
  appId: 'cr_app_your_id',
  apiBaseURL: 'http://localhost:8080',
  android: { smallIconResourceName: 'ic_notification' },
  ios: { apnsEnvironment: 'sandbox' },
});
```

### Capabilities and permission

#### `getCapabilities(): Promise<Capabilities>`

Reads platform notification / exact-alarm capability from the native SDK. This is a local read; it does not send permission to ComRaid.

**Returns:** `Promise<Capabilities>` — `platform`, `notificationsEnabled`, `authorizationStatus` (`authorized` / `denied` / Android `notDetermined` before the first prompt), `exactAlarmsAvailable`

#### Automatic permission sync (native)

Android and iOS SDKs automatically report OS notification permission (`authorization_status`, `notifications_enabled`) on `register`, after the permission prompt completes, and on app foreground when the OS state changed since the last synced value. React Native inherits that through the native modules — there is no JS HTTP client and no JS `session` method. Local `getCapabilities()` stays available for in-app UI.

#### `requestNotificationPermission(): Promise<boolean>`

Requests OS notification permission only — it does not register a Subscription. Call `register()` after a grant (SubscribeBanner / the subscribe flow already do this once). On iOS, ensure the APNs token is forwarded natively first (Expo config plugin does this after prebuild). Prompt completion is reported by the native SDKs.

Safe to call at app start. On Android, if no screen is showing yet (a cold start), the call waits for one and then shows the prompt, instead of failing. If none appears within 10 seconds it rejects with `NO_ACTIVITY`. Calling it again while the prompt is open does not fail: every caller gets the same answer. You do not need your own retry loop.

**Returns:** `Promise<boolean>` — whether permission was granted

#### `register(): Promise<void>`

Registers (or refreshes) the push Subscription with the current device token.

**Returns:** `Promise<void>`

```ts
const caps = await ComRaid.getCapabilities();
if (!caps.notificationsEnabled) {
  await ComRaid.requestNotificationPermission();
}
await ComRaid.register();
```

### Identity

#### `login(externalUserId: string, jwt?: string): Promise<void>`

Associates the Subscription with a Contact (`external_user_id`). Optional Identity verification **JWT**.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `externalUserId` | `string` | yes | Contact `external_user_id` (non-empty) |
| `jwt` | `string` | no | Identity verification JWT from your backend |

**Returns:** `Promise<void>`

#### `logout(): Promise<void>`

Makes the Subscription **Inactive**, clears persisted native identity, and registers a fresh Subscription on a new Anonymous contact.

**Returns:** `Promise<void>`

```ts
await ComRaid.login('user_123', jwtFromYourBackend);
await ComRaid.logout();
```

### Properties and Attributes

#### Automatic Properties and sessions (native)

Android and iOS SDKs auto-collect app/SDK version, OS, model, locale, language, timezone
and country on `register` and eligible foregrounds, and POST `/session` with a ~30 minute
background debounce. They also sync OS notification permission on register, prompt
completion, and foreground change. React Native inherits that behavior through the native
modules — there is no JS `session` method.

#### `setDeviceProperties(properties: DeviceProperties): Promise<void>`

Optional overrides for auto-collected Properties on the next native register / token /
session call.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `properties.appVersion` | `string` | no | App version string |
| `properties.model` | `string` | no | Device model |
| `properties.osVersion` | `string` | no | OS version string |
| `properties.extras` | `Record<string, unknown>` | no | Additional plain-object fields |

**Returns:** `Promise<void>`

#### `setAttributes(attributes: ContactAttributes): Promise<void>`

Upserts Contact **Attributes** for the logged-in `external_user_id`. Requires Login. Values are `string | number | boolean | null` (`null` removes that Attribute).

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `attributes` | `ContactAttributes` | yes | Plain object of attribute keys (empty `{}` is a successful empty update). A `null` value removes that Attribute. |

**Returns:** `Promise<void>`

```ts
await ComRaid.setDeviceProperties({
  appVersion: '1.2.0',
  model: 'Pixel 8',
  osVersion: '14',
  extras: { carrier: 'demo' },
});
await ComRaid.setAttributes({ plan: 'premium', seats: 3 });
```

### Delivery ACKs

Remote display and durable ACK enqueue usually run inside the native FCM / APNs path. JS can also forward explicit ACKs; both platforms call through to the native SDK.

#### `acknowledgeDelivered(deliveryId: string, attributionToken: string): Promise<boolean>`

Enqueue + flush a delivered ACK.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `deliveryId` | `string` | yes | Delivery id from the push payload |
| `attributionToken` | `string` | yes | Attribution token from the payload |

**Returns:** `Promise<boolean>` — `false` when ids are blank

#### `acknowledgeOpened(deliveryId: string, attributionToken: string, actionId?: string): Promise<boolean>`

Enqueue + flush an opened ACK (optional action button id).

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `deliveryId` | `string` | yes | Delivery id |
| `attributionToken` | `string` | yes | Attribution token |
| `actionId` | `string` | no | Action button id (e.g. `'accept'`) |

**Returns:** `Promise<boolean>`

#### `flushAcks(): Promise<void>`

Flushes any durable ACK backlog.

**Returns:** `Promise<void>`

```ts
await ComRaid.acknowledgeDelivered(deliveryId, attributionToken);
await ComRaid.acknowledgeOpened(deliveryId, attributionToken, 'accept');
await ComRaid.flushAcks();
```

### In-app messages

In-app messages are shown inside your app: a modal, a banner at the top or bottom, or a full-screen layout, with up to two buttons. They need no notification permission. The native SDKs fetch eligible messages on each foreground, show at most one per foreground, and report impressions, clicks and dismissals for you. Each Contact sees a message once. This package is a thin bridge: it forwards to the native SDKs and does not add its own logic.

By default the native SDK draws the message. To route a button's deep link in your own navigation, listen for clicks. To draw the message yourself, set a presenter.

```ts
ComRaid.addInAppMessageListener({
  didClick: (message, button) => {
    if (button.deepLink) router.push(button.deepLink);
  },
});
```

#### `setInAppMessagePresenter(presenter: InAppMessagePresenter | null): Promise<void>`

Draw In-app messages yourself. While a presenter is set the native SDK draws nothing: `presenter(message, handle, triggers)` is called instead, and you report what happened through the handle. Pass `null` to return to the native layouts. Call it from your app entry before other setup so no message is drawn natively first.

| Handle method | Meaning |
|---------------|---------|
| `impression()` | The message is on screen. Recorded once. |
| `clicked(buttonId)` | The user tapped that button. Unknown ids are ignored. |
| `dismissed()` | The user closed it. Recorded once. If a button was tapped first, the click is the outcome: no dismissal is recorded. |

A Dashboard Test send reaches the presenter too (`message.isTest`); no ACKs are sent for it. If your presenter throws or rejects, the error is swallowed and the message is not shown again this foreground.

**Returns:** `Promise<void>`

#### `addInAppMessageListener(listener: InAppMessageListener): Unsubscribe`

Observe `willDisplay`, `didDisplay`, `willDismiss`, `didDismiss` and `didClick(message, button)`. Every method is optional. A listener only observes: it cannot change or suppress a message. A listener that throws does not stop the others.

**Returns:** `Unsubscribe`

#### `addTrigger(key: string, value: string): Promise<void>`

Set a local trigger. Triggers stay on the device and are passed to your presenter. They do not yet decide which message is shown: ComRaid messages carry no trigger rules.

#### `addTriggers(triggers: Record<string, string>): Promise<void>`

Set several triggers at once. Values must be strings.

#### `removeTrigger(key: string): Promise<void>`

Remove one trigger.

#### `clearTriggers(): Promise<void>`

Remove all triggers.

#### `getTriggers(): Promise<Record<string, string>>`

The triggers currently set.

#### `setInAppMessagesPaused(paused: boolean): Promise<void>`

Pause or resume showing In-app messages on this device. A message waits while paused.

#### `isInAppMessagesPaused(): Promise<boolean>`

Whether showing is paused.

#### `optOutInApp(): Promise<void>`

Opt this Contact out of In-app messages. This is the `in_app` channel and is independent of push `optOut()`. Cached messages stop showing at once.

#### `optInInApp(): Promise<void>`

Opt this Contact back in.

**Native SDK version:** In-app messages need a native SDK version that includes them. Until those releases are published, point Android and iOS at local builds (see [Local override](#local-override-development)); the default pins below predate In-app messages and will not compile against this bridge.

### Live activities

A Live activity puts one thing on the lock screen or in the notification shade that changes for hours: a delivery, a ride, a score. Your server starts and updates it through the ComRaid API (`POST /activities`, `POST /activities/{activity_id}/updates`). This package is a thin bridge: it lists and ends them from JavaScript. What each platform does:

| | Android | iOS |
|---|---|---|
| **Shown by** | The Android SDK draws an ongoing **live update** from the server's data message. On Android 16 and later it uses the platform progress style and asks to be promoted. No app code. | Your app: iOS draws it from **your own Swift** `ActivityAttributes` and Widget Extension. |
| **Started by** | Your server | Your app, with Apple's API (`pushType: .token`) |
| **Needs** | Notification permission | iOS 16.2 or later, `NSSupportsLiveActivities` set to `YES` in `Info.plist`, a Widget Extension |

**Start one from JavaScript (iPhone).** ComRaid ships one generic iPhone activity whose data is free-form JSON, so you do not write `ActivityAttributes`. You need a widget for it (below) and then:

```ts
await ComRaid.login('user_123');

const started = await ComRaid.startActivity({
  id: 'order_8392',
  type: 'delivery',
  attributes: { orderNumber: '8392' },                  // what never changes
  content: { status: 'preparing', progress: 10 },       // the first state
});
// started is { id, type } on iPhone, and null on Android (your server starts those)

// Your server now updates it with POST /activities/order_8392/updates, and the keys of its
// content_state are the keys of `content`. From the app you can also change it directly:
await ComRaid.updateActivity('order_8392', { status: 'on_the_way', progress: 60 });
await ComRaid.endActivity('order_8392');
```

**The widget.** With the Expo plugin set `ios.liveActivityWidget: true`: it adds a ready layout to the app's Widget Extension (the same extension as `ios.countdownWidget`, so one extra signing profile). The ready layout reads these keys from the content first and then the attributes, so your server can restyle an activity without an app release:

| Key | Type | Used for |
|---|---|---|
| `title`, `body` | string | the headline and the line under it |
| `status` | string | a short label on the right |
| `progress` | number 0 to 100 | a progress bar |
| `icon` | string | an SF Symbol name |
| `color` | string `#RRGGBB` | the accent color |
| `background` | string `#RRGGBB` or `#RRGGBBAA` | the Lock Screen background |

For your own layout, write a Swift file that declares `struct ComRaidCustomLiveActivity: Widget` (an `ActivityConfiguration(for: ComRaidActivityAttributes.self)`) and point the plugin at it: `ios.liveActivityWidget: { swiftFile: './live-activity/Layout.swift' }`. Prebuild copies your file in, so `expo prebuild --clean` keeps it. In a bare app, add `ComRaidGenericLiveActivity()` from the `ComRaidWidgets` product of the [iOS SDK](https://github.com/comraid-io/comraid-ios) to your Widget Extension and set `NSSupportsLiveActivities`.

If you define your own `ActivityAttributes` in Swift instead, start the activity in your app's native code and hand it to ComRaid so the update token reaches your server. Call `trackRunningActivities` once at launch so activities that outlived the process are tracked again. Generic activities need no launch call:

```swift
// Where you start the activity
let activity = try Activity.request(
  attributes: DeliveryAttributes(orderId: "order_8392"),
  content: .init(state: .init(status: "preparing"), staleDate: nil),
  pushType: .token
)
await ComRaid.shared.trackActivity(activity, id: "order_8392", type: "delivery")

// Once at launch (AppDelegate), for each attribute type
await ComRaid.shared.trackRunningActivities(of: DeliveryAttributes.self, type: "delivery") {
  $0.attributes.orderId
}
```

The Contact must be logged in: ComRaid refuses activity tokens from anonymous Subscriptions, so the native SDK waits and sends once they are. Live activities need a native SDK version that includes them (see [Native SDK versions](#native-sdk-versions)).

#### `startActivity(options): Promise<LiveActivity | null>`

Start the generic iPhone Live activity and tell ComRaid about it. `options`: `id` and `type` (1 to 128 and 1 to 64 characters of letters, digits and `. _ : -`), optional `attributes`, `content` (the first state; values keep their JSON types), and optional `staleDate`. Starting an id that is already running returns it. Resolves `null` on Android, where your server starts the live update.

Rejects with a `code` that says what to fix: `ACTIVITIES_DISABLED` (Live Activities are off for the app), `ACTIVITIES_UNSUPPORTED` (before iOS 16.2), `INVALID_ACTIVITY_ID`, `INVALID_ACTIVITY_TYPE`, `ACTIVITY_TOO_LARGE` (Apple allows about 4 KB for attributes and content together), `INVALID_ACTIVITY_DATA` or `ACTIVITY_START_FAILED`. A wrong argument type is a `TypeError`. `getCapabilities()` has `liveActivitiesEnabled` so you can hide a button first.

#### `updateActivity(id, content, options?): Promise<boolean>`

Change a running generic activity from the app, with no server call. `options.staleDate` is optional. Resolves `false` on Android, and rejects with `ACTIVITY_NOT_RUNNING` for an id that is not running.

#### `listActivities(): Promise<LiveActivity[]>`

Live activities running on this device, as `{ id, type }`. iOS lists the ones your app passed to `trackActivity`; Android lists the live updates that are showing. A finished activity is not listed.

#### `endActivity(id: string): Promise<boolean>`

End a Live activity from the app. It disappears at once and ComRaid is told it ended on this device, so the server stops sending to it; the activity goes on for the Contact's other devices until your server ends it. Resolves `false` when it is not running. Rejects with a `TypeError` for an empty id.

### Local schedule and timers

Local notifications only — not server **Message** / **Campaign** sends. Prefer ComRaid schedule APIs over Expo `Notifications.scheduleNotificationAsync` when using this package.

#### `presentLocalNotification(notification: NotificationContent): Promise<void>`

Shows a Local notification immediately. Reusing an `id` replaces the shown notification for that `id` and cancels any pending schedule with the same `id`. `cancel(id)` removes it. Body and action taps arrive through `onNotificationOpenedApp` / `getInitialNotification` with `actionId` and without a remote Delivery ACK.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `notification` | `NotificationContent` | yes | `id`, `title`, `body`; optional string-only `data`, `pinned`, `pinnedDurationMs`, `actions`, `sound`, `androidChannelId` |

**Returns:** `Promise<void>`

Blank `id`, `title` or `body` is rejected. `actions` may contain at most 3 items; every action needs a non-empty unique `id` and non-empty `text`. `sound` and `androidChannelId` fall back to the SDK defaults when omitted. `androidChannelId` is Android-only.

#### `schedule(options: ScheduleOptions): Promise<ScheduleResult>`

Schedules a local notification at a future trigger time.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `options.notification` | `NotificationContent` | yes | `id`, `title`, `body`; optional string-only `data`, `pinned`, `pinnedDurationMs`, `actions`, `sound`, `androidChannelId` (see [Countdown and pinned](#countdown-and-pinned-notifications)) |
| `options.triggerAt` | `Date \| number` | yes | Future `Date` or Unix time in milliseconds |
| `options.precision` | `'inexact' \| 'exact'` | no | Default `'inexact'` |
| `options.fallbackPolicy` | `'fail' \| 'useInexact'` | no | Default `'fail'` when exact is unavailable |

**Returns:** `Promise<ScheduleResult>` — `id`, `requestedPrecision`, `appliedPrecision`, `triggerAt`, optional `fallbackReason`

#### `startTimer(options: TimerOptions): Promise<ScheduleResult>`

Starts a countdown timer that fires a Local notification after `durationMs`. Bridged on
Android and iOS (pause/resume/list below).

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `options.notification` | `NotificationContent` | yes | Same as `schedule` |
| `options.durationMs` | `number` | yes | Positive duration in milliseconds |
| `options.precision` | `'inexact' \| 'exact'` | no | Default `'inexact'` |
| `options.fallbackPolicy` | `'fail' \| 'useInexact'` | no | Default `'fail'` |
| `options.countdownStyle` | `'top' \| 'rightSide'` | no | Default `'top'`. With `showCountdown`: `top` keeps the countdown in the header and ends with the timer's notification; `rightSide` puts it beside the title and body, leaves it at `00:00` until tapped or swiped away, and posts no second notification. Without a Live Activity, iOS falls back to the ordinary end notification |
| `options.showCountdown` | `boolean` | no | Default `false`. Live countdown while the timer runs: a notification chronometer on Android, a Live Activity on iOS 16.2+ (the app needs the ComRaid widget, see below); `durationMs` at most 24 hours |

**Returns:** `Promise<ScheduleResult>`

#### `pauseTimer(id: string): Promise<Timer>`

Pauses a running timer and stores remaining duration.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | `string` | yes | Timer / notification id |

**Returns:** `Promise<Timer>` (`state: 'paused'`)

#### `resumeTimer(id: string): Promise<Timer>`

Resumes a paused timer from remaining duration.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | `string` | yes | Timer / notification id |

**Returns:** `Promise<Timer>` (`state: 'running'`)

#### `cancelTimer(id: string): Promise<void>`

Cancels a timer and removes its pending schedule.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | `string` | yes | Timer / notification id |

**Returns:** `Promise<void>`

#### `timers(): Promise<Timer[]>`

Lists persisted timers (`running` / `paused` / `cancelled` / `completed`).

**Returns:** `Promise<Timer[]>`

#### `cancel(id: string): Promise<void>`

Cancels a pending local schedule by notification id, and removes that Local notification if it is already showing.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | `string` | yes | Notification id (non-empty) |

**Returns:** `Promise<void>`

#### `pendingSchedules(): Promise<PendingSchedule[]>`

Lists pending local schedules.

**Returns:** `Promise<PendingSchedule[]>` — each entry has `notification` (`id`, `title`, `body`) and `triggerAt`

```ts
await ComRaid.presentLocalNotification({
  id: 'quiz',
  title: 'Play now',
  body: 'Your quiz is ready.',
  data: { screen: 'quiz' },
  actions: [{ id: 'START_QUIZ', text: 'Start Quiz' }],
  androidChannelId: 'comraid-example',
});

const scheduled = await ComRaid.schedule({
  notification: {
    id: 'reminder-1',
    title: 'Reminder',
    body: 'Time to check in.',
    data: { screen: 'home' },
  },
  triggerAt: Date.now() + 60_000,
  precision: 'inexact',
});

const timer = await ComRaid.startTimer({
  notification: {
    id: 'focus-1',
    title: 'Focus complete',
    body: 'Your timer has finished.',
    data: { screen: 'focus' },
  },
  durationMs: 25 * 60 * 1000,
});
await ComRaid.pauseTimer(timer.id);
await ComRaid.resumeTimer(timer.id);
const allTimers = await ComRaid.timers();
await ComRaid.cancelTimer(timer.id);

const pending = await ComRaid.pendingSchedules();
await ComRaid.cancel(scheduled.id);
```

Exact alarms are platform opt-in (host permissions / policy). Defaults are inexact.

### Countdown and pinned notifications

One-shot options on a push or a Local notification. They are not Live activities: nothing can update them.

| | Android | iOS |
|---|---------|-----|
| Countdown (`showCountdown`, or `content.push.countdown`) | Live countdown to the end moment. A push is removed at zero; a timer's countdown is replaced by its "time's up" notification, and pause / cancel remove it | A Live Activity with a ticking countdown (timers on iOS 16.2+, pushes on iOS 17.2+) when the app has the ComRaid widget; otherwise an ordinary notification |
| Pinned (`pinned`, or `content.push.pinned`) | Ongoing notification, best effort: Android 14+ lets users swipe it away in most cases, and it is not re-posted | Ordinary notification |

On iOS the countdown is drawn by a Widget Extension in your app. With the Expo plugin, set `ios.countdownWidget: true` and it is generated for you. In a bare app, include `ComRaidCountdownLiveActivity()` from the `ComRaidWidgets` product of the [iOS SDK](https://github.com/comraid-io/comraid-ios#countdown-and-pinned-notifications) in a Widget Extension and set `NSSupportsLiveActivities`. Without a widget the notification stays ordinary.

A Pinned Notification is removed by a tap (body or action button), its time limit (default 8 hours, at most 24 hours) or your app. With a countdown as well, the countdown end replaces the pinned limit. Both platforms accept the options and report `countdownEndsAt` / `pinnedUntil` on received events. A push arriving on Android after its countdown has ended is not shown. For Data-only Notifications the options take effect when you call `presentNotification`.

```ts
await ComRaid.startTimer({
  notification: { id: 'sale', title: 'Flash sale', body: 'Everything is 30% off.' },
  durationMs: 10 * 60 * 1000,
  showCountdown: true,
  countdownStyle: 'rightSide',
});

await ComRaid.schedule({
  notification: {
    id: 'order',
    title: 'Order on the way',
    body: 'Arriving soon.',
    pinned: true,
    pinnedDurationMs: 60 * 60 * 1000,
  },
  triggerAt: Date.now() + 5_000,
});
await ComRaid.cancel('order');
```

#### `removeNotification(id: string): Promise<void>`

Removes a shown push from the device. Does nothing when it is not showing. For Local notifications use `cancel`.

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | `string` | yes | The receive event's `deliveryId` (Test sends have none) |

**Returns:** `Promise<void>`

## Types

Exported from `@comraid/react-native` (see `src/index.ts`):

| Type | Role |
|------|------|
| `ConfigureOptions` | `initialize` / `configure` input |
| `Capabilities` | `getCapabilities` result |
| `DeviceProperties` | Overrides for auto-collected Properties on register / token / session |
| `ContactAttributes` | Contact Attribute map (`string \| number \| boolean \| null`) |
| `RemoteMessage` | Receive / present Notification event (see below) |
| `RemoteMessageAction` | Action button on a `RemoteMessage` (`id`, `text`, optional `icon`) |
| `NotificationContent` | Local notification payload (`data` values must be strings; optional `actions`, `sound`, `androidChannelId`) |
| `ScheduleOptions` / `TimerOptions` | `schedule` / `startTimer` input |
| `ScheduleResult` / `PendingSchedule` | Schedule outputs |
| `Timer` / `TimerState` | Timer pause/resume/list outputs |
| `LiveActivity` | A running Live activity: `id` (your activity id) and `type` |
| `SchedulePrecision` / `FallbackPolicy` / `APNsEnvironment` | Enumerated string unions |
| `InAppMessage` | An In-app message: `id`, `layout`, `title`, `body`, `imageUrl`, `buttons`, display window (`startAt`, `endAt` as `Date`) and `isTest` |
| `InAppButton` | `id`, `label` and optional `deepLink` (your app routes it) |
| `InAppLayout` | `'modal' \| 'banner_top' \| 'banner_bottom' \| 'fullscreen'` |
| `InAppMessageHandle` / `InAppMessagePresenter` / `InAppMessageListener` | Report outcomes, draw messages yourself, observe messages |

### Pushes while the app is open

Without an `onMessage` handler, a push that arrives while the app is open shows by itself. Once you add one, you decide:

```ts
// Runs only while the app is open. Once you add it, you decide what to show.
ComRaid.onMessage(async message => {
  await ComRaid.presentNotification(message); // show it as usual
  // or show your own UI, and call acknowledgeOpened when the person opens it
  // or show a Local notification with presentLocalNotification
  // or do nothing
});
```

| `displayForegroundNotifications` | No `onMessage` handler | With an `onMessage` handler |
|---|---|---|
| left out | Shows | Your handler decides |
| `true` | Shows | Shows, and your handler runs too |
| `false` | Hidden | Your handler decides |

- `presentNotification` and Local notifications always show, and the same push shows only once.
- The handlers that exist when the push arrives decide. One that arrives before you add `onMessage` shows by itself.
- Delivered is reported in every case. If you show your own UI, call `acknowledgeOpened` when the person opens it.
- A Data-only Notification never shows by itself. Pushes that arrive in the background are not affected.
- On iPhone, if another library is already the notification center's delegate, that library decides what shows.

**Upgrading from `0.3.x`:** with an `onMessage` handler and no `displayForegroundNotifications`, pushes no longer show by themselves while the app is open. Set it to `true` to keep the old behaviour.

### `RemoteMessage`

RNFirebase-shaped event from `onMessage`, `setBackgroundMessageHandler`, `onNotificationOpenedApp`, and `getInitialNotification`. Pass the same object (or a hand-built one) to `presentNotification`. Wrong-typed fields are dropped by the parser rather than throwing. Presentation fields are absent when not set (never empty strings), except `priority` which is always `'high' | 'normal'` on received events.

| Field | Type | Notes |
|-------|------|-------|
| `messageId` | `string?` | Provider / SDK message id |
| `deliveryId` | `string?` | Delivery id for ACKs; omitted on Test sends |
| `attributionToken` | `string?` | For opened ACK / `presentNotification` auto-ACK |
| `title` / `body` | `string?` | Tray title and body |
| `data` | `Record<string, string>` | Sender keys only — ComRaid `cr_*` keys are stripped |
| `deepLink` | `string?` | Deep link URL |
| `actions` | `RemoteMessageAction[]?` | Action buttons |
| `actionId` | `string?` | Tapped action id on open events |
| `imageUrl` | `string?` | Push image URL; `presentNotification` shows it |
| `subtitle` | `string?` | iOS subtitle; Android exposes it but never draws it |
| `sound` | `string?` | Sound name (`chime`, `default`, …) |
| `badge` | `number?` | Integer ≥ 0 |
| `threadId` | `string?` | Thread / tag for grouping |
| `androidChannelId` | `string?` | Category channel (carried on both platforms when sent) |
| `priority` | `'high' \| 'normal'?` | Always set on received events; default `'high'` |
| `countdownEndsAt` | `number \| null?` | Countdown end, Unix epoch ms. Always set on received events; `null` without a countdown |
| `pinnedUntil` | `number \| null?` | When the pin ends, Unix epoch ms. Always set on received events; `null` when not pinned |

## Errors

This package does not export a dedicated `ComRaidError` type. Failures surface as:

| Kind | When |
|------|------|
| `Error` | Native module not linked (e.g. Expo Go / missing rebuild) |
| `TypeError` | Invalid JS arguments (`appId`, empty `externalUserId`, non-object attributes, past `triggerAt`, non-positive `durationMs`, non-string `notification.data` values, etc.) |
| Native promise rejection | Platform / network / native SDK failures forwarded from Android / iOS |

Validate inputs in JS before the TurboModule call; treat native rejections as operational errors (permission, token, HTTP).

## Not in this SDK

| Surface | Reason |
|---------|--------|
| Message / Campaign send (`/messages`, `/campaigns`) | Mobile SDKs own Subscriptions and delivery, not server-side sends — use the public API or `@comraid/node` |
| `POST .../session` (`mobileSubscriptionSession`) | **HTTP-only** until a product/SDK wrapper lands; no RN method |

## Deep links

`onNotificationOpenedApp` and `getInitialNotification` include `deepLink` (from API `content.push.deep_link` / `cr_deep_link`) on Android and iOS. The SDK does not route — navigate in the host (React Navigation / Expo Router `Linking`). On Android the native SDK opens the launch activity only; it never fires `ACTION_VIEW`.

## Images, sounds and action buttons

Receive events carry presentation fields (`imageUrl`, `subtitle`, `sound`, `badge`, `threadId`, `androidChannelId`, `priority`). Pass a received (or hand-built) `RemoteMessage` to `presentNotification` so a promoted Data-only Notification keeps those fields.

- **Android:** when the SDK draws the notification (action buttons, foreground display, or `presentNotification`) it shows `imageUrl` as an expanded picture, long `body` text as expandable text, `actions[].icon` from your app's `res/drawable`, `threadId` as the notification tag, `badge` as the notification count, and posts on `androidChannelId` when set. On Android 8+ the channel decides sound and importance; `sound` only matters on Android 7 and older. `subtitle` is exposed on the event but never drawn. See the Android SDK README (ADR 0012).
- **iOS:** the system (and `presentNotification`) apply `subtitle`, `sound`, `badge` and `threadId`. Images, and action buttons on a device that has not seen them yet, need a **Notification Service Extension** — set `ios.notificationServiceExtension: true` on the Expo plugin (below), or add one by hand in a bare app.

### Notification Service Extension in a bare React Native app

Add a Notification Service Extension target in Xcode, replace its `NotificationService.swift` with:

```swift
import ComRaid
import UserNotifications

final class NotificationService: UNNotificationServiceExtension {
  override func didReceive(
    _ request: UNNotificationRequest,
    withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    Task { contentHandler(await RemoteNotificationDisplay.enrich(request)) }
  }
}
```

and link `ComRaid` to it in your `Podfile`, outside the app target. The app target gets the SDK through Swift Package Manager, and the pod is not on CocoaPods trunk, so use the public repository:

```ruby
target 'NotificationService' do
  pod 'ComRaid', :git => 'https://github.com/comraid-io/comraid-ios.git', :tag => '0.3.0'
end
```

## Expo config plugin

Zero-hand-edit happy path: add the plugin, point at `google-services.json`, set APNs environment, then `npx expo prebuild`. No manual AppDelegate or Gradle edits for register/receive.

```json
{
  "expo": {
    "android": {
      "googleServicesFile": "./google-services.json"
    },
    "plugins": [
      [
        "@comraid/react-native",
        {
          "android": {
            "defaultChannelId": "general",
            "defaultChannelName": "General",
            "smallIconResourceName": "ic_notification",
            "defaultNotificationColor": "#FF5722"
          },
          "ios": {
            "storageSuiteName": "group.com.example.app.comraid",
            "apnsEnvironment": "sandbox",
            "notificationServiceExtension": true
          }
        }
      ]
    ]
  }
}
```

Optional iOS local override while developing: `ios.comraidPath` (path to the `comraid-ios` checkout, relative to generated `ios/`). Android local tips use [`scripts/publish-android-local.sh`](./scripts/publish-android-local.sh) → mavenLocal, with `-PcomraidAndroidLocal=true`. See [Native SDK versions](#native-sdk-versions).

**Notification icon generation.** Set `android.smallIcon` to a PNG path relative to the project root and `expo prebuild` writes `drawable-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/<name>.png` (24/36/48/72/96 px, `resizeMode: cover`, transparent background) under `android/app/src/main/res/`, then points `com.comraid.SMALL_ICON_RESOURCE` at `<name>`. `<name>` is `android.smallIconResourceName`, or `notification_icon` when omitted. Existing generated files are overwritten; a missing source file fails prebuild. Without `smallIcon`, behaviour is unchanged (`smallIconResourceName`, default `ic_launcher`, is only written to the manifest). Use a white-on-transparent glyph; Android masks the icon to a single colour.

```json
{ "android": { "smallIcon": "./shared/notification-icon.png", "defaultNotificationColor": "#2e7d32" } }
```

ComRaid pushes are FCM data messages and the SDK always draws the notification itself, so the icon and `defaultNotificationColor` apply in the foreground, background and killed states. You do **not** need `com.google.firebase.messaging.default_notification_icon` / `_color` for ComRaid; set them only for non-ComRaid FCM notification messages your app also receives.

**Static frameworks (`useFrameworks: "static"`).** Supported, for example when you use `@react-native-firebase`. The iOS native code does not need Clang modules, so no Podfile patches are required. `scripts/ios-build-matrix.sh` builds the pod for a device in the default, static, and build-from-source configurations (Debug and Release). With static frameworks, remove the notification-service extension and countdown widget targets, since CocoaPods cannot mix framework and non-framework embedded targets (the script does this on its temporary copy).

You may also pass `android.googleServicesFile` as a plugin option (same path). The plugin:

- Applies the `com.google.gms.google-services` Gradle plugin and copies `google-services.json` when `android.googleServicesFile` is set (Expo config or plugin option)
- Adds the host `firebase-messaging` dependency (required because the Android SDK depends on FCM as `compileOnly`)
- Writes Android meta-data for default channel id/name, small icon, and optional notification color (`com.comraid.*`); the color becomes the default `android.accentColor`
- Generates the Android small icon when `android.smallIcon` is set (see below)
- Declares `POST_NOTIFICATIONS`
- Registers `com.comraid.android.internal.ComraidMessagingService` for FCM (disable with `android.includeMessagingService: false` if the host subclasses it)
- Adds iOS `UIBackgroundModes` `remote-notification`
- Sets `aps-environment` (`development` for `sandbox`, `production` for `production`) from `ios.apnsEnvironment`
- With `ios.storageSuiteName`, adds the App Group entitlement on the main app (pass the same id to `initialize`)
- Wires AppDelegate for APNs token + `UNUserNotificationCenter` delegate via `RNComraidPushDelegate` (disable with `ios.wireAppDelegate: false` for bare apps that install the delegate themselves)
- With `ios.countdownWidget: true`, adds a `ComRaidCountdownWidget` Widget Extension (bundle id `<app bundle id>.ComRaidCountdownWidget`) that draws a timer's countdown as a Live Activity on the Lock Screen and in the Dynamic Island, and sets `NSSupportsLiveActivities` on the app. The extension needs iOS 16.2 or later, links the `ComRaid` pod like the notification extension, and is registered with EAS Build. It is **off by default** because it adds a target to the app, which needs its own signing profile. Without it, `showCountdown` on iOS shows only the ordinary notification.
- With `ios.liveActivityWidget: true`, the same extension also holds a ready layout for the generic Live activity (`startActivity`), reading `title`, `body`, `status`, `progress`, `icon`, `color` and `background`. With `ios.liveActivityWidget: { swiftFile: './live-activity/Layout.swift' }` it holds your own layout instead: the file must declare `struct ComRaidCustomLiveActivity: Widget`, and is copied in on every prebuild. Either option adds the extension and sets `NSSupportsLiveActivities`; the extension is created once, so run `expo prebuild --clean` after changing these options.
- With `ios.notificationServiceExtension: true`, adds a `ComRaidNotificationService` Notification Service Extension (bundle id `<app bundle id>.ComRaidNotificationService`) that shows push images/action buttons and sends the delivered ACK via `RemoteNotificationDisplay.enrich` (bakes in `storageSuiteName` + App Group entitlement), links it to the `ComRaid` pod (from the public repository at the same release), and registers it with EAS Build (`extra.eas.build.experimental.ios.appExtensions`). It signs with `ios.appleTeamId` (plugin option or Expo `ios.appleTeamId`), else the app target's team. If you use a local checkout (`ios.comraidPath`), the extension uses the same `:path`.

App ID is passed at runtime via `initialize`, not only in the plugin. Create the Firebase project / APNs key in the provider consoles; the plugin only applies the native wiring.

## Native SDK versions

The native SDKs come from their public release channels, pinned to the releases this version was built against:

| Platform | Source | Default |
|----------|--------|---------|
| Android | [JitPack](https://jitpack.io/#comraid-io/comraid-android) | `com.github.comraid-io:comraid-android:v0.3.0` (`android/build.gradle`; override with the Gradle property `comraidAndroidVersion`) |
| iOS | Swift Package Manager | `https://github.com/comraid-io/comraid-ios.git`, exactly `0.3.0` (`ReactNativeComraid.podspec`) |

Both releases include Live activities and Countdown and Pinned notifications.

### Android: JitPack

`android/build.gradle` resolves the SDK from JitPack, through a repository that serves only the `com.github.comraid-io` group. The app that consumes this package decides how its dependencies are resolved, so it needs that repository too:

- **Expo:** the config plugin adds it to the host `allprojects.repositories` (once, and not if the app already declares JitPack).
- **Bare React Native:** add this to the root `android/build.gradle`:

  ```groovy
  allprojects {
    repositories {
      maven {
        url 'https://jitpack.io'
        content { includeGroup 'com.github.comraid-io' }
      }
    }
  }
  ```

- **Apps that use `dependencyResolutionManagement` with `FAIL_ON_PROJECT_REPOS`:** declare the same repository in `settings.gradle` instead.

Bare Android apps should also forward permission results so the native SDK can sync permission after the prompt. The Expo plugin adds this override. In `MainActivity`:

```kotlin
override fun onRequestPermissionsResult(
  requestCode: Int,
  permissions: Array<String>,
  grantResults: IntArray,
) {
  super.onRequestPermissionsResult(requestCode, permissions, grantResults)
  ComRaid.onRequestPermissionsResult(requestCode, grantResults)
}
```

### iOS: Swift Package Manager

`ReactNativeComraid.podspec` uses React Native's `spm_dependency` to add the ComRaid Swift package to the pod, so no CocoaPods `ComRaid` pod is needed in the app target. This needs Xcode 16 or later (the package uses Swift tools 6.0) and the standard React Native `Podfile`, which calls `react_native_post_install`. React Native warns about static linking; `USE_FRAMEWORKS=dynamic pod install` avoids it.

The `ComRaid` pod is not on CocoaPods trunk. A Notification Service Extension is a separate binary that cannot use the app's package reference, so the Expo plugin links it from the public repository at the same release:

```ruby
target 'ComRaidNotificationService' do
  pod 'ComRaid', :git => 'https://github.com/comraid-io/comraid-ios.git', :tag => '0.3.0'
end
```

### Local override (development)

**Android — mavenLocal from a checkout path:**

```sh
./scripts/publish-android-local.sh ../comraid-android
# equivalent: (cd ../comraid-android && ./gradlew :comraid:publishToMavenLocal)
```

Then build with `-PcomraidAndroidLocal=true` (or set `comraidAndroidLocal=true` in the app's `gradle.properties`). That makes `android/build.gradle` use `mavenLocal()` and the plain version (for example `0.3.0`) instead of the JitPack tag. With the Expo plugin, also set the plugin option `android.useMavenLocal: true` so the generated project can read `~/.m2` (it is off by default, so published builds never depend on it). Direct `includeBuild` of `comraid-android` is not supported against Expo's AGP (the SDK ships AGP 9; Expo apps use 8.x), so use mavenLocal.

**iOS — local checkout:** set the environment variable `COMRAID_IOS_PATH` to a `comraid-ios` checkout whenever you run `pod install`. The podspec then uses the `ComRaid` pod from the Podfile instead of Swift Package Manager. In a Podfile:

```ruby
ENV['COMRAID_IOS_PATH'] ||= '../comraid-ios'
pod 'ComRaid', :path => '../comraid-ios'
```

Expo: set plugin option `ios.comraidPath` (path relative to the generated `ios/` directory). The config plugin writes both lines above into the Podfile and uses the same `:path` for `ComRaidNotificationService`.

Bare React Native without the Expo plugin: add the Podfile lines yourself after autolinking.

## Example app

See [`example/`](./example/) — Expo SDK 58 / RN 0.88 New Architecture playground that exercises the public methods (initialize, permission, register, login, Properties/Attributes, receive events, present/ACKs, schedule/timer, countdown/pinned/remove). Dev client only (not Expo Go). Setup notes in [`example/README.md`](./example/README.md).

## Releasing

Package version is `package.json` / podspec `spec.version` (SemVer, **no `v` prefix** on the git tag — e.g. `0.3.0`).

```sh
npm run check
npm run pack:dry-run   # npm pack --dry-run + publint
git tag 0.3.0
git push origin 0.3.0
```

Actual `npm publish` is owned by the launch tracker (npm org / domain readiness). Draft GitHub Actions: [`.github/workflows/release-publish.yml`](./.github/workflows/release-publish.yml) — enablement blocked on [v1-tracker #35](https://github.com/comraid-io/planning/blob/main/.scratch/v1-tracker/issues/35-ci-github-actions-sdk-repos.md).

## Local verification

```sh
npm test
npm run check
npm run pack:dry-run
```

npm publish is blocked on domain/email readiness (#27); do not publish from a dirty tree.
