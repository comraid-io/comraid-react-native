import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// Builds the push delegate for Mac Catalyst, so the real Objective-C runs
// without a simulator. Needs Xcode; skipped elsewhere.
test(
  "a delegate that forwards back to ComRaid does not loop",
  { skip: process.platform !== "darwin" && "needs Xcode" },
  () => {
    const dir = mkdtempSync(join(tmpdir(), "comraid-delegate-"));
    try {
      const sdk = execFileSync("xcrun", ["--sdk", "macosx", "--show-sdk-path"]).toString().trim();
      const binary = join(dir, "delegate-loop");
      execFileSync("xcrun", [
        "--sdk", "macosx", "clang++", "-fobjc-arc", "-fmodules", "-fcxx-modules",
        "-target", "arm64-apple-ios17.0-macabi",
        "-iframework", `${sdk}/System/iOSSupport/System/Library/Frameworks`,
        "-I", join(root, "ios"),
        join(root, "ios", "RNComraidPushDelegate.mm"),
        join(root, "test", "fixtures", "delegate-loop.mm"),
        "-framework", "Foundation", "-framework", "UIKit", "-framework", "UserNotifications",
        "-o", binary,
      ], { stdio: "pipe" });
      const output = execFileSync(binary, { timeout: 30_000 }).toString();
      assert.deepEqual(output.trim().split("\n"), [
        "direct willPresent forwards=0 completions=2",
        "direct didReceive forwards=0 completions=2",
        "indirect willPresent forwards=2 completions=2",
        "indirect didReceive forwards=2 completions=2",
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
