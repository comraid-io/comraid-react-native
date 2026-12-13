#!/usr/bin/env bash
# Publish com.github.comraid-io:comraid-android to mavenLocal from a comraid-android checkout.
# Use this for RN local development when iterating on a native tip. The RN SDK resolves
# the released build from JitPack by default; build the app with
# -PcomraidAndroidLocal=true to resolve this mavenLocal copy instead.
set -euo pipefail

root="${1:-}"
if [[ -z "${root}" ]]; then
  echo "usage: $0 /path/to/comraid-android" >&2
  exit 1
fi
if [[ ! -x "${root}/gradlew" ]]; then
  echo "error: ${root}/gradlew not found or not executable" >&2
  exit 1
fi

cd "${root}"
./gradlew :comraid:publishToMavenLocal --no-configuration-cache
echo "Published com.github.comraid-io:comraid-android to mavenLocal from ${root}"
echo "Build the app with -PcomraidAndroidLocal=true to use it."
