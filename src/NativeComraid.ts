import { TurboModuleRegistry, type CodegenTypes, type TurboModule } from 'react-native';

export type NativeCapabilities = {
	platform: string;
	notificationsEnabled: boolean;
	authorizationStatus: string;
	exactAlarmsAvailable: boolean;
	/** iOS 16.2+: the person allows Live Activities for the app. Absent on Android. */
	liveActivitiesEnabled?: boolean;
};

export type NativeScheduleResult = {
	id: string;
	requestedPrecision: string;
	appliedPrecision: string;
	triggerAtMillis: number;
	fallbackReason: string;
};

export type NativePendingSchedule = {
	id: string;
	title: string;
	body: string;
	triggerAtMillis: number;
};

export type NativeTimer = {
	id: string;
	title: string;
	body: string;
	state: string;
	triggerAtMillis: number;
	remainingDurationMs: number;
};

export type NativeRemoteMessage = {
	messageId?: string;
	deliveryId?: string;
	attributionToken?: string;
	title?: string;
	body?: string;
	data?: Readonly<Record<string, string>>;
	deepLink?: string;
	actions?: ReadonlyArray<{ id: string; text: string; icon?: string }>;
	actionId?: string;
	imageUrl?: string;
	subtitle?: string;
	sound?: string;
	badge?: number;
	threadId?: string;
	androidChannelId?: string;
	priority?: 'high' | 'normal';
	countdownEndsAt?: number;
	pinnedUntil?: number;
};

export type NativeLiveActivity = {
	id: string;
	type: string;
};

export interface Spec extends TurboModule {
	configure(
		appId: string,
		apiBaseURL: string,
		apnsEnvironment: string,
		defaultChannelId: string,
		defaultChannelName: string,
		smallIconResourceName: string,
		storageSuiteName: string,
		/** `null` when the app did not set it: then an `onMessage` handler decides. */
		displayForegroundNotifications: boolean | null,
		accentColor: string,
	): Promise<void>;
	requestNotificationPermission(): Promise<boolean>;
	/** JS `register()`; `register` is a C++ keyword, which breaks the generated JSI spec. */
	registerSubscription(): Promise<void>;
	login(externalUserId: string, jwt: string): Promise<void>;
	logout(): Promise<void>;
	optIn(): Promise<void>;
	optOut(): Promise<void>;
	setDeviceProperties(
		appVersion: string,
		model: string,
		osVersion: string,
		extrasJson: string,
	): Promise<void>;
	setAttributes(attributesJson: string): Promise<void>;
	acknowledgeDelivered(deliveryId: string, attributionToken: string): Promise<boolean>;
	acknowledgeOpened(
		deliveryId: string,
		attributionToken: string,
		actionId: string,
	): Promise<boolean>;
	flushAcks(): Promise<void>;

	/** End a tracked Live activity (iOS) or a showing live update (Android). False if it is not running. */
	endActivity(id: string): Promise<boolean>;
	/** Live activities running on this device. */
	listActivities(): Promise<ReadonlyArray<NativeLiveActivity>>;
	/**
	 * Start the generic iPhone Live activity. Resolves null on Android, where the server starts it.
	 * `staleDateMillis` is 0 for none.
	 */
	startActivity(
		id: string,
		type: string,
		attributes: CodegenTypes.UnsafeObject,
		content: CodegenTypes.UnsafeObject,
		staleDateMillis: number,
	): Promise<NativeLiveActivity | null>;
	/** Change a running generic activity from the app. Resolves false on Android. */
	updateActivity(
		id: string,
		content: CodegenTypes.UnsafeObject,
		staleDateMillis: number,
	): Promise<boolean>;
	getCapabilities(): Promise<NativeCapabilities>;
	getToken(): Promise<string>;
	/** Resolves a `NativeRemoteMessage`; codegen cannot type string maps, so it is untyped here. */
	getInitialNotification(): Promise<CodegenTypes.UnsafeObject | null>;
	presentNotification(messageJson: string): Promise<void>;
	presentLocalNotification(
		id: string,
		title: string,
		body: string,
		dataJson: string,
		pinned: boolean,
		pinnedDurationMs: number,
		actionsJson: string,
		sound: string,
		androidChannelId: string,
	): Promise<void>;
	setBackgroundHandlerRegistered(registered: boolean): Promise<void>;
	/** Whether JavaScript has an `onMessage` handler. */
	setForegroundHandlerRegistered(registered: boolean): Promise<void>;
	/** In-app messages: local triggers (kept on the device, passed to a presenter). */
	addTrigger(key: string, value: string): Promise<void>;
	addTriggers(triggersJson: string): Promise<void>;
	removeTrigger(key: string): Promise<void>;
	clearTriggers(): Promise<void>;
	/** Resolves a string map; codegen cannot type string maps, so it is untyped here. */
	getTriggers(): Promise<CodegenTypes.UnsafeObject>;
	setInAppMessagesPaused(paused: boolean): Promise<void>;
	isInAppMessagesPaused(): Promise<boolean>;
	/** Opt this Contact out of / back in to In-app messages (the `in_app` channel, independent of push). */
	optOutInApp(): Promise<void>;
	optInInApp(): Promise<void>;
	/**
	 * When enabled, native draws no In-app message itself: it emits `comraid_in_app_present` and the
	 * JS presenter reports outcomes back with the three calls below, keyed by message id.
	 */
	setInAppMessagePresenterEnabled(enabled: boolean): Promise<void>;
	inAppImpression(messageId: string): Promise<void>;
	inAppClicked(messageId: string, buttonId: string): Promise<void>;
	inAppDismissed(messageId: string): Promise<void>;
	/** TurboModule event emitter contract. */
	addListener(eventName: string): void;
	removeListeners(count: number): void;
	schedule(
		id: string,
		title: string,
		body: string,
		triggerAtMillis: number,
		precision: string,
		fallbackPolicy: string,
		dataJson: string,
		pinned: boolean,
		pinnedDurationMs: number,
		actionsJson: string,
		sound: string,
		androidChannelId: string,
	): Promise<NativeScheduleResult>;
	startTimer(
		id: string,
		title: string,
		body: string,
		durationMillis: number,
		precision: string,
		fallbackPolicy: string,
		dataJson: string,
		showCountdown: boolean,
		countdownStyle: string,
		pinned: boolean,
		pinnedDurationMs: number,
	): Promise<NativeScheduleResult>;
	pauseTimer(id: string): Promise<NativeTimer>;
	resumeTimer(id: string): Promise<NativeTimer>;
	cancelTimer(id: string): Promise<void>;
	timers(): Promise<ReadonlyArray<NativeTimer>>;
	cancel(id: string): Promise<void>;
	/** Removes a shown push; `id` is the receive event's delivery id. */
	removeNotification(id: string): Promise<void>;
	pendingSchedules(): Promise<ReadonlyArray<NativePendingSchedule>>;
}

export default TurboModuleRegistry.get<Spec>('Comraid');
