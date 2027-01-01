'use strict';

const { mergeContents } = require('@expo/config-plugins/build/utils/generateCode');

const MESSAGING_SERVICE = 'com.comraid.android.internal.ComraidMessagingService';
const POST_NOTIFICATIONS = 'android.permission.POST_NOTIFICATIONS';
const FCM_EVENT = 'com.google.firebase.MESSAGING_EVENT';
const FIREBASE_MESSAGING_DEPENDENCY = 'com.google.firebase:firebase-messaging:24.1.1';
const DEFAULT_NOTIFICATION_COLOR_META = 'com.comraid.DEFAULT_NOTIFICATION_COLOR';
const APP_DELEGATE_TAG = 'comraid-push';

/**
 * Declares ComRaid's FCM MessagingService on the host application (idempotent).
 * @param {Record<string, unknown>} application AndroidManifest application node
 */
function addFcmMessagingService(application) {
  if (!Array.isArray(application.service)) {
    application.service = [];
  }
  const exists = application.service.some(
    entry => entry?.$?.['android:name'] === MESSAGING_SERVICE,
  );
  if (exists) return application;
  application.service.push({
    $: {
      'android:name': MESSAGING_SERVICE,
      'android:exported': 'false',
    },
    'intent-filter': [
      {
        action: [{ $: { 'android:name': FCM_EVENT } }],
      },
    ],
  });
  return application;
}

/**
 * Ensures UIBackgroundModes includes remote-notification (idempotent).
 * @param {Record<string, unknown>} plist
 */
function ensureBackgroundModes(plist) {
  const existing = Array.isArray(plist.UIBackgroundModes) ? plist.UIBackgroundModes : [];
  const modes = new Set(existing);
  modes.add('remote-notification');
  plist.UIBackgroundModes = [...modes];
  return plist;
}

/**
 * Adds firebase-messaging to the host app's build.gradle (idempotent).
 * ComRaid Android uses compileOnly for FCM, so the app must supply it.
 * @param {string} appBuildGradle
 */
function ensureFirebaseMessagingDependency(appBuildGradle) {
  if (appBuildGradle.includes('com.google.firebase:firebase-messaging')) {
    return appBuildGradle;
  }
  const dependencyLine = `    implementation("${FIREBASE_MESSAGING_DEPENDENCY}")`;
  if (/dependencies\s*\{/.test(appBuildGradle)) {
    return appBuildGradle.replace(/dependencies\s*\{/, match => `${match}\n${dependencyLine}`);
  }
  return `${appBuildGradle.trimEnd()}\n\ndependencies {\n${dependencyLine}\n}\n`;
}

/**
 * Writes default notification color meta-data (idempotent).
 * @param {Record<string, unknown>} application
 * @param {string} color Hex color, e.g. `#FF5722`
 */
function ensureNotificationColorMeta(application, color) {
  if (!color) return application;
  if (!Array.isArray(application['meta-data'])) {
    application['meta-data'] = [];
  }
  const existing = application['meta-data'].find(
    entry => entry?.$?.['android:name'] === DEFAULT_NOTIFICATION_COLOR_META,
  );
  if (existing) {
    existing.$['android:value'] = color;
    return application;
  }
  application['meta-data'].push({
    $: {
      'android:name': DEFAULT_NOTIFICATION_COLOR_META,
      'android:value': color,
    },
  });
  return application;
}

/**
 * Apple's `aps-environment` entitlement takes `development` or `production`; the plugin option says
 * `sandbox` for development. Returns undefined for anything else, so no entitlement is written.
 * @param {string | undefined} apnsEnvironment
 */
function apsEnvironmentEntitlement(apnsEnvironment) {
  if (apnsEnvironment === 'sandbox') return 'development';
  if (apnsEnvironment === 'production') return 'production';
  return undefined;
}

/**
 * Forwards Activity permission results to the Android SDK so prompt completion can sync
 * OS notification permission. Idempotent.
 * @param {string} contents
 * @param {'java' | 'kt'} language
 */
function modifyMainActivity(contents, language) {
  // An app with its own override keeps it: a second one would not compile.
  if (contents.includes('onRequestPermissionsResult')) {
    return contents;
  }
  if (language === 'kt') {
    return modifyKotlinMainActivity(contents);
  }
  if (language === 'java') {
    return modifyJavaMainActivity(contents);
  }
  return contents;
}

function modifyKotlinMainActivity(src) {
  let next = src;
  if (!next.includes('import com.comraid.android.ComRaid')) {
    next = next.replace(/^(package .*\n)/m, `$1\nimport com.comraid.android.ComRaid\n`);
    if (!next.includes('import com.comraid.android.ComRaid')) {
      next = `import com.comraid.android.ComRaid\n${next}`;
    }
  }
  const method = `
  override fun onRequestPermissionsResult(
    requestCode: Int,
    permissions: Array<String>,
    grantResults: IntArray,
  ) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    ComRaid.onRequestPermissionsResult(requestCode, grantResults)
  }
`;
  if (next.includes('class MainActivity')) {
    return next.replace(/class MainActivity[^{]*\{/, match => `${match}\n${method}`);
  }
  return next;
}

function modifyJavaMainActivity(src) {
  let next = src;
  if (!next.includes('import com.comraid.android.ComRaid;')) {
    next = next.replace(/^(package .*;\n)/m, `$1\nimport com.comraid.android.ComRaid;\n`);
    if (!next.includes('import com.comraid.android.ComRaid;')) {
      next = `import com.comraid.android.ComRaid;\n${next}`;
    }
  }
  const method = `
  @Override
  public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    ComRaid.onRequestPermissionsResult(requestCode, grantResults);
  }
`;
  if (next.includes('class MainActivity')) {
    return next.replace(/class MainActivity[^{]*\{/, match => `${match}\n${method}`);
  }
  return next;
}

/**
 * Injects ComRaid APNs token + notification-delegate install into AppDelegate.
 * @param {string} contents
 * @param {'swift' | 'objc' | 'objcpp'} language
 */
function modifyAppDelegate(contents, language) {
  if (language === 'swift') {
    return modifySwiftAppDelegate(contents);
  }
  if (language === 'objc' || language === 'objcpp') {
    return modifyObjCAppDelegate(contents);
  }
  return contents;
}

function modifySwiftAppDelegate(src) {
  let next = src;
  if (!next.includes('import ReactNativeComraid') && !next.includes('RNComraidPushDelegate')) {
    const importMatch = next.match(/^import .+$/m);
    if (importMatch) {
      next = next.replace(importMatch[0], `${importMatch[0]}\nimport ReactNativeComraid`);
    } else {
      next = `import ReactNativeComraid\n${next}`;
    }
  }

  if (!next.includes('RNComraidPushDelegate.install()')) {
    const launchAnchor =
      /return super\.application\(\s*application,\s*didFinishLaunchingWithOptions:\s*launchOptions\s*\)/;
    if (launchAnchor.test(next)) {
      const merged = mergeContents({
        src: next,
        newSrc: '    RNComraidPushDelegate.install()',
        tag: `${APP_DELEGATE_TAG}-install`,
        anchor: launchAnchor,
        offset: 0,
        comment: '//',
      });
      next = merged.contents;
    } else {
      const alt = /return [^\n]*didFinishLaunchingWithOptions[^\n]*/;
      if (alt.test(next)) {
        const merged = mergeContents({
          src: next,
          newSrc: '    RNComraidPushDelegate.install()',
          tag: `${APP_DELEGATE_TAG}-install`,
          anchor: alt,
          offset: 0,
          comment: '//',
        });
        next = merged.contents;
      }
    }
  }

  if (!next.includes('didRegisterForRemoteNotificationsWithDeviceToken')) {
    const tokenMethod = `
  public override func application(
    _ application: UIApplication,
    didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data
  ) {
    super.application(application, didRegisterForRemoteNotificationsWithDeviceToken: deviceToken)
    RNComraidPushDelegate.setDeviceToken(deviceToken)
  }`;
    next = insertBeforeAppDelegateClassEnd(next, tokenMethod, `${APP_DELEGATE_TAG}-token`);
  } else if (!next.includes('RNComraidPushDelegate.setDeviceToken')) {
    const merged = mergeContents({
      src: next,
      newSrc: '    RNComraidPushDelegate.setDeviceToken(deviceToken)',
      tag: `${APP_DELEGATE_TAG}-token-call`,
      anchor: /didRegisterForRemoteNotificationsWithDeviceToken[^{]*\{/,
      offset: 1,
      comment: '//',
    });
    next = merged.contents;
  }

  if (!next.includes('didReceiveRemoteNotification')) {
    const fetchMethod = `
  public override func application(
    _ application: UIApplication,
    didReceiveRemoteNotification userInfo: [AnyHashable: Any],
    fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void
  ) {
    RNComraidPushDelegate.handleRemoteNotification(userInfo, fetchCompletionHandler: completionHandler)
  }`;
    next = insertBeforeAppDelegateClassEnd(next, fetchMethod, `${APP_DELEGATE_TAG}-fetch`);
  } else if (!next.includes('RNComraidPushDelegate.handleRemoteNotification')) {
    const merged = mergeContents({
      src: next,
      newSrc:
        '    RNComraidPushDelegate.handleRemoteNotification(userInfo, fetchCompletionHandler: completionHandler)',
      tag: `${APP_DELEGATE_TAG}-fetch-call`,
      anchor: /didReceiveRemoteNotification[^{]*\{/,
      offset: 1,
      comment: '//',
    });
    next = merged.contents;
  }

  return next;
}

/**
 * Inserts a tagged block just before the closing brace of the Swift `AppDelegate` class.
 * mergeContents anchors on the first matching line, which for `}` is inside the first method.
 */
function insertBeforeAppDelegateClassEnd(src, block, tag) {
  const lines = src.split('\n');
  const start = lines.findIndex(line => /\bclass\s+AppDelegate\b/.test(line));
  if (start === -1) return src;
  let depth = 0;
  let opened = false;
  for (let i = start; i < lines.length; i++) {
    for (const ch of lines[i]) {
      if (ch === '{') {
        depth++;
        opened = true;
      } else if (ch === '}') {
        depth--;
      }
    }
    if (opened && depth === 0) {
      lines.splice(
        i,
        0,
        `// @generated begin ${tag} - expo prebuild (DO NOT MODIFY)`,
        ...block.split('\n'),
        `// @generated end ${tag}`,
      );
      return lines.join('\n');
    }
  }
  return src;
}

function modifyObjCAppDelegate(src) {
  let next = src;
  if (!next.includes('RNComraidPushDelegate.h')) {
    const importLine = '#import "RNComraidPushDelegate.h"';
    if (next.includes('#import "AppDelegate.h"')) {
      next = next.replace(
        '#import "AppDelegate.h"',
        `#import "AppDelegate.h"\n${importLine}`,
      );
    } else {
      next = `${importLine}\n${next}`;
    }
  }

  // mergeContents matches per line; Expo ObjC templates put `{` on the following line.
  const launchSignature =
    /- \(BOOL\)application:\(UIApplication \*\)application didFinishLaunchingWithOptions:\(NSDictionary \*\)launchOptions/;
  if (launchSignature.test(next) && !next.includes('[RNComraidPushDelegate install]')) {
    const merged = mergeContents({
      src: next,
      newSrc: '  [RNComraidPushDelegate install];',
      tag: `${APP_DELEGATE_TAG}-install`,
      anchor: launchSignature,
      offset: 2,
      comment: '//',
    });
    next = merged.contents;
  }

  if (!next.includes('didRegisterForRemoteNotificationsWithDeviceToken')) {
    const tokenMethod = `
- (void)application:(UIApplication *)application didRegisterForRemoteNotificationsWithDeviceToken:(NSData *)deviceToken
{
  [RNComraidPushDelegate setDeviceToken:deviceToken];
}`;
    const merged = mergeContents({
      src: next,
      newSrc: tokenMethod,
      tag: `${APP_DELEGATE_TAG}-token`,
      anchor: /@end\s*$/,
      offset: 0,
      comment: '//',
    });
    next = merged.contents;
  } else if (!next.includes('[RNComraidPushDelegate setDeviceToken')) {
    const merged = mergeContents({
      src: next,
      newSrc: '  [RNComraidPushDelegate setDeviceToken:deviceToken];',
      tag: `${APP_DELEGATE_TAG}-token-call`,
      anchor: /didRegisterForRemoteNotificationsWithDeviceToken[^{]*\{/,
      offset: 1,
      comment: '//',
    });
    next = merged.contents;
  }

  if (!next.includes('didReceiveRemoteNotification')) {
    const fetchMethod = `
- (void)application:(UIApplication *)application
didReceiveRemoteNotification:(NSDictionary *)userInfo
fetchCompletionHandler:(void (^)(UIBackgroundFetchResult))completionHandler
{
  [RNComraidPushDelegate handleRemoteNotification:userInfo fetchCompletionHandler:completionHandler];
}`;
    const merged = mergeContents({
      src: next,
      newSrc: fetchMethod,
      tag: `${APP_DELEGATE_TAG}-fetch`,
      anchor: /@end\s*$/,
      offset: 0,
      comment: '//',
    });
    next = merged.contents;
  } else if (!next.includes('[RNComraidPushDelegate handleRemoteNotification')) {
    const merged = mergeContents({
      src: next,
      newSrc:
        '  [RNComraidPushDelegate handleRemoteNotification:userInfo fetchCompletionHandler:completionHandler];',
      tag: `${APP_DELEGATE_TAG}-fetch-call`,
      anchor: /didReceiveRemoteNotification[^{]*\{/,
      offset: 1,
      comment: '//',
    });
    next = merged.contents;
  }

  return next;
}

const MAVEN_LOCAL_TAG = 'comraid-maven-local';

/**
 * Ensures `mavenLocal()` is in `allprojects.repositories` (idempotent).
 * Prefer the dependency repos block over `buildscript.repositories`.
 * @param {string} projectBuildGradle
 */
function ensureMavenLocalRepository(projectBuildGradle) {
  const allprojectsRepos =
    /allprojects\s*\{[\s\S]*?repositories\s*\{[\s\S]*?mavenLocal\s*\(/;
  if (allprojectsRepos.test(projectBuildGradle)) {
    return projectBuildGradle;
  }
  const allprojectsReposBlock = /allprojects\s*\{[\s\S]*?repositories\s*\{/;
  if (allprojectsReposBlock.test(projectBuildGradle)) {
    return projectBuildGradle.replace(
      allprojectsReposBlock,
      match => `${match}\n        mavenLocal()`,
    );
  }
  return `${projectBuildGradle.trimEnd()}

// @generated begin ${MAVEN_LOCAL_TAG}
allprojects {
  repositories {
    mavenLocal()
  }
}
// @generated end ${MAVEN_LOCAL_TAG}
`;
}

const JITPACK_TAG = 'comraid-jitpack';
const JITPACK_GROUP = 'com.github.comraid-io';

/**
 * The ComRaid Android SDK is published through JitPack. The consuming app's
 * `allprojects.repositories` is what resolves it, so add a JitPack repository that only
 * serves the comraid group (idempotent; leaves any existing JitPack entry alone, such as
 * the unfiltered `www.jitpack.io` one in Expo's own template).
 * @param {string} projectBuildGradle
 * @param {'groovy' | 'kt'} [language]
 */
function ensureJitpackRepository(projectBuildGradle, language = 'groovy') {
  if (
    projectBuildGradle.includes('jitpack.io') ||
    projectBuildGradle.includes(`@generated begin ${JITPACK_TAG}`)
  ) {
    return projectBuildGradle;
  }
  const repo =
    language === 'kt'
      ? `maven {
            url = uri("https://jitpack.io")
            content { includeGroup("${JITPACK_GROUP}") }
        }`
      : `maven {
            url 'https://jitpack.io'
            content { includeGroup '${JITPACK_GROUP}' }
        }`;
  const allprojectsReposBlock = /allprojects\s*\{[\s\S]*?repositories\s*\{/;
  if (allprojectsReposBlock.test(projectBuildGradle)) {
    return projectBuildGradle.replace(
      allprojectsReposBlock,
      match => `${match}
        // @generated begin ${JITPACK_TAG}
        ${repo}
        // @generated end ${JITPACK_TAG}`,
    );
  }
  return `${projectBuildGradle.trimEnd()}

// @generated begin ${JITPACK_TAG}
allprojects {
    repositories {
        ${repo}
    }
}
// @generated end ${JITPACK_TAG}
`;
}

module.exports = {
  apsEnvironmentEntitlement,
  MESSAGING_SERVICE,
  POST_NOTIFICATIONS,
  FCM_EVENT,
  FIREBASE_MESSAGING_DEPENDENCY,
  DEFAULT_NOTIFICATION_COLOR_META,
  addFcmMessagingService,
  ensureBackgroundModes,
  ensureFirebaseMessagingDependency,
  ensureNotificationColorMeta,
  ensureMavenLocalRepository,
  ensureJitpackRepository,
  modifyAppDelegate,
  modifyMainActivity,
};
