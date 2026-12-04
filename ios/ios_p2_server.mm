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
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="mobile-web-app-capable" content="yes">
<meta name="theme-color" content="#050814">
<title>KronosiOS — Controller 2P</title>
<style>
  :root {
    --accent: #1d8bff;
    --accent-soft: rgba(29, 139, 255, 0.48);
    --accent-glow: rgba(58, 174, 255, 0.85);
    --bg-a: #0a1738;
    --bg-b: #040814;
    --shell: rgba(11, 18, 36, 0.84);
    --ctrl-opacity: 0.94;
    --stick-size: 164px;
    --knob-size: 72px;
    --dpad-size: 124px;
    --face-size: 68px;
    --face-spread: 60px;
    --sh-w: 88px;
    --sh-h: 40px;
    --menu-w: 76px;
    --menu-h: 34px;
  }
  body[data-theme="shadow"] {
    --accent: #ef233c;
    --accent-soft: rgba(239, 35, 60, 0.50);
    --accent-glow: rgba(255, 68, 92, 0.88);
    --bg-a: #280a12;
    --bg-b: #090508;
    --shell: rgba(24, 11, 16, 0.86);
  }
  body[data-theme="silver"] {
    --accent: #38e8ff;
    --accent-soft: rgba(56, 232, 255, 0.50);
    --accent-glow: rgba(132, 245, 255, 0.90);
    --bg-a: #0a2530;
    --bg-b: #040c12;
    --shell: rgba(11, 24, 32, 0.84);
  }
  /* Classic handheld overlay sizing automatically enabled when Live Video is visible */
  body.mode-video {
    --ctrl-opacity: 0.62;
    --stick-size: 118px;
    --knob-size: 50px;
    --dpad-size: 92px;
    --face-size: 50px;
    --face-spread: 44px;
    --sh-w: 68px;
    --sh-h: 30px;
    --menu-w: 62px;
    --menu-h: 28px;
  }
  body.mode-video[data-op="low"]  { --ctrl-opacity: 0.40; }
  body.mode-video[data-op="high"] { --ctrl-opacity: 0.84; }

  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    -webkit-tap-highlight-color: transparent;
  }
  html, body {
    width: 100%;
    height: 100%;
    height: 100dvh;
    overflow: hidden;
    touch-action: none;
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
  body.mode-video #videoWrap {
    opacity: 1;
  }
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
    box-shadow: inset 0 0 42px var(--accent-glow);
  }
  #controlsLayer {
    position: absolute;
    inset: 0;
    opacity: var(--ctrl-opacity);
    transition: opacity 180ms ease;
  }

  /* Compact top HUD bar */
  #hud {
    position: fixed;
    top: max(6px, env(safe-area-inset-top));
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 6px;
    z-index: 30;
    pointer-events: auto;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    background: rgba(8, 12, 24, 0.86);
    border: 1.5px solid var(--accent-soft);
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.3px;
    color: #fff;
    box-shadow: 0 2px 12px rgba(0, 0, 0, 0.55);
    cursor: pointer;
    white-space: nowrap;
  }
  .pill.ok {
    border-color: rgba(46, 224, 126, 0.85);
    background: rgba(10, 32, 20, 0.88);
  }
  .pill.active {
    border-color: var(--accent);
    background: rgba(16, 36, 72, 0.90);
    box-shadow: 0 0 12px var(--accent-soft);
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

  /* Shoulders & Triggers */
  .sh {
    position: absolute;
    width: var(--sh-w);
    height: var(--sh-h);
    border-radius: 999px;
    background: var(--shell);
    border: 2px solid var(--accent-soft);
    color: #fff;
    font-size: 13px;
    font-weight: 800;
    letter-spacing: 0.6px;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 0 14px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.16);
    transition: transform 40ms ease, border-color 40ms ease, background 40ms ease;
  }
  .sh.pressed, .menuBtn.pressed, .face.pressed {
    transform: scale(0.93);
    border-color: #fff;
    background: var(--accent);
    box-shadow: 0 0 18px var(--accent-glow);
  }
  #btnLB { top: max(10px, env(safe-area-inset-top)); left: max(14px, env(safe-area-inset-left)); }
  #btnLT { top: max(10px, env(safe-area-inset-top)); left: calc(max(14px, env(safe-area-inset-left)) + var(--sh-w) + 10px); }
  #btnRB { top: max(10px, env(safe-area-inset-top)); right: max(14px, env(safe-area-inset-right)); }
  #btnRT { top: max(10px, env(safe-area-inset-top)); right: calc(max(14px, env(safe-area-inset-right)) + var(--sh-w) + 10px); }

  /* BACK & START below HUD */
  .menuBtn {
    position: absolute;
    top: calc(max(10px, env(safe-area-inset-top)) + 34px);
    width: var(--menu-w);
    height: var(--menu-h);
    border-radius: 999px;
    background: var(--shell);
    border: 1.8px solid var(--accent-soft);
    color: rgba(255,255,255,0.92);
    font-size: 11px;
    font-weight: 800;
    letter-spacing: 0.8px;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 2px 10px rgba(0,0,0,0.45);
  }
  #btnBack  { left: calc(50% - var(--menu-w) - 10px); }
  #btnStart { left: calc(50% + 10px); }

  /* Left Analog Stick */
  #stickBase {
    position: absolute;
    left: max(20px, env(safe-area-inset-left));
    bottom: max(22px, env(safe-area-inset-bottom));
    width: var(--stick-size);
    height: var(--stick-size);
    border-radius: 50%;
    background: radial-gradient(circle at 50% 50%, rgba(255,255,255,0.06) 0%, var(--shell) 72%);
    border: 2.5px solid var(--accent-soft);
    box-shadow: 0 0 22px rgba(0,0,0,0.5), inset 0 0 18px rgba(0,0,0,0.55);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  #stickBase::after {
    content: "";
    position: absolute;
    inset: 10px;
    border-radius: 50%;
    border: 1.5px dashed rgba(255,255,255,0.16);
  }
  #stickKnob {
    width: var(--knob-size);
    height: var(--knob-size);
    border-radius: 50%;
    background: radial-gradient(circle at 35% 30%, #ffffff 0%, var(--accent) 46%, rgba(8,14,28,0.96) 100%);
    border: 2.5px solid rgba(255,255,255,0.88);
    box-shadow: 0 0 18px var(--accent-glow);
    will-change: transform;
  }

  /* D-Pad right next to Left Stick */
  #dpad {
    position: absolute;
    left: calc(max(20px, env(safe-area-inset-left)) + var(--stick-size) + 18px);
    bottom: max(22px, env(safe-area-inset-bottom));
    width: var(--dpad-size);
    height: var(--dpad-size);
  }
  .darm {
    position: absolute;
    background: var(--shell);
    border: 2px solid var(--accent-soft);
    border-radius: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    color: rgba(255,255,255,0.72);
    pointer-events: none;
  }
  .darm.lit {
    background: var(--accent);
    border-color: #fff;
    color: #fff;
    box-shadow: 0 0 14px var(--accent-glow);
  }
  #dUp    { left: 33%; top: 0;     width: 34%; height: 37%; }
  #dDown  { left: 33%; bottom: 0;  width: 34%; height: 37%; }
  #dLeft  { left: 0;   top: 33%;   width: 37%; height: 34%; }
  #dRight { right: 0;  top: 33%;   width: 37%; height: 34%; }
  #dMid   { left: 33%; top: 33%;   width: 34%; height: 34%; border: none; background: var(--shell); border-radius: 4px; }

  /* ABXY Diamond (Xbox 360 colors + thumb slide!) */
  #abxy {
    position: absolute;
    right: max(22px, env(safe-area-inset-right));
    bottom: max(24px, env(safe-area-inset-bottom));
    width: calc(var(--face-spread) * 2 + var(--face-size));
    height: calc(var(--face-spread) * 2 + var(--face-size));
  }
  .face {
    position: absolute;
    width: var(--face-size);
    height: var(--face-size);
    border-radius: 50%;
    background: var(--shell);
    border: 2.5px solid var(--accent-soft);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    font-size: 20px;
    font-weight: 900;
    color: #fff;
    box-shadow: 0 0 16px rgba(0,0,0,0.52), inset 0 1px 0 rgba(255,255,255,0.2);
    pointer-events: none;
  }
  body.mode-video .face { font-size: 16px; }
  .face .pip {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    margin-top: 2px;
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
    top: 48px;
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
    border: 2px solid var(--accent);
    box-shadow: 0 0 14px var(--accent-glow);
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

  <div id="hud">
    <div id="statusPill" class="pill"><span class="dot"></span><span id="statusTxt">Connessione...</span></div>
    <button id="videoBtn" class="pill active" type="button">Video Live: ON</button>
    <button id="qualBtn" class="pill" type="button">Qualità: Bilanciata</button>
    <button id="opBtn" class="pill" type="button">Opacità 62%</button>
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

      <div id="stickBase"><div id="stickKnob"></div></div>

      <div id="dpad">
        <div id="dUp" class="darm">▲</div>
        <div id="dDown" class="darm">▼</div>
        <div id="dLeft" class="darm">◀</div>
        <div id="dRight" class="darm">▶</div>
        <div id="dMid" class="darm"></div>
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
    <h2>Ruota lo smartphone in orizzontale</h2>
    <p>KronosiOS Controller 2P funziona in modalità landscape con comandi multi-touch e video live dal dispositivo host.</p>
  </div>

<script>
(() => {
  const BIT_UP = 0x0001, BIT_DOWN = 0x0002, BIT_LEFT = 0x0004, BIT_RIGHT = 0x0008;
  const BIT_A = 0x1000, BIT_B = 0x2000, BIT_X = 0x4000, BIT_Y = 0x8000;

  const pad = document.getElementById('pad');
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

  // State
  let ws = null;
  let wsConnected = false;
  let hostTvLocked = false;
  let dedicated2P = false;
  let qualityIdx = 1;
  const qualityLabels = ['Fluida', 'Bilanciata', 'Alta'];
  let videoWanted = true;
  let videoLiveReady = false;
  let opLevels = [
    { key: 'mid', label: 'Opacità 62%' },
    { key: 'low', label: 'Opacità 40%' },
    { key: 'high', label: 'Opacità 84%' }
  ];
  let opIdx = 0;

  // Per-pointer tracking for rock-solid multi-touch
  const pointers = new Map();
  let state = { buttons: 0, lt: 0, rt: 0, lx: 0, ly: 0, rx: 0, ry: 0 };
  let lastSent = '';
  let rumbleTimer = null;

  function applyLayoutMode() {
    const showVideo = !hostTvLocked && videoWanted && videoLiveReady;
    document.body.classList.toggle('tv-locked', hostTvLocked);
    document.body.classList.toggle('dedicated-2p', !hostTvLocked && dedicated2P);
    document.body.classList.toggle('mode-video', showVideo);
    document.body.classList.toggle('mode-large', !showVideo);
    videoBtn.classList.toggle('active', !hostTvLocked && videoWanted);
    videoBtn.textContent = videoWanted ? (videoLiveReady ? 'Video Live: ON' : 'Video: Attesa...') : 'Solo Controller';
    qualBtn.textContent = 'Qualità: ' + (qualityLabels[qualityIdx] || 'Bilanciata');
    if (wsConnected) {
      if (hostTvLocked) statusTxt.textContent = 'TV • Solo Controller';
      else if (dedicated2P) statusTxt.textContent = '2P • Schermo Dedicato';
      else statusTxt.textContent = '2P Connesso';
    }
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

  videoBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (hostTvLocked) return;
    videoWanted = !videoWanted;
    if (videoWanted) {
      applyLayoutMode();
      startVideoStream();
    } else {
      stopVideoStream();
    }
  });

  qualBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (hostTvLocked) return;
    qualityIdx = (qualityIdx + 1) % 3;
    applyLayoutMode();
    if (ws && ws.readyState === 1) {
      try { ws.send('Q,' + qualityIdx); } catch (_) {}
    }
  });

  opBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    opIdx = (opIdx + 1) % opLevels.length;
    document.body.setAttribute('data-op', opLevels[opIdx].key);
    opBtn.textContent = opLevels[opIdx].label;
  });

  fsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const el = document.documentElement;
    if (!document.fullscreenElement) {
      if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
    } else {
      if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
    }
  });

  function sendState(force) {
    if (!ws || ws.readyState !== 1) return;
    const msg = `S,${state.buttons},${state.lt},${state.rt},${state.lx},${state.ly},${state.rx},${state.ry}`;
    if (!force && msg === lastSent) return;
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
    sendState(false);
  }

  function evalStick(cx, cy) {
    const r = stickBase.getBoundingClientRect();
    const ox = r.left + r.width * 0.5;
    const oy = r.top + r.height * 0.5;
    const maxR = r.width * 0.34;
    const dx = cx - ox;
    const dy = -(cy - oy);
    const dist = Math.hypot(dx, dy);
    let nx = 0, ny = 0, vx = 0, vy = 0;
    if (dist > 0.5) {
      const mag = Math.min(1, dist / maxR);
      const ux = dx / dist, uy = dy / dist;
      vx = ux * mag * maxR;
      vy = -uy * mag * maxR;
      if (mag > 0.05) {
        const rem = Math.min(1, (mag - 0.05) / 0.82);
        const curv = Math.pow(rem, 0.82);
        nx = ux * curv;
        ny = uy * curv;
      }
    }
    stickKnob.style.transform = `translate3d(${vx.toFixed(1)}px, ${vy.toFixed(1)}px, 0)`;
    state.lx = Math.round(nx * 32767);
    state.ly = Math.round(ny * 32767);
    sendState(false);
  }

  function evalDPad(cx, cy) {
    const r = dpad.getBoundingClientRect();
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
    for (const [b, el] of Object.entries(faceEls)) {
      const r = el.getBoundingClientRect();
      const d = Math.hypot(cx - (r.left + r.width * 0.5), cy - (r.top + r.height * 0.5));
      if (d < bestD) { bestD = d; bestBit = Number(b); }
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
    sendState(false);
  }

  function hitStaticBtn(cx, cy) {
    const btns = document.querySelectorAll('.sh, .menuBtn');
    for (const el of btns) {
      const r = el.getBoundingClientRect();
      if (cx >= r.left - 12 && cx <= r.right + 12 && cy >= r.top - 12 && cy <= r.bottom + 12) {
        return el;
      }
    }
    return null;
  }

  function inRect(el, cx, cy, margin) {
    const r = el.getBoundingClientRect();
    return cx >= r.left - margin && cx <= r.right + margin && cy >= r.top - margin && cy <= r.bottom + margin;
  }

  pad.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#hud')) return;
    e.preventDefault();
    try { pad.setPointerCapture(e.pointerId); } catch (_) {}
    const cx = e.clientX, cy = e.clientY;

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
    if (inRect(stickBase, cx, cy, 18)) {
      pointers.set(e.pointerId, { role: 'stick' });
      evalStick(cx, cy);
      return;
    }
    if (inRect(dpad, cx, cy, 14)) {
      pointers.set(e.pointerId, { role: 'dpad', dmask: evalDPad(cx, cy) });
      if (navigator.vibrate) navigator.vibrate(8);
      recomputeButtons();
      return;
    }
    if (inRect(abxy, cx, cy, 16)) {
      const fb = evalABXY(cx, cy);
      if (fb) {
        pointers.set(e.pointerId, { role: 'abxy', faceBit: fb });
        if (navigator.vibrate) navigator.vibrate(12);
        recomputeButtons();
        return;
      }
    }
    if (inRect(camZone, cx, cy, 0)) {
      const rec = { role: 'cam', ox: cx, oy: cy };
      pointers.set(e.pointerId, rec);
      evalCam(rec, cx, cy);
    }
  }, { passive: false });

  pad.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    e.preventDefault();
    const cx = e.clientX, cy = e.clientY;
    if (p.role === 'stick') {
      evalStick(cx, cy);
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
      stickKnob.style.transform = 'translate3d(0,0,0)';
      state.lx = 0; state.ly = 0;
      sendState(false);
    } else if (p.role === 'cam') {
      camRing.style.opacity = '0';
      state.rx = 0; state.ry = 0;
      sendState(false);
    } else {
      recomputeButtons();
    }
  }
  pad.addEventListener('pointerup', endPointer);
  pad.addEventListener('pointercancel', endPointer);

  function connectWS() {
    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    ws = new WebSocket(proto + location.host + '/ws');
    ws.onopen = () => {
      wsConnected = true;
      statusPill.classList.add('ok');
      applyLayoutMode();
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
      statusTxt.textContent = 'Riconnessione...';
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

// Triggers iOS Local Network permission dialog promptly on sideloaded apps (Feather)
static void TriggerLocalNetworkPromptAsync() {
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

static bool StartNWListenerInternal(uint16_t preferredPort) {
    if (preferredPort == 0) preferredPort = 8765;
    g_preferredPort = preferredPort;
    g_serverWanted.store(true, std::memory_order_release);

    TriggerLocalNetworkPromptAsync();
    dispatch_queue_t q = GetP2Queue();

    for (uint16_t offset = 0; offset < 6; ++offset) {
        uint16_t tryPort = static_cast<uint16_t>(preferredPort + offset);
        char portStr[16];
        std::snprintf(portStr, sizeof(portStr), "%u", tryPort);

        nw_parameters_t params = nw_parameters_create_secure_tcp(
            NW_PARAMETERS_DISABLE_PROTOCOL,
            ^(nw_protocol_options_t tcpOptions) {
                // Disable Nagle's algorithm so Hotspot MJPEG frames & WS controller packets flush immediately!
                nw_tcp_options_set_no_delay(tcpOptions, true);
            }
        );
        if (!params) continue;
        nw_parameters_set_reuse_local_address(params, true);
        nw_parameters_set_service_class(params, nw_service_class_interactive_video);

        nw_listener_t listener = nw_listener_create_with_port(portStr, params);
        if (!listener) continue;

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

        dispatch_semaphore_t readySem = dispatch_semaphore_create(0);
        __block BOOL startedOk = NO;
        __block BOOL signaled = NO;
        __block uint16_t boundPort = tryPort;

        nw_listener_set_state_changed_handler(listener, ^(nw_listener_state_t state, nw_error_t error) {
            (void)error;
            if (state == nw_listener_state_ready) {
                uint16_t actualPort = nw_listener_get_port(listener);
                if (actualPort > 0) boundPort = actualPort;
                std::string ip = DetectBestHostIPv4();
                {
                    std::lock_guard<std::mutex> lock(g_p2NetMutex);
                    g_p2Port = boundPort;
                    g_p2Url = "http://" + ip + ":" + std::to_string(boundPort);
                }
                g_listenerReady.store(true, std::memory_order_release);
                g_serverRunning.store(true, std::memory_order_release);
                startedOk = YES;
                if (!signaled) {
                    signaled = YES;
                    dispatch_semaphore_signal(readySem);
                }
                NotifyStateChanged();
            } else if (state == nw_listener_state_waiting) {
                g_listenerReady.store(false, std::memory_order_release);
                startedOk = YES;
                if (!signaled) {
                    signaled = YES;
                    dispatch_semaphore_signal(readySem);
                }
            } else if (state == nw_listener_state_failed) {
                g_listenerReady.store(false, std::memory_order_release);
                if (g_listener == listener) {
                    g_listener = nil;
                    g_serverRunning.store(false, std::memory_order_release);
                    NotifyStateChanged();
                }
                if (!signaled) {
                    signaled = YES;
                    dispatch_semaphore_signal(readySem);
                }
            } else if (state == nw_listener_state_cancelled) {
                g_listenerReady.store(false, std::memory_order_release);
                if (!signaled) {
                    signaled = YES;
                    dispatch_semaphore_signal(readySem);
                }
            }
        });

        dispatch_sync(q, ^{
            CancelListenerAndConnsOnQueue();
            g_listener = listener;
            nw_listener_start(listener);
        });

        dispatch_semaphore_wait(readySem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(450 * NSEC_PER_MSEC)));

        if (startedOk) {
            std::string ip = DetectBestHostIPv4();
            {
                std::lock_guard<std::mutex> lock(g_p2NetMutex);
                g_p2Port = boundPort;
                g_p2Url = "http://" + ip + ":" + std::to_string(boundPort);
            }
            ResetP2Snapshot();
            g_p2Connected.store(false, std::memory_order_release);
            g_serverRunning.store(true, std::memory_order_release);
            dispatch_async(q, ^{
                StartWatchdogOnQueue();
            });
            NotifyStateChanged();
            return true;
        }

        dispatch_sync(q, ^{
            if (g_listener == listener) {
                CancelListenerAndConnsOnQueue();
            } else {
                nw_listener_cancel(listener);
            }
        });
    }

    g_serverRunning.store(false, std::memory_order_release);
    g_listenerReady.store(false, std::memory_order_release);
    NotifyStateChanged();
    return false;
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
    EndBackgroundTaskOnMain();
    dispatch_queue_t q = GetP2Queue();
    dispatch_sync(q, ^{
        CancelListenerAndConnsOnQueue();
    });
    ReleaseCaptureResources();
    ResetP2Snapshot();
    g_p2Connected.store(false, std::memory_order_release);
    g_serverRunning.store(false, std::memory_order_release);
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
