import { ComRaid, type RemoteMessage } from '@comraid/react-native';
import { Alert } from 'react-native';

/** What the example does with a push that arrives while the app is open. */
export const FOREGROUND_CHOICES = [
	'No handler',
	'Show it',
	'Own popup',
	'Local notification',
	'Ignore',
] as const;
export type ForegroundChoice = (typeof FOREGROUND_CHOICES)[number];

/** The value of `displayForegroundNotifications`; `undefined` is "not set". */
export const FOREGROUND_SETTINGS = [undefined, true, false] as const;
export type ForegroundSetting = (typeof FOREGROUND_SETTINGS)[number];

export async function handleForegroundMessage(
	choice: ForegroundChoice,
	message: RemoteMessage,
): Promise<void> {
	switch (choice) {
		case 'Show it':
			return ComRaid.presentNotification(message);
		case 'Own popup':
			return showPopup(message);
		case 'Local notification':
			return ComRaid.presentLocalNotification({
				id: `foreground-${message.deliveryId ?? Date.now()}`,
				title: `Local: ${message.title ?? 'Push'}`,
				body: message.body ?? 'No text',
				androidChannelId: 'comraid-example',
			});
		default:
			return undefined;
	}
}

function showPopup(message: RemoteMessage): void {
	Alert.alert(message.title ?? 'Push', message.body, [
		{ text: 'Close', style: 'cancel' },
		{
			text: 'Open',
			onPress: () => {
				// The SDK did not draw this, so it cannot see the tap: report Opened yourself.
				if (message.deliveryId && message.attributionToken) {
					void ComRaid.acknowledgeOpened(message.deliveryId, message.attributionToken);
				}
			},
		},
	]);
}
