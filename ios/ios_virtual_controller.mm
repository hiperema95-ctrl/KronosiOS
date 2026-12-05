// Clean-room Sonic '06 Action-Gauge Virtual Controller for MarathonRecomp iOS
// Ultra-low-latency direct multi-touch implementation:
// - Direct UITouch tracking across ALL controls (zero UIButton event delay, expanded hit padding, seamless ABXY thumb-sliding)
// - Zero-IPC pre-prepared UIImpactFeedbackGenerator for instant button/D-Pad haptics + async CoreHaptics for Xbox rumble
// - Zero-lag CATransaction visual updates (eliminates CoreAnimation 250ms implicit fade on D-Pad & 80ms press lag on buttons)
// - Dynamic Sonic '06 character theming (Sonic Cobalt Blue/White, Shadow Crimson/Black, Silver White/Cyan)
// - Snappy responsive Left Stick (shorter throw, instant directional engagement, clean radial deadzone & boost curve)
// - Agile Right Camera Swipe Zone & automatic input reset on app suspend / physical controller attach

#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <QuartzCore/QuartzCore.h>
#import <CoreImage/CoreImage.h>
#import <CoreHaptics/CoreHaptics.h>
#import <GameController/GameController.h>
#import <AVFoundation/AVFoundation.h>
#import <objc/runtime.h>
#include <ios_virtual_controller.h>
#include <ios_p2_server.h>

#include <atomic>
#include <cmath>
#include <time.h>

static std::atomic<uint32_t> g_buttons{0};
static std::atomic<uint8_t> g_lt{0};
static std::atomic<uint8_t> g_rt{0};
static std::atomic<int16_t> g_lx{0};
static std::atomic<int16_t> g_ly{0};
static std::atomic<int16_t> g_rx{0};
static std::atomic<int16_t> g_ry{0};
static std::atomic<int> g_currentTheme{MARATHON_THEME_SONIC};
static std::atomic<float> g_fpsAnchorWinX{24.0f};
static std::atomic<float> g_fpsAnchorWinY{18.0f};
static std::atomic<bool> g_hasPhysicalController{false};
static std::atomic<uint64_t> g_lastTapHapticMs{0};

static inline uint64_t TouchMonotonicNowMs() {
    struct timespec ts{};
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return static_cast<uint64_t>(ts.tv_sec) * 1000ULL + static_cast<uint64_t>(ts.tv_nsec) / 1000000ULL;
}

// Standard XAMINPUT_GAMEPAD_* bitmask constants (matching MarathonRecomp/hid)
static constexpr uint32_t kBtnDPadUp    = 0x0001;
static constexpr uint32_t kBtnDPadDown  = 0x0002;
static constexpr uint32_t kBtnDPadLeft  = 0x0004;
static constexpr uint32_t kBtnDPadRight = 0x0008;
static constexpr uint32_t kBtnStart     = 0x0010;
static constexpr uint32_t kBtnBack      = 0x0020;
static constexpr uint32_t kBtnLB        = 0x0100;
static constexpr uint32_t kBtnRB        = 0x0200;
static constexpr uint32_t kBtnA         = 0x1000;
static constexpr uint32_t kBtnB         = 0x2000;
static constexpr uint32_t kBtnX         = 0x4000;
static constexpr uint32_t kBtnY         = 0x8000;

static constexpr NSInteger kTagLT = -1;
static constexpr NSInteger kTagRT = -2;

static constexpr NSInteger kQuickPillOpacity    = 1;
static constexpr NSInteger kQuickPillHaptics    = 2;
static constexpr NSInteger kQuickPillAutoFade   = 3;
static constexpr NSInteger kQuickPillTVMode     = 4;
static constexpr NSInteger kQuickPillAudio      = 5;
static constexpr NSInteger kQuickPillTwoPlayers = 6;

static constexpr NSTimeInterval kP2ConnectedPillAutoHideSeconds = 4.5;

static NSString *const kPrefOverlayOpacity  = @"MarathonIOS_OverlayOpacity";
static NSString *const kPrefHapticsEnabled  = @"MarathonIOS_HapticsOn";
static NSString *const kPrefAutoFadeSeconds = @"MarathonIOS_AutoFadeSeconds";
static NSString *const kPrefTVAudioMode     = @"MarathonIOS_TVAudioMode";
static NSString *const kMarathonExternalDisplayChangedNotification = @"MarathonIOSExternalDisplayChanged";

static constexpr int kMaxTrackedTouches = 10;

enum TouchRole : int {
    kRoleNone = 0,
    kRoleLeftStick,
    kRoleRightCamera,
    kRoleDPad,
    kRoleABXY,
    kRoleButton,
    kRoleGearMenu,
    kRoleQuickBar,
    kRoleAudioDropdown,
    kRoleP2Pill,
    kRoleP2Modal
};

static BOOL MarathonIOSUseItalianLabels() {
    static BOOL s_isItalian = NO;
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        NSString *lang = [NSLocale preferredLanguages].firstObject ?: @"en";
        s_isItalian = [lang.lowercaseString hasPrefix:@"it"];
    });
    return s_isItalian;
}

static void GetPaletteForTheme(int theme,
                               UIColor **outPrimary,
                               UIColor **outSecondary,
                               UIColor **outFill,
                               UIColor **outKnobFill,
                               UIColor **outLabel,
                               UIColor **outPressedFill) {
    switch (theme) {
        case MARATHON_THEME_SHADOW:
            // Shadow the Hedgehog: Chaos Crimson Red & Obsidian Jet Black
            *outPrimary     = [UIColor colorWithRed:0.92 green:0.11 blue:0.18 alpha:1.0];
            *outSecondary   = [UIColor colorWithRed:1.00 green:0.78 blue:0.24 alpha:0.92];
            *outFill        = [UIColor colorWithRed:0.05 green:0.04 blue:0.05 alpha:0.74];
            *outKnobFill    = [UIColor colorWithRed:0.14 green:0.03 blue:0.05 alpha:0.94];
            *outLabel       = [UIColor colorWithRed:1.00 green:0.94 blue:0.94 alpha:1.0];
            *outPressedFill = [UIColor colorWithRed:0.86 green:0.10 blue:0.16 alpha:0.68];
            break;
        case MARATHON_THEME_SILVER:
            // Silver the Hedgehog: Psychokinetic Pure White & Bright Azure/Cyan
            *outPrimary     = [UIColor colorWithRed:0.24 green:0.86 blue:1.00 alpha:1.0];
            *outSecondary   = [UIColor colorWithRed:0.96 green:0.99 blue:1.00 alpha:0.98];
            *outFill        = [UIColor colorWithRed:0.09 green:0.22 blue:0.30 alpha:0.56];
            *outKnobFill    = [UIColor colorWithRed:0.92 green:0.98 blue:1.00 alpha:0.90];
            *outLabel       = [UIColor colorWithRed:0.98 green:1.00 blue:1.00 alpha:1.0];
            *outPressedFill = [UIColor colorWithRed:0.32 green:0.90 blue:1.00 alpha:0.64];
            break;
        case MARATHON_THEME_SONIC:
        default:
            // Sonic the Hedgehog: Electric Cobalt Blue & Crisp Pure White
            *outPrimary     = [UIColor colorWithRed:0.10 green:0.48 blue:1.00 alpha:1.0];
            *outSecondary   = [UIColor colorWithRed:0.96 green:0.98 blue:1.00 alpha:0.98];
            *outFill        = [UIColor colorWithRed:0.04 green:0.11 blue:0.26 alpha:0.64];
            *outKnobFill    = [UIColor colorWithRed:0.12 green:0.46 blue:0.98 alpha:0.92];
            *outLabel       = [UIColor colorWithRed:1.00 green:1.00 blue:1.00 alpha:1.0];
            *outPressedFill = [UIColor colorWithRed:0.16 green:0.58 blue:1.00 alpha:0.68];
            break;
    }
}

// ============================================================================
// Sonic '06 Action-Gauge Concentric Analog Stick View
// ============================================================================
@interface Sonic06StickView : UIView
@property (nonatomic, strong) CAShapeLayer *outerRingLayer;
@property (nonatomic, strong) CAShapeLayer *actionArcLayer;
@property (nonatomic, strong) CAShapeLayer *notchesLayer;
@property (nonatomic, strong) UIView *knobView;
@property (nonatomic, strong) CAShapeLayer *knobCoreRing;
@property (nonatomic, assign) CGPoint normalizedVector;
- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary fill:(UIColor *)fill knobFill:(UIColor *)knobFill;
- (void)setStickVectorX:(CGFloat)nx y:(CGFloat)ny animated:(BOOL)animated;
@end

@implementation Sonic06StickView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.userInteractionEnabled = NO;
        self.backgroundColor = [UIColor clearColor];

        _outerRingLayer = [CAShapeLayer layer];
        _outerRingLayer.lineWidth = 2.2;
        [self.layer addSublayer:_outerRingLayer];

        _actionArcLayer = [CAShapeLayer layer];
        _actionArcLayer.fillColor = [UIColor clearColor].CGColor;
        _actionArcLayer.lineWidth = 3.2;
        _actionArcLayer.lineCap = kCALineCapRound;
        [self.layer addSublayer:_actionArcLayer];

        _notchesLayer = [CAShapeLayer layer];
        _notchesLayer.fillColor = [UIColor clearColor].CGColor;
        _notchesLayer.lineWidth = 1.6;
        _notchesLayer.lineCap = kCALineCapRound;
        [self.layer addSublayer:_notchesLayer];

        _knobView = [[UIView alloc] initWithFrame:CGRectMake(0, 0, 52, 52)];
        _knobView.userInteractionEnabled = NO;
        _knobView.layer.borderWidth = 2.2;
        _knobView.layer.shadowRadius = 8.0;
        _knobView.layer.shadowOpacity = 0.55;
        _knobView.layer.shadowOffset = CGSizeZero;
        [self addSubview:_knobView];

        _knobCoreRing = [CAShapeLayer layer];
        _knobCoreRing.fillColor = [UIColor clearColor].CGColor;
        _knobCoreRing.lineWidth = 1.5;
        [_knobView.layer addSublayer:_knobCoreRing];
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    CGFloat w = self.bounds.size.width;
    CGFloat h = self.bounds.size.height;
    CGFloat r = MIN(w, h) * 0.5 - 3.0;
    CGPoint c = CGPointMake(w * 0.5, h * 0.5);

    self.outerRingLayer.frame = self.bounds;
    self.outerRingLayer.path = [UIBezierPath bezierPathWithArcCenter:c radius:r startAngle:0 endAngle:M_PI * 2.0 clockwise:YES].CGPath;

    UIBezierPath *arcPath = [UIBezierPath bezierPath];
    [arcPath addArcWithCenter:c radius:(r - 6.0) startAngle:(-M_PI * 0.78) endAngle:(-M_PI * 0.22) clockwise:YES];
    [arcPath moveToPoint:CGPointMake(c.x + (r - 6.0) * cos(M_PI * 0.22), c.y + (r - 6.0) * sin(M_PI * 0.22))];
    [arcPath addArcWithCenter:c radius:(r - 6.0) startAngle:(M_PI * 0.22) endAngle:(M_PI * 0.78) clockwise:YES];
    self.actionArcLayer.frame = self.bounds;
    self.actionArcLayer.path = arcPath.CGPath;

    UIBezierPath *notches = [UIBezierPath bezierPath];
    CGFloat innerR = r - 13.0;
    CGFloat outerR = r - 5.0;
    for (int i = 0; i < 4; ++i) {
        CGFloat ang = i * (M_PI * 0.5);
        [notches moveToPoint:CGPointMake(c.x + cos(ang) * innerR, c.y + sin(ang) * innerR)];
        [notches addLineToPoint:CGPointMake(c.x + cos(ang) * outerR, c.y + sin(ang) * outerR)];
    }
    self.notchesLayer.frame = self.bounds;
    self.notchesLayer.path = notches.CGPath;

    CGFloat knobDim = MIN(w, h) * 0.42;
    self.knobView.bounds = CGRectMake(0, 0, knobDim, knobDim);
    self.knobView.layer.cornerRadius = knobDim * 0.5;
    self.knobView.layer.shadowPath = [UIBezierPath bezierPathWithOvalInRect:self.knobView.bounds].CGPath;
    self.knobCoreRing.frame = self.knobView.bounds;
    self.knobCoreRing.path = [UIBezierPath bezierPathWithOvalInRect:CGRectInset(self.knobView.bounds, 6.0, 6.0)].CGPath;

    [self setStickVectorX:self.normalizedVector.x y:self.normalizedVector.y animated:NO];
}

- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary fill:(UIColor *)fill knobFill:(UIColor *)knobFill {
    self.outerRingLayer.strokeColor = [primary colorWithAlphaComponent:0.90].CGColor;
    self.outerRingLayer.fillColor = fill.CGColor;
    self.actionArcLayer.strokeColor = [secondary colorWithAlphaComponent:0.88].CGColor;
    self.notchesLayer.strokeColor = [secondary colorWithAlphaComponent:0.55].CGColor;
    self.knobView.backgroundColor = knobFill;
    self.knobView.layer.borderColor = secondary.CGColor;
    self.knobView.layer.shadowColor = primary.CGColor;
    self.knobCoreRing.strokeColor = [primary colorWithAlphaComponent:0.85].CGColor;
}

- (void)setStickVectorX:(CGFloat)nx y:(CGFloat)ny animated:(BOOL)animated {
    self.normalizedVector = CGPointMake(nx, ny);
    CGFloat w = self.bounds.size.width;
    CGFloat h = self.bounds.size.height;
    CGFloat travel = MIN(w, h) * 0.31;
    CGPoint target = CGPointMake(w * 0.5 + nx * travel, h * 0.5 - ny * travel);
    if (animated) {
        [UIView animateWithDuration:0.09 delay:0 options:(UIViewAnimationOptionBeginFromCurrentState | UIViewAnimationOptionCurveEaseOut) animations:^{
            self.knobView.center = target;
        } completion:nil];
    } else {
        [CATransaction begin];
        [CATransaction setDisableActions:YES];
        self.knobView.center = target;
        [CATransaction commit];
    }
}

@end

// ============================================================================
// Sonic '06 8-Way Chamfered D-Pad Visual View (driven by direct multi-touch)
// ============================================================================
@interface Sonic06DPadView : UIView
@property (nonatomic, strong) CAShapeLayer *crossLayer;
@property (nonatomic, strong) CAShapeLayer *upHighlight;
@property (nonatomic, strong) CAShapeLayer *downHighlight;
@property (nonatomic, strong) CAShapeLayer *leftHighlight;
@property (nonatomic, strong) CAShapeLayer *rightHighlight;
@property (nonatomic, assign) uint32_t activeMask;
- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary fill:(UIColor *)fill;
- (uint32_t)directionMaskForLocalPoint:(CGPoint)pt;
- (void)setVisualMask:(uint32_t)mask;
@end

@implementation Sonic06DPadView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.userInteractionEnabled = NO;
        self.backgroundColor = [UIColor clearColor];

        _crossLayer = [CAShapeLayer layer];
        _crossLayer.lineWidth = 1.8;
        _crossLayer.lineJoin = kCALineJoinRound;
        [self.layer addSublayer:_crossLayer];

        _upHighlight    = [CAShapeLayer layer];
        _downHighlight  = [CAShapeLayer layer];
        _leftHighlight  = [CAShapeLayer layer];
        _rightHighlight = [CAShapeLayer layer];
        for (CAShapeLayer *hl in @[_upHighlight, _downHighlight, _leftHighlight, _rightHighlight]) {
            hl.opacity = 0.0f;
            [self.layer addSublayer:hl];
        }
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    CGFloat w = self.bounds.size.width;
    CGFloat h = self.bounds.size.height;
    CGFloat arm = w * 0.34;
    CGFloat lo = (w - arm) * 0.5;
    CGFloat hi = lo + arm;

    UIBezierPath *cross = [UIBezierPath bezierPath];
    [cross moveToPoint:CGPointMake(lo, 2)];
    [cross addLineToPoint:CGPointMake(hi, 2)];
    [cross addLineToPoint:CGPointMake(hi, lo)];
    [cross addLineToPoint:CGPointMake(w - 2, lo)];
    [cross addLineToPoint:CGPointMake(w - 2, hi)];
    [cross addLineToPoint:CGPointMake(hi, hi)];
    [cross addLineToPoint:CGPointMake(hi, h - 2)];
    [cross addLineToPoint:CGPointMake(lo, h - 2)];
    [cross addLineToPoint:CGPointMake(lo, hi)];
    [cross addLineToPoint:CGPointMake(2, hi)];
    [cross addLineToPoint:CGPointMake(2, lo)];
    [cross addLineToPoint:CGPointMake(lo, lo)];
    [cross closePath];

    self.crossLayer.frame = self.bounds;
    self.crossLayer.path = cross.CGPath;

    CGFloat pad = 4.0;
    self.upHighlight.frame    = self.bounds;
    self.upHighlight.path     = [UIBezierPath bezierPathWithRoundedRect:CGRectMake(lo + pad, pad, arm - pad * 2, lo - pad) cornerRadius:4].CGPath;
    self.downHighlight.frame  = self.bounds;
    self.downHighlight.path   = [UIBezierPath bezierPathWithRoundedRect:CGRectMake(lo + pad, hi, arm - pad * 2, (h - hi) - pad) cornerRadius:4].CGPath;
    self.leftHighlight.frame  = self.bounds;
    self.leftHighlight.path   = [UIBezierPath bezierPathWithRoundedRect:CGRectMake(pad, lo + pad, lo - pad, arm - pad * 2) cornerRadius:4].CGPath;
    self.rightHighlight.frame = self.bounds;
    self.rightHighlight.path  = [UIBezierPath bezierPathWithRoundedRect:CGRectMake(hi, lo + pad, (w - hi) - pad, arm - pad * 2) cornerRadius:4].CGPath;
}

- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary fill:(UIColor *)fill {
    self.crossLayer.strokeColor = [primary colorWithAlphaComponent:0.90].CGColor;
    self.crossLayer.fillColor = fill.CGColor;
    CGColorRef hlColor = [secondary colorWithAlphaComponent:0.80].CGColor;
    self.upHighlight.fillColor    = hlColor;
    self.downHighlight.fillColor  = hlColor;
    self.leftHighlight.fillColor  = hlColor;
    self.rightHighlight.fillColor = hlColor;
}

- (uint32_t)directionMaskForLocalPoint:(CGPoint)pt {
    CGFloat cx = self.bounds.size.width * 0.5;
    CGFloat cy = self.bounds.size.height * 0.5;
    CGFloat dx = pt.x - cx;
    CGFloat dy = pt.y - cy;
    CGFloat deadzone = MIN(cx, cy) * 0.13;
    uint32_t mask = 0;
    if (std::hypot(dx, dy) >= deadzone) {
        CGFloat angle = std::atan2(dy, dx);
        if (dx > deadzone * 0.5 && std::fabs(angle) < M_PI * 0.375) mask |= kBtnDPadRight;
        if (dx < -deadzone * 0.5 && std::fabs(angle) > M_PI * 0.625) mask |= kBtnDPadLeft;
        if (dy < -deadzone * 0.5 && angle > -M_PI * 0.875 && angle < -M_PI * 0.125) mask |= kBtnDPadUp;
        if (dy > deadzone * 0.5 && angle > M_PI * 0.125 && angle < M_PI * 0.875) mask |= kBtnDPadDown;
    }
    return mask;
}

- (void)setVisualMask:(uint32_t)mask {
    if (_activeMask == mask) return;
    _activeMask = mask;
    // Disable implicit 250ms CoreAnimation fade so D-Pad highlights snap instantaneously
    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    self.upHighlight.opacity    = (mask & kBtnDPadUp)    ? 1.0f : 0.0f;
    self.downHighlight.opacity  = (mask & kBtnDPadDown)  ? 1.0f : 0.0f;
    self.leftHighlight.opacity  = (mask & kBtnDPadLeft)  ? 1.0f : 0.0f;
    self.rightHighlight.opacity = (mask & kBtnDPadRight) ? 1.0f : 0.0f;
    [CATransaction commit];
}

@end

// ============================================================================
// Sonic '06 Bevel Glass Pad Button (visual-only UIView driven by direct multi-touch)
// ============================================================================
@interface Sonic06PadButton : UIView
@property (nonatomic, assign) NSInteger padTag;
@property (nonatomic, strong) UILabel *titleLabel;
@property (nonatomic, strong) UIColor *xboxDotColor;
@property (nonatomic, strong) UIColor *normalFillColor;
@property (nonatomic, strong) UIColor *pressedFillColor;
@property (nonatomic, strong) CAShapeLayer *innerRingLayer;
@property (nonatomic, strong) CAShapeLayer *accentDotLayer;
@property (nonatomic, assign) BOOL isPillStyle;
@property (nonatomic, assign) BOOL isABXY;
@property (nonatomic, assign) BOOL pressedState;
- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary fill:(UIColor *)fill pressedFill:(UIColor *)pressedFill labelColor:(UIColor *)labelColor;
- (void)setPressedVisual:(BOOL)pressed;
@end

@implementation Sonic06PadButton

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.userInteractionEnabled = NO;
        self.layer.borderWidth = 2.0;
        self.layer.shadowRadius = 7.0;
        self.layer.shadowOpacity = 0.42;
        self.layer.shadowOffset = CGSizeZero;

        _innerRingLayer = [CAShapeLayer layer];
        _innerRingLayer.fillColor = [UIColor clearColor].CGColor;
        _innerRingLayer.lineWidth = 1.0;
        [self.layer addSublayer:_innerRingLayer];

        _accentDotLayer = [CAShapeLayer layer];
        [self.layer addSublayer:_accentDotLayer];

        _titleLabel = [[UILabel alloc] initWithFrame:CGRectZero];
        _titleLabel.textAlignment = NSTextAlignmentCenter;
        _titleLabel.userInteractionEnabled = NO;
        [self addSubview:_titleLabel];
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    CGFloat corner = self.isPillStyle ? (self.bounds.size.height * 0.45) : (self.bounds.size.height * 0.5);
    self.layer.cornerRadius = corner;
    self.layer.shadowPath = [UIBezierPath bezierPathWithRoundedRect:self.bounds cornerRadius:corner].CGPath;

    self.titleLabel.frame = self.bounds;
    self.innerRingLayer.frame = self.bounds;
    CGRect inset = CGRectInset(self.bounds, 4.5, 4.5);
    self.innerRingLayer.path = [UIBezierPath bezierPathWithRoundedRect:inset cornerRadius:MAX(2.0, corner - 4.0)].CGPath;

    if (self.xboxDotColor) {
        CGFloat dotR = MAX(3.2, self.bounds.size.height * 0.054);
        CGRect dotRect = CGRectMake(self.bounds.size.width * 0.5 - dotR, self.bounds.size.height - dotR * 3.1, dotR * 2, dotR * 2);
        self.accentDotLayer.frame = self.bounds;
        self.accentDotLayer.path = [UIBezierPath bezierPathWithOvalInRect:dotRect].CGPath;
        self.accentDotLayer.fillColor = self.xboxDotColor.CGColor;
        self.accentDotLayer.hidden = NO;
    } else {
        self.accentDotLayer.hidden = YES;
    }
}

- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary fill:(UIColor *)fill pressedFill:(UIColor *)pressedFill labelColor:(UIColor *)labelColor {
    self.normalFillColor = fill;
    self.pressedFillColor = pressedFill;
    self.backgroundColor = self.pressedState ? pressedFill : fill;
    self.layer.borderColor = [primary colorWithAlphaComponent:0.92].CGColor;
    self.layer.shadowColor = primary.CGColor;
    self.innerRingLayer.strokeColor = [secondary colorWithAlphaComponent:0.42].CGColor;
    self.titleLabel.textColor = labelColor;
}

- (void)setPressedVisual:(BOOL)pressed {
    if (_pressedState == pressed) return;
    _pressedState = pressed;
    if (pressed) {
        // Instant zero-latency press response
        [CATransaction begin];
        [CATransaction setDisableActions:YES];
        self.backgroundColor = self.pressedFillColor ?: self.normalFillColor;
        self.transform = CGAffineTransformMakeScale(0.91, 0.91);
        [CATransaction commit];
    } else {
        self.backgroundColor = self.normalFillColor;
        [UIView animateWithDuration:0.055 delay:0 options:UIViewAnimationOptionBeginFromCurrentState animations:^{
            self.transform = CGAffineTransformIdentity;
        } completion:nil];
    }
}

@end

// ============================================================================
// Sonic '06 Clockwork Gear Multifunction Button (AppIcon-inspired)
// Outer 12-tooth bevelled gear rotates smoothly when toggling the Quick-HUD drawer;
// Inner minimalist neon emblem stays upright and adapts live to Sonic / Shadow / Silver!
// ============================================================================
@interface Sonic06GearRingView : UIView
@property (nonatomic, assign) int theme;
@property (nonatomic, assign) BOOL drawerOpen;
@property (nonatomic, assign) BOOL pressedState;
@end

@implementation Sonic06GearRingView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.userInteractionEnabled = NO;
        self.backgroundColor = [UIColor clearColor];
        self.opaque = NO;
        self.contentMode = UIViewContentModeRedraw;
    }
    return self;
}

- (void)drawRect:(CGRect)rect {
    CGContextRef ctx = UIGraphicsGetCurrentContext();
    if (!ctx) return;

    CGFloat w = rect.size.width;
    CGFloat h = rect.size.height;
    CGPoint c = CGPointMake(w * 0.5, h * 0.5);
    CGFloat R = MIN(w, h) * 0.5 - 2.0;
    if (R < 8.0) return;

    UIColor *primary = nil, *secondary = nil, *fill = nil, *knobFill = nil, *label = nil, *pressedFill = nil;
    GetPaletteForTheme(self.theme, &primary, &secondary, &fill, &knobFill, &label, &pressedFill);

    // Metallic rim accent inspired by AppIcon.jpg's clockwork ring, fused with active character palette
    UIColor *gearRimLight = nil;
    UIColor *gearRimDark  = nil;
    UIColor *dialBg       = nil;
    switch (self.theme) {
        case MARATHON_THEME_SHADOW:
            gearRimLight = [UIColor colorWithRed:1.00 green:0.76 blue:0.32 alpha:0.96];
            gearRimDark  = [UIColor colorWithRed:0.78 green:0.12 blue:0.18 alpha:0.94];
            dialBg       = [UIColor colorWithRed:0.06 green:0.03 blue:0.05 alpha:0.88];
            break;
        case MARATHON_THEME_SILVER:
            gearRimLight = [UIColor colorWithRed:0.94 green:0.99 blue:1.00 alpha:0.96];
            gearRimDark  = [UIColor colorWithRed:0.20 green:0.76 blue:0.96 alpha:0.92];
            dialBg       = [UIColor colorWithRed:0.06 green:0.16 blue:0.22 alpha:0.86];
            break;
        case MARATHON_THEME_SONIC:
        default:
            gearRimLight = [UIColor colorWithRed:0.98 green:0.86 blue:0.46 alpha:0.95];
            gearRimDark  = [UIColor colorWithRed:0.14 green:0.50 blue:0.98 alpha:0.94];
            dialBg       = [UIColor colorWithRed:0.04 green:0.09 blue:0.21 alpha:0.88];
            break;
    }

    // 1. Build 12-tooth bevelled trapezoid clockwork cogwheel path
    const int kTeeth = 12;
    const CGFloat rOuter = R * 0.98;
    const CGFloat rRoot  = R * 0.81;
    const CGFloat step   = (M_PI * 2.0) / static_cast<CGFloat>(kTeeth);

    UIBezierPath *gearPath = [UIBezierPath bezierPath];
    for (int i = 0; i < kTeeth; ++i) {
        CGFloat baseA = i * step - M_PI * 0.5;
        CGFloat a0 = baseA - step * 0.25; // root left
        CGFloat a1 = baseA - step * 0.14; // tip left
        CGFloat a2 = baseA + step * 0.14; // tip right
        CGFloat a3 = baseA + step * 0.25; // root right

        CGPoint p0 = CGPointMake(c.x + std::cos(a0) * rRoot,  c.y + std::sin(a0) * rRoot);
        CGPoint p1 = CGPointMake(c.x + std::cos(a1) * rOuter, c.y + std::sin(a1) * rOuter);
        CGPoint p2 = CGPointMake(c.x + std::cos(a2) * rOuter, c.y + std::sin(a2) * rOuter);
        CGPoint p3 = CGPointMake(c.x + std::cos(a3) * rRoot,  c.y + std::sin(a3) * rRoot);

        if (i == 0) {
            [gearPath moveToPoint:p0];
        } else {
            [gearPath addLineToPoint:p0];
        }
        [gearPath addLineToPoint:p1];
        [gearPath addLineToPoint:p2];
        [gearPath addLineToPoint:p3];
    }
    [gearPath closePath];

    // Outer subtle aura glow when drawer is open or pressed
    CGContextSaveGState(ctx);
    CGFloat glowAlpha = self.drawerOpen ? 0.85 : (self.pressedState ? 0.95 : 0.45);
    CGContextSetShadowWithColor(ctx, CGSizeZero, self.drawerOpen ? 7.0 : 4.0, [primary colorWithAlphaComponent:glowAlpha].CGColor);
    [gearPath addClip];

    CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
    NSArray *gradColors = @[
        (id)[gearRimLight colorWithAlphaComponent:self.drawerOpen ? 1.0 : 0.88].CGColor,
        (id)[gearRimDark colorWithAlphaComponent:0.92].CGColor
    ];
    CGFloat locs[2] = { 0.0, 1.0 };
    CGGradientRef grad = CGGradientCreateWithColors(cs, (__bridge CFArrayRef)gradColors, locs);
    CGContextDrawLinearGradient(ctx, grad,
                                CGPointMake(c.x - R, c.y - R),
                                CGPointMake(c.x + R, c.y + R), 0);
    CGGradientRelease(grad);
    CGColorSpaceRelease(cs);
    CGContextRestoreGState(ctx);

    // Crisp outer cog outline
    [[gearRimLight colorWithAlphaComponent:0.85] setStroke];
    gearPath.lineWidth = 1.1;
    gearPath.lineJoinStyle = kCGLineJoinRound;
    [gearPath stroke];

    // 2. Inner dark clockwork dial face
    CGFloat rDial = R * 0.72;
    UIBezierPath *dialPath = [UIBezierPath bezierPathWithArcCenter:c radius:rDial startAngle:0 endAngle:M_PI * 2.0 clockwise:YES];
    [(self.pressedState ? pressedFill : dialBg) setFill];
    [dialPath fill];

    // Inner bevel ring
    [[primary colorWithAlphaComponent:self.drawerOpen ? 0.95 : 0.70] setStroke];
    dialPath.lineWidth = 1.4;
    [dialPath stroke];

    // 3. 12 subtle clock-dial tick marks (cardinals slightly longer, matching AppIcon.jpg)
    for (int i = 0; i < 12; ++i) {
        CGFloat a = i * (M_PI / 6.0) - M_PI * 0.5;
        BOOL isCardinal = (i % 3 == 0);
        CGFloat tOuter = rDial - 2.0;
        CGFloat tInner = rDial - (isCardinal ? 5.2 : 3.6);
        UIBezierPath *tick = [UIBezierPath bezierPath];
        [tick moveToPoint:CGPointMake(c.x + std::cos(a) * tInner, c.y + std::sin(a) * tInner)];
        [tick addLineToPoint:CGPointMake(c.x + std::cos(a) * tOuter, c.y + std::sin(a) * tOuter)];
        [(isCardinal ? [gearRimLight colorWithAlphaComponent:0.85] : [secondary colorWithAlphaComponent:0.45]) setStroke];
        tick.lineWidth = isCardinal ? 1.3 : 0.85;
        tick.lineCapStyle = kCGLineCapRound;
        [tick stroke];
    }
}

@end

@interface Sonic06CharacterEmblemView : UIView
@property (nonatomic, assign) int theme;
@property (nonatomic, assign) BOOL highlighted;
@end

@implementation Sonic06CharacterEmblemView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.userInteractionEnabled = NO;
        self.backgroundColor = [UIColor clearColor];
        self.opaque = NO;
        self.contentMode = UIViewContentModeRedraw;
    }
    return self;
}

- (void)drawRect:(CGRect)rect {
    CGContextRef ctx = UIGraphicsGetCurrentContext();
    if (!ctx) return;

    CGFloat w = rect.size.width;
    CGFloat h = rect.size.height;
    CGPoint c = CGPointMake(w * 0.5, h * 0.5);
    CGFloat u = MIN(w, h) * 0.285; // Normalized emblem scale inside clock dial
    if (u < 4.0) return;

    auto P = [&](CGFloat x, CGFloat y) -> CGPoint {
        return CGPointMake(c.x + x * u, c.y + y * u);
    };

    CGContextSaveGState(ctx);
    CGContextSetLineCap(ctx, kCGLineCapRound);
    CGContextSetLineJoin(ctx, kCGLineJoinRound);

    if (self.theme == MARATHON_THEME_SHADOW) {
        // Shadow the Hedgehog: Minimalist glowing crimson/amber upturned quills + sharp ear (AppIcon right motif)
        UIColor *glowColor   = [UIColor colorWithRed:1.00 green:0.14 blue:0.20 alpha:1.0];
        UIColor *strokeColor = [UIColor colorWithRed:1.00 green:0.30 blue:0.24 alpha:1.0];
        UIColor *accentColor = [UIColor colorWithRed:1.00 green:0.78 blue:0.28 alpha:0.96];

        CGContextSetShadowWithColor(ctx, CGSizeZero, self.highlighted ? 6.5 : 4.0, glowColor.CGColor);

        UIBezierPath *quills = [UIBezierPath bezierPath];
        // Upper crest sweeping into sharp ear + upturned top quill
        [quills moveToPoint:P(-0.78, -0.58)];
        [quills addQuadCurveToPoint:P(0.18, -0.82) controlPoint:P(-0.22, -0.88)];
        // Sharp ear peak
        [quills addLineToPoint:P(0.42, -0.96)];
        [quills addLineToPoint:P(0.46, -0.56)];
        // Top upturned quill
        [quills addQuadCurveToPoint:P(0.96, -0.44) controlPoint:P(0.76, -0.64)];
        [quills addQuadCurveToPoint:P(0.48, -0.10) controlPoint:P(0.76, -0.14)];
        // Middle upturned quill
        [quills addQuadCurveToPoint:P(0.92, 0.14) controlPoint:P(0.78, -0.02)];
        [quills addQuadCurveToPoint:P(0.36, 0.34) controlPoint:P(0.70, 0.32)];
        // Lower upturned quill
        [quills addQuadCurveToPoint:P(0.68, 0.68) controlPoint:P(0.58, 0.52)];
        [quills addQuadCurveToPoint:P(-0.08, 0.62) controlPoint:P(0.30, 0.78)];
        // Inner cheek curve
        [quills addQuadCurveToPoint:P(-0.34, 0.12) controlPoint:P(-0.42, 0.40)];

        [strokeColor setStroke];
        quills.lineWidth = 2.0;
        [quills stroke];

        // Signature Shadow crimson/gold brow stripe accent
        UIBezierPath *stripe = [UIBezierPath bezierPath];
        [stripe moveToPoint:P(-0.56, -0.34)];
        [stripe addQuadCurveToPoint:P(0.34, -0.34) controlPoint:P(-0.04, -0.56)];
        [stripe addQuadCurveToPoint:P(0.12, 0.14) controlPoint:P(0.34, -0.06)];
        [accentColor setStroke];
        stripe.lineWidth = 1.45;
        [stripe stroke];
    } else if (self.theme == MARATHON_THEME_SILVER) {
        // Silver the Hedgehog: Minimalist 5-spike flared forehead quills + twin glowing cyan eyes (AppIcon bottom motif)
        UIColor *glowColor  = [UIColor colorWithRed:0.22 green:0.90 blue:1.00 alpha:1.0];
        UIColor *quillColor = [UIColor colorWithRed:0.94 green:0.99 blue:1.00 alpha:1.0];
        UIColor *eyeColor   = [UIColor colorWithRed:0.24 green:0.92 blue:1.00 alpha:1.0];

        CGContextSetShadowWithColor(ctx, CGSizeZero, self.highlighted ? 6.5 : 4.2, glowColor.CGColor);

        UIBezierPath *crown = [UIBezierPath bezierPath];
        // Left wide side quill -> left upper spike -> tall center spike -> right upper spike -> right wide side quill
        [crown moveToPoint:P(-0.42, 0.24)];
        [crown addQuadCurveToPoint:P(-0.96, -0.04) controlPoint:P(-0.76, 0.18)];
        [crown addQuadCurveToPoint:P(-0.42, -0.18) controlPoint:P(-0.72, -0.22)];
        [crown addQuadCurveToPoint:P(-0.60, -0.70) controlPoint:P(-0.58, -0.44)];
        [crown addQuadCurveToPoint:P(-0.18, -0.32) controlPoint:P(-0.34, -0.52)];
        [crown addLineToPoint:P(0.00, -0.94)];
        [crown addLineToPoint:P(0.18, -0.32)];
        [crown addQuadCurveToPoint:P(0.60, -0.70) controlPoint:P(0.34, -0.52)];
        [crown addQuadCurveToPoint:P(0.42, -0.18) controlPoint:P(0.58, -0.44)];
        [crown addQuadCurveToPoint:P(0.96, -0.04) controlPoint:P(0.72, -0.22)];
        [crown addQuadCurveToPoint:P(0.42, 0.24) controlPoint:P(0.76, 0.18)];
        // Sleek forehead brow arch connecting across center
        [crown addQuadCurveToPoint:P(0.00, 0.42) controlPoint:P(0.22, 0.26)];
        [crown addQuadCurveToPoint:P(-0.42, 0.24) controlPoint:P(-0.22, 0.26)];

        [quillColor setStroke];
        crown.lineWidth = 1.85;
        [crown stroke];

        // Twin glowing cyan psychokinetic eyes + nose dot (AppIcon bottom motif)
        UIBezierPath *eyes = [UIBezierPath bezierPath];
        [eyes moveToPoint:P(-0.44, 0.56)];
        [eyes addQuadCurveToPoint:P(-0.14, 0.62) controlPoint:P(-0.30, 0.42)];
        [eyes moveToPoint:P(0.44, 0.56)];
        [eyes addQuadCurveToPoint:P(0.14, 0.62) controlPoint:P(0.30, 0.42)];
        [eyeColor setStroke];
        eyes.lineWidth = 1.7;
        [eyes stroke];

        UIBezierPath *dot = [UIBezierPath bezierPathWithArcCenter:P(0.0, 0.74) radius:MAX(1.2, u * 0.10) startAngle:0 endAngle:M_PI * 2.0 clockwise:YES];
        [quillColor setFill];
        [dot fill];
    } else {
        // Sonic the Hedgehog: Minimalist glowing cobalt/cyan 3 swept-back left-pointing quills (AppIcon left motif)
        UIColor *glowColor   = [UIColor colorWithRed:0.12 green:0.56 blue:1.00 alpha:1.0];
        UIColor *strokeColor = [UIColor colorWithRed:0.32 green:0.78 blue:1.00 alpha:1.0];
        UIColor *coreColor   = [UIColor colorWithRed:0.90 green:0.97 blue:1.00 alpha:0.95];

        CGContextSetShadowWithColor(ctx, CGSizeZero, self.highlighted ? 6.5 : 4.2, glowColor.CGColor);

        UIBezierPath *quills = [UIBezierPath bezierPath];
        // Upper forehead crest sweeping back-left into top Sonic quill
        [quills moveToPoint:P(0.68, -0.58)];
        [quills addQuadCurveToPoint:P(-0.18, -0.84) controlPoint:P(0.28, -0.88)];
        [quills addQuadCurveToPoint:P(-0.92, -0.44) controlPoint:P(-0.62, -0.78)];
        [quills addQuadCurveToPoint:P(-0.32, -0.26) controlPoint:P(-0.62, -0.32)];
        // Middle swept-back Sonic quill
        [quills addQuadCurveToPoint:P(-0.98, 0.08) controlPoint:P(-0.74, -0.18)];
        [quills addQuadCurveToPoint:P(-0.24, 0.24) controlPoint:P(-0.62, 0.16)];
        // Lower swept-back Sonic quill
        [quills addQuadCurveToPoint:P(-0.64, 0.76) controlPoint:P(-0.56, 0.44)];
        [quills addQuadCurveToPoint:P(0.18, 0.50) controlPoint:P(-0.20, 0.76)];

        [strokeColor setStroke];
        quills.lineWidth = 2.05;
        [quills stroke];

        // Speed-line ear/brow glint inside emblem
        UIBezierPath *glint = [UIBezierPath bezierPath];
        [glint moveToPoint:P(0.46, -0.34)];
        [glint addQuadCurveToPoint:P(0.12, 0.16) controlPoint:P(0.54, -0.02)];
        [glint addQuadCurveToPoint:P(0.56, 0.24) controlPoint:P(0.32, 0.26)];
        [coreColor setStroke];
        glint.lineWidth = 1.45;
        [glint stroke];
    }

    CGContextRestoreGState(ctx);
}

@end

@interface Sonic06GearMenuButton : UIView
@property (nonatomic, strong) Sonic06GearRingView *gearRingView;
@property (nonatomic, strong) Sonic06CharacterEmblemView *emblemView;
@property (nonatomic, assign) int theme;
@property (nonatomic, assign) BOOL drawerOpen;
@property (nonatomic, assign) BOOL pressedState;
- (void)applyTheme:(int)theme;
- (void)setDrawerOpen:(BOOL)open animated:(BOOL)animated;
- (void)setPressedVisual:(BOOL)pressed;
@end

@implementation Sonic06GearMenuButton

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.userInteractionEnabled = NO;
        self.backgroundColor = [UIColor clearColor];

        _gearRingView = [[Sonic06GearRingView alloc] initWithFrame:CGRectZero];
        [self addSubview:_gearRingView];

        _emblemView = [[Sonic06CharacterEmblemView alloc] initWithFrame:CGRectZero];
        [self addSubview:_emblemView];
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    CGAffineTransform prevRot = self.gearRingView.transform;
    self.gearRingView.transform = CGAffineTransformIdentity;
    self.gearRingView.frame = self.bounds;
    self.gearRingView.transform = prevRot;
    self.emblemView.frame = self.bounds;
}

- (void)applyTheme:(int)theme {
    _theme = theme;
    self.gearRingView.theme = theme;
    self.emblemView.theme = theme;
    [self.gearRingView setNeedsDisplay];
    [self.emblemView setNeedsDisplay];
}

- (void)setDrawerOpen:(BOOL)open animated:(BOOL)animated {
    _drawerOpen = open;
    self.gearRingView.drawerOpen = open;
    self.emblemView.highlighted = open;
    [self.gearRingView setNeedsDisplay];
    [self.emblemView setNeedsDisplay];

    CGAffineTransform targetGear = open ? CGAffineTransformMakeRotation(M_PI / 3.0) : CGAffineTransformIdentity;
    CGAffineTransform targetEmblem = open ? CGAffineTransformMakeScale(1.07, 1.07) : CGAffineTransformIdentity;
    if (animated) {
        [UIView animateWithDuration:0.32
                              delay:0.0
             usingSpringWithDamping:0.72
              initialSpringVelocity:0.65
                            options:(UIViewAnimationOptionBeginFromCurrentState | UIViewAnimationOptionAllowUserInteraction)
                         animations:^{
            self.gearRingView.transform = targetGear;
            self.emblemView.transform = targetEmblem;
        } completion:nil];
    } else {
        self.gearRingView.transform = targetGear;
        self.emblemView.transform = targetEmblem;
    }
}

- (void)setPressedVisual:(BOOL)pressed {
    if (_pressedState == pressed) return;
    _pressedState = pressed;
    self.gearRingView.pressedState = pressed;
    [self.gearRingView setNeedsDisplay];
    if (pressed) {
        [CATransaction begin];
        [CATransaction setDisableActions:YES];
        self.transform = CGAffineTransformMakeScale(0.90, 0.90);
        [CATransaction commit];
    } else {
        [UIView animateWithDuration:0.10 delay:0 options:UIViewAnimationOptionBeginFromCurrentState animations:^{
            self.transform = CGAffineTransformIdentity;
        } completion:nil];
    }
}

@end

// ============================================================================
// Sonic '06 Quick-HUD Drawer Pill & Bar (Opacità / Aptica / Sfuma)
// ============================================================================
@interface Sonic06QuickBarPill : UIView
@property (nonatomic, assign) NSInteger pillId;
@property (nonatomic, strong) UILabel *titleLabel;
@property (nonatomic, assign) BOOL activeHighlight;
@property (nonatomic, assign) BOOL pressedState;
@property (nonatomic, strong) UIColor *primaryColor;
@property (nonatomic, strong) UIColor *secondaryColor;
- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary;
- (void)updateAppearance;
@end

@implementation Sonic06QuickBarPill

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.userInteractionEnabled = NO;
        self.layer.borderWidth = 1.1;
        self.layer.masksToBounds = YES;

        _titleLabel = [[UILabel alloc] initWithFrame:CGRectZero];
        _titleLabel.textAlignment = NSTextAlignmentCenter;
        _titleLabel.font = [UIFont systemFontOfSize:12.0 weight:UIFontWeightSemibold];
        _titleLabel.adjustsFontSizeToFitWidth = YES;
        _titleLabel.minimumScaleFactor = 0.72;
        _titleLabel.userInteractionEnabled = NO;
        [self addSubview:_titleLabel];
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    self.layer.cornerRadius = self.bounds.size.height * 0.48;
    self.titleLabel.frame = CGRectInset(self.bounds, 6.0, 0.0);
}

- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary {
    self.primaryColor = primary;
    self.secondaryColor = secondary;
    [self updateAppearance];
}

- (void)updateAppearance {
    UIColor *pri = self.primaryColor ?: [UIColor colorWithRed:0.16 green:0.56 blue:1.0 alpha:1.0];
    if (self.pressedState) {
        self.backgroundColor = [pri colorWithAlphaComponent:0.46];
        self.layer.borderColor = [pri colorWithAlphaComponent:0.95].CGColor;
        self.titleLabel.textColor = [UIColor whiteColor];
    } else if (self.activeHighlight) {
        self.backgroundColor = [pri colorWithAlphaComponent:0.24];
        self.layer.borderColor = [pri colorWithAlphaComponent:0.78].CGColor;
        self.titleLabel.textColor = [UIColor colorWithWhite:0.98 alpha:1.0];
    } else {
        self.backgroundColor = [UIColor colorWithRed:0.12 green:0.14 blue:0.19 alpha:0.64];
        self.layer.borderColor = [UIColor colorWithWhite:1.0 alpha:0.14].CGColor;
        self.titleLabel.textColor = [UIColor colorWithWhite:0.86 alpha:0.94];
    }
}

- (void)setActiveHighlight:(BOOL)activeHighlight {
    _activeHighlight = activeHighlight;
    [self updateAppearance];
}

- (void)setPressedState:(BOOL)pressedState {
    if (_pressedState == pressedState) return;
    _pressedState = pressedState;
    [self updateAppearance];
}

@end

// ============================================================================
// AirPlay / HDMI TV Mode Vector Icon Button (EdgyiOS-style, character-themed)
// ============================================================================
@interface Sonic06TVModeButton : UIView
@property (nonatomic, assign) BOOL available;    // YES when AirPlay or HDMI external display is connected
@property (nonatomic, assign) BOOL active;       // YES when TV Mode is active (video on TV, controller on iPhone)
@property (nonatomic, assign) BOOL pressedState;
@property (nonatomic, strong) UIColor *primaryColor;
@property (nonatomic, strong) UIColor *secondaryColor;
- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary;
@end

@implementation Sonic06TVModeButton

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.backgroundColor = [UIColor clearColor];
        self.opaque = NO;
        self.userInteractionEnabled = NO;
        self.layer.masksToBounds = YES;
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    self.layer.cornerRadius = self.bounds.size.height * 0.48;
    [self setNeedsDisplay];
}

- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary {
    self.primaryColor = primary;
    self.secondaryColor = secondary;
    [self setNeedsDisplay];
}

- (void)setAvailable:(BOOL)available {
    if (_available != available) {
        _available = available;
        [self setNeedsDisplay];
    }
}

- (void)setActive:(BOOL)active {
    if (_active != active) {
        _active = active;
        [self setNeedsDisplay];
    }
}

- (void)setPressedState:(BOOL)pressedState {
    if (_pressedState != pressedState) {
        _pressedState = pressedState;
        [self setNeedsDisplay];
    }
}

- (void)drawRect:(CGRect)rect {
    CGContextRef ctx = UIGraphicsGetCurrentContext();
    if (!ctx) return;

    CGFloat corner = rect.size.height * 0.48;
    CGRect box = CGRectInset(rect, 0.75, 0.75);
    UIBezierPath *bg = [UIBezierPath bezierPathWithRoundedRect:box cornerRadius:MAX(6.0, corner - 0.75)];
    UIColor *cyanAccent = [UIColor colorWithRed:0.220 green:0.741 blue:0.973 alpha:1.0]; // #38BDF8
    UIColor *pri = self.primaryColor ?: cyanAccent;

    if (self.pressedState) {
        [[pri colorWithAlphaComponent:0.46] setFill];
        [bg fill];
        [[pri colorWithAlphaComponent:0.98] setStroke];
        bg.lineWidth = 1.4;
        [bg stroke];
    } else if (self.active) {
        [[cyanAccent colorWithAlphaComponent:0.32] setFill];
        [bg fill];
        [[cyanAccent colorWithAlphaComponent:0.98] setStroke];
        bg.lineWidth = 1.4;
        [bg stroke];
    } else if (self.available) {
        [[cyanAccent colorWithAlphaComponent:0.15] setFill];
        [bg fill];
        [[cyanAccent colorWithAlphaComponent:0.78] setStroke];
        bg.lineWidth = 1.15;
        [bg stroke];
    } else {
        [[UIColor colorWithRed:0.12 green:0.14 blue:0.19 alpha:0.64] setFill];
        [bg fill];
        [[UIColor colorWithWhite:1.0 alpha:0.14] setStroke];
        bg.lineWidth = 1.0;
        [bg stroke];
    }

    // Crisp vector TV/Monitor icon (16:10 display bezel + screen glint + stand)
    CGFloat w = rect.size.width;
    CGFloat h = rect.size.height;
    CGFloat tvW = MIN(w * 0.50, h * 0.78);
    CGFloat tvH = tvW * 0.64;
    CGFloat tvX = (w - tvW) * 0.5;
    CGFloat tvY = (h - tvH) * 0.5 - h * 0.08;

    UIColor *strokeCol = self.active
        ? [UIColor colorWithRed:0.88 green:0.98 blue:1.0 alpha:1.0]
        : (self.available
            ? [UIColor colorWithWhite:0.97 alpha:0.96]
            : [UIColor colorWithWhite:0.68 alpha:0.42]);

    CGRect screenRect = CGRectMake(tvX, tvY, tvW, tvH);
    UIBezierPath *tvFrame = [UIBezierPath bezierPathWithRoundedRect:screenRect cornerRadius:2.4];

    if (self.active) {
        [[cyanAccent colorWithAlphaComponent:0.42] setFill];
        [tvFrame fill];
    } else if (self.available) {
        [[cyanAccent colorWithAlphaComponent:0.14] setFill];
        [tvFrame fill];
    }

    [strokeCol setStroke];
    tvFrame.lineWidth = self.active ? 1.7 : 1.45;
    [tvFrame stroke];

    // Subtle reflection glint inside screen when external display is connected or active
    if (self.available || self.active) {
        UIBezierPath *glint = [UIBezierPath bezierPath];
        [glint moveToPoint:CGPointMake(tvX + tvW * 0.22, tvY + tvH * 0.26)];
        [glint addLineToPoint:CGPointMake(tvX + tvW * 0.46, tvY + tvH * 0.26)];
        [[UIColor colorWithWhite:1.0 alpha:self.active ? 0.88 : 0.48] setStroke];
        glint.lineWidth = 1.1;
        glint.lineCapStyle = kCGLineCapRound;
        [glint stroke];
    }

    // Monitor stand neck & base
    CGFloat standTopY = tvY + tvH + 1.0;
    CGFloat standBotY = standTopY + MAX(2.4, h * 0.10);
    UIBezierPath *stand = [UIBezierPath bezierPath];
    [stand moveToPoint:CGPointMake(w * 0.5, standTopY)];
    [stand addLineToPoint:CGPointMake(w * 0.5, standBotY)];
    [stand moveToPoint:CGPointMake(w * 0.5 - tvW * 0.28, standBotY)];
    [stand addLineToPoint:CGPointMake(w * 0.5 + tvW * 0.28, standBotY)];
    [strokeCol setStroke];
    stand.lineWidth = 1.45;
    stand.lineCapStyle = kCGLineCapRound;
    [stand stroke];

    // Status indicator dot in top-right (cyan when AirPlay/HDMI ready, emerald green when TV Mode ON)
    if (self.available || self.active) {
        CGFloat dotR = 2.5;
        CGRect dotRect = CGRectMake(box.origin.x + box.size.width - dotR * 2.0 - 5.0,
                                    box.origin.y + 4.0,
                                    dotR * 2.0, dotR * 2.0);
        UIBezierPath *dot = [UIBezierPath bezierPathWithOvalInRect:dotRect];
        [(self.active ? [UIColor colorWithRed:0.18 green:0.92 blue:0.55 alpha:1.0] : cyanAccent) setFill];
        [dot fill];
    }
}

@end

// ============================================================================
// TV Mode Audio Routing Vector Icon Renderer (3 Distinct Symbols)
// - Mode 0 (TV): TV display + sound waves
// - Mode 1 (iPhone): Smartphone + stereo sound waves
// - Mode 2 (3D Split): TV (Music) + iPhone (Voices/SFX) linked by 3D spatial arcs
// ============================================================================
static void DrawTVAudioModeIconInRect(CGContextRef ctx,
                                      CGRect rect,
                                      NSInteger mode,
                                      UIColor *strokeCol,
                                      UIColor *accentCol,
                                      BOOL highlighted) {
    if (!ctx || rect.size.width <= 4.0 || rect.size.height <= 4.0) return;
    CGContextSaveGState(ctx);
    CGContextSetLineCap(ctx, kCGLineCapRound);
    CGContextSetLineJoin(ctx, kCGLineJoinRound);

    const CGFloat x0 = rect.origin.x;
    const CGFloat y0 = rect.origin.y;
    const CGFloat w  = rect.size.width;
    const CGFloat h  = rect.size.height;
    const CGFloat cy = y0 + h * 0.5;

    if (mode == MARATHON_TV_AUDIO_PHONE) {
        // Smartphone silhouette (left-center) + dual curved stereo sound waves (right)
        CGFloat phH = h * 0.78;
        CGFloat phW = phH * 0.54;
        CGFloat phX = x0 + w * 0.20;
        CGFloat phY = cy - phH * 0.5;
        CGRect phRect = CGRectMake(phX, phY, phW, phH);
        UIBezierPath *phone = [UIBezierPath bezierPathWithRoundedRect:phRect cornerRadius:2.4];
        if (highlighted) {
            [[accentCol colorWithAlphaComponent:0.26] setFill];
            [phone fill];
        }
        [strokeCol setStroke];
        phone.lineWidth = 1.45;
        [phone stroke];

        // Dynamic Island / top earpiece bar + bottom home bar
        UIBezierPath *bars = [UIBezierPath bezierPath];
        [bars moveToPoint:CGPointMake(phX + phW * 0.34, phY + 2.4)];
        [bars addLineToPoint:CGPointMake(phX + phW * 0.66, phY + 2.4)];
        [bars moveToPoint:CGPointMake(phX + phW * 0.30, phY + phH - 2.3)];
        [bars addLineToPoint:CGPointMake(phX + phW * 0.70, phY + phH - 2.3)];
        [[strokeCol colorWithAlphaComponent:0.85] setStroke];
        bars.lineWidth = 1.1;
        [bars stroke];

        // Twin curved sound waves radiating from the iPhone speaker
        CGPoint waveOrigin = CGPointMake(phX + phW + 1.5, cy);
        for (int i = 0; i < 2; ++i) {
            CGFloat rad = (i == 0) ? (h * 0.22) : (h * 0.37);
            UIBezierPath *arc = [UIBezierPath bezierPathWithArcCenter:waveOrigin
                                                               radius:rad
                                                           startAngle:(-M_PI * 0.34)
                                                             endAngle:(M_PI * 0.34)
                                                            clockwise:YES];
            [(i == 0 ? strokeCol : accentCol) setStroke];
            arc.lineWidth = (i == 0) ? 1.45 : 1.35;
            [arc stroke];
        }
    } else if (mode == MARATHON_TV_AUDIO_3D_SPLIT) {
        // 3D Split Symbol: Mini TV (top-left, music wave) + Mini iPhone (bottom-right) + 3D spatial arcs!
        CGFloat tvW = w * 0.44;
        CGFloat tvH = h * 0.42;
        CGFloat tvX = x0 + w * 0.06;
        CGFloat tvY = y0 + h * 0.12;
        CGRect tvRect = CGRectMake(tvX, tvY, tvW, tvH);
        UIBezierPath *tv = [UIBezierPath bezierPathWithRoundedRect:tvRect cornerRadius:2.0];
        [[accentCol colorWithAlphaComponent:highlighted ? 0.34 : 0.20] setFill];
        [tv fill];
        [strokeCol setStroke];
        tv.lineWidth = 1.35;
        [tv stroke];

        // Mini music note stem inside TV (BGM)
        UIBezierPath *note = [UIBezierPath bezierPath];
        CGFloat nx = tvX + tvW * 0.56;
        CGFloat ny = tvY + tvH * 0.70;
        [note moveToPoint:CGPointMake(nx, ny)];
        [note addLineToPoint:CGPointMake(nx, tvY + tvH * 0.24)];
        [note addLineToPoint:CGPointMake(nx + tvW * 0.22, tvY + tvH * 0.32)];
        [accentCol setStroke];
        note.lineWidth = 1.15;
        [note stroke];

        // Mini iPhone silhouette (bottom-right: voices & positional 3D SFX)
        CGFloat phH = h * 0.50;
        CGFloat phW = phH * 0.56;
        CGFloat phX = x0 + w - phW - w * 0.08;
        CGFloat phY = y0 + h - phH - h * 0.08;
        CGRect phRect = CGRectMake(phX, phY, phW, phH);
        UIBezierPath *phone = [UIBezierPath bezierPathWithRoundedRect:phRect cornerRadius:2.0];
        [[accentCol colorWithAlphaComponent:highlighted ? 0.38 : 0.22] setFill];
        [phone fill];
        [strokeCol setStroke];
        phone.lineWidth = 1.35;
        [phone stroke];

        // 3D spatial sound arcs bridging TV & iPhone (top-right & bottom-left concentric waves)
        CGPoint arcCenter = CGPointMake(x0 + w * 0.50, cy);
        UIBezierPath *arcTop = [UIBezierPath bezierPathWithArcCenter:arcCenter
                                                              radius:h * 0.34
                                                          startAngle:(-M_PI * 0.44)
                                                            endAngle:(-M_PI * 0.08)
                                                           clockwise:YES];
        UIBezierPath *arcBot = [UIBezierPath bezierPathWithArcCenter:arcCenter
                                                              radius:h * 0.34
                                                          startAngle:(M_PI * 0.56)
                                                            endAngle:(M_PI * 0.92)
                                                           clockwise:YES];
        [accentCol setStroke];
        arcTop.lineWidth = 1.45;
        arcBot.lineWidth = 1.45;
        [arcTop stroke];
        [arcBot stroke];

        // Inner 3D pulse ring
        UIBezierPath *arcMid = [UIBezierPath bezierPathWithArcCenter:arcCenter
                                                              radius:h * 0.19
                                                          startAngle:(-M_PI * 0.40)
                                                            endAngle:(-M_PI * 0.08)
                                                           clockwise:YES];
        [strokeCol setStroke];
        arcMid.lineWidth = 1.25;
        [arcMid stroke];
    } else {
        // MARATHON_TV_AUDIO_TV: TV bezel (left) + twin curved sound waves (right)
        CGFloat tvW = w * 0.50;
        CGFloat tvH = tvW * 0.66;
        CGFloat tvX = x0 + w * 0.08;
        CGFloat tvY = cy - tvH * 0.5 - h * 0.06;
        CGRect tvRect = CGRectMake(tvX, tvY, tvW, tvH);
        UIBezierPath *tv = [UIBezierPath bezierPathWithRoundedRect:tvRect cornerRadius:2.2];
        if (highlighted) {
            [[accentCol colorWithAlphaComponent:0.24] setFill];
            [tv fill];
        }
        [strokeCol setStroke];
        tv.lineWidth = 1.45;
        [tv stroke];

        // Stand neck & base
        CGFloat sTop = tvY + tvH + 1.0;
        CGFloat sBot = sTop + MAX(2.2, h * 0.11);
        UIBezierPath *stand = [UIBezierPath bezierPath];
        [stand moveToPoint:CGPointMake(tvX + tvW * 0.5, sTop)];
        [stand addLineToPoint:CGPointMake(tvX + tvW * 0.5, sBot)];
        [stand moveToPoint:CGPointMake(tvX + tvW * 0.24, sBot)];
        [stand addLineToPoint:CGPointMake(tvX + tvW * 0.76, sBot)];
        stand.lineWidth = 1.35;
        [stand stroke];

        // Twin curved sound waves radiating from TV
        CGPoint waveOrigin = CGPointMake(tvX + tvW + 1.2, tvY + tvH * 0.5);
        for (int i = 0; i < 2; ++i) {
            CGFloat rad = (i == 0) ? (h * 0.18) : (h * 0.32);
            UIBezierPath *arc = [UIBezierPath bezierPathWithArcCenter:waveOrigin
                                                               radius:rad
                                                           startAngle:(-M_PI * 0.34)
                                                             endAngle:(M_PI * 0.34)
                                                            clockwise:YES];
            [(i == 0 ? strokeCol : accentCol) setStroke];
            arc.lineWidth = (i == 0) ? 1.4 : 1.3;
            [arc stroke];
        }
    }

    CGContextRestoreGState(ctx);
}

// ============================================================================
// TV Mode Sound Routing Button (Short Tap = Cycle Mode, Long Press = Dropdown)
// ============================================================================
@interface Sonic06AudioModeButton : UIView
@property (nonatomic, assign) NSInteger audioMode; // 0=TV, 1=iPhone, 2=3D Split
@property (nonatomic, assign) BOOL pressedState;
@property (nonatomic, assign) BOOL dropdownOpen;
@property (nonatomic, strong) UIColor *primaryColor;
@property (nonatomic, strong) UIColor *secondaryColor;
- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary;
@end

@implementation Sonic06AudioModeButton

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.backgroundColor = [UIColor clearColor];
        self.opaque = NO;
        self.userInteractionEnabled = NO;
        self.layer.masksToBounds = YES;
    }
    return self;
}

- (void)layoutSubviews {
    [super layoutSubviews];
    self.layer.cornerRadius = self.bounds.size.height * 0.48;
    [self setNeedsDisplay];
}

- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary {
    self.primaryColor = primary;
    self.secondaryColor = secondary;
    [self setNeedsDisplay];
}

- (void)setAudioMode:(NSInteger)audioMode {
    if (_audioMode != audioMode) {
        _audioMode = audioMode;
        [self setNeedsDisplay];
    }
}

- (void)setPressedState:(BOOL)pressedState {
    if (_pressedState != pressedState) {
        _pressedState = pressedState;
        [self setNeedsDisplay];
    }
}

- (void)setDropdownOpen:(BOOL)dropdownOpen {
    if (_dropdownOpen != dropdownOpen) {
        _dropdownOpen = dropdownOpen;
        [self setNeedsDisplay];
    }
}

- (void)drawRect:(CGRect)rect {
    CGContextRef ctx = UIGraphicsGetCurrentContext();
    if (!ctx) return;

    CGFloat corner = rect.size.height * 0.48;
    CGRect box = CGRectInset(rect, 0.75, 0.75);
    UIBezierPath *bg = [UIBezierPath bezierPathWithRoundedRect:box cornerRadius:MAX(6.0, corner - 0.75)];

    UIColor *cyanAccent = [UIColor colorWithRed:0.220 green:0.741 blue:0.973 alpha:1.0]; // #38BDF8
    UIColor *goldAccent = [UIColor colorWithRed:1.00 green:0.80 blue:0.28 alpha:1.0];
    UIColor *pri = self.primaryColor ?: cyanAccent;
    UIColor *modeAccent = (self.audioMode == MARATHON_TV_AUDIO_3D_SPLIT) ? goldAccent : cyanAccent;

    if (self.pressedState) {
        [[pri colorWithAlphaComponent:0.46] setFill];
        [bg fill];
        [[pri colorWithAlphaComponent:0.98] setStroke];
        bg.lineWidth = 1.4;
        [bg stroke];
    } else if (self.dropdownOpen || self.audioMode != MARATHON_TV_AUDIO_TV) {
        [[modeAccent colorWithAlphaComponent:0.26] setFill];
        [bg fill];
        [[modeAccent colorWithAlphaComponent:0.94] setStroke];
        bg.lineWidth = 1.35;
        [bg stroke];
    } else {
        [[pri colorWithAlphaComponent:0.20] setFill];
        [bg fill];
        [[pri colorWithAlphaComponent:0.76] setStroke];
        bg.lineWidth = 1.15;
        [bg stroke];
    }

    // Center vector icon (inset cleanly leaving subtle room for bottom-right long-press chevron)
    CGFloat iconH = rect.size.height * 0.74;
    CGFloat iconW = MIN(rect.size.width * 0.68, iconH * 1.28);
    CGRect iconRect = CGRectMake((rect.size.width - iconW) * 0.5 - 2.0,
                                 (rect.size.height - iconH) * 0.5,
                                 iconW, iconH);
    DrawTVAudioModeIconInRect(ctx, iconRect, self.audioMode,
                              [UIColor colorWithWhite:0.98 alpha:1.0],
                              modeAccent,
                              self.audioMode != MARATHON_TV_AUDIO_TV || self.dropdownOpen);

    // Subtle mini downward chevron in bottom-right corner hinting long-press dropdown
    CGFloat cx = box.origin.x + box.size.width - 7.5;
    CGFloat cy = box.origin.y + box.size.height - 6.0;
    UIBezierPath *chev = [UIBezierPath bezierPath];
    [chev moveToPoint:CGPointMake(cx - 2.4, cy - 1.2)];
    [chev addLineToPoint:CGPointMake(cx, cy + 1.4)];
    [chev addLineToPoint:CGPointMake(cx + 2.4, cy - 1.2)];
    [[UIColor colorWithWhite:0.95 alpha:self.dropdownOpen ? 1.0 : 0.68] setStroke];
    chev.lineWidth = 1.2;
    chev.lineCapStyle = kCGLineCapRound;
    chev.lineJoinStyle = kCGLineJoinRound;
    [chev stroke];
}

@end

// ============================================================================
// TV Mode Long-Press Sound Dropdown Menu ("Tendina" with 3 Icon Rows)
// ============================================================================
@interface Sonic06AudioDropdownView : UIView
@property (nonatomic, assign) NSInteger selectedMode; // 0=TV, 1=iPhone, 2=3D Split
@property (nonatomic, assign) NSInteger hoveredRow;   // -1 = none, 0..2 = highlighted row
@property (nonatomic, strong) UIColor *primaryColor;
@property (nonatomic, strong) UIColor *secondaryColor;
@property (nonatomic, strong) UIColor *cardBgColor;
- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary bg:(UIColor *)bg;
- (NSInteger)rowIndexAtLocalPoint:(CGPoint)localPt;
@end

@implementation Sonic06AudioDropdownView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.backgroundColor = [UIColor clearColor];
        self.opaque = NO;
        self.userInteractionEnabled = NO;
        self.layer.shadowRadius = 12.0;
        self.layer.shadowOpacity = 0.52;
        self.layer.shadowOffset = CGSizeMake(0.0, 4.0);
        _hoveredRow = -1;
    }
    return self;
}

- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary bg:(UIColor *)bg {
    self.primaryColor = primary;
    self.secondaryColor = secondary;
    self.cardBgColor = bg;
    self.layer.shadowColor = primary.CGColor;
    [self setNeedsDisplay];
}

- (void)setSelectedMode:(NSInteger)selectedMode {
    if (_selectedMode != selectedMode) {
        _selectedMode = selectedMode;
        [self setNeedsDisplay];
    }
}

- (void)setHoveredRow:(NSInteger)hoveredRow {
    if (_hoveredRow != hoveredRow) {
        _hoveredRow = hoveredRow;
        [self setNeedsDisplay];
    }
}

- (NSInteger)rowIndexAtLocalPoint:(CGPoint)localPt {
    CGFloat pad = 6.0;
    CGFloat innerH = self.bounds.size.height - pad * 2.0;
    if (innerH <= 0.0) return -1;
    if (localPt.x < 0.0 || localPt.x > self.bounds.size.width ||
        localPt.y < 0.0 || localPt.y > self.bounds.size.height) {
        return -1;
    }
    CGFloat rowH = innerH / 3.0;
    NSInteger idx = static_cast<NSInteger>(std::floor((localPt.y - pad) / rowH));
    if (idx < 0) idx = 0;
    if (idx > 2) idx = 2;
    return idx;
}

- (void)drawRect:(CGRect)rect {
    CGContextRef ctx = UIGraphicsGetCurrentContext();
    if (!ctx) return;

    UIColor *pri = self.primaryColor ?: [UIColor colorWithRed:0.16 green:0.56 blue:1.0 alpha:1.0];
    UIColor *bg  = self.cardBgColor  ?: [UIColor colorWithRed:0.04 green:0.08 blue:0.18 alpha:0.94];
    UIColor *cyanAccent = [UIColor colorWithRed:0.220 green:0.741 blue:0.973 alpha:1.0];
    UIColor *goldAccent = [UIColor colorWithRed:1.00 green:0.80 blue:0.28 alpha:1.0];

    // Rounded glass dropdown shell
    CGRect shell = CGRectInset(rect, 0.75, 0.75);
    UIBezierPath *shellPath = [UIBezierPath bezierPathWithRoundedRect:shell cornerRadius:15.0];
    [[bg colorWithAlphaComponent:0.95] setFill];
    [shellPath fill];
    [[pri colorWithAlphaComponent:0.90] setStroke];
    shellPath.lineWidth = 1.4;
    [shellPath stroke];

    const BOOL it = MarathonIOSUseItalianLabels();
    NSArray<NSString *> *titles = it
        ? @[ @"Audio TV", @"Audio iPhone", @"Suono 3D" ]
        : @[ @"TV Audio", @"iPhone Audio", @"3D Sound" ];
    NSArray<NSString *> *subtitles = it
        ? @[ @"Tutto dalla TV", @"Tutto dallo smartphone", @"Musica TV • Voci/SFX iPhone" ]
        : @[ @"All from TV", @"All from iPhone", @"TV Music • iPhone Voices/SFX" ];

    CGFloat pad = 6.0;
    CGFloat rowH = (rect.size.height - pad * 2.0) / 3.0;
    UIFont *titleFont = [UIFont systemFontOfSize:12.5 weight:UIFontWeightBold];
    UIFont *subFont   = [UIFont systemFontOfSize:9.5 weight:UIFontWeightMedium];

    for (NSInteger i = 0; i < 3; ++i) {
        CGRect rowRect = CGRectMake(pad, pad + i * rowH, rect.size.width - pad * 2.0, rowH);
        CGRect pillRect = CGRectInset(rowRect, 0.0, 2.0);
        BOOL isSelected = (self.selectedMode == i);
        BOOL isHovered  = (self.hoveredRow == i);
        UIColor *rowAccent = (i == MARATHON_TV_AUDIO_3D_SPLIT) ? goldAccent : cyanAccent;

        if (isHovered || isSelected) {
            UIBezierPath *rPath = [UIBezierPath bezierPathWithRoundedRect:pillRect cornerRadius:10.0];
            [(isHovered ? [pri colorWithAlphaComponent:0.42] : [rowAccent colorWithAlphaComponent:0.20]) setFill];
            [rPath fill];
            [(isHovered ? [pri colorWithAlphaComponent:0.95] : [rowAccent colorWithAlphaComponent:0.78]) setStroke];
            rPath.lineWidth = 1.1;
            [rPath stroke];
        }

        // Left: Distinct vector symbol for this audio mode
        CGRect iconRect = CGRectMake(pillRect.origin.x + 8.0,
                                     CGRectGetMidY(pillRect) - 12.0,
                                     30.0, 24.0);
        DrawTVAudioModeIconInRect(ctx, iconRect, i,
                                  [UIColor colorWithWhite:(isSelected || isHovered) ? 1.0 : 0.88 alpha:1.0],
                                  rowAccent,
                                  isSelected || isHovered);

        // Middle: Title + subtitle
        CGFloat textX = CGRectGetMaxX(iconRect) + 8.0;
        CGFloat textW = pillRect.size.width - (textX - pillRect.origin.x) - 26.0;
        NSDictionary *titleAttrs = @{
            NSFontAttributeName: titleFont,
            NSForegroundColorAttributeName: [UIColor colorWithWhite:(isSelected || isHovered) ? 1.0 : 0.92 alpha:1.0]
        };
        NSDictionary *subAttrs = @{
            NSFontAttributeName: subFont,
            NSForegroundColorAttributeName: [UIColor colorWithWhite:0.76 alpha:0.92]
        };
        [titles[i] drawInRect:CGRectMake(textX, pillRect.origin.y + 5.0, textW, 16.0) withAttributes:titleAttrs];
        [subtitles[i] drawInRect:CGRectMake(textX, pillRect.origin.y + 21.0, textW, 13.0) withAttributes:subAttrs];

        // Right: Active checkmark
        if (isSelected) {
            CGFloat ckX = CGRectGetMaxX(pillRect) - 18.0;
            CGFloat ckY = CGRectGetMidY(pillRect);
            UIBezierPath *ck = [UIBezierPath bezierPath];
            [ck moveToPoint:CGPointMake(ckX - 4.0, ckY + 0.5)];
            [ck addLineToPoint:CGPointMake(ckX - 1.0, ckY + 3.5)];
            [ck addLineToPoint:CGPointMake(ckX + 5.0, ckY - 3.5)];
            [rowAccent setStroke];
            ck.lineWidth = 2.0;
            ck.lineCapStyle = kCGLineCapRound;
            ck.lineJoinStyle = kCGLineJoinRound;
            [ck stroke];
        }
    }
}

@end

// ============================================================================
// Local 2-Player Multiplayer Icon Button inside Quick-HUD Drawer
// Crisp vector two-people silhouettes + green live indicator when P2 is connected
// ============================================================================
@interface Sonic06TwoPlayersButton : UIView
@property (nonatomic, assign) BOOL active;
@property (nonatomic, assign) BOOL connected;
@property (nonatomic, assign) BOOL pressedState;
@property (nonatomic, strong) UIColor *themePrimary;
@property (nonatomic, strong) UIColor *themeSecondary;
- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary;
@end

@implementation Sonic06TwoPlayersButton

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.backgroundColor = [UIColor clearColor];
        self.opaque = NO;
        self.userInteractionEnabled = NO;
        self.contentMode = UIViewContentModeRedraw;
    }
    return self;
}

- (void)setActive:(BOOL)active {
    if (_active == active) return;
    _active = active;
    [self setNeedsDisplay];
}

- (void)setConnected:(BOOL)connected {
    if (_connected == connected) return;
    _connected = connected;
    [self setNeedsDisplay];
}

- (void)setPressedState:(BOOL)pressedState {
    if (_pressedState == pressedState) return;
    _pressedState = pressedState;
    [self setNeedsDisplay];
}

- (void)applyThemePrimary:(UIColor *)primary secondary:(UIColor *)secondary {
    self.themePrimary = primary;
    self.themeSecondary = secondary;
    [self setNeedsDisplay];
}

- (void)drawRect:(CGRect)rect {
    CGContextRef ctx = UIGraphicsGetCurrentContext();
    if (!ctx) return;

    CGFloat w = rect.size.width;
    CGFloat h = rect.size.height;
    CGRect pill = CGRectInset(rect, 1.0, 1.0);
    CGFloat r = pill.size.height * 0.5;

    UIColor *primary = self.themePrimary ?: [UIColor colorWithRed:0.08 green:0.50 blue:1.0 alpha:1.0];
    UIColor *fillColor = nil;
    UIColor *borderColor = nil;
    UIColor *iconColor = nil;

    if (self.pressedState) {
        fillColor   = [primary colorWithAlphaComponent:0.54];
        borderColor = [UIColor colorWithWhite:1.0 alpha:0.96];
        iconColor   = [UIColor whiteColor];
    } else if (self.connected) {
        fillColor   = [UIColor colorWithRed:0.06 green:0.32 blue:0.18 alpha:0.92];
        borderColor = [UIColor colorWithRed:0.20 green:0.92 blue:0.50 alpha:0.95];
        iconColor   = [UIColor colorWithRed:0.88 green:1.0 blue:0.92 alpha:1.0];
    } else if (self.active) {
        fillColor   = [primary colorWithAlphaComponent:0.34];
        borderColor = [primary colorWithAlphaComponent:0.94];
        iconColor   = [UIColor whiteColor];
    } else {
        fillColor   = [UIColor colorWithWhite:0.14 alpha:0.62];
        borderColor = [UIColor colorWithWhite:1.0 alpha:0.22];
        iconColor   = [UIColor colorWithWhite:0.82 alpha:0.90];
    }

    UIBezierPath *bg = [UIBezierPath bezierPathWithRoundedRect:pill cornerRadius:r];
    [fillColor setFill];
    [bg fill];
    [borderColor setStroke];
    bg.lineWidth = (self.active || self.connected) ? 1.55 : 1.15;
    [bg stroke];

    // Vector Two-People Silhouettes (matches EdgyiOS quick-bar icon cleanly)
    CGFloat cx = w * 0.5;
    CGFloat cy = h * 0.5 + 0.5;

    // Back/right secondary person (slightly smaller & softer)
    [[iconColor colorWithAlphaComponent:0.78] setFill];
    CGFloat r2Head = 3.2;
    CGContextFillEllipseInRect(ctx, CGRectMake(cx + 2.2 - r2Head, cy - 6.6, r2Head * 2.0, r2Head * 2.0));
    UIBezierPath *p2Body = [UIBezierPath bezierPathWithRoundedRect:CGRectMake(cx - 1.2, cy + 0.4, 10.0, 6.2)
                                                 byRoundingCorners:(UIRectCornerTopLeft | UIRectCornerTopRight)
                                                       cornerRadii:CGSizeMake(4.8, 4.8)];
    [p2Body fill];

    // Front/left primary person
    [iconColor setFill];
    CGFloat r1Head = 3.7;
    CGContextFillEllipseInRect(ctx, CGRectMake(cx - 4.4 - r1Head, cy - 7.3, r1Head * 2.0, r1Head * 2.0));
    UIBezierPath *p1Body = [UIBezierPath bezierPathWithRoundedRect:CGRectMake(cx - 10.6, cy + 0.3, 12.4, 7.0)
                                                 byRoundingCorners:(UIRectCornerTopLeft | UIRectCornerTopRight)
                                                       cornerRadii:CGSizeMake(5.8, 5.8)];
    [p1Body fill];

    // Live connection status dot (top-right inside button)
    if (self.connected || self.active) {
        UIColor *dotColor = self.connected
            ? [UIColor colorWithRed:0.18 green:0.95 blue:0.52 alpha:1.0]
            : [UIColor colorWithRed:0.98 green:0.74 blue:0.14 alpha:1.0];
        [dotColor setFill];
        CGContextFillEllipseInRect(ctx, CGRectMake(w - 10.0, 4.5, 5.0, 5.0));
    }
}

@end

// Crisp pixel-sharp QR Code generator via Apple CoreImage (zero third-party libs!)
static UIImage *GenerateQRCodeImage(NSString *text, CGFloat sizePx) {
    if (text.length == 0) return nil;
    NSData *data = [text dataUsingEncoding:NSUTF8StringEncoding];
    CIFilter *filter = [CIFilter filterWithName:@"CIQRCodeGenerator"];
    if (!filter) return nil;
    [filter setValue:data forKey:@"inputMessage"];
    [filter setValue:@"M" forKey:@"inputCorrectionLevel"];
    CIImage *ciImage = filter.outputImage;
    if (!ciImage) return nil;

    static CIContext *s_qrSoftwareCtx = nil;
    static dispatch_once_t qrCtxOnce;
    dispatch_once(&qrCtxOnce, ^{
        s_qrSoftwareCtx = [CIContext contextWithOptions:@{
            kCIContextUseSoftwareRenderer: @YES,
            kCIContextPriorityRequestLow: @YES
        }];
    });
    CGImageRef cgImg = [s_qrSoftwareCtx createCGImage:ciImage fromRect:ciImage.extent];
    if (!cgImg) return nil;

    CGSize sz = CGSizeMake(sizePx, sizePx);
    UIGraphicsImageRendererFormat *fmt = [UIGraphicsImageRendererFormat defaultFormat];
    fmt.scale = 1.0;
    fmt.opaque = YES;
    UIGraphicsImageRenderer *renderer = [[UIGraphicsImageRenderer alloc] initWithSize:sz format:fmt];
    UIImage *out = [renderer imageWithActions:^(UIGraphicsImageRendererContext * _Nonnull rctx) {
        CGContextRef ctx = rctx.CGContext;
        [[UIColor whiteColor] setFill];
        CGContextFillRect(ctx, CGRectMake(0, 0, sz.width, sz.height));
        CGContextSetInterpolationQuality(ctx, kCGInterpolationNone);
        CGFloat inset = 6.0;
        CGContextDrawImage(ctx, CGRectInset(CGRectMake(0, 0, sz.width, sz.height), inset, inset), cgImg);
    }];
    CGImageRelease(cgImg);
    return out;
}

// ============================================================================
// Dedicated Full-Screen Controller Backdrop for iPhone when TV Mode is Active
// ============================================================================
@interface Sonic06TVGamepadBackdropView : UIView
@property (nonatomic, assign) int themeMode;
- (void)applyTheme:(int)theme;
@end

@implementation Sonic06TVGamepadBackdropView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.backgroundColor = [UIColor colorWithRed:0.025 green:0.030 blue:0.048 alpha:1.0];
        self.opaque = YES;
        self.userInteractionEnabled = NO;
        _themeMode = MARATHON_THEME_SONIC;
    }
    return self;
}

- (void)applyTheme:(int)theme {
    if (_themeMode != theme) {
        _themeMode = theme;
        [self setNeedsDisplay];
    }
}

- (void)layoutSubviews {
    [super layoutSubviews];
    [self setNeedsDisplay];
}

- (void)drawRect:(CGRect)rect {
    CGContextRef ctx = UIGraphicsGetCurrentContext();
    if (!ctx) return;

    CGFloat W = rect.size.width;
    CGFloat H = rect.size.height;
    CGPoint center = CGPointMake(W * 0.5, H * 0.5);

    UIColor *baseCol = nil;
    UIColor *glowCol = nil;
    switch (self.themeMode) {
        case MARATHON_THEME_SHADOW:
            baseCol = [UIColor colorWithRed:0.032 green:0.020 blue:0.026 alpha:1.0];
            glowCol = [UIColor colorWithRed:0.24 green:0.03 blue:0.06 alpha:0.38];
            break;
        case MARATHON_THEME_SILVER:
            baseCol = [UIColor colorWithRed:0.020 green:0.042 blue:0.058 alpha:1.0];
            glowCol = [UIColor colorWithRed:0.06 green:0.22 blue:0.30 alpha:0.36];
            break;
        case MARATHON_THEME_SONIC:
        default:
            baseCol = [UIColor colorWithRed:0.018 green:0.030 blue:0.060 alpha:1.0];
            glowCol = [UIColor colorWithRed:0.04 green:0.13 blue:0.32 alpha:0.38];
            break;
    }

    [baseCol setFill];
    CGContextFillRect(ctx, rect);

    // Clean OLED-friendly radial spotlight centered on the controller pad (zero distracting text/lines)
    CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
    NSArray *colors = @[
        (__bridge id)glowCol.CGColor,
        (__bridge id)[UIColor colorWithRed:0.03 green:0.04 blue:0.07 alpha:0.14].CGColor,
        (__bridge id)[UIColor colorWithRed:0.015 green:0.020 blue:0.035 alpha:0.0].CGColor
    ];
    CGFloat locs[] = { 0.0, 0.48, 1.0 };
    CGGradientRef grad = CGGradientCreateWithColors(cs, (__bridge CFArrayRef)colors, locs);
    CGContextDrawRadialGradient(ctx, grad, center, 10.0, center, MAX(W, H) * 0.56, 0);
    CGGradientRelease(grad);
    CGColorSpaceRelease(cs);
}

@end

// ============================================================================
// External Display (AirPlay / HDMI) & Metal View Discovery Helpers
// ============================================================================
static BOOL IsRunningInsideLiveContainer(void) {
    if (NSClassFromString(@"LCSharedUtils") != nil) return YES;
    if ([[NSUserDefaults class] respondsToSelector:NSSelectorFromString(@"isLiveProcess")]) return YES;
    NSString *home = NSHomeDirectory() ?: @"";
    if ([home containsString:@"/Documents/Data/Application/"]) return YES;
    return NO;
}

static BOOL IsExternalWindowSceneCandidate(UIWindowScene *ws, UIScreen *mainScreen) {
    if (!ws) return NO;
    NSString *role = ws.session.role ?: @"";
    if (![role isEqualToString:UIWindowSceneSessionRoleApplication]) {
        // Covers UIWindowSceneSessionRoleExternalDisplayNonInteractive, legacy ExternalDisplay,
        // and unclaimed LiveContainer iOS 27 scenes (delegateClass == nil / Unattached)
        return YES;
    }
    if (ws.screen != nil && mainScreen != nil && ws.screen != mainScreen) {
        return YES;
    }
    return NO;
}

static UIWindowScene *FindExternalWindowScene(void) {
    UIApplication *app = [UIApplication sharedApplication];
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    UIScreen *mainScreen = [UIScreen mainScreen];
#pragma clang diagnostic pop

    // 1. Scan all connectedScenes (including unclaimed/unattached external display scenes under LiveContainer!)
    UIWindowScene *unattachedFallback = nil;
    for (UIScene *scene in app.connectedScenes) {
        if (![scene isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)scene;
        if (!IsExternalWindowSceneCandidate(ws, mainScreen)) continue;
        if (ws.activationState != UISceneActivationStateUnattached) {
            return ws;
        }
        if (!unattachedFallback) {
            unattachedFallback = ws;
        }
    }
    if (unattachedFallback) {
        return unattachedFallback;
    }

    // 2. Fallback: inspect openSessions (catches scenes whose session is open even before activation)
    for (UISceneSession *session in app.openSessions) {
        UIScene *scene = session.scene;
        if (![scene isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)scene;
        if (IsExternalWindowSceneCandidate(ws, mainScreen)) {
            return ws;
        }
    }
    return nil;
}

static UIScreen *FindExternalScreen(void) {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    UIScreen *mainScreen = [UIScreen mainScreen];
    for (UIScreen *scr in [UIScreen screens]) {
        if (scr != mainScreen) {
            return scr;
        }
    }
#pragma clang diagnostic pop
    return nil;
}

static BOOL IsMainScreenMirroredOrCaptured(void) {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    UIScreen *mainScreen = [UIScreen mainScreen];
    if (mainScreen && mainScreen.isCaptured) {
        return YES;
    }
#pragma clang diagnostic pop
    AVAudioSessionRouteDescription *route = [AVAudioSession sharedInstance].currentRoute;
    for (AVAudioSessionPortDescription *outPort in route.outputs) {
        if ([outPort.portType isEqualToString:AVAudioSessionPortAirPlay] ||
            [outPort.portType isEqualToString:AVAudioSessionPortHDMI]) {
            return YES;
        }
    }
    return NO;
}

static void LogExternalDisplayDiagnostics(const char *tag, UIWindowScene *extScene, UIScreen *extScreen) {
    UIApplication *app = [UIApplication sharedApplication];
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    NSArray<UIScreen *> *screens = [UIScreen screens];
    UIScreen *mainScreen = [UIScreen mainScreen];
    BOOL mainCaptured = mainScreen ? mainScreen.isCaptured : NO;
#pragma clang diagnostic pop
    NSMutableString *sceneDesc = [NSMutableString string];
    for (UIScene *s in app.connectedScenes) {
        NSString *role = s.session.role ?: @"?";
        long state = (long)s.activationState;
        BOOL isMainScr = NO;
        if ([s isKindOfClass:[UIWindowScene class]]) {
            UIWindowScene *ws = (UIWindowScene *)s;
            isMainScr = (ws.screen == mainScreen);
        }
        if (sceneDesc.length > 0) [sceneDesc appendString:@", "];
        [sceneDesc appendFormat:@"(role=%@ state=%ld mainScr=%d del=%d)", role, state, isMainScr ? 1 : 0, s.delegate ? 1 : 0];
    }
    char buf[512];
    snprintf(buf, sizeof(buf),
             "%s: liveContainer=%d screens=%lu scenes=%lu mainCaptured=%d extScene=%d extScreen=%d [%s]",
             tag ? tag : "probe",
             IsRunningInsideLiveContainer() ? 1 : 0,
             (unsigned long)screens.count,
             (unsigned long)app.connectedScenes.count,
             mainCaptured ? 1 : 0,
             extScene ? 1 : 0,
             extScreen ? 1 : 0,
             sceneDesc.UTF8String);
    MarathonIOS_LogLine("TVMODE", buf);
}

static CAMetalLayer *FindCAMetalLayerInView(UIView *view) {
    if (!view) return nil;
    if ([view.layer isKindOfClass:[CAMetalLayer class]]) {
        return (CAMetalLayer *)view.layer;
    }
    for (CALayer *sublayer in view.layer.sublayers) {
        if ([sublayer isKindOfClass:[CAMetalLayer class]]) {
            return (CAMetalLayer *)sublayer;
        }
    }
    return nil;
}

static UIView *FindMetalLayerViewInTree(UIView *root, UIView *excluded) {
    if (!root || root == excluded) return nil;
    if (FindCAMetalLayerInView(root) != nil) {
        return root;
    }
    for (UIView *sub in root.subviews) {
        if (sub == excluded) continue;
        UIView *nested = FindMetalLayerViewInTree(sub, excluded);
        if (nested) return nested;
    }
    return nil;
}

static UIView *FindGameMetalView(UIView *overlaySelf) {
    // 1. In SDL3 UIKit, rootViewController.view is often SDL_uikitmetalview itself (overlaySelf.superview)!
    UIView *hostView = overlaySelf.superview;
    if (hostView && hostView != overlaySelf) {
        UIView *found = FindMetalLayerViewInTree(hostView, overlaySelf);
        if (found) return found;
    }
    // 2. Scan the entire iPhone UIWindow
    if (overlaySelf.window) {
        UIView *found = FindMetalLayerViewInTree(overlaySelf.window, overlaySelf);
        if (found) return found;
    }
    // 3. Fallback across all Application-role UIWindows (covers LiveContainer / multi-window wrappers)
    for (UIScene *scene in [UIApplication sharedApplication].connectedScenes) {
        if (![scene isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)scene;
        if (![ws.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) continue;
        for (UIWindow *w in ws.windows) {
            UIView *found = FindMetalLayerViewInTree(w, overlaySelf);
            if (found) return found;
        }
    }
    return nil;
}

// ============================================================================
// Direct Multi-Touch Tracking Slot
// ============================================================================
struct TrackedTouchSlot {
    __unsafe_unretained UITouch *touch;
    TouchRole role;
    __unsafe_unretained Sonic06PadButton *activeButton;
    NSInteger quickPillId;
    NSInteger dropdownRow;
};

// ============================================================================
// Main Virtual Controller Overlay View (Direct Multi-Touch Engine)
// ============================================================================
@interface MarathonTouchOverlayView : UIView {
    TrackedTouchSlot _slots[kMaxTrackedTouches];
}
@property (nonatomic, strong) UIImpactFeedbackGenerator *lightTapHaptic;
@property (nonatomic, strong) UIImpactFeedbackGenerator *buttonTapHaptic;
@property (nonatomic, strong) UIImpactFeedbackGenerator *tvHeavyTapHaptic;
@property (nonatomic, strong) UIImpactFeedbackGenerator *tvRigidTapHaptic;
@property (nonatomic, assign) BOOL leftStickAtOuterRim;
@property (nonatomic, strong) CHHapticEngine *rumbleEngine;
@property (nonatomic, assign) BOOL rumbleReady;

@property (nonatomic, strong) Sonic06TVGamepadBackdropView *tvBackdropView;
@property (nonatomic, strong) UIView *controlsContainer;
@property (nonatomic, strong) Sonic06StickView *leftStickView;
@property (nonatomic, strong) Sonic06DPadView *dpadView;
@property (nonatomic, strong) UIView *cameraGhostRing;

@property (nonatomic, strong) Sonic06PadButton *btnA;
@property (nonatomic, strong) Sonic06PadButton *btnB;
@property (nonatomic, strong) Sonic06PadButton *btnX;
@property (nonatomic, strong) Sonic06PadButton *btnY;
@property (nonatomic, strong) Sonic06PadButton *btnLB;
@property (nonatomic, strong) Sonic06PadButton *btnRB;
@property (nonatomic, strong) Sonic06PadButton *btnLT;
@property (nonatomic, strong) Sonic06PadButton *btnRT;
@property (nonatomic, strong) Sonic06PadButton *btnBack;
@property (nonatomic, strong) Sonic06PadButton *btnStart;
@property (nonatomic, strong) NSArray<Sonic06PadButton *> *abxyButtons;
@property (nonatomic, strong) NSArray<Sonic06PadButton *> *otherButtons;
@property (nonatomic, strong) NSArray<Sonic06PadButton *> *allButtons;

// Multifunction Clockwork Gear Button & Quick-HUD Drawer
@property (nonatomic, strong) Sonic06GearMenuButton *gearButton;
@property (nonatomic, strong) UIView *quickBarView;
@property (nonatomic, strong) Sonic06QuickBarPill *pillOpacity;
@property (nonatomic, strong) Sonic06QuickBarPill *pillHaptics;
@property (nonatomic, strong) Sonic06QuickBarPill *pillAutoFade;
@property (nonatomic, strong) Sonic06AudioModeButton *audioModeButton;
@property (nonatomic, strong) Sonic06AudioDropdownView *audioDropdownView;
@property (nonatomic, strong) Sonic06TVModeButton *tvModeButton;
@property (nonatomic, strong) Sonic06TwoPlayersButton *twoPlayersButton;
@property (nonatomic, strong) NSArray<Sonic06QuickBarPill *> *quickPills;

// Local 2-Player Multiplayer ("Abbina" / "Connesso" pill + QR Pairing Modal)
@property (nonatomic, strong) UIView *p2StatusPillView;
@property (nonatomic, strong) UIView *p2StatusDotView;
@property (nonatomic, strong) UILabel *p2StatusLabel;
@property (nonatomic, strong) UIView *p2PairingBackdropView;
@property (nonatomic, strong) UIView *p2PairingCardView;
@property (nonatomic, strong) UIView *p2QrFrameView;
@property (nonatomic, strong) UIImageView *p2QrImageView;
@property (nonatomic, strong) UILabel *p2CardTitleLabel;
@property (nonatomic, strong) UILabel *p2CardSubLabel;
@property (nonatomic, strong) UILabel *p2CardUrlLabel;
@property (nonatomic, strong) UILabel *p2CardCopyBtn;
@property (nonatomic, strong) UILabel *p2CardCloseBtn;
@property (nonatomic, assign) BOOL twoPlayerEnabled;
@property (nonatomic, assign) BOOL p2ServerRunning;
@property (nonatomic, assign) BOOL p2ClientConnected;
@property (nonatomic, assign) BOOL p2VideoStreaming;
@property (nonatomic, assign) BOOL p2PairingModalOpen;
@property (nonatomic, assign) BOOL p2ConnectedPillDismissed;
@property (nonatomic, copy) NSString *p2CurrentUrl;
@property (nonatomic, strong) NSTimer *p2ConnectedAutoHideTimer;

// TV Mode Sound Routing & Long-Press Dropdown state
@property (nonatomic, assign) NSInteger tvAudioMode; // 0=TV, 1=iPhone, 2=3D Split
@property (nonatomic, assign) BOOL audioDropdownOpen;
@property (nonatomic, assign) BOOL audioLongPressTriggered;
@property (nonatomic, assign) CGPoint audioTouchStartPoint;
@property (nonatomic, strong) NSTimer *audioLongPressTimer;

// Sleek Toast Banner (AirPlay/HDMI/2P feedback)
@property (nonatomic, strong) UILabel *toastLabel;
@property (nonatomic, strong) NSTimer *toastTimer;

// Crash-safe AirPlay / HDMI TV Mode state
@property (nonatomic, assign) BOOL tvGamepadMode;
@property (nonatomic, assign) BOOL tvDisplayAvailable;
@property (nonatomic, assign) BOOL tvModeSuspendedForBackground;
@property (nonatomic, assign) uint64_t tvResumeGeneration;
@property (nonatomic, strong) UIWindow *tvExternalWindow;
@property (nonatomic, strong) UIViewController *tvExternalRootVC;
@property (nonatomic, weak) UIWindow *tvPhoneWindow;
@property (nonatomic, weak) UIViewController *tvPhoneRootVC;
@property (nonatomic, strong) UIView *tvPhoneHostView;
@property (nonatomic, strong) UIView *tvMovedMetalView;
@property (nonatomic, weak) UIView *tvOriginalMetalSuperview;
@property (nonatomic, assign) BOOL tvMetalWasRootVCView;
@property (nonatomic, assign) BOOL tvOverlayWasInMetalView;
@property (nonatomic, assign) BOOL tvOriginalMetalUserInteraction;
@property (nonatomic, assign) CGRect tvOriginalMetalFrame;
@property (nonatomic, assign) UIViewAutoresizing tvOriginalMetalAutoresizing;
@property (nonatomic, assign) CGFloat tvOriginalMetalScale;

@property (nonatomic, assign) BOOL quickBarOpen;
@property (nonatomic, assign) CGFloat preferredOpacity;
@property (nonatomic, assign) BOOL hapticsEnabled;
@property (nonatomic, assign) NSInteger autoFadeSeconds; // 0 = Off, 4 = 4s, 8 = 8s
@property (nonatomic, assign) BOOL isIdleFaded;
@property (nonatomic, strong) NSTimer *idleFadeTimer;

@property (nonatomic, assign) CGPoint leftStickOrigin;
@property (nonatomic, assign) CGPoint rightStickOrigin;
@property (nonatomic, assign) CGRect leftStickZone;
@property (nonatomic, assign) CGRect dpadHitZone;
@property (nonatomic, assign) CGRect abxyClusterZone;
@property (nonatomic, assign) CGRect rightCameraZone;
@property (nonatomic, assign) CGRect gearHitZone;
@property (nonatomic, assign) BOOL isCompactLayout;
@property (nonatomic, assign) int activeTheme;
@property (nonatomic, strong) NSMutableSet<UITouch *> *retainedTouches;
@property (nonatomic, assign) CGSize lastConfiguredBoundsSize;

- (void)applyTheme:(int)theme animated:(BOOL)animated;
- (void)playRumbleHaptic:(float)intensity sharpness:(float)sharpness;
- (void)resetAllInputs;
- (void)updateFPSOverlayAnchor;
- (void)toggleQuickBarOpen:(BOOL)open animated:(BOOL)animated;
- (void)setAudioDropdownOpen:(BOOL)open animated:(BOOL)animated;
- (void)selectTVAudioMode:(NSInteger)mode showToast:(BOOL)showToast;
- (void)handleP2StateChangedRunning:(BOOL)running connected:(BOOL)connected url:(NSString *)url videoStreaming:(BOOL)streaming;
- (void)toggleTwoPlayerMode;
- (void)setP2PairingModalOpen:(BOOL)open animated:(BOOL)animated;
- (void)refreshP2StatusPillAnimated:(BOOL)animated;
- (void)updateP2FloatingFrames;
- (void)copyP2LinkToPasteboard;
- (void)wakeControlsAnimated:(BOOL)animated;
- (void)scheduleIdleFadeTimer;
- (void)showToast:(NSString *)message duration:(NSTimeInterval)seconds;
- (void)refreshExternalDisplayAvailabilitySilent:(BOOL)silent;
- (void)enableTVMode;
- (void)disableTVModeWithNotify:(BOOL)notify;
- (void)toggleTVMode;
@end

static void ConfigureInstantTouchDelivery(UIWindow *keyWin, UIView *hostView);
static __weak MarathonTouchOverlayView *g_p2CallbackOverlay = nil;

static void OnMarathonP2StateChanged(bool serverRunning, bool p2Connected, const char *url, bool videoStreaming) {
    MarathonTouchOverlayView *overlay = g_p2CallbackOverlay;
    if (!overlay) return;
    NSString *urlStr = (url && url[0] != '\0') ? [NSString stringWithUTF8String:url] : nil;
    [overlay handleP2StateChangedRunning:(serverRunning ? YES : NO)
                               connected:(p2Connected ? YES : NO)
                                     url:urlStr
                          videoStreaming:(videoStreaming ? YES : NO)];
}

@implementation MarathonTouchOverlayView

- (instancetype)initWithFrame:(CGRect)frame {
    self = [super initWithFrame:frame];
    if (self) {
        self.backgroundColor = [UIColor clearColor];
        self.multipleTouchEnabled = YES;
        self.exclusiveTouch = NO;
        self.layer.allowsGroupOpacity = NO;
        _activeTheme = g_currentTheme.load(std::memory_order_relaxed);
        _p2CurrentUrl = @"http://172.20.10.1:8765";
        _retainedTouches = [NSMutableSet setWithCapacity:kMaxTrackedTouches];
        _lastConfiguredBoundsSize = CGSizeZero;
        for (int i = 0; i < kMaxTrackedTouches; ++i) {
            _slots[i] = { nullptr, kRoleNone, nullptr, 0, -1 };
        }

        [self loadSavedPreferences];
        [self setupHaptics];
        [self buildControls];
        [self applyTheme:_activeTheme animated:NO];
        [self refreshQuickBarLabels];
        [self observePhysicalControllers];
        [self observeExternalDisplayAndLifecycle];
        [self refreshExternalDisplayAvailabilitySilent:YES];

        // Register real-time callback from local 2P Wi-Fi/Hotspot server
        g_p2CallbackOverlay = self;
        MarathonIOS_P2SetStateCallback(&OnMarathonP2StateChanged);
        MarathonIOS_P2SetCharacterTheme(_activeTheme);
        _p2ServerRunning = MarathonIOS_P2IsServerRunning() ? YES : NO;
        _p2ClientConnected = MarathonIOS_P2IsConnected() ? YES : NO;
        _p2VideoStreaming = MarathonIOS_P2IsVideoStreaming() ? YES : NO;
        if (_p2ServerRunning || _p2ClientConnected) {
            char urlBuf[128] = {};
            MarathonIOS_P2GetURL(urlBuf, sizeof(urlBuf));
            if (urlBuf[0] != '\0') {
                _p2CurrentUrl = [NSString stringWithUTF8String:urlBuf];
            }
            _twoPlayerEnabled = YES;
            [self refreshP2StatusPillAnimated:NO];
        }

        // Keep root overlay alpha = 1.0 so hitTest: ALWAYS catches taps to wake faded controls!
        self.alpha = 1.0;
        self.controlsContainer.alpha = self.preferredOpacity;
        [self scheduleIdleFadeTimer];
    }
    return self;
}

- (void)dealloc {
    if (g_p2CallbackOverlay == self) {
        g_p2CallbackOverlay = nil;
        MarathonIOS_P2SetStateCallback(nullptr);
    }
    [_idleFadeTimer invalidate];
    _idleFadeTimer = nil;
    [_toastTimer invalidate];
    _toastTimer = nil;
    [_audioLongPressTimer invalidate];
    _audioLongPressTimer = nil;
    [_p2ConnectedAutoHideTimer invalidate];
    _p2ConnectedAutoHideTimer = nil;
    [[NSNotificationCenter defaultCenter] removeObserver:self];
}

- (void)loadSavedPreferences {
    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    if ([ud objectForKey:kPrefOverlayOpacity] != nil) {
        double savedOp = [ud doubleForKey:kPrefOverlayOpacity];
        self.preferredOpacity = static_cast<CGFloat>(std::fmax(0.25, std::fmin(1.0, savedOp)));
    } else {
        self.preferredOpacity = 0.80;
    }
    if ([ud objectForKey:kPrefHapticsEnabled] != nil) {
        self.hapticsEnabled = [ud boolForKey:kPrefHapticsEnabled];
    } else {
        self.hapticsEnabled = YES;
    }
    if ([ud objectForKey:kPrefAutoFadeSeconds] != nil) {
        NSInteger sec = [ud integerForKey:kPrefAutoFadeSeconds];
        self.autoFadeSeconds = (sec == 4 || sec == 8) ? sec : 0;
    } else {
        self.autoFadeSeconds = 4;
    }
    if ([ud objectForKey:kPrefTVAudioMode] != nil) {
        NSInteger savedAudio = [ud integerForKey:kPrefTVAudioMode];
        self.tvAudioMode = (savedAudio >= MARATHON_TV_AUDIO_TV && savedAudio <= MARATHON_TV_AUDIO_3D_SPLIT)
            ? savedAudio
            : MARATHON_TV_AUDIO_TV;
    } else {
        self.tvAudioMode = MARATHON_TV_AUDIO_TV;
    }
    MarathonIOS_SetTVAudioMode(static_cast<int>(self.tvAudioMode));
}

- (void)setupHaptics {
    // Ultra-fast pre-warmed UIImpactFeedbackGenerators (0-allocation, zero XPC stall on button taps!)
    self.lightTapHaptic = [[UIImpactFeedbackGenerator alloc] initWithStyle:UIImpactFeedbackStyleLight];
    self.buttonTapHaptic = [[UIImpactFeedbackGenerator alloc] initWithStyle:UIImpactFeedbackStyleMedium];
    self.tvHeavyTapHaptic = [[UIImpactFeedbackGenerator alloc] initWithStyle:UIImpactFeedbackStyleHeavy];
    self.tvRigidTapHaptic = [[UIImpactFeedbackGenerator alloc] initWithStyle:UIImpactFeedbackStyleRigid];
    [self.lightTapHaptic prepare];
    [self.buttonTapHaptic prepare];
    [self.tvHeavyTapHaptic prepare];
    [self.tvRigidTapHaptic prepare];

    // CoreHaptics engine reserved asynchronously ONLY for Xbox 360 rumble forwarding
    if (![CHHapticEngine capabilitiesForHardware].supportsHaptics) return;
    NSError *err = nil;
    self.rumbleEngine = [[CHHapticEngine alloc] initAndReturnError:&err];
    if (err || !self.rumbleEngine) return;

    // CRITICAL: playsHapticsOnly = YES prevents any conflict with AVAudioSession / CoreAudio game audio!
    self.rumbleEngine.playsHapticsOnly = YES;

    __weak typeof(self) weakSelf = self;
    self.rumbleEngine.stoppedHandler = ^(CHHapticEngineStoppedReason reason) {
        (void)reason;
        weakSelf.rumbleReady = NO;
    };
    self.rumbleEngine.resetHandler = ^{
        [weakSelf.rumbleEngine startWithCompletionHandler:^(NSError *startErr) {
            weakSelf.rumbleReady = (startErr == nil);
        }];
    };
    [self.rumbleEngine startWithCompletionHandler:^(NSError *startErr) {
        weakSelf.rumbleReady = (startErr == nil);
    }];
}

- (void)triggerFastTapHaptic:(BOOL)isPrimaryFaceButton {
    if (!self.hapticsEnabled) return;
    const uint64_t nowMs = TouchMonotonicNowMs();
    const uint64_t minIntervalMs = self.tvGamepadMode ? 16 : 28;
    uint64_t last = g_lastTapHapticMs.load(std::memory_order_relaxed);
    if (nowMs - last < minIntervalMs) return;
    if (!g_lastTapHapticMs.compare_exchange_strong(last, nowMs, std::memory_order_relaxed)) return;

    if (self.tvGamepadMode) {
        // Eyes-free TV Mode: unmistakable Heavy/Rigid Taptic feedback so thumbs feel every button without looking
        if (isPrimaryFaceButton) {
            [self.tvHeavyTapHaptic impactOccurredWithIntensity:1.0];
            [self.tvHeavyTapHaptic prepare];
        } else {
            [self.tvRigidTapHaptic impactOccurredWithIntensity:0.95];
            [self.tvRigidTapHaptic prepare];
        }
        return;
    }

    if (isPrimaryFaceButton) {
        [self.buttonTapHaptic impactOccurredWithIntensity:0.54];
    } else {
        [self.lightTapHaptic impactOccurredWithIntensity:0.42];
    }
}

- (void)triggerTVTactileDetentWithIntensity:(CGFloat)intensity {
    if (!self.hapticsEnabled || !self.tvGamepadMode) return;
    const uint64_t nowMs = TouchMonotonicNowMs();
    uint64_t last = g_lastTapHapticMs.load(std::memory_order_relaxed);
    if (nowMs - last < 16) return;
    if (!g_lastTapHapticMs.compare_exchange_strong(last, nowMs, std::memory_order_relaxed)) return;
    [self.tvRigidTapHaptic impactOccurredWithIntensity:intensity];
    [self.tvRigidTapHaptic prepare];
}

- (void)playRumbleHaptic:(float)intensity sharpness:(float)sharpness {
    if (!self.hapticsEnabled || !self.rumbleEngine || !self.rumbleReady) return;
    float finalIntensity = self.tvGamepadMode ? std::fmin(1.0f, intensity * 1.25f) : intensity;
    CHHapticEventParameter *pInt = [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticIntensity value:finalIntensity];
    CHHapticEventParameter *pSharp = [[CHHapticEventParameter alloc] initWithParameterID:CHHapticEventParameterIDHapticSharpness value:sharpness];
    CHHapticEvent *ev = [[CHHapticEvent alloc] initWithEventType:CHHapticEventTypeHapticTransient parameters:@[pInt, pSharp] relativeTime:0];
    NSError *err = nil;
    CHHapticPattern *pat = [[CHHapticPattern alloc] initWithEvents:@[ev] parameters:@[] error:&err];
    if (err || !pat) return;
    id<CHHapticPatternPlayer> player = [self.rumbleEngine createPlayerWithPattern:pat error:&err];
    if (!err && player) {
        [player startAtTime:CHHapticTimeImmediate error:nil];
    }
}

- (Sonic06PadButton *)makeButton:(NSString *)title tag:(NSInteger)tag fontSize:(CGFloat)fontSize pill:(BOOL)pill abxy:(BOOL)isABXY xboxDot:(UIColor *)dotColor {
    Sonic06PadButton *btn = [[Sonic06PadButton alloc] initWithFrame:CGRectZero];
    btn.padTag = tag;
    btn.isPillStyle = pill;
    btn.isABXY = isABXY;
    btn.xboxDotColor = dotColor;
    btn.titleLabel.text = title;
    btn.titleLabel.font = [UIFont systemFontOfSize:fontSize weight:UIFontWeightHeavy];
    [self.controlsContainer addSubview:btn];
    return btn;
}

- (Sonic06QuickBarPill *)makeQuickPillWithId:(NSInteger)pillId {
    Sonic06QuickBarPill *pill = [[Sonic06QuickBarPill alloc] initWithFrame:CGRectZero];
    pill.pillId = pillId;
    [self.quickBarView addSubview:pill];
    return pill;
}

- (void)buildControls {
    // Dedicated full-screen controller backdrop (hidden until TV Mode is active!)
    self.tvBackdropView = [[Sonic06TVGamepadBackdropView alloc] initWithFrame:self.bounds];
    self.tvBackdropView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    self.tvBackdropView.hidden = YES;
    self.tvBackdropView.alpha = 0.0;
    [self addSubview:self.tvBackdropView];

    // Container for all opacity-managed & auto-fading virtual controller visuals
    self.controlsContainer = [[UIView alloc] initWithFrame:self.bounds];
    self.controlsContainer.userInteractionEnabled = NO;
    self.controlsContainer.backgroundColor = [UIColor clearColor];
    self.controlsContainer.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    self.controlsContainer.layer.allowsGroupOpacity = NO;
    [self addSubview:self.controlsContainer];

    self.leftStickView = [[Sonic06StickView alloc] initWithFrame:CGRectZero];
    [self.controlsContainer addSubview:self.leftStickView];

    self.dpadView = [[Sonic06DPadView alloc] initWithFrame:CGRectZero];
    [self.controlsContainer addSubview:self.dpadView];

    self.cameraGhostRing = [[UIView alloc] initWithFrame:CGRectMake(0, 0, 52, 52)];
    self.cameraGhostRing.userInteractionEnabled = NO;
    self.cameraGhostRing.layer.cornerRadius = 26;
    self.cameraGhostRing.layer.borderWidth = 1.6;
    self.cameraGhostRing.backgroundColor = [UIColor clearColor];
    self.cameraGhostRing.alpha = 0.0;
    [self.controlsContainer addSubview:self.cameraGhostRing];

    self.btnA = [self makeButton:@"A" tag:kBtnA fontSize:18 pill:NO abxy:YES xboxDot:[UIColor colorWithRed:0.22 green:0.88 blue:0.38 alpha:0.95]];
    self.btnB = [self makeButton:@"B" tag:kBtnB fontSize:18 pill:NO abxy:YES xboxDot:[UIColor colorWithRed:0.98 green:0.26 blue:0.26 alpha:0.95]];
    self.btnX = [self makeButton:@"X" tag:kBtnX fontSize:18 pill:NO abxy:YES xboxDot:[UIColor colorWithRed:0.22 green:0.62 blue:1.00 alpha:0.95]];
    self.btnY = [self makeButton:@"Y" tag:kBtnY fontSize:18 pill:NO abxy:YES xboxDot:[UIColor colorWithRed:1.00 green:0.82 blue:0.18 alpha:0.95]];

    self.btnLB = [self makeButton:@"LB" tag:kBtnLB fontSize:13 pill:YES abxy:NO xboxDot:nil];
    self.btnLT = [self makeButton:@"LT" tag:kTagLT fontSize:13 pill:YES abxy:NO xboxDot:nil];
    self.btnRB = [self makeButton:@"RB" tag:kBtnRB fontSize:13 pill:YES abxy:NO xboxDot:nil];
    self.btnRT = [self makeButton:@"RT" tag:kTagRT fontSize:13 pill:YES abxy:NO xboxDot:nil];

    self.btnBack  = [self makeButton:@"BACK"  tag:kBtnBack  fontSize:11 pill:YES abxy:NO xboxDot:nil];
    self.btnStart = [self makeButton:@"START" tag:kBtnStart fontSize:11 pill:YES abxy:NO xboxDot:nil];

    self.abxyButtons = @[ self.btnA, self.btnB, self.btnX, self.btnY ];
    self.otherButtons = @[ self.btnLB, self.btnLT, self.btnRB, self.btnRT, self.btnBack, self.btnStart ];
    self.allButtons = @[
        self.btnA, self.btnB, self.btnX, self.btnY,
        self.btnLB, self.btnLT, self.btnRB, self.btnRT,
        self.btnBack, self.btnStart
    ];

    // Top-Center Multifunction Clockwork Gear Button (centered cleanly between BACK and START)
    self.gearButton = [[Sonic06GearMenuButton alloc] initWithFrame:CGRectZero];
    [self.controlsContainer addSubview:self.gearButton];

    // Quick-HUD Drawer mounted directly on self (expands cleanly BELOW the Gear Button!)
    self.quickBarView = [[UIView alloc] initWithFrame:CGRectZero];
    self.quickBarView.userInteractionEnabled = NO;
    self.quickBarView.backgroundColor = [UIColor colorWithRed:0.05 green:0.06 blue:0.10 alpha:0.88];
    self.quickBarView.layer.borderWidth = 1.4;
    self.quickBarView.layer.shadowRadius = 10.0;
    self.quickBarView.layer.shadowOpacity = 0.45;
    self.quickBarView.layer.shadowOffset = CGSizeZero;
    self.quickBarView.alpha = 0.0;
    self.quickBarView.hidden = YES;
    [self addSubview:self.quickBarView];

    self.pillOpacity  = [self makeQuickPillWithId:kQuickPillOpacity];
    self.pillHaptics  = [self makeQuickPillWithId:kQuickPillHaptics];
    self.pillAutoFade = [self makeQuickPillWithId:kQuickPillAutoFade];
    self.quickPills = @[ self.pillOpacity, self.pillHaptics, self.pillAutoFade ];

    self.audioModeButton = [[Sonic06AudioModeButton alloc] initWithFrame:CGRectZero];
    self.audioModeButton.audioMode = self.tvAudioMode;
    self.audioModeButton.hidden = YES; // Shown exclusively when TV Mode is active
    [self.quickBarView addSubview:self.audioModeButton];

    self.tvModeButton = [[Sonic06TVModeButton alloc] initWithFrame:CGRectZero];
    [self.quickBarView addSubview:self.tvModeButton];

    self.twoPlayersButton = [[Sonic06TwoPlayersButton alloc] initWithFrame:CGRectZero];
    [self.quickBarView addSubview:self.twoPlayersButton];

    // Floating 2P Pairing / Connected Pill ("Abbina" / "Connesso") below Quick-HUD
    self.p2StatusPillView = [[UIView alloc] initWithFrame:CGRectZero];
    self.p2StatusPillView.userInteractionEnabled = NO;
    self.p2StatusPillView.backgroundColor = [UIColor colorWithRed:0.06 green:0.08 blue:0.14 alpha:0.94];
    self.p2StatusPillView.layer.borderWidth = 1.4;
    self.p2StatusPillView.layer.masksToBounds = YES;
    self.p2StatusPillView.alpha = 0.0;
    self.p2StatusPillView.hidden = YES;
    [self addSubview:self.p2StatusPillView];

    self.p2StatusDotView = [[UIView alloc] initWithFrame:CGRectZero];
    self.p2StatusDotView.userInteractionEnabled = NO;
    self.p2StatusDotView.layer.cornerRadius = 4.0;
    [self.p2StatusPillView addSubview:self.p2StatusDotView];

    self.p2StatusLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    self.p2StatusLabel.userInteractionEnabled = NO;
    self.p2StatusLabel.font = [UIFont systemFontOfSize:11.5 weight:UIFontWeightHeavy];
    self.p2StatusLabel.textColor = [UIColor whiteColor];
    self.p2StatusLabel.textAlignment = NSTextAlignmentCenter;
    self.p2StatusLabel.adjustsFontSizeToFitWidth = YES;
    self.p2StatusLabel.minimumScaleFactor = 0.78;
    [self.p2StatusPillView addSubview:self.p2StatusLabel];

    // Long-press Sound Dropdown ("tendina") mounted directly on self, directly below audioModeButton
    self.audioDropdownView = [[Sonic06AudioDropdownView alloc] initWithFrame:CGRectZero];
    self.audioDropdownView.selectedMode = self.tvAudioMode;
    self.audioDropdownView.alpha = 0.0;
    self.audioDropdownView.hidden = YES;
    [self addSubview:self.audioDropdownView];

    // Sleek Character-Themed QR Pairing Modal (Scan QR / Copy Link / Close)
    const BOOL it = MarathonIOSUseItalianLabels();
    self.p2PairingBackdropView = [[UIView alloc] initWithFrame:CGRectZero];
    self.p2PairingBackdropView.userInteractionEnabled = NO;
    self.p2PairingBackdropView.backgroundColor = [UIColor colorWithWhite:0.0 alpha:0.56];
    self.p2PairingBackdropView.alpha = 0.0;
    self.p2PairingBackdropView.hidden = YES;
    [self addSubview:self.p2PairingBackdropView];

    self.p2PairingCardView = [[UIView alloc] initWithFrame:CGRectZero];
    self.p2PairingCardView.userInteractionEnabled = NO;
    self.p2PairingCardView.backgroundColor = [UIColor colorWithRed:0.05 green:0.07 blue:0.13 alpha:0.96];
    self.p2PairingCardView.layer.cornerRadius = 18.0;
    self.p2PairingCardView.layer.borderWidth = 1.6;
    self.p2PairingCardView.layer.shadowRadius = 18.0;
    self.p2PairingCardView.layer.shadowOpacity = 0.55;
    self.p2PairingCardView.layer.shadowOffset = CGSizeMake(0.0, 6.0);
    [self.p2PairingBackdropView addSubview:self.p2PairingCardView];

    self.p2QrFrameView = [[UIView alloc] initWithFrame:CGRectZero];
    self.p2QrFrameView.userInteractionEnabled = NO;
    self.p2QrFrameView.backgroundColor = [UIColor whiteColor];
    self.p2QrFrameView.layer.cornerRadius = 12.0;
    self.p2QrFrameView.layer.masksToBounds = YES;
    [self.p2PairingCardView addSubview:self.p2QrFrameView];

    self.p2QrImageView = [[UIImageView alloc] initWithFrame:CGRectZero];
    self.p2QrImageView.userInteractionEnabled = NO;
    self.p2QrImageView.contentMode = UIViewContentModeScaleAspectFit;
    [self.p2QrFrameView addSubview:self.p2QrImageView];

    self.p2CardTitleLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    self.p2CardTitleLabel.userInteractionEnabled = NO;
    self.p2CardTitleLabel.text = it ? @"CONTROLLER 2P • ABBINA" : @"2P CONTROLLER • PAIRING";
    self.p2CardTitleLabel.font = [UIFont systemFontOfSize:13.0 weight:UIFontWeightHeavy];
    self.p2CardTitleLabel.textColor = [UIColor whiteColor];
    self.p2CardTitleLabel.adjustsFontSizeToFitWidth = YES;
    self.p2CardTitleLabel.minimumScaleFactor = 0.78;
    [self.p2PairingCardView addSubview:self.p2CardTitleLabel];

    self.p2CardSubLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    self.p2CardSubLabel.userInteractionEnabled = NO;
    self.p2CardSubLabel.text = it
        ? @"Inquadra il QR con Smartphone 2 (stesso Wi-Fi o Hotspot) o apri il link: include controller + video live!"
        : @"Scan this QR on Smartphone 2 (same Wi-Fi or Hotspot) or open the link: includes controller + live video!";
    self.p2CardSubLabel.font = [UIFont systemFontOfSize:10.5 weight:UIFontWeightMedium];
    self.p2CardSubLabel.textColor = [UIColor colorWithRed:0.78 green:0.84 blue:0.94 alpha:1.0];
    self.p2CardSubLabel.numberOfLines = 3;
    [self.p2PairingCardView addSubview:self.p2CardSubLabel];

    self.p2CardUrlLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    self.p2CardUrlLabel.userInteractionEnabled = NO;
    self.p2CardUrlLabel.text = @"http://172.20.10.1:8765";
    self.p2CardUrlLabel.font = [UIFont monospacedSystemFontOfSize:11.5 weight:UIFontWeightBold];
    self.p2CardUrlLabel.textColor = [UIColor colorWithRed:1.0 green:0.86 blue:0.38 alpha:1.0];
    self.p2CardUrlLabel.backgroundColor = [UIColor colorWithRed:0.02 green:0.03 blue:0.06 alpha:0.95];
    self.p2CardUrlLabel.textAlignment = NSTextAlignmentCenter;
    self.p2CardUrlLabel.layer.cornerRadius = 8.0;
    self.p2CardUrlLabel.layer.masksToBounds = YES;
    self.p2CardUrlLabel.layer.borderWidth = 1.0;
    self.p2CardUrlLabel.layer.borderColor = [UIColor colorWithWhite:1.0 alpha:0.16].CGColor;
    self.p2CardUrlLabel.adjustsFontSizeToFitWidth = YES;
    self.p2CardUrlLabel.minimumScaleFactor = 0.72;
    [self.p2PairingCardView addSubview:self.p2CardUrlLabel];

    self.p2CardCopyBtn = [[UILabel alloc] initWithFrame:CGRectZero];
    self.p2CardCopyBtn.userInteractionEnabled = NO;
    self.p2CardCopyBtn.text = it ? @"Copia Link" : @"Copy Link";
    self.p2CardCopyBtn.font = [UIFont systemFontOfSize:11.5 weight:UIFontWeightBold];
    self.p2CardCopyBtn.textColor = [UIColor whiteColor];
    self.p2CardCopyBtn.textAlignment = NSTextAlignmentCenter;
    self.p2CardCopyBtn.layer.cornerRadius = 9.0;
    self.p2CardCopyBtn.layer.masksToBounds = YES;
    [self.p2PairingCardView addSubview:self.p2CardCopyBtn];

    self.p2CardCloseBtn = [[UILabel alloc] initWithFrame:CGRectZero];
    self.p2CardCloseBtn.userInteractionEnabled = NO;
    self.p2CardCloseBtn.text = it ? @"Chiudi" : @"Close";
    self.p2CardCloseBtn.font = [UIFont systemFontOfSize:11.5 weight:UIFontWeightSemibold];
    self.p2CardCloseBtn.textColor = [UIColor colorWithWhite:0.92 alpha:1.0];
    self.p2CardCloseBtn.textAlignment = NSTextAlignmentCenter;
    self.p2CardCloseBtn.backgroundColor = [UIColor colorWithWhite:1.0 alpha:0.13];
    self.p2CardCloseBtn.layer.cornerRadius = 9.0;
    self.p2CardCloseBtn.layer.masksToBounds = YES;
    [self.p2PairingCardView addSubview:self.p2CardCloseBtn];

    // Sleek Toast Pill Banner (AirPlay / HDMI / Audio / 2P feedback)
    self.toastLabel = [[UILabel alloc] initWithFrame:CGRectZero];
    self.toastLabel.textAlignment = NSTextAlignmentCenter;
    self.toastLabel.font = [UIFont monospacedSystemFontOfSize:12.0 weight:UIFontWeightSemibold];
    self.toastLabel.textColor = [UIColor colorWithWhite:0.98 alpha:1.0];
    self.toastLabel.backgroundColor = [UIColor colorWithRed:0.05 green:0.06 blue:0.10 alpha:0.92];
    self.toastLabel.layer.borderWidth = 1.25;
    self.toastLabel.layer.masksToBounds = YES;
    self.toastLabel.numberOfLines = 1;
    self.toastLabel.adjustsFontSizeToFitWidth = YES;
    self.toastLabel.minimumScaleFactor = 0.72;
    self.toastLabel.userInteractionEnabled = NO;
    self.toastLabel.alpha = 0.0;
    self.toastLabel.hidden = YES;
    [self addSubview:self.toastLabel];
}

- (void)applyTheme:(int)theme animated:(BOOL)animated {
    self.activeTheme = theme;
    UIColor *primary = nil, *secondary = nil, *fill = nil, *knobFill = nil, *label = nil, *pressedFill = nil;
    GetPaletteForTheme(theme, &primary, &secondary, &fill, &knobFill, &label, &pressedFill);

    UIColor *barBg = nil;
    switch (theme) {
        case MARATHON_THEME_SHADOW:
            barBg = [UIColor colorWithRed:0.07 green:0.03 blue:0.05 alpha:0.90];
            break;
        case MARATHON_THEME_SILVER:
            barBg = [UIColor colorWithRed:0.05 green:0.14 blue:0.20 alpha:0.88];
            break;
        case MARATHON_THEME_SONIC:
        default:
            barBg = [UIColor colorWithRed:0.04 green:0.08 blue:0.18 alpha:0.90];
            break;
    }

    void (^applyBlock)(void) = ^{
        [self.leftStickView applyThemePrimary:primary secondary:secondary fill:fill knobFill:knobFill];
        [self.dpadView applyThemePrimary:primary secondary:secondary fill:fill];
        self.cameraGhostRing.layer.borderColor = [primary colorWithAlphaComponent:0.72].CGColor;
        for (Sonic06PadButton *btn in self.allButtons) {
            [btn applyThemePrimary:primary secondary:secondary fill:fill pressedFill:pressedFill labelColor:label];
        }
        [self.tvBackdropView applyTheme:theme];
        [self.gearButton applyTheme:theme];
        self.quickBarView.backgroundColor = barBg;
        self.quickBarView.layer.borderColor = [primary colorWithAlphaComponent:0.86].CGColor;
        self.quickBarView.layer.shadowColor = primary.CGColor;
        for (Sonic06QuickBarPill *pill in self.quickPills) {
            [pill applyThemePrimary:primary secondary:secondary];
        }
        [self.audioModeButton applyThemePrimary:primary secondary:secondary];
        [self.audioDropdownView applyThemePrimary:primary secondary:secondary bg:barBg];
        [self.tvModeButton applyThemePrimary:primary secondary:secondary];
        [self.twoPlayersButton applyThemePrimary:primary secondary:secondary];
        self.p2PairingCardView.backgroundColor = [barBg colorWithAlphaComponent:0.97];
        self.p2PairingCardView.layer.borderColor = [primary colorWithAlphaComponent:0.90].CGColor;
        self.p2PairingCardView.layer.shadowColor = primary.CGColor;
        self.p2CardCopyBtn.backgroundColor = [primary colorWithAlphaComponent:0.92];
        self.toastLabel.backgroundColor = barBg;
        self.toastLabel.layer.borderColor = [primary colorWithAlphaComponent:0.90].CGColor;
    };

    if (animated) {
        [UIView animateWithDuration:0.35 animations:applyBlock];
    } else {
        applyBlock();
    }
}

- (void)refreshQuickBarLabels {
    const BOOL it = MarathonIOSUseItalianLabels();
    int pct = static_cast<int>(std::lround(self.preferredOpacity * 100.0));

    // In TV Mode hide Opacity & Auto-Fade pills and reveal the Sound Routing button
    self.pillOpacity.hidden     = self.tvGamepadMode;
    self.pillAutoFade.hidden    = self.tvGamepadMode;
    self.audioModeButton.hidden = !self.tvGamepadMode;

    self.pillOpacity.titleLabel.text = [NSString stringWithFormat:(it ? @"Opacità %d%%" : @"Opacity %d%%"), pct];
    self.pillOpacity.activeHighlight = (pct >= 75);

    self.pillHaptics.titleLabel.text = self.hapticsEnabled
        ? (it ? @"Aptica Sì" : @"Haptics ON")
        : (it ? @"Aptica No" : @"Haptics OFF");
    self.pillHaptics.activeHighlight = self.hapticsEnabled;

    if (self.autoFadeSeconds > 0) {
        self.pillAutoFade.titleLabel.text = [NSString stringWithFormat:(it ? @"Sfuma %lds" : @"Fade %lds"), (long)self.autoFadeSeconds];
        self.pillAutoFade.activeHighlight = YES;
    } else {
        self.pillAutoFade.titleLabel.text = it ? @"Sfuma Off" : @"Fade Off";
        self.pillAutoFade.activeHighlight = NO;
    }

    self.audioModeButton.audioMode = self.tvAudioMode;
    self.audioModeButton.dropdownOpen = self.audioDropdownOpen;
    self.audioDropdownView.selectedMode = self.tvAudioMode;

    self.tvModeButton.available = self.tvDisplayAvailable;
    self.tvModeButton.active = self.tvGamepadMode;

    self.twoPlayersButton.active = self.twoPlayerEnabled;
    self.twoPlayersButton.connected = self.p2ClientConnected;
}

- (void)updateToastFrame {
    CGFloat w = self.bounds.size.width;
    if (w <= 0.0) return;
    CGSize fit = [self.toastLabel sizeThatFits:CGSizeMake(w - 48.0, 32.0)];
    CGFloat toastW = MIN(w - 32.0, MAX(180.0, fit.width + 26.0));
    CGFloat toastH = self.isCompactLayout ? 30.0 : 34.0;
    CGFloat toastX = (w - toastW) * 0.5;
    CGFloat toastY = (self.audioDropdownOpen && !self.audioDropdownView.hidden)
        ? (CGRectGetMaxY(self.audioDropdownView.frame) + 10.0)
        : ((self.quickBarOpen && !self.quickBarView.hidden)
            ? (CGRectGetMaxY(self.quickBarView.frame) + 10.0)
            : (CGRectGetMaxY(self.gearButton.frame) + 12.0));
    if (!self.p2StatusPillView.hidden && self.p2StatusPillView.alpha > 0.25) {
        toastY = MAX(toastY, CGRectGetMaxY(self.p2StatusPillView.frame) + 8.0);
    }
    self.toastLabel.frame = CGRectMake(toastX, toastY, toastW, toastH);
    self.toastLabel.layer.cornerRadius = toastH * 0.5;
}

- (void)showToast:(NSString *)message duration:(NSTimeInterval)seconds {
    if (message.length == 0) return;
    [self.toastTimer invalidate];
    self.toastTimer = nil;

    self.toastLabel.text = [NSString stringWithFormat:@"  %@  ", message];
    self.toastLabel.hidden = NO;
    [self updateToastFrame];
    [self bringSubviewToFront:self.toastLabel];

    [UIView animateWithDuration:0.18 animations:^{
        self.toastLabel.alpha = 1.0;
    }];

    __weak typeof(self) weakSelf = self;
    self.toastTimer = [NSTimer scheduledTimerWithTimeInterval:seconds repeats:NO block:^(NSTimer * _Nonnull timer) {
        (void)timer;
        MarathonTouchOverlayView *strongSelf = weakSelf;
        if (!strongSelf) return;
        [UIView animateWithDuration:0.25 animations:^{
            strongSelf.toastLabel.alpha = 0.0;
        } completion:^(BOOL finished) {
            (void)finished;
            if (strongSelf.toastLabel.alpha < 0.05) {
                strongSelf.toastLabel.hidden = YES;
            }
        }];
    }];
}

- (void)applyControlsOpacityAnimated:(BOOL)animated {
    CGFloat activeAlpha = self.tvGamepadMode ? 1.0 : self.preferredOpacity;
    CGFloat targetAlpha = (self.isIdleFaded && !self.tvGamepadMode) ? 0.0 : activeAlpha;
    if (targetAlpha >= 0.01) {
        self.controlsContainer.hidden = NO;
    }
    NSTimeInterval dur = animated ? (targetAlpha < 0.01 ? 0.60 : 0.20) : 0.0;
    [UIView animateWithDuration:dur
                          delay:0.0
                        options:(UIViewAnimationOptionBeginFromCurrentState | UIViewAnimationOptionAllowUserInteraction)
                     animations:^{
        self.controlsContainer.alpha = targetAlpha;
    } completion:^(BOOL finished) {
        if (finished && self.isIdleFaded && !self.tvGamepadMode && self.controlsContainer.alpha < 0.01) {
            // Hiding the faded container lets backboardd bypass UIKit compositing & enter Direct-to-Display scanout!
            self.controlsContainer.hidden = YES;
        }
    }];
}

- (BOOL)hasAnyActiveTouch {
    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        if (_slots[i].touch != nullptr) return YES;
    }
    return NO;
}

- (void)scheduleIdleFadeTimer {
    [self.idleFadeTimer invalidate];
    self.idleFadeTimer = nil;

    if (self.tvGamepadMode || self.autoFadeSeconds <= 0 || self.hidden || self.quickBarOpen || [self hasAnyActiveTouch]) {
        return;
    }

    __weak typeof(self) weakSelf = self;
    self.idleFadeTimer = [NSTimer scheduledTimerWithTimeInterval:static_cast<NSTimeInterval>(self.autoFadeSeconds)
                                                         repeats:NO
                                                           block:^(NSTimer * _Nonnull timer) {
        (void)timer;
        MarathonTouchOverlayView *strongSelf = weakSelf;
        if (!strongSelf) return;
        if (strongSelf.tvGamepadMode || strongSelf.autoFadeSeconds <= 0 || strongSelf.hidden || strongSelf.quickBarOpen || [strongSelf hasAnyActiveTouch]) {
            return;
        }
        strongSelf.isIdleFaded = YES;
        [strongSelf applyControlsOpacityAnimated:YES];
    }];
}

- (void)wakeControlsAnimated:(BOOL)animated {
    if (self.hidden) return;
    [self.idleFadeTimer invalidate];
    self.idleFadeTimer = nil;

    CGFloat activeAlpha = self.tvGamepadMode ? 1.0 : self.preferredOpacity;
    BOOL wasFaded = self.isIdleFaded || (self.controlsContainer.alpha < activeAlpha - 0.03);
    self.isIdleFaded = NO;
    if (wasFaded) {
        [self applyControlsOpacityAnimated:animated];
    }
    if (!self.tvGamepadMode && !self.quickBarOpen && ![self hasAnyActiveTouch]) {
        [self scheduleIdleFadeTimer];
    }
}

- (void)toggleQuickBarOpen:(BOOL)open animated:(BOOL)animated {
    if (self.quickBarOpen == open) return;
    self.quickBarOpen = open;
    [self.gearButton setDrawerOpen:open animated:animated];

    if (!open && self.audioDropdownOpen) {
        [self setAudioDropdownOpen:NO animated:animated];
    }

    if (open) {
        [self wakeControlsAnimated:YES];
        [self.idleFadeTimer invalidate];
        self.idleFadeTimer = nil;
        [self cancelP2ConnectedPillAutoHide];
        [self refreshExternalDisplayAvailabilitySilent:YES];
        [self refreshQuickBarLabels];
        [self setNeedsLayout];
        [self layoutIfNeeded];
        self.quickBarView.hidden = NO;
        if (animated) {
            self.quickBarView.alpha = 0.0;
            // Slide smoothly downward from the top-center Gear Button
            self.quickBarView.transform = CGAffineTransformConcat(
                CGAffineTransformMakeScale(0.88, 0.88),
                CGAffineTransformMakeTranslation(0.0, -8.0)
            );
        }
    }

    void (^animBlock)(void) = ^{
        self.quickBarView.alpha = open ? 1.0 : 0.0;
        self.quickBarView.transform = open
            ? CGAffineTransformIdentity
            : CGAffineTransformConcat(
                CGAffineTransformMakeScale(0.90, 0.90),
                CGAffineTransformMakeTranslation(0.0, -6.0)
            );
        if (self.twoPlayerEnabled) {
            [self updateP2FloatingFrames];
        }
    };
    void (^doneBlock)(BOOL) = ^(BOOL finished) {
        (void)finished;
        if (!self.quickBarOpen) {
            self.quickBarView.hidden = YES;
            self.quickBarView.transform = CGAffineTransformIdentity;
            [self scheduleIdleFadeTimer];
            if (self.twoPlayerEnabled && self.p2ClientConnected && !self.p2ConnectedPillDismissed) {
                [self scheduleP2ConnectedPillAutoHideAfter:3.0];
            }
        }
    };

    if (animated) {
        [UIView animateWithDuration:open ? 0.24 : 0.16
                              delay:0.0
             usingSpringWithDamping:open ? 0.78 : 1.0
              initialSpringVelocity:open ? 0.55 : 0.0
                            options:(UIViewAnimationOptionBeginFromCurrentState | UIViewAnimationOptionAllowUserInteraction)
                         animations:animBlock
                         completion:doneBlock];
    } else {
        animBlock();
        doneBlock(YES);
    }
    if (self.twoPlayerEnabled) {
        [self refreshP2StatusPillAnimated:animated];
    }
    if (!self.toastLabel.hidden) {
        [self updateToastFrame];
    }
}

- (void)setAudioDropdownOpen:(BOOL)open animated:(BOOL)animated {
    if (open && (!self.tvGamepadMode || !self.quickBarOpen)) {
        open = NO;
    }
    if (self.audioDropdownOpen == open) return;
    self.audioDropdownOpen = open;
    self.audioModeButton.dropdownOpen = open;
    self.audioDropdownView.hoveredRow = -1;

    if (open) {
        self.audioDropdownView.selectedMode = self.tvAudioMode;
        [self setNeedsLayout];
        [self layoutIfNeeded];
        self.audioDropdownView.hidden = NO;
        [self bringSubviewToFront:self.audioDropdownView];
        if (!self.toastLabel.hidden) {
            [self bringSubviewToFront:self.toastLabel];
        }
        if (animated) {
            self.audioDropdownView.alpha = 0.0;
            self.audioDropdownView.transform = CGAffineTransformConcat(
                CGAffineTransformMakeScale(0.90, 0.90),
                CGAffineTransformMakeTranslation(0.0, -8.0)
            );
        }
    }

    void (^animBlock)(void) = ^{
        self.audioDropdownView.alpha = open ? 1.0 : 0.0;
        self.audioDropdownView.transform = open
            ? CGAffineTransformIdentity
            : CGAffineTransformConcat(
                CGAffineTransformMakeScale(0.92, 0.92),
                CGAffineTransformMakeTranslation(0.0, -6.0)
            );
    };
    void (^doneBlock)(BOOL) = ^(BOOL finished) {
        (void)finished;
        if (!self.audioDropdownOpen) {
            self.audioDropdownView.hidden = YES;
            self.audioDropdownView.transform = CGAffineTransformIdentity;
            self.audioDropdownView.hoveredRow = -1;
        }
    };

    if (animated) {
        [UIView animateWithDuration:open ? 0.22 : 0.14
                              delay:0.0
             usingSpringWithDamping:open ? 0.80 : 1.0
              initialSpringVelocity:open ? 0.50 : 0.0
                            options:(UIViewAnimationOptionBeginFromCurrentState | UIViewAnimationOptionAllowUserInteraction)
                         animations:animBlock
                         completion:doneBlock];
    } else {
        animBlock();
        doneBlock(YES);
    }
    if (!self.toastLabel.hidden) {
        [self updateToastFrame];
    }
}

- (void)selectTVAudioMode:(NSInteger)mode showToast:(BOOL)showToast {
    if (mode < MARATHON_TV_AUDIO_TV || mode > MARATHON_TV_AUDIO_3D_SPLIT) {
        mode = MARATHON_TV_AUDIO_TV;
    }
    self.tvAudioMode = mode;
    [[NSUserDefaults standardUserDefaults] setInteger:mode forKey:kPrefTVAudioMode];
    MarathonIOS_SetTVAudioMode(static_cast<int>(mode));

    self.audioModeButton.audioMode = mode;
    self.audioDropdownView.selectedMode = mode;
    [self refreshQuickBarLabels];

    if (!showToast) return;
    const BOOL it = MarathonIOSUseItalianLabels();
    if (mode == MARATHON_TV_AUDIO_TV) {
        [self showToast:(it ? @"Audio TV • Tutto l'audio sulla TV"
                            : @"TV Audio • All audio on TV")
               duration:2.4];
    } else if (mode == MARATHON_TV_AUDIO_PHONE) {
        if (MarathonIOS_IsTVAudioRoutedToPhone()) {
            [self showToast:(it ? @"Audio iPhone • Tutto l'audio dallo smartphone"
                                : @"iPhone Audio • All audio from iPhone")
                   duration:2.6];
        } else {
            [self showToast:(it ? @"Audio iPhone attivo • Questo adattatore HDMI mantiene l'audio su TV"
                                : @"iPhone Audio selected • HDMI adapter locks audio to TV")
                   duration:3.4];
        }
    } else {
        if (MarathonIOS_HasSimultaneousDualAudioPorts()) {
            [self showToast:(it ? @"Suono 3D Split • Musica su TV, Voci & SFX su iPhone"
                                : @"3D Split Sound • Music on TV, Voices & SFX on iPhone")
                   duration:3.2];
        } else {
            [self showToast:(it ? @"Suono 3D attivo • Mix 3D su TV (usa HDMI per split TV+iPhone)"
                                : @"3D Sound active • 3D mix on TV (use HDMI for TV+iPhone split)")
                   duration:3.6];
        }
    }
}

- (void)handleQuickPillAction:(NSInteger)pillId {
    NSUserDefaults *ud = [NSUserDefaults standardUserDefaults];
    if (pillId == kQuickPillOpacity) {
        if (self.tvGamepadMode) {
            [self triggerFastTapHaptic:NO];
            return;
        }
        // Cycle cleanly: 35% -> 58% -> 80% -> 100% -> 35%
        if (self.preferredOpacity < 0.45)      self.preferredOpacity = 0.58;
        else if (self.preferredOpacity < 0.70) self.preferredOpacity = 0.80;
        else if (self.preferredOpacity < 0.92) self.preferredOpacity = 1.00;
        else                                   self.preferredOpacity = 0.35;
        [ud setDouble:self.preferredOpacity forKey:kPrefOverlayOpacity];
        self.isIdleFaded = NO;
        [self applyControlsOpacityAnimated:YES];
        [self triggerFastTapHaptic:NO];
    } else if (pillId == kQuickPillHaptics) {
        self.hapticsEnabled = !self.hapticsEnabled;
        [ud setBool:self.hapticsEnabled forKey:kPrefHapticsEnabled];
        if (self.hapticsEnabled) {
            [self.lightTapHaptic prepare];
            [self.buttonTapHaptic prepare];
            [self.tvHeavyTapHaptic prepare];
            [self.tvRigidTapHaptic prepare];
            [self triggerFastTapHaptic:YES];
        }
    } else if (pillId == kQuickPillAutoFade) {
        if (self.tvGamepadMode) {
            [self triggerFastTapHaptic:NO];
            return;
        }
        // Cycle cleanly: 4s -> 8s -> Off -> 4s
        if (self.autoFadeSeconds == 4)      self.autoFadeSeconds = 8;
        else if (self.autoFadeSeconds == 8) self.autoFadeSeconds = 0;
        else                                self.autoFadeSeconds = 4;
        [ud setInteger:self.autoFadeSeconds forKey:kPrefAutoFadeSeconds];
        self.isIdleFaded = NO;
        [self applyControlsOpacityAnimated:YES];
        [self triggerFastTapHaptic:NO];
    } else if (pillId == kQuickPillTVMode) {
        [self triggerFastTapHaptic:YES];
        [self toggleTVMode];
    } else if (pillId == kQuickPillTwoPlayers) {
        [self triggerFastTapHaptic:YES];
        [self toggleTwoPlayerMode];
    }
    [self refreshQuickBarLabels];
}

// ============================================================================
// Local 2-Player Wi-Fi / Hotspot Server UI ("Abbina" / "Connesso" + QR Modal)
// ============================================================================
- (void)cancelP2ConnectedPillAutoHide {
    [self.p2ConnectedAutoHideTimer invalidate];
    self.p2ConnectedAutoHideTimer = nil;
}

- (void)scheduleP2ConnectedPillAutoHideAfter:(NSTimeInterval)delay {
    [self cancelP2ConnectedPillAutoHide];
    if (!self.twoPlayerEnabled || !self.p2ClientConnected || self.quickBarOpen) {
        return;
    }
    __weak typeof(self) weakSelf = self;
    self.p2ConnectedAutoHideTimer = [NSTimer scheduledTimerWithTimeInterval:delay repeats:NO block:^(NSTimer * _Nonnull timer) {
        (void)timer;
        MarathonTouchOverlayView *strongSelf = weakSelf;
        if (!strongSelf) return;
        strongSelf.p2ConnectedAutoHideTimer = nil;
        if (strongSelf.twoPlayerEnabled && strongSelf.p2ClientConnected && !strongSelf.quickBarOpen) {
            strongSelf.p2ConnectedPillDismissed = YES;
            [strongSelf refreshP2StatusPillAnimated:YES];
        }
    }];
}

- (void)updateP2FloatingFrames {
    CGFloat w = self.bounds.size.width;
    CGFloat h = self.bounds.size.height;
    if (w <= 0.0 || h <= 0.0) return;

    // 1. Floating "Abbina" / "Connesso" pill centered cleanly below Quick-HUD (or Gear when closed)
    CGFloat pillW = self.isCompactLayout ? 114.0 : 124.0;
    CGFloat pillH = self.isCompactLayout ? 28.0 : 30.0;
    CGFloat pillX = (w - pillW) * 0.5;
    CGFloat pillY = (self.quickBarOpen && !self.quickBarView.hidden)
        ? (CGRectGetMaxY(self.quickBarView.frame) + 8.0)
        : (CGRectGetMaxY(self.gearButton.frame) + 10.0);
    CGAffineTransform prevPT = self.p2StatusPillView.transform;
    self.p2StatusPillView.transform = CGAffineTransformIdentity;
    self.p2StatusPillView.frame = CGRectMake(pillX, pillY, pillW, pillH);
    self.p2StatusPillView.layer.cornerRadius = pillH * 0.5;
    self.p2StatusDotView.frame = CGRectMake(12.0, (pillH - 8.0) * 0.5, 8.0, 8.0);
    self.p2StatusLabel.frame = CGRectMake(24.0, 0.0, pillW - 32.0, pillH);
    self.p2StatusPillView.transform = prevPT;

    // 2. Centered QR Pairing Modal Card (Landscape-friendly horizontal split: QR left, info + buttons right)
    self.p2PairingBackdropView.frame = self.bounds;
    CGFloat cardW = MIN(w - 36.0, self.isCompactLayout ? 410.0 : 458.0);
    CGFloat cardH = MIN(h - 36.0, self.isCompactLayout ? 202.0 : 220.0);
    CGFloat cardX = (w - cardW) * 0.5;
    CGFloat cardY = (h - cardH) * 0.5;
    CGAffineTransform prevCT = self.p2PairingCardView.transform;
    self.p2PairingCardView.transform = CGAffineTransformIdentity;
    self.p2PairingCardView.frame = CGRectMake(cardX, cardY, cardW, cardH);

    CGFloat pad = 16.0;
    CGFloat qrSize = cardH - pad * 2.0;
    self.p2QrFrameView.frame = CGRectMake(pad, pad, qrSize, qrSize);
    self.p2QrImageView.frame = self.p2QrFrameView.bounds;

    CGFloat rightX = pad + qrSize + 14.0;
    CGFloat rightW = cardW - rightX - pad;
    self.p2CardTitleLabel.frame = CGRectMake(rightX, pad, rightW, 20.0);
    self.p2CardSubLabel.frame   = CGRectMake(rightX, pad + 22.0, rightW, 48.0);
    self.p2CardUrlLabel.frame   = CGRectMake(rightX, pad + 76.0, rightW, 30.0);

    CGFloat btnH = 34.0;
    CGFloat btnY = cardH - pad - btnH;
    CGFloat btnGap = 10.0;
    CGFloat copyW = std::floor((rightW - btnGap) * 0.58);
    CGFloat closeW = rightW - btnGap - copyW;
    self.p2CardCopyBtn.frame  = CGRectMake(rightX, btnY, copyW, btnH);
    self.p2CardCloseBtn.frame = CGRectMake(rightX + copyW + btnGap, btnY, closeW, btnH);
    self.p2PairingCardView.transform = prevCT;
}

- (void)refreshP2PairingCardContent {
    const BOOL it = MarathonIOSUseItalianLabels();
    char urlBuf[128] = {};
    MarathonIOS_P2GetURL(urlBuf, sizeof(urlBuf));
    if (urlBuf[0] != '\0') {
        self.p2CurrentUrl = [NSString stringWithUTF8String:urlBuf];
    }
    NSString *url = self.p2CurrentUrl.length > 0 ? self.p2CurrentUrl : @"http://172.20.10.1:8765";
    BOOL isHotspot = [url containsString:@"172.20.10."];
    if (self.p2ClientConnected) {
        self.p2CardTitleLabel.text = it ? @"CONTROLLER 2P • CONNESSO" : @"2P CONTROLLER • CONNECTED";
    } else if (isHotspot) {
        self.p2CardTitleLabel.text = it ? @"2P • HOTSPOT PRONTO" : @"2P • HOTSPOT READY";
    } else {
        self.p2CardTitleLabel.text = it ? @"2P • WI-FI LOCALE" : @"2P • LOCAL WI-FI";
    }
    const BOOL urlChanged = (self.p2QrImageView.image == nil) || ![self.p2CardUrlLabel.text isEqualToString:url];
    self.p2CardUrlLabel.text = url;
    if (urlChanged) {
        self.p2QrImageView.image = GenerateQRCodeImage(url, 320.0);
    }
}

- (void)refreshP2StatusPillAnimated:(BOOL)animated {
    const BOOL it = MarathonIOSUseItalianLabels();
    BOOL shouldShow = self.twoPlayerEnabled && (!self.p2ClientConnected || !self.p2ConnectedPillDismissed || self.quickBarOpen);

    if (self.p2ClientConnected) {
        self.p2StatusLabel.text = it ? @"Connesso" : @"Connected";
        self.p2StatusLabel.textColor = [UIColor colorWithRed:0.84 green:1.0 blue:0.90 alpha:1.0];
        self.p2StatusDotView.backgroundColor = [UIColor colorWithRed:0.14 green:0.92 blue:0.48 alpha:1.0];
        self.p2StatusPillView.backgroundColor = [UIColor colorWithRed:0.04 green:0.20 blue:0.11 alpha:0.94];
        self.p2StatusPillView.layer.borderColor = [UIColor colorWithRed:0.18 green:0.90 blue:0.50 alpha:0.95].CGColor;
    } else {
        self.p2StatusLabel.text = it ? @"Abbina" : @"Pairing";
        self.p2StatusLabel.textColor = [UIColor whiteColor];
        self.p2StatusDotView.backgroundColor = [UIColor colorWithRed:0.98 green:0.74 blue:0.14 alpha:1.0];
        self.p2StatusPillView.backgroundColor = [UIColor colorWithRed:0.06 green:0.08 blue:0.15 alpha:0.94];
        self.p2StatusPillView.layer.borderColor = [UIColor colorWithRed:0.98 green:0.74 blue:0.14 alpha:0.95].CGColor;
    }
    self.twoPlayersButton.active = self.twoPlayerEnabled;
    self.twoPlayersButton.connected = self.p2ClientConnected;

    if (shouldShow) {
        self.p2StatusPillView.hidden = NO;
        [self updateP2FloatingFrames];
        [self bringSubviewToFront:self.p2StatusPillView];
        if (self.p2PairingModalOpen) {
            [self bringSubviewToFront:self.p2PairingBackdropView];
        }
        [self bringSubviewToFront:self.toastLabel];
    }

    NSTimeInterval dur = animated ? 0.20 : 0.0;
    [UIView animateWithDuration:dur animations:^{
        self.p2StatusPillView.alpha = shouldShow ? 1.0 : 0.0;
    } completion:^(BOOL finished) {
        (void)finished;
        BOOL stillShow = self.twoPlayerEnabled && (!self.p2ClientConnected || !self.p2ConnectedPillDismissed || self.quickBarOpen);
        if (!stillShow) {
            self.p2StatusPillView.hidden = YES;
        }
    }];
}

- (void)setP2PairingModalOpen:(BOOL)open animated:(BOOL)animated {
    if (open) {
        [self setAudioDropdownOpen:NO animated:NO];
        [self refreshP2PairingCardContent];
    }
    self.p2PairingModalOpen = open;
    if (open) {
        self.p2PairingBackdropView.hidden = NO;
        [self updateP2FloatingFrames];
        [self bringSubviewToFront:self.p2PairingBackdropView];
        [self bringSubviewToFront:self.toastLabel];
        if (animated) {
            self.p2PairingCardView.transform = CGAffineTransformMakeScale(0.92, 0.92);
        }
    }
    NSTimeInterval dur = animated ? 0.20 : 0.0;
    [UIView animateWithDuration:dur
                          delay:0.0
                        options:UIViewAnimationOptionBeginFromCurrentState
                     animations:^{
        self.p2PairingBackdropView.alpha = open ? 1.0 : 0.0;
        self.p2PairingCardView.transform = open ? CGAffineTransformIdentity : CGAffineTransformMakeScale(0.94, 0.94);
    } completion:^(BOOL finished) {
        (void)finished;
        if (!self.p2PairingModalOpen) {
            self.p2PairingBackdropView.hidden = YES;
            self.p2PairingCardView.transform = CGAffineTransformIdentity;
        }
    }];
}

- (void)copyP2LinkToPasteboard {
    const BOOL it = MarathonIOSUseItalianLabels();
    [self refreshP2PairingCardContent];
    NSString *url = self.p2CurrentUrl.length > 0 ? self.p2CurrentUrl : @"http://172.20.10.1:8765";
    [UIPasteboard generalPasteboard].string = url;
    [self triggerFastTapHaptic:YES];
    NSString *msg = self.p2ClientConnected
        ? [NSString stringWithFormat:(it ? @"2P Connesso • Link copiato: %@" : @"2P Connected • Link copied: %@"), url]
        : [NSString stringWithFormat:(it ? @"Link copiato: %@" : @"Link copied: %@"), url];
    [self showToast:msg duration:2.8];
}

- (void)toggleTwoPlayerMode {
    const BOOL it = MarathonIOSUseItalianLabels();
    if (self.twoPlayerEnabled) {
        self.twoPlayerEnabled = NO;
        self.p2ServerRunning = NO;
        self.p2ClientConnected = NO;
        self.p2VideoStreaming = NO;
        self.p2ConnectedPillDismissed = NO;
        [self cancelP2ConnectedPillAutoHide];
        [self setP2PairingModalOpen:NO animated:YES];
        MarathonIOS_P2StopServer();
        [self refreshP2StatusPillAnimated:YES];
        [self refreshQuickBarLabels];
        [self showToast:(it ? @"Multiplayer 2P disattivato" : @"2P Multiplayer disabled") duration:2.2];
        return;
    }

    BOOL ok = MarathonIOS_P2StartServer(8765) ? YES : NO;
    if (!ok) {
        [self showToast:(it ? @"Errore avvio server 2P — consenti Rete Locale in Impostazioni"
                            : @"2P server error — allow Local Network in Settings")
               duration:3.6];
        return;
    }

    self.twoPlayerEnabled = YES;
    self.p2ServerRunning = YES;
    self.p2ConnectedPillDismissed = NO;
    MarathonIOS_P2SetTVModeActive(self.tvGamepadMode ? true : false);
    [self refreshP2StatusPillAnimated:YES];
    [self refreshQuickBarLabels];
    [self setP2PairingModalOpen:YES animated:YES];
}

- (void)handleP2StateChangedRunning:(BOOL)running
                          connected:(BOOL)connected
                                url:(NSString *)url
                     videoStreaming:(BOOL)streaming {
    const BOOL it = MarathonIOSUseItalianLabels();
    BOOL wasConnected = self.p2ClientConnected;
    BOOL wasStreaming = self.p2VideoStreaming;
    self.p2ServerRunning = running;
    self.p2ClientConnected = connected;
    self.p2VideoStreaming = streaming;
    if (url.length > 0) {
        self.p2CurrentUrl = url;
    }

    if (connected && !wasConnected) {
        self.p2ConnectedPillDismissed = NO;
        [self triggerFastTapHaptic:YES];
        if (self.p2PairingModalOpen) {
            [self setP2PairingModalOpen:NO animated:YES];
        }
        NSString *connectMsg = nil;
        if (self.tvGamepadMode) {
            connectMsg = it
                ? @"Controller 2P connesso (TV • Solo Controller) • Eco 60 FPS attivo"
                : @"2P Controller connected (TV • Controller Only) • Eco 60 FPS active";
        } else {
            connectMsg = it
                ? @"Controller 2P connesso • Eco 60 FPS attivo"
                : @"2P Controller connected • Eco 60 FPS active";
        }
        [self showToast:connectMsg duration:3.2];
        [self scheduleP2ConnectedPillAutoHideAfter:kP2ConnectedPillAutoHideSeconds];
    } else if (!connected && wasConnected && self.twoPlayerEnabled) {
        self.p2ConnectedPillDismissed = NO;
        [self cancelP2ConnectedPillAutoHide];
        [self showToast:(it ? @"Controller 2P disconnesso — tocca Abbina per riconnettere"
                            : @"2P Controller disconnected — tap Pairing to reconnect")
               duration:3.2];
    } else if (connected && streaming && !wasStreaming) {
        const BOOL dedicated = MarathonIOS_P2GetDedicatedScreenEnabled();
        NSString *streamMsg = dedicated
            ? (it ? @"Video Live 2P attivo (Schermo Dedicato)" : @"2P Live Video active (Dedicated Screen)")
            : (it ? @"Video Live 2P attivo su Smartphone 2" : @"2P Live Video active on Smartphone 2");
        [self showToast:streamMsg duration:2.6];
    }

    if (self.p2PairingModalOpen) {
        [self refreshP2PairingCardContent];
    }
    [self refreshQuickBarLabels];
    [self refreshP2StatusPillAnimated:YES];
}

// ============================================================================
// Crash-Safe AirPlay / HDMI TV Mode Engine (Zero Lock-Screen / App-Switch Crashes)
// ============================================================================
- (BOOL)isAppForegroundActive {
    UIApplication *app = [UIApplication sharedApplication];
    if (app.applicationState == UIApplicationStateActive) {
        return YES;
    }
    for (UIScene *scene in app.connectedScenes) {
        if ([scene isKindOfClass:[UIWindowScene class]]) {
            UIWindowScene *ws = (UIWindowScene *)scene;
            if ([ws.session.role isEqualToString:UIWindowSceneSessionRoleApplication] &&
                ws.activationState == UISceneActivationStateForegroundActive) {
                return YES;
            }
        }
    }
    return NO;
}

- (void)teardownTVExternalWindowOnly {
    UIView *metalView = self.tvMovedMetalView;
    if (metalView && self.tvExternalRootVC && metalView.superview == self.tvExternalRootVC.view) {
        [metalView removeFromSuperview];
    }
    if (self.tvExternalWindow) {
        self.tvExternalWindow.hidden = YES;
        self.tvExternalWindow.rootViewController = nil;
        self.tvExternalWindow = nil;
    }
    self.tvExternalRootVC = nil;
}

- (void)syncTVMetalLayerDrawableForWindow:(UIWindow *)tvWin screen:(UIScreen *)extScreen {
    UIView *metalView = self.tvMovedMetalView;
    if (!metalView || !tvWin) return;

    CGRect tvBounds = tvWin.bounds;
    if (tvBounds.size.width <= 0.0 || tvBounds.size.height <= 0.0) {
        tvBounds = extScreen ? extScreen.bounds : CGRectMake(0, 0, 1280, 720);
    }

    metalView.frame = tvBounds;
    [tvWin setNeedsLayout];
    [tvWin layoutIfNeeded];
    [metalView setNeedsLayout];
    [metalView layoutIfNeeded];

    CAMetalLayer *ml = FindCAMetalLayerInView(metalView);
    if (ml) {
        CGFloat tvScale = extScreen ? extScreen.scale : 1.0;
        if (tvScale <= 0.0) tvScale = 1.0;

        // Cap TV drawable width to 1920px (1080p) to prevent 4K Jetsam OOM & guarantee locked 60 FPS on TV!
        CGFloat rawW = tvBounds.size.width * tvScale;
        CGFloat rawH = tvBounds.size.height * tvScale;
        if (rawW > 1920.0 && rawW > 0.0) {
            CGFloat factor = 1920.0 / rawW;
            rawW = 1920.0;
            rawH = std::round(rawH * factor);
        }
        ml.contentsScale = tvScale;
        ml.framebufferOnly = YES;
        ml.opaque = YES;
        if (rawW >= 64.0 && rawH >= 64.0) {
            ml.drawableSize = CGSizeMake(std::round(rawW), std::round(rawH));
        }
        ml.frame = metalView.bounds;
    }

    MarathonIOS_RequestSwapChainResync();
}

- (BOOL)attachMetalViewToExternalDisplay:(UIView *)metalView
                                   scene:(UIWindowScene *)extScene
                                  screen:(UIScreen *)extScreen {
    if (!metalView || (!extScene && !extScreen)) return NO;

    [self teardownTVExternalWindowOnly];

    UIWindow *tvWin = nil;
    if (extScene) {
        tvWin = [[UIWindow alloc] initWithWindowScene:extScene];
        CGRect sceneBounds = extScene.coordinateSpace.bounds;
        if (sceneBounds.size.width <= 0.0 || sceneBounds.size.height <= 0.0) {
            sceneBounds = extScene.screen ? extScene.screen.bounds : (extScreen ? extScreen.bounds : CGRectMake(0, 0, 1280, 720));
        }
        tvWin.frame = sceneBounds;
    } else if (extScreen) {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
        tvWin = [[UIWindow alloc] initWithFrame:extScreen.bounds];
        tvWin.screen = extScreen;
#pragma clang diagnostic pop
    }
    if (!tvWin) return NO;

    tvWin.backgroundColor = [UIColor blackColor];
    tvWin.userInteractionEnabled = NO;

    UIViewController *tvVC = [[UIViewController alloc] init];
    tvVC.view.backgroundColor = [UIColor blackColor];
    tvVC.view.frame = tvWin.bounds;
    tvVC.view.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    tvWin.rootViewController = tvVC;

    [metalView removeFromSuperview];
    metalView.userInteractionEnabled = NO;
    metalView.frame = tvVC.view.bounds;
    metalView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    [tvVC.view addSubview:metalView];

    // CRITICAL: use hidden = NO (NEVER makeKeyAndVisible!) so iPhone remains keyWindow for multi-touch & CoreHaptics!
    tvWin.hidden = NO;

    self.tvExternalWindow = tvWin;
    self.tvExternalRootVC = tvVC;

    [self syncTVMetalLayerDrawableForWindow:tvWin screen:extScreen];

    if (self.tvPhoneWindow) {
        [self.tvPhoneWindow makeKeyAndVisible];
    }
    return YES;
}

- (void)scheduleTVSwapChainFollowUpNudgesForGeneration:(uint64_t)gen {
    static const double kDelays[] = { 0.35, 0.95 };
    __weak typeof(self) weakSelf = self;
    for (int i = 0; i < 2; ++i) {
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(kDelays[i] * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
            MarathonTouchOverlayView *strongSelf = weakSelf;
            if (!strongSelf || gen != strongSelf.tvResumeGeneration) return;
            if (!strongSelf.tvGamepadMode || strongSelf.tvModeSuspendedForBackground) return;
            if (![strongSelf isAppForegroundActive]) return;
            UIWindowScene *curScene = FindExternalWindowScene();
            UIScreen *curScreen = curScene ? curScene.screen : FindExternalScreen();
            if (!curScene && !curScreen) return;
            if (strongSelf.tvExternalWindow) {
                [strongSelf syncTVMetalLayerDrawableForWindow:strongSelf.tvExternalWindow screen:curScreen];
            }
        });
    }
}

- (void)resumeTVModeAfterForegroundActivationWithAttempt:(int)attempt generation:(uint64_t)gen {
    if (gen != self.tvResumeGeneration || !self.tvGamepadMode) return;
    if (![self isAppForegroundActive]) return;

    UIWindowScene *extScene = FindExternalWindowScene();
    UIScreen *extScreen = extScene ? extScene.screen : FindExternalScreen();
    if (extScene || extScreen) {
        // Park Metal render pipeline before attaching fresh external UIWindow & reparenting CAMetalLayer!
        MarathonIOS_VideoParkForDisplaySwap(true);

        BOOL attached = [self attachMetalViewToExternalDisplay:self.tvMovedMetalView scene:extScene screen:extScreen];
        if (attached) {
            self.tvModeSuspendedForBackground = NO;
            self.tvDisplayAvailable = YES;
            self.tvModeButton.available = YES;
            self.tvModeButton.active = YES;
            if ([self isAppForegroundActive]) {
                MarathonIOS_VideoParkForDisplaySwap(false);
                [self scheduleTVSwapChainFollowUpNudgesForGeneration:gen];
            }
            MarathonIOS_LogLine("TVMODE", "Resumed AirPlay/HDMI TV Mode cleanly after foreground activation");
            return;
        }
    }

    // AirPlay often takes 0.3s-1.5s to renegotiate after screen unlock: keep Metal safely parked while retrying!
    if (attempt < 4) {
        const double delaySec = (attempt == 0) ? 0.30 : (attempt == 1 ? 0.40 : 0.50);
        __weak typeof(self) weakSelf = self;
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(delaySec * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
            [weakSelf resumeTVModeAfterForegroundActivationWithAttempt:(attempt + 1) generation:gen];
        });
        return;
    }

    // External display did not return after unlock -> cleanly restore video onto iPhone!
    self.tvModeSuspendedForBackground = NO;
    [self disableTVModeWithNotify:NO];
    const BOOL it = MarathonIOSUseItalianLabels();
    [self showToast:(it ? @"AirPlay/HDMI disconnesso — gioco tornato su iPhone"
                        : @"AirPlay/HDMI disconnected — video returned to iPhone")
           duration:3.5];
}

- (void)showUnavailableTVModeToast {
    const BOOL it = MarathonIOSUseItalianLabels();
    if (IsRunningInsideLiveContainer() && IsMainScreenMirroredOrCaptured()) {
        [self showToast:(it ? @"AirPlay esterno bloccato da LiveContainer — usa Feather o HDMI"
                            : @"AirPlay external display blocked by LiveContainer — use Feather or HDMI")
               duration:4.0];
    } else {
        [self showToast:(it ? @"Collega AirPlay o HDMI per attivare la Modalità TV"
                            : @"Connect AirPlay or HDMI to enable TV Mode")
               duration:2.8];
    }
}

- (void)refreshExternalDisplayAvailabilitySilent:(BOOL)silent {
    UIWindowScene *extScene = FindExternalWindowScene();
    UIScreen *extScreen = extScene ? extScene.screen : FindExternalScreen();
    BOOL hasExt = (extScene != nil) || (extScreen != nil);
    BOOL prev = self.tvDisplayAvailable;
    self.tvDisplayAvailable = hasExt;
    self.tvModeButton.available = hasExt;
    self.tvModeButton.active = self.tvGamepadMode;

    if (!silent || hasExt != prev) {
        LogExternalDisplayDiagnostics(silent ? "refresh-silent" : "refresh-event", extScene, extScreen);
    }

    // Never tear down or mutate UIWindows while backgrounded — handled cleanly on foreground resume!
    if (![self isAppForegroundActive]) {
        return;
    }

    if (!hasExt && (self.tvGamepadMode || self.tvExternalWindow != nil)) {
        [self disableTVModeWithNotify:NO];
        if (!silent) {
            const BOOL it = MarathonIOSUseItalianLabels();
            [self showToast:(it ? @"AirPlay/HDMI disconnesso — gioco tornato su iPhone"
                                : @"AirPlay/HDMI disconnected — video returned to iPhone")
                   duration:3.5];
        }
    } else if (hasExt && !prev && !silent && !self.tvGamepadMode) {
        const BOOL it = MarathonIOSUseItalianLabels();
        [self showToast:(it ? @"AirPlay/HDMI rilevato — Modalità TV disponibile"
                            : @"AirPlay/HDMI detected — TV Mode available")
               duration:2.6];
    }
}

- (void)enableTVMode {
    if (self.tvGamepadMode) return;
    const BOOL it = MarathonIOSUseItalianLabels();

    UIWindowScene *extScene = FindExternalWindowScene();
    UIScreen *extScreen = extScene ? extScene.screen : FindExternalScreen();
    LogExternalDisplayDiagnostics("enableTVMode", extScene, extScreen);
    if (!extScene && !extScreen) {
        self.tvDisplayAvailable = NO;
        self.tvModeButton.available = NO;
        [self showUnavailableTVModeToast];
        return;
    }

    UIView *metalView = FindGameMetalView(self);
    if (!metalView) {
        [self showToast:(it ? @"Schermo video non pronto — riprova tra un istante"
                            : @"Video display not ready — try again in a moment")
               duration:2.5];
        return;
    }

    UIWindow *phoneWin = self.window ?: metalView.window;
    UIViewController *phoneVC = phoneWin ? phoneWin.rootViewController : nil;
    if (!phoneWin || !phoneVC) {
        [self showToast:(it ? @"Schermo video non pronto — riprova tra un istante"
                            : @"Video display not ready — try again in a moment")
               duration:2.5];
        return;
    }

    // 1. CRITICAL: Park Metal render pipeline + MetalFX Pacer synchronously BEFORE reparenting CAMetalLayer!
    MarathonIOS_VideoParkForDisplaySwap(true);

    // 2. Save exact iPhone view hierarchy state for zero-glitch restoration
    self.tvPhoneWindow = phoneWin;
    self.tvPhoneRootVC = phoneVC;
    self.tvMovedMetalView = metalView;
    self.tvOriginalMetalSuperview = metalView.superview;
    self.tvMetalWasRootVCView = (phoneVC.view == metalView);
    self.tvOverlayWasInMetalView = (self.superview == metalView);
    self.tvOriginalMetalUserInteraction = metalView.userInteractionEnabled;
    self.tvOriginalMetalFrame = metalView.frame;
    self.tvOriginalMetalAutoresizing = metalView.autoresizingMask;
    CAMetalLayer *ml = FindCAMetalLayerInView(metalView);
    self.tvOriginalMetalScale = ml ? ml.contentsScale : [UIScreen mainScreen].nativeScale;

    // 3. Detach touch overlay from metalView so ZERO virtual buttons ever render on the TV!
    if (self.tvMetalWasRootVCView) {
        UIView *host = [[UIView alloc] initWithFrame:phoneWin.bounds];
        host.backgroundColor = [UIColor blackColor];
        host.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        host.multipleTouchEnabled = YES;
        self.tvPhoneHostView = host;

        [self removeFromSuperview];
        phoneVC.view = host;
        self.frame = host.bounds;
        self.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        [host addSubview:self];
        [host bringSubviewToFront:self];
    } else if (self.tvOverlayWasInMetalView) {
        UIView *host = phoneVC.view ?: phoneWin;
        [self removeFromSuperview];
        self.frame = host.bounds;
        self.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        [host addSubview:self];
        [host bringSubviewToFront:self];
    }

    // 4. Create dedicated external TV UIWindow and attach metalView cleanly (1080p capped!)
    MarathonIOS_SetTVModeActive(true);
    BOOL attached = [self attachMetalViewToExternalDisplay:metalView scene:extScene screen:extScreen];
    if (!attached) {
        MarathonIOS_SetTVModeActive(false);
        // Roll back cleanly to iPhone if external window creation failed
        if (self.tvMetalWasRootVCView && phoneVC) {
            [self removeFromSuperview];
            metalView.frame = self.tvOriginalMetalFrame;
            metalView.autoresizingMask = self.tvOriginalMetalAutoresizing;
            metalView.userInteractionEnabled = self.tvOriginalMetalUserInteraction;
            phoneVC.view = metalView;
            self.frame = metalView.bounds;
            [metalView addSubview:self];
            self.tvPhoneHostView = nil;
        }
        MarathonIOS_VideoParkForDisplaySwap(false);
        [self showToast:(it ? @"Schermo video non pronto — riprova tra un istante"
                            : @"Video display not ready — try again in a moment")
               duration:2.5];
        return;
    }

    self.tvGamepadMode = YES;
    MarathonIOS_P2SetTVModeActive(true);
    self.tvModeSuspendedForBackground = NO;
    self.tvResumeGeneration += 1;
    uint64_t gen = self.tvResumeGeneration;

    // 5. Transform iPhone into a sleek dedicated full-screen controller pad (no auto-fade, 100% crisp, strong haptics primed)
    [self.idleFadeTimer invalidate];
    self.idleFadeTimer = nil;
    self.isIdleFaded = NO;
    [self.tvHeavyTapHaptic prepare];
    [self.tvRigidTapHaptic prepare];
    self.tvBackdropView.hidden = NO;
    self.tvBackdropView.alpha = 1.0;
    self.controlsContainer.hidden = NO;
    self.controlsContainer.alpha = 1.0;
    [self refreshQuickBarLabels];
    [self setNeedsLayout];
    [self layoutIfNeeded];

    // 6. Resume Metal rendering + force swapchain resync + follow-up AirPlay nudges
    if ([self isAppForegroundActive]) {
        MarathonIOS_VideoParkForDisplaySwap(false);
        [self scheduleTVSwapChainFollowUpNudgesForGeneration:gen];
    }

    MarathonIOS_LogLine("TVMODE", "AirPlay/HDMI TV Mode ENABLED — video on TV, dedicated controller on iPhone");
    [self showToast:(it ? @"Modalità TV attiva • Gioco su TV, Controller su iPhone"
                        : @"TV Mode active • Video on TV, Controller on iPhone")
           duration:3.2];
}

- (void)disableTVModeWithNotify:(BOOL)notify {
    if (!self.tvGamepadMode && !self.tvExternalWindow) return;

    self.tvResumeGeneration += 1;
    self.tvModeSuspendedForBackground = NO;

    // 1. CRITICAL: Park Metal render pipeline synchronously BEFORE moving CAMetalLayer back to iPhone!
    MarathonIOS_VideoParkForDisplaySwap(true);
    MarathonIOS_SetTVModeActive(false);

    UIView *metalView = self.tvMovedMetalView;
    UIWindow *phoneWin = self.tvPhoneWindow ?: self.window;
    UIViewController *phoneVC = self.tvPhoneRootVC ?: (phoneWin ? phoneWin.rootViewController : nil);

    // 2. Tear down dedicated external TV window
    [self teardownTVExternalWindowOnly];

    // 3. Restore metalView & touch overlay onto iPhone window cleanly
    if (metalView) {
        [metalView removeFromSuperview];
        metalView.userInteractionEnabled = self.tvOriginalMetalUserInteraction;
        metalView.autoresizingMask = self.tvOriginalMetalAutoresizing;

        if (self.tvMetalWasRootVCView && phoneVC) {
            [self removeFromSuperview];
            CGRect targetBounds = phoneWin ? phoneWin.bounds : self.tvOriginalMetalFrame;
            if (targetBounds.size.width <= 0 || targetBounds.size.height <= 0) {
                targetBounds = [UIScreen mainScreen].bounds;
            }
            metalView.frame = targetBounds;
            phoneVC.view = metalView;
            self.tvPhoneHostView = nil;

            self.frame = metalView.bounds;
            self.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
            [metalView addSubview:self];
            [metalView bringSubviewToFront:self];
        } else {
            UIView *origSuper = self.tvOriginalMetalSuperview ?: (phoneVC ? phoneVC.view : phoneWin);
            if (origSuper) {
                CGRect targetBounds = origSuper.bounds;
                metalView.frame = (targetBounds.size.width > 0 && targetBounds.size.height > 0)
                    ? targetBounds
                    : self.tvOriginalMetalFrame;
                [origSuper insertSubview:metalView atIndex:0];
                if (self.tvOverlayWasInMetalView) {
                    [self removeFromSuperview];
                    self.frame = metalView.bounds;
                    [metalView addSubview:self];
                    [metalView bringSubviewToFront:self];
                } else {
                    [origSuper bringSubviewToFront:self];
                }
            }
        }

        // Restore iPhone native CAMetalLayer scale & force Plume swapchain resync back to iPhone dimensions
        CAMetalLayer *ml = FindCAMetalLayerInView(metalView);
        if (ml) {
            CGFloat phoneScale = (self.tvOriginalMetalScale > 0.0) ? self.tvOriginalMetalScale : [UIScreen mainScreen].nativeScale;
            if (phoneScale <= 0.0) phoneScale = 2.0;
            ml.contentsScale = phoneScale;
            ml.frame = metalView.bounds;
            ml.drawableSize = CGSizeMake(std::round(metalView.bounds.size.width * phoneScale),
                                         std::round(metalView.bounds.size.height * phoneScale));
        }
        [metalView setNeedsLayout];
        [metalView layoutIfNeeded];
    }

    self.tvMovedMetalView = nil;
    self.tvOriginalMetalSuperview = nil;
    self.tvPhoneHostView = nil;
    self.tvGamepadMode = NO;
    MarathonIOS_P2SetTVModeActive(false);

    [self.audioLongPressTimer invalidate];
    self.audioLongPressTimer = nil;
    self.audioLongPressTriggered = NO;
    [self setAudioDropdownOpen:NO animated:NO];

    self.tvBackdropView.alpha = 0.0;
    self.tvBackdropView.hidden = YES;

    const BOOL hasPhysical = ([GCController controllers].count > 0);
    self.hidden = hasPhysical;
    self.controlsContainer.alpha = self.preferredOpacity;
    self.controlsContainer.hidden = NO;

    [self refreshQuickBarLabels];
    [self setNeedsLayout];
    [self layoutIfNeeded];
    [self scheduleIdleFadeTimer];

    if (phoneWin) {
        [phoneWin makeKeyAndVisible];
    }

    // 4. ONLY resume Metal if app is currently active in foreground (NEVER commit Metal while backgrounded!)
    MarathonIOS_RequestSwapChainResync();
    if ([self isAppForegroundActive]) {
        MarathonIOS_VideoParkForDisplaySwap(false);
    }

    MarathonIOS_LogLine("TVMODE", "AirPlay/HDMI TV Mode DISABLED — video restored cleanly to iPhone");
    if (notify) {
        const BOOL it = MarathonIOSUseItalianLabels();
        [self showToast:(it ? @"Modalità TV disattivata — gioco tornato su iPhone"
                            : @"TV Mode off — video returned to iPhone")
               duration:2.6];
    }
}

- (void)toggleTVMode {
    if (self.tvGamepadMode) {
        [self disableTVModeWithNotify:YES];
    } else {
        [self refreshExternalDisplayAvailabilitySilent:YES];
        if (!self.tvDisplayAvailable) {
            UIWindowScene *extScene = FindExternalWindowScene();
            UIScreen *extScreen = extScene ? extScene.screen : FindExternalScreen();
            LogExternalDisplayDiagnostics("toggleTVMode-unavailable", extScene, extScreen);
            [self showUnavailableTVModeToast];
            return;
        }
        [self enableTVMode];
    }
}

- (void)observeExternalDisplayAndLifecycle {
    NSNotificationCenter *nc = [NSNotificationCenter defaultCenter];
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:UISceneWillConnectNotification object:nil];
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:UISceneDidDisconnectNotification object:nil];
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:UISceneDidActivateNotification object:nil];
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:kMarathonExternalDisplayChangedNotification object:nil];
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:UIScreenCapturedDidChangeNotification object:nil];
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:AVAudioSessionRouteChangeNotification object:nil];
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:UIScreenDidConnectNotification object:nil];
    [nc addObserver:self selector:@selector(onExternalDisplayChanged:) name:UIScreenDidDisconnectNotification object:nil];
#pragma clang diagnostic pop
    [nc addObserver:self selector:@selector(onAppWillResignActive:) name:UIApplicationWillResignActiveNotification object:nil];
    [nc addObserver:self selector:@selector(onAppDidEnterBackground:) name:UIApplicationDidEnterBackgroundNotification object:nil];
    [nc addObserver:self selector:@selector(onAppDidBecomeActive:) name:UIApplicationDidBecomeActiveNotification object:nil];
}

- (void)onExternalDisplayChanged:(NSNotification *)note {
    (void)note;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (![self isAppForegroundActive]) {
            return;
        }
        [self refreshExternalDisplayAvailabilitySilent:NO];
        if (self.tvGamepadMode) {
            UIWindowScene *extScene = FindExternalWindowScene();
            UIScreen *extScreen = extScene ? extScene.screen : FindExternalScreen();
            if (extScene || extScreen) {
                BOOL sceneChanged = (extScene != nil && self.tvExternalWindow.windowScene != extScene);
                if (!self.tvExternalWindow || sceneChanged) {
                    MarathonIOS_VideoParkForDisplaySwap(true);
                    [self attachMetalViewToExternalDisplay:self.tvMovedMetalView scene:extScene screen:extScreen];
                    if ([self isAppForegroundActive]) {
                        MarathonIOS_VideoParkForDisplaySwap(false);
                        self.tvResumeGeneration += 1;
                        [self scheduleTVSwapChainFollowUpNudgesForGeneration:self.tvResumeGeneration];
                    }
                } else {
                    [self syncTVMetalLayerDrawableForWindow:self.tvExternalWindow screen:extScreen];
                }
            }
        }
    });
}

- (void)onAppWillResignActive:(NSNotification *)note {
    (void)note;
    [self resetAllInputs];
}

- (void)onAppDidEnterBackground:(NSNotification *)note {
    (void)note;
    [self resetAllInputs];
    if (self.twoPlayerEnabled) {
        MarathonIOS_P2SetAppInBackground(true);
    }
    if (self.tvGamepadMode) {
        // CRITICAL: Tear down external TV UIWindow while keeping tvPhoneHostView intact so AirPlay/WindowServer
        // NEVER leaves a dead orphaned CAMetalLayer surface across screen lock or app switch!
        self.tvResumeGeneration += 1;
        self.tvModeSuspendedForBackground = YES;
        MarathonIOS_VideoParkForDisplaySwap(true);
        [self teardownTVExternalWindowOnly];
        MarathonIOS_LogLine("TVMODE", "Background/lock detected — parked Metal & tore down external TV window safely");
    }
}

- (void)onAppDidBecomeActive:(NSNotification *)note {
    (void)note;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (self.twoPlayerEnabled) {
            MarathonIOS_P2SetAppInBackground(false);
            MarathonIOS_P2EnsureAlive();
        }
        if (self.tvGamepadMode) {
            self.tvResumeGeneration += 1;
            uint64_t gen = self.tvResumeGeneration;
            [self resumeTVModeAfterForegroundActivationWithAttempt:0 generation:gen];
        } else {
            [self refreshExternalDisplayAvailabilitySilent:YES];
        }
    });
}

- (void)safeAreaInsetsDidChange {
    [super safeAreaInsetsDidChange];
    [self setNeedsLayout];
}

- (void)layoutSubviews {
    [super layoutSubviews];
    CGFloat w = self.bounds.size.width;
    CGFloat h = self.bounds.size.height;
    if (w <= 0 || h <= 0) return;

    // Re-apply instant touch delivery & edge-gesture deferral after orientation/bounds changes
    // (e.g. startup portrait 603x1311 -> landscape 1311x603 transition under LiveContainer/iOS 27)
    if (std::fabs(w - self.lastConfiguredBoundsSize.width) > 1.0 ||
        std::fabs(h - self.lastConfiguredBoundsSize.height) > 1.0) {
        self.lastConfiguredBoundsSize = CGSizeMake(w, h);
        if (self.window) {
            ConfigureInstantTouchDelivery(self.window, self.superview);
        }
        if (self.superview) {
            [self.superview bringSubviewToFront:self];
        }
    }

    self.tvBackdropView.frame = self.bounds;

    UIEdgeInsets safe = self.safeAreaInsets;
    CGFloat leftPad   = MAX(safe.left, 18.0) + 6.0;
    CGFloat rightPad  = MAX(safe.right, 18.0) + 6.0;
    CGFloat topPad    = MAX(safe.top, 12.0) + 6.0;
    CGFloat bottomPad = MAX(safe.bottom, 12.0) + 8.0;

    BOOL isCompact = (MIN(w, h) < 420.0);
    self.isCompactLayout = isCompact;
    BOOL tvMode = self.tvGamepadMode;

    CGFloat usableW = MAX(320.0, w - leftPad - rightPad);
    CGFloat usableH = MAX(240.0, h - topPad - bottomPad);

    // Dedicated full-screen TV Mode scales every control generously for comfortable eyes-free play!
    CGFloat stickSize = tvMode
        ? std::round(MIN(usableH * 0.52, MIN(usableW * 0.25, isCompact ? 178.0 : 216.0)))
        : (isCompact ? 132.0 : 158.0);
    CGFloat dpadSize  = tvMode
        ? std::round(MIN(usableH * 0.36, MIN(usableW * 0.175, isCompact ? 124.0 : 148.0)))
        : (isCompact ? 86.0  : 102.0);
    CGFloat abxyBtn   = tvMode
        ? std::round(MIN(usableH * 0.23, MIN(usableW * 0.11, isCompact ? 76.0 : 90.0)))
        : (isCompact ? 56.0  : 64.0);
    CGFloat abxyStep  = tvMode
        ? std::round(abxyBtn * 0.98)
        : (isCompact ? 55.0  : 64.0);
    CGFloat shW       = tvMode
        ? std::round(MIN(usableW * 0.132, isCompact ? 94.0 : 114.0))
        : (isCompact ? 66.0  : 78.0);
    CGFloat shH       = tvMode
        ? std::round(MIN(usableH * 0.145, isCompact ? 48.0 : 56.0))
        : (isCompact ? 36.0  : 42.0);
    CGFloat menuW     = tvMode
        ? std::round(MIN(usableW * 0.11, isCompact ? 78.0 : 90.0))
        : (isCompact ? 64.0  : 74.0);
    CGFloat menuH     = tvMode
        ? (isCompact ? 38.0 : 42.0)
        : (isCompact ? 30.0 : 34.0);
    CGFloat gearSize  = tvMode
        ? (isCompact ? 48.0 : 54.0)
        : (isCompact ? 42.0 : 48.0);

    // Scale button typography cleanly between handheld and dedicated TV Mode controller
    CGFloat abxyFont = tvMode ? (isCompact ? 24.0 : 28.0) : 18.0;
    CGFloat shFont   = tvMode ? (isCompact ? 16.0 : 18.0) : 13.0;
    CGFloat menuFont = tvMode ? (isCompact ? 13.0 : 14.0) : 11.0;
    for (Sonic06PadButton *btn in self.abxyButtons) {
        btn.titleLabel.font = [UIFont systemFontOfSize:abxyFont weight:UIFontWeightHeavy];
    }
    self.btnLB.titleLabel.font    = [UIFont systemFontOfSize:shFont weight:UIFontWeightHeavy];
    self.btnLT.titleLabel.font    = [UIFont systemFontOfSize:shFont weight:UIFontWeightHeavy];
    self.btnRB.titleLabel.font    = [UIFont systemFontOfSize:shFont weight:UIFontWeightHeavy];
    self.btnRT.titleLabel.font    = [UIFont systemFontOfSize:shFont weight:UIFontWeightHeavy];
    self.btnBack.titleLabel.font  = [UIFont systemFontOfSize:menuFont weight:UIFontWeightHeavy];
    self.btnStart.titleLabel.font = [UIFont systemFontOfSize:menuFont weight:UIFontWeightHeavy];

    // 1. Left Analog Stick
    CGFloat stickX = leftPad + (tvMode ? 6.0 : 12.0);
    CGFloat stickY = h - bottomPad - stickSize - (tvMode ? 4.0 : 8.0);
    self.leftStickView.frame = CGRectMake(stickX, stickY, stickSize, stickSize);

    // 2. 8-Way D-Pad (cleanly positioned to inner-right of left stick)
    CGFloat dpadGap = tvMode ? (isCompact ? 18.0 : 26.0) : (isCompact ? 18.0 : 28.0);
    CGFloat dpadX = CGRectGetMaxX(self.leftStickView.frame) + dpadGap;
    CGFloat dpadY = h - bottomPad - dpadSize - 4.0;
    self.dpadView.frame = CGRectMake(dpadX, dpadY, dpadSize, dpadSize);
    // Keep D-Pad's LEFT hit expansion tight (-4pt) so right-side left-stick drags NEVER get stolen by D-Pad!
    CGFloat dpadOuterPad = tvMode ? 18.0 : 14.0;
    self.dpadHitZone = CGRectMake(
        CGRectGetMinX(self.dpadView.frame) - 4.0,
        CGRectGetMinY(self.dpadView.frame) - dpadOuterPad,
        dpadSize + 4.0 + dpadOuterPad,
        dpadSize + dpadOuterPad * 2.0
    );

    // Left stick capture zone covers the full left thumb region below LB/LT cleanly past the stick's right rim
    CGFloat stickZoneTop = topPad + shH + 4.0;
    self.leftStickZone = CGRectMake(0, stickZoneTop, CGRectGetMinX(self.dpadHitZone), h - stickZoneTop);

    // 3. ABXY Diamond Cluster
    CGFloat clusterCX = w - rightPad - abxyStep - abxyBtn * 0.5 - (tvMode ? 4.0 : 8.0);
    CGFloat clusterCY = h - bottomPad - abxyStep - abxyBtn * 0.5 - (tvMode ? 6.0 : 10.0);
    self.btnA.frame = CGRectMake(clusterCX - abxyBtn * 0.5, clusterCY + abxyStep - abxyBtn * 0.5, abxyBtn, abxyBtn);
    self.btnB.frame = CGRectMake(clusterCX + abxyStep - abxyBtn * 0.5, clusterCY - abxyBtn * 0.5, abxyBtn, abxyBtn);
    self.btnX.frame = CGRectMake(clusterCX - abxyStep - abxyBtn * 0.5, clusterCY - abxyBtn * 0.5, abxyBtn, abxyBtn);
    self.btnY.frame = CGRectMake(clusterCX - abxyBtn * 0.5, clusterCY - abxyStep - abxyBtn * 0.5, abxyBtn, abxyBtn);

    CGFloat abxyExtent = abxyStep + abxyBtn * 0.5 + (tvMode ? 18.0 : 14.0);
    self.abxyClusterZone = CGRectMake(clusterCX - abxyExtent, clusterCY - abxyExtent, abxyExtent * 2.0, abxyExtent * 2.0);

    // 4. Top-Left & Top-Right Shoulders/Triggers
    CGFloat shGap = 10.0;
    self.btnLB.frame = CGRectMake(leftPad, topPad, shW, shH);
    self.btnLT.frame = CGRectMake(leftPad + shW + shGap, topPad, shW, shH);
    self.btnRB.frame = CGRectMake(w - rightPad - shW, topPad, shW, shH);
    self.btnRT.frame = CGRectMake(w - rightPad - shW * 2.0 - shGap, topPad, shW, shH);

    // 5. Top-Center Cluster: [ BACK ]   ( GEAR )   [ START ]
    CGFloat centerX  = w * 0.5;
    CGFloat gearGap  = isCompact ? 10.0 : 14.0;
    CGFloat gearX    = centerX - gearSize * 0.5;
    CGFloat gearY    = MAX(topPad - 2.0, topPad + 2.0 + (menuH - gearSize) * 0.5);

    CGAffineTransform prevGearT = self.gearButton.transform;
    self.gearButton.transform = CGAffineTransformIdentity;
    self.gearButton.frame = CGRectMake(gearX, gearY, gearSize, gearSize);
    self.gearButton.transform = prevGearT;
    self.gearHitZone = CGRectInset(self.gearButton.frame, -10.0, -10.0);

    self.btnBack.frame  = CGRectMake(gearX - gearGap - menuW, topPad + 2.0, menuW, menuH);
    self.btnStart.frame = CGRectMake(gearX + gearSize + gearGap, topPad + 2.0, menuW, menuH);

    // 6. Quick-HUD Drawer expanding cleanly BELOW the Top-Center Gear Button
    // Handheld: [ Opacità ] [ Aptica ] [ Sfuma ] [ TV ] [ 2P ]
    // TV Mode:  [ Aptica ] [ Sound Icon ] [ TV ] [ 2P ]
    CGFloat qbH       = isCompact ? 40.0 : 44.0;
    CGFloat qbPad     = 5.0;
    CGFloat itemH     = qbH - qbPad * 2.0;
    CGFloat tvBtnW    = isCompact ? 44.0 : 50.0;
    CGFloat p2BtnW    = isCompact ? 44.0 : 50.0;
    CGFloat audioBtnW = tvMode ? (isCompact ? 46.0 : 52.0) : 0.0;
    NSMutableArray<Sonic06QuickBarPill *> *visiblePills = [NSMutableArray arrayWithCapacity:self.quickPills.count];
    for (Sonic06QuickBarPill *pill in self.quickPills) {
        if (!pill.hidden) {
            [visiblePills addObject:pill];
        }
    }
    NSUInteger pillCount = visiblePills.count;
    CGFloat desiredW = tvMode
        ? (isCompact ? 278.0 : 310.0)
        : (isCompact ? 406.0 : 472.0);
    CGFloat qbW    = MIN(w - 24.0, desiredW);
    CGFloat qbX    = centerX - qbW * 0.5;
    CGFloat qbY    = CGRectGetMaxY(self.gearButton.frame) + 8.0;

    CGAffineTransform prevQbT = self.quickBarView.transform;
    self.quickBarView.transform = CGAffineTransformIdentity;
    self.quickBarView.frame = CGRectMake(qbX, qbY, qbW, qbH);
    self.quickBarView.layer.cornerRadius = qbH * 0.5;
    self.quickBarView.layer.shadowPath = [UIBezierPath bezierPathWithRoundedRect:self.quickBarView.bounds cornerRadius:qbH * 0.5].CGPath;

    NSUInteger iconCount = tvMode ? 3 : 2;
    CGFloat totalIconW = tvBtnW + p2BtnW + audioBtnW;
    CGFloat totalPillSpace = qbW - qbPad * (pillCount + iconCount + 1) - totalIconW;
    CGFloat itemW = (pillCount > 0) ? MAX(48.0, totalPillSpace / static_cast<CGFloat>(pillCount)) : 0.0;
    CGFloat cursorX = qbPad;
    for (Sonic06QuickBarPill *pill in visiblePills) {
        pill.frame = CGRectMake(cursorX, qbPad, itemW, itemH);
        cursorX += itemW + qbPad;
    }
    if (tvMode) {
        self.audioModeButton.frame = CGRectMake(cursorX, qbPad, audioBtnW, itemH);
        cursorX += audioBtnW + qbPad;
    }
    self.tvModeButton.frame = CGRectMake(cursorX, qbPad, tvBtnW, itemH);
    cursorX += tvBtnW + qbPad;
    self.twoPlayersButton.frame = CGRectMake(cursorX, qbPad, p2BtnW, itemH);
    self.quickBarView.transform = prevQbT;

    // 6b. Long-press Sound Dropdown ("tendina") aligned directly below audioModeButton
    CGFloat ddW = isCompact ? 236.0 : 260.0;
    CGFloat ddH = 138.0; // 3 rows x 42pt + 12pt padding
    CGFloat audioCenterX = qbX + CGRectGetMidX(self.audioModeButton.frame);
    CGFloat ddX = std::fmax(14.0, std::fmin(w - ddW - 14.0, audioCenterX - ddW * 0.5));
    CGFloat ddY = qbY + qbH + 7.0;
    CGAffineTransform prevDdT = self.audioDropdownView.transform;
    self.audioDropdownView.transform = CGAffineTransformIdentity;
    self.audioDropdownView.frame = CGRectMake(ddX, ddY, ddW, ddH);
    self.audioDropdownView.layer.shadowPath = [UIBezierPath bezierPathWithRoundedRect:self.audioDropdownView.bounds cornerRadius:15.0].CGPath;
    self.audioDropdownView.transform = prevDdT;

    // 6c. Local 2P floating "Abbina"/"Connesso" pill + QR Pairing Modal
    [self updateP2FloatingFrames];

    if (!self.toastLabel.hidden) {
        [self updateToastFrame];
    }

    // 7. Right-side camera swipe zone
    CGFloat camMinX = w * 0.54;
    CGFloat camMinY = topPad + shH + 10.0;
    self.rightCameraZone = CGRectMake(camMinX, camMinY, w - camMinX, h - camMinY);

    [self updateFPSOverlayAnchor];
}

- (void)updateFPSOverlayAnchor {
    UIEdgeInsets safe = self.safeAreaInsets;
    CGFloat leftPad = MAX(safe.left, 18.0) + 6.0;
    CGFloat topPad  = MAX(safe.top, 12.0) + 6.0;
    BOOL touchVisible = !self.hidden;
    CGFloat anchorY = topPad;
    if (touchVisible && self.btnLB && CGRectGetHeight(self.btnLB.frame) > 1.0) {
        anchorY = CGRectGetMaxY(self.btnLB.frame) + 8.0;
    }
    g_fpsAnchorWinX.store(static_cast<float>(leftPad), std::memory_order_release);
    g_fpsAnchorWinY.store(static_cast<float>(anchorY), std::memory_order_release);
}

// Find expanded hit on shoulder/menu buttons (tighter bottom pad on LB/LT so high left-stick drags aren't stolen!)
- (Sonic06PadButton *)hitOtherButtonAtPoint:(CGPoint)pt {
    for (Sonic06PadButton *btn in self.otherButtons) {
        CGFloat xPad = (btn == self.btnBack || btn == self.btnStart) ? 6.0 : 14.0;
        CGFloat topPad = 16.0;
        CGFloat botPad = (btn == self.btnLB || btn == self.btnLT) ? 8.0 : 14.0;
        CGRect hitRect = CGRectMake(
            CGRectGetMinX(btn.frame) - xPad,
            CGRectGetMinY(btn.frame) - topPad,
            CGRectGetWidth(btn.frame) + xPad * 2.0,
            CGRectGetHeight(btn.frame) + topPad + botPad
        );
        if (CGRectContainsPoint(hitRect, pt)) {
            return btn;
        }
    }
    return nil;
}

- (NSInteger)hitQuickBarItemIdAtPoint:(CGPoint)pt {
    if (!self.quickBarOpen || self.quickBarView.hidden) return 0;
    CGPoint localPt = [self convertPoint:pt toView:self.quickBarView];
    if (CGRectContainsPoint(CGRectInset(self.twoPlayersButton.frame, -4.0, -5.0), localPt)) {
        return kQuickPillTwoPlayers;
    }
    if (CGRectContainsPoint(CGRectInset(self.tvModeButton.frame, -4.0, -5.0), localPt)) {
        return kQuickPillTVMode;
    }
    if (!self.audioModeButton.hidden &&
        CGRectContainsPoint(CGRectInset(self.audioModeButton.frame, -4.0, -5.0), localPt)) {
        return kQuickPillAudio;
    }
    for (Sonic06QuickBarPill *pill in self.quickPills) {
        if (pill.hidden) continue;
        if (CGRectContainsPoint(CGRectInset(pill.frame, -3.0, -5.0), localPt)) {
            return pill.pillId;
        }
    }
    return 0;
}

// Find nearest ABXY face button inside the expanded diamond (zero dead gaps + supports thumb-sliding!)
- (Sonic06PadButton *)hitABXYButtonAtPoint:(CGPoint)pt allowDiamondFallback:(BOOL)allowFallback {
    Sonic06PadButton *best = nil;
    CGFloat bestDist = CGFLOAT_MAX;
    const CGFloat directPad = self.tvGamepadMode ? 20.0 : 16.0;
    for (Sonic06PadButton *btn in self.abxyButtons) {
        CGFloat radius = btn.bounds.size.width * 0.5 + directPad;
        CGFloat d = std::hypot(pt.x - btn.center.x, pt.y - btn.center.y);
        if (d <= radius && d < bestDist) {
            bestDist = d;
            best = btn;
        }
    }
    if (best || !allowFallback) return best;

    if (CGRectContainsPoint(self.abxyClusterZone, pt)) {
        for (Sonic06PadButton *btn in self.abxyButtons) {
            CGFloat d = std::hypot(pt.x - btn.center.x, pt.y - btn.center.y);
            if (d < bestDist) {
                bestDist = d;
                best = btn;
            }
        }
    }
    return best;
}

// Pass-through center touches outside controls/zones so ImGui menus remain tappable,
// while ALWAYS waking auto-faded controls on any touch anywhere on screen!
- (UIView *)hitTest:(CGPoint)point withEvent:(UIEvent *)event {
    if (self.hidden || !self.userInteractionEnabled || self.alpha < 0.01) {
        return nil;
    }
    // Any tap anywhere on screen immediately wakes faded controls (useful during/after cutscenes!)
    [self wakeControlsAnimated:YES];

    // QR Pairing Modal & Floating 2P Pill take top priority when visible
    if (self.p2PairingModalOpen && !self.p2PairingBackdropView.hidden) {
        return self;
    }
    if (self.twoPlayerEnabled && !self.p2StatusPillView.hidden && self.p2StatusPillView.alpha > 0.25 &&
        CGRectContainsPoint(CGRectInset(self.p2StatusPillView.frame, -8.0, -8.0), point)) {
        return self;
    }

    // Long-press Sound Dropdown, Quick-HUD Drawer & Center Clockwork Gear Button take top priority
    if (self.audioDropdownOpen && !self.audioDropdownView.hidden &&
        CGRectContainsPoint(CGRectInset(self.audioDropdownView.frame, -8.0, -8.0), point)) {
        return self;
    }
    if (self.quickBarOpen && CGRectContainsPoint(CGRectInset(self.quickBarView.frame, -8.0, -8.0), point)) {
        return self;
    }
    if (CGRectContainsPoint(self.gearHitZone, point)) {
        return self;
    }
    if (self.audioDropdownOpen) {
        [self setAudioDropdownOpen:NO animated:YES];
    }
    if ([self hitOtherButtonAtPoint:point] != nil ||
        [self hitABXYButtonAtPoint:point allowDiamondFallback:YES] != nil ||
        CGRectContainsPoint(self.dpadHitZone, point) ||
        CGRectContainsPoint(self.leftStickZone, point) ||
        CGRectContainsPoint(self.rightCameraZone, point)) {
        return self;
    }
    // Tapping outside controls closes the Quick-HUD Drawer cleanly without blocking ImGui
    if (self.quickBarOpen) {
        [self toggleQuickBarOpen:NO animated:YES];
    }
    // In TV Mode, iPhone is a dedicated controller surface (never pass touches through to empty black host view)
    return self.tvGamepadMode ? self : nil;
}

- (void)recomputeAtomicButtonState {
    uint32_t btnMask = self.dpadView.activeMask;
    uint8_t lt = 0;
    uint8_t rt = 0;
    BOOL pressedFlags[10] = {};
    NSUInteger count = MIN(self.allButtons.count, (NSUInteger)10);

    // 1. Compute & commit atomic gamepad state FIRST for zero-latency input registration!
    for (NSUInteger b = 0; b < count; ++b) {
        Sonic06PadButton *btn = self.allButtons[b];
        BOOL pressed = NO;
        for (int i = 0; i < kMaxTrackedTouches; ++i) {
            if (_slots[i].touch != nullptr && _slots[i].activeButton == btn) {
                pressed = YES;
                break;
            }
        }
        pressedFlags[b] = pressed;
        if (pressed) {
            if (btn.padTag == kTagLT) lt = 255;
            else if (btn.padTag == kTagRT) rt = 255;
            else btnMask |= static_cast<uint32_t>(btn.padTag);
        }
    }

    g_buttons.store(btnMask, std::memory_order_release);
    g_lt.store(lt, std::memory_order_release);
    g_rt.store(rt, std::memory_order_release);

    // 2. Update button visuals AFTER atomic state is already visible to the game thread!
    for (NSUInteger b = 0; b < count; ++b) {
        [self.allButtons[b] setPressedVisual:pressedFlags[b]];
    }
}

- (BOOL)isPointNearLeftStickRing:(CGPoint)pt {
    CGPoint center = self.leftStickView.center;
    CGFloat stickRadius = self.leftStickView.bounds.size.width * 0.5;
    if (stickRadius < 10.0) return NO;
    return std::hypot(pt.x - center.x, pt.y - center.y) <= (stickRadius + 14.0);
}

- (BOOL)beginLeftStickForTouch:(UITouch *)t atPoint:(CGPoint)pt {
    if ([self hasActiveRole:kRoleLeftStick]) return NO;
    if ([self allocSlotForTouch:t role:kRoleLeftStick button:nil] < 0) return NO;
    CGPoint center = self.leftStickView.center;
    CGFloat stickRadius = self.leftStickView.bounds.size.width * 0.5;
    CGFloat distFromCenter = std::hypot(pt.x - center.x, pt.y - center.y);
    if (distFromCenter <= stickRadius * 1.10) {
        // Direct tap inside/around stick ring: anchor to ring center for immediate directional throw!
        self.leftStickOrigin = center;
    } else {
        // Outer floating tap in leftStickZone: anchor cleanly at thumb landing point (zero wrong-way bias!)
        self.leftStickOrigin = pt;
    }
    [self updateLeftStickForPoint:pt];
    return YES;
}

- (void)updateLeftStickForPoint:(CGPoint)pt {
    // Tighter throw radius in handheld mode, proportionally wider ergonomic throw in TV Mode
    const CGFloat maxR = self.tvGamepadMode
        ? (self.isCompactLayout ? 46.0 : 56.0)
        : (self.isCompactLayout ? 34.0 : 42.0);
    CGFloat dx = pt.x - self.leftStickOrigin.x;
    CGFloat dy = -(pt.y - self.leftStickOrigin.y); // Xbox 360 +Y is Up
    CGFloat dist = std::hypot(dx, dy);

    // Soft-leashed dynamic stick origin: when the thumb drags past the rim, gently pull the origin along
    // (clamped around stick center) so fast left<->right or up<->down reversals respond immediately!
    const CGFloat leashR = maxR * 1.18;
    if (dist > leashR && dist > 0.001) {
        CGFloat pull = dist - leashR;
        CGFloat ux = dx / dist;
        CGFloat uy = (pt.y - self.leftStickOrigin.y) / dist;
        CGPoint nextOrigin = CGPointMake(self.leftStickOrigin.x + ux * pull,
                                         self.leftStickOrigin.y + uy * pull);
        CGPoint baseCenter = self.leftStickView.center;
        CGFloat anchorMaxR = self.leftStickView.bounds.size.width * 0.5 * 0.95;
        CGFloat adx = nextOrigin.x - baseCenter.x;
        CGFloat ady = nextOrigin.y - baseCenter.y;
        CGFloat adist = std::hypot(adx, ady);
        if (adist > anchorMaxR && adist > 0.001) {
            nextOrigin = CGPointMake(baseCenter.x + (adx / adist) * anchorMaxR,
                                     baseCenter.y + (ady / adist) * anchorMaxR);
        }
        self.leftStickOrigin = nextOrigin;
        dx = pt.x - self.leftStickOrigin.x;
        dy = -(pt.y - self.leftStickOrigin.y);
        dist = std::hypot(dx, dy);
    }

    CGFloat nx = 0.0;
    CGFloat ny = 0.0;
    CGFloat visX = 0.0;
    CGFloat visY = 0.0;

    if (dist > 0.001) {
        CGFloat rawMag = std::fmin(1.0, dist / maxR);
        CGFloat dirX = dx / dist;
        CGFloat dirY = dy / dist;
        visX = dirX * rawMag;
        visY = dirY * rawMag;

        // Eyes-free TV Mode haptic gate detent when thumb reaches the outer analog rim
        if (self.tvGamepadMode) {
            if (rawMag >= 0.85 && !self.leftStickAtOuterRim) {
                self.leftStickAtOuterRim = YES;
                [self triggerTVTactileDetentWithIntensity:0.74];
            } else if (rawMag < 0.70 && self.leftStickAtOuterRim) {
                self.leftStickAtOuterRim = NO;
            }
        }

        // 4% micro-deadzone + Xbox 360 deadzone floor (0.24) so subtle thumb tilts move Sonic immediately
        constexpr CGFloat kDead = 0.04;
        constexpr CGFloat kSat  = 0.85;
        constexpr CGFloat kMinActiveOut = 0.24;
        if (rawMag > kDead) {
            CGFloat remapped = std::fmin(1.0, (rawMag - kDead) / (kSat - kDead));
            CGFloat curved = kMinActiveOut + (1.0 - kMinActiveOut) * std::pow(remapped, 0.78);
            nx = dirX * curved;
            ny = dirY * curved;
        }
    } else {
        self.leftStickAtOuterRim = NO;
    }

    g_lx.store(static_cast<int16_t>(std::lround(nx * 32767.0)), std::memory_order_release);
    g_ly.store(static_cast<int16_t>(std::lround(ny * 32767.0)), std::memory_order_release);
    [self.leftStickView setStickVectorX:visX y:visY animated:NO];
}

- (void)updateRightCameraForPoint:(CGPoint)pt {
    constexpr CGFloat kCamRadius = 40.0;
    CGFloat dx = pt.x - self.rightStickOrigin.x;
    CGFloat dy = -(pt.y - self.rightStickOrigin.y);
    CGFloat dist = std::hypot(dx, dy);

    CGFloat nx = 0.0;
    CGFloat ny = 0.0;
    CGFloat clampedDx = dx;
    CGFloat clampedDy = dy;
    if (dist > 0.001) {
        if (dist > kCamRadius) {
            clampedDx = (dx / dist) * kCamRadius;
            clampedDy = (dy / dist) * kCamRadius;
        }
        CGFloat rawMag = std::fmin(1.0, dist / kCamRadius);
        constexpr CGFloat kCamDead = 0.04;
        if (rawMag > kCamDead) {
            CGFloat remapped = (rawMag - kCamDead) / (1.0 - kCamDead);
            CGFloat curved = std::pow(remapped, 0.82);
            nx = (dx / dist) * curved;
            ny = (dy / dist) * curved;
        }
    }

    g_rx.store(static_cast<int16_t>(std::lround(nx * 32767.0)), std::memory_order_release);
    g_ry.store(static_cast<int16_t>(std::lround(ny * 32767.0)), std::memory_order_release);

    [CATransaction begin];
    [CATransaction setDisableActions:YES];
    self.cameraGhostRing.center = CGPointMake(self.rightStickOrigin.x + clampedDx * 0.40,
                                              self.rightStickOrigin.y - clampedDy * 0.40);
    [CATransaction commit];
}

- (int)findSlotForTouch:(UITouch *)t {
    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        if (_slots[i].touch == t) return i;
    }
    return -1;
}

- (int)allocSlotForTouch:(UITouch *)t role:(TouchRole)role button:(Sonic06PadButton *)btn {
    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        if (_slots[i].touch == nullptr) {
            if (t) [self.retainedTouches addObject:t];
            _slots[i].touch = t;
            _slots[i].role = role;
            _slots[i].activeButton = btn;
            _slots[i].quickPillId = 0;
            _slots[i].dropdownRow = -1;
            return i;
        }
    }
    return -1;
}

- (void)clearSlotAtIndex:(int)idx {
    if (idx < 0 || idx >= kMaxTrackedTouches) return;
    UITouch *tracked = _slots[idx].touch;
    _slots[idx] = { nullptr, kRoleNone, nullptr, 0, -1 };
    if (tracked) {
        [self.retainedTouches removeObject:tracked];
    }
}

- (BOOL)hasActiveRole:(TouchRole)role {
    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        if (_slots[i].touch != nullptr && _slots[i].role == role) return YES;
    }
    return NO;
}

// Automatically release any touch slot whose UITouch ended/cancelled or detached from window,
// WITHOUT ever falsely pruning a live stationary/moving left-stick thumb during multi-touch!
- (BOOL)pruneStaleTouchSlotsWithEvent:(UIEvent *)event {
    NSSet<UITouch *> *allTouches = event ? [event allTouches] : nil;
    BOOL needButtonRecompute = NO;
    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        UITouch *tracked = _slots[i].touch;
        if (tracked == nullptr) continue;
        const UITouchPhase phase = tracked.phase;
        const BOOL stalePhase = (phase == UITouchPhaseEnded || phase == UITouchPhaseCancelled);
        const BOOL detachedFromWindow = (tracked.window == nil);
        const BOOL missingAndStolen = (allTouches != nil && ![allTouches containsObject:tracked] && tracked.view != self);
        if (stalePhase || detachedFromWindow || missingAndStolen) {
            TouchRole role = _slots[i].role;
            [self clearSlotAtIndex:i];
            if (role == kRoleLeftStick) {
                self.leftStickAtOuterRim = NO;
                g_lx.store(0, std::memory_order_release);
                g_ly.store(0, std::memory_order_release);
                [self.leftStickView setStickVectorX:0 y:0 animated:NO];
            } else if (role == kRoleRightCamera) {
                g_rx.store(0, std::memory_order_release);
                g_ry.store(0, std::memory_order_release);
                self.cameraGhostRing.alpha = 0.0;
            } else if (role == kRoleDPad) {
                [self.dpadView setVisualMask:0];
                needButtonRecompute = YES;
            } else if (role == kRoleABXY || role == kRoleButton) {
                needButtonRecompute = YES;
            } else if (role == kRoleGearMenu) {
                [self.gearButton setPressedVisual:NO];
            } else if (role == kRoleQuickBar) {
                [self.audioLongPressTimer invalidate];
                self.audioLongPressTimer = nil;
                self.audioLongPressTriggered = NO;
                for (Sonic06QuickBarPill *pill in self.quickPills) {
                    pill.pressedState = NO;
                }
                self.audioModeButton.pressedState = NO;
                self.tvModeButton.pressedState = NO;
                self.twoPlayersButton.pressedState = NO;
            } else if (role == kRoleAudioDropdown) {
                self.audioDropdownView.hoveredRow = -1;
            }
        }
    }
    return needButtonRecompute;
}

- (void)touchesBegan:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    [self wakeControlsAnimated:YES];
    BOOL needButtonRecompute = [self pruneStaleTouchSlotsWithEvent:event];
    int pendingHaptic = 0; // 0=none, 1=light, 2=primary ABXY

    for (UITouch *t in touches) {
        if ([self findSlotForTouch:t] >= 0) continue;
        CGPoint pt = [t locationInView:self];

        // -1. QR Pairing Modal captures all touches cleanly when open (Copy Link / Close / outside dismiss)
        if (self.p2PairingModalOpen && !self.p2PairingBackdropView.hidden) {
            [self allocSlotForTouch:t role:kRoleP2Modal button:nil];
            CGPoint cardPt = [self convertPoint:pt toView:self.p2PairingCardView];
            if (CGRectContainsPoint(CGRectInset(self.p2CardCopyBtn.frame, -8.0, -8.0), cardPt)) {
                [self copyP2LinkToPasteboard];
            } else if (CGRectContainsPoint(CGRectInset(self.p2CardCloseBtn.frame, -8.0, -8.0), cardPt)) {
                [self triggerFastTapHaptic:NO];
                [self setP2PairingModalOpen:NO animated:YES];
            } else if (!CGRectContainsPoint(self.p2PairingCardView.frame, pt)) {
                [self triggerFastTapHaptic:NO];
                [self setP2PairingModalOpen:NO animated:YES];
            }
            continue;
        }

        // -0.5. Floating "Abbina" / "Connesso" Pill opens QR Pairing Modal on tap
        if (self.twoPlayerEnabled && !self.p2StatusPillView.hidden && self.p2StatusPillView.alpha > 0.25 &&
            CGRectContainsPoint(CGRectInset(self.p2StatusPillView.frame, -8.0, -8.0), pt)) {
            [self allocSlotForTouch:t role:kRoleP2Pill button:nil];
            [self triggerFastTapHaptic:YES];
            [self setP2PairingModalOpen:YES animated:YES];
            continue;
        }

        // 0. Long-press Sound Dropdown menu rows (when open)
        if (self.audioDropdownOpen && !self.audioDropdownView.hidden &&
            CGRectContainsPoint(CGRectInset(self.audioDropdownView.frame, -8.0, -8.0), pt)) {
            int slot = [self allocSlotForTouch:t role:kRoleAudioDropdown button:nil];
            if (slot >= 0) {
                CGPoint localPt = [self convertPoint:pt toView:self.audioDropdownView];
                NSInteger row = [self.audioDropdownView rowIndexAtLocalPoint:localPt];
                _slots[slot].dropdownRow = row;
                self.audioDropdownView.hoveredRow = row;
                if (pendingHaptic == 0) pendingHaptic = 1;
            }
            continue;
        }

        // 0a. Quick-HUD Drawer pills, Sound button, TV Mode button & 2-Player button (when open)
        if (self.quickBarOpen && CGRectContainsPoint(CGRectInset(self.quickBarView.frame, -8.0, -8.0), pt)) {
            NSInteger itemId = [self hitQuickBarItemIdAtPoint:pt];
            int slot = [self allocSlotForTouch:t role:kRoleQuickBar button:nil];
            if (slot >= 0 && itemId != 0) {
                _slots[slot].quickPillId = itemId;
                if (itemId == kQuickPillAudio) {
                    // Defer action until touchesEnded (short tap cycles mode) or 0.36s hold (long press opens dropdown!)
                    self.audioModeButton.pressedState = YES;
                    self.audioTouchStartPoint = pt;
                    self.audioLongPressTriggered = NO;
                    [self.audioLongPressTimer invalidate];
                    __weak typeof(self) weakSelf = self;
                    self.audioLongPressTimer = [NSTimer scheduledTimerWithTimeInterval:0.36
                                                                               repeats:NO
                                                                                 block:^(NSTimer * _Nonnull timer) {
                        (void)timer;
                        MarathonTouchOverlayView *strongSelf = weakSelf;
                        if (!strongSelf || !strongSelf.tvGamepadMode || !strongSelf.quickBarOpen) return;
                        strongSelf.audioLongPressTriggered = YES;
                        [strongSelf triggerFastTapHaptic:YES];
                        [strongSelf setAudioDropdownOpen:YES animated:YES];
                    }];
                } else {
                    if (self.audioDropdownOpen) {
                        [self setAudioDropdownOpen:NO animated:YES];
                    }
                    if (itemId == kQuickPillTVMode) {
                        self.tvModeButton.pressedState = YES;
                    } else if (itemId == kQuickPillTwoPlayers) {
                        self.twoPlayersButton.pressedState = YES;
                    } else {
                        for (Sonic06QuickBarPill *pill in self.quickPills) {
                            if (pill.pillId == itemId) {
                                pill.pressedState = YES;
                                break;
                            }
                        }
                    }
                    [self handleQuickPillAction:itemId];
                }
            }
            continue;
        }

        // 0b. Top-Center Multifunction Clockwork Gear Button
        if (CGRectContainsPoint(self.gearHitZone, pt)) {
            if ([self allocSlotForTouch:t role:kRoleGearMenu button:nil] >= 0) {
                [self.gearButton setPressedVisual:YES];
                [self toggleQuickBarOpen:!self.quickBarOpen animated:YES];
                if (pendingHaptic == 0) pendingHaptic = 1;
            }
            continue;
        }

        // Tapping any control closes the open Sound dropdown cleanly
        if (self.audioDropdownOpen) {
            [self setAudioDropdownOpen:NO animated:YES];
        }

        // 1. Check shoulders / triggers / BACK / START (expanded +16pt hit rect)
        Sonic06PadButton *otherBtn = [self hitOtherButtonAtPoint:pt];
        if (otherBtn) {
            if ([self allocSlotForTouch:t role:kRoleButton button:otherBtn] >= 0) {
                if (self.tvGamepadMode) {
                    pendingHaptic = 2;
                } else if (pendingHaptic == 0) {
                    pendingHaptic = 1;
                }
                needButtonRecompute = YES;
            }
            continue;
        }

        // 2. Check ABXY face buttons (zero dead gaps inside diamond + supports thumb-sliding!)
        Sonic06PadButton *abxyBtn = [self hitABXYButtonAtPoint:pt allowDiamondFallback:YES];
        if (abxyBtn) {
            if ([self allocSlotForTouch:t role:kRoleABXY button:abxyBtn] >= 0) {
                pendingHaptic = 2;
                needButtonRecompute = YES;
            }
            continue;
        }

        // 2b. Prioritize direct touches on/around the Left Analog Stick ring BEFORE D-Pad
        // so pushing right on the joystick NEVER gets accidentally captured as D-Pad!
        if (![self hasActiveRole:kRoleLeftStick] && [self isPointNearLeftStickRing:pt]) {
            if ([self beginLeftStickForTouch:t atPoint:pt]) {
                if (pendingHaptic == 0) pendingHaptic = 1;
            }
            continue;
        }

        // 3. Check 8-way D-Pad (tight left edge so stick never loses right-side touches)
        if (![self hasActiveRole:kRoleDPad] && CGRectContainsPoint(self.dpadHitZone, pt)) {
            if ([self allocSlotForTouch:t role:kRoleDPad button:nil] >= 0) {
                CGPoint localPt = [self convertPoint:pt toView:self.dpadView];
                uint32_t newMask = [self.dpadView directionMaskForLocalPoint:localPt];
                [self.dpadView setVisualMask:newMask];
                if (newMask != 0 && pendingHaptic == 0) pendingHaptic = 1;
                needButtonRecompute = YES;
            }
            continue;
        }

        // 4. Check Left Analog Stick outer floating capture zone (instant directional response!)
        if (![self hasActiveRole:kRoleLeftStick] && CGRectContainsPoint(self.leftStickZone, pt)) {
            if ([self beginLeftStickForTouch:t atPoint:pt]) {
                if (pendingHaptic == 0) pendingHaptic = 1;
            }
            continue;
        }

        // 5. Right camera swipe zone
        if (![self hasActiveRole:kRoleRightCamera] && CGRectContainsPoint(self.rightCameraZone, pt)) {
            if ([self allocSlotForTouch:t role:kRoleRightCamera button:nil] >= 0) {
                self.rightStickOrigin = pt;
                [CATransaction begin];
                [CATransaction setDisableActions:YES];
                self.cameraGhostRing.center = pt;
                self.cameraGhostRing.alpha = 0.55;
                [CATransaction commit];
            }
        }
    }

    // Commit atomic button state BEFORE triggering haptics so game thread sees press with zero delay!
    if (needButtonRecompute) {
        [self recomputeAtomicButtonState];
    }
    if (pendingHaptic != 0) {
        [self triggerFastTapHaptic:(pendingHaptic == 2)];
    }
}

- (void)touchesMoved:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    BOOL needButtonRecompute = [self pruneStaleTouchSlotsWithEvent:event];
    int pendingHaptic = 0;

    for (UITouch *t in touches) {
        CGPoint pt = [t locationInView:self];
        int idx = [self findSlotForTouch:t];
        if (idx < 0) {
            // Seamless left-stick drag adoption: if a quick thumb re-press overlapped a previous touch
            // or recovered from a screen-edge gesture, adopt the drag immediately instead of dropping it!
            if (!self.p2PairingModalOpen && !self.audioDropdownOpen &&
                ![self hasActiveRole:kRoleLeftStick] &&
                ([self isPointNearLeftStickRing:pt] || CGRectContainsPoint(self.leftStickZone, pt)) &&
                !CGRectContainsPoint(self.gearHitZone, pt) &&
                !CGRectContainsPoint(self.dpadHitZone, pt) &&
                [self hitOtherButtonAtPoint:pt] == nil) {
                [self beginLeftStickForTouch:t atPoint:pt];
            }
            continue;
        }

        switch (_slots[idx].role) {
            case kRoleLeftStick:
                [self updateLeftStickForPoint:pt];
                break;

            case kRoleRightCamera:
                [self updateRightCameraForPoint:pt];
                break;

            case kRoleDPad: {
                CGPoint localPt = [self convertPoint:pt toView:self.dpadView];
                uint32_t prevMask = self.dpadView.activeMask;
                uint32_t newMask = [self.dpadView directionMaskForLocalPoint:localPt];
                if (newMask != prevMask) {
                    [self.dpadView setVisualMask:newMask];
                    if (newMask != 0 && pendingHaptic == 0) pendingHaptic = 1;
                    needButtonRecompute = YES;
                }
                break;
            }

            case kRoleABXY: {
                // Seamless thumb-sliding across A / B / X / Y (essential for Sonic combos!)
                Sonic06PadButton *nextBtn = [self hitABXYButtonAtPoint:pt allowDiamondFallback:YES];
                if (nextBtn != _slots[idx].activeButton) {
                    _slots[idx].activeButton = nextBtn;
                    if (nextBtn != nil) pendingHaptic = 2;
                    needButtonRecompute = YES;
                }
                break;
            }

            case kRoleQuickBar: {
                if (_slots[idx].quickPillId == kQuickPillAudio) {
                    if (!self.audioLongPressTriggered) {
                        CGFloat moved = std::hypot(pt.x - self.audioTouchStartPoint.x, pt.y - self.audioTouchStartPoint.y);
                        if (moved > 28.0) {
                            [self.audioLongPressTimer invalidate];
                            self.audioLongPressTimer = nil;
                            self.audioModeButton.pressedState = NO;
                        }
                    } else if (self.audioDropdownOpen && !self.audioDropdownView.hidden) {
                        // Allow hold-and-slide directly into the 3 dropdown options (iOS context-menu feel!)
                        CGPoint ddPt = [self convertPoint:pt toView:self.audioDropdownView];
                        NSInteger row = [self.audioDropdownView rowIndexAtLocalPoint:ddPt];
                        if (row != self.audioDropdownView.hoveredRow) {
                            self.audioDropdownView.hoveredRow = row;
                            _slots[idx].dropdownRow = row;
                            if (row >= 0 && pendingHaptic == 0) pendingHaptic = 1;
                        }
                    }
                }
                break;
            }

            case kRoleAudioDropdown: {
                CGPoint ddPt = [self convertPoint:pt toView:self.audioDropdownView];
                NSInteger row = [self.audioDropdownView rowIndexAtLocalPoint:ddPt];
                if (row != _slots[idx].dropdownRow) {
                    _slots[idx].dropdownRow = row;
                    self.audioDropdownView.hoveredRow = row;
                    if (row >= 0 && pendingHaptic == 0) pendingHaptic = 1;
                }
                break;
            }

            case kRoleButton:
            default:
                break;
        }
    }

    if (needButtonRecompute) {
        [self recomputeAtomicButtonState];
    }
    if (pendingHaptic != 0) {
        [self triggerFastTapHaptic:(pendingHaptic == 2)];
    }
}

- (void)touchesEnded:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    BOOL needButtonRecompute = [self pruneStaleTouchSlotsWithEvent:event];
    BOOL releasedPrimaryButton = NO;
    for (UITouch *t in touches) {
        int idx = [self findSlotForTouch:t];
        if (idx < 0) continue;

        TouchRole role = _slots[idx].role;
        NSInteger pillId = _slots[idx].quickPillId;
        NSInteger ddRow  = _slots[idx].dropdownRow;
        CGPoint endPt = [t locationInView:self];
        [self clearSlotAtIndex:idx];

        switch (role) {
            case kRoleLeftStick: {
                self.leftStickAtOuterRim = NO;
                g_lx.store(0, std::memory_order_release);
                g_ly.store(0, std::memory_order_release);
                [self.leftStickView setStickVectorX:0 y:0 animated:YES];
                break;
            }

            case kRoleRightCamera: {
                g_rx.store(0, std::memory_order_release);
                g_ry.store(0, std::memory_order_release);
                [CATransaction begin];
                [CATransaction setDisableActions:YES];
                self.cameraGhostRing.alpha = 0.0;
                [CATransaction commit];
                break;
            }

            case kRoleDPad: {
                [self.dpadView setVisualMask:0];
                needButtonRecompute = YES;
                break;
            }

            case kRoleABXY:
            case kRoleButton:
                releasedPrimaryButton = YES;
                needButtonRecompute = YES;
                break;

            case kRoleGearMenu:
                [self.gearButton setPressedVisual:NO];
                break;

            case kRoleQuickBar:
                for (Sonic06QuickBarPill *pill in self.quickPills) {
                    if (pill.pillId == pillId || pill.pressedState) {
                        pill.pressedState = NO;
                    }
                }
                if (pillId == kQuickPillTVMode || self.tvModeButton.pressedState) {
                    self.tvModeButton.pressedState = NO;
                }
                if (pillId == kQuickPillTwoPlayers || self.twoPlayersButton.pressedState) {
                    self.twoPlayersButton.pressedState = NO;
                }
                if (pillId == kQuickPillAudio) {
                    BOOL wasLongPress = self.audioLongPressTriggered;
                    [self.audioLongPressTimer invalidate];
                    self.audioLongPressTimer = nil;
                    self.audioLongPressTriggered = NO;
                    self.audioModeButton.pressedState = NO;

                    if (wasLongPress) {
                        // If user slid down onto a row while holding, select it immediately; otherwise keep menu open!
                        CGPoint ddPt = [self convertPoint:endPt toView:self.audioDropdownView];
                        NSInteger picked = [self.audioDropdownView rowIndexAtLocalPoint:ddPt];
                        if (picked >= 0 && picked <= 2) {
                            [self triggerFastTapHaptic:YES];
                            [self selectTVAudioMode:picked showToast:YES];
                            [self setAudioDropdownOpen:NO animated:YES];
                        } else {
                            self.audioDropdownView.hoveredRow = -1;
                        }
                    } else {
                        // Short tap (< 0.36s): close open dropdown OR cycle TV -> iPhone -> 3D Split -> TV
                        CGFloat moved = std::hypot(endPt.x - self.audioTouchStartPoint.x, endPt.y - self.audioTouchStartPoint.y);
                        if (moved <= 32.0) {
                            if (self.audioDropdownOpen) {
                                [self triggerFastTapHaptic:NO];
                                [self setAudioDropdownOpen:NO animated:YES];
                            } else {
                                NSInteger nextMode = (self.tvAudioMode + 1) % 3;
                                [self triggerFastTapHaptic:YES];
                                [self selectTVAudioMode:nextMode showToast:YES];
                            }
                        }
                    }
                }
                break;

            case kRoleAudioDropdown: {
                self.audioDropdownView.hoveredRow = -1;
                CGPoint ddPt = [self convertPoint:endPt toView:self.audioDropdownView];
                NSInteger picked = [self.audioDropdownView rowIndexAtLocalPoint:ddPt];
                if (picked < 0) picked = ddRow;
                if (picked >= 0 && picked <= 2) {
                    [self triggerFastTapHaptic:YES];
                    [self selectTVAudioMode:picked showToast:YES];
                }
                [self setAudioDropdownOpen:NO animated:YES];
                break;
            }

            default:
                break;
        }
    }

    if (needButtonRecompute) {
        [self recomputeAtomicButtonState];
    }
    // Crisp tactile microswitch release click in TV Mode so eyes-free fingers confirm button lift
    if (releasedPrimaryButton && self.tvGamepadMode) {
        [self triggerTVTactileDetentWithIntensity:0.55];
    }
    if (![self hasAnyActiveTouch]) {
        [self scheduleIdleFadeTimer];
    }
}

- (void)touchesCancelled:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event {
    [self touchesEnded:touches withEvent:event];
}

- (void)resetAllInputs {
    for (int i = 0; i < kMaxTrackedTouches; ++i) {
        _slots[i] = { nullptr, kRoleNone, nullptr, 0, -1 };
    }
    [self.retainedTouches removeAllObjects];
    [self.audioLongPressTimer invalidate];
    self.audioLongPressTimer = nil;
    self.audioLongPressTriggered = NO;
    self.audioDropdownView.hoveredRow = -1;
    self.leftStickAtOuterRim = NO;
    g_buttons.store(0, std::memory_order_release);
    g_lt.store(0, std::memory_order_release);
    g_rt.store(0, std::memory_order_release);
    g_lx.store(0, std::memory_order_release);
    g_ly.store(0, std::memory_order_release);
    g_rx.store(0, std::memory_order_release);
    g_ry.store(0, std::memory_order_release);

    [self.leftStickView setStickVectorX:0 y:0 animated:NO];
    [self.dpadView setVisualMask:0];
    self.cameraGhostRing.alpha = 0.0;
    for (Sonic06PadButton *btn in self.allButtons) {
        [btn setPressedVisual:NO];
    }
    [self.gearButton setPressedVisual:NO];
    for (Sonic06QuickBarPill *pill in self.quickPills) {
        pill.pressedState = NO;
    }
    self.audioModeButton.pressedState = NO;
    self.tvModeButton.pressedState = NO;
    self.twoPlayersButton.pressedState = NO;
    [self scheduleIdleFadeTimer];
}

- (void)observePhysicalControllers {
    NSNotificationCenter *nc = [NSNotificationCenter defaultCenter];
    [nc addObserverForName:GCControllerDidConnectNotification
                    object:nil
                     queue:[NSOperationQueue mainQueue]
                usingBlock:^(__unused NSNotification *note) {
        BOOL hasPhysical = ([GCController controllers].count > 0);
        g_hasPhysicalController.store(hasPhysical ? true : false, std::memory_order_release);
        if (hasPhysical) {
            [self toggleQuickBarOpen:NO animated:NO];
            [self resetAllInputs];
        }
        // Keep overlay reachable while in TV Mode so user can still toggle TV Mode OFF anytime
        self.hidden = hasPhysical && !self.tvGamepadMode;
        [self updateFPSOverlayAnchor];
        if (!hasPhysical || self.tvGamepadMode) [self wakeControlsAnimated:YES];
    }];
    [nc addObserverForName:GCControllerDidDisconnectNotification
                    object:nil
                     queue:[NSOperationQueue mainQueue]
                usingBlock:^(__unused NSNotification *note) {
        BOOL hasPhysical = ([GCController controllers].count > 0);
        g_hasPhysicalController.store(hasPhysical ? true : false, std::memory_order_release);
        self.hidden = hasPhysical && !self.tvGamepadMode;
        [self updateFPSOverlayAnchor];
        if (!hasPhysical || self.tvGamepadMode) [self wakeControlsAnimated:YES];
    }];
}

@end

static MarathonTouchOverlayView *g_overlayView = nil;
static std::atomic<uint64_t> g_lastRumbleMs{0};
static std::atomic<bool> g_edgeDeferralInstalled{false};

// Defer ALL 4 screen edges on SDL's root UIViewController so iOS NEVER delays touches near edges by 150-300ms!
static UIRectEdge MarathonIOSDeferAllEdgesIMP(id self, SEL _cmd) {
    (void)self;
    (void)_cmd;
    return UIRectEdgeAll;
}

static void InstallEdgeDeferralOnVC(UIViewController *vc, NSMutableSet<NSString *> *swizzledClasses) {
    if (!vc) return;
    Class vcCls = [vc class];
    if (vcCls) {
        NSString *clsName = NSStringFromClass(vcCls);
        if (clsName && ![swizzledClasses containsObject:clsName]) {
            [swizzledClasses addObject:clsName];
            class_replaceMethod(
                vcCls,
                @selector(preferredScreenEdgesDeferringSystemGestures),
                (IMP)MarathonIOSDeferAllEdgesIMP,
                "Q@:"
            );
        }
    }
    [vc setNeedsUpdateOfScreenEdgesDeferringSystemGestures];
    for (UIViewController *child in vc.childViewControllers) {
        InstallEdgeDeferralOnVC(child, swizzledClasses);
    }
}

static void ConfigureInstantTouchDelivery(UIWindow *keyWin, UIView *hostView) {
    if (!keyWin) return;
    static NSMutableSet<NSString *> *s_swizzledVCClasses = nil;
    if (!s_swizzledVCClasses) {
        s_swizzledVCClasses = [NSMutableSet set];
    }
    UIViewController *rootVC = keyWin.rootViewController;
    if (rootVC) {
        g_edgeDeferralInstalled.store(true, std::memory_order_relaxed);
        InstallEdgeDeferralOnVC(rootVC, s_swizzledVCClasses);
    }
    for (UIGestureRecognizer *gr in keyWin.gestureRecognizers) {
        gr.delaysTouchesBegan = NO;
        gr.delaysTouchesEnded = NO;
    }
    if (hostView) {
        for (UIGestureRecognizer *gr in hostView.gestureRecognizers) {
            gr.delaysTouchesBegan = NO;
            gr.delaysTouchesEnded = NO;
            NSString *grName = NSStringFromClass([gr class]) ?: @"";
            if (![grName hasPrefix:@"_UI"]) {
                gr.cancelsTouchesInView = NO;
            }
        }
    }
}

static UIWindow *FindActiveAppWindow() {
    UIWindow *fallback = nil;
    for (UIScene *s in [UIApplication sharedApplication].connectedScenes) {
        if (![s isKindOfClass:[UIWindowScene class]]) continue;
        UIWindowScene *ws = (UIWindowScene *)s;
        if (![ws.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) continue;
        for (UIWindow *w in ws.windows) {
            if (w.isKeyWindow) return w;
            if (!fallback && !w.hidden) fallback = w;
        }
    }
    return fallback;
}

static void AttachVirtualControllerAttempt(int remainingAttempts) {
    dispatch_async(dispatch_get_main_queue(), ^{
        UIWindow *keyWin = FindActiveAppWindow();
        if (!keyWin) {
            if (remainingAttempts > 0) {
                dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.25 * NSEC_PER_SEC)),
                               dispatch_get_main_queue(), ^{
                    AttachVirtualControllerAttempt(remainingAttempts - 1);
                });
            }
            return;
        }
        UIView *hostView = keyWin.rootViewController ? keyWin.rootViewController.view : keyWin;
        ConfigureInstantTouchDelivery(keyWin, hostView);
        const BOOL hasPhysical = ([GCController controllers].count > 0);
        g_hasPhysicalController.store(hasPhysical ? true : false, std::memory_order_release);
        if (g_overlayView) {
            if (g_overlayView.superview != hostView) {
                [g_overlayView removeFromSuperview];
                g_overlayView.frame = hostView.bounds;
                [hostView addSubview:g_overlayView];
                [g_overlayView setNeedsLayout];
            }
            [hostView bringSubviewToFront:g_overlayView];
            return;
        }
        g_overlayView = [[MarathonTouchOverlayView alloc] initWithFrame:hostView.bounds];
        g_overlayView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        g_overlayView.hidden = hasPhysical;
        [hostView addSubview:g_overlayView];
        [hostView bringSubviewToFront:g_overlayView];
        [g_overlayView setNeedsLayout];
        [g_overlayView layoutIfNeeded];
    });
}

extern "C" {

void MarathonIOS_AttachVirtualController(void*) {
    AttachVirtualControllerAttempt(12);
}

void MarathonIOS_SetVirtualControllerVisible(bool visible) {
    dispatch_async(dispatch_get_main_queue(), ^{
        const BOOL hasPhysical = ([GCController controllers].count > 0);
        g_hasPhysicalController.store(hasPhysical ? true : false, std::memory_order_release);
        if (g_overlayView) {
            if (!visible) {
                if (g_overlayView.tvGamepadMode) {
                    [g_overlayView disableTVModeWithNotify:NO];
                }
                [g_overlayView toggleQuickBarOpen:NO animated:NO];
                [g_overlayView resetAllInputs];
            }
            g_overlayView.hidden = (!visible || hasPhysical) && !g_overlayView.tvGamepadMode;
            [g_overlayView updateFPSOverlayAnchor];
            if (visible && (!hasPhysical || g_overlayView.tvGamepadMode)) {
                [g_overlayView wakeControlsAnimated:YES];
            }
        }
    });
}

void MarathonIOS_GetFPSOverlayAnchorPoints(float* outWinX, float* outWinY) {
    if (outWinX) *outWinX = g_fpsAnchorWinX.load(std::memory_order_acquire);
    if (outWinY) *outWinY = g_fpsAnchorWinY.load(std::memory_order_acquire);
}

bool MarathonIOS_HasPhysicalController(void) {
    return g_hasPhysicalController.load(std::memory_order_acquire);
}

void MarathonIOS_SetCharacterTheme(int theme) {
    if (theme < MARATHON_THEME_SONIC || theme > MARATHON_THEME_SILVER) {
        theme = MARATHON_THEME_SONIC;
    }
    int prev = g_currentTheme.exchange(theme, std::memory_order_relaxed);
    if (prev == theme) return;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (g_overlayView) {
            [g_overlayView applyTheme:theme animated:YES];
        }
    });
}

void MarathonIOS_GetVirtualControllerState(MarathonTouchGamepadState* outState) {
    if (!outState) return;
    outState->buttons      = g_buttons.load(std::memory_order_acquire);
    outState->leftTrigger  = g_lt.load(std::memory_order_acquire);
    outState->rightTrigger = g_rt.load(std::memory_order_acquire);
    outState->thumbLX      = g_lx.load(std::memory_order_acquire);
    outState->thumbLY      = g_ly.load(std::memory_order_acquire);
    outState->thumbRX      = g_rx.load(std::memory_order_acquire);
    outState->thumbRY      = g_ry.load(std::memory_order_acquire);
}

void MarathonIOS_ResetVirtualControllerInputs(void) {
    g_buttons.store(0, std::memory_order_release);
    g_lt.store(0, std::memory_order_release);
    g_rt.store(0, std::memory_order_release);
    g_lx.store(0, std::memory_order_release);
    g_ly.store(0, std::memory_order_release);
    g_rx.store(0, std::memory_order_release);
    g_ry.store(0, std::memory_order_release);

    if ([NSThread isMainThread]) {
        if (g_overlayView) [g_overlayView resetAllInputs];
    } else {
        dispatch_async(dispatch_get_main_queue(), ^{
            if (g_overlayView) [g_overlayView resetAllInputs];
        });
    }
}

void MarathonIOS_TriggerHapticRumble(uint16_t lowFreqMotor, uint16_t highFreqMotor) {
    float intensity = std::fmin(1.0f, (static_cast<float>(lowFreqMotor) + static_cast<float>(highFreqMotor)) / 65535.0f);
    if (intensity < 0.12f) return;

    struct timespec ts{};
    clock_gettime(CLOCK_MONOTONIC, &ts);
    uint64_t nowMs = static_cast<uint64_t>(ts.tv_sec) * 1000ULL + static_cast<uint64_t>(ts.tv_nsec) / 1000000ULL;
    uint64_t last = g_lastRumbleMs.load(std::memory_order_relaxed);
    if (nowMs - last < 60) return;
    if (!g_lastRumbleMs.compare_exchange_strong(last, nowMs, std::memory_order_relaxed)) return;

    float sharpness = (highFreqMotor > lowFreqMotor) ? 0.78f : 0.35f;
    dispatch_async(dispatch_get_main_queue(), ^{
        if (g_overlayView && !g_overlayView.hidden) {
            [g_overlayView playRumbleHaptic:intensity sharpness:sharpness];
        }
    });
}

} // extern "C"
