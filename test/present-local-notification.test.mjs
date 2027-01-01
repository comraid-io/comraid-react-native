import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const load = () => import(pathToFileURL(path.join(root, 'lib/module/createComRaid.js')).href);

function setup() {
	const calls = [];
	const listeners = new Map();
	const native = new Proxy(
		{},
		{
			get: (_, name) => async (...args) => {
				calls.push([name, ...args]);
				return {
					id: 'n1',
					requestedPrecision: 'inexact',
					appliedPrecision: 'inexact',
					triggerAtMillis: 1,
					fallbackReason: '',
				};
			},
		},
	);
	const events = {
		addListener(type, listener) {
			listeners.set(type, listener);
			return { remove() {} };
		},
	};
	return { calls, listeners, native, events };
}

async function api() {
	const { createComRaid, EVENT_NOTIFICATION_OPENED } = await load();
	const context = setup();
	return { ...context, EVENT_NOTIFICATION_OPENED, ComRaid: createComRaid(context.native, context.events) };
}

const notification = { id: 'quiz', title: 'Play now', body: 'Your quiz is ready' };

test('presentLocalNotification forwards id, title and body to native', async () => {
	const { ComRaid, calls } = await api();
	await ComRaid.presentLocalNotification(notification);
	assert.equal(calls.length, 1);
	assert.equal(calls[0][0], 'presentLocalNotification');
	assert.deepEqual(calls[0].slice(1, 4), ['quiz', 'Play now', 'Your quiz is ready']);
});

test('presentLocalNotification rejects a blank id, title or body before native', async () => {
	const { ComRaid, calls } = await api();
	await assert.rejects(ComRaid.presentLocalNotification({ ...notification, id: ' ' }), TypeError);
	await assert.rejects(ComRaid.presentLocalNotification({ ...notification, title: '' }), TypeError);
	await assert.rejects(ComRaid.presentLocalNotification({ ...notification, body: '  ' }), TypeError);
	assert.equal(calls.length, 0);
});

test('presentLocalNotification rejects invalid actions before native', async () => {
	const { ComRaid, calls } = await api();
	const four = [
		{ id: 'a', text: 'A' },
		{ id: 'b', text: 'B' },
		{ id: 'c', text: 'C' },
		{ id: 'd', text: 'D' },
	];
	await assert.rejects(
		ComRaid.presentLocalNotification({ ...notification, actions: four }),
		TypeError,
	);
	await assert.rejects(
		ComRaid.presentLocalNotification({ ...notification, actions: [{ id: ' ', text: 'Start' }] }),
		TypeError,
	);
	await assert.rejects(
		ComRaid.presentLocalNotification({ ...notification, actions: [{ id: 'start', text: '' }] }),
		TypeError,
	);
	await assert.rejects(
		ComRaid.presentLocalNotification({
			...notification,
			actions: [
				{ id: 'start', text: 'Start' },
				{ id: 'start', text: 'Again' },
			],
		}),
		TypeError,
	);
	assert.equal(calls.length, 0);
});

test('schedule rejects a blank body and invalid actions before native', async () => {
	const { ComRaid, calls } = await api();
	const triggerAt = Date.now() + 60_000;
	await assert.rejects(
		ComRaid.schedule({ notification: { ...notification, body: '' }, triggerAt }),
		TypeError,
	);
	await assert.rejects(
		ComRaid.schedule({
			notification: { ...notification, actions: [{ id: 'start', text: ' ' }] },
			triggerAt,
		}),
		TypeError,
	);
	assert.equal(calls.length, 0);
});

test('presentLocalNotification forwards actions, sound and androidChannelId', async () => {
	const { ComRaid, calls } = await api();
	await ComRaid.presentLocalNotification({
		...notification,
		data: { route: 'quiz/1' },
		actions: [{ id: 'START_QUIZ', text: 'Start Quiz', icon: 'ic_quiz' }],
		sound: 'chime',
		androidChannelId: 'alerts',
	});
	assert.equal(calls[0][0], 'presentLocalNotification');
	assert.equal(calls[0][4], JSON.stringify({ route: 'quiz/1' }));
	assert.deepEqual(JSON.parse(calls[0][7]), [{ id: 'START_QUIZ', text: 'Start Quiz', icon: 'ic_quiz' }]);
	assert.equal(calls[0][8], 'chime');
	assert.equal(calls[0][9], 'alerts');
});

test('presentLocalNotification forwards empty defaults when actions, sound and channel are omitted', async () => {
	const { ComRaid, calls } = await api();
	await ComRaid.presentLocalNotification(notification);
	assert.equal(calls[0][7], '[]');
	assert.equal(calls[0][8], '');
	assert.equal(calls[0][9], '');
});

test('schedule forwards actions, sound and androidChannelId to native', async () => {
	const { ComRaid, calls } = await api();
	await ComRaid.schedule({
		notification: {
			...notification,
			actions: [{ id: 'START_QUIZ', text: 'Start Quiz' }],
			sound: 'chime',
			androidChannelId: 'alerts',
		},
		triggerAt: Date.now() + 60_000,
	});
	assert.equal(calls[0][0], 'schedule');
	assert.deepEqual(JSON.parse(calls[0][10]), [{ id: 'START_QUIZ', text: 'Start Quiz' }]);
	assert.equal(calls[0][11], 'chime');
	assert.equal(calls[0][12], 'alerts');
});

test('the TurboModule spec declares presentLocalNotification and the new schedule fields', () => {
	const spec = read('src/NativeComraid.ts');
	assert.match(spec, /presentLocalNotification\(/);
	assert.match(spec, /actionsJson: string/);
	assert.match(spec, /androidChannelId: string/);
});

test('Android and iOS native modules forward presentLocalNotification and schedule fields', () => {
	const kotlin = read('android/src/main/java/com/comraid/reactnative/ComraidModule.kt');
	const objc = read('ios/RNComraid.mm');
	const bridging = read('ios/RNComraidBridging.h');
	for (const fact of [
		'ComRaid.presentLocalNotification',
		'actions = actions',
		'sound = sound',
		'channelId = channelId',
		'actionsJson',
		'androidChannelId',
	]) {
		assert.ok(kotlin.includes(fact), `Android module must contain ${fact}`);
	}
	for (const fact of [
		'presentLocalNotificationWithId:id',
		'actions:actions',
		'sound:sound',
	]) {
		assert.ok(objc.includes(fact), `iOS module must contain ${fact}`);
	}
	assert.match(bridging, /presentLocalNotificationWithId:/);
	assert.match(bridging, /actions:\(NSArray/);
	assert.match(bridging, /sound:\(NSString/);
});

test('local notification taps keep actionId on onNotificationOpenedApp and getInitialNotification', async () => {
	const { createComRaid, EVENT_NOTIFICATION_OPENED } = await load();
	const listeners = new Map();
	const native = {
		getInitialNotification: async () => ({
			title: 'Play now',
			body: 'Your quiz is ready',
			data: { route: 'quiz/1' },
			actionId: 'START_QUIZ',
			actions: [{ id: 'START_QUIZ', text: 'Start Quiz' }],
		}),
	};
	const events = {
		addListener(type, listener) {
			listeners.set(type, listener);
			return { remove() {} };
		},
	};
	const ComRaid = createComRaid(native, events);
	const opened = [];
	ComRaid.onNotificationOpenedApp(message => opened.push(message));
	listeners.get(EVENT_NOTIFICATION_OPENED)({
		title: 'Play now',
		body: 'Your quiz is ready',
		data: { route: 'quiz/1' },
		actionId: 'START_QUIZ',
		actions: [{ id: 'START_QUIZ', text: 'Start Quiz' }],
	});
	assert.equal(opened[0].actionId, 'START_QUIZ');
	assert.equal(opened[0].deliveryId, undefined);
	const initial = await ComRaid.getInitialNotification();
	assert.equal(initial.actionId, 'START_QUIZ');
	assert.equal(initial.deliveryId, undefined);
});

test('the README documents presentLocalNotification and the new NotificationContent fields', () => {
	const readme = read('README.md');
	for (const fact of [
		'#### `presentLocalNotification(',
		'`actions`',
		'`sound`',
		'`androidChannelId`',
	]) {
		assert.ok(readme.includes(fact), `README must mention ${fact}`);
	}
});

