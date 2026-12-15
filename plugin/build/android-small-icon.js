'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_SMALL_ICON_NAME = 'notification_icon';
const SMALL_ICON_DENSITIES = [
  ['mdpi', 24],
  ['hdpi', 36],
  ['xhdpi', 48],
  ['xxhdpi', 72],
  ['xxxhdpi', 96],
];

/**
 * Resource name used for the generated icon and SMALL_ICON_RESOURCE meta-data.
 * @param {{ smallIcon?: string, smallIconResourceName?: string }} android
 */
function resolveSmallIconName(android) {
  return android.smallIconResourceName || DEFAULT_SMALL_ICON_NAME;
}

/**
 * Writes drawable-<density>/<name>.png for every density (overwrites existing files).
 * @param {{ projectRoot: string, platformProjectRoot: string, smallIcon: string, name: string, generate?: Function }} args
 */
async function writeSmallIconDrawables({ projectRoot, platformProjectRoot, smallIcon, name, generate }) {
  const source = path.resolve(projectRoot, smallIcon);
  if (!fs.existsSync(source) || !fs.statSync(source).isFile()) {
    throw new Error(
      `[@comraid/react-native] android.smallIcon file not found: ${source}. ` +
        'Set android.smallIcon to an existing PNG path relative to the project root.',
    );
  }
  const generateImageAsync = generate ?? require('@expo/image-utils').generateImageAsync;
  const written = [];
  for (const [density, size] of SMALL_ICON_DENSITIES) {
    const { source: buffer } = await generateImageAsync(
      { projectRoot, cacheType: 'android-notification' },
      {
        src: source,
        width: size,
        height: size,
        resizeMode: 'cover',
        backgroundColor: 'transparent',
      },
    );
    const dir = path.join(platformProjectRoot, 'app', 'src', 'main', 'res', `drawable-${density}`);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${name}.png`);
    fs.writeFileSync(file, buffer);
    written.push(file);
  }
  return written;
}

module.exports = {
  DEFAULT_SMALL_ICON_NAME,
  SMALL_ICON_DENSITIES,
  resolveSmallIconName,
  writeSmallIconDrawables,
};
