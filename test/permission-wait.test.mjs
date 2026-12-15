import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(
	path.join(root, 'android/src/main/java/com/comraid/reactnative/ComraidModule.kt'),
	'utf8',
);

const body = (from, to) => {
	const start = source.indexOf(from);
	const end = source.indexOf(to, start);
	assert.ok(start >= 0 && end > start, `${from} … ${to} not found`);
	return source.slice(start, end);
};

test('Android permission request waits for a screen instead of failing at once', () => {
	const request = body(
		'override fun requestNotificationPermission(promise: Promise)',
		'override fun registerSubscription(promise: Promise)',
	);
	assert.match(request, /postDelayed\(activityWaitTimeout, ACTIVITY_WAIT_MS\)/);
	assert.match(request, /promptWhenActivityIsReady\(\)/);
	// A missing Activity is no longer an immediate rejection.
	assert.doesNotMatch(request, /getCurrentActivity\(\) as\? PermissionAwareActivity\s*\n\s*if \(activity == null\)/);
});

test('Android asks again when the host resumes, and gives up with NO_ACTIVITY after the wait', () => {
	assert.match(source, /LifecycleEventListener/);
	assert.match(source, /override fun onHostResume\(\) = promptWhenActivityIsReady\(\)/);
	assert.match(source, /reactContext\.addLifecycleEventListener\(this\)/);
	assert.match(source, /reactContext\.removeLifecycleEventListener\(this\)/);
	assert.match(source, /ACTIVITY_WAIT_MS = 10_000L/);
	const give = body('private fun rejectWaitingForActivity()', 'override fun onHostResume()');
	assert.match(give, /"NO_ACTIVITY"/);
});

test('Android callers that ask while a prompt is open share it, with no REQUEST_IN_PROGRESS', () => {
	assert.doesNotMatch(source, /REQUEST_IN_PROGRESS/);
	assert.match(source, /private val permissionPromises = mutableListOf<Promise>\(\)/);
	const result = body('override fun onRequestPermissionsResult(', 'private fun prefs()');
	assert.match(result, /waiting\.forEach \{ it\.resolve\(granted\) \}/);
	const prompt = body('private fun promptWhenActivityIsReady()', 'private fun rejectWaitingForActivity()');
	assert.match(prompt, /if \(promptShown \|\| permissionPromises\.isEmpty\(\)\) return/);
});
