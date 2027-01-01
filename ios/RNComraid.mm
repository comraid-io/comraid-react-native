// ObjC++ file: it must not need Clang modules. `@import ComRaid;` plus `-fcxx-modules` made Clang
// build the React / RCTTypeSafety / jsi modules from this target, which fails under
// `useFrameworks: static`. The ComRaid SDK is reached through RNComraidBridging instead (see
// RNComraidBridging.h); the Swift side hands us the shared bridge.
#if __has_include(<ReactNativeComraid/ReactNativeComraid-Swift.h>)
#import <ReactNativeComraid/ReactNativeComraid-Swift.h>
#else
#import "ReactNativeComraid-Swift.h"
#endif
#import "RNComraidBridging.h"
#import <objc/runtime.h>
#import <ComraidSpec/ComraidSpec.h>
#import <React/RCTBridgeModule.h>
#import <React/RCTUtils.h>

@interface RNComraid : NSObject <NativeComraidSpec>
@end

// Every selector in RNComraidBridging must exist on the SDK's ComraidBridge. Swift can't check that
// at compile time (see RNComraidComRaidCaller.bridge), so verify it once, generically, at first use.
static id<RNComraidBridging> RNComraidBridge(void)
{
  static id<RNComraidBridging> bridge;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    bridge = (id<RNComraidBridging>)[RNComraidComRaidCaller bridge];
    unsigned int count = 0;
    struct objc_method_description *methods =
        protocol_copyMethodDescriptionList(@protocol(RNComraidBridging), YES, YES, &count);
    for (unsigned int i = 0; i < count; i++) {
      if (![(NSObject *)bridge respondsToSelector:methods[i].name]) {
        NSLog(@"[ComRaid] SDK ComraidBridge is missing %@; update RNComraidBridging.h or the ComRaid iOS SDK version",
              NSStringFromSelector(methods[i].name));
        NSCAssert(NO, @"ComraidBridge does not implement %@", NSStringFromSelector(methods[i].name));
      }
    }
    free(methods);
  });
  return bridge;
}

static NSDictionary *RNComraidData(NSString *json, NSError **error)
{
  NSData *data = [json dataUsingEncoding:NSUTF8StringEncoding];
  id value = [NSJSONSerialization JSONObjectWithData:data options:0 error:error];
  if (![value isKindOfClass:[NSDictionary class]]) {
    if (error && !*error) {
      *error = [NSError errorWithDomain:@"Comraid"
                                   code:2001
                               userInfo:@{NSLocalizedDescriptionKey: @"Notification data must encode a JSON object"}];
    }
    return nil;
  }
  return value;
}

static NSArray *RNComraidActions(NSString *json, NSError **error)
{
  if (json.length == 0) {
    return @[];
  }
  NSData *data = [json dataUsingEncoding:NSUTF8StringEncoding];
  id value = [NSJSONSerialization JSONObjectWithData:data options:0 error:error];
  if (![value isKindOfClass:[NSArray class]]) {
    if (error && !*error) {
      *error = [NSError errorWithDomain:@"Comraid"
                                   code:2002
                               userInfo:@{NSLocalizedDescriptionKey: @"Notification actions must encode a JSON array"}];
    }
    return nil;
  }
  return value;
}

static void RNComraidReject(NSError *error, RCTPromiseRejectBlock reject)
{
  NSString *code = error.domain.length > 0 ? error.domain : @"COMRAID_ERROR";
  reject(code, error.localizedDescription, error);
}

static void (^RNComraidVoidCompletion(RCTPromiseResolveBlock resolve, RCTPromiseRejectBlock reject))(NSError *)
{
  return ^(NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(nil);
    }
  };
}

// Bridgeless (New Architecture) has no `[RCTBridge currentBridge]`; React hands each module this instead.
static RCTCallableJSModules *RNComraidCallableJSModules;

static void RNComraidEmitDeviceEvent(NSString *name, NSDictionary *body)
{
  NSArray *args = body != nil ? @[ name, body ] : @[ name ];
  [RNComraidCallableJSModules invokeModule:@"RCTDeviceEventEmitter" method:@"emit" withArgs:args];
}

static void RNComraidEnsureEventEmitter(void)
{
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    [RNComraidBridge() setEventEmitter:^(NSString *eventName, NSDictionary *payload) {
      RNComraidEmitDeviceEvent(eventName, payload);
    }];
  });
}

@implementation RNComraid

RCT_EXPORT_MODULE(Comraid)

- (void)setCallableJSModules:(RCTCallableJSModules *)callableJSModules
{
  RNComraidCallableJSModules = callableJSModules;
}

- (void)configure:(NSString *)appId
      apiBaseURL:(NSString *)apiBaseURL
 apnsEnvironment:(NSString *)apnsEnvironment
defaultChannelId:(NSString *)defaultChannelId
defaultChannelName:(NSString *)defaultChannelName
smallIconResourceName:(NSString *)smallIconResourceName
 storageSuiteName:(NSString *)storageSuiteName
displayForegroundNotifications:(NSNumber *)displayForegroundNotifications
      accentColor:(NSString *)accentColor
          resolve:(RCTPromiseResolveBlock)resolve
           reject:(RCTPromiseRejectBlock)reject
{
  (void)defaultChannelId;
  (void)defaultChannelName;
  (void)smallIconResourceName;
  (void)accentColor;
  RNComraidEnsureEventEmitter();
  if (appId.length == 0) {
    reject(@"COMRAID_ERROR", @"appId is required (cr_app_…)", nil);
    return;
  }
  if (apnsEnvironment.length == 0) {
    reject(@"COMRAID_ERROR", @"ios.apnsEnvironment is required (sandbox or production)", nil);
    return;
  }
  NSString *suite = storageSuiteName.length > 0 ? storageSuiteName : nil;
  NSString *base = apiBaseURL.length > 0 ? apiBaseURL : nil;
  if (displayForegroundNotifications == nil) {
    // Not set: an `onMessage` handler decides what shows.
    [RNComraidBridge() configureWithAppId:appId
                               apiBaseURL:base
                          apnsEnvironment:apnsEnvironment
                         storageSuiteName:suite
                               completion:RNComraidVoidCompletion(resolve, reject)];
    return;
  }
  [RNComraidBridge() configureWithAppId:appId
                             apiBaseURL:base
                        apnsEnvironment:apnsEnvironment
                       storageSuiteName:suite
         displayForegroundNotifications:displayForegroundNotifications.boolValue
                             completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)getCapabilities:(RCTPromiseResolveBlock)resolve
                 reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() capabilitiesWithCompletion:^(NSDictionary *value, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(value);
    }
  }];
}

- (void)requestNotificationPermission:(RCTPromiseResolveBlock)resolve
                                reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() requestNotificationPermissionWithCompletion:^(BOOL granted, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(@(granted));
    }
  }];
}

- (void)registerSubscription:(RCTPromiseResolveBlock)resolve
                      reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() registerWithCompletion:^(NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(nil);
    }
  }];
}

- (void)login:(NSString *)externalUserId
          jwt:(NSString *)jwt
      resolve:(RCTPromiseResolveBlock)resolve
       reject:(RCTPromiseRejectBlock)reject
{
  NSString *token = jwt.length > 0 ? jwt : nil;
  [RNComraidBridge() loginWithExternalUserId:externalUserId
                                              jwt:token
                                       completion:^(NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(nil);
    }
  }];
}

- (void)logout:(RCTPromiseResolveBlock)resolve
        reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() logoutWithCompletion:^(NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(nil);
    }
  }];
}

- (void)optIn:(RCTPromiseResolveBlock)resolve
       reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() optInCompletion:^(NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(nil);
    }
  }];
}

- (void)optOut:(RCTPromiseResolveBlock)resolve
        reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() optOutWithCompletion:^(NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(nil);
    }
  }];
}

- (void)setDeviceProperties:(NSString *)appVersion
                      model:(NSString *)model
                  osVersion:(NSString *)osVersion
                 extrasJson:(NSString *)extrasJson
                    resolve:(RCTPromiseResolveBlock)resolve
                     reject:(RCTPromiseRejectBlock)reject
{
  NSError *parseError = nil;
  NSString *extrasPayload = extrasJson.length > 0 ? extrasJson : @"{}";
  NSDictionary *extras = RNComraidData(extrasPayload, &parseError);
  if (parseError) {
    RNComraidReject(parseError, reject);
    return;
  }
  NSString *version = appVersion.length > 0 ? appVersion : nil;
  NSString *deviceModel = model.length > 0 ? model : nil;
  NSString *os = osVersion.length > 0 ? osVersion : nil;
  [RNComraidBridge() setDevicePropertiesWithAppVersion:version
                                                      model:deviceModel
                                                  osVersion:os
                                                     extras:extras
                                                 completion:^(NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(nil);
    }
  }];
}

- (void)setAttributes:(NSString *)attributesJson
              resolve:(RCTPromiseResolveBlock)resolve
               reject:(RCTPromiseRejectBlock)reject
{
  NSError *parseError = nil;
  NSDictionary *attributes = RNComraidData(attributesJson, &parseError);
  if (parseError) {
    RNComraidReject(parseError, reject);
    return;
  }
  [RNComraidBridge() setAttributes:attributes
                             completion:^(NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(nil);
    }
  }];
}

- (void)acknowledgeDelivered:(NSString *)deliveryId
           attributionToken:(NSString *)attributionToken
                    resolve:(RCTPromiseResolveBlock)resolve
                     reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() acknowledgeDeliveredWithDeliveryId:deliveryId
                                           attributionToken:attributionToken
                                                 completion:^(BOOL ok, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(@(ok));
    }
  }];
}

- (void)acknowledgeOpened:(NSString *)deliveryId
        attributionToken:(NSString *)attributionToken
                actionId:(NSString *)actionId
                 resolve:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject
{
  NSString *action = actionId.length > 0 ? actionId : nil;
  [RNComraidBridge() acknowledgeOpenedWithDeliveryId:deliveryId
                                        attributionToken:attributionToken
                                                actionId:action
                                              completion:^(BOOL ok, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(@(ok));
    }
  }];
}

- (void)flushAcks:(RCTPromiseResolveBlock)resolve
           reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() flushAcksWithCompletion:^(NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(nil);
    }
  }];
}

- (void)endActivity:(NSString *)id
            resolve:(RCTPromiseResolveBlock)resolve
             reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() endActivityWithId:id completion:^(BOOL ok, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(@(ok));
    }
  }];
}

- (void)startActivity:(NSString *)id
                type:(NSString *)type
          attributes:(NSDictionary *)attributes
             content:(NSDictionary *)content
     staleDateMillis:(double)staleDateMillis
             resolve:(RCTPromiseResolveBlock)resolve
              reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() startActivityWithId:id
                                    type:type
                              attributes:attributes
                                 content:content
                         staleDateMillis:staleDateMillis
                              completion:^(NSDictionary *value, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(value);
    }
  }];
}

- (void)updateActivity:(NSString *)id
               content:(NSDictionary *)content
       staleDateMillis:(double)staleDateMillis
               resolve:(RCTPromiseResolveBlock)resolve
                reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() updateActivityWithId:id
                                  content:content
                          staleDateMillis:staleDateMillis
                               completion:^(NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(@YES);
    }
  }];
}

- (void)listActivities:(RCTPromiseResolveBlock)resolve
                reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() listActivitiesWithCompletion:^(NSArray *value, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(value ?: @[]);
    }
  }];
}

- (void)presentLocalNotification:(NSString *)id
                           title:(NSString *)title
                            body:(NSString *)body
                        dataJson:(NSString *)dataJson
                          pinned:(BOOL)pinned
                pinnedDurationMs:(double)pinnedDurationMs
                     actionsJson:(NSString *)actionsJson
                           sound:(NSString *)sound
                androidChannelId:(NSString *)androidChannelId
                         resolve:(RCTPromiseResolveBlock)resolve
                          reject:(RCTPromiseRejectBlock)reject
{
  (void)pinned;
  (void)pinnedDurationMs;
  (void)androidChannelId;
  NSError *parseError = nil;
  NSDictionary *userInfo = RNComraidData(dataJson, &parseError);
  NSArray *actions = RNComraidActions(actionsJson, &parseError);
  if (parseError) {
    RNComraidReject(parseError, reject);
    return;
  }
  NSString *soundName = sound.length > 0 ? sound : nil;
  [RNComraidBridge() presentLocalNotificationWithId:id
                                             title:title
                                              body:body
                                          userInfo:userInfo
                                           actions:actions
                                             sound:soundName
                                        completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)schedule:(NSString *)id
           title:(NSString *)title
            body:(NSString *)body
 triggerAtMillis:(double)triggerAtMillis
       precision:(NSString *)precision
  fallbackPolicy:(NSString *)fallbackPolicy
        dataJson:(NSString *)dataJson
          pinned:(BOOL)pinned
pinnedDurationMs:(double)pinnedDurationMs
     actionsJson:(NSString *)actionsJson
           sound:(NSString *)sound
androidChannelId:(NSString *)androidChannelId
         resolve:(RCTPromiseResolveBlock)resolve
          reject:(RCTPromiseRejectBlock)reject
{
  (void)androidChannelId;
  NSError *parseError = nil;
  NSDictionary *userInfo = RNComraidData(dataJson, &parseError);
  NSArray *actions = RNComraidActions(actionsJson, &parseError);
  if (parseError) {
    RNComraidReject(parseError, reject);
    return;
  }
  NSString *soundName = sound.length > 0 ? sound : nil;
  [RNComraidBridge() scheduleWithId:id
                                   title:title
                                    body:body
                         triggerAtMillis:triggerAtMillis
                      requestedPrecision:precision
                          fallbackPolicy:fallbackPolicy
                                userInfo:userInfo
                                  pinned:pinned
                    pinnedDurationMillis:pinnedDurationMs
                                 actions:actions
                                   sound:soundName
                              completion:^(NSDictionary *value, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(value);
    }
  }];
}

- (void)startTimer:(NSString *)id
             title:(NSString *)title
              body:(NSString *)body
    durationMillis:(double)durationMillis
         precision:(NSString *)precision
    fallbackPolicy:(NSString *)fallbackPolicy
          dataJson:(NSString *)dataJson
     showCountdown:(BOOL)showCountdown
    countdownStyle:(NSString *)countdownStyle
            pinned:(BOOL)pinned
  pinnedDurationMs:(double)pinnedDurationMs
           resolve:(RCTPromiseResolveBlock)resolve
            reject:(RCTPromiseRejectBlock)reject
{
  NSError *parseError = nil;
  NSDictionary *userInfo = RNComraidData(dataJson, &parseError);
  if (parseError) {
    RNComraidReject(parseError, reject);
    return;
  }
  [RNComraidBridge() startTimerWithId:id
                                     title:title
                                      body:body
                            durationMillis:durationMillis
                        requestedPrecision:precision
                            fallbackPolicy:fallbackPolicy
                                  userInfo:userInfo
                             showCountdown:showCountdown
                            countdownStyle:countdownStyle
                                    pinned:pinned
                      pinnedDurationMillis:pinnedDurationMs
                                completion:^(NSDictionary *value, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(value);
    }
  }];
}

- (void)pauseTimer:(NSString *)id
           resolve:(RCTPromiseResolveBlock)resolve
            reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() pauseTimerWithId:id completion:^(NSDictionary *value, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(value);
    }
  }];
}

- (void)resumeTimer:(NSString *)id
            resolve:(RCTPromiseResolveBlock)resolve
             reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() resumeTimerWithId:id completion:^(NSDictionary *value, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(value);
    }
  }];
}

- (void)cancelTimer:(NSString *)id
            resolve:(RCTPromiseResolveBlock)resolve
             reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() cancelTimerWithId:id completion:^(NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(nil);
    }
  }];
}

- (void)timers:(RCTPromiseResolveBlock)resolve
        reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() timersWithCompletion:^(NSArray *value, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(value);
    }
  }];
}

- (void)cancel:(NSString *)id
       resolve:(RCTPromiseResolveBlock)resolve
        reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() cancelWithId:id completion:^(NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(nil);
    }
  }];
}

- (void)removeNotification:(NSString *)id
                   resolve:(RCTPromiseResolveBlock)resolve
                    reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() removeNotificationWithId:id completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)pendingSchedules:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() pendingSchedulesWithCompletion:^(NSArray *value, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(value);
    }
  }];
}

- (void)getToken:(RCTPromiseResolveBlock)resolve
          reject:(RCTPromiseRejectBlock)reject
{
  RNComraidEnsureEventEmitter();
  [RNComraidBridge() getTokenWithCompletion:^(NSString *token, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(token ?: @"");
    }
  }];
}

- (void)getInitialNotification:(RCTPromiseResolveBlock)resolve
                        reject:(RCTPromiseRejectBlock)reject
{
  RNComraidEnsureEventEmitter();
  [RNComraidBridge() getInitialNotificationWithCompletion:^(NSDictionary *value, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(value ?: (id)kCFNull);
    }
  }];
}

- (void)presentNotification:(NSString *)messageJson
                    resolve:(RCTPromiseResolveBlock)resolve
                     reject:(RCTPromiseRejectBlock)reject
{
  RNComraidEnsureEventEmitter();
  [RNComraidBridge() presentNotificationWithMessageJson:messageJson
                                                  completion:^(NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(nil);
    }
  }];
}

- (void)setBackgroundHandlerRegistered:(BOOL)registered
                               resolve:(RCTPromiseResolveBlock)resolve
                                reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() setBackgroundHandlerRegistered:registered
                                              completion:^(NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(nil);
    }
  }];
}

// The module instance whose JavaScript last reported its `onMessage` handlers.
static __weak RNComraid *RNComraidForegroundOwner;

- (void)setForegroundHandlerRegistered:(BOOL)registered
                               resolve:(RCTPromiseResolveBlock)resolve
                                reject:(RCTPromiseRejectBlock)reject
{
  @synchronized([RNComraid class]) {
    RNComraidForegroundOwner = self;
    [RNComraidBridge() setForegroundHandlerRegistered:registered completion:RNComraidVoidCompletion(resolve, reject)];
  }
}

#pragma mark - In-app messages (thin forwards to the iOS SDK's Objective-C bridge)

- (void)addTrigger:(NSString *)key
             value:(NSString *)value
           resolve:(RCTPromiseResolveBlock)resolve
            reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() addTriggerWithKey:key value:value completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)addTriggers:(NSString *)triggersJson
            resolve:(RCTPromiseResolveBlock)resolve
             reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() addTriggersWithJson:triggersJson completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)removeTrigger:(NSString *)key
              resolve:(RCTPromiseResolveBlock)resolve
               reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() removeTriggerWithKey:key completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)clearTriggers:(RCTPromiseResolveBlock)resolve
               reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() clearTriggersWithCompletion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)getTriggers:(RCTPromiseResolveBlock)resolve
             reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() getTriggersWithCompletion:^(NSDictionary *triggers, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(triggers ?: @{});
    }
  }];
}

- (void)setInAppMessagesPaused:(BOOL)paused
                       resolve:(RCTPromiseResolveBlock)resolve
                        reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() setInAppMessagesPaused:paused completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)isInAppMessagesPaused:(RCTPromiseResolveBlock)resolve
                       reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() isInAppMessagesPausedWithCompletion:^(BOOL paused, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(@(paused));
    }
  }];
}

- (void)optOutInApp:(RCTPromiseResolveBlock)resolve
             reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() optOutInAppWithCompletion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)optInInApp:(RCTPromiseResolveBlock)resolve
            reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() optInInAppWithCompletion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)setInAppMessagePresenterEnabled:(BOOL)enabled
                                resolve:(RCTPromiseResolveBlock)resolve
                                 reject:(RCTPromiseRejectBlock)reject
{
  RNComraidEnsureEventEmitter();
  [RNComraidBridge() setInAppMessagePresenterEnabled:enabled completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)inAppImpression:(NSString *)messageId
                resolve:(RCTPromiseResolveBlock)resolve
                 reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() inAppImpressionWithMessageId:messageId completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)inAppClicked:(NSString *)messageId
            buttonId:(NSString *)buttonId
             resolve:(RCTPromiseResolveBlock)resolve
              reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() inAppClickedWithMessageId:messageId buttonId:buttonId completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)inAppDismissed:(NSString *)messageId
               resolve:(RCTPromiseResolveBlock)resolve
                reject:(RCTPromiseRejectBlock)reject
{
  [RNComraidBridge() inAppDismissedWithMessageId:messageId completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)invalidate
{
  // The `onMessage` handlers go away with this JavaScript side. A new one may already have reported
  // its own, so only the last side to report is cleared.
  @synchronized([RNComraid class]) {
    if (RNComraidForegroundOwner == self) {
      RNComraidForegroundOwner = nil;
      [RNComraidBridge() setForegroundHandlerRegistered:NO completion:^(NSError *error) {}];
    }
  }
  // A JS presenter that outlives its React instance would receive every message and draw none.
  [RNComraidBridge() setInAppMessagePresenterEnabled:NO completion:^(NSError *error) {}];
}

- (void)addListener:(NSString *)eventName
{
  (void)eventName;
  RNComraidEnsureEventEmitter();
}

- (void)removeListeners:(double)count
{
  (void)count;
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  RNComraidEnsureEventEmitter();
  return std::make_shared<facebook::react::NativeComraidSpecJSI>(params);
}

@end
