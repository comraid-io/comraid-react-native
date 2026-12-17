import assert from 'node:assert/strict';
import test from 'node:test';
import {
	CW_SWIFT_SOURCE,
	CW_TARGET_NAME,
	addCountdownWidgetPodTarget,
	addEasWidgetExtension,
	countdownWidgetPlist,
} from '../plugin/build/countdown-widget.js';
import { COMRAID_IOS_VERSION } from '../plugin/build/notification-service-extension.js';

test('the widget draws title and body on the left and the timer on the right, resting at 00:00', () => {
	assert.match(CW_SWIFT_SOURCE, /import ComRaid/);
	assert.match(CW_SWIFT_SOURCE, /ActivityConfiguration\(for: ComRaidCountdownAttributes\.self\)/);
	assert.match(CW_SWIFT_SOURCE, /Text\(timerInterval: Date\(\)\.\.\.endDate, countsDown: true\)/);
	assert.match(CW_SWIFT_SOURCE, /restsAtZero \? "00:00" : "Time's up"/);
	assert.match(CW_SWIFT_SOURCE, /@main\nstruct ComRaidCountdownWidgetBundle: WidgetBundle/);
});

test('the widget Info.plist declares a WidgetKit extension with the host versions', () => {
	const plist = countdownWidgetPlist({ version: '1.2.3', buildNumber: '45' });
	assert.match(plist, /<string>com\.apple\.widgetkit-extension<\/string>/);
	assert.match(plist, /<key>CFBundleShortVersionString<\/key>\s*<string>1\.2\.3<\/string>/);
	assert.match(plist, /<key>CFBundleVersion<\/key>\s*<string>45<\/string>/);
	assert.doesNotMatch(plist, /NSExtensionPrincipalClass/);
});

test('the widget Podfile target links the same ComRaid release as the extension, once', () => {
	const podfile = "target 'App' do\nend\n";
	const once = addCountdownWidgetPodTarget(podfile);
	assert.match(
		once,
		new RegExp(
			`target '${CW_TARGET_NAME}' do\\n  use_frameworks! .*\\n  use_frameworks! .*\\n  pod 'ComRaid', :git => 'https://github.com/comraid-io/comraid-ios.git', :tag => '${COMRAID_IOS_VERSION}'\\nend`,
		),
	);
	assert.equal(addCountdownWidgetPodTarget(once), once);
});

test('the widget registers once with EAS Build', () => {
	const config = addEasWidgetExtension(addEasWidgetExtension({}, 'io.example.app'), 'io.example.app');
	const extensions = config.extra.eas.build.experimental.ios.appExtensions;
	assert.equal(extensions.length, 1);
	assert.equal(extensions[0].bundleIdentifier, `io.example.app.${CW_TARGET_NAME}`);
});
