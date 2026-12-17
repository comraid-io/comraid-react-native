import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('Android native SDK defaults to the released JitPack build; mavenLocal is opt-in', () => {
	const gradle = fs.readFileSync(path.join(root, 'android/build.gradle'), 'utf8');
	assert.match(
		gradle,
		/com\.github\.comraid-io:comraid-android:\$\{findProperty\('comraidAndroidVersion'\) \?: 'v0\.3\.0'\}/,
	);
	assert.match(gradle, /https:\/\/jitpack\.io/);
	assert.match(gradle, /includeGroup 'com\.github\.comraid-io'/);
	// Local development keeps working, behind -PcomraidAndroidLocal=true.
	assert.match(gradle, /comraidAndroidLocal/);
	assert.match(gradle, /com\.github\.comraid-io:comraid-android:\$\{findProperty\('comraidAndroidVersion'\) \?: '0\.3\.0'\}/);
	assert.doesNotMatch(gradle, /0\.1\.0-SNAPSHOT/);
});

test('iOS podspec takes ComRaid from Swift Package Manager, or the pod for a local path', () => {
	const podspec = fs.readFileSync(path.join(root, 'ReactNativeComraid.podspec'), 'utf8');
	assert.match(podspec, /spm_dependency\(spec,/);
	assert.match(podspec, /url: "https:\/\/github\.com\/comraid-io\/comraid-ios\.git"/);
	assert.match(podspec, /products: \["ComRaid"\]/);
	assert.match(podspec, /COMRAID_IOS_PATH/);
	assert.doesNotMatch(podspec, /dependency "ComRaid", "~> 0\.1\.0"/);
});

test('Swift package requirement and the extension pod tag name the same SDK release', async () => {
	const podspec = fs.readFileSync(path.join(root, 'ReactNativeComraid.podspec'), 'utf8');
	const { COMRAID_IOS_VERSION } = await import('../plugin/build/notification-service-extension.js');
	assert.ok(
		podspec.includes(`exactVersion", version: "${COMRAID_IOS_VERSION}"`),
		`podspec must pin exactly ${COMRAID_IOS_VERSION}`,
	);
});

test('Expo plugin adds a comraid-only JitPack repository, once', async () => {
	const { ensureJitpackRepository } = await import('../plugin/build/android-ios-helpers.js');
	const gradle = `allprojects {\n  repositories {\n    google()\n    mavenCentral()\n  }\n}\n`;
	const once = ensureJitpackRepository(gradle);
	assert.match(once, /allprojects \{[\s\S]*url 'https:\/\/jitpack\.io'/);
	assert.match(once, /includeGroup 'com\.github\.comraid-io'/);
	assert.equal(ensureJitpackRepository(once), once);
	assert.match(ensureJitpackRepository(gradle, 'kt'), /url = uri\("https:\/\/jitpack\.io"\)/);
	// An app that already declares JitPack (Expo's template has an unfiltered www.jitpack.io) is left alone.
	const expoTemplate = `allprojects {\n  repositories {\n    google()\n    maven { url 'https://www.jitpack.io' }\n  }\n}\n`;
	assert.equal(ensureJitpackRepository(expoTemplate), expoTemplate);
	const existing = `allprojects {\n  repositories {\n    maven { url 'https://jitpack.io' }\n  }\n}\n`;
	assert.equal(ensureJitpackRepository(existing), existing);
});

test('Expo plugin documents local native path overrides for Android and iOS', async () => {
	const { applyComraidPodPathOverride, addNotificationServicePodTarget } = await import(
		'../plugin/build/notification-service-extension.js'
	);
	const { ensureMavenLocalRepository } = await import('../plugin/build/android-ios-helpers.js');

	const podfile = `platform :ios, '15.0'\n\ntarget 'App' do\n  use_react_native!\nend\n`;
	const withPath = applyComraidPodPathOverride(podfile, '../comraid-ios');
	assert.match(withPath, /pod 'ComRaid',\s*:path => '\.\.\/comraid-ios'/);
	// The podspec links the SDK through Swift Package Manager unless this is set.
	assert.match(withPath, /ENV\['COMRAID_IOS_PATH'\] \|\|= '\.\.\/comraid-ios'/);
	assert.equal(applyComraidPodPathOverride(withPath, '../comraid-ios'), withPath);

	const nse = addNotificationServicePodTarget(withPath, { comraidPath: '../comraid-ios' });
	assert.match(nse, /target 'ComRaidNotificationService' do\n  use_frameworks! .*\n  use_frameworks! .*\n  pod 'ComRaid', :path => '\.\.\/comraid-ios'\nend/);

	const projectGradle = `buildscript {\n  repositories {\n    google()\n  }\n}\n\nallprojects {\n  repositories {\n    google()\n    mavenCentral()\n  }\n}\n`;
	const withMavenLocal = ensureMavenLocalRepository(projectGradle);
	assert.match(withMavenLocal, /allprojects \{[\s\S]*mavenLocal\(\)/);
	assert.doesNotMatch(
		withMavenLocal.split('allprojects')[0],
		/mavenLocal\(\)/,
		'mavenLocal must not be injected only into buildscript',
	);
	assert.equal(ensureMavenLocalRepository(withMavenLocal), withMavenLocal);

	const publishLocal = fs.readFileSync(
		path.join(root, 'scripts/publish-android-local.sh'),
		'utf8',
	);
	assert.match(publishLocal, /publishToMavenLocal/);
});

test('package scripts cover npm pack and publint dry runs', () => {
	const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
	assert.equal(pkg.version, '0.3.0');
	assert.match(pkg.scripts['pack:check'], /npm pack --dry-run/);
	assert.match(pkg.scripts.publint, /publint/);
	assert.equal(pkg.publishConfig?.access, 'public');
	assert.ok(pkg.devDependencies?.publint);
});

test('the README documents local native SDK overrides and the example uses the published SDKs', () => {
	const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
	assert.match(readme, /## Native SDK versions/);
	assert.match(readme, /comraidPath/);
	assert.match(readme, /publishToMavenLocal/);
	assert.match(readme, /publish-android-local/);
	assert.match(readme, /## Releasing/);

	const example = fs.readFileSync(path.join(root, 'example/README.md'), 'utf8');
	// The example uses the published SDKs only (JitPack and Swift Package Manager).
	assert.doesNotMatch(example, /COMRAID_IOS_PATH|COMRAID_ANDROID_LOCAL|mavenLocal|publish-android-local/);
	assert.match(example, /JitPack/);
	assert.match(example, /Swift Package Manager/);
	assert.doesNotMatch(example, /0\.1\.0-SNAPSHOT/);
});

test('draft release workflow runs pack dry-run on PRs and publishes on tags', () => {
	const workflow = fs.readFileSync(
		path.join(root, '.github/workflows/release-publish.yml'),
		'utf8',
	);
	assert.match(workflow, /v1-tracker\/issues\/35/);
	assert.match(workflow, /pack:check/);
	assert.match(workflow, /publint/);
	assert.match(workflow, /npm publish/);
	assert.match(workflow, /tags:/);
});
