import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = p => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const mm = read('ios/RNComraid.mm');
const podspec = read('ReactNativeComraid.podspec');
const bridging = read('ios/RNComraidBridging.h');

// Regression: with `useFrameworks: static`, `@import ComRaid;` + `-fcxx-modules` made Clang build
// the React / RCTTypeSafety / jsi modules from this pod and fail. See scripts/ios-build-matrix.sh.
test('iOS module does not need Clang modules', () => {
	assert.doesNotMatch(mm, /^\s*@import\b/m, 'RNComraid.mm must not use @import');
	assert.doesNotMatch(podspec, /CLANG_ENABLE_MODULES/);
	assert.doesNotMatch(podspec, /-fcxx-modules/);
});

test('ComraidSpec is imported by the .mm only, not from a header', () => {
	assert.match(mm, /#import <ComraidSpec\/ComraidSpec\.h>/);
	assert.equal(fs.existsSync(new URL('../ios/RNComraid.h', import.meta.url)), false);
	assert.doesNotMatch(bridging, /ComraidSpec|React\//);
});

test('every ComraidBridge selector RNComraid.mm calls is declared in RNComraidBridging.h', () => {
	const called = [...mm.matchAll(/\[RNComraidBridge\(\) (\w+)/g)].map(m => m[1]);
	assert.ok(called.length >= 40, `expected ~43 bridge calls, found ${called.length}`);
	for (const sel of new Set(called)) {
		assert.match(bridging, new RegExp(`- \\(void\\)${sel}\\b`), `RNComraidBridging.h must declare ${sel}`);
	}
});
