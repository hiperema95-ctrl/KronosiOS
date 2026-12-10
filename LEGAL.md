# Legal, Copyright, Licensing & Privacy Notice — KronosiOS

**Last Updated:** 2026  
**Project:** KronosiOS (Clean-Room iOS & iPadOS Port Overlay for `sonicnext-dev/MarathonRecomp` v1.0.0)

---

## 1. Unofficial Non-Commercial Fan Project & Trademark Disclaimer

**KronosiOS** is an independent, **unofficial, non-commercial open-source fan project** developed solely for software preservation, interoperability, and educational research.

- KronosiOS is **NOT affiliated with, endorsed by, sponsored by, licensed by, or authorized by SEGA Corporation, Sonic Team, Microsoft Corporation, or Apple Inc.**
- **SEGA**, **Sonic Team**, **Sonic the Hedgehog**, **Shadow the Hedgehog**, **Silver the Hedgehog**, and all related characters, logos, artwork, audio, story elements, and game assets are registered trademarks and/or copyrighted intellectual property of **SEGA Corporation**. **All rights reserved to SEGA Corporation.**
- **Xbox** and **Xbox 360** are registered trademarks of **Microsoft Corporation**.
- **iOS**, **iPadOS**, **iPhone**, **iPad**, **Metal**, **MetalFX**, **ProMotion**, and **AirPlay** are registered trademarks of **Apple Inc.**
- All other product names, controller names, and trademarks mentioned in documentation or source code remain the property of their respective owners and are used strictly for descriptive compatibility identification (nominative fair use).

No revenue, commercial licensing, paid distribution, donations-for-ROMs, or monetization of any SEGA intellectual property is permitted in connection with this project.

---

## 2. Zero Copyrighted Assets Policy

This repository contains **exclusively** original clean-room iOS/iPadOS platform integration code, CMake build recipes, GitHub Actions CI scripts, and documentation.

**This repository DOES NOT contain, host, link to, or distribute:**
- Original Xbox 360 executables (`default.xex`) or original Xbox executables (`default.xbe`)
- Game shader archives (`shader.arc`, `shader_lt.arc`) or compiled proprietary shader blobs
- Game disc images (`.iso`, `.xiso`), game archives (`.arc`), textures, 3D models, animations, scripts, audio/XMA streams, music, cutscenes, or voice data
- Official Xbox 360 downloadable content (DLC) packages or STFS/XContent containers
- Proprietary console firmware, BIOS files, SDKs, or cryptographic keys
- Any copyrighted intellectual property belonging to **SEGA Corporation**, **Sonic Team**, or **Microsoft Corporation**

---

## 3. User Ownership Requirement & Clean-Room Static Recompilation

To compile or run **KronosiOS**, you **must** supply game files extracted exclusively from **your own legally acquired retail copy** of *Sonic the Hedgehog (2006)* for Xbox 360.

- **Clean-Room Interoperability:** This repository provides only platform adaptation layers (Metal 3 rendering integration, iOS touch/gamepad input, audio/video bridging, and build tooling) enabling user-supplied statically recompiled binaries to run on Apple `arm64` hardware.
- **Ephemeral CI Build Isolation:** When compiling via GitHub Actions:
  1. User-supplied build inputs (`default.xex`, `shader.arc`, `shader_lt.arc`) are downloaded transiently inside an isolated, ephemeral CI runner VM via private user-configured GitHub Secrets.
  2. Temporary copyrighted game inputs are securely removed prior to packaging the output `.ipa`.
  3. `.gitignore` and an automated CI copyright-audit step fail the build immediately if any protected game binary or archive is ever detected inside the tracked repository tree.
- **No Redistribution of Compiled Game Binaries:** Do **not** publicly redistribute compiled `.ipa` packages containing statically recompiled code or proprietary shaders derived from your personal copy of the game. Built artifacts are strictly for personal, non-commercial use by the lawful owner of the original software.

---

## 4. Open-Source License & Upstream Attributions

The original iOS integration code in this repository is made available under the **GNU General Public License v3.0 (GPL-3.0)** to remain fully compatible with upstream `MarathonRecomp`. When linked with upstream GPL-3.0 components, the resulting combined work is governed by the terms of the **GPL-3.0**.

### Upstream Repositories & Third-Party Open-Source Libraries
| Component | Upstream Source | License |
| :--- | :--- | :--- |
| **MarathonRecomp** | `sonicnext-dev/MarathonRecomp` (v1.0.0 / `048de7b788f575286277352c7c51b337dc24a68c`) | GPL-3.0 |
| **XenonRecomp / XenosRecomp** | Upstream Xenon PPC & Xenos GPU static recompilers | Upstream Open Source |
| **Plume** | Metal 3 RHI translation layer (upstream submodule) | Upstream Open Source |
| **SDL3** | Simple DirectMedia Layer 3 | zlib License |
| **FFmpeg** | Static `arm64` iOS audio/video decoding libraries (`libavcodec`, `libavformat`, `libavutil`, `libswresample`) | LGPL-2.1 (no GPL-incompatible non-free flags) |
| **FreeType** | FreeType font rendering library | FreeType License (FTL) / GPL-2.0 |
| **Dear ImGui** | Immediate-mode graphical user interface | MIT License |
| **zstd** | Zstandard lossless compression | BSD-3-Clause / GPL-2.0 |
| **xxHash** | Extremely fast non-cryptographic hashing | BSD-2-Clause |
| **toml++** | C++ TOML configuration parser | MIT License |
| **stb** | Single-file public domain / MIT helper libraries | MIT / Public Domain |
| **DirectXShaderCompiler (DXC)** | Host build-time shader compiler (CI only, not shipped in `.ipa`) | University of Illinois / NCSA (LLVM) |
| **edgyios (Inspiration)** | `hiperema95-ctrl/edgyios` — clean-room iOS overlay build workflow inspiration | Open Source |

All third-party libraries remain the property of their respective authors and are governed by their individual licenses.

---

## 5. Native Apple Frameworks & Zero-Telemetry Privacy Disclosure

KronosiOS links exclusively against standard, public Apple iOS/iPadOS system frameworks (`Foundation`, `UIKit`, `Metal`, `MetalFX`, `QuartzCore`, `CoreGraphics`, `CoreImage`, `ImageIO`, `IOSurface`, `CoreHaptics`, `GameController`, `AVFoundation`, `AudioToolbox`, `CoreMedia`, `CoreVideo`, `VideoToolbox`, `UniformTypeIdentifiers`, `Network`, `CoreFoundation`, `Security`).

- **Zero Telemetry & Zero Analytics:** KronosiOS contains **no** third-party analytics SDKs, crash-reporting servers, advertising frameworks, tracking identifiers, or background telemetry.
- **100% Local Networking:** The built-in Player 2 Companion Web Controller binds strictly to the device's local Wi-Fi / Personal Hotspot interface via Apple `Network.framework` and transmits zero data over the public internet.
- **User-Initiated Diagnostics Only:** The Quick-HUD `LOG` diagnostic recorder captures a compact technical snapshot (`<= 12 KB`) locally in the app's sandbox (`Documents/MarathonRecomp/Logs/`) and only leaves the device if and where the user explicitly shares it via the native iOS Share Sheet (`UIActivityViewController`).

---

## 6. Disclaimer of Warranty & Limitation of Liability

THIS SOFTWARE AND DOCUMENTATION ARE PROVIDED **"AS IS"**, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR CONTRIBUTORS BE LIABLE FOR ANY CLAIM, DAMAGES, OR OTHER LIABILITY ARISING FROM THE USE OF THIS SOFTWARE.

---

## 7. Intellectual Property & Rights-Holder Notice (DMCA Compliance)

We fully respect the intellectual property rights of **SEGA Corporation**, **Microsoft Corporation**, **Apple Inc.**, and all third-party creators. Although this repository is audited to contain zero copyrighted game assets, if you are a rights holder or authorized representative and believe any file in this repository inadvertently infringes your copyright or trademark rights, please open a repository issue or contact the repository maintainer directly with identification of the specific material. Valid requests will be reviewed and addressed promptly in good faith.
