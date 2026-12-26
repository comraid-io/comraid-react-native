import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');

const spec = read('src/NativeComraid.ts');
const js = read('src/createComRaid.ts');
const kotlin = read('android/src/main/java/com/comraid/reactnative/ComraidModule.kt');
const objc = read('ios/RNComraid.mm');
const readme = read('README.md');

function firstExisting(candidates) {
	return candidates.find(candidate => fs.existsSync(candidate));
}

const androidSiblingRoot = firstExisting([
	path.join(root, '../pss-android'),
	path.join(root, '../comraid-android'),
	path.join(root, '../../comraid-android'),
	path.join(root, '../../../comraid-android'),
	'/Users/hisham/comraid-io/.worktrees/pss-android',
]);

const iosSiblingRoot = firstExisting([
	path.join(root, '../pss-ios'),
	path.join(root, '../comraid-ios'),
	path.join(root, '../../comraid-ios'),
	path.join(root, '../../../comraid-ios'),
	'/Users/hisham/comraid-io/.worktrees/pss-ios',
]);

async function loadCreateComRaid() {
	const built = path.join(root, 'lib/module/createComRaid.js');
	return import(pathToFileURL(built).href);
}

function mockNative(overrides = {}) {
	return {
		configure: async () => {},
		requestNotificationPermission: async () => true,
		registerSubscription: async () => {},
		login: async () => {},
		logout: async () => {},
		optIn: async () => {},
		optOut: async () => {},
		setDeviceProperties: async () => {},
		setAttributes: async () => {},
		acknowledgeDelivered: async () => true,
		acknowledgeOpened: async () => true,
		flushAcks: async () => {},
		getCapabilities: async () => ({
			platform: 'ios',
			notificationsEnabled: false,
			authorizationStatus: 'denied',
			exactAlarmsAvailable: false,
			liveActivitiesEnabled: false,
		}),
		getToken: async () => '',
		getInitialNotification: async () => null,
		presentNotification: async () => {},
		setBackgroundHandlerRegistered: async () => {},
		addListener: () => {},
		removeListeners: () => {},
		schedule: async () => {
			throw new Error('unused');
		},
		startTimer: async () => {
			throw new Error('unused');
		},
		pauseTimer: async () => {
			throw new Error('unused');
		},
		resumeTimer: async () => {
			throw new Error('unused');
		},
		cancelTimer: async () => {},
		timers: async () => [],
		cancel: async () => {},
		pendingSchedules: async () => [],
		...overrides,
	};
}

test('getCapabilities returns notificationsEnabled and authorizationStatus from native', async () => {
	const { createComRaid } = await loadCreateComRaid();
	const api = createComRaid(mockNative(), { addListener: () => ({ remove() {} }) });
	const caps = await api.getCapabilities();
	assert.equal(caps.notificationsEnabled, false);
	assert.equal(caps.authorizationStatus, 'denied');
});

test('JS bridge has no mobile HTTP client or session method', () => {
	assert.match(spec, /getCapabilities\(\)/);
	assert.match(js, /async getCapabilities\(/);
	assert.match(js, /async register\(/);
	assert.match(js, /async requestNotificationPermission\(/);
	assert.doesNotMatch(js, /\bfetch\s*\(/);
	assert.doesNotMatch(js, /\/mobile\//);
	assert.doesNotMatch(js, /authorization_status/);
	assert.doesNotMatch(js, /notifications_enabled/);
	assert.doesNotMatch(spec, /session\(/);
	assert.doesNotMatch(js, /async session\(/);
});

test('register still goes through the native SDKs that sync permission', () => {
	assert.match(kotlin, /ComRaid\.register\s*\{/);
	assert.match(objc, /\[RNComraidBridge\(\) registerWithCompletion:/);
	assert.doesNotMatch(kotlin, /authorization_status/);
	assert.doesNotMatch(objc, /authorization_status/);
	assert.doesNotMatch(kotlin, /HttpURLConnection|OkHttp|MobileApiClient/);
	assert.doesNotMatch(objc, /NSURLSession|MobileApiClient/);
});

test('iOS permission prompt still goes through the native SDK that syncs permission', () => {
	const permissionFn = objc.match(/- \(void\)requestNotificationPermission:[\s\S]*?\n\}/);
	assert.ok(permissionFn, 'iOS requestNotificationPermission not found');
	assert.match(permissionFn[0], /requestNotificationPermissionWithCompletion/);
	assert.doesNotMatch(permissionFn[0], /authorization_status/);
});

test('Android permission prompt stays permission-only and reports through the native SDK', () => {
	const prompt = kotlin.match(/private fun promptWhenActivityIsReady\(\) \{[\s\S]*?\n  \}/);
	assert.ok(prompt, 'promptWhenActivityIsReady body not found');
	assert.match(prompt[0], /permissionAware\.requestPermissions\(/);
	assert.match(prompt[0], /PERMISSION_REQUEST_CODE/);
	assert.doesNotMatch(prompt[0], /ComRaid\.requestPermission\(/);
	assert.doesNotMatch(kotlin, /attachPermissionResultListener/);

	const result = kotlin.match(/override fun onRequestPermissionsResult\([\s\S]*?\n  \}/);
	assert.ok(result, 'onRequestPermissionsResult body not found');
	assert.match(result[0], /PERMISSION_REQUEST_CODE/);
	assert.match(result[0], /ComRaid\.reportNotificationPermission\(/);
	assert.doesNotMatch(result[0], /ComRaid\.requestPermission\(/);
	assert.doesNotMatch(result[0], /ComRaid\.register/);
	assert.doesNotMatch(kotlin, /authorization_status/);
	assert.doesNotMatch(kotlin, /HttpURLConnection|OkHttp|MobileApiClient/);
});

test('foreground permission sync stays on the native SDKs', () => {
	assert.doesNotMatch(js, /AppState/);
	assert.doesNotMatch(js, /onAppForeground/);
	assert.doesNotMatch(kotlin, /\/session/);
	assert.doesNotMatch(objc, /\/session/);
	assert.match(kotlin, /ComRaid\.configure\(/);
	assert.match(objc, /configureWithAppId:/);
});

test('native getCapabilities still exposes notificationsEnabled and authorizationStatus', () => {
	assert.match(kotlin, /putBoolean\("notificationsEnabled"/);
	assert.match(kotlin, /putString\(\s*"authorizationStatus"/);
	assert.match(spec, /notificationsEnabled: boolean/);
	assert.match(spec, /authorizationStatus: string/);
	assert.match(js, /notificationsEnabled: boolean/);
	assert.match(js, /authorizationStatus: string/);
});

test('README notes automatic permission sync', () => {
	assert.match(readme, /automatic(?:ally)? (?:sync|report).*permission|permission.*automatic(?:ally)? (?:sync|report)/i);
	assert.match(readme, /getCapabilities/);
	assert.match(readme, /notificationsEnabled/);
	assert.match(readme, /authorizationStatus/);
});

const androidSiblingSkip =
	!androidSiblingRoot && 'local comraid-android / pss-android checkout required';
const iosSiblingSkip = !iosSiblingRoot && 'local comraid-ios / pss-ios checkout required';

test(
	'Android native SDK sends permission fields on register, foreground change, and prompt completion',
	{ skip: androidSiblingSkip },
	() => {
		const nativeTest = fs.readFileSync(
			path.join(androidSiblingRoot, 'comraid/src/test/java/com/comraid/android/ComRaidPermissionSyncTest.kt'),
			'utf8',
		);
		assert.match(nativeTest, /register_sends_/);
		assert.match(nativeTest, /foreground_sends_permission_when_changed/);
		assert.match(nativeTest, /permission_prompt_deny_reports_denied/);
		assert.match(nativeTest, /permission_prompt_grant_reports_authorized/);
		assert.match(nativeTest, /authorization_status/);
		assert.match(nativeTest, /notifications_enabled/);

		const client = fs.readFileSync(
			path.join(androidSiblingRoot, 'comraid/src/main/java/com/comraid/android/internal/MobileApiClient.kt'),
			'utf8',
		);
		assert.match(client, /authorization_status/);
		assert.match(client, /notifications_enabled/);
	},
);

test(
	'iOS native SDK sends permission fields on register, foreground change, and prompt completion',
	{ skip: iosSiblingSkip },
	() => {
		const nativeTest = fs.readFileSync(
			path.join(iosSiblingRoot, 'Tests/ComRaidTests/ComRaidPermissionSyncTests.swift'),
			'utf8',
		);
		assert.match(nativeTest, /registerSendsCurrentPermissionFields/);
		assert.match(nativeTest, /foregroundSendsPermissionWhenChangedEvenIfSessionIsDebounced/);
		assert.match(nativeTest, /permissionPromptCompletionSendsResultingFields/);
		assert.match(nativeTest, /authorization_status/);
		assert.match(nativeTest, /notifications_enabled/);

		const client = fs.readFileSync(
			path.join(iosSiblingRoot, 'Sources/ComRaid/MobileApiClient.swift'),
			'utf8',
		);
		assert.match(client, /authorization_status/);
		assert.match(client, /notifications_enabled/);
	},
);
