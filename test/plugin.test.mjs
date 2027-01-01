import assert from 'node:assert/strict';
import test from 'node:test';
import {
	addFcmMessagingService,
	ensureBackgroundModes,
	ensureFirebaseMessagingDependency,
	ensureNotificationColorMeta,
	modifyAppDelegate,
	modifyMainActivity,
	apsEnvironmentEntitlement,
	POST_NOTIFICATIONS,
	MESSAGING_SERVICE,
	FIREBASE_MESSAGING_DEPENDENCY,
	DEFAULT_NOTIFICATION_COLOR_META,
} from '../plugin/build/android-ios-helpers.js';

test('Expo helpers register ComraidMessagingService for FCM', () => {
	const application = { $: { 'android:name': '.MainApplication' } };
	addFcmMessagingService(application);
	assert.equal(application.service.length, 1);
	assert.equal(application.service[0].$['android:name'], MESSAGING_SERVICE);
	assert.equal(
		application.service[0]['intent-filter'][0].action[0].$['android:name'],
		'com.google.firebase.MESSAGING_EVENT',
	);
});

test('Expo helpers are idempotent for messaging service', () => {
	const application = { $: { 'android:name': '.MainApplication' } };
	addFcmMessagingService(application);
	addFcmMessagingService(application);
	assert.equal(application.service.length, 1);
});

test('Expo helpers add remote-notification background mode', () => {
	const plist = {};
	ensureBackgroundModes(plist);
	assert.deepEqual(plist.UIBackgroundModes, ['remote-notification']);
	ensureBackgroundModes(plist);
	assert.deepEqual(plist.UIBackgroundModes, ['remote-notification']);
});

test('POST_NOTIFICATIONS constant is the Android 13 permission', () => {
	assert.equal(POST_NOTIFICATIONS, 'android.permission.POST_NOTIFICATIONS');
});

test('Expo helpers add firebase-messaging to app build.gradle', () => {
	const gradle = `dependencies {
    implementation("com.facebook.react:react-android")
}
`;
	const next = ensureFirebaseMessagingDependency(gradle);
	assert.match(next, /com\.google\.firebase:firebase-messaging:/);
	assert.equal(ensureFirebaseMessagingDependency(next), next);
	assert.equal(FIREBASE_MESSAGING_DEPENDENCY, 'com.google.firebase:firebase-messaging:24.1.1');
});

test('Expo helpers write default notification color meta when provided', () => {
	const application = { $: { 'android:name': '.MainApplication' }, 'meta-data': [] };
	ensureNotificationColorMeta(application, '#FF5722');
	const entry = application['meta-data'].find(
		item => item?.$?.['android:name'] === DEFAULT_NOTIFICATION_COLOR_META,
	);
	assert.ok(entry);
	assert.equal(entry.$['android:value'], '#FF5722');
	ensureNotificationColorMeta(application, '#FF5722');
	assert.equal(
		application['meta-data'].filter(
			item => item?.$?.['android:name'] === DEFAULT_NOTIFICATION_COLOR_META,
		).length,
		1,
	);
});

test('Expo helpers wire APNs token + notification delegate in Swift AppDelegate', () => {
	const src = `import Expo
import React

@UIApplicationMain
public class AppDelegate: ExpoAppDelegate {
  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}
`;
	const next = modifyAppDelegate(src, 'swift');
	assert.match(next, /RNComraidPushDelegate\.install\(\)/);
	assert.match(
		next,
		/didRegisterForRemoteNotificationsWithDeviceToken[\s\S]*RNComraidPushDelegate\.setDeviceToken/,
	);
	assert.match(
		next,
		/didReceiveRemoteNotification[\s\S]*fetchCompletionHandler[\s\S]*RNComraidPushDelegate\.handleRemoteNotification/,
	);
	assert.equal(modifyAppDelegate(next, 'swift'), next);
	// The new methods are AppDelegate members, not nested inside didFinishLaunching.
	const launchBody = next.slice(next.indexOf('didFinishLaunchingWithOptions'), next.indexOf('didRegisterFor'));
	assert.match(launchBody, /return super\.application[^\n]*\n  \}/);
	assert.match(next, /RNComraidPushDelegate\.handleRemoteNotification[^\n]*\n  \}\n\/\/ @generated end comraid-push-fetch\n\}/);
});

// Expo SDK 58: SceneDelegate starts React Native, so AppDelegate has an extra protocol and no window setup.
test('Expo helpers wire the scene-based Swift AppDelegate', () => {
	const src = `internal import Expo
import React
import ReactAppDependencyProvider

@main
class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {
  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    reactNativeFactory = factory

    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}

class ReactNativeDelegate: ExpoReactNativeFactoryDelegate {
}
`;
	const next = modifyAppDelegate(src, 'swift');
	assert.match(next, /^import ReactNativeComraid$/m);
	assert.match(next, /RNComraidPushDelegate\.install\(\)[\s\S]*return super\.application/);
	const appDelegate = next.slice(0, next.indexOf('class ReactNativeDelegate'));
	assert.match(appDelegate, /RNComraidPushDelegate\.setDeviceToken/);
	assert.match(appDelegate, /RNComraidPushDelegate\.handleRemoteNotification/);
	assert.equal(modifyAppDelegate(next, 'swift'), next);
});

test('Expo helpers wire APNs token + notification delegate in ObjC AppDelegate', () => {
	const src = `#import "AppDelegate.h"

@implementation AppDelegate

- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)launchOptions
{
  return YES;
}

@end
`;
	const next = modifyAppDelegate(src, 'objc');
	assert.match(next, /\[RNComraidPushDelegate install\]/);
	assert.match(
		next,
		/didRegisterForRemoteNotificationsWithDeviceToken[\s\S]*setDeviceToken/,
	);
	assert.match(
		next,
		/didReceiveRemoteNotification[\s\S]*fetchCompletionHandler[\s\S]*handleRemoteNotification/,
	);
	assert.equal(modifyAppDelegate(next, 'objc'), next);
});

test('Expo helpers add fetch handler when install already present (upgrade path)', () => {
	const src = `import Expo
import ReactNativeComraid

@UIApplicationMain
public class AppDelegate: ExpoAppDelegate {
  public override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    RNComraidPushDelegate.install()
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  public override func application(
    _ application: UIApplication,
    didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data
  ) {
    super.application(application, didRegisterForRemoteNotificationsWithDeviceToken: deviceToken)
    RNComraidPushDelegate.setDeviceToken(deviceToken)
  }
}
`;
	const next = modifyAppDelegate(src, 'swift');
	assert.match(
		next,
		/didReceiveRemoteNotification[\s\S]*fetchCompletionHandler[\s\S]*RNComraidPushDelegate\.handleRemoteNotification/,
	);
	assert.equal(modifyAppDelegate(next, 'swift'), next);
});

test('Notification Service Extension Podfile target links ComRaid once', async () => {
	const { addNotificationServicePodTarget, NSE_TARGET_NAME } = await import(
		'../plugin/build/notification-service-extension.js'
	);
	const podfile = "target 'App' do\n  use_expo_modules!\nend\n";
	const next = addNotificationServicePodTarget(podfile);
	assert.match(
		next,
		new RegExp(
			`target '${NSE_TARGET_NAME}' do\\n  use_frameworks! .*\\n  use_frameworks! .*\\n  pod 'ComRaid', :git => 'https://github.com/comraid-io/comraid-ios.git', :tag => '0.3.0'\\nend`,
		),
	);
	assert.ok(next.startsWith(podfile.trimEnd()));
	assert.equal(addNotificationServicePodTarget(next), next);
});

test('Notification Service Extension source enriches through RemoteNotificationDisplay', async () => {
	const { notificationServiceSwiftSource, notificationServicePlist } = await import(
		'../plugin/build/notification-service-extension.js'
	);
	const source = notificationServiceSwiftSource();
	assert.match(source, /import ComRaid/);
	assert.match(source, /RemoteNotificationDisplay\.enrich\(request\)/);
	assert.match(source, /serviceExtensionTimeWillExpire/);
	const plist = notificationServicePlist({ version: '2.1.0', buildNumber: '42' });
	assert.match(plist, /com\.apple\.usernotifications\.service/);
	assert.match(plist, /<string>2\.1\.0<\/string>/);
	assert.match(plist, /<string>42<\/string>/);
});

test('Notification Service Extension template passes storageSuiteName for delivered ACK', async () => {
	const {
		notificationServiceSwiftSource,
		notificationServiceEntitlements,
		ensureAppGroupEntitlement,
		addEasAppExtension,
		NSE_TARGET_NAME,
	} = await import('../plugin/build/notification-service-extension.js');
	const suite = 'group.com.example.app.comraid';
	const source = notificationServiceSwiftSource({ storageSuiteName: suite });
	assert.match(
		source,
		/RemoteNotificationDisplay\.enrich\(request, storageSuiteName: "group\.com\.example\.app\.comraid"\)/,
	);
	assert.match(source, /delivered ACK/);
	const entitlements = notificationServiceEntitlements(suite);
	assert.match(entitlements, /com\.apple\.security\.application-groups/);
	assert.match(entitlements, new RegExp(`<string>${suite}</string>`));
	const host = ensureAppGroupEntitlement({}, suite);
	assert.deepEqual(host['com.apple.security.application-groups'], [suite]);
	const config = addEasAppExtension({}, 'com.example.app', { storageSuiteName: suite });
	assert.deepEqual(config.extra.eas.build.experimental.ios.appExtensions, [
		{
			targetName: NSE_TARGET_NAME,
			bundleIdentifier: `com.example.app.${NSE_TARGET_NAME}`,
			entitlements: { 'com.apple.security.application-groups': [suite] },
		},
	]);
});

test('Notification Service Extension registers once with EAS Build', async () => {
	const { addEasAppExtension, NSE_TARGET_NAME } = await import(
		'../plugin/build/notification-service-extension.js'
	);
	const config = addEasAppExtension(addEasAppExtension({}, 'com.example.app'), 'com.example.app');
	assert.deepEqual(config.extra.eas.build.experimental.ios.appExtensions, [
		{
			targetName: NSE_TARGET_NAME,
			bundleIdentifier: `com.example.app.${NSE_TARGET_NAME}`,
			entitlements: {},
		},
	]);
});

test('Expo plugin forwards MainActivity permission results to the Android SDK', () => {
	const kotlin = `package com.example.app

import com.facebook.react.ReactActivity

class MainActivity : ReactActivity() {
}
`;
	const once = modifyMainActivity(kotlin, 'kt');
	assert.match(once, /import com\.comraid\.android\.ComRaid/);
	assert.match(once, /ComRaid\.onRequestPermissionsResult\(requestCode, grantResults\)/);
	assert.equal(modifyMainActivity(once, 'kt'), once);

	const java = `package com.example.app;

import com.facebook.react.ReactActivity;

public class MainActivity extends ReactActivity {
}
`;
	const javaOnce = modifyMainActivity(java, 'java');
	assert.match(javaOnce, /import com\.comraid\.android\.ComRaid;/);
	assert.match(javaOnce, /ComRaid\.onRequestPermissionsResult\(requestCode, grantResults\)/);
	assert.equal(modifyMainActivity(javaOnce, 'java'), javaOnce);
});

test('MainActivity edit goes at class level when methods have nested blocks', () => {
	const kotlin = `package com.example.app

import android.os.Bundle
import com.facebook.react.ReactActivity

class MainActivity : ReactActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(null)
  }

  override fun invokeDefaultOnBackPressed() {
    if (!moveTaskToBack(false)) {
      super.invokeDefaultOnBackPressed()
    }
  }
}
`;
	const java = `package com.example.app;

public class MainActivity extends ReactActivity {
  @Override
  public void invokeDefaultOnBackPressed() {
    if (!moveTaskToBack(false)) {
      super.invokeDefaultOnBackPressed();
    }
  }
}
`;
	for (const [source, language] of [[kotlin, 'kt'], [java, 'java']]) {
		const out = modifyMainActivity(source, language);
		const before = out.slice(0, out.indexOf('onRequestPermissionsResult'));
		const depth = before.split('{').length - before.split('}').length;
		assert.equal(depth, 1, `${language}: the override must sit directly in the class`);
	}
});

test('MainActivity that already handles permission results is left alone', () => {
	const kotlin = `package com.example.app

class MainActivity : ReactActivity() {
  override fun onRequestPermissionsResult(code: Int, names: Array<String>, results: IntArray) {
    super.onRequestPermissionsResult(code, names, results)
  }
}
`;
	assert.equal(modifyMainActivity(kotlin, 'kt'), kotlin);
});

test('the aps-environment entitlement uses Apple values, never "sandbox"', () => {
	assert.equal(apsEnvironmentEntitlement('sandbox'), 'development');
	assert.equal(apsEnvironmentEntitlement('production'), 'production');
	assert.equal(apsEnvironmentEntitlement(undefined), undefined);
	assert.equal(apsEnvironmentEntitlement('staging'), undefined);
});
