"use strict";

const fs = require("fs");
const path = require("path");

const {
  COMRAID_IOS_VERSION,
  USE_FRAMEWORKS_LINES,
  hostBuildSetting,
  unquote,
} = require("./notification-service-extension");

const CW_TARGET_NAME = "ComRaidCountdownWidget";
const CW_BUNDLE_SUFFIX = "ComRaidCountdownWidget";
const CW_SWIFT_FILE = "CountdownWidget.swift";
const CW_PLIST_FILE = `${CW_TARGET_NAME}-Info.plist`;
// Live Activities need iOS 16.2.
const CW_DEPLOYMENT_TARGET = "16.2";
const PODFILE_TAG = "comraid-countdown-widget";
const COMRAID_IOS_GIT_URL = "https://github.com/comraid-io/comraid-ios.git";

function escapeXml(value) {
  return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/**
 * The widget that draws a timer's countdown on the Lock Screen and in the Dynamic Island. It mirrors
 * `ComRaidCountdownLiveActivity` from the iOS SDK's `ComRaidWidgets` product: title and body on the
 * left, the ticking timer on the right, resting at 00:00 for the right-side style. The extension
 * links the `ComRaid` pod, which has no `ComRaidWidgets` product, so the view is written out here.
 */
const CW_GENERIC_SWIFT_FILE = "ComRaidGenericWidget.swift";
const CW_CUSTOM_SWIFT_FILE = "ComRaidCustomLiveActivity.swift";

/** The countdown widget and its timer text, as Swift. */
const CW_COUNTDOWN_WIDGET = `struct ComRaidCountdownWidget: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: ComRaidCountdownAttributes.self) { context in
      HStack(alignment: .center, spacing: 12) {
        VStack(alignment: .leading, spacing: 2) {
          Text(context.attributes.title).font(.headline)
          Text(context.attributes.body).font(.subheadline).foregroundStyle(.secondary)
        }
        Spacer(minLength: 8)
        CountdownText(
          endDate: context.state.endDate, isStale: context.isStale, restsAtZero: context.attributes.restsAtZero)
          .font(.title.monospacedDigit())
      }
      .padding()
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          Text(context.attributes.title).font(.headline)
        }
        DynamicIslandExpandedRegion(.trailing) {
          CountdownText(
            endDate: context.state.endDate, isStale: context.isStale, restsAtZero: context.attributes.restsAtZero)
            .font(.title2.monospacedDigit())
        }
        DynamicIslandExpandedRegion(.bottom) {
          Text(context.attributes.body).font(.subheadline).foregroundStyle(.secondary)
        }
      } compactLeading: {
        Image(systemName: "timer")
      } compactTrailing: {
        CountdownText(
          endDate: context.state.endDate, isStale: context.isStale, restsAtZero: context.attributes.restsAtZero)
          .frame(maxWidth: 56)
          .monospacedDigit()
      } minimal: {
        Image(systemName: "timer")
      }
    }
  }
}

/// A ticking countdown. At zero it reads "Time's up", or rests at 00:00 for the right-side style.
struct CountdownText: View {
  let endDate: Date
  let isStale: Bool
  let restsAtZero: Bool

  var body: some View {
    if isStale || endDate <= Date() {
      Text(restsAtZero ? "00:00" : "Time's up")
    } else {
      Text(timerInterval: Date()...endDate, countsDown: true)
        .multilineTextAlignment(.trailing)
    }
  }
}
`;

/** The default layout for the generic Live activity (see `templates/ComRaidGenericWidget.swift`). */
const CW_GENERIC_WIDGET_SOURCE = fs.readFileSync(
  path.join(__dirname, "templates", "ComRaidGenericWidget.swift"),
  "utf8",
);

/**
 * The widget bundle's Swift file: the `@main` bundle with the widgets that are on, plus the countdown
 * widget itself when it is on. The generic layout and a custom layout are their own files.
 * @param {{ countdown?: boolean, generic?: boolean, custom?: boolean }} [options]
 */
function widgetSwiftSource({ countdown = true, generic = false, custom = false } = {}) {
  const entries = [];
  if (countdown) entries.push("ComRaidCountdownWidget()");
  if (generic) entries.push("ComRaidGenericWidget()");
  if (custom) entries.push("ComRaidCustomLiveActivity()");
  return `import ActivityKit
import ComRaid
import SwiftUI
import WidgetKit

@main
struct ComRaidCountdownWidgetBundle: WidgetBundle {
  var body: some Widget {
${entries.map((entry) => `    ${entry}`).join("\n")}
  }
}
${countdown ? `\n${CW_COUNTDOWN_WIDGET}` : ""}`;
}

/** The countdown-only source, as it was before the generic activity existed. */
const CW_SWIFT_SOURCE = widgetSwiftSource({ countdown: true });

/** Info.plist for the widget extension. Versions must match the host app. */
function countdownWidgetPlist({ version, buildNumber }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key>
  <string>$(DEVELOPMENT_LANGUAGE)</string>
  <key>CFBundleDisplayName</key>
  <string>${CW_TARGET_NAME}</string>
  <key>CFBundleExecutable</key>
  <string>$(EXECUTABLE_NAME)</string>
  <key>CFBundleIdentifier</key>
  <string>$(PRODUCT_BUNDLE_IDENTIFIER)</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>$(PRODUCT_NAME)</string>
  <key>CFBundlePackageType</key>
  <string>$(PRODUCT_BUNDLE_PACKAGE_TYPE)</string>
  <key>CFBundleShortVersionString</key>
  <string>${escapeXml(version)}</string>
  <key>CFBundleVersion</key>
  <string>${escapeXml(buildNumber)}</string>
  <key>NSExtension</key>
  <dict>
    <key>NSExtensionPointIdentifier</key>
    <string>com.apple.widgetkit-extension</string>
  </dict>
</dict>
</plist>
`;
}

/**
 * Adds a Podfile target so the widget links ComRaid from the public repository at the same release
 * as the app (idempotent).
 * @param {string} podfile
 * @param {{ comraidPath?: string }} [options]
 */
function addCountdownWidgetPodTarget(podfile, options = {}) {
  if (podfile.includes(`target '${CW_TARGET_NAME}'`)) return podfile;
  const trimmed = typeof options.comraidPath === "string" ? options.comraidPath.trim() : "";
  const podLine = trimmed
    ? `  pod 'ComRaid', :path => '${trimmed.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`
    : `  pod 'ComRaid', :git => '${COMRAID_IOS_GIT_URL}', :tag => '${COMRAID_IOS_VERSION}'`;
  return `${podfile.trimEnd()}

# @generated begin ${PODFILE_TAG}
target '${CW_TARGET_NAME}' do
${USE_FRAMEWORKS_LINES}
${podLine}
end
# @generated end ${PODFILE_TAG}
`;
}

/**
 * Writes the widget's Swift sources and Info.plist under `ios/<target>/`. Without options it writes
 * the countdown widget only, as before.
 * @param {string} iosRoot
 * @param {{ version: string, buildNumber: string }} versions
 * @param {{ countdown?: boolean, generic?: boolean, customSwiftSource?: string }} [options]
 */
function writeCountdownWidgetFiles(iosRoot, versions, options = {}) {
  const countdown = options.countdown ?? true;
  const generic = options.generic === true;
  const custom = typeof options.customSwiftSource === "string";
  const dir = path.join(iosRoot, CW_TARGET_NAME);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, CW_SWIFT_FILE), widgetSwiftSource({ countdown, generic, custom }));
  if (generic) fs.writeFileSync(path.join(dir, CW_GENERIC_SWIFT_FILE), CW_GENERIC_WIDGET_SOURCE);
  if (custom) fs.writeFileSync(path.join(dir, CW_CUSTOM_SWIFT_FILE), options.customSwiftSource);
  fs.writeFileSync(path.join(dir, CW_PLIST_FILE), countdownWidgetPlist(versions));
}

/** The Swift files the widget target compiles for these options. */
function widgetSwiftFiles({ generic = false, custom = false } = {}) {
  return [CW_SWIFT_FILE, ...(generic ? [CW_GENERIC_SWIFT_FILE] : []), ...(custom ? [CW_CUSTOM_SWIFT_FILE] : [])];
}

function newer(a, b) {
  const [a1 = 0, a2 = 0] = String(a).split(".").map(Number);
  const [b1 = 0, b2 = 0] = String(b).split(".").map(Number);
  return a1 > b1 || (a1 === b1 && a2 >= b2);
}

/**
 * Adds the widget extension target to the Xcode project and embeds it in the app (idempotent).
 * @param {import('xcode').XcodeProject} project
 * @param {{ bundleIdentifier: string, developmentTeam?: string, version: string, buildNumber: string, generic?: boolean, custom?: boolean }} options
 */
function addCountdownWidgetTarget(project, options) {
  if (project.pbxTargetByName(CW_TARGET_NAME)) return project;
  const objects = project.hash.project.objects;
  objects.PBXTargetDependency = objects.PBXTargetDependency || {};
  objects.PBXContainerItemProxy = objects.PBXContainerItemProxy || {};

  const swiftFiles = widgetSwiftFiles(options);
  const group = project.addPbxGroup([...swiftFiles, CW_PLIST_FILE], CW_TARGET_NAME, CW_TARGET_NAME);
  project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup);

  const target = project.addTarget(
    CW_TARGET_NAME,
    "app_extension",
    CW_TARGET_NAME,
    `${options.bundleIdentifier}.${CW_BUNDLE_SUFFIX}`,
  );
  project.addBuildPhase(swiftFiles, "PBXSourcesBuildPhase", "Sources", target.uuid);
  project.addBuildPhase([], "PBXResourcesBuildPhase", "Resources", target.uuid);
  project.addBuildPhase([], "PBXFrameworksBuildPhase", "Frameworks", target.uuid);

  const developmentTeam = options.developmentTeam ?? hostBuildSetting(project, "DEVELOPMENT_TEAM");
  const host = hostBuildSetting(project, "IPHONEOS_DEPLOYMENT_TARGET");
  const deploymentTarget = host && newer(host, CW_DEPLOYMENT_TARGET) ? host : CW_DEPLOYMENT_TARGET;
  const deviceFamily = hostBuildSetting(project, "TARGETED_DEVICE_FAMILY") ?? "1,2";
  const configurations = project.pbxXCBuildConfigurationSection();
  for (const key of Object.keys(configurations)) {
    const settings = configurations[key].buildSettings;
    if (!settings || unquote(settings.PRODUCT_NAME) !== CW_TARGET_NAME) continue;
    Object.assign(settings, {
      APPLICATION_EXTENSION_API_ONLY: "YES",
      CLANG_ENABLE_MODULES: "YES",
      CODE_SIGN_STYLE: "Automatic",
      CURRENT_PROJECT_VERSION: `"${options.buildNumber}"`,
      GENERATE_INFOPLIST_FILE: "NO",
      INFOPLIST_FILE: `${CW_TARGET_NAME}/${CW_PLIST_FILE}`,
      IPHONEOS_DEPLOYMENT_TARGET: deploymentTarget,
      MARKETING_VERSION: `"${options.version}"`,
      SDKROOT: "iphoneos",
      SWIFT_VERSION: "5.0",
      TARGETED_DEVICE_FAMILY: `"${deviceFamily}"`,
    });
    if (developmentTeam) settings.DEVELOPMENT_TEAM = developmentTeam;
  }
  return project;
}

/** Registers the widget with EAS Build so it provisions a profile for its bundle id. */
function addEasWidgetExtension(config, bundleIdentifier) {
  config.extra = config.extra ?? {};
  config.extra.eas = config.extra.eas ?? {};
  config.extra.eas.build = config.extra.eas.build ?? {};
  config.extra.eas.build.experimental = config.extra.eas.build.experimental ?? {};
  const ios = (config.extra.eas.build.experimental.ios = config.extra.eas.build.experimental.ios ?? {});
  ios.appExtensions = Array.isArray(ios.appExtensions) ? ios.appExtensions : [];
  if (!ios.appExtensions.some((entry) => entry?.targetName === CW_TARGET_NAME)) {
    ios.appExtensions.push({
      targetName: CW_TARGET_NAME,
      bundleIdentifier: `${bundleIdentifier}.${CW_BUNDLE_SUFFIX}`,
    });
  }
  return config;
}

module.exports = {
  CW_CUSTOM_SWIFT_FILE,
  CW_GENERIC_SWIFT_FILE,
  CW_GENERIC_WIDGET_SOURCE,
  CW_SWIFT_SOURCE,
  CW_TARGET_NAME,
  addCountdownWidgetPodTarget,
  addCountdownWidgetTarget,
  addEasWidgetExtension,
  countdownWidgetPlist,
  widgetSwiftFiles,
  widgetSwiftSource,
  writeCountdownWidgetFiles,
};
