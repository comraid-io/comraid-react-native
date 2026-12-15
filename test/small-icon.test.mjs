import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
	DEFAULT_SMALL_ICON_NAME,
	resolveSmallIconName,
	writeSmallIconDrawables,
} = require('../plugin/build/android-small-icon.js');
const withComRaid = require('../plugin/build/index.js');

function tmp() {
	return fs.mkdtempSync(path.join(os.tmpdir(), 'comraid-icon-'));
}

test('resolveSmallIconName defaults to notification_icon', () => {
	assert.equal(DEFAULT_SMALL_ICON_NAME, 'notification_icon');
	assert.equal(resolveSmallIconName({ smallIcon: './a.png' }), 'notification_icon');
	assert.equal(resolveSmallIconName({ smallIcon: './a.png', smallIconResourceName: 'brand' }), 'brand');
});

test('writeSmallIconDrawables writes five densities with expected sizes and options', async () => {
	const root = tmp();
	fs.writeFileSync(path.join(root, 'icon.png'), 'x');
	const calls = [];
	const files = await writeSmallIconDrawables({
		projectRoot: root,
		platformProjectRoot: path.join(root, 'android'),
		smallIcon: './icon.png',
		name: 'notification_icon',
		generate: async (project, options) => {
			calls.push({ project, options });
			return { source: Buffer.from(`png-${options.width}`) };
		},
	});
	assert.equal(files.length, 5);
	assert.deepEqual(
		calls.map(c => c.options.width),
		[24, 36, 48, 72, 96],
	);
	for (const { project, options } of calls) {
		assert.equal(project.cacheType, 'android-notification');
		assert.equal(options.resizeMode, 'cover');
		assert.equal(options.backgroundColor, 'transparent');
		assert.equal(options.width, options.height);
	}
	for (const [d, size] of [['mdpi', 24], ['hdpi', 36], ['xhdpi', 48], ['xxhdpi', 72], ['xxxhdpi', 96]]) {
		const f = path.join(root, 'android/app/src/main/res', `drawable-${d}`, 'notification_icon.png');
		assert.equal(fs.readFileSync(f, 'utf8'), `png-${size}`);
	}
});

test('writeSmallIconDrawables fails clearly when the file is missing', async () => {
	const root = tmp();
	await assert.rejects(
		writeSmallIconDrawables({
			projectRoot: root,
			platformProjectRoot: path.join(root, 'android'),
			smallIcon: './missing.png',
			name: 'n',
			generate: async () => ({ source: Buffer.alloc(0) }),
		}),
		/android\.smallIcon file not found: .*missing\.png/,
	);
	assert.equal(fs.existsSync(path.join(root, 'android')), false);
});

test('writeSmallIconDrawables resizes a real PNG with @expo/image-utils', async () => {
	const root = tmp();
	// 1x1 transparent PNG
	fs.writeFileSync(
		path.join(root, 'icon.png'),
		Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'),
	);
	await writeSmallIconDrawables({
		projectRoot: root,
		platformProjectRoot: path.join(root, 'android'),
		smallIcon: './icon.png',
		name: 'real_icon',
	});
	const f = path.join(root, 'android/app/src/main/res/drawable-xxxhdpi/real_icon.png');
	const buf = fs.readFileSync(f);
	assert.equal(buf.readUInt32BE(16), 96);
	assert.equal(buf.readUInt32BE(20), 96);
});

test('plugin without smallIcon keeps ic_launcher default and adds no dangerous mod', () => {
	const base = { name: 'x', slug: 'x', android: { package: 'a.b' } };
	const without = withComRaid(structuredClone(base), { android: {} });
	const withIcon = withComRaid(structuredClone(base), { android: { smallIcon: './i.png' } });
	const count = c => (c.mods?.android?.dangerous ? 1 : 0);
	assert.equal(count(without), 0);
	assert.equal(count(withIcon), 1);
});
