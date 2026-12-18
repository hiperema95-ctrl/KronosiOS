<div align="center">

<img src="ios/AppIcon.jpg" alt="KronosiOS App Icon" width="128" height="128" />

# KronosiOS

### Native Clean-Room iOS & iPadOS Port of *MarathonRecomp* v1.0.0 (*Sonic the Hedgehog 2006*)

**Native `arm64` · Metal 3 (Plume) · MetalFX Spatial Upscaling · 120Hz ProMotion · DualSense Adaptive Haptics · Local 2P & TV Mode**

[![Platform](https://img.shields.io/badge/Platform-iOS%20%26%20iPadOS%2017.0%2B-0A84FF?style=for-the-badge&logo=apple&logoColor=white)](https://developer.apple.com/ios/)
[![Architecture](https://img.shields.io/badge/Arch-arm64%20Native-111827?style=for-the-badge)](#device-compatibility)
[![Graphics](https://img.shields.io/badge/Graphics-Metal%203%20%7C%20MetalFX%20%7C%20120Hz-7C3AED?style=for-the-badge)](#key-ios-features)
[![Upstream](https://img.shields.io/badge/Upstream-MarathonRecomp%20v1.0.0-DC2626?style=for-the-badge&logo=github)](https://github.com/sonicnext-dev/MarathonRecomp.git)
[![License](https://img.shields.io/badge/License-GPL--3.0%20%7C%20Legal-16A34A?style=for-the-badge)](LEGAL.md)

<p>
  <a href="#key-ios-features">iOS Features</a> •
  <a href="#ios--metal-mod-optimization-playbook-ai-ready-resource">Optimization Playbook</a> •
  <a href="#device-compatibility">Compatible iPhone &amp; iPad</a> •
  <a href="#repositories-open-source-libraries--apple-frameworks">GitHub Resources &amp; Credits</a> •
  <a href="#building-the-ipa-on-github-actions-no-mac-required">No-Mac Cloud Build</a> •
  <a href="#installing-game-data-on-iphone--ipad">Installation</a> •
  <a href="LEGAL.md">Legal &amp; Licensing</a>
</p>

</div>

> **Unofficial Fan Project Notice:** **KronosiOS** is an independent, non-commercial fan project and is **not affiliated with, endorsed by, sponsored by, or authorized by SEGA Corporation or Sonic Team**. *Sonic the Hedgehog* and all related characters, names, logos, and game assets are trademarks and copyrights of **SEGA Corporation**. All rights reserved to their respective owners. **Zero copyrighted game files are included in this repository** — you must supply your own legally owned Xbox 360 copy of *Sonic the Hedgehog (2006)*. See [LEGAL.md](LEGAL.md) for full details.

---

## Overview

**KronosiOS** brings [sonicnext-dev/MarathonRecomp](https://github.com/sonicnext-dev/MarathonRecomp.git) (**v1.0.0**, pinned to verified upstream commit `048de7b788f575286277352c7c51b337dc24a68c`) natively to iPhone and iPad using a clean-room modular overlay architecture inspired by [hiperema95-ctrl/edgyios](https://github.com/hiperema95-ctrl/edgyios).

Instead of maintaining a stale fork, the GitHub Actions CI pipeline clones upstream `MarathonRecomp` fresh on every build, applies the clean-room iOS overlay patches, cross-compiles all native `arm64` static libraries and Metal shaders on Apple Silicon runners, and outputs a ready-to-sideload `.ipa` (`KronosiOS-v1.0.0-iOS-arm64.ipa`) — **no Mac required**.

---

## Key iOS Features

### Graphics, Performance & Display
- **Native Metal 3 Rendering (`Plume`):** Full Metal 3 translation layer with hardware-accelerated command encoding and precompiled AIR/MetalLib shaders (zero runtime JIT requirement).
- **MetalFX Spatial Upscaling (`A14+`):** Crisp resolution upscaling with configurable internal resolution scale and MSAA options.
- **120Hz ProMotion & Frame Generation:** Smooth high-refresh-rate gameplay on ProMotion iPhones and iPads, with clean 60Hz fallback on standard displays.
- **Adaptive BC1–BC7 Texture Support:** Uses native hardware BC1–BC7 decompression on Apple GPU Family 7+ (`A14` and newer) and automatically falls back to optimized software BC1–BC7 decoding on `A13` devices.
- **Full-Screen & Ultrawide Support:** Edge-to-edge display adaptation across notch, Dynamic Island, and iPad aspect ratios.
- **Thermal Protection & Watchdog Recovery:** Continuous iOS thermal state monitoring (`NSProcessInfoThermalState`), graceful foreground/background Metal pause/resume, and automatic swap-chain recovery.

### Controllers, DualSense Haptics & Per-Character Lightbar
- **Universal Input Support:** Play with **Touch Controls**, **DualSense**, **DualShock 4 (DS4)**, **Xbox Wireless**, **MFi**, **Generic Bluetooth/USB Controllers** (with a built-in interactive button remapper), or **Keyboard & Mouse**.
- **Engine-State-Driven DualSense Haptics & Adaptive Triggers:**
  - Triggered strictly by real in-game character states and animations — never on unused face buttons, menus, or NPC conversations.
  - **Progressive Charge & Kinetic Resistance:** Gradual Spin Dash charge rumble and progressive **Silver Psychokinesis `R2` adaptive trigger resistance** that scales dynamically with captured objects and Action Gauge consumption.
  - **Dedicated Vibration ON/OFF Toggle:** Instant controller vibration toggle directly inside the in-game Input Options menu.
- **Per-Character Lightbar Sync (1P & 2P Independent):** Reads the active character directly from the in-game life-counter HUD — never hijacked by nearby buddy NPCs — updating DualSense / DS4 LED colors accurately for **Sonic** (Cobalt Blue), **Shadow** (Vivid Crimson), **Silver** (Cyan), **Tails** (Yellow), **Knuckles** (Red), **Blaze** (Purple), **Rouge** (Pink), **Omega** (Orange), and **Amy** (Rose), independently for Player 1 and Player 2 in split-screen!

### Action-Gauge Touch Controls & Localized Quick-HUD (Gear Menu)
- **Ultra-Low-Latency Direct Multi-Touch Overlay:** Direct `UITouch` handling with zero `UIButton` lag, smooth ABXY thumb-sliding, dynamic Sonic / Shadow / Silver theming, configurable opacity, tactile feedback, and auto-fade timer (`4s` / `8s` / `Off`).
- **Always-Accessible Auto-Fading Gear Button:** Even when physical controllers are connected and the virtual sticks hide cleanly, the Gear icon remains accessible (auto-fading after inactivity and waking on tap) so you can toggle TV Mode, 2P, or Diagnostics anytime.
- **15-Language System Auto-Localization:** Every Quick-HUD control, Gear option, controller mapper prompt, diagnostic toast, and Companion 2P interface automatically matches your iOS system language (`en`, `it`, `ja`, `de`, `fr`, `es`, `pt`, `zh-Hans`, `zh-Hant`, `ko`, `ru`, `nl`, `pl`, `tr`, `ar`), alongside the 6 in-game text languages.

### TV Mode (AirPlay / USB-C HDMI) + OLED Blackout
- **Dedicated External Display Mode:** Mirrors gameplay cleanly to your TV via AirPlay or USB-C/HDMI while keeping your iPhone/iPad as a dedicated controller or control surface.
- **Virtual ↔ Physical Controller Switch:** Switch between virtual touch P1 and physical P1/P2 controllers directly inside the TV Mode Gear bar.
- **4-Second OLED Battery-Saving Blackout:** When using physical controllers in TV Mode, the iPhone screen fades smoothly to pure black after 4 seconds to save OLED battery — tap anywhere to wake the Gear controls, and if a physical controller disconnects, control automatically returns to the virtual pad.

### Local 2-Player Multiplayer & Zero-Install Companion Web Pad
- **2-Player Bluetooth Support:** Connect two physical controllers for local Tag/Battle split-screen with automatic P1/P2 assignment and independent LED colors.
- **Built-in LAN Companion Web Controller:** Tap the **2P** icon in the Quick-HUD to spin up a 100% local Wi-Fi/Hotspot server (`Network.framework`) with an on-screen QR code — a second player can scan it on any phone or tablet browser and join instantly with zero app install.

### 3D Spatial Audio, Zero-Copy XISO, DLC, Mods & 10-Second Diagnostic `LOG`
- **iOS 3D Spatial Audio & Cutscenes:** Native 3D Audio DSP, static FFmpeg XMA/audio decoding, hardware-assisted VideoToolbox cutscene playback, and seamless `AVAudioSession` call/Bluetooth route recovery.
- **Direct Streaming `.xiso` / `.iso` Loader:** Select your 6+ GB Xbox 360 disc image directly inside the iOS Files launcher — the custom `pread()` streaming reader uses under 4 MB of RAM with zero PC extraction required.
- **Separate Official DLC & ChaosLoaderiOS Mod Support:** Import all 7 official Xbox 360 DLC packages separately in the launcher. Install and organize mods externally with [**ChaosLoaderiOS**](https://github.com/hiperema95-ctrl/ChaosLoaderiOS) into `On My iPhone -> KronosiOS -> MarathonRecomp/mods/` — KronosiOS automatically reads ChaosLoaderiOS profiles (`mods/.modloader/profiles/Default.json`, `ModsConfig.toml`), `mod.ini`, and loose mod folders on boot with case-insensitive iOS APFS path resolution (no built-in mod manager UI required).
- **10-Second Compact Diagnostic `LOG` + Native iOS Share Sheet:** Tap **`LOG`** in the Quick-HUD bar to monitor Video/Metal/FPS, Audio, Controllers/Haptics, and Thermal/RAM anomalies for 10 seconds (or tap again to stop early). KronosiOS saves a deduplicated ultra-compact snapshot (`<= 12 KB`) and automatically opens the native iOS Share Sheet (`Save to Files`, `AirDrop`, `Messages`, etc.) for effortless bug reporting.

---

## iOS & Metal Mod Optimization Playbook (AI-Ready Resource)

The low-level Apple Silicon and Metal optimization techniques engineered while building **KronosiOS** for heavy, high-poly community mods have been documented in a standalone, universal open-source playbook designed for any iOS/iPadOS console static recompilation project:

- **Repository:** [https://github.com/hiperema95-ctrl/ios-metal-recomp-playbook](https://github.com/hiperema95-ctrl/ios-metal-recomp-playbook)

**What the playbook covers:**
- **Vanilla Freeze architecture:** strict runtime isolation so mod optimizations never affect Vanilla gameplay.
- **Full-Session Flight Recorder profiling:** crash-safe 1Hz diagnostics, true `realCpu` (`tot - wf - acq - pace`), and `usPerKTri` silent GPU clock-down detection.
- **Pre-Metal Frustum & Distance Culling:** zero-hardcoded-address shader matrix auto-calibration and tight Index-Buffer AABBs (with skinned-mesh exclusion).
- **Zero-Flash Dynamic Scaling:** locked gameplay swapchain (`CAMetalLayer.drawableSize`), `MTLFXSpatialScaler` `inputContentWidth`/`inputContentHeight` scaling, and loading-screen-only output caps.
- **Apple Silicon Thermals, Multi-FPS Budgets & `FG2x` Recovery:** proactive anti-cook scaling and seamless Frame Generation auto-resume.
- **iOS Platform Fixes & UX:** unconditional post-call `AVAudioSession` recovery and Dynamic vs. Custom Advanced Mod controls.

> **For AI Coding Agents:** Developers can feed the single-file context bundle [`llms-full.txt`](https://raw.githubusercontent.com/hiperema95-ctrl/ios-metal-recomp-playbook/main/llms-full.txt) directly into **Gemini**, **Google AI Studio**, **Claude**, **Cursor**, or **Antigravity** to apply these architectures and avoid known dead-ends on future iOS/Metal ports.

---

## Device Compatibility

**Minimum OS Requirement:** **iOS 17.0 / iPadOS 17.0 or later** (`arm64` physical devices).

| SoC Family | Supported Devices | Metal 3 | MetalFX | BC1–BC7 Textures | Max Refresh Rate | Notes |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **A18 / A18 Pro** | iPhone 16, 16 Plus, 16 Pro, 16 Pro Max, 16e | Full | Hardware | Hardware (GPU7+) | 60Hz / **120Hz ProMotion** | Peak performance, USB-C TV Mode, full FrameGen |
| **A17 Pro** | iPhone 15 Pro, 15 Pro Max, iPad mini (A17 Pro) | Full | Hardware | Hardware (GPU7+) | 60Hz / **120Hz ProMotion** | Peak performance, USB-C DisplayPort TV Mode |
| **A16 Bionic** | iPhone 14 Pro, 14 Pro Max, iPhone 15, 15 Plus, iPad (A16) | Full | Hardware | Hardware (GPU7+) | 60Hz / **120Hz ProMotion** | Recommended experience with MetalFX |
| **A15 Bionic** | iPhone 13 / mini / Pro / Pro Max, iPhone 14 / Plus, iPhone SE (3rd gen), iPad mini (6th gen) | Full | Hardware | Hardware (GPU7+) | 60Hz / **120Hz ProMotion** | Smooth gameplay, HW BC1–BC7 + MetalFX |
| **A14 Bionic** | iPhone 12 / mini / Pro / Pro Max, iPad Air (4th gen), iPad (10th gen) | Full | Hardware | Hardware (GPU7+) | 60Hz | Full Metal 3 + MetalFX + HW BC1–BC7 |
| **A13 Bionic** | iPhone 11 / 11 Pro / 11 Pro Max, iPhone SE (2nd gen), iPad (9th gen) | Full | — | Software Fallback | 60Hz | Automatic SW BC1–BC7 decoder; 720p recommended |
| **Apple M1 / M2 / M3 / M4** | iPad Pro (M1–M4), iPad Air (M1–M3) | Full | Hardware | Hardware (GPU7+) | 60Hz / **120Hz ProMotion** | Desktop-class throughput & USB-C 4K TV Mode |

> **Unsupported Devices:** Devices running iOS/iPadOS 16 or earlier, 32-bit hardware, or A12-and-older devices with `< 4 GB` RAM are not supported and may be terminated by iOS Jetsam memory limits.

---

## Repositories, Open-Source Libraries & Apple Frameworks

KronosiOS is built strictly on open-source software and native Apple iOS system frameworks — **zero third-party cloud APIs, analytics SDKs, ad networks, or external telemetry services are used anywhere in the app.**

### Upstream Repositories & Open-Source Dependencies
| Project / Library | Role in KronosiOS | License |
| :--- | :--- | :--- |
| [**sonicnext-dev/MarathonRecomp**](https://github.com/sonicnext-dev/MarathonRecomp.git) | Core *Sonic '06* Xbox 360 static recompilation runtime (pinned `048de7b788f575286277352c7c51b337dc24a68c` / v1.0.0) | GPL-3.0 |
| **XenonRecomp** & **XenosRecomp** | Upstream PowerPC (Xenon) & GPU (Xenos) static recompilation toolchain | Open Source (Upstream) |
| **Plume** | Metal 3 Rendering Hardware Interface (RHI) & shader translation layer | Open Source (Upstream) |
| **SDL3** | Cross-platform windowing, event loop, and audio/input integration | zlib |
| **FFmpeg** (`arm64` static iOS build) | Native XMA audio & video stream decoding | LGPL-2.1 |
| **FreeType** | Font rasterization for UI & launcher | FTL / GPL-2.0 |
| **Dear ImGui** | In-game overlay, options menus, and installer UI | MIT |
| **zstd** & **xxHash** | Fast asset decompression and content hashing | BSD-3 / BSD-2 |
| **toml++** & **stb** | Configuration parsing and lightweight image/media helpers | MIT / Public Domain |
| **DXC** (Host Build Tool) | Build-time DXIL shader compilation during GitHub Actions CI | LLVM / NCSA |
| [**hiperema95-ctrl/edgyios**](https://github.com/hiperema95-ctrl/edgyios) | Clean-room iOS overlay & GitHub Actions build architecture inspiration | Open Source |

### Native Apple iOS Frameworks Used (100% On-Device)
- **Graphics & Display:** `Metal`, `MetalFX` (weak-linked), `QuartzCore`, `CoreGraphics`, `CoreImage`, `ImageIO`, `IOSurface`, `VideoToolbox`, `CoreMedia`, `CoreVideo`
- **Controllers & Haptics:** `GameController`, `CoreHaptics`
- **Audio:** `AVFoundation`, `AudioToolbox`
- **UI, Storage & Local Networking:** `UIKit`, `Foundation`, `CoreFoundation`, `UniformTypeIdentifiers`, `Network` (strictly local LAN for 2P Companion Web Pad), `Security`

---

## Building the `.ipa` on GitHub Actions (No Mac Required)

1. **Fork or push** this repository to GitHub (Public repositories are safe — `.gitignore` and an automated CI audit step block any protected Xbox 360 binaries from ever being committed).
2. Extract the **3 required build inputs** from **your own legally owned** Xbox 360 copy of *Sonic the Hedgehog (2006)*:
   - `default.xex` (disc root)
   - `shader.arc` (`/xenon/archives/shader.arc`)
   - `shader_lt.arc` (`/xenon/archives/shader_lt.arc`)
3. Go to **GitHub → Settings → Secrets and variables → Actions → New repository secret**:
   - Create **`GAME_FILES_ARCHIVE_URL`** pointing to a private direct-download `.zip` containing `default.xex`, `shader.arc`, and `shader_lt.arc`.
   - **Using Google Drive?** Set sharing to *"Anyone with the link (Viewer)"* and use:
     `https://drive.usercontent.google.com/download?id=YOUR_FILE_ID&export=download&confirm=t`
     *(The workflow also automatically normalizes standard `https://drive.google.com/file/d/YOUR_FILE_ID/view?usp=sharing` links.)*
   - *(Alternatively, configure the 3 separate secrets: `DEFAULT_XEX_URL`, `SHADER_ARC_URL`, and `SHADER_LT_ARC_URL`.)*
4. Open **Actions → Build KronosiOS v1.0.0 iOS IPA → Run workflow**.
5. Download the build artifact **`KronosiOS-v1.0.0-iOS-arm64.ipa`** and install it on your iPhone or iPad using **Feather**, **LiveContainer**, **SideStore**, or **AltStore**.

---

## Installing Game Data on iPhone / iPad

1. Launch **KronosiOS** on your iPhone or iPad (iOS / iPadOS 17.0+).
2. **Base Game (Direct `.xiso` / `.iso`):** In the initial launcher step, pick your **`.xiso` / `.iso`** image directly from the iOS Files app (or place it in `On My iPhone -> KronosiOS -> MarathonRecomp/` for instant zero-copy detection).
3. **DLC (Separate Import):** In the **Select DLC** launcher step, add your legally owned Xbox 360 STFS/XContent DLC packages or extracted DLC folders (*Very Hard* Sonic/Shadow/Silver, *Team Attack Amigo*, *Mission Packs*).
4. **Mods (via ChaosLoaderiOS):** Install, toggle, and prioritize mods externally using [**ChaosLoaderiOS**](https://github.com/hiperema95-ctrl/ChaosLoaderiOS) targeting `Files -> On My iPhone -> KronosiOS -> MarathonRecomp/mods/` (or drop mod folders directly into `mods/`). KronosiOS loads enabled mods automatically on launch.

---

## Legal & Copyright Disclaimer

**KronosiOS** is an **unofficial, non-commercial fan project** created strictly for technical preservation and educational purposes. It is **not affiliated with, endorsed by, or authorized by SEGA Corporation, Sonic Team, Microsoft Corporation, or Apple Inc.**

All trademarks, service marks, game titles, characters, music, and assets — including *Sonic the Hedgehog* — are the exclusive property of **SEGA Corporation** and their respective owners. No copyrighted game binaries, archives, shaders, or assets are distributed in this repository.

Please read **[LEGAL.md](LEGAL.md)** in full before building, distributing, or contributing.
