#!/usr/bin/env bash
# Builds the ReactNativeComraid pod for a physical device (arm64) across the configurations that
# matter, Debug and Release each:
#   default        dynamic linking, prebuilt React Native core
#   static         ios.useFrameworks = static  (e.g. apps using @react-native-firebase)
#   static-source  static + ios.buildReactNativeFromSource = true
#   source         default linking + ios.buildReactNativeFromSource = true
#
# Usage:
#   scripts/ios-build-matrix.sh                 # copies example/ to a temp dir
#   COMRAID_MATRIX_APP=/path/to/ios-app-root scripts/ios-build-matrix.sh   # modifies that app in place
#   COMRAID_MATRIX_CONFIGS="static" COMRAID_MATRIX_CONFIGURATIONS="Debug" ...   # subset
#
# Needs macOS + Xcode + CocoaPods + node. The app needs a Podfile that honours
# Podfile.properties.json (`ios.useFrameworks`, `ios.buildReactNativeFromSource`), like Expo's.
# Static configs drop the Podfile's extension targets (ComRaidCountdownWidget,
# ComRaidNotificationService): CocoaPods refuses mixed framework/non-framework embedded targets.
# CI wiring is drafted in .github/workflows/ios-build-matrix.yml (blocked on planning ticket #35).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONFIGS="${COMRAID_MATRIX_CONFIGS:-default static static-source source}"
CONFIGURATIONS="${COMRAID_MATRIX_CONFIGURATIONS:-Debug Release}"
SCHEME="ReactNativeComraid"

if [[ -n "${COMRAID_MATRIX_APP:-}" ]]; then
  APP="$COMRAID_MATRIX_APP"
else
  APP="$(mktemp -d)/example"
  echo "==> copying example/ to $APP"
  mkdir -p "$APP"
  cp -Rc "$ROOT/example/." "$APP/"
  rm -rf "$APP/ios/build" "$APP/ios/Pods"
  # example/node_modules/@comraid/react-native is a relative symlink back to the repo root.
  rm -f "$APP/node_modules/@comraid/react-native"
  ln -s "$ROOT" "$APP/node_modules/@comraid/react-native"
fi
IOS="$APP/ios"
[[ -f "$IOS/Podfile" ]] || { echo "no Podfile in $IOS (run expo prebuild first)" >&2; exit 2; }
cp "$IOS/Podfile" "$IOS/Podfile.matrix-orig"
cp "$IOS/Podfile.properties.json" "$IOS/Podfile.properties.json.matrix-orig" 2>/dev/null || echo '{}' > "$IOS/Podfile.properties.json.matrix-orig"

set_props() { # $1=useFrameworks ("" = unset)  $2=buildFromSource (true/false)
  node -e '
    const fs = require("fs"); const f = process.argv[1];
    const p = JSON.parse(fs.readFileSync(f + ".matrix-orig", "utf8"));
    delete p["ios.useFrameworks"]; delete p["ios.buildReactNativeFromSource"];
    if (process.argv[2]) p["ios.useFrameworks"] = process.argv[2];
    if (process.argv[3] === "true") p["ios.buildReactNativeFromSource"] = "true";
    fs.writeFileSync(f, JSON.stringify(p, null, 2));
  ' "$IOS/Podfile.properties.json" "$1" "$2"
}

strip_extension_targets() { # drop top-level `target 'ComRaid…Widget|NotificationService' do … end` blocks
  node -e '
    const fs = require("fs"); const f = process.argv[1];
    const src = fs.readFileSync(f + ".matrix-orig", "utf8");
    const out = src.replace(/^# @generated begin comraid-[\w-]+\n[\s\S]*?^# @generated end comraid-[\w-]+\n/gm, "");
    fs.writeFileSync(f, process.argv[2] === "strip" ? out : src);
  ' "$IOS/Podfile" "$1"
}

FAILED=()
for cfg in $CONFIGS; do
  case "$cfg" in
    default)       set_props "" false;       strip_extension_targets keep ;;
    static)        set_props static false;   strip_extension_targets strip ;;
    static-source) set_props static true;    strip_extension_targets strip ;;
    source)        set_props "" true;        strip_extension_targets keep ;;
    *) echo "unknown config: $cfg" >&2; exit 2 ;;
  esac
  echo "==> [$cfg] pod install"
  (cd "$IOS" && pod install >"$IOS/pod-install-$cfg.log" 2>&1) || { echo "pod install failed, see $IOS/pod-install-$cfg.log"; FAILED+=("$cfg/pod-install"); continue; }
  WORKSPACE="$(cd "$IOS" && ls -d ./*.xcworkspace | head -1)"
  for conf in $CONFIGURATIONS; do
    LOG="$IOS/xcodebuild-$cfg-$conf.log"
    echo "==> [$cfg] $SCHEME $conf (iphoneos arm64)"
    if (cd "$IOS" && xcodebuild -workspace "$WORKSPACE" -scheme "$SCHEME" -configuration "$conf" \
        -sdk iphoneos -destination 'generic/platform=iOS' CODE_SIGNING_ALLOWED=NO build >"$LOG" 2>&1); then
      echo "    PASS"
    else
      echo "    FAIL ($LOG)"; grep -E "error:" "$LOG" | sort -u | head -5 | cut -c1-300
      FAILED+=("$cfg/$conf")
    fi
  done
done

cp "$IOS/Podfile.matrix-orig" "$IOS/Podfile"; cp "$IOS/Podfile.properties.json.matrix-orig" "$IOS/Podfile.properties.json"
echo
if (( ${#FAILED[@]} )); then echo "FAILED: ${FAILED[*]}"; exit 1; fi
echo "All iOS build matrix configurations passed."
