import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// Policy (planning ADR 0023): the three SDK packages share a major and minor version, the patch may
// differ, and this package pins each native SDK to the exact release it was built and tested with.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const [major, minor] = JSON.parse(read('package.json')).version.split('.');
const family = `${major}.${minor}`;

function sameFamily(version, what) {
	assert.ok(version.startsWith(`${family}.`), `${what} is ${version}, but this package is ${family}.x`);
}

test('the Android SDK is pinned to this version family, in JitPack and mavenLocal form', () => {
	const gradle = read('android/build.gradle');
	const jitpack = gradle.match(/\?: 'v(\d+\.\d+\.\d+)'/);
	const local = gradle.match(/comraid-android:\$\{findProperty\('comraidAndroidVersion'\) \?: '(\d+\.\d+\.\d+)'/);
	assert.ok(jitpack && local, 'android/build.gradle must pin both the JitPack tag and the mavenLocal version');
	sameFamily(jitpack[1], 'Android JitPack pin');
	assert.equal(local[1], jitpack[1], 'the mavenLocal version must equal the JitPack tag without its v');
});

test('the iOS SDK is pinned exactly, and the Expo plugin uses the same release for the extension', () => {
	const podspec = read('ReactNativeComraid.podspec');
	const pin = podspec.match(/kind: "exactVersion", version: "(\d+\.\d+\.\d+)"/);
	assert.ok(pin, 'the podspec must pin the iOS SDK with exactVersion, not a range');
	sameFamily(pin[1], 'iOS SPM pin');
	const plugin = read('plugin/build/notification-service-extension.js').match(/COMRAID_IOS_VERSION = '(\d+\.\d+\.\d+)'/);
	assert.ok(plugin, 'the plugin must define COMRAID_IOS_VERSION');
	assert.equal(plugin[1], pin[1], 'the app and its Notification Service Extension must use the same iOS release');
});

test('the docs name the pinned releases', () => {
	const gradle = read('android/build.gradle');
	const android = gradle.match(/\?: 'v(\d+\.\d+\.\d+)'/)[1];
	const ios = read('ReactNativeComraid.podspec').match(/exactVersion", version: "(\d+\.\d+\.\d+)"/)[1];
	const readme = read('README.md');
	assert.ok(readme.includes(`comraid-android:v${android}`), 'README must show the Android pin');
	assert.ok(readme.includes(`exactly \`${ios}\``), 'README must show the iOS pin');
	assert.ok(readme.includes(`:tag => '${ios}'`), 'README must show the extension pod tag');
	const example = read('example/README.md');
	assert.ok(example.includes(`v${android}`) && example.includes(`\`${ios}\``), 'the example README must show both pins');
});
