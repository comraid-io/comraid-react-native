'use strict';

const fs = require('fs');
const path = require('path');

const {
  AndroidConfig,
  createRunOncePlugin,
  withAndroidManifest,
  withAppBuildGradle,
  withAppDelegate,
  withMainActivity,
  withDangerousMod,
  withEntitlementsPlist,
  withInfoPlist,
  withProjectBuildGradle,
  withXcodeProject,
} = require('@expo/config-plugins');

const {
  POST_NOTIFICATIONS,
  addFcmMessagingService,
  ensureBackgroundModes,
  ensureFirebaseMessagingDependency,
  ensureMavenLocalRepository,
  ensureJitpackRepository,
  apsEnvironmentEntitlement,
  ensureNotificationColorMeta,
  modifyAppDelegate,
  modifyMainActivity,
} = require('./android-ios-helpers');
const { resolveSmallIconName, writeSmallIconDrawables } = require('./android-small-icon');
const {
  addCountdownWidgetPodTarget,
  addCountdownWidgetTarget,
  addEasWidgetExtension,
  writeCountdownWidgetFiles,
} = require('./countdown-widget');
const {
  addEasAppExtension,
  addNotificationServicePodTarget,
  addNotificationServiceTarget,
  applyComraidPodPathOverride,
  ensureAppGroupEntitlement,
  writeNotificationServiceFiles,
} = require('./notification-service-extension');

const pkg = require('../../package.json');

function withComRaid(config, options = {}) {
  const android = options.android ?? {};
  const ios = options.ios ?? {};
  const includeMessagingService = android.includeMessagingService !== false;
  const iosComraidPath = typeof ios.comraidPath === 'string' ? ios.comraidPath.trim() : '';

  // Prefer plugin option, then Expo app config `android.googleServicesFile`.
  if (!config.android) {
    config.android = {};
  }
  if (android.googleServicesFile && !config.android.googleServicesFile) {
    config.android.googleServicesFile = android.googleServicesFile;
  }

  config = AndroidConfig.Permissions.withPermissions(config, [POST_NOTIFICATIONS]);

  if (config.android.googleServicesFile) {
    config = AndroidConfig.GoogleServices.withClassPath(config);
    config = AndroidConfig.GoogleServices.withApplyPlugin(config);
    config = AndroidConfig.GoogleServices.withGoogleServicesFile(config);
  }

  config = withAppBuildGradle(config, current => {
    if (current.modResults.language === 'groovy' || current.modResults.language === 'kt') {
      current.modResults.contents = ensureFirebaseMessagingDependency(
        current.modResults.contents,
      );
    }
    return current;
  });

  config = withProjectBuildGradle(config, current => {
    if (current.modResults.language === 'groovy' || current.modResults.language === 'kt') {
      let contents = ensureJitpackRepository(
        current.modResults.contents,
        current.modResults.language,
      );
      // A published build must not depend on the developer's ~/.m2, so this is opt-in.
      if (android.useMavenLocal === true) {
        contents = ensureMavenLocalRepository(contents);
      }
      current.modResults.contents = contents;
    }
    return current;
  });

  if (iosComraidPath) {
    config = withDangerousMod(config, [
      'ios',
      current => {
        const podfilePath = path.join(current.modRequest.platformProjectRoot, 'Podfile');
        const podfile = fs.readFileSync(podfilePath, 'utf8');
        fs.writeFileSync(podfilePath, applyComraidPodPathOverride(podfile, iosComraidPath));
        return current;
      },
    ]);
  }

  if (android.smallIcon) {
    config = withDangerousMod(config, [
      'android',
      async current => {
        await writeSmallIconDrawables({
          projectRoot: current.modRequest.projectRoot,
          platformProjectRoot: current.modRequest.platformProjectRoot,
          smallIcon: android.smallIcon,
          name: resolveSmallIconName(android),
        });
        return current;
      },
    ]);
  }

  config = withAndroidManifest(config, current => {
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(current.modResults);
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(
      application,
      'com.comraid.DEFAULT_CHANNEL_ID',
      android.defaultChannelId ?? 'comraid.general',
    );
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(
      application,
      'com.comraid.DEFAULT_CHANNEL_NAME',
      android.defaultChannelName ?? 'General',
    );
    AndroidConfig.Manifest.addMetaDataItemToMainApplication(
      application,
      'com.comraid.SMALL_ICON_RESOURCE',
      android.smallIcon
        ? resolveSmallIconName(android)
        : (android.smallIconResourceName ?? 'ic_launcher'),
    );
    if (android.defaultNotificationColor || android.notificationColor) {
      ensureNotificationColorMeta(
        application,
        android.defaultNotificationColor ?? android.notificationColor,
      );
    }
    if (includeMessagingService) {
      addFcmMessagingService(application);
    }
    return current;
  });

  config = withInfoPlist(config, current => {
    ensureBackgroundModes(current.modResults);
    if (ios.storageSuiteName) {
      current.modResults.ComRaidStorageSuiteName = ios.storageSuiteName;
    }
    return current;
  });

  if (ios.storageSuiteName) {
    config = withEntitlementsPlist(config, current => {
      ensureAppGroupEntitlement(current.modResults, ios.storageSuiteName);
      return current;
    });
  }

  if (apsEnvironmentEntitlement(ios.apnsEnvironment)) {
    config = withEntitlementsPlist(config, current => {
      // Apple's entitlement values are `development` / `production`; `sandbox` yields no token.
      current.modResults['aps-environment'] = apsEnvironmentEntitlement(ios.apnsEnvironment);
      return current;
    });
  }

  config = withMainActivity(config, current => {
    current.modResults.contents = modifyMainActivity(
      current.modResults.contents,
      current.modResults.language,
    );
    return current;
  });

  if (ios.wireAppDelegate !== false) {
    config = withAppDelegate(config, current => {
      current.modResults.contents = modifyAppDelegate(
        current.modResults.contents,
        current.modResults.language,
      );
      return current;
    });
  }

  if (ios.notificationServiceExtension === true) {
    config = withNotificationServiceExtension(config, ios, iosComraidPath);
  }

  const liveActivityWidget = parseLiveActivityWidget(ios.liveActivityWidget);
  if (ios.countdownWidget === true || liveActivityWidget) {
    config = withCountdownWidget(config, ios, iosComraidPath, {
      countdown: ios.countdownWidget === true,
      liveActivityWidget,
    });
  }

  return config;
}

/** Images, cold-device action buttons, and NSE delivered ACK need a Notification Service Extension. */
function withNotificationServiceExtension(config, ios, comraidPath = '') {
  const bundleIdentifier = config.ios?.bundleIdentifier;
  if (!bundleIdentifier) {
    throw new Error(
      '@comraid/react-native: ios.notificationServiceExtension needs expo.ios.bundleIdentifier',
    );
  }
  const storageSuiteName =
    typeof ios.storageSuiteName === 'string' ? ios.storageSuiteName.trim() : '';
  const versions = {
    version: config.version ?? '1.0.0',
    buildNumber: config.ios?.buildNumber ?? '1',
    storageSuiteName: storageSuiteName || undefined,
  };
  config = addEasAppExtension(config, bundleIdentifier, {
    storageSuiteName: storageSuiteName || undefined,
  });
  config = withDangerousMod(config, [
    'ios',
    current => {
      const iosRoot = current.modRequest.platformProjectRoot;
      writeNotificationServiceFiles(iosRoot, versions);
      const podfilePath = path.join(iosRoot, 'Podfile');
      const podfile = fs.readFileSync(podfilePath, 'utf8');
      fs.writeFileSync(
        podfilePath,
        addNotificationServicePodTarget(podfile, {
          comraidPath: comraidPath || undefined,
        }),
      );
      return current;
    },
  ]);
  config = withXcodeProject(config, current => {
    addNotificationServiceTarget(current.modResults, {
      bundleIdentifier,
      developmentTeam: ios.appleTeamId ?? config.ios?.appleTeamId,
      ...versions,
    });
    return current;
  });
  return config;
}

/**
 * `ios.liveActivityWidget`: `true` for the default layout, or `{ swiftFile }` to draw your own.
 * @returns {null | { swiftFile?: string }}
 */
function parseLiveActivityWidget(value) {
  if (value == null || value === false) return null;
  if (value === true) return {};
  if (typeof value === 'object' && !Array.isArray(value)) {
    if (value.swiftFile != null && (typeof value.swiftFile !== 'string' || !value.swiftFile.trim())) {
      throw new Error(
        '@comraid/react-native: ios.liveActivityWidget.swiftFile must be a path to a Swift file',
      );
    }
    return value.swiftFile ? { swiftFile: value.swiftFile.trim() } : {};
  }
  throw new Error(
    '@comraid/react-native: ios.liveActivityWidget must be true or { swiftFile: "./path/Layout.swift" }',
  );
}

/**
 * The widget extension: the Live Activity widgets that draw a timer's countdown (`ios.countdownWidget`)
 * and the generic Live activity (`ios.liveActivityWidget`), in one extension so the app needs a single
 * extra signing profile. Off by default: it adds an extension target, which needs its own profile.
 */
function withCountdownWidget(config, ios, comraidPath = '', which = { countdown: true }) {
  const bundleIdentifier = config.ios?.bundleIdentifier;
  const option = which.liveActivityWidget && !which.countdown ? 'ios.liveActivityWidget' : 'ios.countdownWidget';
  if (!bundleIdentifier) {
    throw new Error(`@comraid/react-native: ${option} needs expo.ios.bundleIdentifier`);
  }
  const generic = Boolean(which.liveActivityWidget) && !which.liveActivityWidget.swiftFile;
  const customPath = which.liveActivityWidget?.swiftFile;
  const versions = {
    version: config.version ?? '1.0.0',
    buildNumber: config.ios?.buildNumber ?? '1',
  };
  config = addEasWidgetExtension(config, bundleIdentifier);
  config = withInfoPlist(config, current => {
    current.modResults.NSSupportsLiveActivities = true;
    return current;
  });
  config = withDangerousMod(config, [
    'ios',
    current => {
      const iosRoot = current.modRequest.platformProjectRoot;
      let customSwiftSource;
      if (customPath) {
        const resolved = path.resolve(current.modRequest.projectRoot, customPath);
        if (!fs.existsSync(resolved)) {
          throw new Error(
            `@comraid/react-native: ios.liveActivityWidget.swiftFile not found: ${resolved}`,
          );
        }
        customSwiftSource = fs.readFileSync(resolved, 'utf8');
      }
      writeCountdownWidgetFiles(iosRoot, versions, {
        countdown: Boolean(which.countdown),
        generic,
        customSwiftSource,
      });
      const podfilePath = path.join(iosRoot, 'Podfile');
      const podfile = fs.readFileSync(podfilePath, 'utf8');
      fs.writeFileSync(
        podfilePath,
        addCountdownWidgetPodTarget(podfile, { comraidPath: comraidPath || undefined }),
      );
      return current;
    },
  ]);
  config = withXcodeProject(config, current => {
    addCountdownWidgetTarget(current.modResults, {
      bundleIdentifier,
      developmentTeam: ios.appleTeamId ?? config.ios?.appleTeamId,
      generic,
      custom: Boolean(customPath),
      ...versions,
    });
    return current;
  });
  return config;
}

module.exports = createRunOncePlugin(withComRaid, pkg.name, pkg.version);
module.exports.withComRaid = withComRaid;
