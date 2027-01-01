#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

/**
 * The slice of the ComRaid iOS SDK's `ComraidBridge` that RNComraid.mm calls.
 *
 * RNComraid.mm must not `@import ComRaid` (that needs Clang modules, and building the React
 * modules from this pod breaks under `useFrameworks: static`). Instead the ObjC++ code talks to
 * this Foundation-only protocol; `RNComraidBridge()` in RNComraid.mm checks at first use that
 * the SDK class responds to every selector listed here. Keep the block/nullability signatures
 * identical to the SDK's generated ComRaid-Swift.h, and the list in step with RNComraid.mm.
 */
@protocol RNComraidBridging <NSObject>

- (void)configureWithAppId:(NSString * _Nonnull)appId apiBaseURL:(NSString * _Nullable)apiBaseURL apnsEnvironment:(NSString * _Nullable)apnsEnvironment storageSuiteName:(NSString * _Nullable)storageSuiteName displayForegroundNotifications:(BOOL)displayForegroundNotifications completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)configureWithAppId:(NSString * _Nonnull)appId apiBaseURL:(NSString * _Nullable)apiBaseURL apnsEnvironment:(NSString * _Nullable)apnsEnvironment storageSuiteName:(NSString * _Nullable)storageSuiteName completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)setEventEmitter:(void (^ _Nullable)(NSString * _Nonnull, NSDictionary * _Nonnull))emitter;
- (void)getTokenWithCompletion:(void (^ _Nonnull)(NSString * _Nullable, NSError * _Nullable))completion;
- (void)getInitialNotificationWithCompletion:(void (^ _Nonnull)(NSDictionary * _Nullable, NSError * _Nullable))completion;
- (void)presentNotificationWithMessageJson:(NSString * _Nonnull)messageJson completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)setBackgroundHandlerRegistered:(BOOL)registered completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)setForegroundHandlerRegistered:(BOOL)registered completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)registerWithCompletion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)loginWithExternalUserId:(NSString * _Nonnull)externalUserId jwt:(NSString * _Nullable)jwt completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)logoutWithCompletion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)optOutWithCompletion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)optInCompletion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)addTriggerWithKey:(NSString * _Nonnull)key value:(NSString * _Nonnull)value completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)addTriggersWithJson:(NSString * _Nonnull)json completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)removeTriggerWithKey:(NSString * _Nonnull)key completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)clearTriggersWithCompletion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)getTriggersWithCompletion:(void (^ _Nonnull)(NSDictionary * _Nullable, NSError * _Nullable))completion;
- (void)setInAppMessagesPaused:(BOOL)paused completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)isInAppMessagesPausedWithCompletion:(void (^ _Nonnull)(BOOL, NSError * _Nullable))completion;
- (void)optOutInAppWithCompletion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)optInInAppWithCompletion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)setInAppMessagePresenterEnabled:(BOOL)enabled completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)inAppImpressionWithMessageId:(NSString * _Nonnull)messageId completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)inAppClickedWithMessageId:(NSString * _Nonnull)messageId buttonId:(NSString * _Nonnull)buttonId completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)inAppDismissedWithMessageId:(NSString * _Nonnull)messageId completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)capabilitiesWithCompletion:(void (^ _Nonnull)(NSDictionary * _Nullable, NSError * _Nullable))completion;
- (void)requestNotificationPermissionWithCompletion:(void (^ _Nonnull)(BOOL, NSError * _Nullable))completion;
- (void)scheduleWithId:(NSString * _Nonnull)id title:(NSString * _Nonnull)title body:(NSString * _Nonnull)body triggerAtMillis:(double)triggerAtMillis requestedPrecision:(NSString * _Nonnull)requestedPrecision fallbackPolicy:(NSString * _Nonnull)fallbackPolicy userInfo:(NSDictionary * _Nonnull)userInfo completion:(void (^ _Nonnull)(NSDictionary * _Nullable, NSError * _Nullable))completion;
- (void)scheduleWithId:(NSString * _Nonnull)id title:(NSString * _Nonnull)title body:(NSString * _Nonnull)body triggerAtMillis:(double)triggerAtMillis requestedPrecision:(NSString * _Nonnull)requestedPrecision fallbackPolicy:(NSString * _Nonnull)fallbackPolicy userInfo:(NSDictionary * _Nonnull)userInfo pinned:(BOOL)pinned pinnedDurationMillis:(double)pinnedDurationMillis completion:(void (^ _Nonnull)(NSDictionary * _Nullable, NSError * _Nullable))completion;
- (void)scheduleWithId:(NSString * _Nonnull)id title:(NSString * _Nonnull)title body:(NSString * _Nonnull)body triggerAtMillis:(double)triggerAtMillis requestedPrecision:(NSString * _Nonnull)requestedPrecision fallbackPolicy:(NSString * _Nonnull)fallbackPolicy userInfo:(NSDictionary * _Nonnull)userInfo pinned:(BOOL)pinned pinnedDurationMillis:(double)pinnedDurationMillis actions:(NSArray * _Nullable)actions sound:(NSString * _Nullable)sound completion:(void (^ _Nonnull)(NSDictionary * _Nullable, NSError * _Nullable))completion;
- (void)presentLocalNotificationWithId:(NSString * _Nonnull)id title:(NSString * _Nonnull)title body:(NSString * _Nonnull)body userInfo:(NSDictionary * _Nonnull)userInfo actions:(NSArray * _Nullable)actions sound:(NSString * _Nullable)sound completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)startTimerWithId:(NSString * _Nonnull)id title:(NSString * _Nonnull)title body:(NSString * _Nonnull)body durationMillis:(double)durationMillis requestedPrecision:(NSString * _Nonnull)requestedPrecision fallbackPolicy:(NSString * _Nonnull)fallbackPolicy userInfo:(NSDictionary * _Nonnull)userInfo completion:(void (^ _Nonnull)(NSDictionary * _Nullable, NSError * _Nullable))completion;
- (void)startTimerWithId:(NSString * _Nonnull)id title:(NSString * _Nonnull)title body:(NSString * _Nonnull)body durationMillis:(double)durationMillis requestedPrecision:(NSString * _Nonnull)requestedPrecision fallbackPolicy:(NSString * _Nonnull)fallbackPolicy userInfo:(NSDictionary * _Nonnull)userInfo showCountdown:(BOOL)showCountdown pinned:(BOOL)pinned pinnedDurationMillis:(double)pinnedDurationMillis completion:(void (^ _Nonnull)(NSDictionary * _Nullable, NSError * _Nullable))completion;
- (void)startTimerWithId:(NSString * _Nonnull)id title:(NSString * _Nonnull)title body:(NSString * _Nonnull)body durationMillis:(double)durationMillis requestedPrecision:(NSString * _Nonnull)requestedPrecision fallbackPolicy:(NSString * _Nonnull)fallbackPolicy userInfo:(NSDictionary * _Nonnull)userInfo showCountdown:(BOOL)showCountdown countdownStyle:(NSString * _Nonnull)countdownStyle pinned:(BOOL)pinned pinnedDurationMillis:(double)pinnedDurationMillis completion:(void (^ _Nonnull)(NSDictionary * _Nullable, NSError * _Nullable))completion;
- (void)pauseTimerWithId:(NSString * _Nonnull)id completion:(void (^ _Nonnull)(NSDictionary * _Nullable, NSError * _Nullable))completion;
- (void)resumeTimerWithId:(NSString * _Nonnull)id completion:(void (^ _Nonnull)(NSDictionary * _Nullable, NSError * _Nullable))completion;
- (void)cancelTimerWithId:(NSString * _Nonnull)id completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)timersWithCompletion:(void (^ _Nonnull)(NSArray * _Nullable, NSError * _Nullable))completion;
- (void)cancelWithId:(NSString * _Nonnull)id completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)removeNotificationWithId:(NSString * _Nonnull)id completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)pendingSchedulesWithCompletion:(void (^ _Nonnull)(NSArray * _Nullable, NSError * _Nullable))completion;
- (void)setDevicePropertiesWithAppVersion:(NSString * _Nullable)appVersion model:(NSString * _Nullable)model osVersion:(NSString * _Nullable)osVersion extras:(NSDictionary * _Nullable)extras completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)setAttributes:(NSDictionary * _Nonnull)attributes completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)acknowledgeDeliveredWithDeliveryId:(NSString * _Nonnull)deliveryId attributionToken:(NSString * _Nonnull)attributionToken completion:(void (^ _Nonnull)(BOOL, NSError * _Nullable))completion;
- (void)acknowledgeOpenedWithDeliveryId:(NSString * _Nonnull)deliveryId attributionToken:(NSString * _Nonnull)attributionToken actionId:(NSString * _Nullable)actionId completion:(void (^ _Nonnull)(BOOL, NSError * _Nullable))completion;
- (void)listActivitiesWithCompletion:(void (^ _Nonnull)(NSArray * _Nullable, NSError * _Nullable))completion;
- (void)endActivityWithId:(NSString * _Nonnull)id completion:(void (^ _Nonnull)(BOOL, NSError * _Nullable))completion;
- (void)startActivityWithId:(NSString * _Nonnull)id type:(NSString * _Nonnull)type attributes:(NSDictionary * _Nonnull)attributes content:(NSDictionary * _Nonnull)content staleDateMillis:(double)staleDateMillis completion:(void (^ _Nonnull)(NSDictionary * _Nullable, NSError * _Nullable))completion;
- (void)updateActivityWithId:(NSString * _Nonnull)id content:(NSDictionary * _Nonnull)content staleDateMillis:(double)staleDateMillis completion:(void (^ _Nonnull)(NSError * _Nullable))completion;
- (void)flushAcksWithCompletion:(void (^ _Nonnull)(NSError * _Nullable))completion;

@end

NS_ASSUME_NONNULL_END
