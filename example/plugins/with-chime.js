const fs = require('node:fs');
const path = require('node:path');
const { IOSConfig, withDangerousMod, withXcodeProject } = require('expo/config-plugins');

const SOURCE = path.join('assets', 'sounds', 'chime.wav');

/** Bundles chime.wav where each platform looks for a notification sound: `res/raw` and the iOS app bundle. */
module.exports = function withChime(config) {
	config = withDangerousMod(config, [
		'android',
		(mod) => {
			const { projectRoot, platformProjectRoot } = mod.modRequest;
			const raw = path.join(platformProjectRoot, 'app', 'src', 'main', 'res', 'raw');
			fs.mkdirSync(raw, { recursive: true });
			fs.copyFileSync(path.join(projectRoot, SOURCE), path.join(raw, 'chime.wav'));
			return mod;
		},
	]);
	return withXcodeProject(config, (mod) => {
		const { projectRoot, platformProjectRoot, projectName } = mod.modRequest;
		fs.copyFileSync(
			path.join(projectRoot, SOURCE),
			path.join(platformProjectRoot, projectName, 'chime.wav'),
		);
		const filepath = `${projectName}/chime.wav`;
		if (!mod.modResults.hasFile(filepath)) {
			mod.modResults = IOSConfig.XcodeUtils.addResourceFileToGroup({
				filepath,
				groupName: projectName,
				isBuildFile: true,
				project: mod.modResults,
			});
		}
		return mod;
	});
};
