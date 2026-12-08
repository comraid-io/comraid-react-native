export type LogEntry = {
	id: string;
	at: string;
	kind: 'info' | 'event' | 'error' | 'ok';
	message: string;
};

let seq = 0;

export function makeLogEntry(
	kind: LogEntry['kind'],
	message: string,
	detail?: unknown,
): LogEntry {
	seq += 1;
	const suffix =
		detail === undefined
			? ''
			: `\n${typeof detail === 'string' ? detail : JSON.stringify(detail, null, 2)}`;
	return {
		id: `${Date.now()}-${seq}`,
		at: new Date().toISOString().slice(11, 19),
		kind,
		message: `${message}${suffix}`,
	};
}

// Background messages can arrive before the UI subscribes, so hold them until it does.
const pendingBackground: unknown[] = [];
let backgroundListener: ((message: unknown) => void) | null = null;

export function recordBackgroundMessage(message: unknown): void {
	if (backgroundListener) backgroundListener(message);
	else pendingBackground.push(message);
}

export function onBackgroundMessage(listener: (message: unknown) => void): () => void {
	backgroundListener = listener;
	pendingBackground.splice(0).forEach(listener);
	return () => {
		backgroundListener = null;
	};
}
