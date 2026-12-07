// Clean-room Local 2P LAN Server (HTTP + RFC 6455 WebSocket + Live MJPEG Video Stream) for KronosiOS
// Powered by Apple Network.framework (nw_listener_t / nw_connection_t) for native iOS 17/18/26
// Personal Hotspot (bridge100), Local Wi-Fi (en0), Local Network permission, and background survival.
// Includes zero-overhead optional GPU->Shared->JPEG live frame streaming (/stream.mjpg) to Smartphone 2.

#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <Network/Network.h>
#import <Metal/Metal.h>
#import <CoreGraphics/CoreGraphics.h>
#import <ImageIO/ImageIO.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <CommonCrypto/CommonDigest.h>

#include <ios_p2_server.h>

#include <algorithm>
#include <arpa/inet.h>
#include <atomic>
#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <ifaddrs.h>
#include <mutex>
#include <net/if.h>
#include <netinet/in.h>
#include <string>
#include <sys/socket.h>
#include <unistd.h>
#include <vector>

@interface KronosP2Conn : NSObject
@property (nonatomic, strong) nw_connection_t conn;
@property (nonatomic, assign) BOOL isWebSocket;
@property (nonatomic, assign) BOOL isVideoStream;
@property (nonatomic, assign) BOOL videoSendInFlight;
@property (nonatomic, assign) BOOL closed;
@property (nonatomic, strong) NSMutableData *rxBuf;
@property (nonatomic, assign) CFAbsoluteTime lastActivity;
@end

@implementation KronosP2Conn
- (instancetype)initWithConnection:(nw_connection_t)connection {
    self = [super init];
    if (self) {
        _conn = connection;
        _isWebSocket = NO;
        _isVideoStream = NO;
        _videoSendInFlight = NO;
        _closed = NO;
        _rxBuf = [[NSMutableData alloc] initWithCapacity:4096];
        _lastActivity = CFAbsoluteTimeGetCurrent();
    }
    return self;
}
@end

namespace {

struct P2StreamQualitySpec {
    uint32_t width;
    uint32_t height;
    float jpegQuality;
    double minIntervalSec;
};

static inline P2StreamQualitySpec GetStreamQualitySpec(int quality) {
    switch (quality) {
        case MARATHON_P2_QUALITY_SMOOTH:
            return { 480u, 270u, 0.42f, 0.025 }; // ~40 FPS cap, ~9-13 KB/frame (Hotspot optimal)
        case MARATHON_P2_QUALITY_HIGH:
            return { 854u, 480u, 0.72f, 0.032 }; // ~31 FPS cap, crisp HD (Wi-Fi)
        case MARATHON_P2_QUALITY_BALANCED:
        default:
            return { 640u, 360u, 0.56f, 0.030 }; // ~33 FPS cap, balanced clarity & FPS
    }
}

static const char * const kP2StreamMSL = R"MSL(
#include <metal_stdlib>
using namespace metal;

struct P2StreamOut {
    float4 position [[position]];
    float2 uv;
};

struct P2StreamUniforms {
    float gamma;
    float cropX;
    float cropY;
    float cropW;
    float cropH;
    uint hasUi;
    uint _pad0;
    uint _pad1;
};

vertex P2StreamOut p2_stream_vs(uint vid [[vertex_id]]) {
    float2 pos[3] = { float2(-1.0, -1.0), float2(3.0, -1.0), float2(-1.0, 3.0) };
    float2 uv[3]  = { float2( 0.0,  1.0), float2(2.0,  1.0), float2( 0.0, -1.0) };
    P2StreamOut o;
    o.position = float4(pos[vid], 0.0, 1.0);
    o.uv = uv[vid];
    return o;
}

fragment float4 p2_stream_fs(P2StreamOut in [[stage_in]],
                             texture2d<float> sceneTex [[texture(0)]],
                             texture2d<float> uiTex [[texture(1)]],
                             constant P2StreamUniforms &u [[buffer(0)]]) {
    constexpr sampler s(mag_filter::linear, min_filter::linear, address::clamp_to_edge);
    float2 cropMin = float2(u.cropX, u.cropY);
    float2 cropSize = float2((u.cropW > 0.01f) ? u.cropW : 1.0f,
                             (u.cropH > 0.01f) ? u.cropH : 1.0f);
    float2 texel = float2(1.0f / float(sceneTex.get_width()), 1.0f / float(sceneTex.get_height()));
    float2 safeMin = cropMin + texel * 0.5f;
    float2 safeMax = cropMin + cropSize - texel * 0.5f;
    float2 sampleUv = clamp(cropMin + in.uv * cropSize, safeMin, safeMax);

    float4 c = sceneTex.sample(s, sampleUv);
    float g = (u.gamma > 0.05 && u.gamma < 6.0) ? u.gamma : 1.0;
    float3 rgb = pow(max(c.rgb, float3(0.0)), float3(g));
    if (u.hasUi != 0u) {
        float4 ui = uiTex.sample(s, in.uv);
        rgb = ui.rgb + rgb * (1.0 - clamp(ui.a, 0.0, 1.0));
    }
    return float4(clamp(rgb, 0.0, 1.0), 1.0);
}
)MSL";

// Self-contained KronosiOS 2P Browser Controller + Live Video Stream App (zero external assets!)
// - Automatically starts with LARGE ergonomic buttons (ideal when looking at TV/host screen)
// - Connects live MJPEG video stream (/stream.mjpg) upon pairing -> automatically morphs into
//   full-screen Live Game Video with CLASSIC-SIZE translucent Sonic '06 controls so P2 can play
//   completely independently from their own phone!
// - Toggle "Video ON/OFF" anytime to switch instantaneously between Live Screen (classic) & Big Pad!
static const char* const kKronosP2ControllerHtml = R"KRONOS_P2_HTML(<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta id="vpMeta" name="viewport" content="width=device-width,initial-scale=1.0,minimum-scale=1.0,maximum-scale=1.0,user-scalable=no,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="mobile-web-app-capable" content="yes">
<meta name="theme-color" content="#050814">
<title>KronosiOS — 2P Controller</title>
<style>
  /* Exact P1 Sonic '06 Action-Gauge Theme Palettes (Sonic / Shadow / Silver) */
  :root {
    --primary: #1a7aff;
    --primary-soft: rgba(26, 122, 255, 0.52);
    --primary-glow: rgba(31, 134, 255, 0.78);
    --secondary: #f5faff;
    --secondary-ring: rgba(245, 250, 255, 0.44);
    --fill: rgba(10, 28, 66, 0.68);
    --fill-pressed: rgba(41, 148, 255, 0.74);
    --knob-fill: rgba(31, 117, 250, 0.94);
    --gear-rim: #c4a46b;
    --gear-rim-light: #fae075;
    --gear-rim-dark: #2480fa;
    --gear-bg: rgba(10, 23, 54, 0.88);
    --bg-a: #0a1738;
    --bg-b: #040814;

    /* Large / TV Controller-Only ergonomic sizing (lifted comfortably off bottom edge) */
    --ctrl-opacity: 0.96;
    --stick-size: clamp(144px, 40dvh, 188px);
    --knob-size: clamp(60px, 16.8dvh, 80px);
    --dpad-size: clamp(98px, 27.5dvh, 128px);
    --face-size: clamp(60px, 16.8dvh, 78px);
    --face-spread: clamp(54px, 15.0dvh, 70px);
    --sh-w: clamp(78px, 12.2vw, 102px);
    --sh-h: clamp(36px, 9.8dvh, 44px);
    --menu-w: clamp(70px, 10.2vw, 86px);
    --menu-h: clamp(32px, 8.8dvh, 38px);
    --gear-size: clamp(42px, 11.2dvh, 50px);
    --bottom-lift: max(36px, calc(env(safe-area-inset-bottom) + 12dvh));
    --side-pad-l: max(34px, calc(env(safe-area-inset-left) + 16px));
    --side-pad-r: max(32px, calc(env(safe-area-inset-right) + 16px));
  }
  body[data-theme="shadow"] {
    --primary: #eb1c2e;
    --primary-soft: rgba(235, 28, 46, 0.56);
    --primary-glow: rgba(255, 42, 62, 0.84);
    --secondary: #ffc73d;
    --secondary-ring: rgba(255, 199, 61, 0.48);
    --fill: rgba(13, 10, 13, 0.76);
    --fill-pressed: rgba(219, 26, 41, 0.76);
    --knob-fill: rgba(36, 8, 13, 0.95);
    --gear-rim: #d9a73a;
    --gear-rim-light: #ffc252;
    --gear-rim-dark: #c71f2e;
    --gear-bg: rgba(15, 8, 13, 0.88);
    --bg-a: #260911;
    --bg-b: #080407;
  }
  body[data-theme="silver"] {
    --primary: #3ddbff;
    --primary-soft: rgba(61, 219, 255, 0.56);
    --primary-glow: rgba(92, 232, 255, 0.86);
    --secondary: #f5fcff;
    --secondary-ring: rgba(245, 252, 255, 0.52);
    --fill: rgba(23, 56, 77, 0.60);
    --fill-pressed: rgba(82, 230, 255, 0.70);
    --knob-fill: rgba(235, 250, 255, 0.92);
    --gear-rim: #b8e8f5;
    --gear-rim-light: #f0fcff;
    --gear-rim-dark: #33c2f5;
    --gear-bg: rgba(15, 41, 56, 0.86);
    --bg-a: #0a2530;
    --bg-b: #040c12;
  }

  /* Handheld Live-Video overlay sizing matching P1's exact on-screen Sonic '06 proportions */
  body.mode-video {
    --ctrl-opacity: 0.78;
    --stick-size: clamp(118px, 31.5dvh, 148px);
    --knob-size: clamp(50px, 13.4dvh, 63px);
    --dpad-size: clamp(82px, 22dvh, 104px);
    --face-size: clamp(50px, 13.6dvh, 62px);
    --face-spread: clamp(46px, 12.2dvh, 56px);
    --sh-w: clamp(68px, 10.6vw, 84px);
    --sh-h: clamp(32px, 8.6dvh, 38px);
    --menu-w: clamp(64px, 9.2vw, 76px);
    --menu-h: clamp(29px, 7.8dvh, 34px);
    --gear-size: clamp(38px, 10.2dvh, 44px);
    --bottom-lift: max(28px, calc(env(safe-area-inset-bottom) + 9.5dvh));
    --side-pad-l: max(42px, calc(env(safe-area-inset-left) + 22px));
    --side-pad-r: max(36px, calc(env(safe-area-inset-right) + 18px));
  }
  body.mode-video[data-op="low"]  { --ctrl-opacity: 0.48; }
  body.mode-video[data-op="high"] { --ctrl-opacity: 0.94; }

  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    -webkit-tap-highlight-color: transparent;
  }
  html, body {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    height: 100dvh;
    overflow: hidden;
    overscroll-behavior: none;
    touch-action: none;
    -webkit-text-size-adjust: 100%;
    background: radial-gradient(circle at 50% 42%, var(--bg-a) 0%, var(--bg-b) 72%, #020308 100%);
    color: #fff;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, sans-serif;
  }

  /* Full-screen Live Video layer behind controls */
  #videoWrap {
    position: fixed;
    inset: 0;
    background: #000;
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    pointer-events: none;
    transition: opacity 220ms ease;
    z-index: 1;
  }
  body.mode-video #videoWrap { opacity: 1; }
  #liveVideo {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    background: #000;
  }
  /* Always preserve exact 1:1 widescreen aspect ratio on Phone 2 (zero stretching) */
  body.dedicated-2p #liveVideo {
    object-fit: contain;
  }

  #pad {
    position: fixed;
    inset: 0;
    z-index: 5;
    overflow: hidden;
    touch-action: none;
  }
  #pad.rumble {
    box-shadow: inset 0 0 42px var(--primary-glow);
  }
  #controlsLayer {
    position: absolute;
    inset: 0;
    opacity: var(--ctrl-opacity);
    transition: opacity 180ms ease;
  }

  /* Top-center Clockwork Gear button (exact P1 placement between BACK and START) */
  #gearBtn {
    position: fixed;
    top: max(8px, env(safe-area-inset-top));
    left: 50%;
    transform: translateX(-50%);
    width: var(--gear-size);
    height: var(--gear-size);
    border-radius: 50%;
    background: transparent;
    border: none;
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 32;
    cursor: pointer;
    padding: 0;
    filter: drop-shadow(0 2px 8px rgba(0, 0, 0, 0.55));
  }
  #gearBtn svg {
    width: 100%;
    height: 100%;
    overflow: visible;
    pointer-events: none;
  }
  #gearBtn .gear-teeth {
    transform-origin: 32px 32px;
    transition: transform 240ms ease;
  }
  #gearBtn.open .gear-teeth {
    transform: rotate(45deg);
  }
  #gearBtn .gear-stop-a { stop-color: var(--gear-rim-light); }
  #gearBtn .gear-stop-b { stop-color: var(--gear-rim-dark); }
  #gearBtn .emblem { display: none; }
  body[data-theme="sonic"]  #gearBtn .emblem-sonic  { display: block; filter: drop-shadow(0 0 3.5px rgba(31, 143, 255, 0.95)); }
  body[data-theme="shadow"] #gearBtn .emblem-shadow { display: block; filter: drop-shadow(0 0 3.5px rgba(255, 36, 51, 0.95)); }
  body[data-theme="silver"] #gearBtn .emblem-silver { display: block; filter: drop-shadow(0 0 3.5px rgba(56, 230, 255, 0.95)); }
  #gearDot {
    position: absolute;
    top: 2px;
    right: 2px;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #f59e0b;
    border: 1.5px solid #050814;
    box-shadow: 0 0 7px #f59e0b;
    pointer-events: none;
  }
  #gearBtn.ok #gearDot {
    background: #2ee07e;
    box-shadow: 0 0 7px #2ee07e;
  }

  /* Compact downward Quick-HUD drawer below Gear (matches P1 Quick-HUD bar) */
  #hud {
    position: fixed;
    top: calc(max(8px, env(safe-area-inset-top)) + var(--gear-size) + 8px);
    left: 50%;
    transform: translateX(-50%) translateY(-8px);
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 7px;
    border-radius: 999px;
    background: rgba(6, 10, 22, 0.90);
    border: 1.5px solid var(--primary-soft);
    box-shadow: 0 8px 26px rgba(0, 0, 0, 0.62), 0 0 14px var(--primary-glow);
    z-index: 35;
    opacity: 0;
    pointer-events: none;
    transition: opacity 160ms ease, transform 180ms ease;
    max-width: calc(100vw - 24px);
    flex-wrap: nowrap;
  }
  #hud.open {
    opacity: 1;
    transform: translateX(-50%) translateY(0);
    pointer-events: auto;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 10px;
    border-radius: 999px;
    background: rgba(12, 20, 42, 0.92);
    border: 1.5px solid var(--primary-soft);
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.25px;
    color: #fff;
    cursor: pointer;
    white-space: nowrap;
  }
  .pill.ok {
    border-color: rgba(46, 224, 126, 0.85);
    background: rgba(10, 32, 20, 0.92);
  }
  .pill.active {
    border-color: var(--primary);
    background: var(--fill-pressed);
    box-shadow: 0 0 10px var(--primary-glow);
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #f59e0b;
    box-shadow: 0 0 8px #f59e0b;
  }
  .pill.ok .dot {
    background: #2ee07e;
    box-shadow: 0 0 8px #2ee07e;
  }
  #opBtn, #qualBtn { display: none; }
  body.mode-video #opBtn, body.mode-video #qualBtn { display: inline-flex; }
  body.tv-locked #videoBtn, body.tv-locked #qualBtn, body.tv-locked #opBtn { display: none !important; }

  /* Bevel-glass double-ring P1 Shoulders, Triggers & Menu pills */
  .sh, .menuBtn {
    position: absolute;
    border-radius: 999px;
    background: linear-gradient(180deg, rgba(255,255,255,0.14) 0%, var(--fill) 48%, rgba(4,8,20,0.82) 100%);
    border: 2.2px solid var(--primary);
    color: #fff;
    font-weight: 800;
    letter-spacing: 0.6px;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 0 14px var(--primary-soft), inset 0 1px 0 rgba(255,255,255,0.22);
    text-shadow: 0 1px 3px rgba(0, 0, 0, 0.72);
    transition: transform 40ms ease, border-color 40ms ease, background 40ms ease;
  }
  .sh::before, .menuBtn::before {
    content: "";
    position: absolute;
    inset: 3.5px;
    border-radius: 999px;
    border: 1.25px solid var(--secondary-ring);
    pointer-events: none;
  }
  .sh {
    width: var(--sh-w);
    height: var(--sh-h);
    font-size: 13px;
  }
  .menuBtn {
    width: var(--menu-w);
    height: var(--menu-h);
    font-size: 11px;
    letter-spacing: 0.75px;
    top: calc(max(8px, env(safe-area-inset-top)) + (var(--gear-size) - var(--menu-h)) * 0.5);
  }
  .sh.pressed, .menuBtn.pressed, .face.pressed {
    transform: scale(0.93);
    border-color: var(--secondary);
    background: var(--fill-pressed);
    box-shadow: 0 0 20px var(--primary-glow);
  }
  #btnLB { top: max(10px, env(safe-area-inset-top)); left: var(--side-pad-l); }
  #btnLT { top: max(10px, env(safe-area-inset-top)); left: calc(var(--side-pad-l) + var(--sh-w) + 10px); }
  #btnRB { top: max(10px, env(safe-area-inset-top)); right: var(--side-pad-r); }
  #btnRT { top: max(10px, env(safe-area-inset-top)); right: calc(var(--side-pad-r) + var(--sh-w) + 10px); }

  /* Exact P1 top-center symmetry: [ BACK ]  (Gear)  [ START ] */
  #btnBack  { left: calc(50% - var(--gear-size) * 0.5 - var(--menu-w) - 10px); }
  #btnStart { left: calc(50% + var(--gear-size) * 0.5 + 10px); }

  /* P1 Sonic '06 Action-Gauge Left Analog Stick (lifted ergonomically off bottom) */
  #stickBase {
    position: absolute;
    left: var(--side-pad-l);
    bottom: var(--bottom-lift);
    width: var(--stick-size);
    height: var(--stick-size);
    border-radius: 50%;
    background: radial-gradient(circle at 50% 45%, rgba(255,255,255,0.08) 0%, var(--fill) 70%, rgba(4,10,24,0.82) 100%);
    box-shadow: 0 0 20px rgba(0, 0, 0, 0.45), 0 0 14px var(--primary-soft);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  #stickRingSvg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  #stickKnob {
    position: relative;
    width: var(--knob-size);
    height: var(--knob-size);
    border-radius: 50%;
    background: radial-gradient(circle at 38% 32%, rgba(255,255,255,0.28) 0%, var(--knob-fill) 52%, var(--primary) 100%);
    border: 2.5px solid var(--secondary);
    box-shadow: 0 0 18px var(--primary-glow), inset 0 2px 5px rgba(255,255,255,0.28);
    will-change: transform;
    pointer-events: none;
  }
  #stickKnob::after {
    content: "";
    position: absolute;
    inset: 6px;
    border-radius: 50%;
    border: 1.25px solid rgba(255,255,255,0.28);
  }

  /* P1 Seamless 12-Vertex Cross D-Pad (elevated beside Left Stick) */
  #dpad {
    position: absolute;
    left: calc(var(--side-pad-l) + var(--stick-size) + clamp(14px, 2.4vw, 24px));
    bottom: var(--bottom-lift);
    width: var(--dpad-size);
    height: var(--dpad-size);
    filter: drop-shadow(0 0 10px var(--primary-soft));
  }
  #dpadSvg {
    width: 100%;
    height: 100%;
    display: block;
    pointer-events: none;
  }
  .darm-hi {
    fill: var(--fill-pressed);
    opacity: 0;
    transition: opacity 45ms ease;
  }
  .darm-hi.lit {
    opacity: 0.92;
  }

  /* P1 Double-Ring Bevel ABXY Diamond (Xbox 360 colored dots + thumb slide) */
  #abxy {
    position: absolute;
    right: var(--side-pad-r);
    bottom: var(--bottom-lift);
    width: calc(var(--face-spread) * 2 + var(--face-size));
    height: calc(var(--face-spread) * 2 + var(--face-size));
  }
  .face {
    position: absolute;
    width: var(--face-size);
    height: var(--face-size);
    border-radius: 50%;
    background: linear-gradient(180deg, rgba(255,255,255,0.14) 0%, var(--fill) 52%, rgba(4,8,20,0.82) 100%);
    border: 2.2px solid var(--primary);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-size: 20px;
    font-weight: 900;
    color: #fff;
    text-shadow: 0 1px 4px rgba(0, 0, 0, 0.72);
    box-shadow: 0 0 16px var(--primary-soft), inset 0 1px 0 rgba(255,255,255,0.22);
    pointer-events: none;
    transition: transform 40ms ease, border-color 40ms ease, background 40ms ease;
  }
  .face::before {
    content: "";
    position: absolute;
    inset: 4px;
    border-radius: 50%;
    border: 1.25px solid var(--secondary-ring);
    pointer-events: none;
  }
  body.mode-video .face { font-size: 17px; }
  .face .pip {
    width: 6.5px;
    height: 6.5px;
    border-radius: 50%;
    position: absolute;
    bottom: 6px;
  }
  #btnY { left: var(--face-spread); top: 0; }
  #btnA { left: var(--face-spread); bottom: 0; }
  #btnX { left: 0; top: var(--face-spread); }
  #btnB { right: 0; top: var(--face-spread); }
  #btnA .pip { background: #34d399; box-shadow: 0 0 6px #34d399; }
  #btnB .pip { background: #f87171; box-shadow: 0 0 6px #f87171; }
  #btnX .pip { background: #60a5fa; box-shadow: 0 0 6px #60a5fa; }
  #btnY .pip { background: #fbbf24; box-shadow: 0 0 6px #fbbf24; }

  /* Right camera swipe pad (center-right empty area) */
  #camZone {
    position: absolute;
    left: 44%;
    right: 0;
    top: 52px;
    bottom: 0;
    z-index: 2;
  }
  #camRing {
    position: fixed;
    width: 68px;
    height: 68px;
    margin-left: -34px;
    margin-top: -34px;
    border-radius: 50%;
    border: 2px solid var(--primary);
    box-shadow: 0 0 14px var(--primary-glow);
    opacity: 0;
    pointer-events: none;
    z-index: 6;
  }

  /* Portrait rotation hint */
  #rotateHint {
    position: fixed;
    inset: 0;
    z-index: 60;
    background: rgba(4, 7, 16, 0.96);
    display: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 28px;
    gap: 12px;
  }
  @media (orientation: portrait) {
    #rotateHint { display: flex; }
  }
  #rotateHint h2 { font-size: 20px; font-weight: 800; color: #fff; }
  #rotateHint p  { font-size: 13px; color: rgba(255,255,255,0.72); max-width: 280px; line-height: 1.45; }
</style>
</head>
<body class="mode-large" data-theme="sonic" data-op="mid">
  <div id="videoWrap">
    <img id="liveVideo" alt="" decoding="async">
  </div>

  <!-- Top-center Clockwork Gear button with exact P1 12-tooth cogwheel & Sonic/Shadow/Silver emblems -->
  <button id="gearBtn" type="button" aria-label="2P Settings">
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="p2GearGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" class="gear-stop-a"/>
          <stop offset="100%" class="gear-stop-b"/>
        </linearGradient>
      </defs>
      <!-- 12-tooth bevelled trapezoid clockwork cogwheel + 12 clock-dial ticks matching P1 Sonic06GearRingView -->
      <g class="gear-teeth">
        <path d="M28.83,7.91 L29.85,2.68 L34.15,2.68 L35.17,7.91 L41.3,9.55 L44.8,5.53 L48.53,7.68 L46.79,12.72 L51.28,17.21 L56.32,15.47 L58.47,19.2 L54.45,22.7 L56.09,28.83 L61.32,29.85 L61.32,34.15 L56.09,35.17 L54.45,41.3 L58.47,44.8 L56.32,48.53 L51.28,46.79 L46.79,51.28 L48.53,56.32 L44.8,58.47 L41.3,54.45 L35.17,56.09 L34.15,61.32 L29.85,61.32 L28.83,56.09 L22.7,54.45 L19.2,58.47 L15.47,56.32 L17.21,51.28 L12.72,46.79 L7.68,48.53 L5.53,44.8 L9.55,41.3 L7.91,35.17 L2.68,34.15 L2.68,29.85 L7.91,28.83 L9.55,22.7 L5.53,19.2 L7.68,15.47 L12.72,17.21 L17.21,12.72 L15.47,7.68 L19.2,5.53 L22.7,9.55 Z" fill="url(#p2GearGrad)" stroke="var(--gear-rim-light)" stroke-opacity="0.85" stroke-width="1.15" stroke-linejoin="round"/>
        <circle cx="32" cy="32" r="21.6" fill="var(--gear-bg)" stroke="var(--primary)" stroke-opacity="0.82" stroke-width="1.5"/>
        <path d="M32 15.6L32 12.4 M48.4 32L51.6 32 M32 48.4L32 51.6 M15.6 32L12.4 32" fill="none" stroke="var(--gear-rim-light)" stroke-opacity="0.85" stroke-width="1.35" stroke-linecap="round"/>
        <path d="M41 16.41L41.8 15.03 M47.59 23L48.97 22.2 M47.59 41L48.97 41.8 M41 47.59L41.8 48.97 M23 47.59L22.2 48.97 M16.41 41L15.03 41.8 M16.41 23L15.03 22.2 M23 16.41L22.2 15.03" fill="none" stroke="var(--secondary)" stroke-opacity="0.45" stroke-width="0.9" stroke-linecap="round"/>
      </g>
      <!-- Exact P1 Sonic emblem: glowing cobalt/cyan 3 swept-back left-pointing quills + inner speed-line glint -->
      <g class="emblem emblem-sonic" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path d="M44.4 21.42 Q37.11 15.95 28.72 16.68 Q20.69 17.77 15.22 23.97 Q20.69 26.16 26.16 27.26 Q18.5 28.72 14.12 33.46 Q20.69 34.92 27.62 36.38 Q21.79 40.03 20.33 45.86 Q28.35 45.86 35.28 41.12" stroke="#52c7ff" stroke-width="2.35"/>
        <path d="M40.39 25.8 Q41.85 31.64 34.19 34.92 Q37.84 36.74 42.21 36.38" stroke="rgba(230,247,255,0.95)" stroke-width="1.65"/>
      </g>
      <!-- Exact P1 Shadow emblem: glowing crimson/amber upturned quills + sharp ear + signature brow stripe -->
      <g class="emblem emblem-shadow" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path d="M17.77 21.42 Q27.99 15.95 35.28 17.04 L39.66 14.49 L40.39 21.79 Q45.86 20.33 49.51 23.97 Q45.86 29.45 40.76 30.18 Q46.23 31.64 48.78 34.55 Q44.77 37.84 38.57 38.2 Q42.58 41.48 44.4 44.4 Q37.47 46.23 30.54 43.31 Q24.34 39.3 25.8 34.19" stroke="#ff4d3d" stroke-width="2.3"/>
        <path d="M21.79 25.8 Q31.27 21.79 38.2 25.8 Q38.2 30.91 34.19 34.55" stroke="rgba(255,199,71,0.96)" stroke-width="1.65"/>
      </g>
      <!-- Exact P1 Silver emblem: 5-spike flared forehead quills + twin glowing cyan eyes + nose dot -->
      <g class="emblem emblem-silver" fill="none" stroke-linecap="round" stroke-linejoin="round">
        <path d="M24.34 36.38 Q18.14 35.28 14.49 31.27 Q18.87 27.99 24.34 28.72 Q21.42 23.97 21.06 19.23 Q25.8 22.52 28.72 26.16 L32 14.85 L35.28 26.16 Q38.2 22.52 42.94 19.23 Q42.58 23.97 39.66 28.72 Q45.13 27.99 49.51 31.27 Q45.86 35.28 39.66 36.38 Q36.01 36.74 32 39.66 Q27.99 36.74 24.34 36.38" stroke="#f0fcff" stroke-width="2.1"/>
        <path d="M23.97 42.21 Q26.53 39.66 29.45 43.31 M40.03 42.21 Q37.47 39.66 34.55 43.31" stroke="#3debff" stroke-width="1.95"/>
        <circle cx="32" cy="45.5" r="1.82" fill="#f0fcff" stroke="none"/>
      </g>
    </svg>
    <span id="gearDot"></span>
  </button>

  <div id="hud">
    <div id="statusPill" class="pill"><span class="dot"></span><span id="statusTxt">Connecting...</span></div>
    <button id="videoBtn" class="pill active" type="button">Live Video: ON</button>
    <button id="qualBtn" class="pill" type="button">Quality: Balanced</button>
    <button id="opBtn" class="pill" type="button">Opacity 78%</button>
    <button id="fsBtn" class="pill" type="button">⛶</button>
  </div>

  <div id="pad">
    <div id="camZone"></div>
    <div id="camRing"></div>
    <div id="controlsLayer">
      <div id="btnLB" class="sh" data-bit="256">LB</div>
      <div id="btnLT" class="sh" data-trig="lt">LT</div>
      <div id="btnRT" class="sh" data-trig="rt">RT</div>
      <div id="btnRB" class="sh" data-bit="512">RB</div>

      <div id="btnBack" class="menuBtn" data-bit="32">BACK</div>
      <div id="btnStart" class="menuBtn" data-bit="16">START</div>

      <div id="stickBase">
        <svg id="stickRingSvg" viewBox="0 0 120 120" aria-hidden="true">
          <!-- Outer primary ring matching P1 Sonic06StickView -->
          <circle cx="60" cy="60" r="57.5" fill="none" stroke="var(--primary)" stroke-width="2.8"/>
          <!-- Twin curved top & bottom Action-Gauge arcs -->
          <path d="M 21.8 28.0 A 50 50 0 0 1 98.2 28.0" fill="none" stroke="var(--secondary)" stroke-opacity="0.82" stroke-width="2.6" stroke-linecap="round"/>
          <path d="M 98.2 92.0 A 50 50 0 0 1 21.8 92.0" fill="none" stroke="var(--secondary)" stroke-opacity="0.82" stroke-width="2.6" stroke-linecap="round"/>
          <!-- 4 cardinal tick notches (N/S/E/W) -->
          <g stroke="var(--secondary)" stroke-opacity="0.52" stroke-width="1.6" stroke-linecap="round">
            <line x1="60" y1="6.5" x2="60" y2="14.5"/>
            <line x1="60" y1="105.5" x2="60" y2="113.5"/>
            <line x1="6.5" y1="60" x2="14.5" y2="60"/>
            <line x1="105.5" y1="60" x2="113.5" y2="60"/>
          </g>
        </svg>
        <div id="stickKnob"></div>
      </div>

      <div id="dpad">
        <svg id="dpadSvg" viewBox="0 0 100 100" aria-hidden="true">
          <!-- Seamless 12-vertex cross silhouette matching P1 Sonic06DPadView -->
          <polygon points="34,3 66,3 66,34 97,34 97,66 66,66 66,97 34,97 34,66 3,66 3,34 34,34"
                   fill="var(--fill)" stroke="var(--primary)" stroke-width="2.4" stroke-linejoin="round"/>
          <rect id="dUp"    class="darm-hi" x="36.5" y="5.5"  width="27" height="30" rx="5"/>
          <rect id="dDown"  class="darm-hi" x="36.5" y="64.5" width="27" height="30" rx="5"/>
          <rect id="dLeft"  class="darm-hi" x="5.5"  y="36.5" width="30" height="27" rx="5"/>
          <rect id="dRight" class="darm-hi" x="64.5" y="36.5" width="30" height="27" rx="5"/>
        </svg>
      </div>

      <div id="abxy">
        <div id="btnY" class="face"><span>Y</span><span class="pip"></span></div>
        <div id="btnX" class="face"><span>X</span><span class="pip"></span></div>
        <div id="btnB" class="face"><span>B</span><span class="pip"></span></div>
        <div id="btnA" class="face"><span>A</span><span class="pip"></span></div>
      </div>
    </div>
  </div>

  <div id="rotateHint">
    <h2 id="rotateTitle">Rotate your smartphone to landscape</h2>
    <p id="rotateDesc">KronosiOS 2P Controller works in landscape mode with multi-touch controls and live video from the host device.</p>
  </div>

<script>
(() => {
  const BIT_UP = 0x0001, BIT_DOWN = 0x0002, BIT_LEFT = 0x0004, BIT_RIGHT = 0x0008;
  const BIT_A = 0x1000, BIT_B = 0x2000, BIT_X = 0x4000, BIT_Y = 0x8000;

  const vpMeta = document.getElementById('vpMeta');
  const pad = document.getElementById('pad');
  const gearBtn = document.getElementById('gearBtn');
  const hud = document.getElementById('hud');
  const statusPill = document.getElementById('statusPill');
  const statusTxt = document.getElementById('statusTxt');
  const videoBtn = document.getElementById('videoBtn');
  const qualBtn = document.getElementById('qualBtn');
  const opBtn = document.getElementById('opBtn');
  const fsBtn = document.getElementById('fsBtn');
  const liveVideo = document.getElementById('liveVideo');
  const stickBase = document.getElementById('stickBase');
  const stickKnob = document.getElementById('stickKnob');
  const dpad = document.getElementById('dpad');
  const dUp = document.getElementById('dUp'), dDown = document.getElementById('dDown');
  const dLeft = document.getElementById('dLeft'), dRight = document.getElementById('dRight');
  const abxy = document.getElementById('abxy');
  const faceEls = {
    [BIT_A]: document.getElementById('btnA'),
    [BIT_B]: document.getElementById('btnB'),
    [BIT_X]: document.getElementById('btnX'),
    [BIT_Y]: document.getElementById('btnY'),
  };
  const camZone = document.getElementById('camZone');
  const camRing = document.getElementById('camRing');

  // Bulletproof iOS Safari anti-zoom lockout + visualViewport auto-recovery
  const kViewportLock = 'width=device-width,initial-scale=1.0,minimum-scale=1.0,maximum-scale=1.0,user-scalable=no,viewport-fit=cover';
  let lastTouchEndAt = 0;
  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gestureend', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', (e) => { e.preventDefault(); }, { passive: false });
  document.addEventListener('touchend', (e) => {
    const now = Date.now();
    if (now - lastTouchEndAt <= 380) {
      e.preventDefault();
    }
    lastTouchEndAt = now;
  }, { passive: false });

  function recoverSafariZoom() {
    if (window.scrollX !== 0 || window.scrollY !== 0) {
      window.scrollTo(0, 0);
    }
    if (window.visualViewport && window.visualViewport.scale > 1.01) {
      window.scrollTo(0, 0);
      if (vpMeta) {
        vpMeta.setAttribute('content', 'width=device-width,initial-scale=1.0,minimum-scale=1.0,maximum-scale=1.0001,user-scalable=no,viewport-fit=cover');
        requestAnimationFrame(() => {
          vpMeta.setAttribute('content', kViewportLock);
          window.scrollTo(0, 0);
        });
      }
    }
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', recoverSafariZoom);
    window.visualViewport.addEventListener('scroll', recoverSafariZoom);
  }
  setInterval(recoverSafariZoom, 800);

  // Automatic 15-language locale detection from browser/OS language settings
  const I18N = {
    en: {
      title: 'KronosiOS — 2P Controller',
      gearAria: '2P Settings',
      rotateTitle: 'Rotate your smartphone to landscape',
      rotateDesc: 'KronosiOS 2P Controller works in landscape mode with multi-touch controls and live video from the host device.',
      connecting: 'Connecting...',
      reconnecting: 'Reconnecting...',
      videoOn: 'Live Video: ON',
      videoWait: 'Video: Waiting...',
      ctrlOnly: 'Controller Only',
      qualPrefix: 'Quality: ',
      qual: ['Smooth', 'Balanced', 'High'],
      opPrefix: 'Opacity ',
      tvCtrlOnly: 'TV • Controller Only',
      dedicated2p: '2P • Dedicated Screen',
      connected2p: '2P Connected'
    },
    it: {
      title: 'KronosiOS — Controller 2P',
      gearAria: 'Impostazioni 2P',
      rotateTitle: 'Ruota lo smartphone in orizzontale',
      rotateDesc: 'KronosiOS Controller 2P funziona in modalità landscape con comandi multi-touch e video live dal dispositivo host.',
      connecting: 'Connessione...',
      reconnecting: 'Riconnessione...',
      videoOn: 'Video Live: ON',
      videoWait: 'Video: Attesa...',
      ctrlOnly: 'Solo Controller',
      qualPrefix: 'Qualità: ',
      qual: ['Fluida', 'Bilanciata', 'Alta'],
      opPrefix: 'Opacità ',
      tvCtrlOnly: 'TV • Solo Controller',
      dedicated2p: '2P • Schermo Dedicato',
      connected2p: '2P Connesso'
    },
    ja: {
      title: 'KronosiOS — 2Pコントローラー',
      gearAria: '2P設定',
      rotateTitle: 'スマートフォンを横向きにしてください',
      rotateDesc: 'KronosiOS 2Pコントローラーは横向き画面でマルチタッチ操作とホストからのライブ映像に対応します。',
      connecting: '接続中...',
      reconnecting: '再接続中...',
      videoOn: 'ライブ映像: ON',
      videoWait: '映像: 待機中...',
      ctrlOnly: 'コントローラー専用',
      qualPrefix: '画質: ',
      qual: ['スムーズ', 'バランス', '高画質'],
      opPrefix: '透過度 ',
      tvCtrlOnly: 'TV • コントローラー専用',
      dedicated2p: '2P • 専用画面',
      connected2p: '2P 接続済み'
    },
    de: {
      title: 'KronosiOS — 2P-Controller',
      gearAria: '2P-Einstellungen',
      rotateTitle: 'Smartphone ins Querformat drehen',
      rotateDesc: 'KronosiOS 2P-Controller funktioniert im Querformat mit Multi-Touch-Steuerung und Live-Video vom Host-Gerät.',
      connecting: 'Verbinden...',
      reconnecting: 'Neu verbinden...',
      videoOn: 'Live-Video: EIN',
      videoWait: 'Video: Warten...',
      ctrlOnly: 'Nur Controller',
      qualPrefix: 'Qualität: ',
      qual: ['Flüssig', 'Ausgewogen', 'Hoch'],
      opPrefix: 'Deckkraft ',
      tvCtrlOnly: 'TV • Nur Controller',
      dedicated2p: '2P • Eigener Bildschirm',
      connected2p: '2P Verbunden'
    },
    fr: {
      title: 'KronosiOS — Manette 2J',
      gearAria: 'Paramètres 2J',
      rotateTitle: 'Tournez votre smartphone en mode paysage',
      rotateDesc: 'La manette KronosiOS 2J fonctionne en mode paysage avec commandes multi-touch et vidéo live depuis l’appareil hôte.',
      connecting: 'Connexion...',
      reconnecting: 'Reconnexion...',
      videoOn: 'Vidéo Live : ON',
      videoWait: 'Vidéo : Attente...',
      ctrlOnly: 'Manette seule',
      qualPrefix: 'Qualité : ',
      qual: ['Fluide', 'Équilibrée', 'Élevée'],
      opPrefix: 'Opacité ',
      tvCtrlOnly: 'TV • Manette seule',
      dedicated2p: '2J • Écran dédié',
      connected2p: '2J Connecté'
    },
    es: {
      title: 'KronosiOS — Mando 2J',
      gearAria: 'Ajustes 2J',
      rotateTitle: 'Gira tu smartphone en horizontal',
      rotateDesc: 'KronosiOS Mando 2J funciona en modo horizontal con controles multitáctiles y vídeo en vivo desde el dispositivo host.',
      connecting: 'Conectando...',
      reconnecting: 'Reconectando...',
      videoOn: 'Vídeo en vivo: ON',
      videoWait: 'Vídeo: Esperando...',
      ctrlOnly: 'Solo Mando',
      qualPrefix: 'Calidad: ',
      qual: ['Fluida', 'Equilibrada', 'Alta'],
      opPrefix: 'Opacidad ',
      tvCtrlOnly: 'TV • Solo Mando',
      dedicated2p: '2J • Pantalla Dedicada',
      connected2p: '2J Conectado'
    },
    pt: {
      title: 'KronosiOS — Controle 2J',
      gearAria: 'Configurações 2J',
      rotateTitle: 'Gire o smartphone para a horizontal',
      rotateDesc: 'O Controle 2J do KronosiOS funciona em modo paisagem com controles multitoque e vídeo ao vivo do dispositivo host.',
      connecting: 'Conectando...',
      reconnecting: 'Reconectando...',
      videoOn: 'Vídeo ao vivo: ON',
      videoWait: 'Vídeo: Aguardando...',
      ctrlOnly: 'Só Controle',
      qualPrefix: 'Qualidade: ',
      qual: ['Fluida', 'Equilibrada', 'Alta'],
      opPrefix: 'Opacidade ',
      tvCtrlOnly: 'TV • Só Controle',
      dedicated2p: '2J • Tela Dedicada',
      connected2p: '2J Conectado'
    },
    'zh-Hans': {
      title: 'KronosiOS — 2P手柄',
      gearAria: '2P设置',
      rotateTitle: '请将手机横屏使用',
      rotateDesc: 'KronosiOS 2P手柄需在横屏模式下使用，支持多点触控与主机实时画面。',
      connecting: '连接中...',
      reconnecting: '重新连接中...',
      videoOn: '实时画面: 开',
      videoWait: '画面: 等待中...',
      ctrlOnly: '仅手柄',
      qualPrefix: '画质: ',
      qual: ['流畅', '均衡', '高画质'],
      opPrefix: '透明度 ',
      tvCtrlOnly: '电视 • 仅手柄',
      dedicated2p: '2P • 独立屏幕',
      connected2p: '2P 已连接'
    },
    'zh-Hant': {
      title: 'KronosiOS — 2P控制器',
      gearAria: '2P設定',
      rotateTitle: '請將手機轉為橫向',
      rotateDesc: 'KronosiOS 2P控制器在橫向模式運作，支援多點觸控與主機即時畫面。',
      connecting: '連線中...',
      reconnecting: '重新連線中...',
      videoOn: '即時畫面: 開',
      videoWait: '畫面: 等待中...',
      ctrlOnly: '僅控制器',
      qualPrefix: '畫質: ',
      qual: ['流暢', '均衡', '高畫質'],
      opPrefix: '透明度 ',
      tvCtrlOnly: '電視 • 僅控制器',
      dedicated2p: '2P • 專屬畫面',
      connected2p: '2P 已連線'
    },
    ko: {
      title: 'KronosiOS — 2P 컨트롤러',
      gearAria: '2P 설정',
      rotateTitle: '스마트폰을 가로로 회전하세요',
      rotateDesc: 'KronosiOS 2P 컨트롤러는 가로 모드에서 멀티터치 조작과 호스트 실시간 영상을 지원합니다.',
      connecting: '연결 중...',
      reconnecting: '재연결 중...',
      videoOn: '실시간 영상: 켜짐',
      videoWait: '영상: 대기 중...',
      ctrlOnly: '컨트롤러 전용',
      qualPrefix: '화질: ',
      qual: ['부드러움', '균형', '높음'],
      opPrefix: '투명도 ',
      tvCtrlOnly: 'TV • 컨트롤러 전용',
      dedicated2p: '2P • 전용 화면',
      connected2p: '2P 연결됨'
    },
    ru: {
      title: 'KronosiOS — Геймпад 2P',
      gearAria: 'Настройки 2P',
      rotateTitle: 'Поверните смартфон горизонтально',
      rotateDesc: 'Геймпад KronosiOS 2P работает в альбомной ориентации с мультитачем и трансляцией экрана с хоста.',
      connecting: 'Подключение...',
      reconnecting: 'Переподключение...',
      videoOn: 'Видео: ВКЛ',
      videoWait: 'Видео: Ожидание...',
      ctrlOnly: 'Только геймпад',
      qualPrefix: 'Качество: ',
      qual: ['Плавное', 'Баланс', 'Высокое'],
      opPrefix: 'Прозр. ',
      tvCtrlOnly: 'ТВ • Только геймпад',
      dedicated2p: '2P • Отдельный экран',
      connected2p: '2P Подключён'
    },
    nl: {
      title: 'KronosiOS — 2P-controller',
      gearAria: '2P-instellingen',
      rotateTitle: 'Draai je smartphone naar liggend',
      rotateDesc: 'KronosiOS 2P-controller werkt liggend met multi-touchbediening en live video vanaf het hostapparaat.',
      connecting: 'Verbinden...',
      reconnecting: 'Opnieuw verbinden...',
      videoOn: 'Live Video: AAN',
      videoWait: 'Video: Wachten...',
      ctrlOnly: 'Alleen Controller',
      qualPrefix: 'Kwaliteit: ',
      qual: ['Vloeiend', 'Gebalanceerd', 'Hoog'],
      opPrefix: 'Dekking ',
      tvCtrlOnly: 'TV • Alleen Controller',
      dedicated2p: '2P • Eigen Scherm',
      connected2p: '2P Verbonden'
    },
    pl: {
      title: 'KronosiOS — Kontroler 2P',
      gearAria: 'Ustawienia 2P',
      rotateTitle: 'Obróć smartfon poziomo',
      rotateDesc: 'Kontroler KronosiOS 2P działa w trybie poziomym z obsługą wielodotyku i obrazem na żywo z hosta.',
      connecting: 'Łączenie...',
      reconnecting: 'Ponowne łączenie...',
      videoOn: 'Wideo na żywo: WŁ',
      videoWait: 'Wideo: Oczekiwanie...',
      ctrlOnly: 'Tylko Kontroler',
      qualPrefix: 'Jakość: ',
      qual: ['Płynna', 'Zbalansowana', 'Wysoka'],
      opPrefix: 'Krycie ',
      tvCtrlOnly: 'TV • Tylko Kontroler',
      dedicated2p: '2P • Osobny Ekran',
      connected2p: '2P Połączono'
    },
    tr: {
      title: 'KronosiOS — 2P Kontrolcü',
      gearAria: '2P Ayarları',
      rotateTitle: 'Telefonunuzu yatay konuma çevirin',
      rotateDesc: 'KronosiOS 2P Kontrolcü yatay modda çoklu dokunmatik kontroller ve ana cihazdan canlı görüntü ile çalışır.',
      connecting: 'Bağlanıyor...',
      reconnecting: 'Yeniden bağlanıyor...',
      videoOn: 'Canlı Video: AÇIK',
      videoWait: 'Video: Bekleniyor...',
      ctrlOnly: 'Sadece Kontrolcü',
      qualPrefix: 'Kalite: ',
      qual: ['Akıcı', 'Dengeli', 'Yüksek'],
      opPrefix: 'Opaklık ',
      tvCtrlOnly: 'TV • Sadece Kontrolcü',
      dedicated2p: '2P • Ayrı Ekran',
      connected2p: '2P Bağlı'
    },
    ar: {
      title: 'KronosiOS — وحدة تحكم 2P',
      gearAria: 'إعدادات 2P',
      rotateTitle: 'أدر هاتفك إلى الوضع الأفقي',
      rotateDesc: 'تعمل وحدة تحكم KronosiOS 2P في الوضع الأفقي مع اللمس المتعدد والفيديو المباشر من الجهاز المضيف.',
      connecting: 'جارٍ الاتصال...',
      reconnecting: 'جارٍ إعادة الاتصال...',
      videoOn: 'فيديو مباشر: مفعل',
      videoWait: 'فيديو: انتظار...',
      ctrlOnly: 'تحكم فقط',
      qualPrefix: 'الجودة: ',
      qual: ['سلسة', 'متوازنة', 'عالية'],
      opPrefix: 'الشفافية ',
      tvCtrlOnly: 'تلفاز • تحكم فقط',
      dedicated2p: '2P • شاشة مخصصة',
      connected2p: '2P متصل'
    }
  };

  function detectLangCode() {
    const rawList = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || 'en'];
    for (let i = 0; i < rawList.length; i++) {
      const l = String(rawList[i] || '').toLowerCase();
      if (l.startsWith('it')) return 'it';
      if (l.startsWith('ja')) return 'ja';
      if (l.startsWith('de')) return 'de';
      if (l.startsWith('fr')) return 'fr';
      if (l.startsWith('es')) return 'es';
      if (l.startsWith('pt')) return 'pt';
      if (l.startsWith('zh-hant') || l.startsWith('zh-tw') || l.startsWith('zh-hk') || l.startsWith('zh-mo')) return 'zh-Hant';
      if (l.startsWith('zh')) return 'zh-Hans';
      if (l.startsWith('ko')) return 'ko';
      if (l.startsWith('ru')) return 'ru';
      if (l.startsWith('nl')) return 'nl';
      if (l.startsWith('pl')) return 'pl';
      if (l.startsWith('tr')) return 'tr';
      if (l.startsWith('ar')) return 'ar';
      if (l.startsWith('en')) return 'en';
    }
    return 'en';
  }
  const activeLang = detectLangCode();
  const L = I18N[activeLang] || I18N.en;
  document.documentElement.lang = activeLang;
  document.title = L.title;
  gearBtn.setAttribute('aria-label', L.gearAria);
  const rotateTitleEl = document.getElementById('rotateTitle');
  const rotateDescEl = document.getElementById('rotateDesc');
  if (rotateTitleEl) rotateTitleEl.textContent = L.rotateTitle;
  if (rotateDescEl) rotateDescEl.textContent = L.rotateDesc;
  statusTxt.textContent = L.connecting;

  // State
  let ws = null;
  let wsConnected = false;
  let hostTvLocked = false;
  let dedicated2P = false;
  let qualityIdx = 1;
  const qualityLabels = L.qual;
  let videoWanted = true;
  let videoLiveReady = false;
  let hudOpen = false;
  let hudAutoCloseTimer = null;
  let opLevels = [
    { key: 'mid', label: L.opPrefix + '78%' },
    { key: 'low', label: L.opPrefix + '48%' },
    { key: 'high', label: L.opPrefix + '94%' }
  ];
  let opIdx = 0;
  opBtn.textContent = opLevels[opIdx].label;

  // Per-pointer tracking for rock-solid multi-touch
  const pointers = new Map();
  let stickPointerId = null;
  let stickOriginX = 0, stickOriginY = 0;
  let state = { buttons: 0, lt: 0, rt: 0, lx: 0, ly: 0, rx: 0, ry: 0 };
  let lastSent = '';
  let wsFlushTimer = null;
  let rumbleTimer = null;
  let cachedGeo = null;

  function refreshLayoutCache() {
    const sr = stickBase.getBoundingClientRect();
    const dr = dpad.getBoundingClientRect();
    const ar = abxy.getBoundingClientRect();
    const cr = camZone.getBoundingClientRect();
    const lbR = document.getElementById('btnLB').getBoundingClientRect();
    const btns = Array.from(document.querySelectorAll('.sh, .menuBtn')).map((el) => ({
      el,
      rect: el.getBoundingClientRect(),
      isShoulder: el.classList.contains('sh')
    }));
    const faces = Object.entries(faceEls).map(([bit, el]) => {
      const r = el.getBoundingClientRect();
      return { bit: Number(bit), cx: r.left + r.width * 0.5, cy: r.top + r.height * 0.5 };
    });
    cachedGeo = {
      stick: sr,
      stickCX: sr.left + sr.width * 0.5,
      stickCY: sr.top + sr.height * 0.5,
      stickR: sr.width * 0.5,
      stickZoneTop: lbR.bottom + 4,
      stickZoneRight: Math.max(sr.right + 14, dr.left - 4),
      dpad: dr,
      abxy: ar,
      cam: cr,
      btns,
      faces
    };
  }
  function getGeo() {
    if (!cachedGeo || cachedGeo.stick.width < 10) refreshLayoutCache();
    return cachedGeo;
  }
  window.addEventListener('resize', () => { cachedGeo = null; requestAnimationFrame(refreshLayoutCache); });
  window.addEventListener('orientationchange', () => { cachedGeo = null; setTimeout(refreshLayoutCache, 120); });

  function setHudOpen(open, autoCloseMs) {
    hudOpen = open;
    hud.classList.toggle('open', open);
    gearBtn.classList.toggle('open', open);
    clearTimeout(hudAutoCloseTimer);
    if (open && autoCloseMs > 0) {
      hudAutoCloseTimer = setTimeout(() => setHudOpen(false, 0), autoCloseMs);
    }
  }

  function applyLayoutMode() {
    const showVideo = !hostTvLocked && videoWanted && videoLiveReady;
    document.body.classList.toggle('tv-locked', hostTvLocked);
    document.body.classList.toggle('dedicated-2p', !hostTvLocked && dedicated2P);
    document.body.classList.toggle('mode-video', showVideo);
    document.body.classList.toggle('mode-large', !showVideo);
    gearBtn.classList.toggle('ok', wsConnected);
    videoBtn.classList.toggle('active', !hostTvLocked && videoWanted);
    videoBtn.textContent = videoWanted ? (videoLiveReady ? L.videoOn : L.videoWait) : L.ctrlOnly;
    qualBtn.textContent = L.qualPrefix + (qualityLabels[qualityIdx] || qualityLabels[1]);
    if (wsConnected) {
      if (hostTvLocked) statusTxt.textContent = L.tvCtrlOnly;
      else if (dedicated2P) statusTxt.textContent = L.dedicated2p;
      else statusTxt.textContent = L.connected2p;
    }
    cachedGeo = null;
    requestAnimationFrame(refreshLayoutCache);
  }

  function startVideoStream() {
    if (hostTvLocked || !videoWanted) return;
    liveVideo.src = '/stream.mjpg?t=' + Date.now();
  }

  function stopVideoStream() {
    videoLiveReady = false;
    liveVideo.removeAttribute('src');
    liveVideo.src = '';
    applyLayoutMode();
  }

  liveVideo.addEventListener('load', () => {
    if (hostTvLocked || !videoWanted) return;
    if (!videoLiveReady) {
      videoLiveReady = true;
      applyLayoutMode();
    }
  });
  liveVideo.addEventListener('error', () => {
    if (hostTvLocked || !videoWanted) return;
    videoLiveReady = false;
    applyLayoutMode();
    setTimeout(() => { if (!hostTvLocked && videoWanted && wsConnected) startVideoStream(); }, 1200);
  });

  // Instant pointerdown bindings on HUD buttons (eliminates Safari click/double-tap zoom!)
  function bindInstantTap(el, fn) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      fn(e);
    }, { passive: false });
  }

  bindInstantTap(gearBtn, () => {
    setHudOpen(!hudOpen, hudOpen ? 0 : 7500);
  });

  bindInstantTap(videoBtn, () => {
    if (hostTvLocked) return;
    videoWanted = !videoWanted;
    if (videoWanted) {
      applyLayoutMode();
      startVideoStream();
    } else {
      stopVideoStream();
    }
    setHudOpen(true, 4500);
  });

  bindInstantTap(qualBtn, () => {
    if (hostTvLocked) return;
    qualityIdx = (qualityIdx + 1) % 3;
    applyLayoutMode();
    if (ws && ws.readyState === 1) {
      try { ws.send('Q,' + qualityIdx); } catch (_) {}
    }
    setHudOpen(true, 4500);
  });

  bindInstantTap(opBtn, () => {
    opIdx = (opIdx + 1) % opLevels.length;
    document.body.setAttribute('data-op', opLevels[opIdx].key);
    opBtn.textContent = opLevels[opIdx].label;
    setHudOpen(true, 4500);
  });

  bindInstantTap(fsBtn, () => {
    const el = document.documentElement;
    if (!document.fullscreenElement) {
      if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    } else {
      if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
    }
    setHudOpen(false, 0);
  });

  function sendState(force, urgent) {
    if (!ws || ws.readyState !== 1) return;
    const msg = `S,${state.buttons},${state.lt},${state.rt},${state.lx},${state.ly},${state.rx},${state.ry}`;
    if (!force && msg === lastSent) return;
    // Prevent Hotspot/Wi-Fi TCP queue bloat during rapid analog drags while never delaying button presses/releases
    if (!force && !urgent && ws.bufferedAmount > 512) {
      if (!wsFlushTimer) {
        wsFlushTimer = setTimeout(() => {
          wsFlushTimer = null;
          sendState(false, true);
        }, 12);
      }
      return;
    }
    if (wsFlushTimer) { clearTimeout(wsFlushTimer); wsFlushTimer = null; }
    lastSent = msg;
    try { ws.send(msg); } catch (_) {}
  }

  function recomputeButtons() {
    let bits = 0, lt = 0, rt = 0;
    let dmask = 0;
    const pressedFaces = new Set();
    document.querySelectorAll('.sh, .menuBtn').forEach(el => el.classList.remove('pressed'));

    for (const p of pointers.values()) {
      if (p.role === 'btn') {
        if (p.bit) bits |= p.bit;
        if (p.trig === 'lt') lt = 255;
        if (p.trig === 'rt') rt = 255;
        if (p.el) p.el.classList.add('pressed');
      } else if (p.role === 'dpad') {
        bits |= p.dmask;
        dmask |= p.dmask;
      } else if (p.role === 'abxy') {
        if (p.faceBit) {
          bits |= p.faceBit;
          pressedFaces.add(p.faceBit);
        }
      }
    }
    dUp.classList.toggle('lit', !!(dmask & BIT_UP));
    dDown.classList.toggle('lit', !!(dmask & BIT_DOWN));
    dLeft.classList.toggle('lit', !!(dmask & BIT_LEFT));
    dRight.classList.toggle('lit', !!(dmask & BIT_RIGHT));
    for (const [b, el] of Object.entries(faceEls)) {
      el.classList.toggle('pressed', pressedFaces.has(Number(b)));
    }
    state.buttons = bits;
    state.lt = lt;
    state.rt = rt;
    sendState(false, true);
  }

  function beginStickAt(pointerId, cx, cy) {
    const g = getGeo();
    const distFromCenter = Math.hypot(cx - g.stickCX, cy - g.stickCY);
    if (distFromCenter <= g.stickR * 1.10) {
      stickOriginX = g.stickCX;
      stickOriginY = g.stickCY;
    } else {
      stickOriginX = cx;
      stickOriginY = cy;
    }
    stickPointerId = pointerId;
    pointers.set(pointerId, { role: 'stick' });
    evalStick(cx, cy);
  }

  function evalStick(cx, cy) {
    const g = getGeo();
    const maxR = Math.max(26, g.stick.width * 0.30);
    let dx = cx - stickOriginX;
    let dy = -(cy - stickOriginY);
    let dist = Math.hypot(dx, dy);

    // Soft-leashed dynamic stick origin so fast direction reversals respond instantly
    const leashR = maxR * 1.18;
    if (dist > leashR && dist > 0.5) {
      const pull = dist - leashR;
      const ux = dx / dist;
      const uy = (cy - stickOriginY) / dist;
      let nextOX = stickOriginX + ux * pull;
      let nextOY = stickOriginY + uy * pull;
      const anchorDX = nextOX - g.stickCX;
      const anchorDY = nextOY - g.stickCY;
      const anchorDist = Math.hypot(anchorDX, anchorDY);
      const anchorMax = g.stickR * 0.95;
      if (anchorDist > anchorMax && anchorDist > 0.5) {
        nextOX = g.stickCX + (anchorDX / anchorDist) * anchorMax;
        nextOY = g.stickCY + (anchorDY / anchorDist) * anchorMax;
      }
      stickOriginX = nextOX;
      stickOriginY = nextOY;
      dx = cx - stickOriginX;
      dy = -(cy - stickOriginY);
      dist = Math.hypot(dx, dy);
    }

    let nx = 0, ny = 0, vx = 0, vy = 0;
    if (dist > 0.5) {
      const mag = Math.min(1, dist / maxR);
      const ux = dx / dist, uy = dy / dist;
      vx = ux * mag * maxR;
      vy = -uy * mag * maxR;
      // 4% micro-deadzone + Xbox 360 deadzone floor (0.24) so subtle tilts move Sonic immediately
      const kDead = 0.04, kSat = 0.85, kMinActiveOut = 0.24;
      if (mag > kDead) {
        const rem = Math.min(1, (mag - kDead) / (kSat - kDead));
        const curv = kMinActiveOut + (1 - kMinActiveOut) * Math.pow(rem, 0.78);
        nx = ux * curv;
        ny = uy * curv;
      }
    }
    stickKnob.style.transform = `translate3d(${vx.toFixed(1)}px, ${vy.toFixed(1)}px, 0)`;
    state.lx = Math.round(nx * 32767);
    state.ly = Math.round(ny * 32767);
    sendState(false, false);
  }

  function evalDPad(cx, cy) {
    const r = getGeo().dpad;
    const dx = cx - (r.left + r.width * 0.5);
    const dy = cy - (r.top + r.height * 0.5);
    const dead = r.width * 0.12;
    if (Math.hypot(dx, dy) < dead) return 0;
    const deg = Math.atan2(dy, dx) * 180 / Math.PI;
    let m = 0;
    if (deg > -157.5 && deg < -22.5) m |= BIT_UP;
    if (deg > 22.5 && deg < 157.5) m |= BIT_DOWN;
    if (deg > 112.5 || deg < -112.5) m |= BIT_LEFT;
    if (deg > -67.5 && deg < 67.5) m |= BIT_RIGHT;
    return m;
  }

  function evalABXY(cx, cy) {
    let bestBit = 0, bestD = 1e9;
    for (const f of getGeo().faces) {
      const d = Math.hypot(cx - f.cx, cy - f.cy);
      if (d < bestD) { bestD = d; bestBit = f.bit; }
    }
    return bestD <= 68 ? bestBit : 0;
  }

  function evalCam(p, cx, cy) {
    const dx = cx - p.ox;
    const dy = -(cy - p.oy);
    const maxR = 64;
    const dist = Math.hypot(dx, dy);
    let nx = 0, ny = 0;
    if (dist > 4) {
      const mag = Math.min(1, (dist - 4) / maxR);
      nx = (dx / dist) * mag;
      ny = (dy / dist) * mag;
    }
    camRing.style.left = cx + 'px';
    camRing.style.top = cy + 'px';
    camRing.style.opacity = '0.72';
    state.rx = Math.round(nx * 32767);
    state.ry = Math.round(ny * 32767);
    sendState(false, false);
  }

  function hitStaticBtn(cx, cy) {
    for (const item of getGeo().btns) {
      const r = item.rect;
      const botPad = item.isShoulder ? 8 : 12;
      if (cx >= r.left - 12 && cx <= r.right + 12 && cy >= r.top - 12 && cy <= r.bottom + botPad) {
        return item.el;
      }
    }
    return null;
  }

  function inRectObj(r, cx, cy, marginL, marginT, marginR, marginB) {
    return cx >= r.left - marginL && cx <= r.right + marginR && cy >= r.top - marginT && cy <= r.bottom + marginB;
  }

  function inLeftStickZone(cx, cy) {
    const g = getGeo();
    return cx >= 0 && cx <= g.stickZoneRight && cy >= g.stickZoneTop;
  }

  function isDirectStickHit(cx, cy) {
    const g = getGeo();
    return Math.hypot(cx - g.stickCX, cy - g.stickCY) <= g.stickR + 14;
  }

  pad.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#hud') || e.target.closest('#gearBtn')) return;
    if (hudOpen) setHudOpen(false, 0);
    e.preventDefault();
    try { pad.setPointerCapture(e.pointerId); } catch (_) {}
    const cx = e.clientX, cy = e.clientY;
    const g = getGeo();

    const btn = hitStaticBtn(cx, cy);
    if (btn) {
      pointers.set(e.pointerId, {
        role: 'btn', el: btn,
        bit: Number(btn.dataset.bit || 0),
        trig: btn.dataset.trig || ''
      });
      if (navigator.vibrate) navigator.vibrate(10);
      recomputeButtons();
      return;
    }
    // Prioritize direct hits on/around the analog stick BEFORE D-Pad so right-edge drags never trigger D-Pad
    if (stickPointerId === null && isDirectStickHit(cx, cy)) {
      beginStickAt(e.pointerId, cx, cy);
      return;
    }
    if (inRectObj(g.dpad, cx, cy, 4, 14, 14, 14)) {
      pointers.set(e.pointerId, { role: 'dpad', dmask: evalDPad(cx, cy) });
      if (navigator.vibrate) navigator.vibrate(8);
      recomputeButtons();
      return;
    }
    if (stickPointerId === null && inLeftStickZone(cx, cy)) {
      beginStickAt(e.pointerId, cx, cy);
      return;
    }
    if (inRectObj(g.abxy, cx, cy, 18, 18, 18, 18)) {
      const fb = evalABXY(cx, cy);
      if (fb) {
        pointers.set(e.pointerId, { role: 'abxy', faceBit: fb });
        if (navigator.vibrate) navigator.vibrate(12);
        recomputeButtons();
        return;
      }
    }
    if (inRectObj(g.cam, cx, cy, 0, 0, 0, 0)) {
      const rec = { role: 'cam', ox: cx, oy: cy };
      pointers.set(e.pointerId, rec);
      evalCam(rec, cx, cy);
    }
  }, { passive: false });

  pad.addEventListener('pointermove', (e) => {
    let p = pointers.get(e.pointerId);
    const cx = e.clientX, cy = e.clientY;
    if (!p) {
      // Seamless drag adoption if a thumb started during a quick handoff and is now moving in left-stick zone
      if (stickPointerId === null && e.buttons !== 0 && inLeftStickZone(cx, cy)) {
        e.preventDefault();
        beginStickAt(e.pointerId, cx, cy);
      }
      return;
    }
    e.preventDefault();
    if (p.role === 'stick') {
      if (e.pointerId === stickPointerId) evalStick(cx, cy);
    } else if (p.role === 'dpad') {
      const m = evalDPad(cx, cy);
      if (m !== p.dmask) { p.dmask = m; recomputeButtons(); }
    } else if (p.role === 'abxy') {
      const fb = evalABXY(cx, cy);
      if (fb !== p.faceBit) { p.faceBit = fb; recomputeButtons(); }
    } else if (p.role === 'cam') {
      evalCam(p, cx, cy);
    }
  }, { passive: false });

  function endPointer(e) {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    pointers.delete(e.pointerId);
    if (p.role === 'stick') {
      if (e.pointerId === stickPointerId) {
        stickPointerId = null;
        stickKnob.style.transform = 'translate3d(0,0,0)';
        state.lx = 0; state.ly = 0;
        sendState(false, true);
      }
    } else if (p.role === 'cam') {
      camRing.style.opacity = '0';
      state.rx = 0; state.ry = 0;
      sendState(false, true);
    } else {
      recomputeButtons();
    }
  }
  pad.addEventListener('pointerup', endPointer);
  pad.addEventListener('pointercancel', endPointer);
  pad.addEventListener('lostpointercapture', endPointer);
  window.addEventListener('blur', () => {
    pointers.clear();
    stickPointerId = null;
    stickKnob.style.transform = 'translate3d(0,0,0)';
    camRing.style.opacity = '0';
    state = { buttons: 0, lt: 0, rt: 0, lx: 0, ly: 0, rx: 0, ry: 0 };
    recomputeButtons();
    sendState(true, true);
  });

  function connectWS() {
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    ws = new WebSocket(proto + location.host + '/ws');
    ws.onopen = () => {
      wsConnected = true;
      statusPill.classList.add('ok');
      applyLayoutMode();
      setHudOpen(true, 2400);
      sendState(true);
      if (!hostTvLocked && videoWanted) startVideoStream();
    };
    ws.onmessage = (ev) => {
      const t = String(ev.data || '');
      if (t.startsWith('R,')) {
        const parts = t.split(',');
        const lo = Number(parts[1] || 0), hi = Number(parts[2] || 0);
        const active = (lo > 4000 || hi > 4000);
        pad.classList.toggle('rumble', active);
        if (active && navigator.vibrate) navigator.vibrate(28);
        clearTimeout(rumbleTimer);
        if (active) rumbleTimer = setTimeout(() => pad.classList.remove('rumble'), 220);
      } else if (t.startsWith('T,')) {
        const idx = Number(t.slice(2));
        const names = ['sonic', 'shadow', 'silver'];
        document.body.setAttribute('data-theme', names[idx] || 'sonic');
      } else if (t.startsWith('M,')) {
        const parts = t.split(',');
        const prevTv = hostTvLocked;
        hostTvLocked = Number(parts[1] || 0) !== 0;
        dedicated2P = Number(parts[2] || 0) !== 0;
        const q = Number(parts[3]);
        if (!Number.isNaN(q) && q >= 0 && q <= 2) qualityIdx = q;
        if (hostTvLocked) {
          stopVideoStream();
        } else if (prevTv && videoWanted && wsConnected) {
          startVideoStream();
        }
        applyLayoutMode();
      }
    };
    ws.onclose = () => {
      wsConnected = false;
      statusPill.classList.remove('ok');
      gearBtn.classList.remove('ok');
      statusTxt.textContent = L.reconnecting;
      setHudOpen(true, 0);
      setTimeout(connectWS, 900);
    };
    ws.onerror = () => { try { ws.close(); } catch (_) {} };
  }

  // Heartbeat keeps NAT/Hotspot WebSocket snappy
  setInterval(() => { if (wsConnected) sendState(true); }, 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (!ws || ws.readyState > 1)) connectWS();
  });

  applyLayoutMode();
  connectWS();
})();
</script>
</body>
</html>)KRONOS_P2_HTML";

// Thread-safe 4-slot P2 gamepad snapshot
MarathonTouchGamepadState g_p2Slots[4]{};
std::atomic<uint32_t> g_p2ActiveSlot{0};
std::atomic<int> g_p2Theme{MARATHON_THEME_SONIC};
std::atomic<bool> g_p2DedicatedEnabled{false};
std::atomic<int> g_p2VideoQuality{MARATHON_P2_QUALITY_BALANCED};
std::atomic<bool> g_p2TvModeActive{false};
std::atomic<int> g_p2DetectedSplitLayout{MARATHON_P2_SPLIT_NONE};

std::mutex g_p2NetMutex;
std::string g_p2Url = "http://172.20.10.1:8765";
uint16_t g_p2Port = 8765;
uint16_t g_preferredPort = 8765;

std::atomic<bool> g_serverWanted{false};
std::atomic<bool> g_serverRunning{false};
std::atomic<bool> g_listenerReady{false};
std::atomic<bool> g_p2Connected{false};
std::atomic<int>  g_videoClientCount{0};
std::atomic<MarathonP2StateCallback> g_stateCallback{nullptr};

static dispatch_queue_t g_p2Queue = nil;
static dispatch_queue_t g_jpegQueue = nil;
static nw_listener_t g_listener = nil;
static dispatch_source_t g_watchdogTimer = nil;
static NSMutableSet<KronosP2Conn *> *g_activeConns = nil;
static NSMutableSet<KronosP2Conn *> *g_videoConns = nil;
static KronosP2Conn *g_wsConn = nil;
static NSData *g_lastJpegFrame = nil;
static UIBackgroundTaskIdentifier g_bgTaskId = UIBackgroundTaskInvalid;

// Lazy Metal capture pipeline (0 MB allocated unless a browser connects to /stream.mjpg!)
static std::mutex g_captureInitMutex;
static id<MTLDevice> g_captureDevice = nil;
static id<MTLRenderPipelineState> g_capturePSO = nil;
static id<MTLTexture> g_captureTex[2] = { nil, nil };
static uint32_t g_captureTexW = 0u;
static uint32_t g_captureTexH = 0u;
static std::atomic<bool> g_captureSlotBusy[2] = { false, false };
static std::atomic<uint32_t> g_captureNextSlot{0};
static std::atomic<double> g_lastCaptureTimeSec{0.0};
static std::vector<uint8_t> g_jpegScratchRgb;

struct P2StreamUniforms {
    float gamma;
    float cropX;
    float cropY;
    float cropW;
    float cropH;
    uint32_t hasUi;
    uint32_t pad0;
    uint32_t pad1;
};

static dispatch_queue_t GetP2Queue() {
    static dispatch_once_t onceToken;
    dispatch_once(&onceToken, ^{
        dispatch_queue_attr_t attr = dispatch_queue_attr_make_with_qos_class(DISPATCH_QUEUE_SERIAL, QOS_CLASS_UTILITY, 0);
        g_p2Queue = dispatch_queue_create("com.hiperema.kronos06.p2server", attr);
        g_jpegQueue = dispatch_queue_create("com.hiperema.kronos06.p2jpeg", attr);
        g_activeConns = [[NSMutableSet alloc] init];
        g_videoConns = [[NSMutableSet alloc] init];
    });
    return g_p2Queue;
}

static void NotifyStateChanged() {
    MarathonP2StateCallback cb = g_stateCallback.load(std::memory_order_acquire);
    if (!cb) return;
    const bool running   = g_serverRunning.load(std::memory_order_acquire);
    const bool connected = g_p2Connected.load(std::memory_order_acquire);
    const bool streaming = (g_videoClientCount.load(std::memory_order_acquire) > 0);
    std::string urlCopy;
    {
        std::lock_guard<std::mutex> lock(g_p2NetMutex);
        urlCopy = g_p2Url;
    }
    NSString *nsUrl = [NSString stringWithUTF8String:urlCopy.c_str()];
    dispatch_async(dispatch_get_main_queue(), ^{
        cb(running, connected, nsUrl ? nsUrl.UTF8String : "http://172.20.10.1:8765", streaming);
    });
}

// Triggers iOS Local Network permission dialog at most once per app launch (prevents repeated AirPlay/TV interruptions)
static void TriggerLocalNetworkPromptAsync() {
    static std::atomic<bool> s_localNetPrompted{false};
    if (s_localNetPrompted.exchange(true, std::memory_order_acq_rel)) return;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
        int s = socket(AF_INET, SOCK_DGRAM, 0);
        if (s < 0) return;
        int broadcast = 1;
        setsockopt(s, SOL_SOCKET, SO_BROADCAST, &broadcast, sizeof(broadcast));
        struct sockaddr_in dst{};
        dst.sin_family = AF_INET;
        dst.sin_port = htons(9);
        dst.sin_addr.s_addr = inet_addr("255.255.255.255");
        const char pingByte = 0;
        sendto(s, &pingByte, 1, 0, reinterpret_cast<struct sockaddr*>(&dst), sizeof(dst));
        close(s);
    });
}

// Prioritizes iOS Personal Hotspot (bridge100 -> 172.20.10.1), then Wi-Fi LAN (en0), then other local interfaces
static std::string DetectBestHostIPv4() {
    struct ifaddrs* ifaddr = nullptr;
    if (getifaddrs(&ifaddr) != 0 || !ifaddr) {
        return "172.20.10.1";
    }
    std::string hotspotIp;
    std::string wifiIp;
    std::string fallbackIp;
    for (struct ifaddrs* ifa = ifaddr; ifa != nullptr; ifa = ifa->ifa_next) {
        if (!ifa->ifa_addr || ifa->ifa_addr->sa_family != AF_INET) continue;
        if (!(ifa->ifa_flags & IFF_UP) || (ifa->ifa_flags & IFF_LOOPBACK)) continue;
        char ipBuf[INET_ADDRSTRLEN] = {};
        auto* sin = reinterpret_cast<struct sockaddr_in*>(ifa->ifa_addr);
        if (!inet_ntop(AF_INET, &sin->sin_addr, ipBuf, sizeof(ipBuf))) continue;
        std::string ip(ipBuf);
        if (ip.rfind("169.254.", 0) == 0 || ip.rfind("127.", 0) == 0) continue;
        std::string name(ifa->ifa_name ? ifa->ifa_name : "");
        if (name.rfind("pdp_ip", 0) == 0 || name.rfind("utun", 0) == 0 || name.rfind("ipsec", 0) == 0) {
            continue;
        }
        if (name == "bridge100" || name.rfind("bridge", 0) == 0 || ip.rfind("172.20.10.", 0) == 0) {
            if (hotspotIp.empty()) hotspotIp = ip;
        } else if (name == "en0") {
            if (wifiIp.empty()) wifiIp = ip;
        } else if (name.rfind("en", 0) == 0 || name.rfind("ap", 0) == 0) {
            if (fallbackIp.empty()) fallbackIp = ip;
        }
    }
    freeifaddrs(ifaddr);
    if (!hotspotIp.empty()) return hotspotIp;
    if (!wifiIp.empty()) return wifiIp;
    if (!fallbackIp.empty()) return fallbackIp;
    return "172.20.10.1";
}

static std::string ComputeWebSocketAcceptKey(const std::string& clientKey) {
    static const char* kGuid = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    std::string combined = clientKey + kGuid;
    unsigned char sha1[CC_SHA1_DIGEST_LENGTH];
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
    CC_SHA1(combined.data(), static_cast<CC_LONG>(combined.size()), sha1);
#pragma clang diagnostic pop
    @autoreleasepool {
        NSData *digest = [NSData dataWithBytes:sha1 length:CC_SHA1_DIGEST_LENGTH];
        NSString *b64 = [digest base64EncodedStringWithOptions:0];
        return b64 ? std::string(b64.UTF8String) : std::string();
    }
}

static void PublishP2Snapshot(const MarathonTouchGamepadState& snap) {
    uint32_t next = (g_p2ActiveSlot.load(std::memory_order_relaxed) + 1u) & 3u;
    g_p2Slots[next] = snap;
    g_p2ActiveSlot.store(next, std::memory_order_release);
}

static void ResetP2Snapshot() {
    MarathonTouchGamepadState empty{};
    PublishP2Snapshot(empty);
}

static void PushModeStateToClientAsync();

static void ParseP2StateMessage(const std::string& msg) {
    if (msg.size() >= 3 && msg[0] == 'Q' && msg[1] == ',') {
        int q = std::atoi(msg.c_str() + 2);
        q = std::clamp(q, static_cast<int>(MARATHON_P2_QUALITY_SMOOTH), static_cast<int>(MARATHON_P2_QUALITY_HIGH));
        g_p2VideoQuality.store(q, std::memory_order_release);
        PushModeStateToClientAsync();
        return;
    }
    if (msg.size() < 3 || msg[0] != 'S' || msg[1] != ',') return;
    int buttons = 0, lt = 0, rt = 0, lx = 0, ly = 0, rx = 0, ry = 0;
    int parsed = std::sscanf(msg.c_str(), "S,%d,%d,%d,%d,%d,%d,%d",
                             &buttons, &lt, &rt, &lx, &ly, &rx, &ry);
    if (parsed < 7) return;
    auto clampU8 = [](int v) -> uint8_t {
        return static_cast<uint8_t>(std::clamp(v, 0, 255));
    };
    auto clampI16 = [](int v) -> int16_t {
        return static_cast<int16_t>(std::clamp(v, -32768, 32767));
    };
    MarathonTouchGamepadState snap{};
    snap.buttons      = static_cast<uint32_t>(buttons & 0xFFFF);
    snap.leftTrigger  = clampU8(lt);
    snap.rightTrigger = clampU8(rt);
    snap.thumbLX      = clampI16(lx);
    snap.thumbLY      = clampI16(ly);
    snap.thumbRX      = clampI16(rx);
    snap.thumbRY      = clampI16(ry);
    PublishP2Snapshot(snap);
}

static std::string ExtractHeaderValue(const std::string& req, const char* headerName) {
    std::string lowerReq = req;
    for (char& c : lowerReq) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    std::string needle = std::string("\r\n") + headerName + ":";
    for (char& c : needle) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    size_t pos = lowerReq.find(needle);
    if (pos == std::string::npos) return {};
    size_t valStart = pos + needle.size();
    while (valStart < req.size() && (req[valStart] == ' ' || req[valStart] == '\t')) valStart++;
    size_t valEnd = req.find("\r\n", valStart);
    if (valEnd == std::string::npos) valEnd = req.size();
    while (valEnd > valStart && (req[valEnd - 1] == ' ' || req[valEnd - 1] == '\r')) valEnd--;
    return req.substr(valStart, valEnd - valStart);
}

static void CloseConnOnQueue(KronosP2Conn *wrapper) {
    if (!wrapper || wrapper.closed) return;
    wrapper.closed = YES;
    if (wrapper.conn) {
        nw_connection_cancel(wrapper.conn);
        wrapper.conn = nil;
    }
    [g_activeConns removeObject:wrapper];
    bool stateChanged = false;
    if (wrapper.isVideoStream) {
        [g_videoConns removeObject:wrapper];
        g_videoClientCount.store(static_cast<int>(g_videoConns.count), std::memory_order_release);
        stateChanged = true;
    }
    if (g_wsConn == wrapper) {
        g_wsConn = nil;
        ResetP2Snapshot();
        g_p2Connected.store(false, std::memory_order_release);
        stateChanged = true;
    }
    if (stateChanged) {
        NotifyStateChanged();
    }
}

static void SendRawOnQueue(KronosP2Conn *wrapper, const void* data, size_t len, BOOL closeAfter) {
    if (!wrapper || wrapper.closed || !wrapper.conn || !data || len == 0) return;
    dispatch_data_t payload = dispatch_data_create(data, len, g_p2Queue, DISPATCH_DATA_DESTRUCTOR_DEFAULT);
    nw_connection_send(wrapper.conn, payload, NW_CONNECTION_DEFAULT_MESSAGE_CONTEXT, closeAfter, ^(nw_error_t error) {
        if (error || closeAfter) {
            CloseConnOnQueue(wrapper);
        }
    });
}

static void SendWsFrameOnQueue(KronosP2Conn *wrapper, uint8_t opcode, const void* data, size_t len) {
    if (!wrapper || wrapper.closed || !wrapper.conn) return;
    std::vector<uint8_t> frame;
    frame.reserve(len + 10);
    frame.push_back(static_cast<uint8_t>(0x80u | (opcode & 0x0Fu)));
    if (len < 126) {
        frame.push_back(static_cast<uint8_t>(len));
    } else if (len <= 0xFFFF) {
        frame.push_back(126);
        frame.push_back(static_cast<uint8_t>((len >> 8) & 0xFF));
        frame.push_back(static_cast<uint8_t>(len & 0xFF));
    } else {
        frame.push_back(127);
        for (int shift = 56; shift >= 0; shift -= 8) {
            frame.push_back(static_cast<uint8_t>((static_cast<uint64_t>(len) >> shift) & 0xFF));
        }
    }
    if (data && len > 0) {
        const auto* bytes = static_cast<const uint8_t*>(data);
        frame.insert(frame.end(), bytes, bytes + len);
    }
    SendRawOnQueue(wrapper, frame.data(), frame.size(), NO);
}

static void SendModeStateToConnOnQueue(KronosP2Conn *wrapper) {
    if (!wrapper || wrapper.closed || !wrapper.conn) return;
    const int tv = g_p2TvModeActive.load(std::memory_order_acquire) ? 1 : 0;
    const int dedicated = (!tv && MarathonIOS_P2IsDedicatedSplitActive()) ? 1 : 0;
    const int qual = g_p2VideoQuality.load(std::memory_order_acquire);
    char msg[32];
    int len = std::snprintf(msg, sizeof(msg), "M,%d,%d,%d", tv, dedicated, qual);
    if (len > 0) {
        SendWsFrameOnQueue(wrapper, 0x1, msg, static_cast<size_t>(len));
    }
}

static void PushModeStateToClientAsync() {
    if (!g_p2Connected.load(std::memory_order_acquire)) return;
    dispatch_async(GetP2Queue(), ^{
        if (g_wsConn && !g_wsConn.closed) {
            SendModeStateToConnOnQueue(g_wsConn);
        }
    });
}

static void CloseAllVideoStreamsOnQueue() {
    if (g_videoConns.count == 0) return;
    NSArray<KronosP2Conn *> *vids = [g_videoConns allObjects];
    for (KronosP2Conn *c in vids) {
        CloseConnOnQueue(c);
    }
    g_lastJpegFrame = nil;
}

static void SendMjpegFrameToConnOnQueue(KronosP2Conn *wrapper, NSData *jpegData) {
    if (!wrapper || wrapper.closed || !wrapper.conn || !jpegData || jpegData.length == 0) return;
    if (wrapper.videoSendInFlight) return; // Smart backpressure: drop frame on slow Wi-Fi instead of building latency!
    wrapper.videoSendInFlight = YES;

    char partHeader[160];
    int hdrLen = std::snprintf(
        partHeader, sizeof(partHeader),
        "--kronosframe\r\nContent-Type: image/jpeg\r\nContent-Length: %lu\r\n\r\n",
        static_cast<unsigned long>(jpegData.length)
    );
    if (hdrLen <= 0) {
        wrapper.videoSendInFlight = NO;
        return;
    }
    NSMutableData *packet = [NSMutableData dataWithCapacity:(static_cast<NSUInteger>(hdrLen) + jpegData.length + 2)];
    [packet appendBytes:partHeader length:static_cast<NSUInteger>(hdrLen)];
    [packet appendData:jpegData];
    [packet appendBytes:"\r\n" length:2];

    dispatch_data_t payload = dispatch_data_create(packet.bytes, packet.length, g_p2Queue, DISPATCH_DATA_DESTRUCTOR_DEFAULT);
    nw_connection_send(wrapper.conn, payload, NW_CONNECTION_DEFAULT_MESSAGE_CONTEXT, false, ^(nw_error_t error) {
        wrapper.videoSendInFlight = NO;
        if (error) {
            CloseConnOnQueue(wrapper);
        }
    });
}

static void BroadcastJpegFrameOnQueue(NSData *jpegData) {
    if (!jpegData || jpegData.length == 0) return;
    g_lastJpegFrame = jpegData;
    if (g_videoConns.count == 0) return;
    NSArray<KronosP2Conn *> *targets = [g_videoConns allObjects];
    for (KronosP2Conn *conn in targets) {
        SendMjpegFrameToConnOnQueue(conn, jpegData);
    }
}

static void DrainWebSocketFramesOnQueue(KronosP2Conn *wrapper) {
    while (!wrapper.closed) {
        const uint8_t* buf = static_cast<const uint8_t*>(wrapper.rxBuf.bytes);
        size_t avail = wrapper.rxBuf.length;
        if (avail < 2) return;

        uint8_t opcode = buf[0] & 0x0Fu;
        bool masked = (buf[1] & 0x80u) != 0;
        uint64_t payloadLen = buf[1] & 0x7Fu;
        size_t offset = 2;

        if (payloadLen == 126) {
            if (avail < 4) return;
            payloadLen = (static_cast<uint64_t>(buf[2]) << 8) | buf[3];
            offset = 4;
        } else if (payloadLen == 127) {
            if (avail < 10) return;
            payloadLen = 0;
            for (int i = 0; i < 8; ++i) {
                payloadLen = (payloadLen << 8) | buf[2 + i];
            }
            offset = 10;
        }

        if (payloadLen > 65536) {
            CloseConnOnQueue(wrapper);
            return;
        }

        size_t maskLen = masked ? 4 : 0;
        size_t totalLen = offset + maskLen + static_cast<size_t>(payloadLen);
        if (avail < totalLen) return;

        uint8_t maskKey[4] = {};
        if (masked) {
            std::memcpy(maskKey, buf + offset, 4);
            offset += 4;
        }

        std::string payload(static_cast<size_t>(payloadLen), '\0');
        for (size_t i = 0; i < static_cast<size_t>(payloadLen); ++i) {
            payload[i] = static_cast<char>(masked ? (buf[offset + i] ^ maskKey[i & 3]) : buf[offset + i]);
        }

        [wrapper.rxBuf replaceBytesInRange:NSMakeRange(0, totalLen) withBytes:NULL length:0];
        wrapper.lastActivity = CFAbsoluteTimeGetCurrent();

        if (opcode == 0x8) {
            CloseConnOnQueue(wrapper);
            return;
        } else if (opcode == 0x9) {
            SendWsFrameOnQueue(wrapper, 0xA, payload.data(), payload.size());
        } else if (opcode == 0x1 || opcode == 0x2) {
            ParseP2StateMessage(payload);
        }
    }
}

static void HandleHttpRequestOnQueue(KronosP2Conn *wrapper) {
    const char* raw = static_cast<const char*>(wrapper.rxBuf.bytes);
    size_t len = wrapper.rxBuf.length;
    std::string req(raw, len);
    size_t hdrEnd = req.find("\r\n\r\n");
    if (hdrEnd == std::string::npos) {
        if (len > 16384) CloseConnOnQueue(wrapper);
        return;
    }

    std::string headers = req.substr(0, hdrEnd + 2);
    [wrapper.rxBuf replaceBytesInRange:NSMakeRange(0, hdrEnd + 4) withBytes:NULL length:0];

    std::string firstLine = headers.substr(0, headers.find("\r\n"));
    std::string path = "/";
    size_t sp1 = firstLine.find(' ');
    if (sp1 != std::string::npos) {
        size_t sp2 = firstLine.find(' ', sp1 + 1);
        if (sp2 != std::string::npos) {
            path = firstLine.substr(sp1 + 1, sp2 - sp1 - 1);
        }
    }
    size_t qpos = path.find('?');
    if (qpos != std::string::npos) path = path.substr(0, qpos);

    std::string upgrade = ExtractHeaderValue(headers, "Upgrade");
    std::string wsKey   = ExtractHeaderValue(headers, "Sec-WebSocket-Key");

    // 1. WebSocket Upgrade (/ws)
    if (path == "/ws" && !wsKey.empty()) {
        std::string acceptKey = ComputeWebSocketAcceptKey(wsKey);
        std::string resp =
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            "Sec-WebSocket-Accept: " + acceptKey + "\r\n\r\n";

        if (g_wsConn && g_wsConn != wrapper) {
            CloseConnOnQueue(g_wsConn);
        }
        wrapper.isWebSocket = YES;
        wrapper.lastActivity = CFAbsoluteTimeGetCurrent();
        g_wsConn = wrapper;
        g_p2Connected.store(true, std::memory_order_release);

        SendRawOnQueue(wrapper, resp.data(), resp.size(), NO);
        // Immediately sync current Sonic / Shadow / Silver character theme + TV/Dedicated/Quality state to Smartphone 2
        char themeMsg[16];
        int tLen = std::snprintf(themeMsg, sizeof(themeMsg), "T,%d", g_p2Theme.load(std::memory_order_acquire));
        if (tLen > 0) {
            SendWsFrameOnQueue(wrapper, 0x1, themeMsg, static_cast<size_t>(tLen));
        }
        SendModeStateToConnOnQueue(wrapper);
        NotifyStateChanged();
        DrainWebSocketFramesOnQueue(wrapper);
        return;
    }

    // 2. Live MJPEG Video Stream (/stream.mjpg) — strictly blocked in TV Mode (P2 = Controller-Only on TV!)
    if (path == "/stream.mjpg") {
        if (g_p2TvModeActive.load(std::memory_order_acquire)) {
            static const char* kTvBlocked = "HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n";
            SendRawOnQueue(wrapper, kTvBlocked, std::strlen(kTvBlocked), YES);
            return;
        }
        // Keep max 2 concurrent video streams so host bandwidth stays silky smooth
        while (g_videoConns.count >= 2) {
            KronosP2Conn *oldest = [g_videoConns anyObject];
            if (oldest) CloseConnOnQueue(oldest);
            else break;
        }
        static const char* kMjpegHdr =
            "HTTP/1.1 200 OK\r\n"
            "Content-Type: multipart/x-mixed-replace; boundary=kronosframe\r\n"
            "Cache-Control: no-store, no-cache, must-revalidate\r\n"
            "Pragma: no-cache\r\n"
            "Connection: keep-alive\r\n"
            "Access-Control-Allow-Origin: *\r\n\r\n";
        wrapper.isVideoStream = YES;
        wrapper.videoSendInFlight = NO;
        wrapper.lastActivity = CFAbsoluteTimeGetCurrent();
        [g_videoConns addObject:wrapper];
        g_videoClientCount.store(static_cast<int>(g_videoConns.count), std::memory_order_release);
        SendRawOnQueue(wrapper, kMjpegHdr, std::strlen(kMjpegHdr), NO);
        if (g_lastJpegFrame) {
            SendMjpegFrameToConnOnQueue(wrapper, g_lastJpegFrame);
        }
        NotifyStateChanged();
        return;
    }

    // 3. Main Controller HTML5 Page (/)
    if (path == "/" || path == "/index.html") {
        size_t htmlLen = std::strlen(kKronosP2ControllerHtml);
        std::string resp =
            "HTTP/1.1 200 OK\r\n"
            "Content-Type: text/html; charset=utf-8\r\n"
            "Cache-Control: no-store, no-cache, must-revalidate\r\n"
            "Connection: close\r\n"
            "Content-Length: " + std::to_string(htmlLen) + "\r\n\r\n";
        resp.append(kKronosP2ControllerHtml, htmlLen);
        SendRawOnQueue(wrapper, resp.data(), resp.size(), YES);
        return;
    }

    // 4. 204 for favicon/other probes
    static const char* kNotFound = "HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n";
    SendRawOnQueue(wrapper, kNotFound, std::strlen(kNotFound), YES);
}

static void ScheduleReceiveOnQueue(KronosP2Conn *wrapper) {
    if (!wrapper || wrapper.closed || !wrapper.conn) return;
    nw_connection_receive(wrapper.conn, 1, 16384, ^(dispatch_data_t content,
                                                    nw_content_context_t context,
                                                    bool is_complete,
                                                    nw_error_t error) {
        (void)context;
        if (wrapper.closed) return;
        if (content) {
            dispatch_data_apply(content, ^bool(dispatch_data_t region, size_t offset, const void *buffer, size_t size) {
                (void)region; (void)offset;
                if (buffer && size > 0) {
                    [wrapper.rxBuf appendBytes:buffer length:size];
                }
                return true;
            });
            if (wrapper.isWebSocket) {
                DrainWebSocketFramesOnQueue(wrapper);
            } else if (!wrapper.isVideoStream) {
                HandleHttpRequestOnQueue(wrapper);
            }
        }
        if (error || is_complete) {
            CloseConnOnQueue(wrapper);
            return;
        }
        ScheduleReceiveOnQueue(wrapper);
    });
}

static void ReleaseCaptureResources() {
    std::lock_guard<std::mutex> lock(g_captureInitMutex);
    g_captureTex[0] = nil;
    g_captureTex[1] = nil;
    g_capturePSO = nil;
    g_captureDevice = nil;
    g_captureSlotBusy[0].store(false, std::memory_order_release);
    g_captureSlotBusy[1].store(false, std::memory_order_release);
}

static void CancelListenerAndConnsOnQueue() {
    if (g_watchdogTimer) {
        dispatch_source_cancel(g_watchdogTimer);
        g_watchdogTimer = nil;
    }
    if (g_listener) {
        nw_listener_cancel(g_listener);
        g_listener = nil;
    }
    NSArray<KronosP2Conn *> *all = [g_activeConns allObjects];
    for (KronosP2Conn *c in all) {
        c.closed = YES;
        if (c.conn) {
            nw_connection_cancel(c.conn);
            c.conn = nil;
        }
    }
    [g_activeConns removeAllObjects];
    [g_videoConns removeAllObjects];
    g_wsConn = nil;
    g_lastJpegFrame = nil;
    g_videoClientCount.store(0, std::memory_order_release);
    g_listenerReady.store(false, std::memory_order_release);
}

static void StartWatchdogOnQueue() {
    if (g_watchdogTimer) {
        dispatch_source_cancel(g_watchdogTimer);
        g_watchdogTimer = nil;
    }
    g_watchdogTimer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, g_p2Queue);
    dispatch_source_set_timer(g_watchdogTimer,
                              dispatch_time(DISPATCH_TIME_NOW, 3 * NSEC_PER_SEC),
                              3 * NSEC_PER_SEC,
                              NSEC_PER_SEC);
    dispatch_source_set_event_handler(g_watchdogTimer, ^{
        if (!g_serverRunning.load(std::memory_order_acquire)) return;
        CFAbsoluteTime now = CFAbsoluteTimeGetCurrent();
        if (g_wsConn && !g_wsConn.closed) {
            if ((now - g_wsConn.lastActivity) > 8.0) {
                CloseConnOnQueue(g_wsConn);
            }
        }
    });
    dispatch_resume(g_watchdogTimer);
}

static std::atomic<uint64_t> g_startGeneration{0};

static void TryStartPortOnQueue(uint16_t preferredPort, uint16_t offset, uint64_t generation) {
    if (!g_serverWanted.load(std::memory_order_acquire) ||
        g_startGeneration.load(std::memory_order_acquire) != generation) {
        return;
    }
    if (offset >= 6) {
        g_serverRunning.store(false, std::memory_order_release);
        g_listenerReady.store(false, std::memory_order_release);
        NotifyStateChanged();
        return;
    }

    const uint16_t tryPort = static_cast<uint16_t>(preferredPort + offset);
    char portStr[16];
    std::snprintf(portStr, sizeof(portStr), "%u", tryPort);

    nw_parameters_t params = nw_parameters_create_secure_tcp(
        NW_PARAMETERS_DISABLE_PROTOCOL,
        ^(nw_protocol_options_t tcpOptions) {
            // Disable Nagle's algorithm so Hotspot MJPEG frames & WS controller packets flush immediately!
            nw_tcp_options_set_no_delay(tcpOptions, true);
        }
    );
    if (!params) {
        TryStartPortOnQueue(preferredPort, static_cast<uint16_t>(offset + 1), generation);
        return;
    }
    nw_parameters_set_reuse_local_address(params, true);
    nw_parameters_set_service_class(params, nw_service_class_interactive_video);

    nw_listener_t listener = nw_listener_create_with_port(portStr, params);
    if (!listener) {
        TryStartPortOnQueue(preferredPort, static_cast<uint16_t>(offset + 1), generation);
        return;
    }

    dispatch_queue_t q = GetP2Queue();
    nw_listener_set_queue(listener, q);
    nw_listener_set_new_connection_handler(listener, ^(nw_connection_t connection) {
        KronosP2Conn *wrapper = [[KronosP2Conn alloc] initWithConnection:connection];
        [g_activeConns addObject:wrapper];
        nw_connection_set_queue(connection, q);
        nw_connection_set_state_changed_handler(connection, ^(nw_connection_state_t state, nw_error_t error) {
            (void)error;
            if (state == nw_connection_state_ready) {
                ScheduleReceiveOnQueue(wrapper);
            } else if (state == nw_connection_state_failed || state == nw_connection_state_cancelled) {
                CloseConnOnQueue(wrapper);
            }
        });
        nw_connection_start(connection);
    });

    nw_listener_set_state_changed_handler(listener, ^(nw_listener_state_t state, nw_error_t error) {
        (void)error;
        if (g_startGeneration.load(std::memory_order_acquire) != generation) {
            if (state != nw_listener_state_cancelled) {
                nw_listener_cancel(listener);
            }
            return;
        }
        if (state == nw_listener_state_ready) {
            uint16_t actualPort = nw_listener_get_port(listener);
            uint16_t boundPort = (actualPort > 0) ? actualPort : tryPort;
            std::string ip = DetectBestHostIPv4();
            {
                std::lock_guard<std::mutex> lock(g_p2NetMutex);
                g_p2Port = boundPort;
                g_p2Url = "http://" + ip + ":" + std::to_string(boundPort);
            }
            g_listenerReady.store(true, std::memory_order_release);
            g_serverRunning.store(true, std::memory_order_release);
            StartWatchdogOnQueue();
            NotifyStateChanged();
        } else if (state == nw_listener_state_waiting) {
            g_listenerReady.store(false, std::memory_order_release);
        } else if (state == nw_listener_state_failed) {
            g_listenerReady.store(false, std::memory_order_release);
            if (g_listener == listener) {
                nw_listener_cancel(listener);
                g_listener = nil;
                TryStartPortOnQueue(preferredPort, static_cast<uint16_t>(offset + 1), generation);
            }
        } else if (state == nw_listener_state_cancelled) {
            g_listenerReady.store(false, std::memory_order_release);
        }
    });

    CancelListenerAndConnsOnQueue();
    g_listener = listener;
    nw_listener_start(listener);
}

static bool StartNWListenerInternal(uint16_t preferredPort) {
    if (preferredPort == 0) preferredPort = 8765;
    g_preferredPort = preferredPort;
    g_serverWanted.store(true, std::memory_order_release);
    const uint64_t gen = g_startGeneration.fetch_add(1, std::memory_order_acq_rel) + 1;

    TriggerLocalNetworkPromptAsync();

    // Publish optimistic LAN/Hotspot URL immediately without blocking UIKit main thread (critical for AirPlay/TV Mode!)
    std::string ip = DetectBestHostIPv4();
    {
        std::lock_guard<std::mutex> lock(g_p2NetMutex);
        g_p2Port = preferredPort;
        g_p2Url = "http://" + ip + ":" + std::to_string(preferredPort);
    }
    ResetP2Snapshot();
    g_p2Connected.store(false, std::memory_order_release);
    g_listenerReady.store(false, std::memory_order_release);
    g_serverRunning.store(true, std::memory_order_release);

    dispatch_queue_t q = GetP2Queue();
    dispatch_async(q, ^{
        TryStartPortOnQueue(preferredPort, 0, gen);
    });
    NotifyStateChanged();
    return true;
}

static bool EnsureCapturePipelineForDevice(id<MTLDevice> device, uint32_t targetW, uint32_t targetH) {
    if (!device || targetW == 0u || targetH == 0u) return false;
    std::lock_guard<std::mutex> lock(g_captureInitMutex);
    if (g_captureDevice == device && g_capturePSO && g_captureTex[0] && g_captureTex[1] &&
        g_captureTexW == targetW && g_captureTexH == targetH) {
        return true;
    }

    if (g_captureDevice != device || !g_capturePSO) {
        NSError *err = nil;
        NSString *src = [NSString stringWithUTF8String:kP2StreamMSL];
        id<MTLLibrary> lib = [device newLibraryWithSource:src options:nil error:&err];
        if (!lib) return false;

        id<MTLFunction> vs = [lib newFunctionWithName:@"p2_stream_vs"];
        id<MTLFunction> fs = [lib newFunctionWithName:@"p2_stream_fs"];
        if (!vs || !fs) return false;

        MTLRenderPipelineDescriptor *desc = [[MTLRenderPipelineDescriptor alloc] init];
        desc.vertexFunction = vs;
        desc.fragmentFunction = fs;
        desc.colorAttachments[0].pixelFormat = MTLPixelFormatBGRA8Unorm;

        id<MTLRenderPipelineState> pso = [device newRenderPipelineStateWithDescriptor:desc error:&err];
        if (!pso) return false;
        g_captureDevice = device;
        g_capturePSO = pso;
    }

    // Reallocate ping-pong capture targets cleanly when quality preset resolution changes
    MTLTextureDescriptor *td = [MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm
                                                                                  width:targetW
                                                                                 height:targetH
                                                                              mipmapped:NO];
    td.storageMode = MTLStorageModeShared;
    td.usage = MTLTextureUsageRenderTarget | MTLTextureUsageShaderRead;

    id<MTLTexture> t0 = [device newTextureWithDescriptor:td];
    id<MTLTexture> t1 = [device newTextureWithDescriptor:td];
    if (!t0 || !t1) return false;

    g_captureTex[0] = t0;
    g_captureTex[1] = t1;
    g_captureTexW = targetW;
    g_captureTexH = targetH;
    return true;
}

static void EncodeSharedTextureToJpegAndBroadcast(id<MTLTexture> tex, uint32_t slot, float jpegQuality) {
    @autoreleasepool {
        if (tex && !g_p2TvModeActive.load(std::memory_order_acquire) &&
            g_videoClientCount.load(std::memory_order_acquire) > 0) {
            const uint32_t w = static_cast<uint32_t>(tex.width);
            const uint32_t h = static_cast<uint32_t>(tex.height);
            const size_t rowBytes = static_cast<size_t>(w) * 4u;
            const size_t totalBytes = rowBytes * static_cast<size_t>(h);
            if (w > 0u && h > 0u) {
                if (g_jpegScratchRgb.size() != totalBytes) {
                    g_jpegScratchRgb.resize(totalBytes);
                }
                [tex getBytes:g_jpegScratchRgb.data()
                  bytesPerRow:rowBytes
                   fromRegion:MTLRegionMake2D(0, 0, w, h)
                  mipmapLevel:0];

                CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
                CGDataProviderRef provider = CGDataProviderCreateWithData(nullptr, g_jpegScratchRgb.data(), totalBytes, nullptr);
                CGImageRef img = (cs && provider)
                    ? CGImageCreate(w, h, 8, 32, rowBytes, cs,
                                    static_cast<CGBitmapInfo>(kCGBitmapByteOrder32Little | kCGImageAlphaNoneSkipFirst),
                                    provider, nullptr, false, kCGRenderingIntentDefault)
                    : nullptr;

                NSMutableData *jpegOut = nil;
                if (img) {
                    jpegOut = [[NSMutableData alloc] initWithCapacity:32768];
                    CGImageDestinationRef dst = CGImageDestinationCreateWithData(
                        (__bridge CFMutableDataRef)jpegOut,
                        (__bridge CFStringRef)UTTypeJPEG.identifier,
                        1,
                        nullptr
                    );
                    if (dst) {
                        NSDictionary *opts = @{
                            (__bridge NSString *)kCGImageDestinationLossyCompressionQuality: @(jpegQuality)
                        };
                        CGImageDestinationAddImage(dst, img, (__bridge CFDictionaryRef)opts);
                        if (!CGImageDestinationFinalize(dst)) {
                            jpegOut = nil;
                        }
                        CFRelease(dst);
                    } else {
                        jpegOut = nil;
                    }
                    CGImageRelease(img);
                }
                if (provider) CFRelease(provider);
                if (cs) CGColorSpaceRelease(cs);

                if (jpegOut && jpegOut.length > 0) {
                    dispatch_async(GetP2Queue(), ^{
                        BroadcastJpegFrameOnQueue(jpegOut);
                    });
                }
            }
        }
    }
    g_captureSlotBusy[slot].store(false, std::memory_order_release);
}

static void EndBackgroundTaskOnMain() {
    dispatch_async(dispatch_get_main_queue(), ^{
        if (g_bgTaskId != UIBackgroundTaskInvalid) {
            UIBackgroundTaskIdentifier tid = g_bgTaskId;
            g_bgTaskId = UIBackgroundTaskInvalid;
            [[UIApplication sharedApplication] endBackgroundTask:tid];
        }
    });
}

} // namespace

extern "C" {

bool MarathonIOS_P2StartServer(uint16_t preferredPort) {
    if (preferredPort == 0) preferredPort = 8765;
    if (g_serverRunning.load(std::memory_order_acquire) && g_listenerReady.load(std::memory_order_acquire)) {
        std::string ip = DetectBestHostIPv4();
        {
            std::lock_guard<std::mutex> lock(g_p2NetMutex);
            g_p2Url = "http://" + ip + ":" + std::to_string(g_p2Port);
        }
        NotifyStateChanged();
        return true;
    }
    return StartNWListenerInternal(preferredPort);
}

void MarathonIOS_P2StopServer(void) {
    g_serverWanted.store(false, std::memory_order_release);
    g_startGeneration.fetch_add(1, std::memory_order_acq_rel);
    EndBackgroundTaskOnMain();
    ResetP2Snapshot();
    g_p2Connected.store(false, std::memory_order_release);
    g_listenerReady.store(false, std::memory_order_release);
    g_serverRunning.store(false, std::memory_order_release);
    dispatch_queue_t q = GetP2Queue();
    dispatch_async(q, ^{
        CancelListenerAndConnsOnQueue();
        ReleaseCaptureResources();
    });
    NotifyStateChanged();
}

void MarathonIOS_P2EnsureAlive(void) {
    if (!g_serverWanted.load(std::memory_order_acquire)) return;
    if (g_serverRunning.load(std::memory_order_acquire) && g_listenerReady.load(std::memory_order_acquire)) {
        std::string ip = DetectBestHostIPv4();
        {
            std::lock_guard<std::mutex> lock(g_p2NetMutex);
            g_p2Url = "http://" + ip + ":" + std::to_string(g_p2Port);
        }
        NotifyStateChanged();
        return;
    }
    uint16_t port = g_preferredPort ? g_preferredPort : 8765;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        StartNWListenerInternal(port);
    });
}

void MarathonIOS_P2SetAppInBackground(bool inBackground) {
    if (inBackground) {
        if (!g_serverWanted.load(std::memory_order_acquire)) return;
        dispatch_async(dispatch_get_main_queue(), ^{
            if (g_bgTaskId != UIBackgroundTaskInvalid) return;
            UIApplication *app = [UIApplication sharedApplication];
            g_bgTaskId = [app beginBackgroundTaskWithName:@"KronosIOS2PServer" expirationHandler:^{
                if (g_bgTaskId != UIBackgroundTaskInvalid) {
                    UIBackgroundTaskIdentifier expiredId = g_bgTaskId;
                    g_bgTaskId = UIBackgroundTaskInvalid;
                    [app endBackgroundTask:expiredId];
                }
            }];
        });
    } else {
        EndBackgroundTaskOnMain();
    }
}

bool MarathonIOS_P2IsServerRunning(void) {
    return g_serverRunning.load(std::memory_order_acquire);
}

bool MarathonIOS_P2IsConnected(void) {
    return g_p2Connected.load(std::memory_order_acquire);
}

bool MarathonIOS_P2IsVideoStreaming(void) {
    return g_videoClientCount.load(std::memory_order_acquire) > 0;
}

void MarathonIOS_P2GetURL(char* outBuf, size_t bufLen) {
    if (!outBuf || bufLen == 0) return;
    std::string ip = DetectBestHostIPv4();
    std::string url;
    {
        std::lock_guard<std::mutex> lock(g_p2NetMutex);
        g_p2Url = "http://" + ip + ":" + std::to_string(g_p2Port);
        url = g_p2Url;
    }
    std::snprintf(outBuf, bufLen, "%s", url.c_str());
}

bool MarathonIOS_P2GetState(MarathonTouchGamepadState* outState) {
    if (!outState || !g_p2Connected.load(std::memory_order_acquire)) {
        return false;
    }
    uint32_t cur = g_p2ActiveSlot.load(std::memory_order_acquire);
    *outState = g_p2Slots[cur];
    return true;
}

void MarathonIOS_P2SetRumble(uint16_t lowFreqMotor, uint16_t highFreqMotor) {
    if (!g_p2Connected.load(std::memory_order_acquire)) return;
    static std::atomic<uint32_t> s_lastSentVal{0};
    static std::atomic<int64_t> s_lastSentMs{0};
    uint32_t packed = (static_cast<uint32_t>(lowFreqMotor) << 16) | highFreqMotor;
    if (s_lastSentVal.load(std::memory_order_relaxed) == packed) return;
    int64_t nowMs = static_cast<int64_t>(CFAbsoluteTimeGetCurrent() * 1000.0);
    int64_t prevMs = s_lastSentMs.load(std::memory_order_relaxed);
    if (packed != 0 && (nowMs - prevMs) < 55) return;
    s_lastSentVal.store(packed, std::memory_order_relaxed);
    s_lastSentMs.store(nowMs, std::memory_order_relaxed);

    char msg[32];
    int len = std::snprintf(msg, sizeof(msg), "R,%u,%u", lowFreqMotor, highFreqMotor);
    if (len <= 0) return;
    std::string payload(msg, static_cast<size_t>(len));
    dispatch_async(GetP2Queue(), ^{
        if (g_wsConn && !g_wsConn.closed) {
            SendWsFrameOnQueue(g_wsConn, 0x1, payload.data(), payload.size());
        }
    });
}

void MarathonIOS_P2SetCharacterTheme(int theme) {
    if (theme < MARATHON_THEME_SONIC || theme > MARATHON_THEME_SILVER) {
        theme = MARATHON_THEME_SONIC;
    }
    int prev = g_p2Theme.exchange(theme, std::memory_order_acq_rel);
    if (prev == theme || !g_p2Connected.load(std::memory_order_acquire)) return;

    char msg[16];
    int len = std::snprintf(msg, sizeof(msg), "T,%d", theme);
    if (len <= 0) return;
    std::string payload(msg, static_cast<size_t>(len));
    dispatch_async(GetP2Queue(), ^{
        if (g_wsConn && !g_wsConn.closed) {
            SendWsFrameOnQueue(g_wsConn, 0x1, payload.data(), payload.size());
        }
    });
}

void MarathonIOS_P2SetDedicatedScreenEnabled(bool enabled) {
    bool prev = g_p2DedicatedEnabled.exchange(enabled, std::memory_order_acq_rel);
    if (prev != enabled) {
        PushModeStateToClientAsync();
    }
}

bool MarathonIOS_P2GetDedicatedScreenEnabled(void) {
    return g_p2DedicatedEnabled.load(std::memory_order_acquire);
}

void MarathonIOS_P2SetVideoQuality(int quality) {
    quality = std::clamp(quality, static_cast<int>(MARATHON_P2_QUALITY_SMOOTH), static_cast<int>(MARATHON_P2_QUALITY_HIGH));
    int prev = g_p2VideoQuality.exchange(quality, std::memory_order_acq_rel);
    if (prev != quality) {
        PushModeStateToClientAsync();
    }
}

int MarathonIOS_P2GetVideoQuality(void) {
    return g_p2VideoQuality.load(std::memory_order_acquire);
}

void MarathonIOS_P2SetTVModeActive(bool tvMode) {
    bool prev = g_p2TvModeActive.exchange(tvMode, std::memory_order_acq_rel);
    if (prev != tvMode) {
        if (tvMode) {
            dispatch_async(GetP2Queue(), ^{
                CloseAllVideoStreamsOnQueue();
                if (g_wsConn && !g_wsConn.closed) {
                    SendModeStateToConnOnQueue(g_wsConn);
                }
            });
        } else {
            PushModeStateToClientAsync();
        }
    }
}

bool MarathonIOS_P2IsTVModeLocked(void) {
    return g_p2TvModeActive.load(std::memory_order_acquire);
}

void MarathonIOS_P2SetDetectedSplitLayout(int layout) {
    if (layout < MARATHON_P2_SPLIT_NONE || layout > MARATHON_P2_SPLIT_VERTICAL) {
        layout = MARATHON_P2_SPLIT_NONE;
    }
    const bool prevActive = MarathonIOS_P2IsDedicatedSplitActive();
    g_p2DetectedSplitLayout.store(layout, std::memory_order_release);
    const bool nowActive = MarathonIOS_P2IsDedicatedSplitActive();
    if (prevActive != nowActive) {
        PushModeStateToClientAsync();
    }
}

int MarathonIOS_P2GetDetectedSplitLayout(void) {
    return g_p2DetectedSplitLayout.load(std::memory_order_acquire);
}

int MarathonIOS_P2GetActiveSplitLayout(void) {
    // Strictly active ONLY in Smartphone Mode (!TV), when System Setting is ON, P2 is paired, and split-screen is detected!
    if (g_p2TvModeActive.load(std::memory_order_acquire)) return MARATHON_P2_SPLIT_NONE;
    if (!g_p2DedicatedEnabled.load(std::memory_order_acquire)) return MARATHON_P2_SPLIT_NONE;
    if (!g_p2Connected.load(std::memory_order_acquire)) return MARATHON_P2_SPLIT_NONE;
    return g_p2DetectedSplitLayout.load(std::memory_order_acquire);
}

bool MarathonIOS_P2IsDedicatedSplitActive(void) {
    return MarathonIOS_P2GetActiveSplitLayout() != MARATHON_P2_SPLIT_NONE;
}

void MarathonIOS_P2SetStateCallback(MarathonP2StateCallback cb) {
    g_stateCallback.store(cb, std::memory_order_release);
}

bool MarathonIOS_P2NeedsVideoCapture(void) {
    if (g_p2TvModeActive.load(std::memory_order_acquire)) return false;
    return g_serverRunning.load(std::memory_order_acquire) &&
           (g_videoClientCount.load(std::memory_order_acquire) > 0);
}

void MarathonIOS_P2CaptureMetalFrame(void* commandBufferMtl,
                                     void* sceneColorTexMtl,
                                     void* uiOverlayTexMtl,
                                     float gamma) {
    if (!commandBufferMtl || !sceneColorTexMtl) return;
    if (!MarathonIOS_P2NeedsVideoCapture()) return;

    const int qIdx = g_p2VideoQuality.load(std::memory_order_acquire);
    const P2StreamQualitySpec qSpec = GetStreamQualitySpec(qIdx);

    const double nowSec = CFAbsoluteTimeGetCurrent();
    const double prevSec = g_lastCaptureTimeSec.load(std::memory_order_relaxed);
    if ((nowSec - prevSec) < qSpec.minIntervalSec) return;

    uint32_t slot = g_captureNextSlot.load(std::memory_order_relaxed) & 1u;
    bool expected = false;
    if (!g_captureSlotBusy[slot].compare_exchange_strong(expected, true, std::memory_order_acq_rel)) {
        slot ^= 1u;
        expected = false;
        if (!g_captureSlotBusy[slot].compare_exchange_strong(expected, true, std::memory_order_acq_rel)) {
            return; // Both slots busy — skip frame cleanly with zero stall!
        }
    }
    g_lastCaptureTimeSec.store(nowSec, std::memory_order_relaxed);
    g_captureNextSlot.store(slot ^ 1u, std::memory_order_relaxed);

    @autoreleasepool {
        id<MTLCommandBuffer> cmdBuf = (__bridge id<MTLCommandBuffer>)commandBufferMtl;
        id<MTLTexture> sceneTex = (__bridge id<MTLTexture>)sceneColorTexMtl;
        id<MTLTexture> uiTex = uiOverlayTexMtl ? (__bridge id<MTLTexture>)uiOverlayTexMtl : nil;
        id<MTLDevice> dev = cmdBuf.device;

        // Match P2 stream aspect ratio dynamically to Host widescreen sceneTex so Phone 2
        // receives exact 1:1 undistorted widescreen frames (zero horizontal/vertical stretch).
        uint32_t streamH = qSpec.height;
        uint32_t streamW = qSpec.width;
        if (sceneTex && sceneTex.width > 0 && sceneTex.height > 0) {
            const float hostAspect = std::clamp(
                static_cast<float>(sceneTex.width) / static_cast<float>(sceneTex.height),
                1.25f, 2.40f);
            const uint32_t evenW = (static_cast<uint32_t>(std::lround(static_cast<float>(streamH) * hostAspect)) + 1u) & ~1u;
            streamW = std::clamp<uint32_t>(evenW, 320u, 1152u);
        }

        if (!dev || !EnsureCapturePipelineForDevice(dev, streamW, streamH)) {
            g_captureSlotBusy[slot].store(false, std::memory_order_release);
            return;
        }

        id<MTLTexture> dstTex = nil;
        id<MTLRenderPipelineState> pso = nil;
        {
            std::lock_guard<std::mutex> lock(g_captureInitMutex);
            dstTex = g_captureTex[slot];
            pso = g_capturePSO;
        }
        if (!dstTex || !pso) {
            g_captureSlotBusy[slot].store(false, std::memory_order_release);
            return;
        }

        MTLRenderPassDescriptor *rpd = [MTLRenderPassDescriptor renderPassDescriptor];
        rpd.colorAttachments[0].texture = dstTex;
        rpd.colorAttachments[0].loadAction = MTLLoadActionDontCare;
        rpd.colorAttachments[0].storeAction = MTLStoreActionStore;

        id<MTLRenderCommandEncoder> enc = [cmdBuf renderCommandEncoderWithDescriptor:rpd];
        if (!enc) {
            g_captureSlotBusy[slot].store(false, std::memory_order_release);
            return;
        }

        const int activeSplit = MarathonIOS_P2GetActiveSplitLayout();
        P2StreamUniforms uniforms{};
        uniforms.gamma = (gamma > 0.05f && gamma < 6.0f) ? gamma : 1.0f;
        if (activeSplit == MARATHON_P2_SPLIT_HORIZONTAL) {
            // Player 2 gets Bottom Half stretched seamlessly to full screen!
            uniforms.cropX = 0.0f;
            uniforms.cropY = 0.5f;
            uniforms.cropW = 1.0f;
            uniforms.cropH = 0.5f;
            uniforms.hasUi = 0u; // Never leak Host's FPS badge/HUD onto Player 2's dedicated screen
        } else if (activeSplit == MARATHON_P2_SPLIT_VERTICAL) {
            // Player 2 gets Right Half stretched seamlessly to full screen!
            uniforms.cropX = 0.5f;
            uniforms.cropY = 0.0f;
            uniforms.cropW = 0.5f;
            uniforms.cropH = 1.0f;
            uniforms.hasUi = 0u;
        } else {
            uniforms.cropX = 0.0f;
            uniforms.cropY = 0.0f;
            uniforms.cropW = 1.0f;
            uniforms.cropH = 1.0f;
            uniforms.hasUi = (uiTex != nil) ? 1u : 0u;
        }

        const double vpW = static_cast<double>(dstTex.width);
        const double vpH = static_cast<double>(dstTex.height);
        [enc setRenderPipelineState:pso];
        [enc setViewport:(MTLViewport){ 0.0, 0.0, vpW, vpH, 0.0, 1.0 }];
        [enc setFragmentTexture:sceneTex atIndex:0];
        [enc setFragmentTexture:(uiTex ? uiTex : sceneTex) atIndex:1];
        [enc setFragmentBytes:&uniforms length:sizeof(uniforms) atIndex:0];
        [enc drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];
        [enc endEncoding];

        // Zero GPU wait on render thread: encode JPEG on E-cores once GPU finishes this command buffer!
        dispatch_queue_t jq = g_jpegQueue;
        const float jpegQ = qSpec.jpegQuality;
        [cmdBuf addCompletedHandler:^(id<MTLCommandBuffer> completedBuf) {
            (void)completedBuf;
            if (!jq) {
                g_captureSlotBusy[slot].store(false, std::memory_order_release);
                return;
            }
            dispatch_async(jq, ^{
                EncodeSharedTextureToJpegAndBroadcast(dstTex, slot, jpegQ);
            });
        }];
    }
}

} // extern "C"
