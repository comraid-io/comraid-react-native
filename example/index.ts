import { ComRaid } from '@comraid/react-native';
import { registerRootComponent } from 'expo';

import App from './App';
import { recordBackgroundMessage } from './src/eventLog';

/**
 * Must run before the React tree mounts (same pattern as RNFirebase).
 * Background / killed deliveries land here; the UI mirrors them into the event log while
 * this JS process lives.
 */
ComRaid.setBackgroundMessageHandler(async message => {
	console.log('[ComRaid example] background message', message);
	recordBackgroundMessage(message);
});

registerRootComponent(App);
