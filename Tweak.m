#import <UIKit/UIKit.h>
#import <objc/runtime.h>

static BOOL shrunk = NO;
static UIView *barView = nil;
static CGRect origFrame;
static UIButton *homeBtn = nil;

static UIView *findTabBar(UIView *v) {
    if ([v isKindOfClass:NSClassFromString(@"UITabBar")]) return v;
    for (UIView *s in v.subviews) { UIView *r = findTabBar(s); if (r) return r; }
    return nil;
}
static void shrink(BOOL yes) {
    if (!barView || shrunk == yes) return;
    shrunk = yes;
    [UIView animateWithDuration:0.35 animations:^{
        if (yes) {
            barView.frame = CGRectMake(16, origFrame.origin.y, 56, origFrame.size.height);
            barView.alpha = 0.85;
        } else {
            barView.frame = origFrame;
            barView.alpha = 1.0;
        }
    }];
}
@interface DYTabHelper : NSObject @end
@implementation DYTabHelper
+ (void)setup {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 2*NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        UIWindow *w = UIApplication.sharedApplication.windows.firstObject;
        barView = findTabBar(w);
        if (!barView) { [self setup]; return; }
        origFrame = barView.frame;
        UITapGestureRecognizer *tap = [[UITapGestureRecognizer alloc] initWithTarget:self action:@selector(tapped)];
        [barView addGestureRecognizer:tap];
        // shrink on swipe up (next video) anywhere
        UISwipeGestureRecognizer *sw = [[UISwipeGestureRecognizer alloc] initWithTarget:self action:@selector(swiped)];
        sw.direction = UISwipeGestureRecognizerDirectionUp;
        [w addGestureRecognizer:sw];
    });
}
+ (void)tapped { if (shrunk) shrink(NO); }
+ (void)swiped { shrink(YES); }
@end
__attribute__((constructor)) static void init(void) { [DYTabHelper setup]; }
