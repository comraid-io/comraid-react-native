#import "RNComraid.h"

@import ComRaid;
#import <React/RCTBridgeModule.h>
#import <React/RCTUtils.h>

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
    [[ComraidBridge shared] setEventEmitter:^(NSString *eventName, NSDictionary *payload) {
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
displayForegroundNotifications:(BOOL)displayForegroundNotifications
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
  [[ComraidBridge shared] configureWithAppId:appId
                                  apiBaseURL:base
                             apnsEnvironment:apnsEnvironment
                            storageSuiteName:suite
             displayForegroundNotifications:displayForegroundNotifications
                                  completion:^(NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(nil);
    }
  }];
}

- (void)getCapabilities:(RCTPromiseResolveBlock)resolve
                 reject:(RCTPromiseRejectBlock)reject
{
  [[ComraidBridge shared] capabilitiesWithCompletion:^(NSDictionary *value, NSError *error) {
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
  [[ComraidBridge shared] requestNotificationPermissionWithCompletion:^(BOOL granted, NSError *error) {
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
  [[ComraidBridge shared] registerWithCompletion:^(NSError *error) {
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
  [[ComraidBridge shared] loginWithExternalUserId:externalUserId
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
  [[ComraidBridge shared] logoutWithCompletion:^(NSError *error) {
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
  [[ComraidBridge shared] optInCompletion:^(NSError *error) {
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
  [[ComraidBridge shared] optOutWithCompletion:^(NSError *error) {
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
  [[ComraidBridge shared] setDevicePropertiesWithAppVersion:version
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
  [[ComraidBridge shared] setAttributes:attributes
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
  [[ComraidBridge shared] acknowledgeDeliveredWithDeliveryId:deliveryId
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
  [[ComraidBridge shared] acknowledgeOpenedWithDeliveryId:deliveryId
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
  [[ComraidBridge shared] flushAcksWithCompletion:^(NSError *error) {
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
  [[ComraidBridge shared] endActivityWithId:id completion:^(BOOL ok, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(@(ok));
    }
  }];
}

- (void)listActivities:(RCTPromiseResolveBlock)resolve
                reject:(RCTPromiseRejectBlock)reject
{
  [[ComraidBridge shared] listActivitiesWithCompletion:^(NSArray *value, NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(value ?: @[]);
    }
  }];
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
         resolve:(RCTPromiseResolveBlock)resolve
          reject:(RCTPromiseRejectBlock)reject
{
  NSError *parseError = nil;
  NSDictionary *userInfo = RNComraidData(dataJson, &parseError);
  if (parseError) {
    RNComraidReject(parseError, reject);
    return;
  }
  [[ComraidBridge shared] scheduleWithId:id
                                   title:title
                                    body:body
                         triggerAtMillis:triggerAtMillis
                      requestedPrecision:precision
                          fallbackPolicy:fallbackPolicy
                                userInfo:userInfo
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
  [[ComraidBridge shared] startTimerWithId:id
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
  [[ComraidBridge shared] pauseTimerWithId:id completion:^(NSDictionary *value, NSError *error) {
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
  [[ComraidBridge shared] resumeTimerWithId:id completion:^(NSDictionary *value, NSError *error) {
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
  [[ComraidBridge shared] cancelTimerWithId:id completion:^(NSError *error) {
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
  [[ComraidBridge shared] timersWithCompletion:^(NSArray *value, NSError *error) {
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
  [[ComraidBridge shared] cancelWithId:id completion:^(NSError *error) {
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
  [[ComraidBridge shared] removeNotificationWithId:id completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)pendingSchedules:(RCTPromiseResolveBlock)resolve
                  reject:(RCTPromiseRejectBlock)reject
{
  [[ComraidBridge shared] pendingSchedulesWithCompletion:^(NSArray *value, NSError *error) {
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
  [[ComraidBridge shared] getTokenWithCompletion:^(NSString *token, NSError *error) {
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
  [[ComraidBridge shared] getInitialNotificationWithCompletion:^(NSDictionary *value, NSError *error) {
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
  [[ComraidBridge shared] presentNotificationWithMessageJson:messageJson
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
  [[ComraidBridge shared] setBackgroundHandlerRegistered:registered
                                              completion:^(NSError *error) {
    if (error) {
      RNComraidReject(error, reject);
    } else {
      resolve(nil);
    }
  }];
}

#pragma mark - In-app messages (thin forwards to the iOS SDK's Objective-C bridge)

- (void)addTrigger:(NSString *)key
             value:(NSString *)value
           resolve:(RCTPromiseResolveBlock)resolve
            reject:(RCTPromiseRejectBlock)reject
{
  [[ComraidBridge shared] addTriggerWithKey:key value:value completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)addTriggers:(NSString *)triggersJson
            resolve:(RCTPromiseResolveBlock)resolve
             reject:(RCTPromiseRejectBlock)reject
{
  [[ComraidBridge shared] addTriggersWithJson:triggersJson completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)removeTrigger:(NSString *)key
              resolve:(RCTPromiseResolveBlock)resolve
               reject:(RCTPromiseRejectBlock)reject
{
  [[ComraidBridge shared] removeTriggerWithKey:key completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)clearTriggers:(RCTPromiseResolveBlock)resolve
               reject:(RCTPromiseRejectBlock)reject
{
  [[ComraidBridge shared] clearTriggersWithCompletion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)getTriggers:(RCTPromiseResolveBlock)resolve
             reject:(RCTPromiseRejectBlock)reject
{
  [[ComraidBridge shared] getTriggersWithCompletion:^(NSDictionary *triggers, NSError *error) {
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
  [[ComraidBridge shared] setInAppMessagesPaused:paused completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)isInAppMessagesPaused:(RCTPromiseResolveBlock)resolve
                       reject:(RCTPromiseRejectBlock)reject
{
  [[ComraidBridge shared] isInAppMessagesPausedWithCompletion:^(BOOL paused, NSError *error) {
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
  [[ComraidBridge shared] optOutInAppWithCompletion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)optInInApp:(RCTPromiseResolveBlock)resolve
            reject:(RCTPromiseRejectBlock)reject
{
  [[ComraidBridge shared] optInInAppWithCompletion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)setInAppMessagePresenterEnabled:(BOOL)enabled
                                resolve:(RCTPromiseResolveBlock)resolve
                                 reject:(RCTPromiseRejectBlock)reject
{
  RNComraidEnsureEventEmitter();
  [[ComraidBridge shared] setInAppMessagePresenterEnabled:enabled completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)inAppImpression:(NSString *)messageId
                resolve:(RCTPromiseResolveBlock)resolve
                 reject:(RCTPromiseRejectBlock)reject
{
  [[ComraidBridge shared] inAppImpressionWithMessageId:messageId completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)inAppClicked:(NSString *)messageId
            buttonId:(NSString *)buttonId
             resolve:(RCTPromiseResolveBlock)resolve
              reject:(RCTPromiseRejectBlock)reject
{
  [[ComraidBridge shared] inAppClickedWithMessageId:messageId buttonId:buttonId completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)inAppDismissed:(NSString *)messageId
               resolve:(RCTPromiseResolveBlock)resolve
                reject:(RCTPromiseRejectBlock)reject
{
  [[ComraidBridge shared] inAppDismissedWithMessageId:messageId completion:RNComraidVoidCompletion(resolve, reject)];
}

- (void)invalidate
{
  // A JS presenter that outlives its React instance would receive every message and draw none.
  [[ComraidBridge shared] setInAppMessagePresenterEnabled:NO completion:^(NSError *error) {}];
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
