// Another library that chains to ComRaid while ComRaid still holds it as the
// previous delegate. "direct": it took the notification center back, so ComRaid
// must not call it again. "indirect": something else holds the center, so
// ComRaid calls it once and stops when the call comes back. Two notifications
// each, to show the guard resets.
#import "RNComraidPushDelegate.h"

static int forwards = 0;
static int completions = 0;

@interface FakeContent : NSObject
@property(nonatomic, readonly) NSDictionary *userInfo;
@end
@implementation FakeContent
- (NSDictionary *)userInfo { return @{}; }
@end
@interface FakeRequest : NSObject
@property(nonatomic, readonly) FakeContent *content;
@end
@implementation FakeRequest
- (FakeContent *)content { return [FakeContent new]; }
@end
@interface FakeNotification : NSObject
@property(nonatomic, readonly) FakeRequest *request;
@end
@implementation FakeNotification
- (FakeRequest *)request { return [FakeRequest new]; }
@end

@interface FakeCenter : NSObject
@property(nonatomic, strong) id delegate;
@end
@implementation FakeCenter
@end

@interface ChainingDelegate : NSObject <UNUserNotificationCenterDelegate>
@end
@implementation ChainingDelegate
- (void)userNotificationCenter:(UNUserNotificationCenter *)center
       willPresentNotification:(UNNotification *)notification
         withCompletionHandler:(void (^)(UNNotificationPresentationOptions))completionHandler
{
  forwards++;
  [[RNComraidPushDelegate performSelector:@selector(shared)] userNotificationCenter:center
                                                           willPresentNotification:notification
                                                             withCompletionHandler:completionHandler];
}
- (void)userNotificationCenter:(UNUserNotificationCenter *)center
didReceiveNotificationResponse:(UNNotificationResponse *)response
         withCompletionHandler:(void (^)(void))completionHandler
{
  forwards++;
  [[RNComraidPushDelegate performSelector:@selector(shared)] userNotificationCenter:center
                                                    didReceiveNotificationResponse:response
                                                             withCompletionHandler:completionHandler];
}
@end

static void run(NSString *name, id centerDelegate, NSObject<UNUserNotificationCenterDelegate> *comraid)
{
  FakeCenter *fake = [FakeCenter new];
  fake.delegate = centerDelegate;
  UNUserNotificationCenter *center = (UNUserNotificationCenter *)fake;

  forwards = completions = 0;
  for (int i = 0; i < 2; i++) {
    [comraid userNotificationCenter:center
            willPresentNotification:(UNNotification *)[FakeNotification new]
              withCompletionHandler:^(UNNotificationPresentationOptions options) { completions++; }];
  }
  printf("%s willPresent forwards=%d completions=%d\n", name.UTF8String, forwards, completions);

  forwards = completions = 0;
  for (int i = 0; i < 2; i++) {
    [comraid userNotificationCenter:center
     didReceiveNotificationResponse:(UNNotificationResponse *)[NSObject new]
              withCompletionHandler:^{ completions++; }];
  }
  printf("%s didReceive forwards=%d completions=%d\n", name.UTF8String, forwards, completions);
}

int main(void)
{
  @autoreleasepool {
    ChainingDelegate *other = [ChainingDelegate new];
    NSObject<UNUserNotificationCenterDelegate> *comraid = [RNComraidPushDelegate performSelector:@selector(shared)];
    [comraid setValue:other forKey:@"_previousDelegate"];
    run(@"direct", other, comraid);
    run(@"indirect", comraid, comraid);
  }
  return 0;
}
