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
	const { createComRaid, EVENT_MESSAGE } = await load();
	const context = setup();
	return { ...context, EVENT_MESSAGE, ComRaid: createComRaid(context.native, context.events) };
}

const notification = { id: 'n1', title: 'T', body: 'B' };

test('schedule forwards pinned options; 0 asks native for the default duration', async () => {
	const { ComRaid, calls } = await api();
	const triggerAt = Date.now() + 60_000;
	await ComRaid.schedule({ notification, triggerAt });
	await ComRaid.schedule({ notification: { ...notification, pinned: true }, triggerAt });
	await ComRaid.schedule({
		notification: { ...notification, pinned: true, pinnedDurationMs: 5000 },
		triggerAt,
	});
	assert.deepEqual(
		calls.map(call => call.slice(-5, -3)),
		[
			[false, 0],
			[true, 0],
			[true, 5000],
		],
	);
});

test('startTimer forwards showCountdown and pinned options', async () => {
	const { ComRaid, calls } = await api();
	await ComRaid.startTimer({ notification, durationMs: 1000 });
	await ComRaid.startTimer({
		notification: { ...notification, pinned: true, pinnedDurationMs: 5000 },
		durationMs: 1000,
		showCountdown: true,
		countdownStyle: 'rightSide',
	});
	assert.deepEqual(calls[0].slice(-4), [false, 'top', false, 0]);
	assert.deepEqual(calls[1].slice(-4), [true, 'rightSide', true, 5000]);
});

test('an unknown countdownStyle is rejected before the native call', async () => {
	const { ComRaid, calls } = await api();
	await assert.rejects(
		ComRaid.startTimer({ notification, durationMs: 1000, showCountdown: true, countdownStyle: 'sideways' }),
		TypeError,
	);
	assert.equal(calls.length, 0);
});

test('a non-positive pinnedDurationMs is rejected rather than read as the default', async () => {
	const { ComRaid, calls } = await api();
	for (const pinnedDurationMs of [0, -1, 0.5, Number.NaN]) {
		await assert.rejects(
			ComRaid.startTimer({
				notification: { ...notification, pinned: true, pinnedDurationMs },
				durationMs: 1000,
			}),
			TypeError,
		);
	}
	assert.equal(calls.length, 0);
});

test('removeNotification forwards the delivery id and rejects a blank one', async () => {
	const { ComRaid, calls } = await api();
	await ComRaid.removeNotification('delivery-1');
	await assert.rejects(ComRaid.removeNotification(' '), TypeError);
	assert.deepEqual(calls, [['removeNotification', 'delivery-1']]);
});

test('received events report countdownEndsAt / pinnedUntil as a number or null', async () => {
	const { ComRaid, listeners, EVENT_MESSAGE, calls } = await api();
	const received = [];
	ComRaid.onMessage(message => received.push(message));
	listeners.get(EVENT_MESSAGE)({ data: {}, countdownEndsAt: 1796464800000, pinnedUntil: 1796464800000 });
	listeners.get(EVENT_MESSAGE)({ data: {} });
	assert.equal(received[0].countdownEndsAt, 1796464800000);
	assert.equal(received[0].pinnedUntil, 1796464800000);
	assert.equal(received[1].countdownEndsAt, null);
	assert.equal(received[1].pinnedUntil, null);

	await ComRaid.presentNotification(received[0]);
	const sent = JSON.parse(calls.at(-1)[1]);
	assert.equal(sent.countdownEndsAt, 1796464800000);
	assert.equal(sent.pinnedUntil, 1796464800000);
});

test('the native modules forward to the SDKs', () => {
	const kotlin = read('android/src/main/java/com/comraid/reactnative/ComraidModule.kt');
	const objc = read('ios/RNComraid.mm');
	for (const fact of [
		'ComRaid.removeNotification(id)',
		'showCountdown = showCountdown',
		'CountdownStyle.RIGHT_SIDE',
		'pinned = pinned',
		'putDouble("countdownEndsAt"',
		'putDouble("pinnedUntil"',
		'json.optLong("countdownEndsAt")',
		'json.optLong("pinnedUntil")',
	]) {
		assert.ok(kotlin.includes(fact), `Android module must contain ${fact}`);
	}
	for (const fact of [
		'removeNotificationWithId:id',
		'showCountdown:showCountdown',
		'countdownStyle:countdownStyle',
		'pinned:pinned',
		'pinnedDurationMillis:pinnedDurationMs',
	]) {
		assert.ok(objc.includes(fact), `iOS module must contain ${fact}`);
	}
});

test('the README documents the options and removeNotification', () => {
	const readme = read('README.md');
	for (const fact of [
		'### Countdown and pinned notifications',
		'#### `removeNotification(',
		'`options.showCountdown`',
		'`options.countdownStyle`',
		'pinnedDurationMs',
		'`countdownEndsAt`',
		'`pinnedUntil`',
		'Ordinary notification',
	]) {
		assert.ok(readme.includes(fact), `README must mention ${fact}`);
	}
});
