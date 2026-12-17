import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// JS tests run against the built module, like the other JS tests.
const loadModule = () =>
	import(pathToFileURL(path.join(root, 'lib/module/createComRaid.js')).href);

async function setup(overrides = {}) {
	const { createComRaid } = await loadModule();
	const calls = [];
	const native = {
		startActivity: async (...args) => {
			calls.push(['startActivity', ...args]);
			return { id: args[0], type: args[1] };
		},
		updateActivity: async (...args) => {
			calls.push(['updateActivity', ...args]);
			return true;
		},
		...overrides,
	};
	return { comraid: createComRaid(native, { addListener: () => ({ remove() {} }) }), calls };
}

test('startActivity passes the id, type, attributes, content and stale date to the native side', async () => {
	const { comraid, calls } = await setup();
	const stale = new Date('2026-12-16T10:00:00Z');

	const started = await comraid.startActivity({
		id: 'order_8392',
		type: 'delivery',
		attributes: { orderNumber: '8392' },
		content: { status: 'preparing', progress: 10, urgent: false },
		staleDate: stale,
	});

	assert.deepEqual(started, { id: 'order_8392', type: 'delivery' });
	assert.deepEqual(calls[0], [
		'startActivity',
		'order_8392',
		'delivery',
		{ orderNumber: '8392' },
		{ status: 'preparing', progress: 10, urgent: false },
		stale.getTime(),
	]);
});

test('startActivity sends empty attributes and no stale date as 0', async () => {
	const { comraid, calls } = await setup();

	await comraid.startActivity({ id: 'a', type: 't', content: { status: 'x' } });

	assert.deepEqual(calls[0].slice(3), [{}, { status: 'x' }, 0]);
});

test('startActivity resolves null on Android, where the server starts the live update', async () => {
	const { comraid } = await setup({ startActivity: async () => null });

	assert.equal(await comraid.startActivity({ id: 'a', type: 't', content: {} }), null);
});

test('startActivity rejects bad input with a TypeError before it reaches the native side', async () => {
	const { comraid, calls } = await setup();

	await assert.rejects(() => comraid.startActivity(undefined), TypeError);
	await assert.rejects(() => comraid.startActivity({ id: ' ', type: 't', content: {} }), TypeError);
	await assert.rejects(() => comraid.startActivity({ id: 'a', type: '', content: {} }), TypeError);
	await assert.rejects(() => comraid.startActivity({ id: 'a', type: 't' }), TypeError);
	await assert.rejects(() => comraid.startActivity({ id: 'a', type: 't', content: [] }), TypeError);
	await assert.rejects(
		() => comraid.startActivity({ id: 'a', type: 't', content: {}, attributes: 'x' }),
		TypeError,
	);
	await assert.rejects(
		() => comraid.startActivity({ id: 'a', type: 't', content: {}, staleDate: new Date('nope') }),
		TypeError,
	);
	assert.equal(calls.length, 0);
});

test('startActivity lets the native error code through so the caller can tell what to fix', async () => {
	const { comraid } = await setup({
		startActivity: async () => {
			throw Object.assign(new Error('Live Activities are turned off'), { code: 'ACTIVITIES_DISABLED' });
		},
	});

	await assert.rejects(
		() => comraid.startActivity({ id: 'a', type: 't', content: {} }),
		(error) => error.code === 'ACTIVITIES_DISABLED',
	);
});

test('updateActivity passes the content and the stale date', async () => {
	const { comraid, calls } = await setup();
	const stale = new Date('2026-12-16T10:00:00Z');

	assert.equal(await comraid.updateActivity('order_1', { status: 'on_the_way' }, { staleDate: stale }), true);
	assert.deepEqual(calls[0], ['updateActivity', 'order_1', { status: 'on_the_way' }, stale.getTime()]);
	await comraid.updateActivity('order_1', { status: 'x' });
	assert.equal(calls[1][3], 0);
});

test('updateActivity rejects an empty id or non-object content', async () => {
	const { comraid } = await setup();

	await assert.rejects(() => comraid.updateActivity('', {}), TypeError);
	await assert.rejects(() => comraid.updateActivity('a', null), TypeError);
});

test('the capabilities type carries liveActivitiesEnabled', () => {
	assert.match(read('src/createComRaid.ts'), /liveActivitiesEnabled: boolean;/);
	assert.match(read('src/NativeComraid.ts'), /liveActivitiesEnabled\?: boolean;/);
});

test('the codegen spec declares startActivity and updateActivity', () => {
	const spec = read('src/NativeComraid.ts');
	assert.match(spec, /startActivity\(\s*id: string,\s*type: string,\s*attributes: CodegenTypes\.UnsafeObject,\s*content: CodegenTypes\.UnsafeObject,\s*staleDateMillis: number,\s*\): Promise<NativeLiveActivity \| null>;/);
	assert.match(spec, /updateActivity\(\s*id: string,\s*content: CodegenTypes\.UnsafeObject,\s*staleDateMillis: number,\s*\): Promise<boolean>;/);
});

test('iOS hands startActivity and updateActivity to the SDK through the bridging protocol', () => {
	const protocol = read('ios/RNComraidBridging.h');
	const mm = read('ios/RNComraid.mm');
	assert.match(protocol, /startActivityWithId:.*type:.*attributes:.*content:.*staleDateMillis:.*completion:/);
	assert.match(protocol, /updateActivityWithId:.*content:.*staleDateMillis:.*completion:/);
	assert.match(mm, /\[RNComraidBridge\(\) startActivityWithId:id/);
	assert.match(mm, /\[RNComraidBridge\(\) updateActivityWithId:id/);
});

test('Android never starts or updates an activity: the server starts an Android live update', () => {
	const kt = read('android/src/main/java/com/comraid/reactnative/ComraidModule.kt');
	assert.match(kt, /override fun startActivity\([\s\S]*?\) = promise\.resolve\(null\)/);
	assert.match(kt, /override fun updateActivity\([\s\S]*?\) = promise\.resolve\(false\)/);
	assert.match(kt, /putBoolean\("liveActivitiesEnabled", false\)/);
});

// --- the Expo plugin's widget -------------------------------------------------

const widget = () => import(pathToFileURL(path.join(root, 'plugin/build/countdown-widget.js')).href);
const plugin = () => import(pathToFileURL(path.join(root, 'plugin/build/index.js')).href);

test('the widget bundle lists only the widgets that are on', async () => {
	const { widgetSwiftSource } = await widget();

	const genericOnly = widgetSwiftSource({ countdown: false, generic: true });
	assert.match(genericOnly, /@main\nstruct ComRaidCountdownWidgetBundle: WidgetBundle/);
	assert.match(genericOnly, /ComRaidGenericWidget\(\)/);
	assert.doesNotMatch(genericOnly, /ComRaidCountdownWidget\(\)/);
	assert.doesNotMatch(genericOnly, /struct ComRaidCountdownWidget: Widget/);

	const both = widgetSwiftSource({ countdown: true, generic: true });
	assert.match(both, /ComRaidCountdownWidget\(\)\n    ComRaidGenericWidget\(\)/);
	assert.match(both, /struct ComRaidCountdownWidget: Widget/);

	const custom = widgetSwiftSource({ countdown: false, custom: true });
	assert.match(custom, /ComRaidCustomLiveActivity\(\)/);
	assert.doesNotMatch(custom, /ComRaidGenericWidget\(\)/);
});

test('the countdown-only widget is exactly what it was before the generic activity', async () => {
	const { CW_SWIFT_SOURCE, widgetSwiftSource } = await widget();

	assert.equal(widgetSwiftSource({ countdown: true }), CW_SWIFT_SOURCE);
	assert.doesNotMatch(CW_SWIFT_SOURCE, /ComRaidGenericWidget/);
});

test('the default generic layout draws ComRaidActivityAttributes and reads the documented keys', async () => {
	const { CW_GENERIC_WIDGET_SOURCE: source } = await widget();

	assert.match(source, /ActivityConfiguration\(for: ComRaidActivityAttributes\.self\)/);
	for (const key of ['title', 'body', 'status', 'progress', 'icon', 'color', 'background']) {
		assert.match(source, new RegExp(`"${key}"`), `reads ${key}`);
	}
	assert.match(source, /activityBackgroundTint/);
	assert.match(source, /activitySystemActionForegroundColor/);
	assert.match(source, /keylineTint/);
	assert.doesNotMatch(source, /\bpublic\b/);
	assert.doesNotMatch(source, /#if canImport/);
});

test('the files are written for the options: generic layout, custom layout, none of either', async () => {
	const { writeCountdownWidgetFiles, CW_TARGET_NAME } = await widget();
	const versions = { version: '1.0.0', buildNumber: '1' };
	const make = (options) => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'comraid-widget-'));
		writeCountdownWidgetFiles(dir, versions, options);
		return fs.readdirSync(path.join(dir, CW_TARGET_NAME)).sort();
	};

	assert.deepEqual(make(undefined), ['ComRaidCountdownWidget-Info.plist', 'CountdownWidget.swift']);
	assert.deepEqual(make({ countdown: false, generic: true }), [
		'ComRaidCountdownWidget-Info.plist',
		'ComRaidGenericWidget.swift',
		'CountdownWidget.swift',
	]);
	assert.deepEqual(make({ countdown: false, customSwiftSource: 'struct ComRaidCustomLiveActivity {}' }), [
		'ComRaidCountdownWidget-Info.plist',
		'ComRaidCustomLiveActivity.swift',
		'CountdownWidget.swift',
	]);
});

test('widgetSwiftFiles names the sources the target compiles', async () => {
	const { widgetSwiftFiles } = await widget();

	assert.deepEqual(widgetSwiftFiles({}), ['CountdownWidget.swift']);
	assert.deepEqual(widgetSwiftFiles({ generic: true, custom: true }), [
		'CountdownWidget.swift',
		'ComRaidGenericWidget.swift',
		'ComRaidCustomLiveActivity.swift',
	]);
});

test('ios.liveActivityWidget accepts true or a swiftFile, and refuses anything else', () => {
	const source = read('plugin/build/index.js');
	assert.match(source, /ios\.liveActivityWidget must be true or \{ swiftFile/);
	assert.match(source, /ios\.liveActivityWidget\.swiftFile must be a path to a Swift file/);
	assert.match(source, /ios\.liveActivityWidget\.swiftFile not found/);
	assert.match(source, /ios\.countdownWidget === true \|\| liveActivityWidget/);
});

test('the plugin module still loads', async () => {
	const mod = await plugin();
	assert.equal(typeof (mod.default ?? mod.withComRaid ?? mod), 'function');
});

test('both extension targets repeat the host use_frameworks! lines, or pod install fails for static frameworks', async () => {
	const { addCountdownWidgetPodTarget } = await widget();
	const { addNotificationServicePodTarget, USE_FRAMEWORKS_LINES } = await import(
		pathToFileURL(path.join(root, 'plugin/build/notification-service-extension.js')).href
	);

	assert.match(USE_FRAMEWORKS_LINES, /use_frameworks! :linkage => podfile_properties\['ios\.useFrameworks'\]\.to_sym/);
	assert.match(USE_FRAMEWORKS_LINES, /use_frameworks! :linkage => ENV\['USE_FRAMEWORKS'\]\.to_sym/);
	// A Podfile with no podfile_properties must not raise: the guard is `defined?`.
	assert.match(USE_FRAMEWORKS_LINES, /if defined\?\(podfile_properties\) && /);
	for (const podfile of [
		addCountdownWidgetPodTarget("target 'App' do\nend\n"),
		addNotificationServicePodTarget("target 'App' do\nend\n"),
	]) {
		const block = podfile.slice(podfile.indexOf('# @generated begin'));
		assert.ok(block.includes(USE_FRAMEWORKS_LINES), 'the extension target sets use_frameworks!');
		assert.ok(block.indexOf(USE_FRAMEWORKS_LINES) < block.indexOf("pod 'ComRaid'"));
	}
});
