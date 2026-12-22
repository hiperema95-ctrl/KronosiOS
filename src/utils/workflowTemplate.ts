/**
 * Generates the No-Mac GitHub Actions workflow (.github/workflows/build-ios-ipa.yml),
 * the clean-room patcher (scripts/apply_ios_port.sh), .gitignore copyright guard,
 * README.md, and LEGAL.md for sonicnext-dev/MarathonRecomp v1.0.0 on iOS.
 */

export interface WorkflowTemplateParams {
  upstreamRepoUrl: string;
  upstreamRef: string;
  appName: string;
  bundleId: string;
  appVersion: string;
  deploymentTarget: '17.0' | '17.4' | '18.0';
  rendererBackend: 'metal3-native' | 'moltenvk-metal3';
  secretMode: 'single-archive' | 'individual-secrets';
  buildConfiguration: 'Release' | 'RelWithDebInfo';
  targetInstaller: 'both' | 'feather' | 'livecontainer';
  enable120HzProMotion: boolean;
  enableIncreasedMemoryLimit: boolean;
  enableVirtualGamepad: boolean;
  enableDirectXisoImport: boolean;
}

export function generateGitignore(): string {
  return `# Node / Web Studio
node_modules/
build/
dist/
coverage/
.DS_Store
*.log
.env*
!.env.example

# Copyright & Binary Protection (Public Repo Safety Guard)
# NEVER commit copyrighted Xbox 360 / SEGA / Sonic Team files!
*.xex
*.xbe
*.iso
*.xiso
*.arc
*.xcp
*.stfs
*.ipa
*.app/
*.dSYM/
default.xex
default.xbe
shader.arc
shader_lt.arc
private/
**/private/*
!**/private/.gitkeep

# Local build & upstream working directories
MarathonRecomp-Upstream/
build-host/
build-ios/
ios-deps/
out/
`;
}

export function generateBuildWorkflowYaml(p: WorkflowTemplateParams): string {
  const driveHelper = `          download_ephemeral() {
            local RAW_URL="$1"
            local OUT_FILE="$2"
            local DL_URL="\${RAW_URL}"
            # Converte automaticamente link Google Drive (/file/d/ID/view o uc?id=ID) in link diretto con confirm=t
            if echo "\${RAW_URL}" | grep -qE "drive\\.google\\.com|drive\\.usercontent\\.google\\.com"; then
              local GID=""
              GID="\$(echo "\${RAW_URL}" | sed -nE 's#.*drive\\.google\\.com/file/d/([a-zA-Z0-9_-]+).*#\\1#p')"
              if [ -z "\${GID}" ]; then
                GID="\$(echo "\${RAW_URL}" | sed -nE 's#.*[?&]id=([a-zA-Z0-9_-]+).*#\\1#p')"
              fi
              if [ -n "\${GID}" ]; then
                DL_URL="https://drive.usercontent.google.com/download?id=\${GID}&export=download&confirm=t"
                echo "==> Rilevato link Google Drive: normalizzato a download diretto (confirm=t)."
              fi
            fi
            curl -fSL --retry 4 --retry-delay 3 --connect-timeout 20 --max-time 240 -A "Mozilla/5.0" "\${DL_URL}" -o "\${OUT_FILE}"
            if file "\${OUT_FILE}" | grep -qi "HTML"; then
              echo "::error::Il link ha restituito una pagina HTML invece del file! Su Google Drive imposta Condividi -> 'Chiunque abbia il link' (Visualizzatore)."
              exit 1
            fi
          }`;

  const secretSection =
    p.secretMode === 'single-archive'
      ? `        env:
          SECRET_ARCHIVE_URL: \${{ secrets.GAME_FILES_ARCHIVE_URL }}
          SECRET_XEX_URL: \${{ secrets.DEFAULT_XEX_URL }}
          SECRET_SHADER_URL: \${{ secrets.SHADER_ARC_URL }}
          SECRET_SHADER_LT_URL: \${{ secrets.SHADER_LT_ARC_URL }}
          SECRET_LEGACY_XBE_URL: \${{ secrets.DEFAULT_XBE_URL }}
        run: |
${driveHelper}
          PRIVATE_DIR="\${GITHUB_WORKSPACE}/MarathonRecomp-Upstream/MarathonRecompLib/private"
          mkdir -p "\${PRIVATE_DIR}"
          TMP_DL="\${RUNNER_TEMP}/ephemeral-game-inputs"
          mkdir -p "\${TMP_DL}"

          if [ -n "\${SECRET_ARCHIVE_URL}" ]; then
            echo "==> Download effimero archivio privato da GitHub Secret GAME_FILES_ARCHIVE_URL..."
            download_ephemeral "\${SECRET_ARCHIVE_URL}" "\${TMP_DL}/inputs.archive"
            if file "\${TMP_DL}/inputs.archive" | grep -qi "zip"; then
              unzip -o "\${TMP_DL}/inputs.archive" -d "\${TMP_DL}/extracted"
            elif file "\${TMP_DL}/inputs.archive" | grep -qiE "tar|gzip|xz|bzip2"; then
              mkdir -p "\${TMP_DL}/extracted"
              tar -xf "\${TMP_DL}/inputs.archive" -C "\${TMP_DL}/extracted"
            else
              echo "::error::Archivio non riconosciuto. Carica un .zip o .tar.gz contenente default.xex, shader.arc e shader_lt.arc."
              exit 1
            fi
            for REQ in default.xex shader.arc shader_lt.arc; do
              FOUND="\$(find "\${TMP_DL}/extracted" -iname "\${REQ}" -type f | head -n 1)"
              if [ -z "\${FOUND}" ]; then
                echo "::error::File richiesto \${REQ} mancante nell'archivio privato!"
                exit 1
              fi
              cp "\${FOUND}" "\${PRIVATE_DIR}/\${REQ}"
            done
            rm -rf "\${TMP_DL}"
          elif [ -n "\${SECRET_XEX_URL}" ] && [ -n "\${SECRET_SHADER_URL}" ] && [ -n "\${SECRET_SHADER_LT_URL}" ]; then
            echo "==> Download effimero da singoli GitHub Secrets (DEFAULT_XEX_URL, SHADER_ARC_URL, SHADER_LT_ARC_URL)..."
            download_ephemeral "\${SECRET_XEX_URL}" "\${PRIVATE_DIR}/default.xex"
            download_ephemeral "\${SECRET_SHADER_URL}" "\${PRIVATE_DIR}/shader.arc"
            download_ephemeral "\${SECRET_SHADER_LT_URL}" "\${PRIVATE_DIR}/shader_lt.arc"
          else
            if [ -n "\${SECRET_LEGACY_XBE_URL}" ]; then
              echo "::warning::Rilevato DEFAULT_XBE_URL (formato OG Xbox usato in edgyios). MarathonRecomp (Xbox 360) richiede default.xex + shader.arc + shader_lt.arc!"
            fi
            echo "::error::Configura il GitHub Secret GAME_FILES_ARCHIVE_URL (zip con default.xex, shader.arc, shader_lt.arc) oppure i 3 secret individuali!"
            exit 1
          fi
          ls -lh "\${PRIVATE_DIR}/default.xex" "\${PRIVATE_DIR}/shader.arc" "\${PRIVATE_DIR}/shader_lt.arc"`
      : `        env:
          SECRET_XEX_URL: \${{ secrets.DEFAULT_XEX_URL }}
          SECRET_SHADER_URL: \${{ secrets.SHADER_ARC_URL }}
          SECRET_SHADER_LT_URL: \${{ secrets.SHADER_LT_ARC_URL }}
          SECRET_ARCHIVE_URL: \${{ secrets.GAME_FILES_ARCHIVE_URL }}
          SECRET_LEGACY_XBE_URL: \${{ secrets.DEFAULT_XBE_URL }}
        run: |
${driveHelper}
          PRIVATE_DIR="\${GITHUB_WORKSPACE}/MarathonRecomp-Upstream/MarathonRecompLib/private"
          mkdir -p "\${PRIVATE_DIR}"

          if [ -n "\${SECRET_XEX_URL}" ] && [ -n "\${SECRET_SHADER_URL}" ] && [ -n "\${SECRET_SHADER_LT_URL}" ]; then
            echo "==> Download effimero da GitHub Secrets (DEFAULT_XEX_URL, SHADER_ARC_URL, SHADER_LT_ARC_URL)..."
            download_ephemeral "\${SECRET_XEX_URL}" "\${PRIVATE_DIR}/default.xex"
            download_ephemeral "\${SECRET_SHADER_URL}" "\${PRIVATE_DIR}/shader.arc"
            download_ephemeral "\${SECRET_SHADER_LT_URL}" "\${PRIVATE_DIR}/shader_lt.arc"
          elif [ -n "\${SECRET_ARCHIVE_URL}" ]; then
            echo "==> Fallback su GAME_FILES_ARCHIVE_URL..."
            TMP_DL="\${RUNNER_TEMP}/ephemeral-game-inputs"
            mkdir -p "\${TMP_DL}/extracted"
            download_ephemeral "\${SECRET_ARCHIVE_URL}" "\${TMP_DL}/inputs.zip"
            unzip -o "\${TMP_DL}/inputs.zip" -d "\${TMP_DL}/extracted"
            for REQ in default.xex shader.arc shader_lt.arc; do
              FOUND="\$(find "\${TMP_DL}/extracted" -iname "\${REQ}" -type f | head -n 1)"
              cp "\${FOUND}" "\${PRIVATE_DIR}/\${REQ}"
            done
            rm -rf "\${TMP_DL}"
          else
            if [ -n "\${SECRET_LEGACY_XBE_URL}" ]; then
              echo "::warning::DEFAULT_XBE_URL è per Xbox Originale (edgyios). MarathonRecomp (Xbox 360) richiede DEFAULT_XEX_URL + SHADER_ARC_URL + SHADER_LT_ARC_URL."
            fi
            echo "::error::Imposta i GitHub Secrets DEFAULT_XEX_URL, SHADER_ARC_URL e SHADER_LT_ARC_URL (nessun file binario viene salvato nel repo pubblico)."
            exit 1
          fi
          ls -lh "\${PRIVATE_DIR}/default.xex" "\${PRIVATE_DIR}/shader.arc" "\${PRIVATE_DIR}/shader_lt.arc"`;

  const moltenVkStep =
    p.rendererBackend === 'moltenvk-metal3'
      ? `
          # Scarica MoltenVK statico iOS arm64 (modalità MoltenVK)
          mkdir -p "\${GITHUB_WORKSPACE}/ios-deps/moltenvk"
          curl -fSL "https://github.com/KhronosGroup/MoltenVK/releases/download/v1.2.11/MoltenVK-ios.tar" -o /tmp/MoltenVK-ios.tar
          tar -xf /tmp/MoltenVK-ios.tar -C "\${GITHUB_WORKSPACE}/ios-deps/moltenvk"`
      : `
          # Native Metal 3 backend tramite Plume (nessun layer MoltenVK necessario)`;

  return `name: Build ${p.appName} v${p.appVersion} iOS IPA
run-name: ${p.appName} v${p.appVersion} (build #\${{ github.run_number }})

on:
  push:
    branches:
      - main
      - master
    paths:
      - "ios/**"
      - "scripts/**"
      - "cmake/**"
      - ".github/workflows/build-ios-ipa.yml"
  workflow_dispatch:
    inputs:
      runner:
        description: "macOS Runner GitHub (cambia pool se uno è in coda)"
        required: false
        default: "xcode-27"
        type: choice
        options:
          - xcode-27
          - macos-26
          - macos-15
          - macos-latest
          - macos-15-intel
          - macos-26-intel
      build_configuration:
        description: "CMake build configuration"
        required: false
        default: "${p.buildConfiguration}"
        type: choice
        options:
          - Release
          - RelWithDebInfo
      upstream_ref:
        description: "Commit SHA, branch o tag di sonicnext-dev/MarathonRecomp"
        required: false
        default: "${p.upstreamRef}"
        type: string
      clean_cache:
        description: "Forza rebuild pulito senza usare cache (FreeType/FFmpeg/HostTools/ccache)"
        required: false
        default: false
        type: boolean

concurrency:
  group: \${{ github.workflow }}-\${{ github.ref }}
  cancel-in-progress: true

env:
  IOS_DEPLOYMENT_TARGET: "${p.deploymentTarget}"
  FREETYPE_VERSION: "2.13.3"
  FFMPEG_VERSION: "7.1"
  APP_DISPLAY_NAME: "${p.appName}"
  APP_BUNDLE_ID: "${p.bundleId}"
  APP_VERSION: "${p.appVersion}"
  HOMEBREW_NO_AUTO_UPDATE: "1"
  HOMEBREW_NO_INSTALL_CLEANUP: "1"
  HOMEBREW_NO_ENV_HINTS: "1"
  HOMEBREW_NO_INSTALLED_DEPENDENTS_CHECK: "1"
  CCACHE_DIR: \${{ github.workspace }}/.ccache
  CCACHE_MAXSIZE: "2G"
  CCACHE_COMPRESS: "1"
  CCACHE_COMPRESSLEVEL: "6"
  CCACHE_SLOPPINESS: "pch_defines,time_macros,include_file_mtime"

jobs:
  build-ios-ipa:
    name: Cross-Compile iOS arm64 (.ipa)
    runs-on: \${{ inputs.runner || 'xcode-27' }}
    timeout-minutes: 60

    steps:
      - name: 1. Checkout Clean-Room iOS Port Overlay
        uses: actions/checkout@v4
        with:
          path: ios-port

      - name: 2. Audit Sicurezza Repo Pubblico (Zero Copyrighted Binaries)
        run: |
          echo "==> Verifica assenza di binari Xbox 360 / SEGA nel repository pubblico..."
          FORBIDDEN="$(find ios-port -maxdepth 5 \\( -iname '*.xex' -o -iname '*.xbe' -o -iname '*.iso' -o -iname '*.xiso' -o -iname 'shader.arc' -o -iname 'shader_lt.arc' \\) -not -path '*/.git/*')"
          if [ -n "\${FORBIDDEN}" ]; then
            echo "::error::Trovati file binari protetti da copyright nel repository pubblico:"
            echo "\${FORBIDDEN}"
            exit 1
          fi
          echo "OK: Repository 100% pulito (zero file binari protetti)."

      - name: 3. Clone Upstream sonicnext-dev/MarathonRecomp (v1.0.0 + Submodules)
        id: upstream
        run: |
          REF="\${{ inputs.upstream_ref || '${p.upstreamRef}' }}"
          CLONED=0
          for ATTEMPT in 1 2 3; do
            echo "==> Clone upstream (tentativo \${ATTEMPT}/3, ref=\${REF})..."
            rm -rf MarathonRecomp-Upstream
            if git init MarathonRecomp-Upstream && \\
               git -C MarathonRecomp-Upstream remote add origin "${p.upstreamRepoUrl}" && \\
               git -C MarathonRecomp-Upstream fetch --depth 1 origin "\${REF}" && \\
               git -C MarathonRecomp-Upstream checkout --detach FETCH_HEAD && \\
               git -C MarathonRecomp-Upstream config submodule.thirdparty/vcpkg.update none && \\
               git -C MarathonRecomp-Upstream submodule sync --recursive && \\
               (git -C MarathonRecomp-Upstream submodule update --init --recursive --depth 1 || \\
                git -C MarathonRecomp-Upstream submodule update --init --recursive --force); then
              if [ ! -f MarathonRecomp-Upstream/tools/XenonRecomp/CMakeLists.txt ] || \\
                 [ ! -f MarathonRecomp-Upstream/tools/XenonRecomp/thirdparty/fmt/CMakeLists.txt ] || \\
                 [ ! -f MarathonRecomp-Upstream/tools/XenosRecomp/CMakeLists.txt ] || \\
                 [ ! -f MarathonRecomp-Upstream/tools/XenosRecomp/thirdparty/fmt/CMakeLists.txt ]; then
                echo "WARN: tools/XenonRecomp o tools/XenosRecomp incompleti -> forzo submodule update dedicato..."
                git -C MarathonRecomp-Upstream submodule deinit -f -- tools/XenonRecomp tools/XenosRecomp || true
                rm -rf MarathonRecomp-Upstream/.git/modules/tools/XenonRecomp MarathonRecomp-Upstream/.git/modules/tools/XenosRecomp
                git -C MarathonRecomp-Upstream submodule update --init --recursive --force -- tools/XenonRecomp tools/XenosRecomp || true
              fi
              SUBMOD_OK=1
              for REQ_SUB in \\
                tools/XenonRecomp/CMakeLists.txt \\
                tools/XenonRecomp/thirdparty/fmt/CMakeLists.txt \\
                tools/XenosRecomp/CMakeLists.txt \\
                tools/XenosRecomp/XenosRecomp/air_compiler.cpp \\
                tools/XenosRecomp/thirdparty/fmt/CMakeLists.txt \\
                thirdparty/plume/CMakeLists.txt \\
                thirdparty/SDL/CMakeLists.txt \\
                thirdparty/SDL_mixer/CMakeLists.txt \\
                thirdparty/msdf-atlas-gen/CMakeLists.txt \\
                MarathonRecompResources/images/game_icon_mac.png; do
                if [ ! -f "MarathonRecomp-Upstream/\${REQ_SUB}" ]; then
                  echo "WARN: Submodule file mancante dopo clone: \${REQ_SUB}"
                  SUBMOD_OK=0
                fi
              done
              if [ "\${SUBMOD_OK}" -eq 1 ]; then
                CLONED=1
                break
              fi
            fi
            echo "WARN: git clone o submodule fallito (tentativo \${ATTEMPT}/3), riprovo tra 5s..."
            sleep 5
          done
          if [ "\${CLONED}" -ne 1 ]; then
            echo "::error::Impossibile clonare sonicnext-dev/MarathonRecomp e i suoi submodule dopo 3 tentativi."
            exit 1
          fi
          cd MarathonRecomp-Upstream
          UPSTREAM_SHA="$(git rev-parse --short=12 HEAD)"
          echo "sha=\${UPSTREAM_SHA}" >> "\${GITHUB_OUTPUT}"
          git log -1 --oneline

      - name: 4. Fetch Effimero Private Build Inputs (da GitHub Secrets, mai committati)
${secretSection}

      - name: 5. Configura Xcode & Tool Precompilati (Zero Brew, ~5s)
        id: xcode
        run: |
          # Seleziona automaticamente Xcode 27.1+ (preferendo uno che ha già la Metal Toolchain montata e funzionante!)
          BEST_27_METAL_XCODE=""
          BEST_27_METAL_VER=""
          BEST_27_XCODE=""
          BEST_27_VER=""
          BEST_ANY_XCODE=""
          BEST_ANY_VER=""
          for XAPP in /Applications/Xcode*.app; do
            [ -d "\${XAPP}/Contents/Developer" ] || continue
            DEV_DIR="\${XAPP}/Contents/Developer"
            VER="$("\${DEV_DIR}/usr/bin/xcodebuild" -version 2>/dev/null | awk 'NR==1{print $2}')"
            [ -n "\${VER}" ] || continue
            HAS_METAL=0
            if DEVELOPER_DIR="\${DEV_DIR}" xcrun -k --sdk iphoneos metal -v >/dev/null 2>&1; then
              HAS_METAL=1
            fi
            echo "    - Trovato \${XAPP} (v\${VER}, metal_ready=\${HAS_METAL})"
            IS_27_PLUS=0
            if [ "$(printf '%s\\n%s\\n' "27.1" "\${VER}" | sort -V | tail -n 1)" = "\${VER}" ]; then
              IS_27_PLUS=1
            fi
            if [ "\${IS_27_PLUS}" -eq 1 ] && [ "\${HAS_METAL}" -eq 1 ]; then
              if [ -z "\${BEST_27_METAL_VER}" ] || [ "$(printf '%s\\n%s\\n' "\${BEST_27_METAL_VER}" "\${VER}" | sort -V | tail -n 1)" = "\${VER}" ]; then
                BEST_27_METAL_VER="\${VER}"
                BEST_27_METAL_XCODE="\${DEV_DIR}"
              fi
            fi
            if [ "\${IS_27_PLUS}" -eq 1 ]; then
              if [ -z "\${BEST_27_VER}" ] || [ "$(printf '%s\\n%s\\n' "\${BEST_27_VER}" "\${VER}" | sort -V | tail -n 1)" = "\${VER}" ]; then
                BEST_27_VER="\${VER}"
                BEST_27_XCODE="\${DEV_DIR}"
              fi
            fi
            if [ -z "\${BEST_ANY_VER}" ] || [ "$(printf '%s\\n%s\\n' "\${BEST_ANY_VER}" "\${VER}" | sort -V | tail -n 1)" = "\${VER}" ]; then
              BEST_ANY_VER="\${VER}"
              BEST_ANY_XCODE="\${DEV_DIR}"
            fi
          done

          BEST_XCODE="\${BEST_27_METAL_XCODE:-\${BEST_27_XCODE:-\${BEST_ANY_XCODE}}}"
          BEST_VER="\${BEST_27_METAL_VER:-\${BEST_27_VER:-\${BEST_ANY_VER}}}"
          if [ -n "\${BEST_XCODE}" ]; then
            echo "==> Selezione Xcode sul runner: \${BEST_XCODE} (v\${BEST_VER})"
            sudo xcode-select -s "\${BEST_XCODE}"
          fi
          xcodebuild -version
          IOS_SDK_VER="$(xcrun --sdk iphoneos --show-sdk-version)"
          echo "==> Active iOS SDK: \${IOS_SDK_VER}"
          XCODE_VER="$(xcodebuild -version | head -n 1 | tr ' ' '_')"
          echo "version=\${XCODE_VER}" >> "\${GITHUB_OUTPUT}"
          echo "ios_sdk=\${IOS_SDK_VER}" >> "\${GITHUB_OUTPUT}"

          # Xcode 26+/27+ separa la Metal Toolchain in un MobileAsset .dmg: scarica, monta e svuota la cache xcrun (-k)
          if ! xcrun -k --sdk iphoneos metal -v >/dev/null 2>&1; then
            echo "==> Metal Toolchain non presente su \${XCODE_VER}: download componente MetalToolchain..."
            sudo xcodebuild -runFirstLaunch || true
            xcodebuild -downloadComponent MetalToolchain || sudo xcodebuild -downloadComponent MetalToolchain || true
            sudo xcodebuild -runFirstLaunch || true
            xcrun -k
          fi

          # Workaround bug Xcode 26/27 CI: dopo "Done downloading: Metal Toolchain", il .dmg in MobileAsset può non auto-montarsi
          if ! xcrun -k --sdk iphoneos metal -v >/dev/null 2>&1; then
            echo "==> Metal Toolchain scaricata ma non ancora montata: mount manuale .dmg MobileAsset..."
            for METAL_DMG in /System/Library/AssetsV2/com_apple_MobileAsset_MetalToolchain/*.asset/AssetData/Restore/*.dmg; do
              [ -f "\${METAL_DMG}" ] || continue
              echo "    hdiutil attach: \${METAL_DMG}"
              hdiutil attach -nobrowse -readonly "\${METAL_DMG}" || sudo hdiutil attach -nobrowse -readonly "\${METAL_DMG}" || true
            done
            xcodebuild -showComponent MetalToolchain || true
            sudo xcodebuild -runFirstLaunch || true
            xcrun -k
          fi

          # Fallback finale: export + importComponent esplicito se ancora non registrata
          if ! xcrun -k --sdk iphoneos metal -v >/dev/null 2>&1; then
            echo "==> Fallback export/import MetalToolchain..."
            rm -rf /tmp/MetalToolchainExport
            xcodebuild -downloadComponent MetalToolchain -exportPath /tmp/MetalToolchainExport || true
            EXPORTED_BUNDLE="$(find /tmp/MetalToolchainExport -maxdepth 2 -name '*.exportedBundle' 2>/dev/null | head -n 1)"
            if [ -n "\${EXPORTED_BUNDLE}" ]; then
              sudo xcodebuild -importComponent MetalToolchain -importPath "\${EXPORTED_BUNDLE}" || \\
                xcodebuild -importComponent MetalToolchain -importPath "\${EXPORTED_BUNDLE}" || true
            fi
            sudo xcodebuild -runFirstLaunch || true
            xcrun -k
          fi

          xcrun -k --sdk iphoneos metal -v

          # ZERO HOMEBREW! Homebrew ha rimosso le bottle x86_64 macOS 15/26 e compila
          # ldid/ccache/openssl/ruby da sorgente per 45-60+ minuti. Scarichiamo binari
          # ufficiali precompilati statici/universali direttamente (~5 secondi su ogni runner!).
          TOOLS_BIN="\${GITHUB_WORKSPACE}/ios-deps/tools-bin"
          mkdir -p "\${TOOLS_BIN}"
          HOST_ARCH="$(uname -m)"
          echo "==> Host arch: \${HOST_ARCH} | Installazione rapida tool precompilati (Zero Brew)..."

          if ! command -v cmake >/dev/null 2>&1; then
            echo "==> Download CMake 3.31.6 (universal macOS)..."
            curl -fSL --retry 4 --retry-delay 2 --connect-timeout 15 --max-time 120 \\
              "https://github.com/Kitware/CMake/releases/download/v3.31.6/cmake-3.31.6-macos-universal.tar.gz" \\
              -o /tmp/cmake.tar.gz
            tar -xzf /tmp/cmake.tar.gz -C "\${GITHUB_WORKSPACE}/ios-deps"
            echo "\${GITHUB_WORKSPACE}/ios-deps/cmake-3.31.6-macos-universal/CMake.app/Contents/bin" >> "\${GITHUB_PATH}"
            export PATH="\${GITHUB_WORKSPACE}/ios-deps/cmake-3.31.6-macos-universal/CMake.app/Contents/bin:\${PATH}"
            rm -f /tmp/cmake.tar.gz
          fi

          if ! command -v ninja >/dev/null 2>&1; then
            echo "==> Download Ninja 1.13.2 (universal macOS)..."
            curl -fSL --retry 4 --retry-delay 2 --connect-timeout 15 --max-time 120 \\
              "https://github.com/ninja-build/ninja/releases/download/v1.13.2/ninja-mac.zip" \\
              -o /tmp/ninja.zip
            unzip -qo /tmp/ninja.zip -d "\${TOOLS_BIN}"
            chmod +x "\${TOOLS_BIN}/ninja"
            rm -f /tmp/ninja.zip
          fi

          if ! command -v ccache >/dev/null 2>&1; then
            echo "==> Download ccache 4.14.4 (universal macOS)..."
            curl -fSL --retry 4 --retry-delay 2 --connect-timeout 15 --max-time 120 \\
              "https://github.com/ccache/ccache/releases/download/v4.14.4/ccache-4.14.4-darwin.tar.gz" \\
              -o /tmp/ccache.tar.gz
            tar -xzf /tmp/ccache.tar.gz -C /tmp
            cp /tmp/ccache-4.14.4-darwin/ccache "\${TOOLS_BIN}/ccache"
            chmod +x "\${TOOLS_BIN}/ccache"
            rm -rf /tmp/ccache.tar.gz /tmp/ccache-4.14.4-darwin
          fi

          if ! command -v ldid >/dev/null 2>&1; then
            LDID_ASSET="ldid_macosx_arm64"
            if [ "\${HOST_ARCH}" = "x86_64" ]; then
              LDID_ASSET="ldid_macosx_x86_64"
            fi
            echo "==> Download Procursus ldid (\${LDID_ASSET})..."
            curl -fSL --retry 4 --retry-delay 2 --connect-timeout 15 --max-time 120 \\
              "https://github.com/ProcursusTeam/ldid/releases/download/v2.1.5-procursus8/\${LDID_ASSET}" \\
              -o "\${TOOLS_BIN}/ldid"
            chmod +x "\${TOOLS_BIN}/ldid"
          fi

          xattr -dr com.apple.quarantine "\${TOOLS_BIN}" 2>/dev/null || true
          echo "\${TOOLS_BIN}" >> "\${GITHUB_PATH}"
          export PATH="\${TOOLS_BIN}:\${PATH}"

          echo "==> Verifica tool pronti (Zero Brew):"
          cmake --version | head -n 1
          ninja --version
          ccache --version | head -n 1
          ls -lh "\${TOOLS_BIN}"${moltenVkStep}

      - name: 6. Applica Patch Clean-Room iOS su MarathonRecomp v1.0.0
        id: apply_patch
        run: |
          chmod +x ios-port/scripts/apply_ios_port.sh
          ./ios-port/scripts/apply_ios_port.sh \\
            "\${GITHUB_WORKSPACE}/MarathonRecomp-Upstream" \\
            "\${GITHUB_WORKSPACE}/ios-port" \\
            "\${GITHUB_WORKSPACE}/ios-deps"

          # Hash deterministico dei soli host tool (upstream SHA + diff in tools/ e CMakeLists.txt)
          # Così la cache degli host tool rimane 100% valida quando modifichiamo solo ios/* o runtime C++!
          TOOLS_HASH="$({
            echo "\${{ steps.upstream.outputs.sha }}"
            echo "\${{ steps.xcode.outputs.version }}"
            git -C MarathonRecomp-Upstream diff -- tools/ CMakeLists.txt
          } | shasum -a 256 | awk '{print substr($1,1,16)}')"
          echo "tools_hash=\${TOOLS_HASH}" >> "\${GITHUB_OUTPUT}"
          echo "==> Host tools cache hash: \${TOOLS_HASH}"

      - name: 7a. Cache Host Tools nativi macOS arm64
        if: \${{ !inputs.clean_cache }}
        id: cache_host_tools
        uses: actions/cache@v4
        with:
          path: \${{ github.workspace }}/ios-deps/host-tools-bin
          key: host-tools-v2-\${{ runner.os }}-\${{ runner.arch }}-\${{ steps.apply_patch.outputs.tools_hash }}

      - name: 7b. Compila Host Tools nativi macOS arm64 (se non in cache)
        if: \${{ steps.cache_host_tools.outputs.cache-hit != 'true' }}
        working-directory: MarathonRecomp-Upstream
        env:
          VCPKG_ROOT: \${{ github.workspace }}/ios-deps/vcpkg-ios-stub
        run: |
          if [ ! -f tools/XenonRecomp/CMakeLists.txt ] || [ ! -f tools/XenosRecomp/CMakeLists.txt ]; then
            echo "::error::tools/XenonRecomp o tools/XenosRecomp non inizializzati!"
            git submodule status --recursive || true
            exit 1
          fi
          cmake -S . -B "\${GITHUB_WORKSPACE}/build-host" -G Ninja \\
            -DCMAKE_POLICY_VERSION_MINIMUM=3.5 \\
            -DCMAKE_BUILD_TYPE=Release \\
            -DMARATHON_IOS_HOST_TOOLS_ONLY=ON \\
            -DXENOS_RECOMP_METAL_IOS=ON
          cmake --build "\${GITHUB_WORKSPACE}/build-host" \\
            --target XenonRecomp XenosRecomp u8extract file_to_c xexshaderextract --parallel

          BIN_DIR="\${GITHUB_WORKSPACE}/ios-deps/host-tools-bin"
          mkdir -p "\${BIN_DIR}"
          for TOOL in XenonRecomp XenosRecomp u8extract file_to_c xexshaderextract; do
            FOUND="$(find "\${GITHUB_WORKSPACE}/build-host" -type f -name "\${TOOL}" -perm +111 | head -n 1)"
            if [ -z "\${FOUND}" ]; then
              echo "::error::Host tool \${TOOL} non trovato in build-host!"
              exit 1
            fi
            cp "\${FOUND}" "\${BIN_DIR}/\${TOOL}"
            chmod +x "\${BIN_DIR}/\${TOOL}"
          done
          ls -lh "\${BIN_DIR}"

      - name: 8a. Cache FreeType + FFmpeg (XMA Decoder) statici iOS arm64
        if: \${{ !inputs.clean_cache }}
        id: cache_ios_deps
        uses: actions/cache@v4
        with:
          path: |
            \${{ github.workspace }}/ios-deps/freetype-install
            \${{ github.workspace }}/ios-deps/ffmpeg-install
          key: ios-deps-v1-\${{ runner.os }}-\${{ runner.arch }}-ios\${{ env.IOS_DEPLOYMENT_TARGET }}-ft\${{ env.FREETYPE_VERSION }}-ff\${{ env.FFMPEG_VERSION }}

      - name: 8b. Cross-Compila FreeType e FFmpeg (XMA Decoder) statici per iOS arm64 (se non in cache)
        if: \${{ steps.cache_ios_deps.outputs.cache-hit != 'true' }}
        run: |
          IOS_SDK="$(xcrun --sdk iphoneos --show-sdk-path)"
          download_with_mirrors() {
            local dest="$1"
            shift
            for url in "$@"; do
              echo "==> Downloading \${url}..."
              if curl -fSL --retry 3 --retry-delay 3 --connect-timeout 20 --max-time 180 "\${url}" -o "\${dest}"; then
                return 0
              fi
              echo "WARN: mirror failed (\${url}), trying next..."
              rm -f "\${dest}"
            done
            echo "::error::All download mirrors failed for \${dest}"
            return 1
          }

          mkdir -p "\${GITHUB_WORKSPACE}/ios-deps/freetype-src" "\${GITHUB_WORKSPACE}/ios-deps/freetype-install"
          FT_TAG="VER-\${FREETYPE_VERSION//./-}"
          download_with_mirrors /tmp/freetype.tar.gz \\
            "https://github.com/freetype/freetype/archive/refs/tags/\${FT_TAG}.tar.gz" \\
            "https://downloads.sourceforge.net/project/freetype/freetype2/\${FREETYPE_VERSION}/freetype-\${FREETYPE_VERSION}.tar.gz" \\
            "https://download.savannah.gnu.org/releases/freetype/freetype-\${FREETYPE_VERSION}.tar.gz"
          tar -xzf /tmp/freetype.tar.gz -C "\${GITHUB_WORKSPACE}/ios-deps/freetype-src" --strip-components=1

          cmake -S "\${GITHUB_WORKSPACE}/ios-deps/freetype-src" -B "\${GITHUB_WORKSPACE}/ios-deps/freetype-build" -G Ninja \\
            -DCMAKE_POLICY_VERSION_MINIMUM=3.5 \\
            -DCMAKE_SYSTEM_NAME=iOS \\
            -DCMAKE_OSX_SYSROOT="\${IOS_SDK}" \\
            -DCMAKE_OSX_ARCHITECTURES=arm64 \\
            -DCMAKE_OSX_DEPLOYMENT_TARGET="\${IOS_DEPLOYMENT_TARGET}" \\
            -DCMAKE_BUILD_TYPE=Release \\
            -DBUILD_SHARED_LIBS=OFF \\
            -DFT_DISABLE_HARFBUZZ=ON -DFT_DISABLE_PNG=ON -DFT_DISABLE_BZIP2=ON -DFT_DISABLE_BROTLI=ON \\
            -DCMAKE_INSTALL_PREFIX="\${GITHUB_WORKSPACE}/ios-deps/freetype-install"
          cmake --build "\${GITHUB_WORKSPACE}/ios-deps/freetype-build" --parallel
          cmake --install "\${GITHUB_WORKSPACE}/ios-deps/freetype-build"

          # Compila FFmpeg statico iOS arm64 (avformat, avcodec, swscale, avutil, swresample + patch XMAFRAMES di sonicnext-dev/ffmpeg-core)
          mkdir -p "\${GITHUB_WORKSPACE}/ios-deps/ffmpeg-src" "\${GITHUB_WORKSPACE}/ios-deps/ffmpeg-install"
          download_with_mirrors /tmp/ffmpeg.archive \\
            "https://github.com/FFmpeg/FFmpeg/archive/refs/tags/n\${FFMPEG_VERSION}.tar.gz" \\
            "https://ffmpeg.org/releases/ffmpeg-\${FFMPEG_VERSION}.tar.xz"
          tar -xf /tmp/ffmpeg.archive -C "\${GITHUB_WORKSPACE}/ios-deps/ffmpeg-src" --strip-components=1
          cd "\${GITHUB_WORKSPACE}/ios-deps/ffmpeg-src"

          # Applica la patch 0008-xmaframes (AV_CODEC_ID_XMAFRAMES / ff_xmaframes_decoder) usata da MarathonRecomp/apu/xma_decoder.cpp
          python3 - << 'PY_XMAFRAMES'
          import pathlib

          def patch_once(rel_path, anchor, replacement):
              p = pathlib.Path(rel_path)
              src = p.read_text(encoding="utf-8")
              if "xmaframes" in src or "AV_CODEC_ID_XMAFRAMES" in src:
                  return
              assert anchor in src, f"Anchor not found in {rel_path}: {anchor!r}"
              p.write_text(src.replace(anchor, replacement, 1), encoding="utf-8")
              print(f"Patched {rel_path} for xmaframes decoder.")

          patch_once(
              "configure",
              'xma2_decoder_select="wmapro_decoder"',
              'xma2_decoder_select="wmapro_decoder"\\nxmaframes_decoder_select="wmapro_decoder"'
          )
          patch_once(
              "libavcodec/Makefile",
              "OBJS-$(CONFIG_XMA2_DECODER)            += wmaprodec.o wma.o wma_common.o",
              "OBJS-$(CONFIG_XMA2_DECODER)            += wmaprodec.o wma.o wma_common.o\\nOBJS-$(CONFIG_XMAFRAMES_DECODER)       += wmaprodec.o wma.o wma_common.o"
          )
          patch_once(
              "libavcodec/allcodecs.c",
              "extern const FFCodec ff_xma2_decoder;",
              "extern const FFCodec ff_xma2_decoder;\\nextern const FFCodec ff_xmaframes_decoder;"
          )
          patch_once(
              "libavcodec/codec_desc.c",
              "    /* subtitle codecs */",
              """    {
                  .id        = AV_CODEC_ID_XMAFRAMES,
                  .type      = AVMEDIA_TYPE_AUDIO,
                  .name      = "xmaframes",
                  .long_name = NULL_IF_CONFIG_SMALL("Xbox Media Audio raw frames"),
                  .props     = AV_CODEC_PROP_INTRA_ONLY | AV_CODEC_PROP_LOSSY,
              },

              /* subtitle codecs */"""
          )
          patch_once(
              "libavcodec/codec_id.h",
              "    /* subtitle codecs */",
              "    AV_CODEC_ID_XMAFRAMES,\\n\\n    /* subtitle codecs */"
          )

          wma_path = pathlib.Path("libavcodec/wmaprodec.c")
          wma_src = wma_path.read_text(encoding="utf-8")
          if "AV_CODEC_ID_XMAFRAMES" not in wma_src:
              init_anchor = "    } else if (avctx->codec_id == AV_CODEC_ID_WMAPRO && avctx->extradata_size >= 18) {"
              assert init_anchor in wma_src, "decode_init anchor not found in wmaprodec.c"
              wma_src = wma_src.replace(
                  init_anchor,
                  """    } else if (avctx->codec_id == AV_CODEC_ID_XMAFRAMES) {
                  s->decode_flags    = 0x10d6;
                  s->bits_per_sample = 16;
                  channel_mask       = 0;
                  s->nb_channels     = avctx->ch_layout.nb_channels;
          """ + init_anchor,
                  1
              )
              xmaframes_impl = r"""

          static av_cold int xmaframes_decode_init(AVCodecContext* avctx)
          {
              WMAProDecodeCtx *s = avctx->priv_data;
              avctx->block_align = 2048;
              return decode_init(s, avctx, 0);
          }

          static av_cold int xmaframes_decode_end(AVCodecContext* avctx)
          {
              WMAProDecodeCtx *s = avctx->priv_data;
              decode_end(s);
              return 0;
          }

          static int xmaframes_decode_packet(AVCodecContext *avctx, AVFrame *frame,
                                             int *got_frame_ptr, AVPacket *avpkt)
          {
              WMAProDecodeCtx *s = avctx->priv_data;
              GetBitContext* gb = &s->gb;
              int ret, xma_frame_len = 0;
              uint8_t padding_start, padding_end = 0;

              if (avpkt->size < 3) {
                  av_log(avctx, AV_LOG_ERROR, "XMA Frame is too small, %d bytes\\n", avpkt->size);
                  return AVERROR_INVALIDDATA;
              }

              s->buf_bit_size = avpkt->size << 3;
              init_get_bits(gb, avpkt->data, s->buf_bit_size);

              padding_start = get_bits(gb, 3);
              padding_end = get_bits(gb, 3);
              skip_bits(gb, 2);

              skip_bits(gb, padding_start);

              xma_frame_len = show_bits(gb, s->log2_frame_size);
              if (s->buf_bit_size != 8 + padding_start + xma_frame_len + padding_end) {
                  av_log(avctx, AV_LOG_ERROR,
                         "XMA Frame sizing incorrect: %d != 8 + (%d + %d + %d)\\n",
                         s->buf_bit_size, padding_start, xma_frame_len, padding_end);
                  return AVERROR_INVALIDDATA;
              }

              save_bits(s, gb, xma_frame_len, 0);

              frame->nb_samples = s->samples_per_frame;
              if ((ret = ff_get_buffer(avctx, frame, 0)) < 0) {
                  s->packet_loss = 1;
                  return 0;
              }

              decode_frame(s, frame, got_frame_ptr);

              return avpkt->size;
          }

          const FFCodec ff_xmaframes_decoder = {
              .p.name         = "xmaframes",
              CODEC_LONG_NAME("Xbox Media Audio raw frames"),
              .p.type         = AVMEDIA_TYPE_AUDIO,
              .p.id           = AV_CODEC_ID_XMAFRAMES,
              .priv_data_size = sizeof(WMAProDecodeCtx),
              .init           = xmaframes_decode_init,
              .close          = xmaframes_decode_end,
              FF_CODEC_DECODE_CB(xmaframes_decode_packet),
              .flush          = wmapro_flush,
              .p.capabilities = AV_CODEC_CAP_DR1,
              .p.sample_fmts  = (const enum AVSampleFormat[]) { AV_SAMPLE_FMT_FLTP,
                                                                AV_SAMPLE_FMT_NONE },
              .caps_internal  = FF_CODEC_CAP_INIT_CLEANUP,
          };
          """
              wma_path.write_text(wma_src + xmaframes_impl, encoding="utf-8")
              print("Patched libavcodec/wmaprodec.c with ff_xmaframes_decoder.")
          PY_XMAFRAMES

          ./configure \\
            --prefix="\${GITHUB_WORKSPACE}/ios-deps/ffmpeg-install" \\
            --enable-cross-compile --target-os=darwin --arch=arm64 \\
            --cc="xcrun -sdk iphoneos clang" \\
            --extra-cflags="-arch arm64 -miphoneos-version-min=\${IOS_DEPLOYMENT_TARGET} -fPIC" \\
            --extra-ldflags="-arch arm64 -miphoneos-version-min=\${IOS_DEPLOYMENT_TARGET}" \\
            --disable-programs --disable-doc --disable-network --disable-everything \\
            --disable-avdevice --disable-avfilter \\
            --enable-avformat --enable-avcodec --enable-swscale --enable-avutil --enable-swresample \\
            --enable-decoder=xmaframes,xma1,xma2,wmv1,wmv2,wmv3,wmav2,wmapro,theora,vorbis,h264,aac,flac,opus,mp3float,pcm_s16le,pcm_s24le,pcm_f32le,pcm_s16be,adpcm_ms,adpcm_adx,mpeg1video,mpeg2video,mpeg4,vc1 \\
            --enable-demuxer=asf,ogg,mov,wav,flac,mp3,xmv,mpegps \\
            --enable-parser=vorbis,h264,aac,flac,opus,mpegaudio,vc1,mpegvideo,mpeg4video \\
            --enable-protocol=file \\
            --enable-static --disable-shared
          make -j"$(sysctl -n hw.ncpu)"
          make install

      - name: 8c. Verifica FreeType + FFmpeg (XMAFRAMES) pronti
        run: |
          ls -lh "\${GITHUB_WORKSPACE}/ios-deps/freetype-install/lib/libfreetype.a"
          ls -lh "\${GITHUB_WORKSPACE}/ios-deps/freetype-install/include/freetype2/ft2build.h"
          ls -lh "\${GITHUB_WORKSPACE}/ios-deps/ffmpeg-install/lib/"lib*.a
          grep -q "AV_CODEC_ID_XMAFRAMES" "\${GITHUB_WORKSPACE}/ios-deps/ffmpeg-install/include/libavcodec/codec_id.h"
          nm "\${GITHUB_WORKSPACE}/ios-deps/ffmpeg-install/lib/libavcodec.a" | grep -q "ff_xmaframes_decoder"
          echo "OK: AV_CODEC_ID_XMAFRAMES e ff_xmaframes_decoder verificati in libavcodec.a (cache-hit=\${{ steps.cache_ios_deps.outputs.cache-hit || 'false' }})!"

      - name: 9a. Cache ccache per compilazione incrementale iOS arm64
        if: \${{ !inputs.clean_cache }}
        uses: actions/cache@v4
        with:
          path: \${{ env.CCACHE_DIR }}
          key: ccache-v1-\${{ runner.os }}-\${{ runner.arch }}-\${{ steps.xcode.outputs.version }}-\${{ inputs.build_configuration || '${p.buildConfiguration}' }}-\${{ steps.upstream.outputs.sha }}-\${{ github.run_id }}
          restore-keys: |
            ccache-v1-\${{ runner.os }}-\${{ runner.arch }}-\${{ steps.xcode.outputs.version }}-\${{ inputs.build_configuration || '${p.buildConfiguration}' }}-\${{ steps.upstream.outputs.sha }}-
            ccache-v1-\${{ runner.os }}-\${{ runner.arch }}-\${{ steps.xcode.outputs.version }}-\${{ inputs.build_configuration || '${p.buildConfiguration}' }}-

      - name: 9b. Cross-Compila MarathonRecomp v1.0.0 per iOS arm64 (Metal 3 Nativo + ccache)
        working-directory: MarathonRecomp-Upstream
        env:
          VCPKG_ROOT: \${{ github.workspace }}/ios-deps/vcpkg-ios-stub
          KRONOS_GDRIVE_CLIENT_ID: \${{ secrets.KRONOS_GDRIVE_CLIENT_ID }}
        run: |
          CONFIG="\${{ inputs.build_configuration || '${p.buildConfiguration}' }}"
          IOS_SDK="$(xcrun --sdk iphoneos --show-sdk-path)"
          FREETYPE_ROOT="\${GITHUB_WORKSPACE}/ios-deps/freetype-install"
          FFMPEG_ROOT="\${GITHUB_WORKSPACE}/ios-deps/ffmpeg-install"
          BIN_DIR="\${GITHUB_WORKSPACE}/ios-deps/host-tools-bin"

          # Localizza i 5 host tool nativi macOS (dalla cache o appena compilati allo Step 7b)
          HOST_XENON="\${BIN_DIR}/XenonRecomp"
          HOST_XENOS="\${BIN_DIR}/XenosRecomp"
          HOST_U8="\${BIN_DIR}/u8extract"
          HOST_F2C="\${BIN_DIR}/file_to_c"
          HOST_XEXSHADER="\${BIN_DIR}/xexshaderextract"
          for BIN in "\${HOST_XENON}" "\${HOST_XENOS}" "\${HOST_U8}" "\${HOST_F2C}" "\${HOST_XEXSHADER}"; do
            if [ ! -x "\${BIN}" ]; then
              echo "::error::Host tool macOS mancante (\${BIN})! Verifica lo Step 7."
              exit 1
            fi
          done
          echo "==> Host tools pronti (cache-hit=\${{ steps.cache_host_tools.outputs.cache-hit || 'false' }}):"
          echo "    XenonRecomp:      \${HOST_XENON}"
          echo "    XenosRecomp:      \${HOST_XENOS}"
          echo "    u8extract:        \${HOST_U8}"
          echo "    file_to_c:        \${HOST_F2C}"
          echo "    xexshaderextract: \${HOST_XEXSHADER}"

          mkdir -p "\${CCACHE_DIR}"
          ccache --zero-stats || true

          cmake -S . -B "\${GITHUB_WORKSPACE}/build-ios" -G Ninja \\
            -DCMAKE_POLICY_VERSION_MINIMUM=3.5 \\
            -DCMAKE_SYSTEM_NAME=iOS \\
            -DCMAKE_OSX_SYSROOT="\${IOS_SDK}" \\
            -DCMAKE_OSX_ARCHITECTURES=arm64 \\
            -DCMAKE_OSX_DEPLOYMENT_TARGET="\${IOS_DEPLOYMENT_TARGET}" \\
            -DCMAKE_BUILD_TYPE="\${CONFIG}" \\
            -DCMAKE_C_COMPILER_LAUNCHER=ccache \\
            -DCMAKE_CXX_COMPILER_LAUNCHER=ccache \\
            -DCMAKE_OBJC_COMPILER_LAUNCHER=ccache \\
            -DCMAKE_OBJCXX_COMPILER_LAUNCHER=ccache \\
            -DCMAKE_FIND_ROOT_PATH="\${IOS_SDK};\${FREETYPE_ROOT};\${FFMPEG_ROOT}" \\
            -DCMAKE_FIND_ROOT_PATH_MODE_PACKAGE=BOTH \\
            -DCMAKE_FIND_ROOT_PATH_MODE_LIBRARY=BOTH \\
            -DCMAKE_FIND_ROOT_PATH_MODE_INCLUDE=BOTH \\
            -DCMAKE_FIND_ROOT_PATH_MODE_PROGRAM=NEVER \\
            -DFREETYPE_LIBRARY="\${FREETYPE_ROOT}/lib/libfreetype.a" \\
            -DFREETYPE_INCLUDE_DIRS="\${FREETYPE_ROOT}/include/freetype2" \\
            -DFREETYPE_INCLUDE_DIR_ft2build="\${FREETYPE_ROOT}/include/freetype2" \\
            -DFREETYPE_INCLUDE_DIR_freetype2="\${FREETYPE_ROOT}/include/freetype2" \\
            -DMARATHON_IOS_PORT=ON \\
            -DMARATHON_RECOMP_METAL=ON \\
            -DSDL_HIDAPI_LIBUSB=OFF \\
            -DSDL_HIDAPI_LIBUSB_SHARED=OFF \\
            -DSDL_HIDAPI_JOYSTICK=OFF \\
            -DSDL_VULKAN=OFF \\
            -DSDL_RENDER_VULKAN=OFF \\
            -DMARATHON_HOST_XENON_RECOMP="\${HOST_XENON}" \\
            -DMARATHON_HOST_XENOS_RECOMP="\${HOST_XENOS}" \\
            -DMARATHON_HOST_U8EXTRACT="\${HOST_U8}" \\
            -DMARATHON_HOST_FILE_TO_C="\${HOST_F2C}" \\
            -DMARATHON_HOST_XEXSHADEREXTRACT="\${HOST_XEXSHADER}" \\
            -DMARATHON_IOS_FFMPEG_ROOT="\${FFMPEG_ROOT}" \\
            -DMARATHON_IOS_FREETYPE_ROOT="\${FREETYPE_ROOT}" \\
            -DKRONOS_GDRIVE_CLIENT_ID="\${KRONOS_GDRIVE_CLIENT_ID:-}" \\
            -DCMAKE_PREFIX_PATH="\${FREETYPE_ROOT};\${FFMPEG_ROOT}"

          cmake --build "\${GITHUB_WORKSPACE}/build-ios" --target MarathonRecomp --parallel
          ccache --show-stats || true

      - name: 10. Impacchetta .ipa (Feather + LiveContainer) & Firma Ad-Hoc (ldid)
        env:
          KRONOS_GDRIVE_CLIENT_ID: \${{ secrets.KRONOS_GDRIVE_CLIENT_ID }}
        run: |
          OUT_DIR="\${GITHUB_WORKSPACE}/dist-ipa"
          APP_DIR="\${OUT_DIR}/Payload/\${APP_DISPLAY_NAME}.app"
          mkdir -p "\${APP_DIR}"

          BIN_PATH="$(find "\${GITHUB_WORKSPACE}/build-ios" -type f -name "MarathonRecomp" -perm +111 | head -n 1)"
          if [ -z "\${BIN_PATH}" ]; then
            echo "::error::Binario arm64 MarathonRecomp non trovato!"
            exit 1
          fi

          cp "\${BIN_PATH}" "\${APP_DIR}/MarathonRecomp"
          chmod +x "\${APP_DIR}/MarathonRecomp"
          cp "\${GITHUB_WORKSPACE}/ios-port/ios/Info.plist" "\${APP_DIR}/Info.plist"
          plutil -replace CFBundleDisplayName -string "\${APP_DISPLAY_NAME}" "\${APP_DIR}/Info.plist"
          plutil -replace CFBundleName -string "\${APP_DISPLAY_NAME}" "\${APP_DIR}/Info.plist"
          plutil -replace CFBundleShortVersionString -string "\${APP_VERSION}" "\${APP_DIR}/Info.plist"
          plutil -replace CFBundleVersion -string "\${GITHUB_RUN_NUMBER:-1}" "\${APP_DIR}/Info.plist"

          # Registra schema callback OAuth Google Drive (com.googleusercontent.apps.<CLIENT_ID_PREFIX>) in Info.plist se il secret è configurato
          if [ -n "\${KRONOS_GDRIVE_CLIENT_ID:-}" ]; then
            python3 - "\${APP_DIR}/Info.plist" "\${KRONOS_GDRIVE_CLIENT_ID}" << 'PY_GDRIVE_PLIST'
          import plistlib, sys
          plist_path, client_id = sys.argv[1], sys.argv[2].strip()
          suffix = ".apps.googleusercontent.com"
          if client_id.endswith(suffix) and len(client_id) > len(suffix):
              scheme = "com.googleusercontent.apps." + client_id[:-len(suffix)]
              with open(plist_path, "rb") as f:
                  data = plistlib.load(f)
              url_types = list(data.get("CFBundleURLTypes") or [])
              url_types.append({
                  "CFBundleTypeRole": "Editor",
                  "CFBundleURLName": "com.hiperema.kronos06.gdrive",
                  "CFBundleURLSchemes": [scheme],
              })
              data["CFBundleURLTypes"] = url_types
              with open(plist_path, "wb") as f:
                  plistlib.dump(data, f, fmt=plistlib.FMT_XML)
              print("Registered Google Drive OAuth callback URL scheme in Info.plist.")
          PY_GDRIVE_PLIST
          fi

          # Genera icone iOS PNG + Assets.car (richiesto da Feather / SpringBoard per risoluzione nativa)
          ICON_SRC=""
          if [ -f "\${GITHUB_WORKSPACE}/ios-port/ios/AppIcon.jpg" ]; then
            ICON_SRC="\${GITHUB_WORKSPACE}/ios-port/ios/AppIcon.jpg"
          elif [ -f "\${GITHUB_WORKSPACE}/ios-port/ios/AppIcon.png" ]; then
            ICON_SRC="\${GITHUB_WORKSPACE}/ios-port/ios/AppIcon.png"
          elif [ -f "\${GITHUB_WORKSPACE}/MarathonRecomp-Upstream/MarathonRecompResources/images/game_icon_mac.png" ]; then
            ICON_SRC="\${GITHUB_WORKSPACE}/MarathonRecomp-Upstream/MarathonRecompResources/images/game_icon_mac.png"
          fi
          if [ -n "\${ICON_SRC}" ]; then
            ICON_TMP="/tmp/MarathonAppIconAssets/Assets.xcassets/AppIcon.appiconset"
            rm -rf /tmp/MarathonAppIconAssets
            mkdir -p "\${ICON_TMP}"
            sips -s format png -z 120 120 "\${ICON_SRC}" --out "\${APP_DIR}/AppIcon60x60@2x.png" >/dev/null
            sips -s format png -z 180 180 "\${ICON_SRC}" --out "\${APP_DIR}/AppIcon60x60@3x.png" >/dev/null
            sips -s format png -z 152 152 "\${ICON_SRC}" --out "\${APP_DIR}/AppIcon76x76@2x~ipad.png" >/dev/null
            sips -s format png -z 167 167 "\${ICON_SRC}" --out "\${APP_DIR}/AppIcon83.5x83.5@2x~ipad.png" >/dev/null
            sips -s format png -z 1024 1024 "\${ICON_SRC}" --out "\${APP_DIR}/AppIcon1024x1024.png" >/dev/null
            cp "\${APP_DIR}/AppIcon60x60@2x.png" "\${ICON_TMP}/AppIcon60x60@2x.png"
            cp "\${APP_DIR}/AppIcon60x60@3x.png" "\${ICON_TMP}/AppIcon60x60@3x.png"
            cp "\${APP_DIR}/AppIcon76x76@2x~ipad.png" "\${ICON_TMP}/AppIcon76x76@2x~ipad.png"
            cp "\${APP_DIR}/AppIcon83.5x83.5@2x~ipad.png" "\${ICON_TMP}/AppIcon83.5x83.5@2x~ipad.png"
            cp "\${APP_DIR}/AppIcon1024x1024.png" "\${ICON_TMP}/AppIcon1024x1024.png"
            cat << 'EOF_ICON_JSON' > "\${ICON_TMP}/Contents.json"
          {
            "images": [
              { "filename": "AppIcon60x60@2x.png", "idiom": "iphone", "scale": "2x", "size": "60x60" },
              { "filename": "AppIcon60x60@3x.png", "idiom": "iphone", "scale": "3x", "size": "60x60" },
              { "filename": "AppIcon76x76@2x~ipad.png", "idiom": "ipad", "scale": "2x", "size": "76x76" },
              { "filename": "AppIcon83.5x83.5@2x~ipad.png", "idiom": "ipad", "scale": "2x", "size": "83.5x83.5" },
              { "filename": "AppIcon1024x1024.png", "idiom": "ios-marketing", "scale": "1x", "size": "1024x1024" }
            ],
            "info": { "author": "xcode", "version": 1 }
          }
          EOF_ICON_JSON
            xcrun actool --compile "\${APP_DIR}" \\
              --platform iphoneos \\
              --minimum-deployment-target "\${IOS_DEPLOYMENT_TARGET}" \\
              --app-icon AppIcon \\
              --output-partial-info-plist /tmp/icon-info.plist \\
              /tmp/MarathonAppIconAssets/Assets.xcassets || true
          fi

          # Compila LaunchScreen.storyboardc nativo (valido per UILaunchStoryboardName su iOS 17-27+ e iPhone Duo edge-to-edge)
          cat << 'EOF_LAUNCH_SB' > /tmp/LaunchScreen.storyboard
          <?xml version="1.0" encoding="UTF-8"?>
          <document type="com.apple.InterfaceBuilder3.CocoaTouch.Storyboard.XIB" version="3.0" toolsVersion="23507" targetRuntime="iOS.CocoaTouch" propertyAccessControl="none" useAutolayout="YES" launchScreen="YES" useTraitCollections="YES" colorMatched="YES" initialViewController="01J-lp-oVM">
              <scenes>
                  <scene sceneID="EHf-IW-A2E">
                      <objects>
                          <viewController id="01J-lp-oVM" sceneMemberID="viewController">
                              <view key="view" contentMode="scaleToFill" id="Ze5-6b-2t3">
                                  <rect key="frame" x="0.0" y="0.0" width="393" height="852"/>
                                  <autoresizingMask key="autoresizingMask" widthSizable="YES" heightSizable="YES"/>
                                  <color key="backgroundColor" red="0.0" green="0.0" blue="0.0" alpha="1" colorSpace="custom" customColorSpace="sRGB"/>
                              </view>
                          </viewController>
                          <placeholder placeholderIdentifier="IBFirstResponder" id="iYj-Kq-Ea1" userLabel="First Responder" sceneMemberID="firstResponder"/>
                      </objects>
                  </scene>
              </scenes>
          </document>
          EOF_LAUNCH_SB
          xcrun ibtool --compile "\${APP_DIR}/LaunchScreen.storyboardc" /tmp/LaunchScreen.storyboard || echo "::warning::ibtool LaunchScreen compile warning (fallback UILaunchScreen attivo)"
          rm -f /tmp/LaunchScreen.storyboard

          # Verifica Mach-O LC_BUILD_VERSION (iOS SDK >= 27.1 sblocca il layout nativo edge-to-edge su iPhone Duo)
          echo "==> Post-link Mach-O LC_BUILD_VERSION (xcrun vtool -show-build):"
          xcrun vtool -show-build "\${APP_DIR}/MarathonRecomp"
          MACHO_SDK="$(xcrun vtool -show-build "\${APP_DIR}/MarathonRecomp" | awk '$1=="sdk"{print $2; exit}')"
          echo "==> Detected Mach-O iOS SDK: \${MACHO_SDK:-unknown}"
          SDK_OK="$(python3 -c '
          import sys
          ver = sys.argv[1] if len(sys.argv) > 1 else ""
          parts = [int(p) for p in ver.split(".") if p.isdigit()]
          while len(parts) < 2:
              parts.append(0)
          print("1" if (parts[0], parts[1]) >= (27, 1) else "0")
          ' "\${MACHO_SDK}")"
          if [ "\${SDK_OK}" = "1" ]; then
            echo "OK: Binario linkato nativamente con iOS SDK \${MACHO_SDK} (>= 27.1) per iPhone Duo edge-to-edge."
          else
            echo "::warning::Mach-O iOS SDK=\${MACHO_SDK:-unknown} (< 27.1). Verifico presenza UIApplicationSceneManifest prima del fallback vtool..."
            if plutil -extract UIApplicationSceneManifest xml1 -o - "\${APP_DIR}/Info.plist" >/dev/null 2>&1; then
              echo "==> UIApplicationSceneManifest verificato in Info.plist: applico fallback vtool sdk=27.1..."
              xcrun vtool -set-build-version ios "\${IOS_DEPLOYMENT_TARGET}" 27.1 \\
                -replace -output "\${APP_DIR}/MarathonRecomp" "\${APP_DIR}/MarathonRecomp"
              xcrun vtool -show-build "\${APP_DIR}/MarathonRecomp"
            else
              echo "::error::UIApplicationSceneManifest mancante in Info.plist: impossibile impostare iOS SDK 27.1!"
              exit 1
            fi
          fi

          # Rimuovi eventuali file privati dalla VM e firme residue prima del packaging
          rm -rf "\${GITHUB_WORKSPACE}/MarathonRecomp-Upstream/MarathonRecompLib/private"
          rm -rf "\${APP_DIR}/_CodeSignature"

          # Firma ad-hoc con entitlements (Feather + LiveContainer)
          if command -v ldid >/dev/null 2>&1; then
            ldid -S"\${GITHUB_WORKSPACE}/ios-port/ios/Entitlements.plist" "\${APP_DIR}/MarathonRecomp"
          else
            codesign --force --sign - --entitlements "\${GITHUB_WORKSPACE}/ios-port/ios/Entitlements.plist" --timestamp=none "\${APP_DIR}/MarathonRecomp"
          fi

          cd "\${OUT_DIR}"
          IPA_NAME="${p.appName}-v${p.appVersion}-iOS-arm64.ipa"
          zip -qry "\${IPA_NAME}" Payload
          ls -lh "\${IPA_NAME}"

      - name: 11. Carica Artefatto .ipa
        uses: actions/upload-artifact@v4
        with:
          name: ${p.appName}-v${p.appVersion}-iOS-arm64
          path: dist-ipa/*.ipa
          retention-days: 30
`;
}

export function generateApplyIosPortScript(p: WorkflowTemplateParams): string {
  return `#!/usr/bin/env bash
# Clean-Room iOS Port Patcher for sonicnext-dev/MarathonRecomp v1.0.0
# Architecture inspired by hiperema95-ctrl/edgyios (zero-fork overlay)
# - Direct .xiso / .iso import in SelectGame (streaming pread ISOFileSystem, no PC unpacking!)
# - Separate DLC import preserved in SelectDLC (7 official Xbox 360 DLC packs)
# - Native iOS 17+ Metal 3 AIR shader target + Plume UIWindow/CAMetalLayer bridge
# - Writable Documents/MarathonRecomp sandbox + Apple libc++ std::atomic_ref polyfill

set -euo pipefail

UPSTREAM_DIR="$1"
PORT_DIR="$2"
DEPS_DIR="$3"

echo "==> [1/8] Creazione stub VCPKG_ROOT per cross-compilazione iOS..."
mkdir -p "\${DEPS_DIR}/vcpkg-ios-stub/scripts/buildsystems"
cat << 'EOF_VCPKG' > "\${DEPS_DIR}/vcpkg-ios-stub/scripts/buildsystems/vcpkg.cmake"
# Stub vcpkg.cmake per cross-compilazione iOS arm64 su GitHub Actions
message(STATUS "MarathonRecomp iOS: utilizzo librerie statiche iOS arm64 native al posto di vcpkg desktop.")
EOF_VCPKG

echo "==> [2/8] Copia layer nativo iOS (OS, NFD Files Picker XISO/DLC, CURL NSURLSession, Controller, ChaosLoaderiOS Mod Bridge, CMake)..."
mkdir -p "\${UPSTREAM_DIR}/MarathonRecomp/os/ios"
mkdir -p "\${UPSTREAM_DIR}/MarathonRecomp/ios_compat/include/curl"
mkdir -p "\${UPSTREAM_DIR}/ios" "\${UPSTREAM_DIR}/cmake"

cp "\${PORT_DIR}/ios/os/ios_platform.mm" "\${UPSTREAM_DIR}/MarathonRecomp/os/ios/ios_platform.mm"
cp "\${PORT_DIR}/ios/nfd_ios.mm" "\${UPSTREAM_DIR}/MarathonRecomp/os/ios/nfd_ios.mm"
cp "\${PORT_DIR}/ios/curl_ios_stub.mm" "\${UPSTREAM_DIR}/MarathonRecomp/os/ios/curl_ios_stub.mm"
cp "\${PORT_DIR}/ios/ios_virtual_controller.mm" "\${UPSTREAM_DIR}/MarathonRecomp/os/ios/ios_virtual_controller.mm"
cp "\${PORT_DIR}/ios/ios_mod_manager.mm" "\${UPSTREAM_DIR}/MarathonRecomp/os/ios/ios_mod_manager.mm"
cp "\${PORT_DIR}/ios/ios_lossless_scaler.mm" "\${UPSTREAM_DIR}/MarathonRecomp/os/ios/ios_lossless_scaler.mm"
cp "\${PORT_DIR}/ios/ios_p2_server.mm" "\${UPSTREAM_DIR}/MarathonRecomp/os/ios/ios_p2_server.mm"
cp "\${PORT_DIR}/ios/ios_cloud_save.mm" "\${UPSTREAM_DIR}/MarathonRecomp/os/ios/ios_cloud_save.mm"

cp "\${PORT_DIR}/ios/include/nfd.h" "\${UPSTREAM_DIR}/MarathonRecomp/ios_compat/include/nfd.h"
cp "\${PORT_DIR}/ios/include/curl/curl.h" "\${UPSTREAM_DIR}/MarathonRecomp/ios_compat/include/curl/curl.h"
cp "\${PORT_DIR}/ios/include/ios_virtual_controller.h" "\${UPSTREAM_DIR}/MarathonRecomp/ios_compat/include/ios_virtual_controller.h"
cp "\${PORT_DIR}/ios/include/ios_mod_manager.h" "\${UPSTREAM_DIR}/MarathonRecomp/ios_compat/include/ios_mod_manager.h"
cp "\${PORT_DIR}/ios/include/ios_lossless_scaler.h" "\${UPSTREAM_DIR}/MarathonRecomp/ios_compat/include/ios_lossless_scaler.h"
cp "\${PORT_DIR}/ios/include/ios_p2_server.h" "\${UPSTREAM_DIR}/MarathonRecomp/ios_compat/include/ios_p2_server.h"
cp "\${PORT_DIR}/ios/include/ios_cloud_save.h" "\${UPSTREAM_DIR}/MarathonRecomp/ios_compat/include/ios_cloud_save.h"
cp "\${PORT_DIR}/ios/include/ios_bc_decode.h" "\${UPSTREAM_DIR}/MarathonRecomp/ios_compat/include/ios_bc_decode.h"
if [ -d "\${UPSTREAM_DIR}/thirdparty/plume" ]; then
    cp "\${PORT_DIR}/ios/include/ios_bc_decode.h" "\${UPSTREAM_DIR}/thirdparty/plume/ios_bc_decode.h"
fi

cp "\${PORT_DIR}/ios/Info.plist" "\${UPSTREAM_DIR}/ios/Info.plist"
cp "\${PORT_DIR}/ios/Entitlements.plist" "\${UPSTREAM_DIR}/ios/Entitlements.plist"
cp "\${PORT_DIR}/cmake/MarathonRecompIOS.cmake" "\${UPSTREAM_DIR}/cmake/MarathonRecompIOS.cmake"
cp "\${PORT_DIR}/cmake/iOSPortTarget.cmake" "\${UPSTREAM_DIR}/cmake/iOSPortTarget.cmake"

echo "==> [3/8] Patch XenosRecomp AIR Compiler per target iOS Metal SDK (-sdk iphoneos -mios-version-min=${p.deploymentTarget})..."
python3 - "\${UPSTREAM_DIR}/tools/XenosRecomp/XenosRecomp/air_compiler.cpp" << 'PY_XENOS'
import sys, pathlib
p = pathlib.Path(sys.argv[1])
if not p.exists():
    print(f"ERROR: Missing required submodule file {p} (tools/XenosRecomp not initialized!)", file=sys.stderr)
    sys.exit(1)
if p.exists():
    src = p.read_text(encoding="utf-8")
    if "XENOS_RECOMP_METAL_IOS" not in src:
        src = src.replace(
            '"-sdk", "macosx", "metal",',
            '"-sdk", "iphoneos", "metal", "-mios-version-min=${p.deploymentTarget}",'
        )
        src = src.replace(
            '"-sdk", "macosx", "metallib",',
            '"-sdk", "iphoneos", "metallib",'
        )
        src = src.replace(
            'posix_spawn(&pid, argv[0], nullptr, nullptr, const_cast<char**>(argv), nullptr)',
            'posix_spawn(&pid, argv[0], nullptr, nullptr, const_cast<char**>(argv), environ)'
        )
        header = "// XENOS_RECOMP_METAL_IOS\\n"
        if "extern char** environ;" not in src:
            header += "#include <unistd.h>\\nextern char** environ;\\n"
        src = header + src
        p.write_text(src, encoding="utf-8")
        print("Patched XenosRecomp/air_compiler.cpp for iPhoneOS Metal SDK (metal + metallib).")
PY_XENOS

echo "==> [4/8] Patch ISOFileSystem: Streaming pread() su iOS per immagini .xiso/.iso da 6+ GB senza limiti mmap..."
python3 - "\${UPSTREAM_DIR}/MarathonRecomp/install/iso_file_system.h" "\${UPSTREAM_DIR}/MarathonRecomp/install/iso_file_system.cpp" << 'PY_ISO'
import sys, pathlib

h_path = pathlib.Path(sys.argv[1])
cpp_path = pathlib.Path(sys.argv[2])

if h_path.exists() and cpp_path.exists():
    h_src = h_path.read_text(encoding="utf-8")
    if "MARATHON_IOS_STREAMING_XISO" not in h_src:
        h_src = h_src.replace(
            "MemoryMappedFile mappedFile;",
            "#if defined(MARATHON_IOS_STREAMING_XISO) && MARATHON_IOS_STREAMING_XISO\\n"
            "    int isoFd = -1;\\n"
            "    size_t isoFileSize = 0;\\n"
            "    ~ISOFileSystem() override;\\n"
            "#else\\n"
            "    MemoryMappedFile mappedFile;\\n"
            "#endif"
        )
        h_path.write_text(h_src, encoding="utf-8")
        print("Patched iso_file_system.h for streaming pread() on iOS.")

    cpp_src = cpp_path.read_text(encoding="utf-8")
    if "MARATHON_IOS_STREAMING_XISO" not in cpp_src:
        streaming_impl = r'''
#if defined(MARATHON_IOS_STREAMING_XISO) && MARATHON_IOS_STREAMING_XISO
#include "iso_file_system.h"
#include <cerrno>
#include <cstring>
#include <fcntl.h>
#include <stack>
#include <sys/stat.h>
#include <unistd.h>

static bool ReadExactAt(int fd, size_t offset, void* outBuf, size_t len) {
    uint8_t* dst = static_cast<uint8_t*>(outBuf);
    size_t done = 0;
    while (done < len) {
        ssize_t n = pread(fd, dst + done, len - done, static_cast<off_t>(offset + done));
        if (n < 0) {
            if (errno == EINTR) continue;
            return false;
        }
        if (n == 0) return false;
        done += static_cast<size_t>(n);
    }
    return true;
}

ISOFileSystem::~ISOFileSystem() {
    if (isoFd >= 0) {
        close(isoFd);
        isoFd = -1;
    }
}

ISOFileSystem::ISOFileSystem(const std::filesystem::path &isoPath) {
    isoFd = open(isoPath.c_str(), O_RDONLY);
    if (isoFd < 0) return;

    struct stat st{};
    if (fstat(isoFd, &st) != 0 || st.st_size <= 0) {
        close(isoFd);
        isoFd = -1;
        return;
    }
    isoFileSize = static_cast<size_t>(st.st_size);

    constexpr size_t XeSectorSize = 2048;
    static const size_t PossibleOffsets[] = {
        0x00000000, // Standard XISO / Redump stripped
        0x0000FB20, // XGD3 offset
        0x00020600, // XGD2 / XGD3 variant
        0x02080000, // XGD3 full dump
        0x0FD90000  // XGD2 full Redump ISO
    };
    const char RefMagic[] = "MICROSOFT*XBOX*MEDIA";
    char magicBuf[20]{};
    size_t gameOffset = 0;
    bool magicFound = false;

    for (size_t cand : PossibleOffsets) {
        size_t magicOff = cand + (32 * XeSectorSize);
        if (magicOff + 28 > isoFileSize) continue;
        if (ReadExactAt(isoFd, magicOff, magicBuf, 20) && std::memcmp(magicBuf, RefMagic, 20) == 0) {
            gameOffset = cand;
            magicFound = true;
            break;
        }
    }

    if (!magicFound) {
        close(isoFd);
        isoFd = -1;
        return;
    }

    uint32_t rootInfo[2]{};
    if (!ReadExactAt(isoFd, gameOffset + (32 * XeSectorSize) + 20, rootInfo, sizeof(rootInfo))) {
        close(isoFd);
        isoFd = -1;
        return;
    }
    uint32_t rootSector = rootInfo[0];
    uint32_t rootSize = rootInfo[1];
    if (rootSize < 13 || rootSize > 32 * 1024 * 1024) {
        close(isoFd);
        isoFd = -1;
        return;
    }

    struct Step { std::string base; size_t dirOff; size_t entryOff; };
    std::stack<Step> stack;
    stack.push({ "", gameOffset + static_cast<size_t>(rootSector) * XeSectorSize, 0 });

    while (!stack.empty()) {
        Step step = stack.top();
        stack.pop();

        uint8_t hdr[14]{};
        if (!ReadExactAt(isoFd, step.dirOff + step.entryOff, hdr, sizeof(hdr))) continue;

        uint16_t nodeL = 0, nodeR = 0;
        uint32_t sector = 0, length = 0;
        std::memcpy(&nodeL, &hdr[0], sizeof(nodeL));
        std::memcpy(&nodeR, &hdr[2], sizeof(nodeR));
        std::memcpy(&sector, &hdr[4], sizeof(sector));
        std::memcpy(&length, &hdr[8], sizeof(length));
        uint8_t attrs = hdr[12];
        uint8_t nameLen = hdr[13];

        char nameBuf[256]{};
        if (nameLen > 0 && !ReadExactAt(isoFd, step.dirOff + step.entryOff + 14, nameBuf, nameLen)) continue;
        std::string fullName = step.base + std::string(nameBuf, nameLen);

        if (nodeR != 0 && nodeR != 0xFFFF) stack.push({ step.base, step.dirOff, static_cast<size_t>(nodeR) * 4 });
        if (nodeL != 0 && nodeL != 0xFFFF) stack.push({ step.base, step.dirOff, static_cast<size_t>(nodeL) * 4 });

        if (attrs & 0x10) {
            if (length > 0) stack.push({ fullName + "/", gameOffset + static_cast<size_t>(sector) * XeSectorSize, 0 });
        } else {
            fileMap[fullName] = { gameOffset + static_cast<size_t>(sector) * XeSectorSize, static_cast<size_t>(length) };
        }
    }
    name = isoPath.filename().string();
}

bool ISOFileSystem::load(const std::string &path, uint8_t *fileData, size_t fileDataMaxByteCount) const {
    if (isoFd < 0) return false;
    auto it = fileMap.find(path);
    if (it == fileMap.end()) return false;
    size_t off = std::get<0>(it->second);
    size_t sz  = std::get<1>(it->second);
    if (sz > fileDataMaxByteCount) return false;
    return ReadExactAt(isoFd, off, fileData, sz);
}

size_t ISOFileSystem::getSize(const std::string &path) const {
    auto it = fileMap.find(path);
    return it == fileMap.end() ? 0 : std::get<1>(it->second);
}

bool ISOFileSystem::exists(const std::string &path) const {
    return fileMap.find(path) != fileMap.end();
}

const std::string &ISOFileSystem::getName() const { return name; }
bool ISOFileSystem::empty() const { return fileMap.empty(); }
std::unique_ptr<ISOFileSystem> ISOFileSystem::create(const std::filesystem::path &isoPath) {
    auto fs = std::make_unique<ISOFileSystem>(isoPath);
    if (fs->empty()) return nullptr;
    return fs;
}
#else
'''
        cpp_path.write_text(streaming_impl + cpp_src + "\\n#endif\\n", encoding="utf-8")
        print("Patched iso_file_system.cpp with streaming pread() XISO reader for iOS.")
PY_ISO

echo "==> [5/8] Patch UI Touch Smartphone (InstallerWizard tap diretto + ButtonWindow touch senza simboli mouse/tastiera + MessageWindow + HID + Crediti iOS multilingua)..."
python3 - \\
  "\${UPSTREAM_DIR}/MarathonRecomp/ui/installer_wizard.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/ui/button_window.h" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/ui/button_window.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/ui/message_window.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/hid/hid.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/kernel/memory.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/locale/locale.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/ui/imgui_utils.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/ui/options_menu.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/user/config_def.h" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/locale/config_locale.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/user/config.h" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/patches/text_patches.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/patches/MainMenuTask_patches.cpp" << 'PY_WIZ'
import sys, pathlib

wiz_p = pathlib.Path(sys.argv[1])
bw_h  = pathlib.Path(sys.argv[2])
bw_c  = pathlib.Path(sys.argv[3])
mw_c  = pathlib.Path(sys.argv[4])
hid_c = pathlib.Path(sys.argv[5])
mem_c = pathlib.Path(sys.argv[6])
loc_c = pathlib.Path(sys.argv[7])
imu_c = pathlib.Path(sys.argv[8])
opt_c = pathlib.Path(sys.argv[9])
cfg_def_h = pathlib.Path(sys.argv[10])
cfg_loc_c = pathlib.Path(sys.argv[11])
cfg_h = pathlib.Path(sys.argv[12])
tp_c  = pathlib.Path(sys.argv[13])
mmt_c = pathlib.Path(sys.argv[14])

# 5a. ui/button_window.h & .cpp: hit-test touch + modalità input iOS (Touch senza simboli mouse/tastiera, Keyboard solo su tasto reale, Gamepad su controller)
if bw_h.exists() and bw_c.exists():
    bwh = bw_h.read_text(encoding="utf-8")
    if "HitTest(" not in bwh:
        bwh = bwh.replace(
            "static void Close();",
            "static void Close();\\n"
            "#if defined(MARATHON_IOS_PORT)\\n"
            "    enum class EIOSInputMode : int\\n"
            "    {\\n"
            "        Touch = 0,\\n"
            "        Keyboard = 1,\\n"
            "        Gamepad = 2\\n"
            "    };\\n"
            "    static inline EIOSInputMode s_iosInputMode = EIOSInputMode::Touch;\\n"
            "#endif\\n"
            "    static inline float s_hitMinX = 0.0f;\\n"
            "    static inline float s_hitMinY = 0.0f;\\n"
            "    static inline float s_hitMaxX = 0.0f;\\n"
            "    static inline float s_hitMaxY = 0.0f;\\n"
            "    static bool HitTest(float x, float y);"
        )
        bw_h.write_text(bwh, encoding="utf-8")
    bwc = bw_c.read_text(encoding="utf-8")
    if "ButtonWindow::HitTest" not in bwc:
        old_bw_inc = "#include <app.h>"
        new_bw_inc = (
            "#include <app.h>\\n"
            "#if defined(MARATHON_IOS_PORT)\\n"
            "#include <sdl_listener.h>\\n\\n"
            "class SDLEventListenerForIOSButtonMode : public SDLEventListener\\n"
            "{\\n"
            "public:\\n"
            "    bool OnSDLEvent(SDL_Event* event) override\\n"
            "    {\\n"
            "        if (!event || App::s_isInit)\\n"
            "            return false;\\n\\n"
            "        switch (event->type)\\n"
            "        {\\n"
            "            case SDL_EVENT_KEY_DOWN:\\n"
            "                ButtonWindow::s_iosInputMode = ButtonWindow::EIOSInputMode::Keyboard;\\n"
            "                break;\\n\\n"
            "            case SDL_EVENT_GAMEPAD_BUTTON_DOWN:\\n"
            "                ButtonWindow::s_iosInputMode = ButtonWindow::EIOSInputMode::Gamepad;\\n"
            "                break;\\n\\n"
            "            case SDL_EVENT_GAMEPAD_AXIS_MOTION:\\n"
            "                if (event->gaxis.value > 16384 || event->gaxis.value < -16384)\\n"
            "                    ButtonWindow::s_iosInputMode = ButtonWindow::EIOSInputMode::Gamepad;\\n"
            "                break;\\n\\n"
            "            case SDL_EVENT_FINGER_DOWN:\\n"
            "            case SDL_EVENT_FINGER_MOTION:\\n"
            "            case SDL_EVENT_MOUSE_BUTTON_DOWN:\\n"
            "            case SDL_EVENT_MOUSE_MOTION:\\n"
            "                ButtonWindow::s_iosInputMode = ButtonWindow::EIOSInputMode::Touch;\\n"
            "                break;\\n\\n"
            "            default:\\n"
            "                break;\\n"
            "        }\\n\\n"
            "        return false;\\n"
            "    }\\n"
            "}\\n"
            "g_sdlEventListenerForIOSButtonMode;\\n"
            "#endif"
        )
        assert old_bw_inc in bwc, "Failed to locate #include <app.h> in button_window.cpp"
        bwc = bwc.replace(old_bw_inc, new_bw_inc, 1)

        old_bw_locale = "    auto buttonLocale = &Localise(g_buttonKey);"
        new_bw_locale = (
            "    auto buttonLocale = &Localise(g_buttonKey);\\n"
            "#if defined(MARATHON_IOS_PORT)\\n"
            "    if (!App::s_isInit && s_iosInputMode == EIOSInputMode::Touch)\\n"
            "    {\\n"
            "        if (g_buttonKey == \\"Button_SelectBack\\" || g_buttonKey == \\"Button_Back\\")\\n"
            "        {\\n"
            "            buttonLocale = &Localise(\\"Common_Back\\");\\n"
            "        }\\n"
            "        else if (g_buttonKey == \\"Button_Cancel\\")\\n"
            "        {\\n"
            "            buttonLocale = &Localise(\\"Common_Cancel\\");\\n"
            "        }\\n"
            "        else if (g_buttonKey == \\"Button_SelectQuit\\")\\n"
            "        {\\n"
            "            buttonLocale = &Localise(\\"Common_Quit\\");\\n"
            "        }\\n"
            "        else\\n"
            "        {\\n"
            "            s_hitMinX = s_hitMinY = s_hitMaxX = s_hitMaxY = 0.0f;\\n"
            "            return;\\n"
            "        }\\n"
            "    }\\n"
            "#endif"
        )
        assert old_bw_locale in bwc, "Failed to locate buttonLocale in button_window.cpp"
        bwc = bwc.replace(old_bw_locale, new_bw_locale, 1)

        bwc = bwc.replace(
            "drawList->AddImage(g_upTexButtonWindow.get(), windowEdgeMin, windowEdgeMax, GET_UV_COORDS(windowEdgeUVs), windowColour);",
            "drawList->AddImage(g_upTexButtonWindow.get(), windowEdgeMin, windowEdgeMax, GET_UV_COORDS(windowEdgeUVs), windowColour);\\n"
            "    s_hitMinX = windowEdgeMin.x;\\n"
            "    s_hitMinY = windowEdgeMin.y;\\n"
            "    s_hitMaxX = windowStretchMax.x;\\n"
            "    s_hitMaxY = windowStretchMax.y;"
        )
        bwc = bwc.replace(
            "void ButtonWindow::Close()\\n{\\n    s_isVisible = false;\\n    g_buttonKey.clear();\\n}",
            "void ButtonWindow::Close()\\n{\\n    s_isVisible = false;\\n    s_hitMinX = s_hitMinY = s_hitMaxX = s_hitMaxY = 0.0f;\\n    g_buttonKey.clear();\\n}\\n\\n"
            "bool ButtonWindow::HitTest(float x, float y)\\n{\\n"
            "    if (!s_isVisible || s_hitMaxX <= s_hitMinX || s_hitMaxY <= s_hitMinY)\\n"
            "        return false;\\n"
            "    const float pad = 20.0f;\\n"
            "    return x >= (s_hitMinX - pad) && x <= (s_hitMaxX + pad) &&\\n"
            "           y >= (s_hitMinY - pad) && y <= (s_hitMaxY + pad);\\n"
            "}"
        )
        bw_c.write_text(bwc, encoding="utf-8")
        print("Patched button_window.{h,cpp} for touch-first iOS installer (no mouse/keyboard icons unless keyboard/controller is used).")

# 5b. ui/installer_wizard.cpp: tap diretto sulle scritte delle opzioni + tap su ButtonWindow Indietro + skip tutorial desktop + XISO/DLC picker mode
if wiz_p.exists():
    src = wiz_p.read_text(encoding="utf-8")
    if "MARATHON_IOS_DIRECT_TOUCH_UI" not in src:
        src = (
            "#if defined(MARATHON_IOS_PORT)\\n"
            "#define MARATHON_IOS_DIRECT_TOUCH_UI 1\\n"
            'extern "C" void MarathonIOS_MapWindowPointToImGui(float winX, float winY, float* outX, float* outY);\\n'
            "#endif\\n" + src
        )
        old_mouse = '''            case SDL_EVENT_MOUSE_BUTTON_DOWN:
            case SDL_EVENT_MOUSE_MOTION:
            {
                for (size_t i = 0; i < g_currentCursorRects.size(); i++)
                {
                    auto &currentRect = g_currentCursorRects[i];

                    if (ImGui::IsMouseHoveringRect(currentRect.first, currentRect.second, false))
                    {
                        newCursorIndex = int(i);

                        if (event->type == SDL_EVENT_MOUSE_BUTTON_DOWN && event->button.button == SDL_BUTTON_LEFT)
                            g_currentCursorAccepted = true;

                        break;
                    }
                }

                if (newCursorIndex < 0)
                    g_currentCursorIndex = -1;

                break;
            }'''
        new_mouse = '''            case SDL_EVENT_MOUSE_BUTTON_DOWN:
            case SDL_EVENT_MOUSE_MOTION:
            {
#if defined(MARATHON_IOS_PORT)
                float rawX = (event->type == SDL_EVENT_MOUSE_BUTTON_DOWN) ? event->button.x : event->motion.x;
                float rawY = (event->type == SDL_EVENT_MOUSE_BUTTON_DOWN) ? event->button.y : event->motion.y;
                float tapX = 0.0f, tapY = 0.0f;
                MarathonIOS_MapWindowPointToImGui(rawX, rawY, &tapX, &tapY);

                // Tap sul bottone "Indietro / Back / Cancel / Quit" in basso a destra
                if (event->type == SDL_EVENT_MOUSE_BUTTON_DOWN &&
                    event->button.button == SDL_BUTTON_LEFT &&
                    g_currentPage != WizardPage::InstallSucceeded &&
                    ButtonWindow::HitTest(tapX, tapY))
                {
                    g_currentCursorBack = true;
                    break;
                }

                // Hit-test a 2 passaggi: prima tap esatto sulla scritta/pill dell'opzione, poi margine touch verticale sul più vicino
                int exactIdx = -1;
                for (size_t i = 0; i < g_currentCursorRects.size(); i++)
                {
                    auto &currentRect = g_currentCursorRects[i];
                    if (tapX >= currentRect.first.x && tapX <= currentRect.second.x &&
                        tapY >= currentRect.first.y && tapY <= currentRect.second.y)
                    {
                        exactIdx = int(i);
                        break;
                    }
                }
                if (exactIdx < 0)
                {
                    const float touchPadY = 10.0f;
                    float bestDist = FLT_MAX;
                    for (size_t i = 0; i < g_currentCursorRects.size(); i++)
                    {
                        auto &currentRect = g_currentCursorRects[i];
                        if (tapX >= currentRect.first.x && tapX <= currentRect.second.x &&
                            tapY >= (currentRect.first.y - touchPadY) && tapY <= (currentRect.second.y + touchPadY))
                        {
                            float centerY = (currentRect.first.y + currentRect.second.y) * 0.5f;
                            float dist = std::abs(tapY - centerY);
                            if (dist < bestDist)
                            {
                                bestDist = dist;
                                exactIdx = int(i);
                            }
                        }
                    }
                }
                if (exactIdx >= 0)
                {
                    newCursorIndex = exactIdx;
                    if (event->type == SDL_EVENT_MOUSE_BUTTON_DOWN && event->button.button == SDL_BUTTON_LEFT)
                        g_currentCursorAccepted = true;
                }
                if (newCursorIndex < 0 && event->type == SDL_EVENT_MOUSE_BUTTON_DOWN)
                    g_currentCursorIndex = -1;
#else
                for (size_t i = 0; i < g_currentCursorRects.size(); i++)
                {
                    auto &currentRect = g_currentCursorRects[i];
                    if (ImGui::IsMouseHoveringRect(currentRect.first, currentRect.second, false))
                    {
                        newCursorIndex = int(i);
                        if (event->type == SDL_EVENT_MOUSE_BUTTON_DOWN && event->button.button == SDL_BUTTON_LEFT)
                            g_currentCursorAccepted = true;
                        break;
                    }
                }
                if (newCursorIndex < 0)
                    g_currentCursorIndex = -1;
#endif
                break;
            }'''
        assert old_mouse in src, "Failed to locate SDL_EVENT_MOUSE_BUTTON_DOWN in installer_wizard.cpp"
        src = src.replace(old_mouse, new_mouse, 1)

        # Reset cursore quando si cambia pagina su iOS (nessuna evidenziazione fantasma)
        src = src.replace(
            "static void SetCurrentPage(WizardPage page)\\n{\\n    g_currentPage = page;",
            "static void SetCurrentPage(WizardPage page)\\n{\\n    g_currentPage = page;\\n#if defined(MARATHON_IOS_PORT)\\n    g_currentCursorIndex = -1;\\n    g_currentCursorAccepted = false;\\n#endif",
            1
        )
        # Salta i popup tutorial mouse desktop su iOS così "Aggiungi file" apre subito il selettore XISO/File iOS
        src = src.replace(
            "    NFD_Init();",
            "    NFD_Init();\\n#if defined(MARATHON_IOS_PORT)\\n    g_pickerTutorialCleared[0] = true;\\n    g_pickerTutorialCleared[1] = true;\\n#endif",
            1
        )
        # Imposta modalità picker iOS (XISO diretto in SelectGame vs DLC separati in SelectDLC)
        old_open = "result = NFD_OpenDialogMultipleN(&pathSet, nullptr, 0, nullptr);"
        new_open = '''#if defined(MARATHON_IOS_PORT)
        MarathonIOS_SetPickerMode(
            g_currentPage == WizardPage::SelectDLC
                ? MARATHON_IOS_PICKER_MODE_DLC_SEPARATE
                : MARATHON_IOS_PICKER_MODE_GAME_XISO
        );
#endif
        result = NFD_OpenDialogMultipleN(&pathSet, nullptr, 0, nullptr);'''
        assert old_open in src, "Failed to locate NFD_OpenDialogMultipleN in installer_wizard.cpp"
        src = src.replace(old_open, new_open, 1)

        # Rimuovi il bottone "Aggiungi cartella" (non supportato su iOS) sia in SelectGame che in SelectDLC
        # e sposta "Aggiungi file" allo slot 1 (subito sopra Continua/Salta, senza buchi vuoti).
        old_picker_btns = '''    static auto s_isAddFilesHovered = false;
    static auto s_isAddFolderHovered = false;

    auto isAddFilesPressed = DrawButton(GetNavButtonPosition(originMin, originMax, 2), Localise("Installer_Button_AddFiles").c_str(), s_isAddFilesHovered, true);
    auto isAddFolderPressed = DrawButton(GetNavButtonPosition(originMin, originMax, 1), Localise("Installer_Button_AddFolder").c_str(), s_isAddFolderHovered, true);

    if (isAddFilesPressed)
        PickerShow(false);

    if (isAddFolderPressed)
        PickerShow(true);'''
        new_picker_btns = '''#if defined(MARATHON_IOS_PORT)
    static auto s_isAddFilesHovered = false;

    auto isAddFilesPressed = DrawButton(GetNavButtonPosition(originMin, originMax, 1), Localise("Installer_Button_AddFiles").c_str(), s_isAddFilesHovered, true);

    if (isAddFilesPressed)
        PickerShow(false);
#else
    static auto s_isAddFilesHovered = false;
    static auto s_isAddFolderHovered = false;

    auto isAddFilesPressed = DrawButton(GetNavButtonPosition(originMin, originMax, 2), Localise("Installer_Button_AddFiles").c_str(), s_isAddFilesHovered, true);
    auto isAddFolderPressed = DrawButton(GetNavButtonPosition(originMin, originMax, 1), Localise("Installer_Button_AddFolder").c_str(), s_isAddFolderHovered, true);

    if (isAddFilesPressed)
        PickerShow(false);

    if (isAddFolderPressed)
        PickerShow(true);
#endif'''
        assert old_picker_btns in src, "Failed to locate DrawSourcePickerPage buttons in installer_wizard.cpp"
        src = src.replace(old_picker_btns, new_picker_btns, 1)

        wiz_p.write_text(src, encoding="utf-8")
        print("Patched installer_wizard.cpp: direct 1-tap touch options, tappable Back button, instant iOS XISO picker, removed Add Folder button.")

# 5c. ui/message_window.cpp: tap diretto 1-touch sui pulsanti OK / Sì / No / Conflitto Cloud (anche in-game!) + supporto 3 pulsanti + SFX window_open
if mw_c.exists():
    msrc = mw_c.read_text(encoding="utf-8")
    if "MARATHON_IOS_MSG_TOUCH" not in msrc:
        msrc = (
            "#if defined(MARATHON_IOS_PORT)\\n"
            "#define MARATHON_IOS_MSG_TOUCH 1\\n"
            "#include <ui/button_window.h>\\n"
            'extern "C" void MarathonIOS_MapWindowPointToImGui(float winX, float winY, float* outX, float* outY);\\n'
            "static constexpr double kIOSMsgOpenCooldownSec = 0.22;\\n"
            "static std::vector<std::pair<ImVec2, ImVec2>> g_iosMsgButtonRects{};\\n"
            "static bool g_iosMsgTouchAccepted = false;\\n"
            "static bool g_iosMsgTouchDeclined = false;\\n"
            "static double g_iosMsgOpenTime = 0.0;\\n"
            "static bool g_iosMsgWaitForRelease = false;\\n"
            "static bool g_iosMsgPrevSouthDown = false;\\n"
            "static bool g_iosMsgPrevWestDown = false;\\n"
            "static bool g_iosMsgPrevEastDown = false;\\n"
            "static bool g_iosMsgPrevStartDown = false;\\n"
            "#endif\\n" + msrc
        )
        old_mw_guard = '''        if (App::s_isInit || !MessageWindow::s_isVisible || !HID::IsInputAllowed())
            return false;'''
        new_mw_guard = '''        if (!MessageWindow::s_isVisible || !HID::IsInputAllowed())
            return false;
#if defined(MARATHON_IOS_PORT)
        if (App::s_isInit && event->type != SDL_EVENT_MOUSE_BUTTON_DOWN)
            return false;
#else
        if (App::s_isInit)
            return false;
#endif'''
        assert old_mw_guard in msrc, "Failed to locate OnSDLEvent guard in message_window.cpp"
        msrc = msrc.replace(old_mw_guard, new_mw_guard, 1)

        old_mw_click = '''            case SDL_EVENT_MOUSE_BUTTON_DOWN:
            {
                // Only accept left mouse button.
                if (event->button.button != SDL_BUTTON_LEFT)
                    break;

                // Only accept mouse buttons when an item is selected.
                if (g_selectedRowIndex == -1)
                    break;

                g_isAccepted = true;

                break;
            }'''
        new_mw_click = '''            case SDL_EVENT_MOUSE_BUTTON_DOWN:
            {
                if (event->button.button != SDL_BUTTON_LEFT)
                    break;
#if defined(MARATHON_IOS_PORT)
                if (App::s_isInit &&
                    (g_iosMsgWaitForRelease || (ImGui::GetTime() - g_iosMsgOpenTime) < kIOSMsgOpenCooldownSec))
                {
                    break;
                }
                float tapX = 0.0f, tapY = 0.0f;
                MarathonIOS_MapWindowPointToImGui(event->button.x, event->button.y, &tapX, &tapY);
                const float padY = 12.0f;
                bool hit = false;
                for (size_t i = 0; i < g_iosMsgButtonRects.size(); i++)
                {
                    auto& r = g_iosMsgButtonRects[i];
                    if (tapX >= r.first.x && tapX <= r.second.x &&
                        tapY >= (r.first.y - padY) && tapY <= (r.second.y + padY))
                    {
                        g_selectedRowIndex = int(i);
                        g_isAccepted = true;
                        g_iosMsgTouchAccepted = true;
                        hit = true;
                        break;
                    }
                }
                if (!hit && ButtonWindow::HitTest(tapX, tapY))
                {
                    g_isDeclined = true;
                    g_iosMsgTouchDeclined = true;
                }
#else
                if (g_selectedRowIndex == -1)
                    break;

                g_isAccepted = true;
#endif
                break;
            }'''
        assert old_mw_click in msrc, "Failed to locate SDL_EVENT_MOUSE_BUTTON_DOWN in message_window.cpp"
        msrc = msrc.replace(old_mw_click, new_mw_click, 1)

        old_mw_pad = '''            g_isAccepted = rPadState.IsPressed(Sonicteam::SoX::Input::PadButton_South) ||
                           rPadState.IsPressed(Sonicteam::SoX::Input::PadButton_West);

            g_isDeclined = rPadState.IsPressed(Sonicteam::SoX::Input::PadButton_East);

            if (peripheralType == HID::PeripheralType::Keyboard)
                g_isAccepted = g_isAccepted || rPadState.IsPressed(Sonicteam::SoX::Input::PadButton_Start);
        }
    }'''
        new_mw_pad = '''#if defined(MARATHON_IOS_PORT)
            const double elapsedSinceOpen = ImGui::GetTime() - g_iosMsgOpenTime;
            const bool southDown = rPadState.IsDown(Sonicteam::SoX::Input::PadButton_South) ||
                                   rPadState.IsPressed(Sonicteam::SoX::Input::PadButton_South);
            const bool westDown  = rPadState.IsDown(Sonicteam::SoX::Input::PadButton_West) ||
                                   rPadState.IsPressed(Sonicteam::SoX::Input::PadButton_West);
            const bool eastDown  = rPadState.IsDown(Sonicteam::SoX::Input::PadButton_East) ||
                                   rPadState.IsPressed(Sonicteam::SoX::Input::PadButton_East);
            const bool startDown = (peripheralType == HID::PeripheralType::Keyboard) &&
                                   (rPadState.IsDown(Sonicteam::SoX::Input::PadButton_Start) ||
                                    rPadState.IsPressed(Sonicteam::SoX::Input::PadButton_Start));
            const bool anyActionDown = southDown || westDown || eastDown || startDown;

            if (g_iosMsgWaitForRelease)
            {
                if (!anyActionDown && elapsedSinceOpen >= kIOSMsgOpenCooldownSec)
                    g_iosMsgWaitForRelease = false;
                g_isAccepted = false;
                g_isDeclined = false;
                g_iosMsgTouchAccepted = false;
                g_iosMsgTouchDeclined = false;
            }
            else if (elapsedSinceOpen < kIOSMsgOpenCooldownSec)
            {
                g_isAccepted = false;
                g_isDeclined = false;
                g_iosMsgTouchAccepted = false;
                g_iosMsgTouchDeclined = false;
            }
            else
            {
                const bool southEdge = southDown && !g_iosMsgPrevSouthDown;
                const bool westEdge  = westDown  && !g_iosMsgPrevWestDown;
                const bool eastEdge  = eastDown  && !g_iosMsgPrevEastDown;
                const bool startEdge = startDown && !g_iosMsgPrevStartDown;

                g_isAccepted = southEdge || westEdge || startEdge;
                g_isDeclined = eastEdge;
            }

            g_iosMsgPrevSouthDown = southDown;
            g_iosMsgPrevWestDown  = westDown;
            g_iosMsgPrevEastDown  = eastDown;
            g_iosMsgPrevStartDown = startDown;
#else
            g_isAccepted = rPadState.IsPressed(Sonicteam::SoX::Input::PadButton_South) ||
                           rPadState.IsPressed(Sonicteam::SoX::Input::PadButton_West);

            g_isDeclined = rPadState.IsPressed(Sonicteam::SoX::Input::PadButton_East);

            if (peripheralType == HID::PeripheralType::Keyboard)
                g_isAccepted = g_isAccepted || rPadState.IsPressed(Sonicteam::SoX::Input::PadButton_Start);
#endif
        }
#if defined(MARATHON_IOS_PORT)
        if (!g_iosMsgWaitForRelease && (ImGui::GetTime() - g_iosMsgOpenTime) >= kIOSMsgOpenCooldownSec)
        {
            if (g_iosMsgTouchAccepted)
            {
                g_isAccepted = true;
                g_iosMsgTouchAccepted = false;
            }
            if (g_iosMsgTouchDeclined)
            {
                g_isDeclined = true;
                g_iosMsgTouchDeclined = false;
            }
        }
        else
        {
            g_iosMsgTouchAccepted = false;
            g_iosMsgTouchDeclined = false;
        }
#endif
    }'''
        assert old_mw_pad in msrc, "Failed to locate App::s_isInit input block in message_window.cpp"
        msrc = msrc.replace(old_mw_pad, new_mw_pad, 1)

        old_sel_max = '''    ImVec2 selMax = { msgMax.x, selMin.y + Scale(128, true) };'''
        new_sel_max = '''    ImVec2 selMax = { msgMax.x, selMin.y + Scale(g_buttons.size() >= 3 ? 166 : 128, true) };'''
        assert old_sel_max in msrc, "Failed to locate selMax in message_window.cpp"
        msrc = msrc.replace(old_sel_max, new_sel_max, 1)

        old_mw_open = '''        ResetSelection();

        g_isAwaitingResult = true;'''
        new_mw_open = '''        ResetSelection();
        g_result = -1;
#if defined(MARATHON_IOS_PORT)
        g_isAccepted = false;
        g_isDeclined = false;
        g_iosMsgTouchAccepted = false;
        g_iosMsgTouchDeclined = false;
        g_iosMsgOpenTime = ImGui::GetTime();
        g_iosMsgWaitForRelease = App::s_isInit;
        g_iosMsgPrevSouthDown = true;
        g_iosMsgPrevWestDown = true;
        g_iosMsgPrevEastDown = true;
        g_iosMsgPrevStartDown = true;
        if (App::s_isInit)
            Game_PlaySound("window_open");
#endif

        g_isAwaitingResult = true;'''
        assert old_mw_open in msrc, "Failed to locate ResetSelection() in MessageWindow::Open"
        msrc = msrc.replace(old_mw_open, new_mw_open, 1)

        old_mw_loop = '''    for (auto& button : g_buttons)
        DrawButton(rowCount++, windowMarginY, itemPadding, itemWidth, itemHeight, button);'''
        new_mw_loop = '''#if defined(MARATHON_IOS_PORT)
    g_iosMsgButtonRects.clear();
    {
        auto clipMin = drawList->GetClipRectMin();
        auto clipMax = drawList->GetClipRectMax();
        for (int i = 0; i < static_cast<int>(g_buttons.size()); i++)
        {
            float y0 = clipMin.y + windowMarginY + (itemHeight + itemPadding) * i;
            g_iosMsgButtonRects.emplace_back(ImVec2(clipMin.x, y0), ImVec2(clipMax.x, y0 + itemHeight));
        }
    }
#endif
    for (auto& button : g_buttons)
        DrawButton(rowCount++, windowMarginY, itemPadding, itemWidth, itemHeight, button);'''
        assert old_mw_loop in msrc, "Failed to locate DrawButton loop in message_window.cpp"
        msrc = msrc.replace(old_mw_loop, new_mw_loop, 1)

        # Non resettare g_selectedRowIndex su iOS se g_isAccepted è già stato confermato dal tap diretto!
        msrc = msrc.replace(
            "        // Invalidate index if the mouse cursor is outside of the list box.\\n        if (!ImGui::IsMouseHoveringRect(listMin, listMax, false))\\n            g_selectedRowIndex = -1;",
            "        // Invalidate index if the mouse cursor is outside of the list box.\\n        if (!g_isAccepted && !ImGui::IsMouseHoveringRect(listMin, listMax, false))\\n            g_selectedRowIndex = -1;",
            1
        )
        mw_c.write_text(msrc, encoding="utf-8")
        print("Patched message_window.cpp for direct 1-tap smartphone dialog confirmation (installer + in-game 3-button dialogs).")

# 5d. hid/hid.cpp: cabla il virtual controller Sonic '06 (P1 + P2 LAN) + rumble CoreHaptics/WS e non blocca mai l'input su iOS
if hid_c.exists():
    hsrc = hid_c.read_text(encoding="utf-8")
    if "MARATHON_IOS_VIRTUAL_GAMEPAD" not in hsrc:
        assert '#include "hid.h"' in hsrc, "Failed to locate #include \\"hid.h\\" in hid/hid.cpp"
        hsrc = hsrc.replace(
            '#include "hid.h"',
            '#include "hid.h"\\n'
            '#if defined(MARATHON_IOS_PORT)\\n'
            '#define MARATHON_IOS_VIRTUAL_GAMEPAD 1\\n'
            '#include <algorithm>\\n'
            '#include <cstdlib>\\n'
            '#include <ios_virtual_controller.h>\\n'
            '#include <ios_p2_server.h>\\n'
            'static inline int16_t MergeTouchAxis(int16_t phys, int16_t virt)\\n'
            '{\\n'
            '    return (std::abs(static_cast<int>(virt)) > std::abs(static_cast<int>(phys))) ? virt : phys;\\n'
            '}\\n'
            '#endif',
            1
        )
        old_get_state = '''        if (const auto pUser = GetManager()->GetUser(in_userIndex))
        {
            XAMINPUT_STATE state
            {
                .dwPacketNumber = packetNumber++,
                .Gamepad = pUser->GetState()
            };

            *out_pState = state;

            return true;
        }

        return false;'''
        new_get_state = '''        XAMINPUT_GAMEPAD gamepad{};
        bool hasUser = false;
#if defined(MARATHON_IOS_PORT)
        auto mergePad = [&](const MarathonTouchGamepadState& pad)
        {
            gamepad.wButtons |= static_cast<uint16_t>(pad.buttons & 0xFFFFu);
            gamepad.bLeftTrigger = std::max(gamepad.bLeftTrigger, pad.leftTrigger);
            gamepad.bRightTrigger = std::max(gamepad.bRightTrigger, pad.rightTrigger);
            gamepad.sThumbLX = MergeTouchAxis(gamepad.sThumbLX, pad.thumbLX);
            gamepad.sThumbLY = MergeTouchAxis(gamepad.sThumbLY, pad.thumbLY);
            gamepad.sThumbRX = MergeTouchAxis(gamepad.sThumbRX, pad.thumbRX);
            gamepad.sThumbRY = MergeTouchAxis(gamepad.sThumbRY, pad.thumbRY);
            hasUser = true;
        };

        auto mergeSDLGamepads = [&](uint32_t userIdx) -> bool
        {
            bool foundGamepad = false;
            if (const auto pUser = GetManager()->GetUser(userIdx))
            {
                pUser->Walk([&](IPeripheral* in_pNode) -> bool
                {
                    if (!in_pNode || !in_pNode->GetActive() || in_pNode->GetType() != PeripheralType::Gamepad)
                        return true;
                    const auto sdlState = in_pNode->GetState();
                    gamepad.wButtons |= sdlState.wButtons;
                    gamepad.bLeftTrigger = std::max(gamepad.bLeftTrigger, sdlState.bLeftTrigger);
                    gamepad.bRightTrigger = std::max(gamepad.bRightTrigger, sdlState.bRightTrigger);
                    gamepad.sThumbLX = MergeTouchAxis(gamepad.sThumbLX, sdlState.sThumbLX);
                    gamepad.sThumbLY = MergeTouchAxis(gamepad.sThumbLY, sdlState.sThumbLY);
                    gamepad.sThumbRX = MergeTouchAxis(gamepad.sThumbRX, sdlState.sThumbRX);
                    gamepad.sThumbRY = MergeTouchAxis(gamepad.sThumbRY, sdlState.sThumbRY);
                    hasUser = true;
                    foundGamepad = true;
                    return true;
                });
            }
            return foundGamepad;
        };

        // While the native Generic Controller Button Remapper modal is open, keep game input neutral
        // so pressing controller buttons to assign actions never activates game menus behind the modal.
        if (MarathonIOS_IsGenericButtonMapperOpen())
        {
            hasUser = (in_userIndex == 0);
        }
        else if (in_userIndex == 0)
        {
            const int inputDev = MarathonIOS_GetInputDevice();
            const int tvOverride = MarathonIOS_GetTVControllerOverride();
            const bool useTouchP1 = (tvOverride == 1) || (tvOverride == 0 && inputDev == MARATHON_INPUT_TOUCH);
            const bool useKbmP1 = (tvOverride == 0 && inputDev == MARATHON_INPUT_KEYBOARD_MOUSE);
            if (useTouchP1)
            {
                // Touch (or TV Mode Virtual Controller) is primary Player 1; any connected physical controller belongs to Player 2!
                MarathonTouchGamepadState vpad{};
                MarathonIOS_GetVirtualControllerState(&vpad);
                mergePad(vpad);
            }
            else if (useKbmP1)
            {
                MarathonTouchGamepadState kbm{};
                if (MarathonIOS_GetPhysicalPlayerState(0, &kbm))
                {
                    mergePad(kbm);
                }
                if (MarathonIOS_HasKeyboardOrMouse())
                {
                    if (const auto pUser = GetManager()->GetUser(0))
                    {
                        auto sdlState = pUser->GetState();
                        gamepad.wButtons |= sdlState.wButtons;
                        gamepad.bLeftTrigger = std::max(gamepad.bLeftTrigger, sdlState.bLeftTrigger);
                        gamepad.bRightTrigger = std::max(gamepad.bRightTrigger, sdlState.bRightTrigger);
                        gamepad.sThumbLX = MergeTouchAxis(gamepad.sThumbLX, sdlState.sThumbLX);
                        gamepad.sThumbLY = MergeTouchAxis(gamepad.sThumbLY, sdlState.sThumbLY);
                        gamepad.sThumbRX = MergeTouchAxis(gamepad.sThumbRX, sdlState.sThumbRX);
                        gamepad.sThumbRY = MergeTouchAxis(gamepad.sThumbRY, sdlState.sThumbRY);
                        hasUser = true;
                    }
                }
                else
                {
                    // Zero-soft-lock fallback to Touch if no keyboard/mouse is connected
                    MarathonTouchGamepadState vpad{};
                    MarathonIOS_GetVirtualControllerState(&vpad);
                    mergePad(vpad);
                }
            }
            else
            {
                // External controller selected for P1 (Xbox / PS / Generic with optional custom map).
                // Dual-path read: Apple GCController + SDL3 GamepadSDL (when not using custom generic remap)
                // so a controller is NEVER locked out if either path lags or re-enumerates.
                bool hasPhys = false;
                MarathonTouchGamepadState phys{};
                if (MarathonIOS_GetPhysicalPlayerState(0, &phys))
                {
                    mergePad(phys);
                    hasPhys = true;
                }
                if (!(inputDev == MARATHON_INPUT_GENERIC && MarathonIOS_HasCustomGenericButtonMap()))
                {
                    if (mergeSDLGamepads(0))
                        hasPhys = true;
                }
                MarathonTouchGamepadState vpad{};
                MarathonIOS_GetVirtualControllerState(&vpad);
                const bool hasTouchActivity = (vpad.buttons != 0) || (vpad.leftTrigger != 0) || (vpad.rightTrigger != 0) ||
                                              (vpad.thumbLX != 0) || (vpad.thumbLY != 0) || (vpad.thumbRX != 0) || (vpad.thumbRY != 0);
                if (!hasPhys || hasTouchActivity)
                {
                    mergePad(vpad);
                }
            }
        }
        else if (in_userIndex == 1)
        {
            // Player 2 physical controller (auto-assigned when P1 is Touch/KB+M, or 2nd controller when P1 is controller;
            // P2 Generic controller ALWAYS uses classic Xbox button mapping!)
            MarathonTouchGamepadState p2Phys{};
            if (MarathonIOS_GetPhysicalPlayerState(1, &p2Phys))
            {
                mergePad(p2Phys);
            }
            if (MarathonIOS_P2IsConnected())
            {
                MarathonTouchGamepadState p2pad{};
                MarathonIOS_P2GetState(&p2pad);
                mergePad(p2pad);
            }
        }
#else
        if (const auto pUser = GetManager()->GetUser(in_userIndex))
        {
            gamepad = pUser->GetState();
            hasUser = true;
        }
#endif
        if (hasUser)
        {
            XAMINPUT_STATE state
            {
                .dwPacketNumber = packetNumber++,
                .Gamepad = gamepad
            };

            *out_pState = state;

            return true;
        }

        return false;'''
        assert old_get_state in hsrc, "Failed to locate HID::GetState body in hid/hid.cpp"
        hsrc = hsrc.replace(old_get_state, new_get_state, 1)

        old_set_state = '''        if (const auto pUser = GetManager()->GetUser(in_userIndex))
        {
            pUser->SetVibration(*in_pVibration);
            return true;
        }

        return false;'''
        new_set_state = '''#if defined(MARATHON_IOS_PORT)
        if (!MarathonIOS_GetControllerVibrationEnabled())
            return true;
        if (in_userIndex == 0)
        {
            if (MarathonIOS_HasPhysicalController())
                MarathonIOS_SetPhysicalPlayerRumble(0, in_pVibration->wLeftMotorSpeed, in_pVibration->wRightMotorSpeed);
            if (!MarathonIOS_HasPhysicalPlayer(0))
                MarathonIOS_TriggerHapticRumble(in_pVibration->wLeftMotorSpeed, in_pVibration->wRightMotorSpeed);
            return true;
        }
        else if (in_userIndex == 1)
        {
            bool handledP2 = false;
            if (MarathonIOS_HasPhysicalPlayer(1))
            {
                MarathonIOS_SetPhysicalPlayerRumble(1, in_pVibration->wLeftMotorSpeed, in_pVibration->wRightMotorSpeed);
                handledP2 = true;
            }
            if (MarathonIOS_P2IsConnected())
            {
                MarathonIOS_P2SetRumble(in_pVibration->wLeftMotorSpeed, in_pVibration->wRightMotorSpeed);
                handledP2 = true;
            }
            if (handledP2) return true;
        }
#endif
        if (const auto pUser = GetManager()->GetUser(in_userIndex))
        {
            pUser->SetVibration(*in_pVibration);
            return true;
        }

#if defined(MARATHON_IOS_PORT)
        return (in_userIndex == 0) || (in_userIndex == 1 && (MarathonIOS_HasPhysicalPlayer(1) || MarathonIOS_P2IsConnected()));
#else
        return false;
#endif'''
        assert old_set_state in hsrc, "Failed to locate HID::SetState body in hid/hid.cpp"
        hsrc = hsrc.replace(old_set_state, new_set_state, 1)

        old_get_caps = '''        if (const auto pUser = GetManager()->GetUser(in_userIndex))
        {
            XAMINPUT_CAPABILITIES capabilities
            {
                .Type = XAMINPUT_DEVTYPE_GAMEPAD,
                .SubType = XAMINPUT_DEVSUBTYPE_GAMEPAD,
                .Flags = 0,
                .Gamepad = pUser->GetState(),
                .Vibration = pUser->GetVibration()
            };

            *out_pCapabilities = capabilities;

            return true;
        }

        return false;'''
        new_get_caps = '''#if defined(MARATHON_IOS_PORT)
        if (in_userIndex == 0 || (in_userIndex == 1 && (MarathonIOS_HasPhysicalPlayer(1) || MarathonIOS_P2IsConnected())))
        {
            XAMINPUT_CAPABILITIES capabilities
            {
                .Type = XAMINPUT_DEVTYPE_GAMEPAD,
                .SubType = XAMINPUT_DEVSUBTYPE_GAMEPAD,
                .Flags = 0,
                .Gamepad = {},
                .Vibration = { 0xFFFF, 0xFFFF }
            };

            *out_pCapabilities = capabilities;

            return true;
        }
#endif
        if (const auto pUser = GetManager()->GetUser(in_userIndex))
        {
            XAMINPUT_CAPABILITIES capabilities
            {
                .Type = XAMINPUT_DEVTYPE_GAMEPAD,
                .SubType = XAMINPUT_DEVSUBTYPE_GAMEPAD,
                .Flags = 0,
                .Gamepad = pUser->GetState(),
                .Vibration = pUser->GetVibration()
            };

            *out_pCapabilities = capabilities;

            return true;
        }

        return false;'''
        if old_get_caps in hsrc:
            hsrc = hsrc.replace(old_get_caps, new_get_caps, 1)

        hsrc = hsrc.replace(
            "return GameWindow::s_isFocused || Config::AllowBackgroundInput;",
            "#if defined(MARATHON_IOS_PORT)\\n        return true;\\n#else\\n        return GameWindow::s_isFocused || Config::AllowBackgroundInput;\\n#endif",
            1
        )
        hid_c.write_text(hsrc, encoding="utf-8")
        print("Patched hid/hid.cpp: wired multi-device input router (Touch P1 + Phys P2 + Xbox/PS/Switch/Generic/KB+M) + rumble + capabilities.")

# 5d-bis. hid/driver/sdl/peripheral/gamepad_sdl.h:
# Prevent upstream SDL_SetGamepadLED (triggered by AI buddies/amigos walking past the camera)
# from overwriting our calibrated iOS GameController LED driven by the Life-Counter HUD character.
gamepad_sdl_h = hid_c.parent / "driver" / "sdl" / "peripheral" / "gamepad_sdl.h"
if gamepad_sdl_h.exists():
    gsrc = gamepad_sdl_h.read_text(encoding="utf-8")
    if "MARATHON_IOS_NATIVE_LED" not in gsrc:
        old_sdl_led = "SDL_SetGamepadLED(GetContext<SDL_Gamepad>(), r, g, b);"
        new_sdl_led = (
            "#if !defined(MARATHON_IOS_PORT)\\n"
            "        SDL_SetGamepadLED(GetContext<SDL_Gamepad>(), r, g, b);\\n"
            "#else\\n"
            "        // MARATHON_IOS_NATIVE_LED: iOS GameController (HUDMainDisplay::m_Character) owns LED color.\\n"
            "        (void)r; (void)g; (void)b;\\n"
            "#endif"
        )
        assert old_sdl_led in gsrc, "Failed to locate SDL_SetGamepadLED in hid/driver/sdl/peripheral/gamepad_sdl.h"
        gsrc = gsrc.replace(old_sdl_led, new_sdl_led)
        gamepad_sdl_h.write_text(gsrc, encoding="utf-8")
        print("Patched hid/driver/sdl/peripheral/gamepad_sdl.h: disabled upstream SDL_SetGamepadLED on iOS (MARATHON_IOS_NATIVE_LED).")

# 5d-bis. hid/event/loading_led_event.h: route Story/Stage loading screen character LED directly into iOS GameController
# so selecting Silver's Story or Shadow's Story turns the DualSense lightbar Cyan/Red immediately on loading & intro cutscenes.
loading_led_h = hid_c.parent / "event" / "loading_led_event.h"
if loading_led_h.exists():
    llsrc = loading_led_h.read_text(encoding="utf-8")
    if "MARATHON_IOS_LOADING_LED" not in llsrc:
        assert '#include <hid/hid.h>' in llsrc, "Failed to locate #include <hid/hid.h> in hid/event/loading_led_event.h"
        llsrc = llsrc.replace(
            '#include <hid/hid.h>',
            '#include <hid/hid.h>\\n#if defined(MARATHON_IOS_PORT)\\n#include <ios_virtual_controller.h>\\n#include <string_view>\\n#endif',
            1
        )
        old_prefix_call = "            GetManager()->BroadcastMessage<MsgSetCharacterLED>(GetCharacter(in_pThis));"
        new_prefix_call = '''            const char* pLoadChar = GetCharacter(in_pThis);
            GetManager()->BroadcastMessage<MsgSetCharacterLED>(pLoadChar);
#if defined(MARATHON_IOS_PORT)
            // MARATHON_IOS_LOADING_LED: sync calibrated iOS controller lightbar on loading screen & intro cutscenes.
            if (pLoadChar != nullptr)
            {
                const std::string_view ch(pLoadChar);
                if (ch == "shadow")
                {
                    MarathonIOS_SetCharacterTheme(MARATHON_THEME_SHADOW);
                    MarathonIOS_SetHUDCharacter(MARATHON_HUD_CHAR_SHADOW);
                }
                else if (ch == "silver")
                {
                    MarathonIOS_SetCharacterTheme(MARATHON_THEME_SILVER);
                    MarathonIOS_SetHUDCharacter(MARATHON_HUD_CHAR_SILVER);
                }
                else if (ch == "tails")
                {
                    MarathonIOS_SetCharacterTheme(MARATHON_THEME_SONIC);
                    MarathonIOS_SetHUDCharacter(MARATHON_HUD_CHAR_TAILS);
                }
                else if (ch == "rouge")
                {
                    MarathonIOS_SetCharacterTheme(MARATHON_THEME_SHADOW);
                    MarathonIOS_SetHUDCharacter(MARATHON_HUD_CHAR_ROUGE);
                }
                else if (ch == "blaze")
                {
                    MarathonIOS_SetCharacterTheme(MARATHON_THEME_SILVER);
                    MarathonIOS_SetHUDCharacter(MARATHON_HUD_CHAR_BLAZE);
                }
                else
                {
                    MarathonIOS_SetCharacterTheme(MARATHON_THEME_SONIC);
                    MarathonIOS_SetHUDCharacter(MARATHON_HUD_CHAR_SONIC);
                }
            }
#endif'''
        assert old_prefix_call in llsrc, "Failed to locate BroadcastMessage<MsgSetCharacterLED> in hid/event/loading_led_event.h"
        llsrc = llsrc.replace(old_prefix_call, new_prefix_call, 1)
        loading_led_h.write_text(llsrc, encoding="utf-8")
        print("Patched hid/event/loading_led_event.h: routed loading-screen character LED to iOS GameController (MARATHON_IOS_LOADING_LED).")

# 5e. kernel/memory.cpp: FIX CRASH IMMEDIATO SU FEATHER (mmap restituisce MAP_FAILED = (void*)-1, NON nullptr!)
#     + Safe MADV_FREE Jetsam page reclamation on decommitted 64KB virtual pages & freed >=64KB physical blocks (post-c479536).
if mem_c.exists():
    ksrc = mem_c.read_text(encoding="utf-8")
    if "MARATHON_IOS_MMAP_GUARD" not in ksrc:
        old_mmap_new = '''    base = (uint8_t*)mmap((void*)DEFAULT_HOST_MEMORY_BEGIN, PPC_MEMORY_SIZE, PROT_READ | PROT_WRITE, MAP_ANON | MAP_PRIVATE, -1, 0);

    if (base == (uint8_t*)MAP_FAILED)
        base = (uint8_t*)mmap(nullptr, PPC_MEMORY_SIZE, PROT_READ | PROT_WRITE, MAP_ANON | MAP_PRIVATE, -1, 0);

    if (base == nullptr)
        return;'''
        new_mmap_new = '''    // MARATHON_IOS_MMAP_GUARD: mmap() restituisce MAP_FAILED ((void*)-1), non nullptr!
    // Senza questo controllo, su Feather senza EVA entitlement il costruttore statico scriveva a (void*)-1 crashando prima di main().
    base = (uint8_t*)mmap((void*)DEFAULT_HOST_MEMORY_BEGIN, PPC_MEMORY_SIZE, PROT_READ | PROT_WRITE, MAP_ANON | MAP_PRIVATE, -1, 0);
    if (base == (uint8_t*)MAP_FAILED)
        base = (uint8_t*)mmap(nullptr, PPC_MEMORY_SIZE, PROT_READ | PROT_WRITE, MAP_ANON | MAP_PRIVATE, -1, 0);

    if (base == (uint8_t*)MAP_FAILED || base == nullptr)
    {
        base = nullptr;
        return;
    }'''
        old_mmap_old = '''    base = (uint8_t*)mmap((void*)0x100000000ull, PPC_MEMORY_SIZE, PROT_READ | PROT_WRITE, MAP_ANON | MAP_PRIVATE, -1, 0);

    if (base == (uint8_t*)MAP_FAILED)
        base = (uint8_t*)mmap(NULL, PPC_MEMORY_SIZE, PROT_READ | PROT_WRITE, MAP_ANON | MAP_PRIVATE, -1, 0);

    if (base == nullptr)
        return;'''
        new_mmap_old = '''    // MARATHON_IOS_MMAP_GUARD: mmap() restituisce MAP_FAILED ((void*)-1), non nullptr!
    // Senza questo controllo, su Feather senza EVA entitlement il costruttore statico scriveva a (void*)-1 crashando prima di main().
    base = (uint8_t*)mmap((void*)0x100000000ull, PPC_MEMORY_SIZE, PROT_READ | PROT_WRITE, MAP_ANON | MAP_PRIVATE, -1, 0);
    if (base == (uint8_t*)MAP_FAILED)
        base = (uint8_t*)mmap(NULL, PPC_MEMORY_SIZE, PROT_READ | PROT_WRITE, MAP_ANON | MAP_PRIVATE, -1, 0);

    if (base == (uint8_t*)MAP_FAILED || base == nullptr)
    {
        base = nullptr;
        return;
    }'''
        if old_mmap_new in ksrc:
            ksrc = ksrc.replace(old_mmap_new, new_mmap_new, 1)
        elif old_mmap_old in ksrc:
            ksrc = ksrc.replace(old_mmap_old, new_mmap_old, 1)
        else:
            raise AssertionError("Failed to locate mmap guard in kernel/memory.cpp")
        print("Patched kernel/memory.cpp: fixed MAP_FAILED pre-main crash on Feather.")

    if "MARATHON_IOS_JETSAM_VM_DISCARD" not in ksrc and "void Memory::FreePhysical(void* ptr)" in ksrc:
        assert '#include "xdm.h"' in ksrc, "Failed to locate #include \\"xdm.h\\" in kernel/memory.cpp"
        ksrc = ksrc.replace(
            '#include "xdm.h"',
            '#include "xdm.h"\\n'
            '#if defined(MARATHON_IOS_PORT)\\n'
            '#include <cstdint>\\n'
            '#include <sys/mman.h>\\n'
            '// MARATHON_IOS_JETSAM_VM_DISCARD: safely return freed interior 16KB physical pages and decommitted 64KB virtual pages to iOS Jetsam.\\n'
            'static inline void MarathonIOSDiscardFreedPhysicalPages(void* rawPtr, size_t payloadSize)\\n'
            '{\\n'
            '    if (!rawPtr || payloadSize < 65536) return;\\n'
            '    constexpr uintptr_t kPageSize = 16384;\\n'
            '    const uintptr_t start = (reinterpret_cast<uintptr_t>(rawPtr) + 64u + (kPageSize - 1u)) & ~(kPageSize - 1u);\\n'
            '    const uintptr_t end = (reinterpret_cast<uintptr_t>(rawPtr) + payloadSize) & ~(kPageSize - 1u);\\n'
            '    if (end > start)\\n'
            '        madvise(reinterpret_cast<void*>(start), static_cast<size_t>(end - start), MADV_FREE);\\n'
            '}\\n'
            '#endif',
            1
        )
        old_free_phys = '''void Memory::FreePhysical(void* ptr)
{
    std::lock_guard lock(physicalMutex);
    o1heapFree(physicalHeap, *((void**)ptr - 1));
}'''
        new_free_phys = '''void Memory::FreePhysical(void* ptr)
{
    if (!ptr) return;
    std::lock_guard lock(physicalMutex);
    void* rawPtr = *((void**)ptr - 1);
#if defined(MARATHON_IOS_PORT)
    const size_t rawSize = *((size_t*)ptr - 2) - O1HEAP_ALIGNMENT;
#endif
    o1heapFree(physicalHeap, rawPtr);
#if defined(MARATHON_IOS_PORT)
    MarathonIOSDiscardFreedPhysicalPages(rawPtr, rawSize);
#endif
}'''
        if old_free_phys in ksrc:
            ksrc = ksrc.replace(old_free_phys, new_free_phys, 1)

        old_update_pages_zero = '''        if (Commit && zero)
            memset(Translate(PPC_VIRTUAL_MEMORY_BEGIN + page * PPC_SMALL_PAGE_SIZE), 0, PPC_SMALL_PAGE_SIZE);'''
        new_update_pages_zero = '''        if constexpr (Commit)
        {
            if (zero)
                memset(Translate(PPC_VIRTUAL_MEMORY_BEGIN + page * PPC_SMALL_PAGE_SIZE), 0, PPC_SMALL_PAGE_SIZE);
        }
#if defined(MARATHON_IOS_PORT)
        else
        {
            madvise(Translate(PPC_VIRTUAL_MEMORY_BEGIN + page * PPC_SMALL_PAGE_SIZE), PPC_SMALL_PAGE_SIZE, MADV_FREE);
        }
#endif'''
        if old_update_pages_zero in ksrc:
            ksrc = ksrc.replace(old_update_pages_zero, new_update_pages_zero, 1)
        print("Patched kernel/memory.cpp: added safe MADV_FREE Jetsam reclamation for physical & virtual memory (MARATHON_IOS_JETSAM_VM_DISCARD).")

    if "MARATHON_IOS_XPOINTER_BASE_FIX" not in ksrc:
        old_mm_host = '''void* MmGetHostAddress(uint32_t ptr)
{
    return g_memory.Translate(ptr);
}'''
        new_mm_host = '''void* MmGetHostAddress(uint32_t ptr)
{
    // MARATHON_IOS_XPOINTER_BASE_FIX: XenonUtils/xbox.h xpointer(T* p) computes
    // (size_t(p) - size_t(MmGetHostAddress(0))). When iOS ASLR places g_memory.base at a
    // non-4GiB-aligned address (e.g. 0x340000000 on vphone / iPhone Duo), g_memory.Translate(0)
    // returned nullptr (0), corrupting every xpointer(hostPtr) by +(uint32_t)g_memory.base
    // (crashing with SIGBUS in sub_828B5050 / FixFrameBufferTileRects and CreateDevice!).
    // Note: xpointer::get() already returns nullptr when ptr.value == 0 before calling this.
    if (g_memory.base == nullptr)
        return nullptr;
    return g_memory.base + ptr;
}'''
        assert old_mm_host in ksrc, "Failed to locate MmGetHostAddress in kernel/memory.cpp"
        ksrc = ksrc.replace(old_mm_host, new_mm_host, 1)
        print("Patched kernel/memory.cpp: fixed MmGetHostAddress(0) base offset for non-4GiB-aligned iOS ASLR memory arenas (MARATHON_IOS_XPOINTER_BASE_FIX).")

    mem_c.write_text(ksrc, encoding="utf-8")

# 5e-bis. kernel/memory.h & kernel/function.h: null-safe MapVirtual(nullptr)==0 & ArgTranslator::SetValue(nullptr) on non-4GiB-aligned iOS ASLR bases
mem_h = mem_c.parent / "memory.h"
if mem_h.exists():
    mhsrc = mem_h.read_text(encoding="utf-8")
    if "MARATHON_IOS_MAPVIRTUAL_NULL_FIX" not in mhsrc:
        old_map_virt = '''    uint32_t MapVirtual(const void* host) const noexcept
    {
        if (host)
            assert(IsInMemoryRange(host));

        return static_cast<uint32_t>(static_cast<const uint8_t*>(host) - base);
    }'''
        new_map_virt = '''    uint32_t MapVirtual(const void* host) const noexcept
    {
        // MARATHON_IOS_MAPVIRTUAL_NULL_FIX: when base is not 4GiB-aligned (e.g. 0x340000000),
        // (nullptr - base) truncated to uint32_t produced 0xC0000000 instead of 0!
        if (!host)
            return 0;

        assert(IsInMemoryRange(host));

        return static_cast<uint32_t>(static_cast<const uint8_t*>(host) - base);
    }'''
        assert old_map_virt in mhsrc, "Failed to locate Memory::MapVirtual in kernel/memory.h"
        mhsrc = mhsrc.replace(old_map_virt, new_map_virt, 1)
        mem_h.write_text(mhsrc, encoding="utf-8")
        print("Patched kernel/memory.h: fixed MapVirtual(nullptr) returning 0 on non-4GiB-aligned bases.")

func_h = mem_c.parent / "function.h"
if func_h.exists():
    fhsrc = func_h.read_text(encoding="utf-8")
    if "MARATHON_IOS_ARG_NULL_PTR_FIX" not in fhsrc:
        old_set_ptr = '''    template<typename T>
    constexpr static std::enable_if_t<std::is_pointer_v<T>, void> SetValue(PPCContext& ctx, uint8_t* base, size_t idx, T value) noexcept
    {
        const auto v = g_memory.MapVirtual((void*)value);
        if (!v)
        {
            return;
        }

        SetValue(ctx, base, idx, v);
    }'''
        new_set_ptr = '''    template<typename T>
    constexpr static std::enable_if_t<std::is_pointer_v<T>, void> SetValue(PPCContext& ctx, uint8_t* base, size_t idx, T value) noexcept
    {
        // MARATHON_IOS_ARG_NULL_PTR_FIX: always write 0 into the guest register for nullptr instead of leaving GuestToHostFunction's newCtx uninitialized.
        const auto v = g_memory.MapVirtual((void*)value);
        SetValue(ctx, base, idx, v);
    }'''
        assert old_set_ptr in fhsrc, "Failed to locate ArgTranslator::SetValue(pointer) in kernel/function.h"
        fhsrc = fhsrc.replace(old_set_ptr, new_set_ptr, 1)
        func_h.write_text(fhsrc, encoding="utf-8")
        print("Patched kernel/function.h: zero-initialize guest register on nullptr pointer argument.")

# 5f. locale/locale.cpp: crediti multilingua del porting iOS ("Porting iOS creato da hiperema") nella schermata InstallSucceeded
if loc_c.exists():
    lsrc = loc_c.read_text(encoding="utf-8")
    if "MARATHON_IOS_PORT_CREDITS" not in lsrc:
        old_credits_locale = r'''    {
        "Installer_Page_InstallSucceeded",
        {
            { ELanguage::English,  "Installation complete!\\n\\nThis project is brought to you by:" },
            { ELanguage::Japanese, "インストール完了！\\n\\nプロジェクト制作：" },
            { ELanguage::German,   "Installation abgeschlossen!\\n\\nDieses Projekt wird präsentiert von:" },
            { ELanguage::French,   "Installation terminée !\\n\\nCe projet vous est présenté par :" },
            { ELanguage::Spanish,  "¡Instalación completada!\\n\\nEste proyecto ha sido posible gracias a:" },
            { ELanguage::Italian,  "Installazione completata!\\n\\nQuesto progetto è stato creato da:" }
        }
    },'''
        new_credits_locale = r'''    // MARATHON_IOS_PORT_CREDITS
    {
        "Installer_Page_InstallSucceeded",
        {
            { ELanguage::English,  "Installation complete!\\niOS port created by hiperema\\n\\nThis project is brought to you by:" },
            { ELanguage::Japanese, "インストール完了！\\niOS版制作：hiperema\\n\\nプロジェクト制作：" },
            { ELanguage::German,   "Installation abgeschlossen!\\niOS-Port erstellt von hiperema\\n\\nDieses Projekt wird präsentiert von:" },
            { ELanguage::French,   "Installation terminée !\\nPortage iOS créé par hiperema\\n\\nCe projet vous est présenté par :" },
            { ELanguage::Spanish,  "¡Instalación completada!\\nPort para iOS creado por hiperema\\n\\nEste proyecto ha sido posible gracias a:" },
            { ELanguage::Italian,  "Installazione completata!\\nPorting iOS creato da hiperema\\n\\nQuesto progetto è stato creato da:" }
        }
    },'''
        assert old_credits_locale in lsrc, "Failed to locate Installer_Page_InstallSucceeded in locale/locale.cpp"
        lsrc = lsrc.replace(old_credits_locale, new_credits_locale, 1)

        # Full 6-language localization for Save Data / Google Drive Cloud Saves & Sonic '06 Conflict Dialog
        cloud_locale_entries = r'''    // MARATHON_IOS_CLOUD_SAVE_LOCALE
    {
        "Options_Category_SaveData",
        {
            { ELanguage::English,  "Cloud saves" },
            { ELanguage::Japanese, "クラウドセーブ" },
            { ELanguage::German,   "Cloud-Speicher" },
            { ELanguage::French,   "Sauvegarde Cloud" },
            { ELanguage::Spanish,  "Guardado en la nube" },
            { ELanguage::Italian,  "Salvataggi Cloud" }
        }
    },
    {
        "Options_Desc_Category_SaveData",
        {
            { ELanguage::English,  "Sync your Sonic '06 save data seamlessly with Google Drive." },
            { ELanguage::Japanese, "Google ドライブとセーブデータを自動的に同期します。" },
            { ELanguage::German,   "Synchronisiere deine Spielstände nahtlos mit Google Drive." },
            { ELanguage::French,   "Synchronisez vos sauvegardes avec Google Drive sans ralentissement." },
            { ELanguage::Spanish,  "Sincroniza tus datos guardados con Google Drive sin pausas." },
            { ELanguage::Italian,  "Sincronizza i tuoi salvataggi con Google Drive senza rallentamenti." }
        }
    },
    {
        "CloudSave_Desc_SignInRequired",
        {
            { ELanguage::English,  "Connect your Google Drive account above to enable cloud save sync." },
            { ELanguage::Japanese, "クラウド同期を有効にするには、上で Google ドライブにログインしてください。" },
            { ELanguage::German,   "Verbinde oben dein Google-Drive-Konto, um die Cloud-Synchronisierung zu nutzen." },
            { ELanguage::French,   "Connectez votre compte Google Drive ci-dessus pour activer la synchronisation Cloud." },
            { ELanguage::Spanish,  "Conecta tu cuenta de Google Drive arriba para activar el guardado en la nube." },
            { ELanguage::Italian,  "Collega prima il tuo account Google Drive qui sopra per attivare il Cloud." }
        }
    },
    {
        "CloudSave_Desc_SyncInProgress",
        {
            { ELanguage::English,  "Google Drive sync is currently in progress. Please wait a moment." },
            { ELanguage::Japanese, "Google ドライブと同期中です。しばらくお待ちください。" },
            { ELanguage::German,   "Google-Drive-Synchronisierung läuft gerade. Bitte warte einen Moment." },
            { ELanguage::French,   "Synchronisation Google Drive en cours. Veuillez patienter un instant." },
            { ELanguage::Spanish,  "Sincronización con Google Drive en curso. Espera un momento." },
            { ELanguage::Italian,  "Sincronizzazione con Google Drive in corso. Attendi un istante." }
        }
    },
    {
        "CloudSave_Desc_NotConfigured",
        {
            { ELanguage::English,  "Google Drive Cloud Saves are not configured in this build." },
            { ELanguage::Japanese, "このビルドでは Google ドライブのクラウドセーブが未設定です。" },
            { ELanguage::German,   "Google Drive Cloud-Speicher ist in diesem Build nicht konfiguriert." },
            { ELanguage::French,   "Les sauvegardes Google Drive ne sont pas configurées dans cette version." },
            { ELanguage::Spanish,  "El guardado en Google Drive no está configurado en esta compilación." },
            { ELanguage::Italian,  "I salvataggi Cloud su Google Drive non sono configurati in questa build." }
        }
    },
    {
        "CloudSave_Status_NotConfigured",
        {
            { ELanguage::English,  "Not Configured" },
            { ELanguage::Japanese, "未設定" },
            { ELanguage::German,   "Nicht konfiguriert" },
            { ELanguage::French,   "Non configuré" },
            { ELanguage::Spanish,  "Sin configurar" },
            { ELanguage::Italian,  "Non configurato" }
        }
    },
    {
        "CloudSave_Status_NotConnected",
        {
            { ELanguage::English,  "Sign in with Google" },
            { ELanguage::Japanese, "Google でログイン" },
            { ELanguage::German,   "Mit Google anmelden" },
            { ELanguage::French,   "Connexion Google" },
            { ELanguage::Spanish,  "Iniciar sesión" },
            { ELanguage::Italian,  "Accedi con Google" }
        }
    },
    {
        "CloudSave_Status_SigningIn",
        {
            { ELanguage::English,  "Signing in..." },
            { ELanguage::Japanese, "ログイン中..." },
            { ELanguage::German,   "Anmeldung..." },
            { ELanguage::French,   "Connexion..." },
            { ELanguage::Spanish,  "Iniciando sesión..." },
            { ELanguage::Italian,  "Accesso in corso..." }
        }
    },
    {
        "CloudSave_Status_Syncing",
        {
            { ELanguage::English,  "Syncing..." },
            { ELanguage::Japanese, "同期中..." },
            { ELanguage::German,   "Synchronisiere..." },
            { ELanguage::French,   "Synchronisation..." },
            { ELanguage::Spanish,  "Sincronizando..." },
            { ELanguage::Italian,  "Sincronizzazione..." }
        }
    },
    {
        "CloudSave_Status_Uploading",
        {
            { ELanguage::English,  "Uploading..." },
            { ELanguage::Japanese, "アップロード中..." },
            { ELanguage::German,   "Hochladen..." },
            { ELanguage::French,   "Envoi en cours..." },
            { ELanguage::Spanish,  "Subiendo..." },
            { ELanguage::Italian,  "Caricamento..." }
        }
    },
    {
        "CloudSave_Status_Downloading",
        {
            { ELanguage::English,  "Downloading..." },
            { ELanguage::Japanese, "ダウンロード中..." },
            { ELanguage::German,   "Herunterladen..." },
            { ELanguage::French,   "Téléchargement..." },
            { ELanguage::Spanish,  "Descargando..." },
            { ELanguage::Italian,  "Download..." }
        }
    },
    {
        "CloudSave_Status_Synced",
        {
            { ELanguage::English,  "Up to date" },
            { ELanguage::Japanese, "最新です" },
            { ELanguage::German,   "Aktuell" },
            { ELanguage::French,   "À jour" },
            { ELanguage::Spanish,  "Actualizado" },
            { ELanguage::Italian,  "Aggiornato" }
        }
    },
    {
        "CloudSave_Status_OfflineQueued",
        {
            { ELanguage::English,  "Offline (Queued)" },
            { ELanguage::Japanese, "オフライン (待機中)" },
            { ELanguage::German,   "Offline (Wartend)" },
            { ELanguage::French,   "Hors ligne (En attente)" },
            { ELanguage::Spanish,  "Sin conexión (En cola)" },
            { ELanguage::Italian,  "Offline (In coda)" }
        }
    },
    {
        "CloudSave_Status_Conflict",
        {
            { ELanguage::English,  "Conflict! Resolve" },
            { ELanguage::Japanese, "競合あり・解決する" },
            { ELanguage::German,   "Konflikt! Lösen" },
            { ELanguage::French,   "Conflit ! Résoudre" },
            { ELanguage::Spanish,  "¡Conflicto! Resolver" },
            { ELanguage::Italian,  "Conflitto! Risolvi" }
        }
    },
    {
        "CloudSave_Status_Error",
        {
            { ELanguage::English,  "Sync Error (Retry)" },
            { ELanguage::Japanese, "同期エラー (再試行)" },
            { ELanguage::German,   "Sync-Fehler (Neu)" },
            { ELanguage::French,   "Erreur (Réessayer)" },
            { ELanguage::Spanish,  "Error (Reintentar)" },
            { ELanguage::Italian,  "Errore (Riprova)" }
        }
    },
    {
        "CloudSave_Status_Ready",
        {
            { ELanguage::English,  "Sync Now" },
            { ELanguage::Japanese, "今すぐ同期" },
            { ELanguage::German,   "Jetzt syncen" },
            { ELanguage::French,   "Synchroniser" },
            { ELanguage::Spanish,  "Sincronizar ahora" },
            { ELanguage::Italian,  "Sincronizza ora" }
        }
    },
    {
        "CloudSave_Action_Upload",
        {
            { ELanguage::English,  "Upload" },
            { ELanguage::Japanese, "アップロード" },
            { ELanguage::German,   "Hochladen" },
            { ELanguage::French,   "Envoyer" },
            { ELanguage::Spanish,  "Subir" },
            { ELanguage::Italian,  "Carica" }
        }
    },
    {
        "CloudSave_Action_Download",
        {
            { ELanguage::English,  "Download" },
            { ELanguage::Japanese, "ダウンロード" },
            { ELanguage::German,   "Herunterladen" },
            { ELanguage::French,   "Télécharger" },
            { ELanguage::Spanish,  "Descargar" },
            { ELanguage::Italian,  "Scarica" }
        }
    },
    {
        "CloudSave_NotConfigured_Msg",
        {
            { ELanguage::English,  "Google Drive Cloud Saves are not configured in this build.\\nSet the KRONOS_GDRIVE_CLIENT_ID secret in GitHub Actions to enable sign-in." },
            { ELanguage::Japanese, "このビルドでは Google ドライブ連携が未設定です。\\nGitHub Actions に KRONOS_GDRIVE_CLIENT_ID シークレットを設定してください。" },
            { ELanguage::German,   "Google Drive Cloud-Speicher ist in diesem Build nicht konfiguriert.\\nSetze das Secret KRONOS_GDRIVE_CLIENT_ID in GitHub Actions." },
            { ELanguage::French,   "Les sauvegardes Google Drive ne sont pas configurées dans cette version.\\nDéfinissez le secret KRONOS_GDRIVE_CLIENT_ID dans GitHub Actions." },
            { ELanguage::Spanish,  "El guardado en Google Drive no está configurado en esta compilación.\\nConfigura el secreto KRONOS_GDRIVE_CLIENT_ID en GitHub Actions." },
            { ELanguage::Italian,  "I salvataggi Cloud su Google Drive non sono configurati in questa build.\\nImposta il secret KRONOS_GDRIVE_CLIENT_ID in GitHub Actions per attivarli." }
        }
    },
    {
        "CloudSave_Confirm_SignOut",
        {
            { ELanguage::English,  "Sign out of Google Drive?\\nYour local save data will not be deleted." },
            { ELanguage::Japanese, "Google ドライブからログアウトしますか？\\n端末内のセーブデータは削除されません。" },
            { ELanguage::German,   "Von Google Drive abmelden?\\nDeine lokalen Spielstände werden nicht gelöscht." },
            { ELanguage::French,   "Se déconnecter de Google Drive ?\\nVos sauvegardes locales ne seront pas supprimées." },
            { ELanguage::Spanish,  "¿Cerrar sesión de Google Drive?\\nTus datos guardados locales no se eliminarán." },
            { ELanguage::Italian,  "Disconnettere l'account Google Drive?\\nI salvataggi locali sul dispositivo non verranno eliminati." }
        }
    },
    {
        "CloudSave_Confirm_Upload",
        {
            { ELanguage::English,  "Upload your local save data to Google Drive?\\nThis will overwrite your existing cloud backup." },
            { ELanguage::Japanese, "端末のセーブデータを Google ドライブにアップロードしますか？\\nクラウド上のバックアップは上書きされます。" },
            { ELanguage::German,   "Lokale Spielstände auf Google Drive hochladen?\\nDas vorhandene Cloud-Backup wird überschrieben." },
            { ELanguage::French,   "Envoyer la sauvegarde locale vers Google Drive ?\\nLa sauvegarde cloud existante sera remplacée." },
            { ELanguage::Spanish,  "¿Subir tus datos guardados locales a Google Drive?\\nSe sobrescribirá la copia de seguridad en la nube." },
            { ELanguage::Italian,  "Caricare i salvataggi locali su Google Drive?\\nIl backup attualmente nel cloud verrà sovrascritto." }
        }
    },
    {
        "CloudSave_Confirm_Download",
        {
            { ELanguage::English,  "Download save data from Google Drive?\\nThis will overwrite your local save data." },
            { ELanguage::Japanese, "Google ドライブからセーブデータをダウンロードしますか？\\n端末内のセーブデータは上書きされます。" },
            { ELanguage::German,   "Spielstände von Google Drive herunterladen?\\nDeine lokalen Spielstände werden überschrieben." },
            { ELanguage::French,   "Télécharger la sauvegarde depuis Google Drive ?\\nVotre sauvegarde locale sera remplacée." },
            { ELanguage::Spanish,  "¿Descargar los datos guardados desde Google Drive?\\nSe sobrescribirán tus datos locales." },
            { ELanguage::Italian,  "Scaricare i salvataggi da Google Drive?\\nI salvataggi locali sul dispositivo verranno sovrascritti." }
        }
    },
    {
        "CloudSave_Conflict_Header",
        {
            { ELanguage::English,  "Cloud Save Conflict Detected!\\nChoose which save data to keep:" },
            { ELanguage::Japanese, "クラウドセーブの競合が検出されました。\\n保持するセーブデータを選択してください：" },
            { ELanguage::German,   "Cloud-Speicherkonflikt erkannt!\\nWähle, welcher Spielstand behalten werden soll:" },
            { ELanguage::French,   "Conflit de sauvegarde Cloud détecté !\\nChoisissez la sauvegarde à conserver :" },
            { ELanguage::Spanish,  "¡Conflicto de guardado en la nube!\\nElige qué datos guardados conservar:" },
            { ELanguage::Italian,  "Conflitto tra salvataggio locale e Cloud!\\nScegli quale salvataggio mantenere:" }
        }
    },
    {
        "CloudSave_Conflict_LocalLabel",
        {
            { ELanguage::English,  "This Device" },
            { ELanguage::Japanese, "この端末" },
            { ELanguage::German,   "Dieses Gerät" },
            { ELanguage::French,   "Cet appareil" },
            { ELanguage::Spanish,  "Este dispositivo" },
            { ELanguage::Italian,  "Questo dispositivo" }
        }
    },
    {
        "CloudSave_Conflict_CloudLabel",
        {
            { ELanguage::English,  "Google Drive" },
            { ELanguage::Japanese, "Google ドライブ" },
            { ELanguage::German,   "Google Drive" },
            { ELanguage::French,   "Google Drive" },
            { ELanguage::Spanish,  "Google Drive" },
            { ELanguage::Italian,  "Google Drive" }
        }
    },
    {
        "CloudSave_Conflict_UseCloud",
        {
            { ELanguage::English,  "Use Cloud Save" },
            { ELanguage::Japanese, "クラウドデータを使用" },
            { ELanguage::German,   "Cloud-Stand verwenden" },
            { ELanguage::French,   "Utiliser le Cloud" },
            { ELanguage::Spanish,  "Usar guardado en la nube" },
            { ELanguage::Italian,  "Usa salvataggio Cloud" }
        }
    },
    {
        "CloudSave_Conflict_KeepLocal",
        {
            { ELanguage::English,  "Keep Local Save" },
            { ELanguage::Japanese, "ローカルデータを保持" },
            { ELanguage::German,   "Lokal behalten" },
            { ELanguage::French,   "Garder le local" },
            { ELanguage::Spanish,  "Mantener guardado local" },
            { ELanguage::Italian,  "Mantieni salvataggio locale" }
        }
    },
    {
        "CloudSave_Conflict_Cancel",
        {
            { ELanguage::English,  "Cancel" },
            { ELanguage::Japanese, "キャンセル" },
            { ELanguage::German,   "Abbrechen" },
            { ELanguage::French,   "Annuler" },
            { ELanguage::Spanish,  "Cancelar" },
            { ELanguage::Italian,  "Annulla" }
        }
    },
    {
        "CloudSave_Downloaded_Msg",
        {
            { ELanguage::English,  "Cloud save downloaded from Google Drive!\\nRestart now to load the synced save data?" },
            { ELanguage::Japanese, "Google ドライブからセーブデータをダウンロードしました！\\n今すぐ再起動して同期したデータを読み込みますか？" },
            { ELanguage::German,   "Cloud-Spielstand von Google Drive heruntergeladen!\\nJetzt neu starten, um ihn zu laden?" },
            { ELanguage::French,   "Sauvegarde téléchargée depuis Google Drive !\\nRedémarrer maintenant pour la charger ?" },
            { ELanguage::Spanish,  "¡Guardado descargado desde Google Drive!\\n¿Reiniciar ahora para cargar los datos sincronizados?" },
            { ELanguage::Italian,  "Salvataggio scaricato da Google Drive!\\nRiavviare ora per caricare i dati sincronizzati?" }
        }
    },
    {
        "CloudSave_Downloaded_Restart",
        {
            { ELanguage::English,  "Restart Now" },
            { ELanguage::Japanese, "今すぐ再起動" },
            { ELanguage::German,   "Jetzt neu starten" },
            { ELanguage::French,   "Redémarrer" },
            { ELanguage::Spanish,  "Reiniciar ahora" },
            { ELanguage::Italian,  "Riavvia ora" }
        }
    },
    {
        "CloudSave_Downloaded_Later",
        {
            { ELanguage::English,  "Later" },
            { ELanguage::Japanese, "あとで" },
            { ELanguage::German,   "Später" },
            { ELanguage::French,   "Plus tard" },
            { ELanguage::Spanish,  "Más tarde" },
            { ELanguage::Italian,  "Più tardi" }
        }
    },
'''
        anchor_video_cat = '    {\\n        "Options_Category_Video",'
        assert anchor_video_cat in lsrc, "Failed to locate Options_Category_Video in locale/locale.cpp"
        lsrc = lsrc.replace(anchor_video_cat, cloud_locale_entries + anchor_video_cat, 1)
        loc_c.write_text(lsrc, encoding="utf-8")
        print("Patched locale/locale.cpp with multilingual iOS port credits (hiperema) + 6-language Google Drive Cloud Save strings.")

# 5g. ui/imgui_utils.cpp: simboli icone controller completi su iOS (Xbox/Touch/Generico, PS, Nintendo Switch, Tastiera e Mouse + keycap PC 3D senza quadrati rossi)
if imu_c.exists():
    isrc = imu_c.read_text(encoding="utf-8")
    if "MARATHON_IOS_INSTALLER_HID_ICONS" not in isrc:
        assert "#include <ui/black_bar.h>" in isrc, "Failed to locate #include <ui/black_bar.h> in ui/imgui_utils.cpp"
        isrc = isrc.replace(
            "#include <ui/black_bar.h>",
            "#include <ui/black_bar.h>\\n#if defined(MARATHON_IOS_PORT)\\n#include <ui/button_window.h>\\n#endif",
            1
        )

        # Inietta helper keycap PC 3D stile MarathonRecomp prima di MeasureInterpolatedText per sostituire il quadrato rosso mancante
        measure_sig = "ImVec2 MeasureInterpolatedText(const ImFont* pFont, float fontSize, const char* pText, ImGuiTextInterpData* pInterpData)"
        assert measure_sig in isrc, "Failed to locate MeasureInterpolatedText in ui/imgui_utils.cpp"
        kbm_keycap_helpers = '''#if defined(MARATHON_IOS_PORT)
// MARATHON_IOS_KBM_KEYCAPS
static bool GetIOSKbmKeycapSpec(decltype(HashStr("button_y")) pictureNameHash, const char*& outLabel, float& outLogicalW)
{
    if (pictureNameHash == HashStr("button_a"))     { outLabel = "Enter"; outLogicalW = 48.0f; return true; }
    if (pictureNameHash == HashStr("button_b"))     { outLabel = "Esc";   outLogicalW = 36.0f; return true; }
    if (pictureNameHash == HashStr("button_x"))     { outLabel = "E";     outLogicalW = 28.0f; return true; }
    if (pictureNameHash == HashStr("button_y"))     { outLabel = "R";     outLogicalW = 28.0f; return true; }
    if (pictureNameHash == HashStr("button_lb"))    { outLabel = "Q";     outLogicalW = 28.0f; return true; }
    if (pictureNameHash == HashStr("button_rb"))    { outLabel = "Tab";   outLogicalW = 40.0f; return true; }
    if (pictureNameHash == HashStr("button_lt"))    { outLabel = "Z";     outLogicalW = 28.0f; return true; }
    if (pictureNameHash == HashStr("button_rt"))    { outLabel = "X";     outLogicalW = 28.0f; return true; }
    if (pictureNameHash == HashStr("button_start")) { outLabel = "P";     outLogicalW = 28.0f; return true; }
    if (pictureNameHash == HashStr("button_back"))  { outLabel = "M";     outLogicalW = 28.0f; return true; }
    outLabel = "?";
    outLogicalW = 28.0f;
    return false;
}

static void DrawIOSKbmKeycapIcon(ImDrawList* drawList, const ImFont* pFont, const ImVec2& minPt, float width, float height, const char* label, ImU32 tintColour)
{
    const uint32_t alphaByte = (tintColour >> 24) & 0xFFu;
    if (alphaByte == 0)
        return;

    auto withAlpha = [&](uint8_t r, uint8_t g, uint8_t b, uint8_t a) -> ImU32
    {
        const uint32_t scaledA = (static_cast<uint32_t>(a) * alphaByte) / 255u;
        return IM_COL32(r, g, b, static_cast<uint8_t>(scaledA));
    };

    const ImVec2 maxPt = { minPt.x + width, minPt.y + height };
    const float rounding = std::max(2.0f, height * 0.19f);
    const float shadowOff = std::max(1.0f, height * 0.05f);
    const float bevelBottom = std::max(2.0f, height * 0.145f);
    const float faceInsetX = std::max(1.0f, height * 0.06f);
    const float faceInsetTop = std::max(1.0f, height * 0.045f);
    const float borderThick = std::max(1.0f, height * 0.045f);

    // 1. Subtle drop shadow matching upstream Enter/Esc PC keycap sprites
    drawList->AddRectFilled(
        { minPt.x + shadowOff * 0.5f, minPt.y + shadowOff },
        { maxPt.x + shadowOff * 0.5f, maxPt.y + shadowOff },
        withAlpha(0, 0, 0, 128),
        rounding
    );

    // 2. 3D bevelled lower skirt (cool metallic silver-grey)
    drawList->AddRectFilled(minPt, maxPt, withAlpha(148, 158, 170, 255), rounding);

    // 3. Crisp white-silver upper keycap face
    const ImVec2 faceMin = { minPt.x + faceInsetX, minPt.y + faceInsetTop };
    const ImVec2 faceMax = { maxPt.x - faceInsetX, maxPt.y - bevelBottom };
    const float faceRounding = std::max(1.5f, rounding - faceInsetX * 0.6f);
    drawList->AddRectFilled(faceMin, faceMax, withAlpha(246, 248, 251, 255), faceRounding);

    // 4. Inner subtle top specular edge & face outline
    drawList->AddRect(faceMin, faceMax, withAlpha(212, 218, 226, 230), faceRounding, 0, std::max(0.8f, borderThick * 0.7f));
    drawList->AddLine(
        { faceMin.x + faceRounding * 0.7f, faceMin.y + 0.5f },
        { faceMax.x - faceRounding * 0.7f, faceMin.y + 0.5f },
        withAlpha(255, 255, 255, 255),
        std::max(1.0f, borderThick * 0.75f)
    );

    // 5. Crisp dark outer border
    drawList->AddRect(minPt, maxPt, withAlpha(24, 28, 36, 235), rounding, 0, borderThick);

    // 6. Centered bold charcoal key legend inside the upper keycap face
    if (pFont && label && label[0] != '\\\\0')
    {
        const bool isSingleChar = (label[1] == '\\\\0');
        const float keyFontSize = std::max(8.0f, height * (isSingleChar ? 0.58f : 0.41f));
        const ImVec2 textSize = pFont->CalcTextSizeA(keyFontSize, FLT_MAX, 0.0f, label);
        const float faceW = faceMax.x - faceMin.x;
        const float faceH = faceMax.y - faceMin.y;
        const ImVec2 textPos = {
            std::floor(faceMin.x + (faceW - textSize.x) * 0.5f),
            std::floor(faceMin.y + (faceH - textSize.y) * 0.5f)
        };
        const ImU32 textCol = withAlpha(22, 26, 34, 255);
        // Subtle 0.45px horizontal bolding pass for authentic keycap legend weight
        drawList->AddText(pFont, keyFontSize, textPos, textCol, label);
        drawList->AddText(pFont, keyFontSize, { textPos.x + 0.45f, textPos.y }, textCol, label);
    }
}
#endif

''' + measure_sig
        isrc = isrc.replace(measure_sig, kbm_keycap_helpers, 1)

        old_measure_missing = '''                if (!pInterpData || !pInterpData->Picture.pupTexture || !pInterpData->pPictureCrops || !pInterpData->pPictureCrops->contains(pictureNameHash))
                {
                    const auto placeholderScale = Scale(28, true);

                    result.x += placeholderScale;
                    result.y = std::max(result.y, placeholderScale);

                    continue;
                }'''
        new_measure_missing = '''                if (!pInterpData || !pInterpData->Picture.pupTexture || !pInterpData->pPictureCrops || !pInterpData->pPictureCrops->contains(pictureNameHash))
                {
#if defined(MARATHON_IOS_PORT)
                    const char* kbmLabel = nullptr;
                    float kbmLogicalW = 28.0f;
                    GetIOSKbmKeycapSpec(pictureNameHash, kbmLabel, kbmLogicalW);
                    const auto keyW = Scale(kbmLogicalW, true);
                    const auto keyH = Scale(28, true);

                    result.x += keyW + paddingX;
                    result.y = std::max(result.y, keyH);
#else
                    const auto placeholderScale = Scale(28, true);

                    result.x += placeholderScale;
                    result.y = std::max(result.y, placeholderScale);
#endif
                    continue;
                }'''
        assert old_measure_missing in isrc, "Failed to locate missing picture measurement block in ui/imgui_utils.cpp"
        isrc = isrc.replace(old_measure_missing, new_measure_missing, 1)

        old_draw_missing = '''                if (!pInterpData || !pInterpData->Picture.pupTexture || !pInterpData->pPictureCrops || !pInterpData->pPictureCrops->contains(pictureNameHash))
                {
                    const auto placeholderScale = Scale(28, true);

                    const ImVec2 placeholderMin = { pos.x + advanceX, pos.y };
                    const ImVec2 placeholderMax = { placeholderMin.x + placeholderScale, placeholderMin.y + placeholderScale };

                    advanceX += placeholderScale;

                    drawList->AddRectFilled(placeholderMin, placeholderMax, IM_COL32(255, 0, 0, 255));

                    continue;
                }'''
        new_draw_missing = '''                if (!pInterpData || !pInterpData->Picture.pupTexture || !pInterpData->pPictureCrops || !pInterpData->pPictureCrops->contains(pictureNameHash))
                {
#if defined(MARATHON_IOS_PORT)
                    const char* kbmLabel = nullptr;
                    float kbmLogicalW = 28.0f;
                    GetIOSKbmKeycapSpec(pictureNameHash, kbmLabel, kbmLogicalW);
                    const auto keyW = Scale(kbmLogicalW, true);
                    const auto keyH = Scale(28, true);
                    const ImVec2 keyMin = { pos.x + advanceX, pos.y };

                    DrawIOSKbmKeycapIcon(drawList, pFont, keyMin, keyW, keyH, kbmLabel, colour);
                    advanceX += keyW + paddingX;
#else
                    const auto placeholderScale = Scale(28, true);

                    const ImVec2 placeholderMin = { pos.x + advanceX, pos.y };
                    const ImVec2 placeholderMax = { placeholderMin.x + placeholderScale, placeholderMin.y + placeholderScale };

                    advanceX += placeholderScale;

                    drawList->AddRectFilled(placeholderMin, placeholderMax, IM_COL32(255, 0, 0, 255));
#endif
                    continue;
                }'''
        assert old_draw_missing in isrc, "Failed to locate missing picture draw block in ui/imgui_utils.cpp"
        isrc = isrc.replace(old_draw_missing, new_draw_missing, 1)

        fn_marker = "ImGuiTextInterpData GetHidInterpTextData()"
        ret_marker = "return { { buttonTexture, buttonTextureWidth, buttonTextureHeight }, buttonCrops };"
        fn_pos = isrc.find(fn_marker)
        assert fn_pos != -1, "Failed to locate GetHidInterpTextData in ui/imgui_utils.cpp"
        ret_pos = isrc.find(ret_marker, fn_pos)
        assert ret_pos != -1, "Failed to locate GetHidInterpTextData return in ui/imgui_utils.cpp"
        orig_body = isrc[fn_pos:ret_pos + len(ret_marker)]
        switch_crops_and_fn = '''// MARATHON_IOS_INSTALLER_HID_ICONS
#if defined(MARATHON_IOS_PORT)
ImGuiTextInterpData GetHidInterpTextData()
{
    auto buttonTexture = &g_upTexController;
    auto buttonTextureWidth = uint16_t(256);
    auto buttonTextureHeight = uint16_t(128);
    const auto icons = Config::GetPreferredControllerIcons(0);
    const xxHashMap<ImGuiTextPictureCrop>* buttonCrops = &g_buttonCropsXenon;

    if (icons == static_cast<EControllerIcons>(2))
    {
        buttonCrops = &g_buttonCropsPS3;
    }
    else if (icons == EControllerIcons::KeyboardMouse)
    {
        buttonTexture = &g_upTexKbm;
        buttonTextureWidth = uint16_t(84);
        buttonTextureHeight = uint16_t(28);
        buttonCrops = &g_buttonCropsKeyboard;
    }

    if (!App::s_isInit && ButtonWindow::s_iosInputMode == ButtonWindow::EIOSInputMode::Keyboard)
    {
        buttonTexture = &g_upTexKbm;
        buttonTextureWidth = uint16_t(84);
        buttonTextureHeight = uint16_t(28);
        buttonCrops = &g_buttonCropsKeyboard;
    }

    return { { buttonTexture, buttonTextureWidth, buttonTextureHeight }, buttonCrops };
#else
''' + orig_body + '''
#endif'''
        isrc = isrc[:fn_pos] + switch_crops_and_fn + isrc[ret_pos + len(ret_marker):]
        imu_c.write_text(isrc, encoding="utf-8")
        print("Patched ui/imgui_utils.cpp: wired Xbox/PS/KeyboardMouse icons + 3D PC keycaps (zero red squares).")

# 5h. ui/options_menu.h & ui/options_menu.cpp: Modalità prestazioni + Salvataggi Cloud Google Drive (sotto Impostazioni Video) + opzioni esperto dinamiche su iOS
opt_h = opt_c.with_suffix(".h")
if opt_h.exists():
    ohsrc = opt_h.read_text(encoding="utf-8")
    if "SaveData," not in ohsrc:
        old_cat_enum = '''    Video,
    Debug,'''
        new_cat_enum = '''    Video,
#if defined(MARATHON_IOS_PORT)
    SaveData,
#endif
    Debug,'''
        assert old_cat_enum in ohsrc, "Failed to locate OptionsMenuCategory::Video in ui/options_menu.h"
        ohsrc = ohsrc.replace(old_cat_enum, new_cat_enum, 1)
        opt_h.write_text(ohsrc, encoding="utf-8")
        print("Patched ui/options_menu.h: added OptionsMenuCategory::SaveData directly under Video Settings.")

if opt_c.exists():
    osrc = opt_c.read_text(encoding="utf-8")
    if "MARATHON_IOS_FPS_SELECTOR" not in osrc:
        assert '#include "options_menu.h"' in osrc, "Failed to locate #include \\"options_menu.h\\" in ui/options_menu.cpp"
        osrc = osrc.replace(
            '#include "options_menu.h"',
            '#include "options_menu.h"\\n'
            '#if defined(MARATHON_IOS_PORT)\\n'
            '#define MARATHON_IOS_FPS_SELECTOR 1\\n'
            '#include <ios_virtual_controller.h>\\n'
            '#include <ios_lossless_scaler.h>\\n'
            '#include <ios_p2_server.h>\\n'
            '#include <ios_cloud_save.h>\\n'
            'extern "C" void MarathonIOS_RequestCloudSaveModal(int modalKind);\\n'
            '#endif',
            1
        )
        old_cat_name = '        case OptionsMenuCategory::Video: return Localise("Options_Category_Video");'
        new_cat_name = (
            '        case OptionsMenuCategory::Video: return Localise("Options_Category_Video");\\n'
            '#if defined(MARATHON_IOS_PORT)\\n'
            '        case OptionsMenuCategory::SaveData: return Localise("Options_Category_SaveData");\\n'
            '#endif'
        )
        assert old_cat_name in osrc, "Failed to locate OptionsMenuCategory::Video in GetCategoryName"
        osrc = osrc.replace(old_cat_name, new_cat_name, 1)

        old_cat_desc = '        case OptionsMenuCategory::Video: return Localise("Options_Desc_Category_Video");'
        new_cat_desc = (
            '        case OptionsMenuCategory::Video: return Localise("Options_Desc_Category_Video");\\n'
            '#if defined(MARATHON_IOS_PORT)\\n'
            '        case OptionsMenuCategory::SaveData: return Localise("Options_Desc_Category_SaveData");\\n'
            '#endif'
        )
        assert old_cat_desc in osrc, "Failed to locate OptionsMenuCategory::Video in GetCategoryDescription"
        osrc = osrc.replace(old_cat_desc, new_cat_desc, 1)
        old_sys_case = '''        case OptionsMenuCategory::System:
            DrawOption(rowCount++, &Config::Language, !OptionsMenu::s_isPause, cmnReason);
            DrawOption(rowCount++, &Config::VoiceLanguage, !OptionsMenu::s_isPause, cmnReason);
            DrawOption(rowCount++, &Config::Subtitles, true);
            DrawOption(rowCount++, &Config::Hints, true);
            DrawOption(rowCount++, &Config::ControlTutorial, true);
            DrawOption(rowCount++, &Config::Autosave, true);
            DrawOption(rowCount++, &Config::AchievementNotifications, true);
            break;'''
        new_sys_case = '''        case OptionsMenuCategory::System:
            DrawOption(rowCount++, &Config::Language, !OptionsMenu::s_isPause, cmnReason);
            DrawOption(rowCount++, &Config::VoiceLanguage, !OptionsMenu::s_isPause, cmnReason);
            DrawOption(rowCount++, &Config::Subtitles, true);
            DrawOption(rowCount++, &Config::Hints, true);
            DrawOption(rowCount++, &Config::ControlTutorial, true);
            DrawOption(rowCount++, &Config::Autosave, true);
            DrawOption(rowCount++, &Config::AchievementNotifications, true);
#if defined(MARATHON_IOS_PORT)
            DrawOption(rowCount++, &Config::MultiplayerSplitScreen, !MarathonIOS_IsTVModeActive(), cmnReason);
            DrawOption(rowCount++, &Config::MultiplayerVideoQuality, !MarathonIOS_IsTVModeActive(), cmnReason);
#endif
            break;'''
        assert old_sys_case in osrc, "Failed to locate System case DrawOption block in ui/options_menu.cpp"
        osrc = osrc.replace(old_sys_case, new_sys_case, 1)

        old_inp_case = '''        case OptionsMenuCategory::Input:
            DrawOption(rowCount++, &Config::HorizontalCamera, true);
            DrawOption(rowCount++, &Config::VerticalCamera, true);
            DrawOption(rowCount++, &Config::MouseSensitivity, true, nullptr, 0.01f, 0.5f, 1.0f);
            DrawOption(rowCount++, &Config::MouseAutoCenter, true);
            DrawOption(rowCount++, &Config::AllowBackgroundInput, true);
            DrawOption(rowCount++, &Config::ControllerIcons, !OptionsMenu::s_isPause, cmnReason);
            DrawOption(rowCount++, &Config::LightDash, true, nullptr, ENUM_VALUE(ELightDash), false, true);
            break;'''
        new_inp_case = '''        case OptionsMenuCategory::Input:
#if defined(MARATHON_IOS_PORT)
            DrawOption(rowCount++, &Config::InputDevice, true);
            {
                const bool canMapGeneric = (Config::InputDevice == EInputDevice::Generic) &&
                                           (MarathonIOS_GetPhysicalControllerCount() > 0);
                DrawOption(rowCount++, &Config::GenericButtonMap, canMapGeneric, &Localise("Options_Desc_NotAvailableHardware"));
            }
            DrawOption(rowCount++, &Config::Vibration, true);
#endif
            DrawOption(rowCount++, &Config::HorizontalCamera, true);
            DrawOption(rowCount++, &Config::VerticalCamera, true);
            DrawOption(rowCount++, &Config::MouseSensitivity, true, nullptr, 0.01f, 0.5f, 1.0f);
            DrawOption(rowCount++, &Config::MouseAutoCenter, true);
            DrawOption(rowCount++, &Config::AllowBackgroundInput, true);
#if !defined(MARATHON_IOS_PORT)
            DrawOption(rowCount++, &Config::ControllerIcons, !OptionsMenu::s_isPause, cmnReason);
#endif
            DrawOption(rowCount++, &Config::LightDash, true, nullptr, ENUM_VALUE(ELightDash), false, true);
            break;'''
        assert old_inp_case in osrc, "Failed to locate Input case DrawOption block in ui/options_menu.cpp"
        osrc = osrc.replace(old_inp_case, new_inp_case, 1)

        old_aud_case = '''        case OptionsMenuCategory::Audio:
            DrawOption(rowCount++, &Config::MasterVolume, true);
            DrawOption(rowCount++, &Config::MusicVolume, true);
            DrawOption(rowCount++, &Config::EffectsVolume, true);
            DrawOption(rowCount++, &Config::ChannelConfiguration, true);
            DrawOption(rowCount++, &Config::MuteOnFocusLost, true);
            DrawOption(rowCount++, &Config::MusicAttenuation, AudioPatches::CanAttenuate(), &Localise("Options_Desc_OSNotSupported"));
            break;'''
        new_aud_case = '''        case OptionsMenuCategory::Audio:
            DrawOption(rowCount++, &Config::MasterVolume, true);
            DrawOption(rowCount++, &Config::MusicVolume, true);
            DrawOption(rowCount++, &Config::EffectsVolume, true);
            DrawOption(rowCount++, &Config::ChannelConfiguration, true);
#if defined(MARATHON_IOS_PORT)
            DrawOption(rowCount++, &Config::Audio3DMode, true);
#endif
            DrawOption(rowCount++, &Config::MuteOnFocusLost, true);
#if !defined(MARATHON_IOS_PORT)
            DrawOption(rowCount++, &Config::MusicAttenuation, AudioPatches::CanAttenuate(), &Localise("Options_Desc_OSNotSupported"));
#endif
            break;'''
        assert old_aud_case in osrc, "Failed to locate Audio case DrawOption block in ui/options_menu.cpp"
        osrc = osrc.replace(old_aud_case, new_aud_case, 1)

        old_vid_case = '''        case OptionsMenuCategory::Video:
        {
            DrawOption(rowCount++, &Config::WindowSize, !Config::Fullscreen,
                &Localise("Options_Desc_NotAvailableFullscreen"),
                0, 0, (int)GameWindow::s_windowModes.size() - 1, false);

            auto displayCount = GameWindow::GetDisplayCount();
            auto canChangeMonitor = Config::Fullscreen && displayCount > 1;
            auto monitorReason = &Localise("Options_Desc_NotAvailableWindowed");

            if (Config::Fullscreen && displayCount <= 1)
                monitorReason = &Localise("Options_Desc_NotAvailableHardware");

            DrawOption(rowCount++, &Config::Monitor, canChangeMonitor, monitorReason, 0, 0, displayCount - 1, false);
            DrawOption(rowCount++, &Config::AspectRatio, true);
            DrawOption(rowCount++, &Config::ResolutionScale, true, nullptr, 0.25f, 1.0f, 2.0f);
            DrawOption(rowCount++, &Config::Fullscreen, true);
            DrawOption(rowCount++, &Config::VSync, true);
            // TODO DrawOption(rowCount++, &Config::FPS, true, nullptr, FPS_MIN, 120, FPS_MAX);
            DrawOption(rowCount++, &Config::Brightness, true);
            DrawOption(rowCount++, &Config::AntiAliasing, Config::AntiAliasing.InaccessibleValues.size() != 3, &Localise("Options_Desc_NotAvailableHardware"));
            DrawOption(rowCount++, &Config::TransparencyAntiAliasing, Config::AntiAliasing != EAntiAliasing::Off, &Localise("Options_Desc_NotAvailableMSAA"));
            DrawOption(rowCount++, &Config::ShadowResolution, true);
            DrawOption(rowCount++, &Config::ReflectionResolution, true);
            DrawOption(rowCount++, &Config::RadialBlur, true);
            DrawOption(rowCount++, &Config::CutsceneAspectRatio, true);
            DrawOption(rowCount++, &Config::UIAlignmentMode, true);

            break;
        }'''
        new_vid_case = '''        case OptionsMenuCategory::Video:
        {
#if defined(MARATHON_IOS_PORT)
            DrawOption(rowCount++, &Config::PerformanceMode, !MarathonIOS_P2IsConnected(), cmnReason);
            DrawOption(rowCount++, &Config::ShowFPS, true);
            if (Config::PerformanceMode == EPerformanceMode::Advanced)
            {
                const bool iosCan120Hz = (Config::FrameGeneration.InaccessibleValues.find(EFrameGeneration::On) == Config::FrameGeneration.InaccessibleValues.end());
                DrawOption(rowCount++, &Config::FPS, iosCan120Hz, &Localise("Options_Desc_NotAvailableHardware"), 60, 60, 120, false);
                DrawOption(rowCount++, &Config::MetalFXUpscaling, true);
                DrawOption(rowCount++, &Config::FrameGeneration, iosCan120Hz, &Localise("Options_Desc_NotAvailableHardware"));
                DrawOption(rowCount++, &Config::OutputResolutionScale, true);
                DrawOption(rowCount++, &Config::ResolutionScale, true, nullptr, 0.50f, 0.85f, 1.00f);
                DrawOption(rowCount++, &Config::ThermalScaling, true);
                DrawOption(rowCount++, &Config::UnrestrictedThermal, true);
                DrawOption(rowCount++, &Config::VSync, true);
                DrawOption(rowCount++, &Config::AntiAliasing, Config::AntiAliasing.InaccessibleValues.size() != 3, &Localise("Options_Desc_NotAvailableHardware"));
                DrawOption(rowCount++, &Config::TransparencyAntiAliasing, Config::AntiAliasing != EAntiAliasing::Off, &Localise("Options_Desc_NotAvailableMSAA"));
                DrawOption(rowCount++, &Config::ShadowResolution, true);
                DrawOption(rowCount++, &Config::ReflectionResolution, true);
                DrawOption(rowCount++, &Config::RadialBlur, true);
                DrawOption(rowCount++, &Config::ModPerfControlMode, true);
                if (Config::ModPerfControlMode == EModPerfControlMode::Custom)
                {
                    DrawOption(rowCount++, &Config::ModDrawDistanceOverride, true);
                    DrawOption(rowCount++, &Config::ModFrustumCullOverride, true);
                    DrawOption(rowCount++, &Config::ModShadowOverride, true);
                    DrawOption(rowCount++, &Config::ModResolutionOverride, true);
                    DrawOption(rowCount++, &Config::ModFgOverride, true);
                    DrawOption(rowCount++, &Config::ModThermalTierOverride, true);
                }
            }
            DrawOption(rowCount++, &Config::Brightness, true);
            DrawOption(rowCount++, &Config::AspectRatio, true);
            DrawOption(rowCount++, &Config::CutsceneAspectRatio, true);
            DrawOption(rowCount++, &Config::UIAlignmentMode, true);
#else
            DrawOption(rowCount++, &Config::WindowSize, !Config::Fullscreen,
                &Localise("Options_Desc_NotAvailableFullscreen"),
                0, 0, (int)GameWindow::s_windowModes.size() - 1, false);

            auto displayCount = GameWindow::GetDisplayCount();
            auto canChangeMonitor = Config::Fullscreen && displayCount > 1;
            auto monitorReason = &Localise("Options_Desc_NotAvailableWindowed");

            if (Config::Fullscreen && displayCount <= 1)
                monitorReason = &Localise("Options_Desc_NotAvailableHardware");

            DrawOption(rowCount++, &Config::Monitor, canChangeMonitor, monitorReason, 0, 0, displayCount - 1, false);
            DrawOption(rowCount++, &Config::AspectRatio, true);
            DrawOption(rowCount++, &Config::ResolutionScale, true, nullptr, 0.25f, 1.0f, 2.0f);
            DrawOption(rowCount++, &Config::Fullscreen, true);
            DrawOption(rowCount++, &Config::VSync, true);
            // TODO DrawOption(rowCount++, &Config::FPS, true, nullptr, FPS_MIN, 120, FPS_MAX);
            DrawOption(rowCount++, &Config::Brightness, true);
            DrawOption(rowCount++, &Config::AntiAliasing, Config::AntiAliasing.InaccessibleValues.size() != 3, &Localise("Options_Desc_NotAvailableHardware"));
            DrawOption(rowCount++, &Config::TransparencyAntiAliasing, Config::AntiAliasing != EAntiAliasing::Off, &Localise("Options_Desc_NotAvailableMSAA"));
            DrawOption(rowCount++, &Config::ShadowResolution, true);
            DrawOption(rowCount++, &Config::ReflectionResolution, true);
            DrawOption(rowCount++, &Config::RadialBlur, true);
            DrawOption(rowCount++, &Config::CutsceneAspectRatio, true);
            DrawOption(rowCount++, &Config::UIAlignmentMode, true);
#endif

            break;
        }
#if defined(MARATHON_IOS_PORT)
        case OptionsMenuCategory::SaveData:
        {
            MarathonCloudSaveStatusSnapshot cloudSnap{};
            MarathonIOS_CloudSaveGetStatusSnapshot(&cloudSnap);
            const bool cloudBusy = (cloudSnap.state == MARATHON_CLOUD_STATE_SIGNING_IN ||
                                    cloudSnap.state == MARATHON_CLOUD_STATE_SYNCING ||
                                    cloudSnap.state == MARATHON_CLOUD_STATE_UPLOADING ||
                                    cloudSnap.state == MARATHON_CLOUD_STATE_DOWNLOADING);
            const bool canTransfer = cloudSnap.clientConfigured && cloudSnap.signedIn && !cloudBusy;
            auto accountReason = &Localise("CloudSave_Desc_SyncInProgress");
            auto autoSyncReason = !cloudSnap.clientConfigured
                ? &Localise("CloudSave_Desc_NotConfigured")
                : &Localise("CloudSave_Desc_SignInRequired");
            auto transferReason = !cloudSnap.clientConfigured
                ? &Localise("CloudSave_Desc_NotConfigured")
                : (cloudBusy ? &Localise("CloudSave_Desc_SyncInProgress") : &Localise("CloudSave_Desc_SignInRequired"));
            DrawOption(rowCount++, &Config::CloudSaveAccount, !cloudBusy, accountReason);
            DrawOption(rowCount++, &Config::CloudSaveAutoSync, cloudSnap.clientConfigured && cloudSnap.signedIn, autoSyncReason);
            DrawOption(rowCount++, &Config::CloudSaveSyncNow, canTransfer, transferReason);
            DrawOption(rowCount++, &Config::CloudSaveUpload, canTransfer, transferReason);
            DrawOption(rowCount++, &Config::CloudSaveDownload, canTransfer, transferReason);
            break;
        }
#endif'''
        assert old_vid_case in osrc, "Failed to locate Video case DrawOption block in ui/options_menu.cpp"
        osrc = osrc.replace(old_vid_case, new_vid_case, 1)

        # Prevent "DUMMY" placeholder on iOS and refresh the bottom description strip live when accessibility/reason changes (e.g. Cloud Save sync finishing!)
        old_dummy_desc = '''            if (config != g_optionCurrent)
            {
                auto reason = inaccessibleReason ? *inaccessibleReason : "DUMMY";

                OptionsMenu::s_commonMenu.SetDescription(isAccessible ? config->GetDescription(Config::Language) : reason);
            }'''
        new_dummy_desc = '''#if defined(MARATHON_IOS_PORT)
            static bool g_iosOptionCurrentAccessible = true;
            static std::string* g_iosOptionCurrentReason = nullptr;
            if (config != g_optionCurrent ||
                isAccessible != g_iosOptionCurrentAccessible ||
                inaccessibleReason != g_iosOptionCurrentReason)
            {
                std::string fallbackDesc = config->GetDescription(Config::Language);
                std::string reason = inaccessibleReason
                    ? *inaccessibleReason
                    : (!fallbackDesc.empty() ? fallbackDesc : Localise("Options_Desc_NotAvailable"));

                OptionsMenu::s_commonMenu.SetDescription(isAccessible ? fallbackDesc : reason);
                g_iosOptionCurrentAccessible = isAccessible;
                g_iosOptionCurrentReason = inaccessibleReason;
            }
#else
            if (config != g_optionCurrent)
            {
                auto reason = inaccessibleReason ? *inaccessibleReason : "DUMMY";

                OptionsMenu::s_commonMenu.SetDescription(isAccessible ? config->GetDescription(Config::Language) : reason);
            }
#endif'''
        assert old_dummy_desc in osrc, "Failed to locate DUMMY description fallback in ui/options_menu.cpp"
        osrc = osrc.replace(old_dummy_desc, new_dummy_desc, 1)

        old_opt_count = "    g_optionCount = rowCount;"
        new_opt_count = (
            "    g_optionCount = rowCount;\\n"
            "#if defined(MARATHON_IOS_PORT)\\n"
            "    if (g_optionCount > 0 && g_optionIndex >= g_optionCount)\\n"
            "        g_optionIndex = g_optionCount - 1;\\n"
            "#endif"
        )
        assert old_opt_count in osrc, "Failed to locate g_optionCount assignment in ui/options_menu.cpp"
        osrc = osrc.replace(old_opt_count, new_opt_count, 1)

        old_int_step = '''                        if constexpr (std::is_integral_v<T>)
                        {
                            if (decrement)
                                config->Value -= 1;
                            else if (increment)
                                config->Value += 1;
                        }'''
        new_int_step = '''                        if constexpr (std::is_integral_v<T>)
                        {
#if defined(MARATHON_IOS_PORT)
                            if (static_cast<const void*>(config) == static_cast<const void*>(&Config::FPS))
                            {
                                // Sonic '06 guest simulation MUST remain locked at 60 FPS (30 = slow-motion, 120 native = 2x fast-forward!).
                                // Toggling FPS in Advanced switches between 60 FPS native and 60 -> 120 FPS (2x MetalFX FrameGen)!
                                config->Value = 60;
                                const bool iosCan120Hz = (Config::FrameGeneration.InaccessibleValues.find(EFrameGeneration::On) == Config::FrameGeneration.InaccessibleValues.end());
                                if ((decrement || increment) && iosCan120Hz)
                                {
                                    const bool enableFg = (Config::FrameGeneration.Value == EFrameGeneration::Off);
                                    Config::FrameGeneration.Value = enableFg ? EFrameGeneration::On : EFrameGeneration::Off;
                                    MarathonIOS_SetFrameGenMode(enableFg ? 1 : 0);
                                }
                                else if (!iosCan120Hz)
                                {
                                    Config::FrameGeneration.Value = EFrameGeneration::Off;
                                    MarathonIOS_SetFrameGenMode(0);
                                }
                                MarathonIOS_SetBaseFpsLimit(60);
                                MarathonIOS_SetTargetFPS(60);
                                MarathonIOS_NotifyFrameGenChanged();
                            }
                            else
#endif
                            if (decrement)
                                config->Value -= 1;
                            else if (increment)
                                config->Value += 1;
                        }'''
        assert old_int_step in osrc, "Failed to locate integral step block in ui/options_menu.cpp"
        osrc = osrc.replace(old_int_step, new_int_step, 1)

        old_int_text = '''        else if (config == &Config::Monitor)
        {
            valueText = fmt::format("{}", config->Value + 1);
            isValueCentred = true;
        }
        else'''
        new_int_text = '''        else if (config == &Config::Monitor)
        {
            valueText = fmt::format("{}", config->Value + 1);
            isValueCentred = true;
        }
#if defined(MARATHON_IOS_PORT)
        else if (config == &Config::FPS)
        {
            const int fgBase = MarathonIOS_GetFrameGenBaseFPS();
            const int fgOut = MarathonIOS_GetFrameGenOutputFPS();
            if (fgBase > 0 && fgOut > 0)
                valueText = fmt::format("{} -> {} FPS", fgBase, fgOut);
            else
                valueText = "60 FPS";
            isValueCentred = true;
        }
#endif
        else'''
        assert old_int_text in osrc, "Failed to locate Monitor/int32 valueText block in ui/options_menu.cpp"
        osrc = osrc.replace(old_int_text, new_int_text, 1)

        old_accept_opt = '''            if (CheckAndDiscard(g_isAccepted))
            {
                Game_PlaySound("main_deside");

                if (OptionsMenu::s_flowState == OptionsMenuFlowState::OptionCursor)'''
        new_accept_opt = '''            if (CheckAndDiscard(g_isAccepted))
            {
                Game_PlaySound("main_deside");

#if defined(MARATHON_IOS_PORT)
                if (static_cast<const void*>(config) == static_cast<const void*>(&Config::GenericButtonMap))
                {
                    MarathonIOS_OpenGenericButtonMapper();
                    isSelected = false;
                }
                else if (static_cast<const void*>(config) == static_cast<const void*>(&Config::CloudSaveAccount))
                {
                    MarathonCloudSaveStatusSnapshot snap{};
                    MarathonIOS_CloudSaveGetStatusSnapshot(&snap);
                    g_isAccepted = false;
                    g_isDeclined = false;
                    g_isReset = false;
                    if (!snap.clientConfigured)
                        MarathonIOS_RequestCloudSaveModal(1); // Not configured info dialog
                    else if (!snap.signedIn)
                        MarathonIOS_CloudSaveSignIn();
                    else
                        MarathonIOS_RequestCloudSaveModal(2); // Confirm sign out
                    isSelected = false;
                }
                else if (static_cast<const void*>(config) == static_cast<const void*>(&Config::CloudSaveSyncNow))
                {
                    g_isAccepted = false;
                    g_isDeclined = false;
                    g_isReset = false;
                    MarathonIOS_CloudSaveSyncNow();
                    isSelected = false;
                }
                else if (static_cast<const void*>(config) == static_cast<const void*>(&Config::CloudSaveUpload))
                {
                    g_isAccepted = false;
                    g_isDeclined = false;
                    g_isReset = false;
                    MarathonIOS_RequestCloudSaveModal(3); // Confirm upload overwrite
                    isSelected = false;
                }
                else if (static_cast<const void*>(config) == static_cast<const void*>(&Config::CloudSaveDownload))
                {
                    g_isAccepted = false;
                    g_isDeclined = false;
                    g_isReset = false;
                    MarathonIOS_RequestCloudSaveModal(4); // Confirm download overwrite
                    isSelected = false;
                }
                else
#endif
                if (OptionsMenu::s_flowState == OptionsMenuFlowState::OptionCursor)'''
        assert old_accept_opt in osrc, "Failed to locate CheckAndDiscard(g_isAccepted) in ui/options_menu.cpp"
        osrc = osrc.replace(old_accept_opt, new_accept_opt, 1)

        old_reset_opt = '''            if (g_optionCanReset && CheckAndDiscard(g_isReset))
            {
                Game_PlaySound("window_close");'''
        new_reset_opt = '''            if (g_optionCanReset && CheckAndDiscard(g_isReset))
            {
                Game_PlaySound("window_close");
#if defined(MARATHON_IOS_PORT)
                if (static_cast<const void*>(config) == static_cast<const void*>(&Config::GenericButtonMap))
                {
                    MarathonIOS_ResetGenericButtonMap();
                }
#endif'''
        assert old_reset_opt in osrc, "Failed to locate CheckAndDiscard(g_isReset) in ui/options_menu.cpp"
        osrc = osrc.replace(old_reset_opt, new_reset_opt, 1)

        old_else_val = '''    else
    {
        valueText = config->GetValueLocalised(Config::Language);
        isValueCentred = true;
    }'''
        new_else_val = '''    else
    {
#if defined(MARATHON_IOS_PORT)
        if (static_cast<const void*>(config) == static_cast<const void*>(&Config::GenericButtonMap))
        {
            const bool hasCustom = MarathonIOS_HasCustomGenericButtonMap();
            switch (Config::Language.Value)
            {
                case ELanguage::Japanese: valueText = hasCustom ? "カスタム" : "標準 (Xbox)"; break;
                case ELanguage::German:   valueText = hasCustom ? "Benutzerdef." : "Standard (Xbox)"; break;
                case ELanguage::French:   valueText = hasCustom ? "Personnalisé" : "Défaut (Xbox)"; break;
                case ELanguage::Spanish:  valueText = hasCustom ? "Personalizado" : "Estándar (Xbox)"; break;
                case ELanguage::Italian:  valueText = hasCustom ? "Personalizzata" : "Predefinita (Xbox)"; break;
                default:                  valueText = hasCustom ? "Custom" : "Default (Xbox)"; break;
            }
            isValueCentred = true;
        }
        else if (static_cast<const void*>(config) == static_cast<const void*>(&Config::CloudSaveAccount))
        {
            MarathonCloudSaveStatusSnapshot snap{};
            MarathonIOS_CloudSaveGetStatusSnapshot(&snap);
            if (!snap.clientConfigured)
                valueText = Localise("CloudSave_Status_NotConfigured");
            else if (snap.state == MARATHON_CLOUD_STATE_SIGNING_IN)
                valueText = Localise("CloudSave_Status_SigningIn");
            else if (!snap.signedIn)
                valueText = Localise("CloudSave_Status_NotConnected");
            else if (snap.email[0] != '\\\\0')
                valueText = snap.email;
            else
                valueText = "Google Drive";
            isValueCentred = true;
        }
        else if (static_cast<const void*>(config) == static_cast<const void*>(&Config::CloudSaveSyncNow))
        {
            MarathonCloudSaveStatusSnapshot snap{};
            MarathonIOS_CloudSaveGetStatusSnapshot(&snap);
            switch (snap.state)
            {
                case MARATHON_CLOUD_STATE_NOT_CONFIGURED: valueText = Localise("CloudSave_Status_NotConfigured"); break;
                case MARATHON_CLOUD_STATE_SIGNED_OUT:     valueText = Localise("CloudSave_Status_NotConnected"); break;
                case MARATHON_CLOUD_STATE_SIGNING_IN:     valueText = Localise("CloudSave_Status_SigningIn"); break;
                case MARATHON_CLOUD_STATE_SYNCING:        valueText = Localise("CloudSave_Status_Syncing"); break;
                case MARATHON_CLOUD_STATE_UPLOADING:      valueText = Localise("CloudSave_Status_Uploading"); break;
                case MARATHON_CLOUD_STATE_DOWNLOADING:    valueText = Localise("CloudSave_Status_Downloading"); break;
                case MARATHON_CLOUD_STATE_SYNCED:         valueText = Localise("CloudSave_Status_Synced"); break;
                case MARATHON_CLOUD_STATE_OFFLINE_QUEUED: valueText = Localise("CloudSave_Status_OfflineQueued"); break;
                case MARATHON_CLOUD_STATE_CONFLICT:       valueText = Localise("CloudSave_Status_Conflict"); break;
                case MARATHON_CLOUD_STATE_ERROR:          valueText = Localise("CloudSave_Status_Error"); break;
                default:                                  valueText = Localise("CloudSave_Status_Ready"); break;
            }
            isValueCentred = true;
        }
        else if (static_cast<const void*>(config) == static_cast<const void*>(&Config::CloudSaveUpload))
        {
            valueText = Localise("CloudSave_Action_Upload");
            isValueCentred = true;
        }
        else if (static_cast<const void*>(config) == static_cast<const void*>(&Config::CloudSaveDownload))
        {
            valueText = Localise("CloudSave_Action_Download");
            isValueCentred = true;
        }
        else
#endif
        {
            valueText = config->GetValueLocalised(Config::Language);
            isValueCentred = true;
        }
    }'''
        assert old_else_val in osrc, "Failed to locate fallback valueText block in ui/options_menu.cpp"
        osrc = osrc.replace(old_else_val, new_else_val, 1)

        # Do not consume OptionsMenu pad inputs while a native Sonic '06 MessageWindow (e.g. Cloud Save conflict/confirmation) is open!
        old_idle_open = '            if (s_commonMenu.IsOpen())'
        new_idle_open = '            if (s_commonMenu.IsOpen() && !MessageWindow::s_isVisible)'
        assert old_idle_open in osrc, "Failed to locate s_commonMenu.IsOpen() in ui/options_menu.cpp"
        osrc = osrc.replace(old_idle_open, new_idle_open, 1)

        # Hoist s_isProcessedMessages to file scope and reset it + edge flags on OptionsMenu::Open()
        # so rapid open/close cycles NEVER skip MainCursorIntro/OptionsIntro or leak stale edges!
        old_draw_sig = '''void OptionsMenu::Draw()'''
        new_draw_sig = '''static bool s_isProcessedMessages{};

void OptionsMenu::Draw()'''
        assert old_draw_sig in osrc, "Failed to locate void OptionsMenu::Draw() in ui/options_menu.cpp"
        osrc = osrc.replace(old_draw_sig, new_draw_sig, 1)

        old_local_pm = '''            static bool s_isProcessedMessages{};

            if (closingTime >= 0.5)'''
        new_local_pm = '''            if (closingTime >= 0.5)'''
        assert old_local_pm in osrc, "Failed to locate local s_isProcessedMessages in ui/options_menu.cpp"
        osrc = osrc.replace(old_local_pm, new_local_pm, 1)

        old_open_reset = '''    s_state = OptionsMenuState::Opening;
    s_isVisible = true;
    s_isPause = isPause;'''
        new_open_reset = '''    s_state = OptionsMenuState::Opening;
    s_isVisible = true;
    s_isPause = isPause;
    s_isProcessedMessages = false;
    g_isAccepted = false;
    g_isDeclined = false;
    g_isReset = false;'''
        assert old_open_reset in osrc, "Failed to locate OptionsMenu::Open state init in ui/options_menu.cpp"
        osrc = osrc.replace(old_open_reset, new_open_reset, 1)

        # Fix upstream OptionsMenuState::Closing race: if Config::Save() or a slow frame causes
        # closingTime to jump directly from <0.5 to >=1.0, dispatch MainCursorIntro & OptionsIntro
        # BEFORE setting s_pMainMenuTask = nullptr / s_isVisible = false so MainMenuTask NEVER deadlocks!
        old_closing_block = '''            if (closingTime >= 0.5)
            {
                if (closingTime >= 1.0)
                {
                    MainMenuTaskPatches::s_hideButtonWindow = false;
                    g_isClosingButtonWindow = true;
                    s_isProcessedMessages = false;
                    s_pMainMenuTask = nullptr;
                    s_isVisible = false;
                    break;
                }

                if (!s_isProcessedMessages && s_pMainMenuTask)
                {
                    guest_stack_var<Sonicteam::Message::HUDMainMenu::MsgSetCursor> msgSetCursor
                    (
                        Sonicteam::HUDMainMenu::HUDMainMenuState_MainCursorIntro,
                        s_pMainMenuTask->m_MainMenuSelectedIndex
                    );

                    // Play cursor intro animation.
                    s_pMainMenuTask->m_pHUDMainMenu->ProcessMessage(msgSetCursor.get());

                    guest_stack_var<Sonicteam::Message::HUDMainMenu::MsgTransition> msgTransition
                    (
                        Sonicteam::HUDMainMenu::HUDMainMenuState_OptionsIntro, 3
                    );

                    // Play options -> main menu transition.
                    s_pMainMenuTask->m_pHUDMainMenu->ProcessMessage(msgTransition.get());

                    s_isProcessedMessages = true;
                }
            }'''
        new_closing_block = '''            if (closingTime >= 0.5)
            {
                if (!s_isProcessedMessages && s_pMainMenuTask)
                {
                    guest_stack_var<Sonicteam::Message::HUDMainMenu::MsgSetCursor> msgSetCursor
                    (
                        Sonicteam::HUDMainMenu::HUDMainMenuState_MainCursorIntro,
                        s_pMainMenuTask->m_MainMenuSelectedIndex
                    );

                    // Play cursor intro animation.
                    s_pMainMenuTask->m_pHUDMainMenu->ProcessMessage(msgSetCursor.get());

                    guest_stack_var<Sonicteam::Message::HUDMainMenu::MsgTransition> msgTransition
                    (
                        Sonicteam::HUDMainMenu::HUDMainMenuState_OptionsIntro, 3
                    );

                    // Play options -> main menu transition.
                    s_pMainMenuTask->m_pHUDMainMenu->ProcessMessage(msgTransition.get());

                    s_isProcessedMessages = true;
                }

                if (closingTime >= 1.0)
                {
                    MainMenuTaskPatches::s_hideButtonWindow = false;
                    g_isClosingButtonWindow = true;
                    s_isProcessedMessages = false;
                    s_pMainMenuTask = nullptr;
                    s_isVisible = false;
                    break;
                }
            }'''
        assert old_closing_block in osrc, "Failed to locate OptionsMenuState::Closing block in ui/options_menu.cpp"
        osrc = osrc.replace(old_closing_block, new_closing_block, 1)

        opt_c.write_text(osrc, encoding="utf-8")
        print("Patched ui/options_menu.cpp: added InputDevice + GenericButtonMap modal + PerformanceMode + Audio3DMode + Closing deadlock fix.")

# 5i. user/config.h: aggiungi enum EPerformanceMode, EMetalFXUpscaling, EFrameGeneration ed EOutputResolutionScale
if cfg_h.exists():
    chsrc = cfg_h.read_text(encoding="utf-8")
    if "enum class EPerformanceMode" not in chsrc:
        old_ui_enum = '''enum class EUIAlignmentMode : uint32_t
{
    Edge,
    Centre
};'''
        new_ui_enum = '''enum class EUIAlignmentMode : uint32_t
{
    Edge,
    Centre
};

enum class EPerformanceMode : uint32_t
{
    Normal,
    Eco,
    Boost,
    Ultra,
    Advanced
};

enum class EMetalFXUpscaling : uint32_t
{
    Off,
    Temporal,
    Spatial
};

enum class EFrameGeneration : uint32_t
{
    Off,
    On
};

enum class EOutputResolutionScale : uint32_t
{
    Scale50,
    Scale60,
    Scale75,
    Scale85,
    Scale100
};

enum class EMultiplayerVideoQuality : uint32_t
{
    Smooth,
    Balanced,
    High
};

enum class EAudio3DMode : uint32_t
{
    Off,
    Auto,
    PhoneSpeakers,
    TVSpeakers,
    Headphones
};

enum class EInputDevice : uint32_t
{
    Touch,
    KeyboardMouse,
    Xbox,
    PS,
    Generic
};

enum class EModPerfControlMode : uint32_t
{
    Dynamic,
    Custom
};

enum class EModDrawDistanceOverride : uint32_t
{
    Auto,
    Original,
    Dist450m,
    Dist300m,
    Dist220m,
    Dist160m,
    Dist120m,
    Dist90m,
    Dist70m,
    Dist50m
};

enum class EModFrustumCullOverride : uint32_t
{
    On,
    Off
};

enum class EModShadowOverride : uint32_t
{
    Auto,
    All4Cascades,
    Near1Cascade,
    Off
};

enum class EModResolutionOverride : uint32_t
{
    Auto,
    UserPreset
};

enum class EModFgOverride : uint32_t
{
    Auto,
    ForceOn,
    Off
};

enum class EModThermalTierOverride : uint32_t
{
    Auto,
    Off
};'''
        assert old_ui_enum in chsrc, "Failed to locate EUIAlignmentMode in user/config.h"
        chsrc = chsrc.replace(old_ui_enum, new_ui_enum, 1)
        ci_start = chsrc.find("enum class EControllerIcons : uint32_t")
        assert ci_start != -1, "Failed to locate EControllerIcons in user/config.h"
        ci_end = chsrc.find("\\n};", ci_start)
        assert ci_end != -1, "Failed to locate EControllerIcons closing brace in user/config.h"
        if "KeyboardMouse" not in chsrc[ci_start:ci_end]:
            chsrc = chsrc[:ci_end] + ",\\n    KeyboardMouse" + chsrc[ci_end:]
        cfg_h.write_text(chsrc, encoding="utf-8")
        print("Patched user/config.h: added EInputDevice, KeyboardMouse EControllerIcons, EPerformanceMode & EAudio3DMode enums.")

# 5j. user/config_def.h: aggiungi Multiplayer 2P in "System", InputDevice + GenericButtonMap in "Input", Audio3DMode in "Audio" + controlli prestazioni in "Video"
if cfg_def_h.exists():
    dsrc = cfg_def_h.read_text(encoding="utf-8")
    old_sys_end = 'CONFIG_DEFINE("System", bool, ShowConsole, false, false);'
    new_sys_end = (
        'CONFIG_DEFINE("System", bool, ShowConsole, false, false);\\n'
        'CONFIG_DEFINE_LOCALISED("System", bool, MultiplayerSplitScreen, false, false);\\n'
        'CONFIG_DEFINE_ENUM_LOCALISED("System", EMultiplayerVideoQuality, MultiplayerVideoQuality, EMultiplayerVideoQuality::Balanced, false);'
    )
    if "MultiplayerSplitScreen" not in dsrc:
        assert old_sys_end in dsrc, "Failed to locate ShowConsole definition in user/config_def.h"
        dsrc = dsrc.replace(old_sys_end, new_sys_end, 1)

    old_inp_start = 'CONFIG_DEFINE_ENUM_LOCALISED("Input", ECameraRotationMode, HorizontalCamera, ECameraRotationMode::Reverse, false);'
    new_inp_start = (
        'CONFIG_DEFINE_ENUM_LOCALISED("Input", EInputDevice, InputDevice, EInputDevice::Touch, false);\\n'
        'CONFIG_DEFINE_LOCALISED("Input", bool, GenericButtonMap, false, false);\\n'
        'CONFIG_DEFINE_LOCALISED("Input", bool, Vibration, true, false);\\n'
        'CONFIG_DEFINE_ENUM_LOCALISED("Input", ECameraRotationMode, HorizontalCamera, ECameraRotationMode::Reverse, false);'
    )
    if "InputDevice" not in dsrc:
        assert old_inp_start in dsrc, "Failed to locate HorizontalCamera definition in user/config_def.h"
        dsrc = dsrc.replace(old_inp_start, new_inp_start, 1)

    old_aud_ch = 'CONFIG_DEFINE_ENUM_LOCALISED("Audio", EChannelConfiguration, ChannelConfiguration, EChannelConfiguration::Stereo, false);'
    new_aud_ch = (
        'CONFIG_DEFINE_ENUM_LOCALISED("Audio", EChannelConfiguration, ChannelConfiguration, EChannelConfiguration::Stereo, false);\\n'
        'CONFIG_DEFINE_ENUM_LOCALISED("Audio", EAudio3DMode, Audio3DMode, EAudio3DMode::Auto, false);'
    )
    if "Audio3DMode" not in dsrc:
        assert old_aud_ch in dsrc, "Failed to locate ChannelConfiguration definition in user/config_def.h"
        dsrc = dsrc.replace(old_aud_ch, new_aud_ch, 1)

    old_showfps_def = 'CONFIG_DEFINE("Video", bool, ShowFPS, false, false);'
    new_showfps_def = (
        'CONFIG_DEFINE_ENUM_LOCALISED("Video", EPerformanceMode, PerformanceMode, EPerformanceMode::Normal, false);\\n'
        'CONFIG_DEFINE_LOCALISED("Video", bool, ShowFPS, false, false);\\n'
        'CONFIG_DEFINE_LOCALISED("Video", bool, ThermalScaling, true, false);\\n'
        'CONFIG_DEFINE_LOCALISED("Video", bool, UnrestrictedThermal, false, false);\\n'
        'CONFIG_DEFINE_ENUM_LOCALISED("Video", EMetalFXUpscaling, MetalFXUpscaling, EMetalFXUpscaling::Spatial, false);\\n'
        'CONFIG_DEFINE_ENUM_LOCALISED("Video", EFrameGeneration, FrameGeneration, EFrameGeneration::Off, false);\\n'
        'CONFIG_DEFINE_ENUM_LOCALISED("Video", EOutputResolutionScale, OutputResolutionScale, EOutputResolutionScale::Scale75, false);\\n'
        'CONFIG_DEFINE_ENUM_LOCALISED("Video", EModPerfControlMode, ModPerfControlMode, EModPerfControlMode::Dynamic, false);\\n'
        'CONFIG_DEFINE_ENUM_LOCALISED("Video", EModDrawDistanceOverride, ModDrawDistanceOverride, EModDrawDistanceOverride::Auto, false);\\n'
        'CONFIG_DEFINE_ENUM_LOCALISED("Video", EModFrustumCullOverride, ModFrustumCullOverride, EModFrustumCullOverride::On, false);\\n'
        'CONFIG_DEFINE_ENUM_LOCALISED("Video", EModShadowOverride, ModShadowOverride, EModShadowOverride::Auto, false);\\n'
        'CONFIG_DEFINE_ENUM_LOCALISED("Video", EModResolutionOverride, ModResolutionOverride, EModResolutionOverride::Auto, false);\\n'
        'CONFIG_DEFINE_ENUM_LOCALISED("Video", EModFgOverride, ModFgOverride, EModFgOverride::Auto, false);\\n'
        'CONFIG_DEFINE_ENUM_LOCALISED("Video", EModThermalTierOverride, ModThermalTierOverride, EModThermalTierOverride::Auto, false);\\n'
        'CONFIG_DEFINE_LOCALISED("SaveData", bool, CloudSaveAccount, false, false);\\n'
        'CONFIG_DEFINE_LOCALISED("SaveData", bool, CloudSaveAutoSync, true, false);\\n'
        'CONFIG_DEFINE_LOCALISED("SaveData", bool, CloudSaveSyncNow, false, false);\\n'
        'CONFIG_DEFINE_LOCALISED("SaveData", bool, CloudSaveUpload, false, false);\\n'
        'CONFIG_DEFINE_LOCALISED("SaveData", bool, CloudSaveDownload, false, false);'
    )
    if "PerformanceMode" not in dsrc:
        assert old_showfps_def in dsrc, "Failed to locate ShowFPS definition in user/config_def.h"
        dsrc = dsrc.replace(old_showfps_def, new_showfps_def, 1)
    cfg_def_h.write_text(dsrc, encoding="utf-8")
    print("Patched user/config_def.h: added InputDevice, GenericButtonMap, Multiplayer 2P, Audio3DMode, PerformanceMode & CloudSave options.")

# 5k. locale/config_locale.cpp: aggiungi localizzazione 6 lingue di PerformanceMode, ThermalScaling, ShowFPS, MetalFXUpscaling, FrameGeneration e OutputResolutionScale
if cfg_loc_c.exists():
    clsrc = cfg_loc_c.read_text(encoding="utf-8")
    if "CONFIG_DEFINE_LOCALE(PerformanceMode)" not in clsrc:
        anchor_brightness = "CONFIG_DEFINE_LOCALE(Brightness)"
        showfps_locale = '''CONFIG_DEFINE_LOCALE(PerformanceMode)
{
    { ELanguage::English,  { "Performance Mode", "Normal: 60 FPS | Eco: low-power 60 FPS | Boost: 120 FPS Cool (FG2x) | Ultra: 120 FPS HD (FG2x) | Advanced: manual expert settings." } },
    { ELanguage::Japanese, { "パフォーマンスモード", "標準: 実60FPS | エコ: 省電力60FPS | ブースト: 軽量120FPS (FG2x) | ウルトラ: 高解像度120FPS (FG2x) | 詳細: 手動設定" } },
    { ELanguage::German,   { "Leistungsmodus", "Normal: 60 FPS | Eco: sparsame 60 FPS | Boost: 120 FPS Kühl (FG2x) | Ultra: 120 FPS HD (FG2x) | Erweitert: Experten-Einstellungen." } },
    { ELanguage::French,   { "Mode performance", "Normal : 60 IPS | Éco : 60 IPS économes | Boost : 120 IPS Fluide (FG2x) | Ultra : 120 IPS HD (FG2x) | Avancé : réglages experts." } },
    { ELanguage::Spanish,  { "Modo de rendimiento", "Normal: 60 FPS | Eco: 60 FPS de bajo consumo | Boost: 120 FPS Fluido (FG2x) | Ultra: 120 FPS HD (FG2x) | Avanzado: ajustes manuales." } },
    { ELanguage::Italian,  { "Modalità prestazioni", "Normale: 60 FPS | Eco: 60 FPS a basso consumo | Boost: 120 FPS Fluido (FG2x) | Ultra: 120 FPS HD (FG2x) | Avanzate: controlli manuali." } }
};

CONFIG_DEFINE_ENUM_LOCALE(EPerformanceMode)
{
    {
        ELanguage::English,
        {
            { EPerformanceMode::Normal,   { "Normal (60 FPS)", "Real 60 FPS with balanced crispness. Temperature may rise while holding a locked 60 FPS." } },
            { EPerformanceMode::Eco,      { "Eco (60 FPS)", "Aggressive MetalFX scaling to reduce load and heat while holding a locked 60 FPS." } },
            { EPerformanceMode::Boost,    { "Boost (120 FPS FG)", "120 FPS via 60Hz simulation + 2x FrameGen and 60% scaling. Low heat and locked 120 FPS." } },
            { EPerformanceMode::Ultra,    { "Ultra (120 FPS HD)", "High-resolution 120 FPS via 60Hz simulation + 2x FrameGen (85% Retina, 100% 3D, true 1x game speed)." } },
            { EPerformanceMode::Advanced, { "Advanced (Manual)", "Unlocks all expert FPS, MetalFX, Frame Generation, resolution, and graphics controls." } }
        }
    },
    {
        ELanguage::Japanese,
        {
            { EPerformanceMode::Normal,   { "標準 (60 FPS)", "実60FPSを安定維持するバランス設定です" } },
            { EPerformanceMode::Eco,      { "エコ (60 FPS)", "MetalFXスケーリングで発熱とフレーム落ちを抑えて60FPSを維持します" } },
            { EPerformanceMode::Boost,    { "ブースト (120 FPS FG)", "60Hz処理+2倍フレーム生成と軽量スケーリングで120FPSを維持します" } },
            { EPerformanceMode::Ultra,    { "ウルトラ (120 FPS HD)", "高解像度(85%出力/100%内部)＋2倍フレーム生成で等速120FPSを実現します" } },
            { EPerformanceMode::Advanced, { "詳細設定 (手動)", "FPS・MetalFX・フレーム生成・解像度などの上級設定を解放します" } }
        }
    },
    {
        ELanguage::German,
        {
            { EPerformanceMode::Normal,   { "Normal (60 FPS)", "Echte 60 FPS mit ausgewogener Grafik. Hält 60 FPS stabil auch bei Erwärmung." } },
            { EPerformanceMode::Eco,      { "Eco (60 FPS)", "Starkes MetalFX-Scaling für geringere Last und stabile 60 FPS ohne Einbrüche." } },
            { EPerformanceMode::Boost,    { "Boost (120 FPS FG)", "120 FPS via 60Hz-Logik + 2x FrameGen mit 60% Scaling für maximale Stabilität." } },
            { EPerformanceMode::Ultra,    { "Ultra (120 FPS HD)", "Scharfe 120 FPS HD via 60Hz-Logik + 2x FrameGen (85% Retina, 100% 3D, echtes 1x Tempo)." } },
            { EPerformanceMode::Advanced, { "Erweitert (Manuell)", "Schaltet alle Experten-Optionen für FPS, Scaling und Grafik frei." } }
        }
    },
    {
        ELanguage::French,
        {
            { EPerformanceMode::Normal,   { "Normal (60 IPS)", "60 IPS réels équilibrés. Maintient 60 IPS constants même si l'appareil chauffe." } },
            { EPerformanceMode::Eco,      { "Éco (60 IPS)", "Scaling MetalFX agressif pour réduire la charge et la chaleur à 60 IPS." } },
            { EPerformanceMode::Boost,    { "Boost (120 IPS FG)", "120 IPS via simulation 60Hz + FrameGen 2x et scaling 60% très fluide." } },
            { EPerformanceMode::Ultra,    { "Ultra (120 IPS HD)", "120 IPS haute définition via simulation 60Hz + FrameGen 2x (85% Retina, 100% 3D, vitesse réelle 1x)." } },
            { EPerformanceMode::Advanced, { "Avancé (Manuel)", "Débloque tous les réglages experts FPS, MetalFX et graphiques." } }
        }
    },
    {
        ELanguage::Spanish,
        {
            { EPerformanceMode::Normal,   { "Normal (60 FPS)", "60 FPS reales equilibrados. Mantiene 60 FPS firmes incluso si sube la temperatura." } },
            { EPerformanceMode::Eco,      { "Eco (60 FPS)", "Escalado MetalFX agresivo para reducir carga y temperatura a 60 FPS sin caídas." } },
            { EPerformanceMode::Boost,    { "Boost (120 FPS FG)", "120 FPS mediante simulación 60Hz + FrameGen 2x y escalado 60%." } },
            { EPerformanceMode::Ultra,    { "Ultra (120 FPS HD)", "120 FPS en alta resolución mediante 60Hz + FrameGen 2x (85% Retina, 100% 3D, velocidad real 1x)." } },
            { EPerformanceMode::Advanced, { "Avanzado (Manual)", "Desbloquea todos los ajustes expertos de FPS, MetalFX y gráficos." } }
        }
    },
    {
        ELanguage::Italian,
        {
            { EPerformanceMode::Normal,   { "Normale (60 FPS)", "60 FPS reali e bilanciati. La temperatura può salire mantenendo i 60 FPS stabili." } },
            { EPerformanceMode::Eco,      { "Eco (60 FPS)", "Scaling MetalFX spinto per ridurre il carico e il calore mantenendo i 60 FPS stabili." } },
            { EPerformanceMode::Boost,    { "Boost (120 FPS FG)", "120 FPS fluidi con simulazione 60Hz + FrameGen 2x e scaling 60% a basso calore." } },
            { EPerformanceMode::Ultra,    { "Ultra (120 FPS HD)", "120 FPS ad alta risoluzione con 60Hz + FrameGen 2x (85% Retina, 100% 3D, velocità gioco reale 1x)." } },
            { EPerformanceMode::Advanced, { "Avanzate (Manuale)", "Sblocca tutti i parametri esperti per FPS, FrameGen, scaling e grafica." } }
        }
    }
};

CONFIG_DEFINE_LOCALE(ThermalScaling)
{
    { ELanguage::English,  { "Dynamic Thermal Scaling", "Automatically scales output resolution under heavy GPU load to hold target FPS; turn Off in Advanced mode to lock manual resolution." } },
    { ELanguage::Japanese, { "動的サーマルスケーリング", "GPU高負荷時に出力解像度を自動調整して目標FPSを維持します。オフにすると手動解像度に固定します" } },
    { ELanguage::German,   { "Dynamisches Thermal-Scaling", "Passt die Ausgabeauflösung bei hoher GPU-Last automatisch an, um die Ziel-FPS zu halten." } },
    { ELanguage::French,   { "Scaling thermique dynamique", "Ajuste automatiquement la résolution sous forte charge GPU pour maintenir les IPS cibles." } },
    { ELanguage::Spanish,  { "Escalado térmico dinámico", "Ajusta automáticamente la resolución bajo alta carga GPU para mantener los FPS objetivo." } },
    { ELanguage::Italian,  { "Protezione termica", "Scala dinamicamente la risoluzione sotto carico GPU per mantenere gli FPS stabili; disattiva per bloccare la risoluzione manuale." } }
};

CONFIG_DEFINE_LOCALE(UnrestrictedThermal)
{
    { ELanguage::English,  { "Ignore Thermal Limits (Experimental)", "EXPERIMENTAL / NOT RECOMMENDED: Disables all app-side thermal caps (dynamic scaling, AutoFG pauses, FPS limit). Device may overheat." } },
    { ELanguage::Japanese, { "温度制限を解除 (実験的)", "実験的・非推奨: アプリ側の全サーマル制限（自動スケーリング・AutoFG停止・FPS制限）を無効化します。本体が高温になる恐れがあります" } },
    { ELanguage::German,   { "Thermische Limits ignorieren (Experimentell)", "EXPERIMENTELL / NICHT EMPFOHLEN: Deaktiviert alle App-Temperaturlimits (Scaling, AutoFG-Pause, FPS-Limit). Gerät kann sehr heiß werden." } },
    { ELanguage::French,   { "Ignorer limites thermiques (Expérimental)", "EXPÉRIMENTAL / DÉCONSEILLÉ : Désactive toutes les limites thermiques (scaling, pause AutoFG, limite IPS). L'appareil peut beaucoup chauffer." } },
    { ELanguage::Spanish,  { "Ignorar límites térmicos (Experimental)", "EXPERIMENTAL / NO RECOMENDADO: Desactiva todos los límites térmicos (escalado, pausa AutoFG, tope FPS). El teléfono puede calentarse mucho." } },
    { ELanguage::Italian,  { "Ignora limiti termici (Sperimentale)", "SPERIMENTALE E SCONSIGLIATO: Disattiva ogni blocco termico dell'app (scaling, pausa AutoFG, taglio FPS). Il telefono può scaldarsi molto." } }
};

CONFIG_DEFINE_LOCALE(ShowFPS)
{
    { ELanguage::English,  { "Show FPS", "Display a real-time frame rate counter in the top-left corner of the screen." } },
    { ELanguage::Japanese, { "FPS表示", "画面の左上に現在のフレームレートを表示します" } },
    { ELanguage::German,   { "FPS anzeigen", "Zeige eine Echtzeit-Bildwiederholrate oben links auf dem Bildschirm an." } },
    { ELanguage::French,   { "Afficher les IPS", "Affiche le compteur d'images par seconde en temps réel en haut à gauche de l'écran." } },
    { ELanguage::Spanish,  { "Mostrar FPS", "Muestra un contador de fotogramas por segundo en la esquina superior izquierda." } },
    { ELanguage::Italian,  { "Mostra FPS", "Mostra il contatore degli FPS in tempo reale nell'angolo in alto a sinistra dello schermo." } }
};

CONFIG_DEFINE_LOCALE(MetalFXUpscaling)
{
    { ELanguage::English,  { "MetalFX Upscaling", "Hardware-accelerated Apple MetalFX temporal or spatial upscaling from internal render scale to crisp display output." } },
    { ELanguage::Japanese, { "MetalFXアップスケーリング", "Apple MetalFXのテンポラルまたは空間スケーリングで低負荷かつ高精細に描画します" } },
    { ELanguage::German,   { "MetalFX-Upscaling", "Hardwarebeschleunigtes Apple MetalFX Temporal- oder Spatial-Upscaling für scharfe Grafik bei geringer GPU-Last." } },
    { ELanguage::French,   { "Mise à l'échelle MetalFX", "Upscaling matériel Apple MetalFX temporel ou spatial pour une image nette et un GPU plus frais." } },
    { ELanguage::Spanish,  { "Escalado MetalFX", "Escalado por hardware Apple MetalFX temporal o espacial para imagen nítida y menor temperatura." } },
    { ELanguage::Italian,  { "MetalFX Upscaling", "Upscaling hardware nativo Apple MetalFX temporale o spaziale per immagine nitida e GPU fresca." } }
};

CONFIG_DEFINE_ENUM_LOCALE(EMetalFXUpscaling)
{
    {
        ELanguage::English,
        {
            { EMetalFXUpscaling::Off,      { "Off", "" } },
            { EMetalFXUpscaling::Temporal, { "Temporal", "" } },
            { EMetalFXUpscaling::Spatial,  { "Spatial", "" } }
        }
    },
    {
        ELanguage::Japanese,
        {
            { EMetalFXUpscaling::Off,      { "オフ", "" } },
            { EMetalFXUpscaling::Temporal, { "テンポラル", "" } },
            { EMetalFXUpscaling::Spatial,  { "空間", "" } }
        }
    },
    {
        ELanguage::German,
        {
            { EMetalFXUpscaling::Off,      { "Aus", "" } },
            { EMetalFXUpscaling::Temporal, { "Temporal", "" } },
            { EMetalFXUpscaling::Spatial,  { "Spatial", "" } }
        }
    },
    {
        ELanguage::French,
        {
            { EMetalFXUpscaling::Off,      { "Désactivé", "" } },
            { EMetalFXUpscaling::Temporal, { "Temporel", "" } },
            { EMetalFXUpscaling::Spatial,  { "Spatial", "" } }
        }
    },
    {
        ELanguage::Spanish,
        {
            { EMetalFXUpscaling::Off,      { "Desactivado", "" } },
            { EMetalFXUpscaling::Temporal, { "Temporal", "" } },
            { EMetalFXUpscaling::Spatial,  { "Espacial", "" } }
        }
    },
    {
        ELanguage::Italian,
        {
            { EMetalFXUpscaling::Off,      { "Disattivato", "" } },
            { EMetalFXUpscaling::Temporal, { "Temporale", "" } },
            { EMetalFXUpscaling::Spatial,  { "Spaziale", "" } }
        }
    }
};

CONFIG_DEFINE_LOCALE(FrameGeneration)
{
    { ELanguage::English,  { "MetalFX Frame Gen", "Native Apple MetalFX Frame Interpolation (2x). Doubles base FPS (60->120) with clean HUD compositing." } },
    { ELanguage::Japanese, { "MetalFXフレーム生成", "Apple MetalFXフレーム補間 (2x) で60->120 FPSを実現します" } },
    { ELanguage::German,   { "MetalFX Frame Gen", "Native Apple MetalFX Frame Interpolation (2x) für 60->120 FPS mit sauberem HUD." } },
    { ELanguage::French,   { "MetalFX Frame Gen", "Interpolation native Apple MetalFX (2x) doublant les IPS (60->120) avec HUD propre." } },
    { ELanguage::Spanish,  { "MetalFX Frame Gen", "Interpolación nativa Apple MetalFX (2x) que duplica FPS (60->120) con HUD limpio." } },
    { ELanguage::Italian,  { "MetalFX Frame Gen", "Interpolazione nativa Apple MetalFX (2x): raddoppia gli FPS base (60->120) con HUD pulito." } }
};

CONFIG_DEFINE_ENUM_LOCALE(EFrameGeneration)
{
    {
        ELanguage::English,
        {
            { EFrameGeneration::Off, { "Off", "" } },
            { EFrameGeneration::On,  { "On (2x)", "" } }
        }
    },
    {
        ELanguage::Japanese,
        {
            { EFrameGeneration::Off, { "オフ", "" } },
            { EFrameGeneration::On,  { "オン (2x)", "" } }
        }
    },
    {
        ELanguage::German,
        {
            { EFrameGeneration::Off, { "Aus", "" } },
            { EFrameGeneration::On,  { "Ein (2x)", "" } }
        }
    },
    {
        ELanguage::French,
        {
            { EFrameGeneration::Off, { "Désactivé", "" } },
            { EFrameGeneration::On,  { "Activé (2x)", "" } }
        }
    },
    {
        ELanguage::Spanish,
        {
            { EFrameGeneration::Off, { "Desactivado", "" } },
            { EFrameGeneration::On,  { "Activado (2x)", "" } }
        }
    },
    {
        ELanguage::Italian,
        {
            { EFrameGeneration::Off, { "Disattivato", "" } },
            { EFrameGeneration::On,  { "Attivo (2x)", "" } }
        }
    }
};

CONFIG_DEFINE_LOCALE(OutputResolutionScale)
{
    { ELanguage::English,  { "Output Scale", "Adjusts display output resolution (50%-100% of native Retina) to balance sharpness, heat, and 120Hz headroom." } },
    { ELanguage::Japanese, { "出力解像度スケール", "ディスプレイ出力解像度をネイティブの50%〜100%で調整し、発熱と120Hz性能を調整します" } },
    { ELanguage::German,   { "Ausgabe-Skalierung", "Passt die Ausgabeauflösung (50%-100% nativ) für Schärfe, Temperatur und 120Hz-Reserve an." } },
    { ELanguage::French,   { "Échelle de sortie", "Ajuste la résolution de sortie (50%-100% native) pour équilibrer netteté, chaleur et 120Hz." } },
    { ELanguage::Spanish,  { "Escala de salida", "Ajusta la resolución de salida (50%-100% nativa) para equilibrar nitidez, temperatura y 120Hz." } },
    { ELanguage::Italian,  { "Scala Output", "Regola la risoluzione di output (50%-100% Retina nativa) per bilanciare nitidezza, calore e 120Hz." } }
};

CONFIG_DEFINE_ENUM_LOCALE(EOutputResolutionScale)
{
    {
        ELanguage::English,
        {
            { EOutputResolutionScale::Scale50,  { "50% (Eco)", "" } },
            { EOutputResolutionScale::Scale60,  { "60% (Boost)", "" } },
            { EOutputResolutionScale::Scale75,  { "75% (Cool)", "" } },
            { EOutputResolutionScale::Scale85,  { "85% (Balanced)", "" } },
            { EOutputResolutionScale::Scale100, { "100% (Native)", "" } }
        }
    },
    {
        ELanguage::Japanese,
        {
            { EOutputResolutionScale::Scale50,  { "50% (エコ)", "" } },
            { EOutputResolutionScale::Scale60,  { "60% (ブースト)", "" } },
            { EOutputResolutionScale::Scale75,  { "75% (省発熱)", "" } },
            { EOutputResolutionScale::Scale85,  { "85% (バランス)", "" } },
            { EOutputResolutionScale::Scale100, { "100% (ネイティブ)", "" } }
        }
    },
    {
        ELanguage::German,
        {
            { EOutputResolutionScale::Scale50,  { "50% (Eco)", "" } },
            { EOutputResolutionScale::Scale60,  { "60% (Boost)", "" } },
            { EOutputResolutionScale::Scale75,  { "75% (Kühl)", "" } },
            { EOutputResolutionScale::Scale85,  { "85% (Ausgewogen)", "" } },
            { EOutputResolutionScale::Scale100, { "100% (Nativ)", "" } }
        }
    },
    {
        ELanguage::French,
        {
            { EOutputResolutionScale::Scale50,  { "50% (Éco)", "" } },
            { EOutputResolutionScale::Scale60,  { "60% (Boost)", "" } },
            { EOutputResolutionScale::Scale75,  { "75% (Frais)", "" } },
            { EOutputResolutionScale::Scale85,  { "85% (Équilibré)", "" } },
            { EOutputResolutionScale::Scale100, { "100% (Natif)", "" } }
        }
    },
    {
        ELanguage::Spanish,
        {
            { EOutputResolutionScale::Scale50,  { "50% (Eco)", "" } },
            { EOutputResolutionScale::Scale60,  { "60% (Boost)", "" } },
            { EOutputResolutionScale::Scale75,  { "75% (Frío)", "" } },
            { EOutputResolutionScale::Scale85,  { "85% (Equilibrado)", "" } },
            { EOutputResolutionScale::Scale100, { "100% (Nativo)", "" } }
        }
    },
    {
        ELanguage::Italian,
        {
            { EOutputResolutionScale::Scale50,  { "50% (Eco)", "" } },
            { EOutputResolutionScale::Scale60,  { "60% (Boost)", "" } },
            { EOutputResolutionScale::Scale75,  { "75% (Fresco)", "" } },
            { EOutputResolutionScale::Scale85,  { "85% (Bilanciato)", "" } },
            { EOutputResolutionScale::Scale100, { "100% (Nativa)", "" } }
        }
    }
};

CONFIG_DEFINE_LOCALE(MultiplayerSplitScreen)
{
    { ELanguage::English,  { "2P Dedicated Screen", "Smartphone Mode only: displays Player 1 full-screen on Host and Player 2 full-screen on the paired device instead of split-screen. Disabled in TV Mode." } },
    { ELanguage::Japanese, { "2P専用フルスクリーン", "スマホモード専用: 画面分割の代わりにホストは1P全画面、接続端末は2P全画面で表示します（TVモードでは無効）" } },
    { ELanguage::German,   { "2P Eigener Vollbildschirm", "Nur Smartphone-Modus: Zeigt Spieler 1 im Vollbild auf dem Host und Spieler 2 im Vollbild auf dem verbundenen Gerät. Im TV-Modus deaktiviert." } },
    { ELanguage::French,   { "Écran dédié 2J", "Mode Smartphone uniquement : affiche le Joueur 1 en plein écran sur l'hôte et le Joueur 2 en plein écran sur l'appareil jumelé. Désactivé en mode TV." } },
    { ELanguage::Spanish,  { "Pantalla dedicada 2J", "Solo modo Smartphone: muestra al Jugador 1 a pantalla completa en el host y al Jugador 2 en el dispositivo vinculado. Desactivado en modo TV." } },
    { ELanguage::Italian,  { "Schermo Dedicato 2P", "Solo modalità Smartphone: mostra 1P a schermo intero sull'host e 2P a schermo intero sul dispositivo abbinato invece dello split-screen. Disattivo in modalità TV." } }
};

CONFIG_DEFINE_LOCALE(MultiplayerVideoQuality)
{
    { ELanguage::English,  { "2P Video Quality", "Adjusts live 2P stream resolution and framerate. Smooth is recommended on Personal Hotspot; High is ideal on fast Wi-Fi." } },
    { ELanguage::Japanese, { "2P映像品質", "2Pライブ映像の解像度とフレームレートを調整します。テザリング時は「スムーズ」、高速Wi-Fi時は「高画質」を推奨します" } },
    { ELanguage::German,   { "2P-Videoqualität", "Passt Auflösung und Bildrate des 2P-Streams an. Flüssig empfohlen für Hotspot; Hoch für schnelles WLAN." } },
    { ELanguage::French,   { "Qualité vidéo 2J", "Règle la résolution et la fluidité du flux 2J. Fluide recommandé sur partage de connexion ; Élevée en Wi-Fi rapide." } },
    { ELanguage::Spanish,  { "Calidad de vídeo 2J", "Ajusta resolución y fluidez del vídeo 2J. Fluida recomendada en Hotspot; Alta para Wi-Fi rápido." } },
    { ELanguage::Italian,  { "Qualità Video 2P", "Regola risoluzione e fluidità del video live 2P. Fluida è consigliata su Hotspot; Alta è ideale su Wi-Fi veloce." } }
};

CONFIG_DEFINE_ENUM_LOCALE(EMultiplayerVideoQuality)
{
    {
        ELanguage::English,
        {
            { EMultiplayerVideoQuality::Smooth,   { "Smooth (Hotspot)", "480x270 low-latency stream tuned for maximum FPS over Personal Hotspot." } },
            { EMultiplayerVideoQuality::Balanced, { "Balanced", "640x360 balanced clarity and framerate for Wi-Fi or strong Hotspot." } },
            { EMultiplayerVideoQuality::High,     { "High (Wi-Fi)", "854x480 crisp HD stream for fast local Wi-Fi networks." } }
        }
    },
    {
        ELanguage::Japanese,
        {
            { EMultiplayerVideoQuality::Smooth,   { "スムーズ (テザリング)", "480x270低遅延ストリーム（テザリングでの高FPS向け）" } },
            { EMultiplayerVideoQuality::Balanced, { "バランス", "640x360で画質と滑らかさを両立します" } },
            { EMultiplayerVideoQuality::High,     { "高画質 (Wi-Fi)", "854x480の高精細ストリーム（高速Wi-Fi向け）" } }
        }
    },
    {
        ELanguage::German,
        {
            { EMultiplayerVideoQuality::Smooth,   { "Flüssig (Hotspot)", "480x270 Stream mit minimaler Latenz für maximale FPS über Hotspot." } },
            { EMultiplayerVideoQuality::Balanced, { "Ausgewogen", "640x360 ausgewogene Schärfe und Bildrate für WLAN oder Hotspot." } },
            { EMultiplayerVideoQuality::High,     { "Hoch (WLAN)", "854x480 scharfer HD-Stream für schnelle lokale WLAN-Netze." } }
        }
    },
    {
        ELanguage::French,
        {
            { EMultiplayerVideoQuality::Smooth,   { "Fluide (Hotspot)", "Flux 480x270 basse latence optimisé pour un maximum d'IPS en partage de connexion." } },
            { EMultiplayerVideoQuality::Balanced, { "Équilibrée", "Flux 640x360 équilibrant netteté et fluidité." } },
            { EMultiplayerVideoQuality::High,     { "Élevée (Wi-Fi)", "Flux HD 854x480 très net pour réseaux Wi-Fi locaux rapides." } }
        }
    },
    {
        ELanguage::Spanish,
        {
            { EMultiplayerVideoQuality::Smooth,   { "Fluida (Hotspot)", "Flujo 480x270 de baja latencia optimizado para máximos FPS en Hotspot." } },
            { EMultiplayerVideoQuality::Balanced, { "Equilibrada", "Flujo 640x360 equilibrado entre nitidez y fluidez." } },
            { EMultiplayerVideoQuality::High,     { "Alta (Wi-Fi)", "Flujo HD 854x480 nítido para redes Wi-Fi rápidas." } }
        }
    },
    {
        ELanguage::Italian,
        {
            { EMultiplayerVideoQuality::Smooth,   { "Fluida (Hotspot)", "Stream 480x270 a bassissima latenza per massimi FPS su Hotspot personale." } },
            { EMultiplayerVideoQuality::Balanced, { "Bilanciata", "Stream 640x360 equilibrato tra nitidezza e fluidità." } },
            { EMultiplayerVideoQuality::High,     { "Alta (Wi-Fi)", "Stream HD 854x480 nitido per reti Wi-Fi locali veloci." } }
        }
    }
};

CONFIG_DEFINE_LOCALE(Audio3DMode)
{
    { ELanguage::English,  { "3D Audio", "Algorithmic 5.1 spatial audio with binaural HRTF & transaural crosstalk cancellation for iPhone speakers, any stereo TV, and headphones." } },
    { ELanguage::Japanese, { "3Dオーディオ", "ネイティブ5.1chをバイノーラルHRTF＋クロストークキャンセルで立体音響化。iPhoneスピーカー・通常のステレオTV・ヘッドホンに対応。" } },
    { ELanguage::German,   { "3D-Audio", "Algorithmisches 5.1-Raumklang-Audio mit binauralem HRTF & Crosstalk-Cancellation für iPhone-Lautsprecher, jeden Stereo-TV und Kopfhörer." } },
    { ELanguage::French,   { "Audio 3D", "Audio spatial 5.1 algorithmique (HRTF binaural + annulation de diaphonie) compatible haut-parleurs iPhone, tout téléviseur stéréo et casque." } },
    { ELanguage::Spanish,  { "Audio 3D", "Audio espacial 5.1 algorítmico con HRTF binaural y cancelación de diafonía para altavoces de iPhone, cualquier TV estéreo y auriculares." } },
    { ELanguage::Italian,  { "Audio 3D", "Audio spaziale 3D algoritmico da 5.1 nativo (HRTF binaurale + cancellazione crosstalk): funziona su casse iPhone, qualsiasi TV stereo e cuffie." } }
};

CONFIG_DEFINE_ENUM_LOCALE(EAudio3DMode)
{
    {
        ELanguage::English,
        {
            { EAudio3DMode::Off,           { "Off", "Standard Stereo or Surround output without 3D spatial processing." } },
            { EAudio3DMode::Auto,          { "Auto (iPhone / TV)", "Automatically detects iPhone speakers, TV (HDMI/AirPlay), or headphones and selects the optimal 3D profile." } },
            { EAudio3DMode::PhoneSpeakers, { "iPhone Speakers 3D", "Near-field binaural HRTF + transaural crosstalk cancellation tuned for iPhone stereo speakers with punchy bass." } },
            { EAudio3DMode::TVSpeakers,    { "TV Speakers 3D", "Transaural 3D spatial engine simulating enveloping surround sound on any standard 2ch stereo TV." } },
            { EAudio3DMode::Headphones,    { "Headphones 3D HRTF", "Pure 5.1 binaural HRTF with rear pinna cues and early room reflections for headphones and AirPods." } }
        }
    },
    {
        ELanguage::Japanese,
        {
            { EAudio3DMode::Off,           { "オフ", "3D空間処理を行わない標準ステレオまたはサラウンド出力。" } },
            { EAudio3DMode::Auto,          { "自動 (iPhone / TV)", "iPhoneスピーカー・TV (HDMI/AirPlay)・ヘッドホンを自動判別して最適な3Dプロファイルを適用します。" } },
            { EAudio3DMode::PhoneSpeakers, { "iPhoneスピーカー 3D", "iPhoneのステレオスピーカー向けに調整された近接HRTF＋クロストークキャンセルと低音強化。" } },
            { EAudio3DMode::TVSpeakers,    { "TVスピーカー 3D", "トランスオーラル3D処理により、標準的な2chステレオテレビでも立体的なサラウンド音響を再現します。" } },
            { EAudio3DMode::Headphones,    { "ヘッドホン 3D HRTF", "ヘッドホン・AirPods向けの純粋な5.1chバイノーラルHRTF＋初期反射音。" } }
        }
    },
    {
        ELanguage::German,
        {
            { EAudio3DMode::Off,           { "Aus", "Standard-Stereo- oder Surround-Ausgabe ohne 3D-Raumklang." } },
            { EAudio3DMode::Auto,          { "Auto (iPhone / TV)", "Erkennt iPhone-Lautsprecher, TV (HDMI/AirPlay) oder Kopfhörer automatisch für das optimale 3D-Profil." } },
            { EAudio3DMode::PhoneSpeakers, { "iPhone-Lautsprecher 3D", "Nahfeld-HRTF + Transaural-XTC abgestimmt auf iPhone-Stereolautsprecher mit sattem Bass." } },
            { EAudio3DMode::TVSpeakers,    { "TV-Lautsprecher 3D", "Transaural-3D-Engine für räumlichen Surround-Klang auf jedem normalen Stereo-TV." } },
            { EAudio3DMode::Headphones,    { "Kopfhörer 3D HRTF", "Reines 5.1-Binaural-HRTF mit Pinna-Ortung und Raumreflexionen für Kopfhörer und AirPods." } }
        }
    },
    {
        ELanguage::French,
        {
            { EAudio3DMode::Off,           { "Désactivé", "Sortie Stéréo ou Surround standard sans spatialisation 3D." } },
            { EAudio3DMode::Auto,          { "Auto (iPhone / TV)", "Détecte automatiquement les haut-parleurs iPhone, la TV (HDMI/AirPlay) ou le casque pour le profil 3D idéal." } },
            { EAudio3DMode::PhoneSpeakers, { "Haut-parleurs iPhone 3D", "HRTF binaural + annulation de diaphonie champ proche calibrés pour les haut-parleurs stéréo iPhone." } },
            { EAudio3DMode::TVSpeakers,    { "Haut-parleurs TV 3D", "Moteur spatial transaural 3D simulant un son surround immersif sur tout téléviseur stéréo." } },
            { EAudio3DMode::Headphones,    { "Casque 3D HRTF", "HRTF binaural 5.1 pur avec filtrage pavillonnaire et réflexions acoustiques pour casques et AirPods." } }
        }
    },
    {
        ELanguage::Spanish,
        {
            { EAudio3DMode::Off,           { "Desactivado", "Salida Estéreo o Envolvente estándar sin procesamiento espacial 3D." } },
            { EAudio3DMode::Auto,          { "Auto (iPhone / TV)", "Detecta automáticamente altavoces de iPhone, TV (HDMI/AirPlay) o auriculares con el perfil 3D óptimo." } },
            { EAudio3DMode::PhoneSpeakers, { "Altavoces iPhone 3D", "HRTF binaural + cancelación de diafonía de campo cercano para altavoces estéreo de iPhone." } },
            { EAudio3DMode::TVSpeakers,    { "Altavoces TV 3D", "Motor espacial transaural 3D para simular sonido envolvente en cualquier TV estéreo." } },
            { EAudio3DMode::Headphones,    { "Auriculares 3D HRTF", "HRTF binaural 5.1 puro con pistas traseras y reflexiones de sala para auriculares y AirPods." } }
        }
    },
    {
        ELanguage::Italian,
        {
            { EAudio3DMode::Off,           { "Disattivato", "Output standard Stereo o Surround senza elaborazione spaziale 3D." } },
            { EAudio3DMode::Auto,          { "Auto (iPhone / TV)", "Rileva automaticamente casse iPhone, TV (HDMI/AirPlay) o cuffie e applica il profilo 3D ottimale." } },
            { EAudio3DMode::PhoneSpeakers, { "Casse iPhone 3D", "HRTF binaurale + cancellazione crosstalk near-field per casse stereo iPhone con bassi potenziati." } },
            { EAudio3DMode::TVSpeakers,    { "Altoparlanti TV 3D", "Motore spaziale transaurale 3D per simulare audio surround avvolgente su qualsiasi TV stereo." } },
            { EAudio3DMode::Headphones,    { "Cuffie 3D HRTF", "HRTF 5.1 binaurale puro con indizi posteriori e riflessioni ambientali per cuffie e AirPods." } }
        }
    }
};

CONFIG_DEFINE_LOCALE(InputDevice)
{
    { ELanguage::English,  { "Input Style", "Choose Player 1's input style and prompts. With Touch selected, any connected controller automatically joins as Player 2." } },
    { ELanguage::Japanese, { "入力スタイル", "プレイヤー1の操作スタイルとボタン表示を選択します。タッチ選択時は接続したコントローラーが自動的にプレイヤー2になります。" } },
    { ELanguage::German,   { "Eingabestil", "Wähle den Eingabestil für Spieler 1. Bei Touch wird ein verbundener Controller automatisch Spieler 2." } },
    { ELanguage::French,   { "Style d'entrée", "Choisissez le style d'entrée du joueur 1. En mode Tactile, toute manette connectée devient automatiquement le joueur 2." } },
    { ELanguage::Spanish,  { "Estilo de entrada", "Elige el estilo de entrada del jugador 1. Con Táctil, cualquier mando conectado pasa automáticamente al jugador 2." } },
    { ELanguage::Italian,  { "Stile Input", "Scegli lo stile di input del Giocatore 1. Con Touch attivo, qualsiasi controller collegato diventa automaticamente Giocatore 2." } }
};

CONFIG_DEFINE_ENUM_LOCALE(EInputDevice)
{
    {
        ELanguage::English,
        {
            { EInputDevice::Touch,         { "Touch", "On-screen Touch controls for Player 1 (Xbox icons). Any physical controller automatically becomes Player 2." } },
            { EInputDevice::KeyboardMouse, { "Keyboard & Mouse", "Play with a connected hardware Keyboard & Mouse (WASD + Mouse camera + KB/M icons)." } },
            { EInputDevice::Xbox,          { "Xbox Controller", "Play with an Xbox controller as Player 1 using classic Xbox button icons." } },
            { EInputDevice::PS,            { "PS Controller", "Play with a PS controller as Player 1 using PS button icons." } },
            { EInputDevice::Generic,       { "Generic Controller", "Play with any third-party controller. Uses classic Xbox layout by default, or customize below." } }
        }
    },
    {
        ELanguage::Japanese,
        {
            { EInputDevice::Touch,         { "タッチ", "プレイヤー1はタッチ操作（Xboxアイコン）。接続されたコントローラーは自動的にプレイヤー2になります。" } },
            { EInputDevice::KeyboardMouse, { "キーボード＆マウス", "外付けキーボード＆マウスでプレイします（WASD＋マウスカメラ＋KB/Mアイコン）。" } },
            { EInputDevice::Xbox,          { "Xboxコントローラー", "Xboxコントローラーをプレイヤー1として使用し、Xboxアイコンを表示します。" } },
            { EInputDevice::PS,            { "PSコントローラー", "PSコントローラーをプレイヤー1として使用し、PSアイコンを表示します。" } },
            { EInputDevice::Generic,       { "汎用コントローラー", "汎用コントローラーを使用します。標準はXbox配置で、下の設定から自由に割り当てできます。" } }
        }
    },
    {
        ELanguage::German,
        {
            { EInputDevice::Touch,         { "Touch", "Touch-Steuerung für Spieler 1 (Xbox-Symbole). Ein angeschlossener Controller wird automatisch Spieler 2." } },
            { EInputDevice::KeyboardMouse, { "Tastatur & Maus", "Spiele mit angeschlossener Tastatur und Maus (WASD + Maus-Kamera + KB/M-Symbole)." } },
            { EInputDevice::Xbox,          { "Xbox-Controller", "Spiele mit einem Xbox-Controller als Spieler 1 mit klassischen Xbox-Symbolen." } },
            { EInputDevice::PS,            { "PS-Controller", "Spiele mit einem PS-Controller als Spieler 1 mit PS-Symbolen." } },
            { EInputDevice::Generic,       { "Generischer Controller", "Für beliebige Controller. Nutzt standardmäßig das Xbox-Layout oder eigene Tastenbelegung unten." } }
        }
    },
    {
        ELanguage::French,
        {
            { EInputDevice::Touch,         { "Tactile", "Commandes tactiles pour le joueur 1 (icônes Xbox). Toute manette physique devient automatiquement le joueur 2." } },
            { EInputDevice::KeyboardMouse, { "Clavier et Souris", "Jouez avec un clavier et une souris connectés (WASD + caméra souris + icônes clavier)." } },
            { EInputDevice::Xbox,          { "Manette Xbox", "Jouez avec une manette Xbox en joueur 1 avec les icônes Xbox classiques." } },
            { EInputDevice::PS,            { "Manette PS", "Jouez avec une manette PS en joueur 1 avec les icônes PS." } },
            { EInputDevice::Generic,       { "Manette Générique", "Pour toute manette tierce. Utilise le schéma Xbox par défaut ou personnalisez les boutons ci-dessous." } }
        }
    },
    {
        ELanguage::Spanish,
        {
            { EInputDevice::Touch,         { "Táctil", "Controles táctiles para el jugador 1 (iconos Xbox). Cualquier mando físico pasa automáticamente al jugador 2." } },
            { EInputDevice::KeyboardMouse, { "Teclado y Ratón", "Juega con teclado y ratón conectados (WASD + cámara con ratón + iconos de teclado)." } },
            { EInputDevice::Xbox,          { "Mando Xbox", "Juega con un mando Xbox como jugador 1 con los iconos clásicos de Xbox." } },
            { EInputDevice::PS,            { "Mando PS", "Juega con un mando PS como jugador 1 con los iconos de PS." } },
            { EInputDevice::Generic,       { "Mando Genérico", "Para cualquier mando genérico. Usa la distribución Xbox por defecto o personaliza los botones abajo." } }
        }
    },
    {
        ELanguage::Italian,
        {
            { EInputDevice::Touch,         { "Touch", "Controlli Touch per il Giocatore 1 (icone Xbox). Qualsiasi controller fisico diventa automaticamente Giocatore 2." } },
            { EInputDevice::KeyboardMouse, { "Tastiera e Mouse", "Gioca con Tastiera e Mouse collegati (WASD + camera mouse + icone tastiera)." } },
            { EInputDevice::Xbox,          { "Controller Xbox", "Gioca con un Controller Xbox come Giocatore 1 con le classiche icone Xbox." } },
            { EInputDevice::PS,            { "Controller PS", "Gioca con un Controller PS come Giocatore 1 con le icone PS." } },
            { EInputDevice::Generic,       { "Controller Generico", "Per qualsiasi controller generico. Usa la mappatura Xbox classica di default o personalizzala qui sotto." } }
        }
    }
};

CONFIG_DEFINE_LOCALE(GenericButtonMap)
{
    { ELanguage::English,  { "Generic Button Mapping", "Open the interactive remapper to assign your Generic controller buttons (defaults to classic Xbox layout)." } },
    { ELanguage::Japanese, { "汎用ボタン割り当て", "汎用コントローラーの各ボタンを自由に割り当てます（未設定時は標準Xbox配置）。" } },
    { ELanguage::German,   { "Generische Tastenbelegung", "Öffnet die Tastenbelegung für deinen generischen Controller (Standard: klassisches Xbox-Layout)." } },
    { ELanguage::French,   { "Configuration Boutons Générique", "Ouvre le configurateur pour assigner les boutons de votre manette générique (Xbox par défaut)." } },
    { ELanguage::Spanish,  { "Mapeo de Botones Genérico", "Abre el asignador interactivo para configurar los botones de tu mando genérico (Xbox por defecto)." } },
    { ELanguage::Italian,  { "Mappatura Bottoni Generico", "Apri il configuratore per mappare i pulsanti del tuo controller generico (default: mappatura Xbox classica)." } }
};

CONFIG_DEFINE_LOCALE(Vibration)
{
    { ELanguage::English,  { "Vibration", "Enable or disable controller vibration, adaptive trigger resistance, and tactile feedback." } },
    { ELanguage::Japanese, { "振動", "コントローラーの振動、アダプティブトリガー抵抗、触覚フィードバックを有効または無効にします。" } },
    { ELanguage::German,   { "Vibration", "Aktiviert oder deaktiviert Controller-Vibration, adaptiven Trigger-Widerstand und haptisches Feedback." } },
    { ELanguage::French,   { "Vibrations", "Active ou désactive les vibrations de la manette, la résistance des gâchettes adaptatives et le retour haptique." } },
    { ELanguage::Spanish,  { "Vibración", "Activa o desactiva la vibración del mando, la resistencia de los gatillos adaptativos y la respuesta háptica." } },
    { ELanguage::Italian,  { "Vibrazione", "Attiva o disattiva la vibrazione del controller, la resistenza dei grilletti adattivi e il feedback tattile." } }
};

CONFIG_DEFINE_LOCALE(ModPerfControlMode)
{
    { ELanguage::English,  { "Mod Optimization", "Choose automatic Dynamic optimization for active Mods or unlock Custom per-feature overrides. Ignored in Vanilla." } },
    { ELanguage::Japanese, { "Mod最適化", "Mod実行時の自動最適化（ダイナミック）または手動カスタム設定を選択します。バニラでは無効です。" } },
    { ELanguage::German,   { "Mod-Optimierung", "Wähle automatische dynamische Mod-Optimierung oder schalte benutzerdefinierte Optionen frei. In Vanilla ignoriert." } },
    { ELanguage::French,   { "Optimisation Mod", "Choisissez l'optimisation dynamique automatique des Mods ou débloquez les réglages personnalisés. Ignoré en Vanilla." } },
    { ELanguage::Spanish,  { "Optimización de Mods", "Elige optimización dinámica automática para Mods o desbloquea ajustes personalizados. Ignorado en Vanilla." } },
    { ELanguage::Italian,  { "Ottimizzazione Mod", "Scegli l'ottimizzazione Dinamica automatica per le Mod attive o sblocca i parametri Personalizzati. Ignorata in Vanilla." } }
};

CONFIG_DEFINE_ENUM_LOCALE(EModPerfControlMode)
{
    {
        ELanguage::English,
        {
            { EModPerfControlMode::Dynamic, { "Dynamic", "Automatic Mod adaptive scaling, draw distance, shadows, and thermal tiers." } },
            { EModPerfControlMode::Custom,  { "Custom", "Manually override Mod draw distance, culling, shadows, resolution, FrameGen, and thermal tiers." } }
        }
    },
    {
        ELanguage::Japanese,
        {
            { EModPerfControlMode::Dynamic, { "ダイナミック", "Mod向けに描画距離・影・解像度・サーマル管理を自動最適化します。" } },
            { EModPerfControlMode::Custom,  { "カスタム", "Modの描画距離・カリング・影・解像度・FrameGen・サーマル制御を手動設定します。" } }
        }
    },
    {
        ELanguage::German,
        {
            { EModPerfControlMode::Dynamic, { "Dynamisch", "Automatische Mod-Optimierung für Sichtweite, Schatten, Auflösung und Thermik." } },
            { EModPerfControlMode::Custom,  { "Benutzerdefiniert", "Manuelle Steuerung für Mod-Sichtweite, Culling, Schatten, Auflösung, FrameGen und Thermik." } }
        }
    },
    {
        ELanguage::French,
        {
            { EModPerfControlMode::Dynamic, { "Dynamique", "Optimisation automatique de la distance, des ombres, de la résolution et des paliers thermiques." } },
            { EModPerfControlMode::Custom,  { "Personnalisée", "Contrôle manuel de la distance, du culling, des ombres, de la résolution, du FrameGen et de la thermique." } }
        }
    },
    {
        ELanguage::Spanish,
        {
            { EModPerfControlMode::Dynamic, { "Dinámica", "Optimización automática de distancia, sombras, resolución y niveles térmicos para Mods." } },
            { EModPerfControlMode::Custom,  { "Personalizada", "Control manual de distancia, culling, sombras, resolución, FrameGen y protección térmica." } }
        }
    },
    {
        ELanguage::Italian,
        {
            { EModPerfControlMode::Dynamic, { "Dinamica", "Ottimizzazione automatica per le Mod (distanza, ombre, risoluzione e gestione termica adattive)." } },
            { EModPerfControlMode::Custom,  { "Personalizzata", "Sblocca il controllo manuale su distanza, culling, ombre, risoluzione, FrameGen e Tier termici delle Mod." } }
        }
    }
};

CONFIG_DEFINE_LOCALE(ModDrawDistanceOverride)
{
    { ELanguage::English,  { "Mod Draw Distance", "Override camera draw distance cap when Mods are active (Auto uses dynamic ladder)." } },
    { ELanguage::Japanese, { "Mod描画距離", "Mod実行時のカメラ描画距離の上限を設定します（自動は動的制御）。" } },
    { ELanguage::German,   { "Mod-Sichtweite", "Überschreibt das Sichtweiten-Limit für aktive Mods (Auto nutzt dynamische Stufen)." } },
    { ELanguage::French,   { "Distance d'affichage Mod", "Remplace la distance de rendu maximale sur les Mods (Auto utilise l'échelle dynamique)." } },
    { ELanguage::Spanish,  { "Distancia de Dibujado Mod", "Anula el límite de distancia de renderizado en Mods (Auto usa ajuste dinámico)." } },
    { ELanguage::Italian,  { "Distanza Rendering Mod", "Imposta il limite di distanza di rendering della telecamera sulle Mod (Auto usa la scala dinamica)." } }
};

CONFIG_DEFINE_ENUM_LOCALE(EModDrawDistanceOverride)
{
    {
        ELanguage::English,
        {
            { EModDrawDistanceOverride::Auto,     { "Auto", "Dynamic draw-distance ladder based on live frame budget." } },
            { EModDrawDistanceOverride::Original, { "Original (100%)", "No draw-distance clamping (full stage original far plane)." } },
            { EModDrawDistanceOverride::Dist450m, { "450m (45000)", "Cap draw distance at 450m (45000 units)." } },
            { EModDrawDistanceOverride::Dist300m, { "300m (30000)", "Cap draw distance at 300m (30000 units)." } },
            { EModDrawDistanceOverride::Dist220m, { "220m (22000)", "Cap draw distance at 220m (22000 units)." } },
            { EModDrawDistanceOverride::Dist160m, { "160m (16000)", "Cap draw distance at 160m (16000 units)." } },
            { EModDrawDistanceOverride::Dist120m, { "120m (12000)", "Cap draw distance at 120m (12000 units)." } },
            { EModDrawDistanceOverride::Dist90m,  { "90m (9000)", "Cap draw distance at 90m (9000 units)." } },
            { EModDrawDistanceOverride::Dist70m,  { "70m (7000)", "Cap draw distance at 70m (7000 units)." } },
            { EModDrawDistanceOverride::Dist50m,  { "50m (5000)", "Cap draw distance at 50m (5000 units)." } }
        }
    },
    {
        ELanguage::Japanese,
        {
            { EModDrawDistanceOverride::Auto,     { "自動", "負荷に応じて描画距離を自動調整します。" } },
            { EModDrawDistanceOverride::Original, { "オリジナル (100%)", "描画距離を制限しません。" } },
            { EModDrawDistanceOverride::Dist450m, { "450m (45000)", "描画距離上限 450m (45000)。" } },
            { EModDrawDistanceOverride::Dist300m, { "300m (30000)", "描画距離上限 300m (30000)。" } },
            { EModDrawDistanceOverride::Dist220m, { "220m (22000)", "描画距離上限 220m (22000)。" } },
            { EModDrawDistanceOverride::Dist160m, { "160m (16000)", "描画距離上限 160m (16000)。" } },
            { EModDrawDistanceOverride::Dist120m, { "120m (12000)", "描画距離上限 120m (12000)。" } },
            { EModDrawDistanceOverride::Dist90m,  { "90m (9000)", "描画距離上限 90m (9000)。" } },
            { EModDrawDistanceOverride::Dist70m,  { "70m (7000)", "描画距離上限 70m (7000)。" } },
            { EModDrawDistanceOverride::Dist50m,  { "50m (5000)", "描画距離上限 50m (5000)。" } }
        }
    },
    {
        ELanguage::German,
        {
            { EModDrawDistanceOverride::Auto,     { "Auto", "Dynamische Sichtweiten-Skalierung je nach Auslastung." } },
            { EModDrawDistanceOverride::Original, { "Original (100%)", "Kein Sichtweiten-Limit (originale Stage-Distanz)." } },
            { EModDrawDistanceOverride::Dist450m, { "450m (45000)", "Sichtweite auf 450m (45000) begrenzen." } },
            { EModDrawDistanceOverride::Dist300m, { "300m (30000)", "Sichtweite auf 300m (30000) begrenzen." } },
            { EModDrawDistanceOverride::Dist220m, { "220m (22000)", "Sichtweite auf 220m (22000) begrenzen." } },
            { EModDrawDistanceOverride::Dist160m, { "160m (16000)", "Sichtweite auf 160m (16000) begrenzen." } },
            { EModDrawDistanceOverride::Dist120m, { "120m (12000)", "Sichtweite auf 120m (12000) begrenzen." } },
            { EModDrawDistanceOverride::Dist90m,  { "90m (9000)", "Sichtweite auf 90m (9000) begrenzen." } },
            { EModDrawDistanceOverride::Dist70m,  { "70m (7000)", "Sichtweite auf 70m (7000) begrenzen." } },
            { EModDrawDistanceOverride::Dist50m,  { "50m (5000)", "Sichtweite auf 50m (5000) begrenzen." } }
        }
    },
    {
        ELanguage::French,
        {
            { EModDrawDistanceOverride::Auto,     { "Auto", "Échelle dynamique selon la charge GPU/CPU." } },
            { EModDrawDistanceOverride::Original, { "Originale (100%)", "Aucune limite de distance (distance d'origine du niveau)." } },
            { EModDrawDistanceOverride::Dist450m, { "450m (45000)", "Limiter à 450m (45000 unités)." } },
            { EModDrawDistanceOverride::Dist300m, { "300m (30000)", "Limiter à 300m (30000 unités)." } },
            { EModDrawDistanceOverride::Dist220m, { "220m (22000)", "Limiter à 220m (22000 unités)." } },
            { EModDrawDistanceOverride::Dist160m, { "160m (16000)", "Limiter à 160m (16000 unités)." } },
            { EModDrawDistanceOverride::Dist120m, { "120m (12000)", "Limiter à 120m (12000 unités)." } },
            { EModDrawDistanceOverride::Dist90m,  { "90m (9000)", "Limiter à 90m (9000 unités)." } },
            { EModDrawDistanceOverride::Dist70m,  { "70m (7000)", "Limiter à 70m (7000 unités)." } },
            { EModDrawDistanceOverride::Dist50m,  { "50m (5000)", "Limiter à 50m (5000 unités)." } }
        }
    },
    {
        ELanguage::Spanish,
        {
            { EModDrawDistanceOverride::Auto,     { "Auto", "Escala dinámica según el presupuesto de fotograma." } },
            { EModDrawDistanceOverride::Original, { "Original (100%)", "Sin límite de distancia (plano lejano original)." } },
            { EModDrawDistanceOverride::Dist450m, { "450m (45000)", "Limitar a 450m (45000 unidades)." } },
            { EModDrawDistanceOverride::Dist300m, { "300m (30000)", "Limitar a 300m (30000 unidades)." } },
            { EModDrawDistanceOverride::Dist220m, { "220m (22000)", "Limitar a 220m (22000 unidades)." } },
            { EModDrawDistanceOverride::Dist160m, { "160m (16000)", "Limitar a 160m (16000 unidades)." } },
            { EModDrawDistanceOverride::Dist120m, { "120m (12000)", "Limitar a 120m (12000 unidades)." } },
            { EModDrawDistanceOverride::Dist90m,  { "90m (9000)", "Limitar a 90m (9000 unidades)." } },
            { EModDrawDistanceOverride::Dist70m,  { "70m (7000)", "Limitar a 70m (7000 unidades)." } },
            { EModDrawDistanceOverride::Dist50m,  { "50m (5000)", "Limitar a 50m (5000 unidades)." } }
        }
    },
    {
        ELanguage::Italian,
        {
            { EModDrawDistanceOverride::Auto,     { "Auto", "Scala dinamica automatica in base al carico GPU/CPU." } },
            { EModDrawDistanceOverride::Original, { "Originale (100%)", "Nessun taglio alla distanza di rendering originale del livello." } },
            { EModDrawDistanceOverride::Dist450m, { "450m (45000)", "Limita la distanza di rendering a 450m (45000)." } },
            { EModDrawDistanceOverride::Dist300m, { "300m (30000)", "Limita la distanza di rendering a 300m (30000)." } },
            { EModDrawDistanceOverride::Dist220m, { "220m (22000)", "Limita la distanza di rendering a 220m (22000)." } },
            { EModDrawDistanceOverride::Dist160m, { "160m (16000)", "Limita la distanza di rendering a 160m (16000)." } },
            { EModDrawDistanceOverride::Dist120m, { "120m (12000)", "Limita la distanza di rendering a 120m (12000)." } },
            { EModDrawDistanceOverride::Dist90m,  { "90m (9000)", "Limita la distanza di rendering a 90m (9000)." } },
            { EModDrawDistanceOverride::Dist70m,  { "70m (7000)", "Limita la distanza di rendering a 70m (7000)." } },
            { EModDrawDistanceOverride::Dist50m,  { "50m (5000)", "Limita la distanza di rendering a 50m (5000)." } }
        }
    }
};

CONFIG_DEFINE_LOCALE(ModFrustumCullOverride)
{
    { ELanguage::English,  { "Pre-Metal Frustum Culling", "Enable or disable CPU-side pre-Metal offscreen mesh culling on Mods (recommended On)." } },
    { ELanguage::Japanese, { "Pre-Metalフラスタムカリング", "Mod実行時の画面外メッシュ事前カリングを有効/無効にします（オン推奨）。" } },
    { ELanguage::German,   { "Pre-Metal Frustum-Culling", "Aktiviert oder deaktiviert das CPU-seitige Frustum-Culling auf Mods (Ein empfohlen)." } },
    { ELanguage::French,   { "Frustum Culling Pré-Metal", "Active ou désactive le culling hors-écran avant Metal sur les Mods (Activé recommandé)." } },
    { ELanguage::Spanish,  { "Frustum Culling Pre-Metal", "Activa o desactiva el culling fuera de cámara antes de Metal en Mods (Activado recomendado)." } },
    { ELanguage::Italian,  { "Frustum Culling Pre-Metal", "Attiva o disattiva l'esclusione pre-Metal delle mesh fuori schermo sulle Mod (consigliato Attivo)." } }
};

CONFIG_DEFINE_ENUM_LOCALE(EModFrustumCullOverride)
{
    { ELanguage::English,  { { EModFrustumCullOverride::On, { "On", "" } }, { EModFrustumCullOverride::Off, { "Off", "" } } } },
    { ELanguage::Japanese, { { EModFrustumCullOverride::On, { "オン", "" } }, { EModFrustumCullOverride::Off, { "オフ", "" } } } },
    { ELanguage::German,   { { EModFrustumCullOverride::On, { "Ein", "" } }, { EModFrustumCullOverride::Off, { "Aus", "" } } } },
    { ELanguage::French,   { { EModFrustumCullOverride::On, { "Activé", "" } }, { EModFrustumCullOverride::Off, { "Désactivé", "" } } } },
    { ELanguage::Spanish,  { { EModFrustumCullOverride::On, { "Activado", "" } }, { EModFrustumCullOverride::Off, { "Desactivado", "" } } } },
    { ELanguage::Italian,  { { EModFrustumCullOverride::On, { "Attivo", "" } }, { EModFrustumCullOverride::Off, { "Disattivato", "" } } } }
};

CONFIG_DEFINE_LOCALE(ModShadowOverride)
{
    { ELanguage::English,  { "Mod CSM Shadows", "Control directional shadow map cascades on active Mods." } },
    { ELanguage::Japanese, { "Mod CSMシャドウ", "Mod実行時のシャドウカスケード数を制御します。" } },
    { ELanguage::German,   { "Mod CSM-Schatten", "Steuert die Schatten-Kaskaden bei aktiven Mods." } },
    { ELanguage::French,   { "Ombres Mod CSM", "Contrôle le nombre de cascades d'ombres sur les Mods actifs." } },
    { ELanguage::Spanish,  { "Sombras Mod CSM", "Controla las cascadas de sombras direccionales en Mods activos." } },
    { ELanguage::Italian,  { "Ombre Mod CSM", "Controlla le cascate di ombre direzionali sulle Mod attive." } }
};

CONFIG_DEFINE_ENUM_LOCALE(EModShadowOverride)
{
    {
        ELanguage::English,
        {
            { EModShadowOverride::Auto,         { "Auto", "Adaptive shadow cascades based on Mod performance tier." } },
            { EModShadowOverride::All4Cascades, { "All (4 cascades)", "Render all 4 shadow cascades with zero Mod shadow skipping." } },
            { EModShadowOverride::Near1Cascade, { "Near only (1 cascade)", "Render only the nearest shadow cascade around the player." } },
            { EModShadowOverride::Off,          { "Off", "Disable dynamic shadow map draws on Mods for maximum FPS." } }
        }
    },
    {
        ELanguage::Japanese,
        {
            { EModShadowOverride::Auto,         { "自動", "負荷に応じて影のカスケード数を自動調整します。" } },
            { EModShadowOverride::All4Cascades, { "すべて (4カスケード)", "4カスケードすべてを描画します。" } },
            { EModShadowOverride::Near1Cascade, { "近距離のみ (1カスケード)", "プレイヤー周辺の近距離カスケードのみ描画します。" } },
            { EModShadowOverride::Off,          { "オフ", "Mod実行時のシャドウマップ描画を無効化します。" } }
        }
    },
    {
        ELanguage::German,
        {
            { EModShadowOverride::Auto,         { "Auto", "Adaptive Schatten-Kaskaden je nach Leistungsstufe." } },
            { EModShadowOverride::All4Cascades, { "Alle (4 Kaskaden)", "Alle 4 Schatten-Kaskaden ohne Kürzung rendern." } },
            { EModShadowOverride::Near1Cascade, { "Nur nah (1 Kaskade)", "Nur die nächste Schatten-Kaskade rendern." } },
            { EModShadowOverride::Off,          { "Aus", "Schatten-Karten auf Mods deaktivieren für maximale FPS." } }
        }
    },
    {
        ELanguage::French,
        {
            { EModShadowOverride::Auto,         { "Auto", "Cascades d'ombres adaptatives selon la charge." } },
            { EModShadowOverride::All4Cascades, { "Toutes (4 cascades)", "Afficher les 4 cascades d'ombres sans réduction." } },
            { EModShadowOverride::Near1Cascade, { "Proche uniquement (1 cascade)", "Afficher uniquement la cascade proche du joueur." } },
            { EModShadowOverride::Off,          { "Désactivées", "Désactiver les ombres dynamiques sur Mods pour un maximum de FPS." } }
        }
    },
    {
        ELanguage::Spanish,
        {
            { EModShadowOverride::Auto,         { "Auto", "Cascadas de sombras adaptativas según el nivel térmico." } },
            { EModShadowOverride::All4Cascades, { "Todas (4 cascadas)", "Renderizar las 4 cascadas completas sin recortes." } },
            { EModShadowOverride::Near1Cascade, { "Solo cercana (1 cascada)", "Renderizar solo la cascada cercana al personaje." } },
            { EModShadowOverride::Off,          { "Desactivadas", "Desactivar sombras dinámicas en Mods para máximos FPS." } }
        }
    },
    {
        ELanguage::Italian,
        {
            { EModShadowOverride::Auto,         { "Auto", "Cascate di ombre adattive in base al carico della Mod." } },
            { EModShadowOverride::All4Cascades, { "Tutte (4 cascate)", "Renderizza tutte e 4 le cascate di ombre senza tagli." } },
            { EModShadowOverride::Near1Cascade, { "Solo vicina (1 cascata)", "Renderizza solo la cascata di ombre più vicina al personaggio." } },
            { EModShadowOverride::Off,          { "Spente", "Disattiva le ombre dinamiche sulle Mod per massimizzare gli FPS." } }
        }
    }
};

CONFIG_DEFINE_LOCALE(ModResolutionOverride)
{
    { ELanguage::English,  { "Mod Resolution Scaling", "Choose automatic Mod resolution optimization or keep your exact user resolution preset untouched." } },
    { ELanguage::Japanese, { "Mod解像度スケーリング", "Mod実行時の自動解像度最適化を使うか、ユーザーの解像度設定を維持するか選びます。" } },
    { ELanguage::German,   { "Mod-Auflösungsskalierung", "Automatische Mod-Auflösungsanpassung oder unveränderte Benutzer-Auflösung." } },
    { ELanguage::French,   { "Échelle Résolution Mod", "Choisissez l'ajustement automatique sur Mods ou conservez votre préréglage utilisateur." } },
    { ELanguage::Spanish,  { "Escala de Resolución Mod", "Elige el ajuste automático en Mods o conserva tu preajuste de resolución exacto." } },
    { ELanguage::Italian,  { "Scala Risoluzione Mod", "Scegli se lasciare l'ottimizzazione automatica della risoluzione sulle Mod o mantenere il preset utente." } }
};

CONFIG_DEFINE_ENUM_LOCALE(EModResolutionOverride)
{
    {
        ELanguage::English,
        {
            { EModResolutionOverride::Auto,       { "Auto", "Adaptive Mod internal/loading resolution scaling." } },
            { EModResolutionOverride::UserPreset, { "Use user preset (No cut)", "Never reduce your configured Output or Internal resolution on Mods." } }
        }
    },
    {
        ELanguage::Japanese,
        {
            { EModResolutionOverride::Auto,       { "自動", "Mod向けに内部・出力解像度を自動最適化します。" } },
            { EModResolutionOverride::UserPreset, { "ユーザー設定を使用 (カットなし)", "設定済みの解像度をMod実行時にも一切下げません。" } }
        }
    },
    {
        ELanguage::German,
        {
            { EModResolutionOverride::Auto,       { "Auto", "Adaptive interne und Lade-Auflösung für Mods." } },
            { EModResolutionOverride::UserPreset, { "Benutzer-Preset (Kein Schnitt)", "Konfigurierte Auflösung auf Mods niemals reduzieren." } }
        }
    },
    {
        ELanguage::French,
        {
            { EModResolutionOverride::Auto,       { "Auto", "Échelle interne/chargement adaptative pour Mods." } },
            { EModResolutionOverride::UserPreset, { "Préréglage utilisateur (Sans coupure)", "Ne jamais réduire la résolution configurée sur Mods." } }
        }
    },
    {
        ELanguage::Spanish,
        {
            { EModResolutionOverride::Auto,       { "Auto", "Escalado adaptativo interno y de carga para Mods." } },
            { EModResolutionOverride::UserPreset, { "Usar preajuste usuario (Sin recorte)", "No reducir nunca la resolución configurada en Mods." } }
        }
    },
    {
        ELanguage::Italian,
        {
            { EModResolutionOverride::Auto,       { "Auto", "Scaling adattivo automatico della risoluzione interna e di caricamento sulle Mod." } },
            { EModResolutionOverride::UserPreset, { "Usa preset utente (Nessun taglio)", "Non riduce mai la risoluzione di uscita o interna configurata sulle Mod." } }
        }
    }
};

CONFIG_DEFINE_LOCALE(ModFgOverride)
{
    { ELanguage::English,  { "Frame Generator on Mods", "Control how 2x Frame Generation behaves when Mods are active." } },
    { ELanguage::Japanese, { "Mod時のFrame Generator", "Mod実行時の2倍フレーム生成の動作を制御します。" } },
    { ELanguage::German,   { "Frame Generator bei Mods", "Steuert das Verhalten von 2x Frame Generation bei aktiven Mods." } },
    { ELanguage::French,   { "Frame Generator sur Mods", "Contrôle le comportement de la génération d'images 2x sur les Mods." } },
    { ELanguage::Spanish,  { "Frame Generator en Mods", "Controla el comportamiento de Frame Generation 2x cuando hay Mods activos." } },
    { ELanguage::Italian,  { "Frame Generator su Mod", "Controlla il comportamento del Frame Generator 2x durante l'esecuzione delle Mod." } }
};

CONFIG_DEFINE_ENUM_LOCALE(EModFgOverride)
{
    {
        ELanguage::English,
        {
            { EModFgOverride::Auto,    { "Auto", "Auto-pause under sustained overload and seamlessly auto-resume when headroom returns." } },
            { EModFgOverride::ForceOn, { "Force On", "Keep Frame Generation active on Mods without automatic overload pausing." } },
            { EModFgOverride::Off,     { "Off", "Disable Frame Generation whenever Mods are active." } }
        }
    },
    {
        ELanguage::Japanese,
        {
            { EModFgOverride::Auto,    { "自動", "高負荷時に自動一時停止し、余裕が戻ると自動再開します。" } },
            { EModFgOverride::ForceOn, { "強制オン", "Mod実行時も自動停止せずフレーム生成を維持します。" } },
            { EModFgOverride::Off,     { "オフ", "Mod実行時はフレーム生成を無効にします。" } }
        }
    },
    {
        ELanguage::German,
        {
            { EModFgOverride::Auto,    { "Auto", "Pausiert bei Überlast automatisch und setzt nahtlos fort." } },
            { EModFgOverride::ForceOn, { "Erzwingen", "Frame Generation auf Mods ohne Auto-Pause aktiv halten." } },
            { EModFgOverride::Off,     { "Aus", "Frame Generation bei aktiven Mods deaktivieren." } }
        }
    },
    {
        ELanguage::French,
        {
            { EModFgOverride::Auto,    { "Auto", "Pause automatique en surcharge et reprise transparente dès que possible." } },
            { EModFgOverride::ForceOn, { "Forcer Activé", "Maintenir Frame Generation actif sur Mods sans pause automatique." } },
            { EModFgOverride::Off,     { "Désactivé", "Désactiver Frame Generation lorsque des Mods sont actifs." } }
        }
    },
    {
        ELanguage::Spanish,
        {
            { EModFgOverride::Auto,    { "Auto", "Pausa automática ante sobrecarga y reanudación fluida al recuperar margen." } },
            { EModFgOverride::ForceOn, { "Forzar Activado", "Mantener Frame Generation activo en Mods sin pausa automática." } },
            { EModFgOverride::Off,     { "Desactivado", "Desactivar Frame Generation cuando hay Mods activos." } }
        }
    },
    {
        ELanguage::Italian,
        {
            { EModFgOverride::Auto,    { "Auto", "Mette in pausa solo sotto sovraccarico prolungato e riprende automaticamente." } },
            { EModFgOverride::ForceOn, { "Forza Attivo", "Mantiene il Frame Generator sempre attivo sulle Mod senza pausa automatica." } },
            { EModFgOverride::Off,     { "Disattivato", "Disattiva il Frame Generator quando sono attive delle Mod." } }
        }
    }
};

CONFIG_DEFINE_LOCALE(ModThermalTierOverride)
{
    { ELanguage::English,  { "Mod Thermal / Tier Guard", "Enable or disable automatic Mod thermal & GPU/CPU tier stepping." } },
    { ELanguage::Japanese, { "Modサーマル/Tier保護", "Mod用の自動サーマルおよび負荷Tier制御を有効/無効にします。" } },
    { ELanguage::German,   { "Mod Thermik- / Tier-Schutz", "Aktiviert oder deaktiviert automatische Mod-Thermik- und Leistungs-Tiers." } },
    { ELanguage::French,   { "Protection Thermique / Tier Mod", "Active ou désactive les paliers thermiques automatiques pour les Mods." } },
    { ELanguage::Spanish,  { "Protección Térmica / Tier Mod", "Activa o desactiva la protección térmica y los niveles automáticos para Mods." } },
    { ELanguage::Italian,  { "Protezione Termica / Tier Mod", "Attiva o disattiva lo scaling automatico dei Tier termici e di carico per le Mod." } }
};

CONFIG_DEFINE_ENUM_LOCALE(EModThermalTierOverride)
{
    {
        ELanguage::English,
        {
            { EModThermalTierOverride::Auto, { "Auto", "Automatically step Mod tiers to prevent throttling and maintain smooth FPS." } },
            { EModThermalTierOverride::Off,  { "Off", "Disable automatic Mod tier stepping (stay at Tier 0)." } }
        }
    },
    {
        ELanguage::Japanese,
        {
            { EModThermalTierOverride::Auto, { "自動", "サーマルスロットリングを防ぐためTierを自動制御します。" } },
            { EModThermalTierOverride::Off,  { "オフ", "自動Tier制御を無効化し、常にTier 0を維持します。" } }
        }
    },
    {
        ELanguage::German,
        {
            { EModThermalTierOverride::Auto, { "Auto", "Automatische Mod-Tiers gegen Überhitzung und GPU-Drosselung." } },
            { EModThermalTierOverride::Off,  { "Aus", "Automatische Mod-Tiers deaktivieren (bleibt auf Tier 0)." } }
        }
    },
    {
        ELanguage::French,
        {
            { EModThermalTierOverride::Auto, { "Auto", "Ajuste automatiquement les paliers Mod pour éviter la surchauffe." } },
            { EModThermalTierOverride::Off,  { "Désactivée", "Désactive les paliers automatiques (reste au Tier 0)." } }
        }
    },
    {
        ELanguage::Spanish,
        {
            { EModThermalTierOverride::Auto, { "Auto", "Ajusta automáticamente los niveles Mod para evitar sobrecalentamiento." } },
            { EModThermalTierOverride::Off,  { "Desactivada", "Desactiva los niveles automáticos (permanece en Tier 0)." } }
        }
    },
    {
        ELanguage::Italian,
        {
            { EModThermalTierOverride::Auto, { "Auto", "Regola automaticamente i Tier Mod per prevenire il thermal throttling." } },
            { EModThermalTierOverride::Off,  { "Disattivata", "Disattiva la scala automatica dei Tier Mod (resta fisso su Tier 0)." } }
        }
    }
};

CONFIG_DEFINE_LOCALE(CloudSaveAccount)
{
    { ELanguage::English,  { "Google Drive", "Connect your Google Drive account (drive.file scope only) to sync save data across iOS devices." } },
    { ELanguage::Japanese, { "Google ドライブ", "Google ドライブに連携して、iOS端末間でセーブデータを同期します（専用フォルダのみアクセス）。" } },
    { ELanguage::German,   { "Google Drive", "Verbinde dein Google-Drive-Konto (nur App-Ordner), um Spielstände zwischen iOS-Geräten zu synchronisieren." } },
    { ELanguage::French,   { "Google Drive", "Connectez votre compte Google Drive (dossier dédié uniquement) pour synchroniser vos sauvegardes." } },
    { ELanguage::Spanish,  { "Google Drive", "Conecta tu cuenta de Google Drive (solo carpeta propia) para sincronizar partidas entre dispositivos iOS." } },
    { ELanguage::Italian,  { "Google Drive", "Collega il tuo account Google Drive (solo cartella dedicata) per sincronizzare i salvataggi tra dispositivi iOS." } }
};

CONFIG_DEFINE_LOCALE(CloudSaveAutoSync)
{
    { ELanguage::English,  { "Auto-Sync", "Automatically upload save data in the background after saving, with zero gameplay stutter." } },
    { ELanguage::Japanese, { "自動同期", "セーブ後にバックグラウンドで自動アップロードします。ゲームプレイへの負荷はゼロです。" } },
    { ELanguage::German,   { "Auto-Sync", "Lädt Spielstände nach dem Speichern automatisch im Hintergrund hoch, ohne Ruckler." } },
    { ELanguage::French,   { "Sync automatique", "Envoie automatiquement la sauvegarde en arrière-plan après chaque sauvegarde, sans latence." } },
    { ELanguage::Spanish,  { "Sincronización auto", "Sube los datos guardados automáticamente en segundo plano sin afectar el rendimiento." } },
    { ELanguage::Italian,  { "Sincronizzazione auto", "Carica automaticamente i salvataggi in background dopo il salvataggio, a zero lag." } }
};

CONFIG_DEFINE_LOCALE(CloudSaveSyncNow)
{
    { ELanguage::English,  { "Cloud Sync Status", "Check Google Drive for newer saves or resolve any save conflict right now." } },
    { ELanguage::Japanese, { "クラウド同期状態", "今すぐ Google ドライブと同期を確認し、競合があれば解決します。" } },
    { ELanguage::German,   { "Cloud-Sync-Status", "Prüfe Google Drive sofort auf neuere Spielstände oder löse Konflikte." } },
    { ELanguage::French,   { "État de synchro", "Vérifie immédiatement Google Drive ou résout un conflit de sauvegarde." } },
    { ELanguage::Spanish,  { "Estado de sincronización", "Comprueba Google Drive ahora mismo o resuelve un conflicto de guardado." } },
    { ELanguage::Italian,  { "Stato sincronizzazione", "Controlla subito Google Drive per nuovi salvataggi o risolvi eventuali conflitti." } }
};

CONFIG_DEFINE_LOCALE(CloudSaveUpload)
{
    { ELanguage::English,  { "Upload Local Save", "Manually upload your current device save data to Google Drive." } },
    { ELanguage::Japanese, { "ローカルをアップロード", "この端末のセーブデータを手動で Google ドライブに保存します。" } },
    { ELanguage::German,   { "Lokal hochladen", "Lädt deinen aktuellen lokalen Spielstand manuell auf Google Drive hoch." } },
    { ELanguage::French,   { "Envoyer la sauvegarde", "Envoie manuellement votre sauvegarde locale actuelle vers Google Drive." } },
    { ELanguage::Spanish,  { "Subir guardado local", "Sube manualmente tus datos guardados actuales a Google Drive." } },
    { ELanguage::Italian,  { "Carica salvataggio locale", "Carica manualmente i salvataggi attuali del dispositivo su Google Drive." } }
};

CONFIG_DEFINE_LOCALE(CloudSaveDownload)
{
    { ELanguage::English,  { "Download Cloud Save", "Manually download and restore your save data from Google Drive." } },
    { ELanguage::Japanese, { "クラウドからダウンロード", "Google ドライブからセーブデータを手動でダウンロードして復元します。" } },
    { ELanguage::German,   { "Cloud herunterladen", "Lädt deinen Spielstand manuell von Google Drive herunter und stellt ihn wieder her." } },
    { ELanguage::French,   { "Télécharger du Cloud", "Télécharge et restaure manuellement votre sauvegarde depuis Google Drive." } },
    { ELanguage::Spanish,  { "Descargar de la nube", "Descarga y restaura manualmente tus datos guardados desde Google Drive." } },
    { ELanguage::Italian,  { "Scarica salvataggio Cloud", "Scarica e ripristina manualmente i tuoi salvataggi da Google Drive." } }
};

CONFIG_DEFINE_LOCALE(Brightness)'''
        assert anchor_brightness in clsrc, "Failed to locate CONFIG_DEFINE_LOCALE(Brightness) in locale/config_locale.cpp"
        clsrc = clsrc.replace(anchor_brightness, showfps_locale, 1)

        # Extend EControllerIcons locale with KeyboardMouse for all 6 game languages
        ci_loc_start = clsrc.find("CONFIG_DEFINE_ENUM_LOCALE(EControllerIcons)")
        if ci_loc_start != -1:
            ci_loc_end = clsrc.find("\\n};", ci_loc_start)
            assert ci_loc_end != -1, "Failed to locate end of CONFIG_DEFINE_ENUM_LOCALE(EControllerIcons)"
            ci_block = clsrc[ci_loc_start:ci_loc_end]
            extra_by_lang = {
                "ELanguage::English":  '            { EControllerIcons::KeyboardMouse, { "Keyboard & Mouse", "" } }',
                "ELanguage::Japanese": '            { EControllerIcons::KeyboardMouse, { "キーボード＆マウス", "" } }',
                "ELanguage::German":   '            { EControllerIcons::KeyboardMouse, { "Tastatur & Maus", "" } }',
                "ELanguage::French":   '            { EControllerIcons::KeyboardMouse, { "Clavier et Souris", "" } }',
                "ELanguage::Spanish":  '            { EControllerIcons::KeyboardMouse, { "Teclado y Ratón", "" } }',
                "ELanguage::Italian":  '            { EControllerIcons::KeyboardMouse, { "Tastiera e Mouse", "" } }',
            }
            for lang_tok, extra_lines in extra_by_lang.items():
                lpos = ci_block.find(lang_tok)
                if lpos == -1:
                    continue
                close_pos = ci_block.find("\\n        }", lpos)
                if close_pos != -1 and "EControllerIcons::KeyboardMouse" not in ci_block[lpos:close_pos]:
                    ci_block = ci_block[:close_pos] + ",\\n" + extra_lines + ci_block[close_pos:]
            clsrc = clsrc[:ci_loc_start] + ci_block + clsrc[ci_loc_end:]

        # Full 6-language localization for all 65 hidden Debug Mode ("Codes") options in locale/config_locale.cpp
        # Preserves existing ELanguage::English verbatim, maintains exact ELanguage enum order
        # (English, Japanese, German, French, Spanish, Italian), and keeps format tags (\${picture(button_back)}) intact.
        if "MARATHON_IOS_DEBUG_LOCALE" not in clsrc:
            debug_locales = {
                "AlwaysUnlockedDebugSettings": [
                    ("Japanese", "デバッグ設定を常時解放", "タイトル画面のコマンド入力なしでデバッグ設定を常に解放します。"),
                    ("German",   "Debug-Einstellungen immer frei", "Schaltet Debug-Einstellungen ohne Titelbildschirm-Code frei."),
                    ("French",   "Paramètres de débogage débloqués", "Débloque toujours les paramètres de débogage sans code sur l'écran titre."),
                    ("Spanish",  "Ajustes de depuración desbloqueados", "Desbloquea siempre los ajustes de depuración sin el código del título."),
                    ("Italian",  "Impostazioni debug sempre attive", "Sblocca sempre le impostazioni debug senza inserire il codice nel titolo."),
                ],
                "AlwaysExitVehicles": [
                    ("Japanese", "乗り物から常時降車可能", "シャドウがいつでも乗り物から降りられるようにします。"),
                    ("German",   "Fahrzeuge immer verlassen", "Ermöglicht es Shadow, Fahrzeuge jederzeit zu verlassen."),
                    ("French",   "Quitter les véhicules à tout moment", "Permet à Shadow de descendre des véhicules à tout moment."),
                    ("Spanish",  "Salir de vehículos siempre", "Permite a Shadow bajarse de los vehículos en cualquier momento."),
                    ("Italian",  "Scendi sempre dai veicoli", "Permette a Shadow di scendere dai veicoli in qualsiasi momento."),
                ],
                "AlwaysHaveHighSpeed": [
                    ("Japanese", "ハイスピード常時発動", "ハイスピードのパワーアップを常に有効にします。"),
                    ("German",   "Immer High Speed", "Aktiviert das High-Speed-Power-up dauerhaft."),
                    ("French",   "Vitesse maximale permanente", "Active en permanence le bonus Haute Vitesse."),
                    ("Spanish",  "Alta Velocidad permanente", "Mantiene siempre activo el potenciador de Alta Velocidad."),
                    ("Italian",  "Alta Velocità sempre attiva", "Mantiene sempre attivo il potenziamento Alta Velocità."),
                ],
                "AlwaysHaveInvincibility": [
                    ("Japanese", "無敵常時発動", "無敵のパワーアップを常に有効にします。"),
                    ("German",   "Immer Unverwundbarkeit", "Aktiviert das Unverwundbarkeits-Power-up dauerhaft."),
                    ("French",   "Invincibilité permanente", "Active en permanence le bonus d'invincibilité."),
                    ("Spanish",  "Invencibilidad permanente", "Mantiene siempre activo el potenciador de Invencibilidad."),
                    ("Italian",  "Invincibilità sempre attiva", "Mantiene sempre attivo il potenziamento Invincibilità."),
                ],
                "AlwaysHoldPhysicsObjects": [
                    ("Japanese", "浮遊中のオブジェクト保持", "シルバーが浮遊しながら物理オブジェクトを掴み続けられます。"),
                    ("German",   "Objekte beim Schweben halten", "Ermöglicht es Silver, Physikobjekte beim Schweben festzuhalten."),
                    ("French",   "Tenir les objets en lévitation", "Permet à Silver de tenir des objets physiques tout en lévitant."),
                    ("Spanish",  "Sostener objetos al levitar", "Permite a Silver sostener objetos físicos mientras levita."),
                    ("Italian",  "Tieni oggetti in levitazione", "Permette a Silver di trattenere oggetti fisici mentre levita."),
                ],
                "BootDirectlyToTitle": [
                    ("Japanese", "タイトル画面へ直接起動", "ゲーム起動時に直接タイトル画面へ進みます。"),
                    ("German",   "Direkt zum Titelbildschirm", "Startet das Spiel direkt im Titelbildschirm."),
                    ("French",   "Démarrer sur l'écran titre", "Lance le jeu directement sur l'écran titre."),
                    ("Spanish",  "Iniciar en la pantalla de título", "Inicia el juego directamente en la pantalla de título."),
                    ("Italian",  "Avvio diretto al titolo", "Avvia il gioco direttamente nella schermata del titolo."),
                ],
                "BootDirectlyToDevTitle": [
                    ("Japanese", "開発用タイトルへ直接起動", "ゲーム起動時に直接開発用タイトル画面へ進みます。"),
                    ("German",   "Direkt zum Dev-Titelbildschirm", "Startet das Spiel direkt im Entwickler-Titelbildschirm."),
                    ("French",   "Démarrer sur le titre développeur", "Lance le jeu directement sur l'écran titre développeur."),
                    ("Spanish",  "Iniciar en el título de desarrollo", "Inicia el juego directamente en la pantalla de título de desarrollo."),
                    ("Italian",  "Avvio diretto al titolo Dev", "Avvia il gioco direttamente nella schermata titolo sviluppatori."),
                ],
                "ControllableBoundAttack": [
                    ("Japanese", "バウンドアタック中の移動", "ソニックがバウンドアタック中に移動できるようにします。"),
                    ("German",   "Steuerbarer Bound Attack", "Ermöglicht es Sonic, sich beim Bound Attack zu bewegen."),
                    ("French",   "Attaque Rebond contrôlable", "Permet à Sonic de se déplacer pendant l'Attaque Rebond."),
                    ("Spanish",  "Ataque Rebote controlable", "Permite a Sonic moverse durante el Ataque Rebote."),
                    ("Italian",  "Attacco Rimbalzo controllabile", "Permette a Sonic di muoversi durante l'Attacco Rimbalzo."),
                ],
                "ControllableHammerAttack": [
                    ("Japanese", "ハンマーアタック中の移動", "エミーがハンマーアタック中に移動できるようにします。"),
                    ("German",   "Steuerbarer Hammerangriff", "Ermöglicht es Amy, sich beim Hammerangriff zu bewegen."),
                    ("French",   "Attaque Marteau contrôlable", "Permet à Amy de se déplacer pendant l'Attaque Marteau."),
                    ("Spanish",  "Ataque Martillo controlable", "Permite a Amy moverse durante el Ataque Martillo."),
                    ("Italian",  "Attacco Martello controllabile", "Permette ad Amy di muoversi durante l'Attacco Martello."),
                ],
                "ControllableHomingRecovery": [
                    ("Japanese", "ホーミング後の移動制御", "ホーミングアタック直後にプレイヤーが移動できるようにします。"),
                    ("German",   "Steuerbare Homing-Erholung", "Ermöglicht Bewegung direkt nach dem Homing Attack."),
                    ("French",   "Récupération Homing contrôlable", "Permet au joueur de se déplacer après une Attaque Téléguidée."),
                    ("Spanish",  "Recuperación de Homing controlable", "Permite moverse inmediatamente tras el Homing Attack."),
                    ("Italian",  "Recupero Homing controllabile", "Permette al giocatore di muoversi dopo l'Homing Attack."),
                ],
                "ControllableOmegaLauncher": [
                    ("Japanese", "オメガランチャー中の移動", "オメガが空中で射撃しながら移動できるようにします。"),
                    ("German",   "Steuerbarer Omega-Launcher", "Ermöglicht es Omega, sich beim Schießen in der Luft zu bewegen."),
                    ("French",   "Lanceur d'Omega contrôlable", "Permet à Omega de se déplacer tout en tirant en plein air."),
                    ("Spanish",  "Lanzador de Omega controlable", "Permite a Omega moverse mientras dispara en el aire."),
                    ("Italian",  "Lanciatore di Omega controllabile", "Permette a Omega di muoversi mentre spara a mezz'aria."),
                ],
                "ControllableOmegaLockOnShot": [
                    ("Japanese", "オメガロックオン射撃中の移動", "オメガが追尾レーザー発射中に移動できるようにします。"),
                    ("German",   "Steuerbarer Omega-Lock-On-Schuss", "Ermöglicht es Omega, sich beim Abfeuern von Ziellasern zu bewegen."),
                    ("French",   "Tir verrouillé d'Omega contrôlable", "Permet à Omega de se déplacer en tirant ses lasers guidés."),
                    ("Spanish",  "Disparo fijado de Omega controlable", "Permite a Omega moverse mientras dispara láseres guiados."),
                    ("Italian",  "Sparo guidato di Omega controllabile", "Permette a Omega di muoversi mentre spara laser guidati."),
                ],
                "ControllablePsychoShock": [
                    ("Japanese", "サイコショック中の移動", "シルバーがサイコショック中に移動できるようにします。"),
                    ("German",   "Steuerbarer Psycho Shock", "Ermöglicht es Silver, sich beim Psycho Shock zu bewegen."),
                    ("French",   "Choc Psycho contrôlable", "Permet à Silver de se déplacer pendant le Choc Psycho."),
                    ("Spanish",  "Choque Psíquico controlable", "Permite a Silver moverse durante el Choque Psíquico."),
                    ("Italian",  "Psycho Shock controllabile", "Permette a Silver di muoversi durante lo Psycho Shock."),
                ],
                "ControllableSpinKick": [
                    ("Japanese", "スピンキック中の移動", "スピンキック中にプレイヤーが移動できるようにします。"),
                    ("German",   "Steuerbarer Spin Kick", "Ermöglicht es dem Spieler, sich beim Spin Kick zu bewegen."),
                    ("French",   "Coup de pied tournoyant contrôlable", "Permet au joueur de se déplacer pendant le Spin Kick."),
                    ("Spanish",  "Patada giratoria controlable", "Permite al jugador moverse durante la Patada Giratoria."),
                    ("Italian",  "Spin Kick controllabile", "Permette al giocatore di muoversi durante lo Spin Kick."),
                ],
                "ControllableTeleportDash": [
                    ("Japanese", "テレポートダッシュ中の移動", "シルバーがテレポートダッシュ中に移動できるようにします。"),
                    ("German",   "Steuerbarer Teleport Dash", "Ermöglicht es Silver, sich beim Teleport Dash zu bewegen."),
                    ("French",   "Téléportation Dash contrôlable", "Permet à Silver de se déplacer pendant le Teleport Dash."),
                    ("Spanish",  "Impulso Teletransporte controlable", "Permite a Silver moverse durante el Impulso Teletransporte."),
                    ("Italian",  "Teleport Dash controllabile", "Permette a Silver di muoversi durante il Teleport Dash."),
                ],
                "ControllableTornadoAttack": [
                    ("Japanese", "トルネードアタック中の移動", "ソニックがトルネードアタック中に移動できるようにします。"),
                    ("German",   "Steuerbarer Tornado-Angriff", "Ermöglicht es Sonic, sich beim Tornado-Angriff zu bewegen."),
                    ("French",   "Attaque Tornade contrôlable", "Permet à Sonic de se déplacer pendant l'Attaque Tornade."),
                    ("Spanish",  "Ataque Tornado controlable", "Permite a Sonic moverse durante el Ataque Tornado."),
                    ("Italian",  "Attacco Tornado controllabile", "Permette a Sonic di muoversi durante l'Attacco Tornado."),
                ],
                "DisableAmigoChangeCutscenes": [
                    ("Japanese", "キャラ切替演出を無効化", "アミーゴキャラクター切り替え時のカットシーンを無効にします。"),
                    ("German",   "Amigo-Wechselszenen deaktivieren", "Deaktiviert die Zwischensequenzen beim Charakterwechsel."),
                    ("French",   "Désactiver les scènes d'échange", "Désactive les cinématiques lors du changement de personnage."),
                    ("Spanish",  "Desactivar escenas de cambio Amigo", "Desactiva las cinemáticas al cambiar de personaje."),
                    ("Italian",  "Disattiva scene cambio Amigo", "Disattiva i filmati quando si cambia personaggio."),
                ],
                "DisableChaosAttack": [
                    ("Japanese", "カオスアタックを無効化", "シャドウのカオスアタックを無効にし通常のホーミングに近づけます。"),
                    ("German",   "Chaos Attack deaktivieren", "Deaktiviert Shadows Chaos Attack für klassisches Homing-Verhalten."),
                    ("French",   "Désactiver l'Attaque Chaos", "Désactive l'Attaque Chaos de Shadow pour un Homing Attack classique."),
                    ("Spanish",  "Desactivar Ataque Caos", "Desactiva el Ataque Caos de Shadow para un Homing Attack estándar."),
                    ("Italian",  "Disattiva Chaos Attack", "Disattiva il Chaos Attack di Shadow rendendolo un Homing Attack standard."),
                ],
                "DisableCheckpoints": [
                    ("Japanese", "チェックポイントを無効化", "ステージ内のチェックポイントを無効にします。"),
                    ("German",   "Checkpoints deaktivieren", "Deaktiviert Checkpoints in den Leveln."),
                    ("French",   "Désactiver les points de contrôle", "Désactive les points de contrôle dans les niveaux."),
                    ("Spanish",  "Desactivar puntos de control", "Desactiva los puntos de control en las fases."),
                    ("Italian",  "Disattiva i checkpoint", "Disattiva i checkpoint nei livelli."),
                ],
                "DisableClimbFromJump": [
                    ("Japanese", "ジャンプからの壁張り付き無効", "壁へのジャンプによる張り付きを無効化しスタックを防ぎます。"),
                    ("German",   "Wandklettern aus Sprung aus", "Verhindert das Klettern nach Wandsprüngen gegen Feststecken."),
                    ("French",   "Désactiver l'escalade en saut", "Empêche de s'accrocher aux murs en sautant pour éviter les blocages."),
                    ("Spanish",  "Desactivar escalada al saltar", "Desactiva trepar muros al saltar para evitar quedar atascado."),
                    ("Italian",  "Disattiva arrampicata da salto", "Disattiva l'arrampicata sui muri in salto per evitare blocchi."),
                ],
                "DisableKingdomValleyMist": [
                    ("Japanese", "キングダムバレーの霧を無効化", "キングダムバレーの高速エリアの画面上の霧効果を無効にします。"),
                    ("German",   "Kingdom-Valley-Nebel deaktivieren", "Deaktiviert den Nebeleffekt im Hochgeschwindigkeitsabschnitt von Kingdom Valley."),
                    ("French",   "Désactiver la brume de Kingdom Valley", "Désactive l'effet de brume de la section haute vitesse de Kingdom Valley."),
                    ("Spanish",  "Desactivar niebla de Kingdom Valley", "Desactiva la niebla en la sección de alta velocidad de Kingdom Valley."),
                    ("Italian",  "Disattiva nebbia di Kingdom Valley", "Disattiva l'effetto nebbia nella sezione ad alta velocità di Kingdom Valley."),
                ],
                "DisableLives": [
                    ("Japanese", "残機システムを無効化", "残機カウントを無効にし表示を非表示にします。"),
                    ("German",   "Leben deaktivieren", "Deaktiviert den Lebenszähler und blendet die Anzeige aus."),
                    ("French",   "Désactiver les vies", "Désactive le compteur de vies et masque son affichage."),
                    ("Spanish",  "Desactivar vidas", "Desactiva el contador de vidas y oculta el indicador."),
                    ("Italian",  "Disattiva le vite", "Disattiva il contatore delle vite e nasconde l'indicatore."),
                ],
                "DisableLowResolutionFont": [
                    ("Japanese", "低解像度フォントを無効化", "一部のカスタムUIテキストでの低解像度フォント描画を無効にします。"),
                    ("German",   "Niedrigauflösende Schrift aus", "Deaktiviert niedrig aufgelöste Schriftarten bei einigen UI-Texten."),
                    ("French",   "Désactiver police basse résolution", "Désactive le rendu basse résolution de certains textes d'interface."),
                    ("Spanish",  "Desactivar fuente de baja resolución", "Desactiva el renderizado de fuente en baja resolución en ciertos textos."),
                    ("Italian",  "Disattiva font a bassa risoluzione", "Disattiva il rendering a bassa risoluzione dei font per alcuni testi UI."),
                ],
                "DisableMidairSpinningClaw": [
                    ("Japanese", "空中スピニングクローを無効化", "ブレイズの空中スピニングクローによるホーミング中断を防ぎます。"),
                    ("German",   "Spinning Claw in der Luft aus", "Deaktiviert Blazes Spinning Claw in der Luft gegen Homing-Abbruch."),
                    ("French",   "Désactiver Spinning Claw aérien", "Désactive le Spinning Claw aérien de Blaze pour ne pas annuler le Homing."),
                    ("Spanish",  "Desactivar Spinning Claw aéreo", "Desactiva el Spinning Claw aéreo de Blaze para no cancelar el Homing."),
                    ("Italian",  "Disattiva Spinning Claw aereo", "Disattiva lo Spinning Claw aereo di Blaze per non annullare l'Homing."),
                ],
                "DisablePedestrianAnimationLOD": [
                    ("Japanese", "NPC遠距離アニメLODを無効化", "遠方の町NPCのフレームレート低下を無効にします（負荷増大注意）。"),
                    ("German",   "NPC-Animations-LOD deaktivieren", "Deaktiviert niedrige Animationsraten ferner NPCs. Hohe Leistungslast."),
                    ("French",   "Désactiver LOD d'animation PNJ", "Désactive la baisse d'images des PNJ distants. Impacte fort les performances."),
                    ("Spanish",  "Desactivar LOD de animación NPC", "Desactiva la baja tasa de animación en NPCs lejanos. Afecta el rendimiento."),
                    ("Italian",  "Disattiva LOD animazioni NPC", "Disattiva il calo di FPS degli NPC lontani. Può pesare sulle prestazioni."),
                ],
                "DisablePushState": [
                    ("Japanese", "壁押し状態を無効化", "壁に引っ掛かる不具合のある押し込み状態を無効にします。"),
                    ("German",   "Schiebezustand deaktivieren", "Deaktiviert den fehlerhaften Schiebezustand an Wänden."),
                    ("French",   "Désactiver l'état de poussée", "Désactive l'état de poussée buggé qui bloque contre les murs."),
                    ("Spanish",  "Desactivar estado de empuje", "Desactiva el estado de empuje defectuoso al deslizarse contra muros."),
                    ("Italian",  "Disattiva stato di spinta", "Disattiva lo stato di spinta difettoso che blocca contro i muri."),
                ],
                "DisableRoundedCorners": [
                    ("Japanese", "ウィンドウの角丸を無効化", "ゲームウィンドウの角丸表示を無効にします。"),
                    ("German",   "Abgerundete Ecken deaktivieren", "Deaktiviert abgerundete Ecken am Spielfenster."),
                    ("French",   "Désactiver les coins arrondis", "Désactive les coins arrondis sur la fenêtre du jeu."),
                    ("Spanish",  "Desactivar esquinas redondeadas", "Desactiva las esquinas redondeadas de la ventana del juego."),
                    ("Italian",  "Disattiva angoli arrotondati", "Disattiva gli angoli arrotondati della finestra di gioco."),
                ],
                "DisableSandJump": [
                    ("Japanese", "砂・水面の低ジャンプを無効化", "砂や水面に触れた際の低いジャンプ高度制限を無効にします。"),
                    ("German",   "Sandsprung deaktivieren", "Deaktiviert die geringere Sprunghöhe auf Sand oder Wasser."),
                    ("French",   "Désactiver le saut sur sable", "Désactive la hauteur de saut réduite sur le sable ou l'eau."),
                    ("Spanish",  "Desactivar salto en arena", "Desactiva la altura de salto reducida sobre arena o agua."),
                    ("Italian",  "Disattiva salto su sabbia", "Disattiva l'altezza di salto ridotta su sabbia o acqua."),
                ],
                "DisableSuperSwitchDelay": [
                    ("Japanese", "スーパーキャラ交代遅延を無効化", "ソラリス戦でのスーパーキャラクター切り替え時の遅延を無効にします。"),
                    ("German",   "Super-Wechselverzögerung aus", "Deaktiviert die Verzögerung beim Super-Wechsel im Solaris-Kampf."),
                    ("French",   "Désactiver délai d'échange Super", "Désactive le délai de changement de personnage Super face à Solaris."),
                    ("Spanish",  "Desactivar retardo cambio Súper", "Desactiva el retardo al cambiar de personaje Súper ante Solaris."),
                    ("Italian",  "Disattiva ritardo cambio Super", "Disattiva il ritardo nel cambio dei personaggi Super contro Solaris."),
                ],
                "DisableTitleInputDelay": [
                    ("Japanese", "タイトル入力遅延を無効化", "タイトル画面のプロンプト表示後の入力遅延を無効にします。"),
                    ("German",   "Titel-Eingabeverzögerung aus", "Deaktiviert die Eingabeverzögerung auf dem Titelbildschirm."),
                    ("French",   "Désactiver le délai du titre", "Désactive le délai d'entrée pour les invites de l'écran titre."),
                    ("Spanish",  "Desactivar retardo en el título", "Desactiva el retardo de entrada en la pantalla de título."),
                    ("Italian",  "Disattiva ritardo input titolo", "Disattiva il ritardo di risposta ai comandi nella schermata titolo."),
                ],
                "E3ChainJumpSpeed": [
                    ("Japanese", "E3版チェーンジャンプ速度", "チェーンジャンプの遅延をなくしE3体験版に近い速度へ引き上げます。"),
                    ("German",   "E3-Chain-Jump-Tempo", "Entfernt die Chain-Jump-Verzögerung und erhöht das Tempo wie in der E3-Demo."),
                    ("French",   "Vitesse Chain Jump E3", "Supprime le délai du Chain Jump et augmente sa vitesse comme la démo E3."),
                    ("Spanish",  "Velocidad Chain Jump del E3", "Elimina el retardo del Chain Jump y aumenta su velocidad como la demo E3."),
                    ("Italian",  "Velocità Chain Jump E3", "Rimuove il ritardo del Chain Jump e aumenta la velocità come nella demo E3."),
                ],
                "E3CheckpointBehavior": [
                    ("Japanese", "E3版チェックポイント挙動", "リスポーン時にチェックポイント状態をリセットします（再読込推奨）。"),
                    ("German",   "E3-Checkpoint-Verhalten", "Setzt den Checkpoint-Status beim Respawn zurück. Neuladen evtl. nötig."),
                    ("French",   "Comportement checkpoint E3", "Réinitialise les checkpoints à la réapparition. Rechargement requis."),
                    ("Spanish",  "Comportamiento checkpoint E3", "Reinicia el estado del checkpoint al reaparecer. Puede requerir recarga."),
                    ("Italian",  "Comportamento checkpoint E3", "Reimposta lo stato del checkpoint al rientro. Potrebbe servire ricaricare."),
                ],
                "E3RespawnTime": [
                    ("Japanese", "E3版リスポーン時間", "E3体験版のようにリスポーンまでの待機時間を短縮します。"),
                    ("German",   "E3-Respawn-Zeit", "Verkürzt die Respawn-Zeit wie in der E3-Demo."),
                    ("French",   "Temps de réapparition E3", "Réduit le temps de réapparition comme dans la démo E3."),
                    ("Spanish",  "Tiempo de reaparición E3", "Reduce el tiempo de reaparición para igualar la demo del E3."),
                    ("Italian",  "Tempo di rientro E3", "Riduce il tempo di rientro rendendolo simile alla demo E3."),
                ],
                "EnableDebugMode": [
                    ("Japanese", "デバッグモードを有効化", "\${picture(button_back)}ボタンでデバッグモードの切替を可能にします。"),
                    ("German",   "Debug-Modus aktivieren", "Ermöglicht das Umschalten des Debug-Modus mit der Taste \${picture(button_back)}."),
                    ("French",   "Activer le mode débogage", "Permet d'activer le mode débogage en appuyant sur \${picture(button_back)}."),
                    ("Spanish",  "Activar modo depuración", "Permite alternar el modo depuración pulsando el botón \${picture(button_back)}."),
                    ("Italian",  "Abilita modalità debug", "Permette di attivare la modalità debug premendo il tasto \${picture(button_back)}."),
                ],
                "FixEnvironmentMaps": [
                    ("Japanese", "環境マップの修正", "環境マップの読み込み不具合を修正し反射の不一致を防ぎます。"),
                    ("German",   "Umgebungskarten korrigieren", "Behebt fehlerhaft geladene Umgebungskarten und falsche Spiegelungen."),
                    ("French",   "Corriger les cartes d'environnement", "Corrige le chargement des cartes d'environnement et les reflets incorrects."),
                    ("Spanish",  "Corregir mapas de entorno", "Corrige errores al cargar mapas de entorno y reflejos desajustados."),
                    ("Italian",  "Correggi mappe ambientali", "Corregge il caricamento delle mappe ambientali e i riflessi errati."),
                ],
                "FixOmegaShotCollision": [
                    ("Japanese", "オメガショット判定の修正", "オメガショットの当たり判定を修正しホーミング誤爆を防ぎます（再読込推奨）。"),
                    ("German",   "Omega-Schuss-Kollision korrigieren", "Korrigiert fehlerhafte Kollisionen von Omega-Schüssen. Neuladen evtl. nötig."),
                    ("French",   "Corriger collision tir d'Omega", "Corrige la collision erronée du tir d'Omega avec le Homing. Rechargement requis."),
                    ("Spanish",  "Corregir colisión tiro de Omega", "Corrige la colisión del tiro de Omega con el Homing. Puede requerir recarga."),
                    ("Italian",  "Correggi collisione sparo Omega", "Corregge la collisione dello sparo di Omega con l'Homing. Potrebbe servire ricaricare."),
                ],
                "FixPowerUpJingleDuration": [
                    ("Japanese", "パワーアップBGM時間の修正", "効果終了前にパワーアップのジングルが途切れる問題を修正します。"),
                    ("German",   "Power-up-Jingle-Dauer korrigieren", "Behebt das vorzeitige Ende des Power-up-Jingles."),
                    ("French",   "Corriger durée jingle Power-Up", "Empêche le jingle de bonus de s'arrêter avant la fin de l'effet."),
                    ("Spanish",  "Corregir duración jingle Power-Up", "Corrige que el tema del potenciador termine antes que el efecto."),
                    ("Italian",  "Correggi durata jingle Power-Up", "Corregge il jingle potenziamento che termina prima della fine dell'effetto."),
                ],
                "FixWaterSliderSound": [
                    ("Japanese", "ウォータースライダーSEの修正", "ウォータースライダー中に効果音が鳴らない不具合を修正します。"),
                    ("German",   "Wasserrutschen-Sound korrigieren", "Behebt fehlende Soundeffekte auf der Wasserrutsche."),
                    ("French",   "Corriger son glissade sur l'eau", "Corrige l'absence de son lors de la glissade sur l'eau."),
                    ("Spanish",  "Corregir sonido deslizador de agua", "Corrige la falta de sonido al deslizarse por el agua."),
                    ("Italian",  "Correggi audio scivolo d'acqua", "Corregge la mancanza di effetti sonori sullo scivolo d'acqua."),
                ],
                "IncreasedChaosBlastRange": [
                    ("Japanese", "カオスブラスト範囲拡大", "シャドウのカオスブラストの効果範囲を拡大します。"),
                    ("German",   "Erhöhte Chaos-Blast-Reichweite", "Erhöht die Reichweite von Shadows Chaos Blast."),
                    ("French",   "Portée Chaos Blast augmentée", "Augmente la portée du Chaos Blast de Shadow."),
                    ("Spanish",  "Mayor alcance de Chaos Blast", "Aumenta el alcance del Chaos Blast de Shadow."),
                    ("Italian",  "Portata Chaos Blast aumentata", "Aumenta il raggio d'azione del Chaos Blast di Shadow."),
                ],
                "IncreasedHeatKnuckleRange": [
                    ("Japanese", "ヒートナックル範囲拡大", "ナックルズの3段目コンボ攻撃の範囲を拡大します。"),
                    ("German",   "Erhöhte Heat-Knuckle-Reichweite", "Erhöht die Reichweite von Knuckles' drittem Komboangriff."),
                    ("French",   "Portée Heat Knuckle augmentée", "Augmente la portée du troisième coup du combo de Knuckles."),
                    ("Spanish",  "Mayor alcance de Heat Knuckle", "Aumenta el alcance del tercer ataque de combo de Knuckles."),
                    ("Italian",  "Portata Heat Knuckle aumentata", "Aumenta la portata del terzo attacco combo di Knuckles."),
                ],
                "MidairControlForMachSpeed": [
                    ("Japanese", "マッハスピード空中制御", "マッハスピード中の空中で自由に移動できるようにします。"),
                    ("German",   "Luftsteuerung bei Mach Speed", "Ermöglicht freie Luftsteuerung im Mach-Speed-Abschnitt."),
                    ("French",   "Contrôle aérien Mach Speed", "Permet un contrôle libre dans les airs en phase Mach Speed."),
                    ("Spanish",  "Control aéreo en Mach Speed", "Permite moverse libremente en el aire durante Mach Speed."),
                    ("Italian",  "Controllo aereo in Mach Speed", "Permette il movimento libero in aria durante le fasi Mach Speed."),
                ],
                "MidairControlForSnowboards": [
                    ("Japanese", "スノーボード空中制御", "スノーボード滑走中の空中で自由に移動できるようにします。"),
                    ("German",   "Luftsteuerung für Snowboards", "Ermöglicht freie Bewegung in der Luft auf dem Snowboard."),
                    ("French",   "Contrôle aérien en snowboard", "Permet un contrôle libre dans les airs en snowboard."),
                    ("Spanish",  "Control aéreo en snowboard", "Permite moverse libremente en el aire sobre el snowboard."),
                    ("Italian",  "Controllo aereo sullo snowboard", "Permette il movimento libero in aria sullo snowboard."),
                ],
                "RestoreChainJumpFlips": [
                    ("Japanese", "チェーンジャンプ宙返りを復元", "チェーンジャンプ間の宙返りアニメーションを復元します。"),
                    ("German",   "Chain-Jump-Saltos wiederherstellen", "Stellt die Salto-Animationen zwischen Chain Jumps wieder her."),
                    ("French",   "Restaurer saltos Chain Jump", "Restaure les animations de salto entre les Chain Jumps."),
                    ("Spanish",  "Restaurar giros de Chain Jump", "Restaura las animaciones de voltereta entre Chain Jumps."),
                    ("Italian",  "Ripristina capriole Chain Jump", "Ripristina le animazioni di capriola tra un Chain Jump e l'altro."),
                ],
                "RestoreChaosBoostJump": [
                    ("Japanese", "カオスブーストジャンプを復元", "カオスブースト発動時のシャドウのジャンプ動作を復元します。"),
                    ("German",   "Chaos-Boost-Sprung wiederherstellen", "Stellt Shadows Sprunganimation beim Aktivieren von Chaos Boost wieder her."),
                    ("French",   "Restaurer saut Chaos Boost", "Restaure l'animation de saut de Shadow en activant Chaos Boost."),
                    ("Spanish",  "Restaurar salto Chaos Boost", "Restaura la animación de salto de Shadow al activar Chaos Boost."),
                    ("Italian",  "Ripristina salto Chaos Boost", "Ripristina l'animazione di salto di Shadow all'attivazione del Chaos Boost."),
                ],
                "RestoreChaosSpearFlips": [
                    ("Japanese", "カオススピア宙返りを復元", "カオススピア発射時のシャドウの宙返り動作を復元します。"),
                    ("German",   "Chaos-Spear-Saltos wiederherstellen", "Stellt Shadows Salto-Animationen beim Chaos Spear wieder her."),
                    ("French",   "Restaurer saltos Chaos Spear", "Restaure les animations de salto de Shadow lors du Chaos Spear."),
                    ("Spanish",  "Restaurar giros Chaos Spear", "Restaura las animaciones de voltereta de Shadow al lanzar Chaos Spear."),
                    ("Italian",  "Ripristina capriole Chaos Spear", "Ripristina le animazioni di capriola di Shadow durante il Chaos Spear."),
                ],
                "RestoreContextualHUDColors": [
                    ("Japanese", "キャラ別HUDカラーを復元", "現在のエピソードに応じたHUDカラーを復元します（再読込推奨）。"),
                    ("German",   "Kontextbezogene HUD-Farben", "Stellt charakterabhängige HUD-Farben wieder her. Neuladen evtl. nötig."),
                    ("French",   "Restaurer couleurs ATH par épisode", "Restaure les couleurs d'ATH selon le personnage. Rechargement requis."),
                    ("Spanish",  "Restaurar colores HUD por episodio", "Restaura los colores del HUD según el personaje. Puede requerir recarga."),
                    ("Italian",  "Ripristina colori HUD per episodio", "Ripristina i colori HUD in base al personaggio. Potrebbe servire ricaricare."),
                ],
                "RestoreDemoCameraMode": [
                    ("Japanese", "デモカメラモードを復元", "右スティック押し込みでPV用のデモカメラを切り替えられます。"),
                    ("German",   "Demo-Kameramodus wiederherstellen", "Aktiviert die Trailer-Demokamera durch Drücken des rechten Sticks."),
                    ("French",   "Restaurer la caméra démo", "Restaure la caméra des bandes-annonces en cliquant le stick droit."),
                    ("Spanish",  "Restaurar modo cámara demo", "Restaura la cámara de los tráilers pulsando el stick derecho."),
                    ("Italian",  "Ripristina modalità telecamera demo", "Ripristina la telecamera dei trailer premendo lo stick destro."),
                ],
                "RestoreHomingFlips": [
                    ("Japanese", "ホーミング後の宙返りを復元", "ホーミング後の追加宙返り動作を復元し着地時にリセットします。"),
                    ("German",   "Homing-Saltos wiederherstellen", "Stellt Sonics zusätzliche Saltos nach dem Homing wieder her."),
                    ("French",   "Restaurer saltos après Homing", "Restaure les saltos supplémentaires de Sonic après un Homing Attack."),
                    ("Spanish",  "Restaurar giros tras Homing", "Restaura las volteretas extra de Sonic tras el Homing Attack."),
                    ("Italian",  "Ripristina capriole dopo Homing", "Ripristina le capriole extra di Sonic dopo l'Homing Attack."),
                ],
                "RestoreHomingGravity": [
                    ("Japanese", "発売前ホーミング重力を復元", "発売前ビルドのソニックのホーミング重力を復元します。"),
                    ("German",   "Homing-Schwerkraft wiederherstellen", "Stellt Sonics Homing-Schwerkraft aus Vorabversionen wieder her."),
                    ("French",   "Restaurer gravité Homing bêta", "Restaure la gravité du Homing Attack de Sonic des versions préliminaires."),
                    ("Spanish",  "Restaurar gravedad Homing previa", "Restaura la gravedad del Homing Attack de Sonic de versiones previas."),
                    ("Italian",  "Ripristina gravità Homing pre-lancio", "Ripristina la gravità dell'Homing Attack di Sonic dalle versioni preliminari."),
                ],
                "RestoreHomingSpam": [
                    ("Japanese", "ホーミング連打を復元", "E3体験版のようにホーミングアタックを連続発動できるようにします。"),
                    ("German",   "Homing-Spam wiederherstellen", "Ermöglicht wiederholte Homing Attacks wie in der E3-Demo."),
                    ("French",   "Restaurer spam Homing Attack", "Restaure la possibilité d'enchaîner le Homing Attack comme dans la démo E3."),
                    ("Spanish",  "Restaurar spam de Homing Attack", "Restaura el encadenamiento rápido de Homing Attack de la demo E3."),
                    ("Italian",  "Ripristina spam Homing Attack", "Ripristina la ripetizione rapida dell'Homing Attack come nella demo E3."),
                ],
                "RestoreLoadingTransition": [
                    ("Japanese", "ロード終了演出を復元", "ロード画面の終了アニメーションを復元します。"),
                    ("German",   "Ladeübergang wiederherstellen", "Stellt die Abschlussanimation des Ladebildschirms wieder her."),
                    ("French",   "Restaurer transition chargement", "Restaure l'animation de fin de l'écran de chargement."),
                    ("Spanish",  "Restaurar transición de carga", "Restaura la animación de salida de la pantalla de carga."),
                    ("Italian",  "Ripristina transizione caricamento", "Ripristina l'animazione finale della schermata di caricamento."),
                ],
                "RestorePauseMissionText": [
                    ("Japanese", "ポーズ時のミッション文を復元", "ポーズ画面にミッション内容ウィンドウを表示します。"),
                    ("German",   "Pause-Missionstext wiederherstellen", "Stellt das Missionstext-Fenster im Pausenmenü wieder her."),
                    ("French",   "Restaurer texte mission en pause", "Restaure la fenêtre de description de mission pendant la pause."),
                    ("Spanish",  "Restaurar texto misión en pausa", "Restaura la ventana de texto de misión al pausar el juego."),
                    ("Italian",  "Ripristina testo missione in pausa", "Ripristina la finestra con il testo della missione nel menu di pausa."),
                ],
                "RestoreRingExplosionPhysics": [
                    ("Japanese", "発売前リング飛散物理を復元", "被弾時のリング飛散エフェクトを発売前ビルド仕様に復元します。"),
                    ("German",   "Ring-Explosionsphysik wiederherstellen", "Stellt die Ring-Verlustphysik aus Vorabversionen wieder her."),
                    ("French",   "Restaurer physique anneaux bêta", "Restaure la dispersion des anneaux après dégâts des versions préliminaires."),
                    ("Spanish",  "Restaurar física explosión anillos", "Restaura la dispersión de anillos al recibir daño de versiones previas."),
                    ("Italian",  "Ripristina fisica esplosione anelli", "Ripristina l'effetto di dispersione anelli delle versioni preliminari."),
                ],
                "RestoreRotationInterpolation": [
                    ("Japanese", "滑らかな旋回補間を復元", "発売前ビルドの滑らかなプレイヤー旋回補間を復元します。"),
                    ("German",   "Drehinterpolation wiederherstellen", "Stellt die flüssige Spielerdrehung aus Vorabversionen wieder her."),
                    ("French",   "Restaurer l'interpolation de rotation", "Restaure la rotation fluide du personnage des versions préliminaires."),
                    ("Spanish",  "Restaurar interpolación de giro", "Restaura la rotación fluida del jugador de versiones previas."),
                    ("Italian",  "Ripristina interpolazione rotazione", "Ripristina la rotazione fluida del personaggio delle versioni preliminari."),
                ],
                "RestoreSilverBossThrow": [
                    ("Japanese", "シルバーのボス投げを復元", "シルバーがボスを投げてダメージを与えられる仕様を復元します。"),
                    ("German",   "Silvers Boss-Wurf wiederherstellen", "Stellt Silvers Fähigkeit wieder her, Bosse zu werfen."),
                    ("French",   "Restaurer lancer de boss (Silver)", "Restaure la capacité de Silver à projeter les boss pour les blesser."),
                    ("Spanish",  "Restaurar lanzamiento jefes (Silver)", "Restaura la habilidad de Silver para lanzar jefes y dañarlos."),
                    ("Italian",  "Ripristina lancio boss di Silver", "Ripristina la capacità di Silver di lanciare i boss per danneggiarli."),
                ],
                "RestoreSonicActionGauge": [
                    ("Japanese", "ソニックのアクションゲージ復元", "ソニックのアクションゲージの消費と回復を復元します。"),
                    ("German",   "Sonics Aktionsleiste wiederherstellen", "Stellt Verbrauch und Auffüllung von Sonics Aktionsleiste wieder her."),
                    ("French",   "Restaurer jauge d'action de Sonic", "Restaure la consommation et la recharge de la jauge d'action de Sonic."),
                    ("Spanish",  "Restaurar barra de acción de Sonic", "Restaura el consumo y recarga de la barra de acción de Sonic."),
                    ("Italian",  "Ripristina barra azione di Sonic", "Ripristina il consumo e la ricarica della barra azione di Sonic."),
                ],
                "SlidingAttackRetainsSpeed": [
                    ("Japanese", "スライディング速度維持", "スライディングアタック発動直前の移動速度を維持します。"),
                    ("German",   "Sliding Attack behält Tempo", "Behält Sonics Geschwindigkeit vor dem Sliding Attack bei."),
                    ("French",   "Glissade conserve la vitesse", "Conserve la vitesse de Sonic avant de déclencher l'Attaque Glissée."),
                    ("Spanish",  "Ataque Deslizante mantiene velocidad", "Conserva la velocidad previa de Sonic al usar el Ataque Deslizante."),
                    ("Italian",  "Scivolata mantiene la velocità", "Mantiene la velocità precedente di Sonic durante l'Attacco Scivolata."),
                ],
                "TailsGauge": [
                    ("Japanese", "テイルス飛行ゲージ", "テイルスの飛行用アクションゲージを有効にします。"),
                    ("German",   "Tails-Leiste", "Aktiviert die Aktionsleiste für Tails' Flug."),
                    ("French",   "Jauge de Tails", "Active la jauge d'action pour le vol de Tails."),
                    ("Spanish",  "Barra de Tails", "Activa la barra de acción para el vuelo de Tails."),
                    ("Italian",  "Barra di Tails", "Attiva la barra azione per il volo di Tails."),
                ],
                "ToggleUIOnF8": [
                    ("Japanese", "F8キーでUI表示切替", "F8キーを押してUIの表示・非表示を切り替えます。"),
                    ("German",   "UI mit F8 umschalten", "Schaltet die Benutzeroberfläche mit der Taste F8 um."),
                    ("French",   "Afficher/masquer l'IU avec F8", "Affiche ou masque l'interface en appuyant sur la touche F8."),
                    ("Spanish",  "Alternar interfaz con F8", "Muestra u oculta la interfaz al pulsar la tecla F8."),
                    ("Italian",  "Mostra/nascondi UI con F8", "Mostra o nasconde l'interfaccia premendo il tasto F8."),
                ],
                "UnlimitedSlidingAttack": [
                    ("Japanese", "無制限スライディングアタック", "ソニックのスライディングアタックが自動終了しないようにします。"),
                    ("German",   "Unbegrenzter Sliding Attack", "Verhindert das automatische Abbrechen von Sonics Sliding Attack."),
                    ("French",   "Attaque Glissée illimitée", "Empêche l'Attaque Glissée de Sonic de s'arrêter automatiquement."),
                    ("Spanish",  "Ataque Deslizante ilimitado", "Evita que el Ataque Deslizante de Sonic se cancele automáticamente."),
                    ("Italian",  "Attacco Scivolata illimitato", "Impedisce all'Attacco Scivolata di Sonic di interrompersi automaticamente."),
                ],
                "UnlimitedSpinningClaw": [
                    ("Japanese", "無制限スピニングクロー", "ブレイズのスピニングクローが自動終了しないようにします。"),
                    ("German",   "Unbegrenzter Spinning Claw", "Verhindert das automatische Abbrechen von Blazes Spinning Claw."),
                    ("French",   "Spinning Claw illimité", "Empêche le Spinning Claw de Blaze de s'arrêter automatiquement."),
                    ("Spanish",  "Spinning Claw ilimitado", "Evita que el Spinning Claw de Blaze se cancele automáticamente."),
                    ("Italian",  "Spinning Claw illimitato", "Impedisce allo Spinning Claw di Blaze di interrompersi automaticamente."),
                ],
                "UnlockSnowboardControl": [
                    ("Japanese", "スノーボード操作制限を解除", "ジャンプ溜めなしで360度自由にスノーボード操作ができます。"),
                    ("German",   "Snowboard-Steuerung entsperren", "Ermöglicht 360-Grad-Steuerung ohne Aufladen eines Sprungs."),
                    ("French",   "Débloquer contrôle snowboard", "Permet un mouvement à 360 degrés sans charger de saut en snowboard."),
                    ("Spanish",  "Desbloquear control snowboard", "Permite girar 360 grados sin cargar un salto en snowboard."),
                    ("Italian",  "Sblocca controllo snowboard", "Permette il movimento a 360 gradi senza caricare un salto sullo snowboard."),
                ],
                "UseOfficialTitleOnTitleBar": [
                    ("Japanese", "タイトルバーに公式タイトル表示", "ウィンドウのタイトルバーに公式ゲームタイトルを表示します。"),
                    ("German",   "Offizieller Titel in Titelleiste", "Zeigt den offiziellen Spieltitel in der Titelleiste an."),
                    ("French",   "Titre officiel dans la barre", "Affiche le titre officiel du jeu dans la barre de titre."),
                    ("Spanish",  "Título oficial en la barra", "Muestra el título oficial del juego en la barra de título."),
                    ("Italian",  "Titolo ufficiale nella barra", "Usa il titolo ufficiale del gioco nella barra del titolo."),
                ],
                "UseOriginalAchievementText": [
                    ("Japanese", "オリジナル実績テキストを使用", "実績にオリジナル版のローカライズテキストを使用します。"),
                    ("German",   "Original-Erfolgstexte verwenden", "Verwendet die ursprüngliche Übersetzung der Erfolge."),
                    ("French",   "Textes de succès d'origine", "Utilise la traduction d'origine pour les succès."),
                    ("Spanish",  "Usar textos originales de logros", "Usa la localización original para los logros."),
                    ("Italian",  "Usa testi originali degli obiettivi", "Usa la traduzione originale per gli obiettivi."),
                ],
                "UsePS3TypoFixes": [
                    ("Japanese", "PS3版の誤字修正を使用", "PS3版で適用されたテキストの誤字修正を使用します。"),
                    ("German",   "PS3-Textkorrekturen verwenden", "Verwendet die Textkorrekturen aus der PS3-Version des Spiels."),
                    ("French",   "Correctifs de texte PS3", "Utilise les corrections de traduction de la version PS3 du jeu."),
                    ("Spanish",  "Usar correcciones de texto PS3", "Usa las correcciones de localización de la versión PS3 del juego."),
                    ("Italian",  "Usa correzioni testo PS3", "Usa le correzioni di traduzione della versione PS3 del gioco."),
                ],
            }

            patched_debug_count = 0
            for dbg_key, lang_entries in debug_locales.items():
                marker = f"CONFIG_DEFINE_LOCALE({dbg_key})"
                kstart = clsrc.find(marker)
                assert kstart != -1, f"Failed to locate {marker} in locale/config_locale.cpp"
                kend = clsrc.find("\\n};", kstart)
                assert kend != -1, f"Failed to locate closing }}; for {marker} in locale/config_locale.cpp"
                kblock = clsrc[kstart:kend]
                if "ELanguage::Italian" not in kblock:
                    # Preserve existing ELanguage::English line verbatim and append the 5 remaining languages
                    # in exact ELanguage enum order (Japanese, German, French, Spanish, Italian).
                    formatted_extra = ",\\n".join(
                        f'    {{ ELanguage::{lang}, {{ "{title}", "{desc}" }} }}'
                        for lang, title, desc in lang_entries
                    )
                    if patched_debug_count == 0:
                        kblock = "// MARATHON_IOS_DEBUG_LOCALE\\n" + kblock
                    kblock = kblock.rstrip() + ",\\n" + formatted_extra
                    clsrc = clsrc[:kstart] + kblock + clsrc[kend:]
                    patched_debug_count += 1
            assert patched_debug_count == 65, f"Expected to localize 65 Debug Mode options, patched {patched_debug_count}"
            print(f"Patched locale/config_locale.cpp: localized all {patched_debug_count} Debug Mode ('Codes') options into 6 languages.")

        cfg_loc_c.write_text(clsrc, encoding="utf-8")
        print("Patched locale/config_locale.cpp: added 6-language InputDevice, GenericButtonMap, KB+M icons, PerformanceMode, Multiplayer 2P, Audio3DMode & full Debug Mode localization.")

# 5m. patches/MainMenuTask_patches.cpp: self-healing GuestThread watchdog on OptionsMenu return
# Prevents permanent Main Menu command freeze when rapidly returning from Options after switching InputDevice!
if mmt_c.exists():
    msrc = mmt_c.read_text(encoding="utf-8")
    if "s_optionsReturnFrames" not in msrc:
        old_mmt_return = '''    static bool s_isReturningFromOptionsMenu{};

    if (OptionsMenu::s_isVisible)
    {
        pMainMenuTask->m_PressedButtons = 0;

        if (OptionsMenu::s_state == OptionsMenuState::Closing)
            s_isReturningFromOptionsMenu = true;
    }
    else if (s_isReturningFromOptionsMenu)
    {
        if ((pHUDMainMenu->m_CursorFlags.get() & 2) != 0)
        {
            // Prevent inputs leaking from the
            // options menu to the main menu.
            pMainMenuTask->m_PressedButtons = 0;
        }
        else
        {
            s_isReturningFromOptionsMenu = false;
        }
    }'''
        new_mmt_return = '''    static bool s_prevOptionsVisible{};
    static bool s_isReturningFromOptionsMenu{};
    static uint32_t s_optionsReturnFrames{};
    static bool s_optionsReturnRetried{};

    if (OptionsMenu::s_isVisible)
    {
        pMainMenuTask->m_PressedButtons = 0;
        s_prevOptionsVisible = true;
        s_optionsReturnFrames = 0;
        s_optionsReturnRetried = false;

        if (OptionsMenu::s_state == OptionsMenuState::Closing)
            s_isReturningFromOptionsMenu = true;
    }
    else
    {
        if (s_prevOptionsVisible)
        {
            // Always arm return-guard on ANY OptionsMenu visible -> hidden transition,
            // even if OptionsMenu closed rapidly in a single frame.
            s_prevOptionsVisible = false;
            s_isReturningFromOptionsMenu = true;
            s_optionsReturnFrames = 0;
            s_optionsReturnRetried = false;
        }

        if (s_isReturningFromOptionsMenu)
        {
            if (pHUDMainMenu && (pHUDMainMenu->m_CursorFlags.get() & 2) != 0)
            {
                ++s_optionsReturnFrames;

                // At ~0.30s still locked, cleanly re-dispatch MainCursorIntro + OptionsIntro on
                // the GuestThread in case the Render-thread dispatch raced or overlapped OptionsOutro.
                if (!s_optionsReturnRetried && s_optionsReturnFrames == 18)
                {
                    s_optionsReturnRetried = true;

                    guest_stack_var<Sonicteam::Message::HUDMainMenu::MsgSetCursor> msgSetCursor
                    (
                        Sonicteam::HUDMainMenu::HUDMainMenuState_MainCursorIntro,
                        pMainMenuTask->m_MainMenuSelectedIndex
                    );
                    pHUDMainMenu->ProcessMessage(msgSetCursor.get());

                    guest_stack_var<Sonicteam::Message::HUDMainMenu::MsgTransition> msgTransition
                    (
                        Sonicteam::HUDMainMenu::HUDMainMenuState_OptionsIntro, 3
                    );
                    pHUDMainMenu->ProcessMessage(msgTransition.get());
                }

                if (s_optionsReturnFrames >= 36)
                {
                    // Hard failsafe (~0.60s): NEVER allow Main Menu controls to freeze permanently!
                    pHUDMainMenu->m_CursorFlags = pHUDMainMenu->m_CursorFlags.get() & ~2u;
                    pMainMenuTask->m_IsChangingState = 0;
                    MainMenuTaskPatches::s_hideButtonWindow = false;
                    s_isReturningFromOptionsMenu = false;
                    s_optionsReturnFrames = 0;
                    s_optionsReturnRetried = false;
                }
                else
                {
                    // Prevent inputs leaking from the
                    // options menu to the main menu.
                    pMainMenuTask->m_PressedButtons = 0;
                }
            }
            else
            {
                if (pMainMenuTask->m_State == Sonicteam::MainMenuTask::MainMenuState_MainMenu)
                    pMainMenuTask->m_IsChangingState = 0;
                s_isReturningFromOptionsMenu = false;
                s_optionsReturnFrames = 0;
                s_optionsReturnRetried = false;
            }
        }
    }'''
        assert old_mmt_return in msrc, "Failed to locate s_isReturningFromOptionsMenu block in patches/MainMenuTask_patches.cpp"
        msrc = msrc.replace(old_mmt_return, new_mmt_return, 1)
        mmt_c.write_text(msrc, encoding="utf-8")
        print("Patched patches/MainMenuTask_patches.cpp: added GuestThread rapid-close cursor watchdog failsafe.")
PY_WIZ

echo "==> [6/8] Patch paths.cpp, paths.h, config.cpp, file_system.cpp, xboxkrnl.cpp/imports.cpp (FIX FREEZE ARM64!), xam.cpp (FIX XNotifyGetNext SIGSEGV!), app.cpp, sdl3_driver.cpp, audio.cpp, heap.cpp, guest_thread.cpp e stdafx.h..."
python3 - \\
  "\${UPSTREAM_DIR}/MarathonRecomp/user/paths.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/stdafx.h" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/user/config.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/user/paths.h" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/kernel/io/file_system.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/kernel/xboxkrnl.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/app.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/apu/driver/sdl3_driver.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/kernel/heap.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/cpu/guest_thread.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/apu/audio.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/kernel/xam.cpp" << 'PY_PATHS'
import sys, pathlib

p = pathlib.Path(sys.argv[1])
if p.exists():
    src = p.read_text(encoding="utf-8")
    if "MARATHON_IOS_PORT" not in src:
        src = src.replace(
            'std::filesystem::path configPath = homePath / "Library" / "Application Support";',
            '#if defined(MARATHON_IOS_PORT)\\n'
            '        std::filesystem::path configPath = homePath / "Documents";\\n'
            '        std::error_code iosEc;\\n'
            '        std::filesystem::create_directories(configPath / USER_DIRECTORY, iosEc);\\n'
            '        std::filesystem::create_directories(configPath / USER_DIRECTORY / "mods", iosEc);\\n'
            '#else\\n'
            '        std::filesystem::path configPath = homePath / "Library" / "Application Support";\\n'
            '#endif'
        )
        src = src.replace(
            "return g_userPath;",
            "static std::filesystem::path s_userPath = BuildUserPath();\\n    return s_userPath;"
        )
        p.write_text(src, encoding="utf-8")
        print("Patched user/paths.cpp for writable iOS Documents/MarathonRecomp + SIOF safety.")

cfg_p = pathlib.Path(sys.argv[3])
if cfg_p.exists():
    csrc = cfg_p.read_text(encoding="utf-8")
    if "MARATHON_IOS_SAFE_CONFIG_DIR" not in csrc:
        assert '#include "config.h"' in csrc, "Failed to locate #include \\"config.h\\" in user/config.cpp"
        csrc = csrc.replace(
            '#include "config.h"',
            '#include "config.h"\\n'
            '#if defined(MARATHON_IOS_PORT)\\n'
            '#include <cmath>\\n'
            '#include <sstream>\\n'
            '#include <vector>\\n'
            '#include <unordered_map>\\n'
            '#include <ios_virtual_controller.h>\\n'
            '#include <ios_lossless_scaler.h>\\n'
            '#include <ios_p2_server.h>\\n'
            '#include <ios_mod_manager.h>\\n'
            '#include <ios_cloud_save.h>\\n'
            'static float OutputScaleEnumToFloat(EOutputResolutionScale s)\\n'
            '{\\n'
            '    switch (s)\\n'
            '    {\\n'
            '        case EOutputResolutionScale::Scale50:  return 0.50f;\\n'
            '        case EOutputResolutionScale::Scale60:  return 0.60f;\\n'
            '        case EOutputResolutionScale::Scale75:  return 0.75f;\\n'
            '        case EOutputResolutionScale::Scale85:  return 0.85f;\\n'
            '        case EOutputResolutionScale::Scale100: default: return 1.00f;\\n'
            '    }\\n'
            '}\\n'
            'static void SyncIOSMetalFXFromConfig()\\n'
            '{\\n'
            '    if (Config::FrameGeneration.Value == EFrameGeneration::On &&\\n'
            '        Config::FrameGeneration.InaccessibleValues.find(EFrameGeneration::On) != Config::FrameGeneration.InaccessibleValues.end())\\n'
            '    {\\n'
            '        Config::FrameGeneration.Value = EFrameGeneration::Off;\\n'
            '    }\\n'
            '    MarathonIOS_SetPerformanceMode(static_cast<int>(Config::PerformanceMode.Value));\\n'
            '    MarathonIOS_SetThermalScalingEnabled(Config::ThermalScaling.Value);\\n'
            '    MarathonIOS_SetUnrestrictedThermalEnabled(Config::UnrestrictedThermal.Value);\\n'
            '    MarathonIOS_SetUpscaleMode(static_cast<int>(Config::MetalFXUpscaling.Value));\\n'
            '    MarathonIOS_SetRenderScale(Config::ResolutionScale.Value);\\n'
            '    MarathonIOS_SetFrameGenMode(static_cast<int>(Config::FrameGeneration.Value));\\n'
            '    MarathonIOS_SetBaseFpsLimit(Config::FPS.Value);\\n'
            '    MarathonIOS_SetOutputResolutionScale(OutputScaleEnumToFloat(Config::OutputResolutionScale.Value));\\n'
            '    MarathonIOS_SetTargetFPS(Config::FPS.Value);\\n'
            '    MarathonIOS_P2SetDedicatedScreenEnabled(Config::MultiplayerSplitScreen.Value);\\n'
            '    MarathonIOS_P2SetVideoQuality(static_cast<int>(Config::MultiplayerVideoQuality.Value));\\n'
            '    MarathonIOS_SetSpatialAudioMode(static_cast<int>(Config::Audio3DMode.Value));\\n'
            '    MarathonIOS_SetInputDevice(static_cast<int>(Config::InputDevice.Value));\\n'
            '    MarathonIOS_SetControllerVibrationEnabled(Config::Vibration.Value);\\n'
            '    MarathonIOS_SetMouseSensitivity(Config::MouseSensitivity.Value);\\n'
            '    MarathonIOS_SetModPerfControlMode(static_cast<int>(Config::ModPerfControlMode.Value));\\n'
            '    MarathonIOS_SetModDrawDistanceOverride(static_cast<int>(Config::ModDrawDistanceOverride.Value));\\n'
            '    MarathonIOS_SetModFrustumCullOverride(static_cast<int>(Config::ModFrustumCullOverride.Value));\\n'
            '    MarathonIOS_SetModShadowOverride(static_cast<int>(Config::ModShadowOverride.Value));\\n'
            '    MarathonIOS_SetModResolutionOverride(static_cast<int>(Config::ModResolutionOverride.Value));\\n'
            '    MarathonIOS_SetModFgOverride(static_cast<int>(Config::ModFgOverride.Value));\\n'
            '    MarathonIOS_SetModThermalTierOverride(static_cast<int>(Config::ModThermalTierOverride.Value));\\n'
            '    MarathonIOS_CloudSaveSetAutoSyncEnabled(Config::CloudSaveAutoSync.Value);\\n'
            '    MarathonIOS_NotifyFrameGenChanged();\\n'
            '}\\n'
            'static void ApplyIOSPerformanceModePreset(EPerformanceMode mode, bool applyValues)\\n'
            '{\\n'
            '    if (mode == EPerformanceMode::Advanced) return;\\n'
            '    MarathonIOSHardwareProfile prof{};\\n'
            '    MarathonIOS_GetHardwareProfile(&prof);\\n'
            '    Config::PerformanceMode.InaccessibleValues.clear();\\n'
            '    Config::FrameGeneration.InaccessibleValues.clear();\\n'
            '    if (!prof.supports120Hz) {\\n'
            '        // 60Hz screens & older GPUs (iPhone 11/12/13/14/15/16 non-Pro, SE, non-Pro iPads): lock to stable 60 FPS!\\n'
            '        Config::PerformanceMode.InaccessibleValues.insert(EPerformanceMode::Boost);\\n'
            '        Config::PerformanceMode.InaccessibleValues.insert(EPerformanceMode::Ultra);\\n'
            '        Config::FrameGeneration.InaccessibleValues.insert(EFrameGeneration::On);\\n'
            '        if (mode == EPerformanceMode::Boost || mode == EPerformanceMode::Ultra) {\\n'
            '            mode = EPerformanceMode::Normal;\\n'
            '            if (applyValues) Config::PerformanceMode.Value = EPerformanceMode::Normal;\\n'
            '        }\\n'
            '    }\\n'
            '    auto setVal = [applyValues](auto& def, auto val) {\\n'
            '        def.DefaultValue = val;\\n'
            '        if (applyValues) def.Value = val;\\n'
            '    };\\n'
            '    // Keep AA/RadialBlur uniform across presets for zero shader-recompilation stutter on live mode switch\\n'
            '    setVal(Config::VSync, true);\\n'
            '    setVal(Config::TripleBuffering, ETripleBuffering::On);\\n'
            '    setVal(Config::AntiAliasing, EAntiAliasing::Off);\\n'
            '    setVal(Config::TransparencyAntiAliasing, false);\\n'
            '    setVal(Config::RadialBlur, ERadialBlur::Off);\\n'
            '    setVal(Config::ThermalScaling, true);\\n'
            '    setVal(Config::MetalFXUpscaling, EMetalFXUpscaling::Spatial);\\n'
            '    switch (mode)\\n'
            '    {\\n'
            '        case EPerformanceMode::Eco:\\n'
            '            // Ultra-cool 60 FPS: 50% output scale + crisp 0.65-0.70 internal avoids double-downscale blur while keeping GPU cool!\\n'
            '            setVal(Config::FPS, 60);\\n'
            '            setVal(Config::FrameGeneration, EFrameGeneration::Off);\\n'
            '            setVal(Config::OutputResolutionScale, EOutputResolutionScale::Scale50);\\n'
            '            setVal(Config::ResolutionScale, (prof.gpuFamily <= 6) ? 0.65f : 0.70f);\\n'
            '            setVal(Config::ShadowResolution, EShadowResolution::x512);\\n'
            '            setVal(Config::ReflectionResolution, EReflectionResolution::Eighth);\\n'
            '            setVal(Config::AnisotropicFiltering, 2u);\\n'
            '            break;\\n'
            '        case EPerformanceMode::Boost:\\n'
            '            // 120 FPS via 2x FrameGen + 60% scaling (temperature may rise freely; keeps 120 FPS locked!)\\n'
            '            setVal(Config::FPS, 60);\\n'
            '            setVal(Config::FrameGeneration, EFrameGeneration::On);\\n'
            '            setVal(Config::OutputResolutionScale, EOutputResolutionScale::Scale60);\\n'
            '            setVal(Config::ResolutionScale, 0.60f);\\n'
            '            setVal(Config::ShadowResolution, EShadowResolution::x512);\\n'
            '            setVal(Config::ReflectionResolution, EReflectionResolution::Eighth);\\n'
            '            setVal(Config::AnisotropicFiltering, 4u);\\n'
            '            break;\\n'
            '        case EPerformanceMode::Ultra:\\n'
            '            // High-Res 120 FPS HD: strictly 60Hz guest simulation (true 1x gameplay & cutscene speed!) + 2x MetalFX FrameGen\\n'
            '            // On Tier 3 (iPhone 16 Pro A18 Pro): 85% Retina (2229x1025) + 100% 3D scale + x1024 shadows + Quarter reflections!\\n'
            '            setVal(Config::FPS, 60);\\n'
            '            setVal(Config::FrameGeneration, EFrameGeneration::On);\\n'
            '            if (prof.tier >= 3) {\\n'
            '                setVal(Config::OutputResolutionScale, EOutputResolutionScale::Scale85);\\n'
            '                setVal(Config::ResolutionScale, 1.00f);\\n'
            '                setVal(Config::ShadowResolution, EShadowResolution::x1024);\\n'
            '                setVal(Config::ReflectionResolution, EReflectionResolution::Quarter);\\n'
            '                setVal(Config::AnisotropicFiltering, 8u);\\n'
            '            } else {\\n'
            '                setVal(Config::OutputResolutionScale, EOutputResolutionScale::Scale75);\\n'
            '                setVal(Config::ResolutionScale, 0.85f);\\n'
            '                setVal(Config::ShadowResolution, EShadowResolution::x512);\\n'
            '                setVal(Config::ReflectionResolution, EReflectionResolution::Quarter);\\n'
            '                setVal(Config::AnisotropicFiltering, 4u);\\n'
            '            }\\n'
            '            break;\\n'
            '        case EPerformanceMode::Normal:\\n'
            '        default:\\n'
            '            // First-launch auto-calibrated real 60 FPS tailored to device hardware tier & Apple GPU family!\\n'
            '            setVal(Config::FPS, 60);\\n'
            '            setVal(Config::FrameGeneration, EFrameGeneration::Off);\\n'
            '            if (prof.tier >= 3) {\\n'
            '                setVal(Config::OutputResolutionScale, EOutputResolutionScale::Scale75);\\n'
            '                setVal(Config::ResolutionScale, 0.75f);\\n'
            '                setVal(Config::ShadowResolution, EShadowResolution::x1024);\\n'
            '                setVal(Config::ReflectionResolution, EReflectionResolution::Quarter);\\n'
            '                setVal(Config::AnisotropicFiltering, 4u);\\n'
            '            } else if (prof.tier == 2) {\\n'
            '                setVal(Config::OutputResolutionScale, EOutputResolutionScale::Scale75);\\n'
            '                setVal(Config::ResolutionScale, 0.70f);\\n'
            '                setVal(Config::ShadowResolution, EShadowResolution::x512);\\n'
            '                setVal(Config::ReflectionResolution, EReflectionResolution::Quarter);\\n'
            '                setVal(Config::AnisotropicFiltering, 4u);\\n'
            '            } else if (prof.tier == 1) {\\n'
            '                // 6GB devices: iPhone 12 Pro (A14 Apple7, 3x 2532x1170) uses Scale50 (1266x585 = 4x less fillrate!)\\n'
            '                // + 0.85 internal (1076x497 crisp 3D, zero double-downscale blur) -> locked 60 FPS with huge thermal margin!\\n'
            '                // iPhone 13 Pro / 14 / 15 (A15-A16 Apple8) uses Scale60 (1519x702) + 0.75 internal (1139x527).\\n'
            '                if (prof.gpuFamily <= 7) {\\n'
            '                    setVal(Config::OutputResolutionScale, EOutputResolutionScale::Scale50);\\n'
            '                    setVal(Config::ResolutionScale, 0.85f);\\n'
            '                } else {\\n'
            '                    setVal(Config::OutputResolutionScale, EOutputResolutionScale::Scale60);\\n'
            '                    setVal(Config::ResolutionScale, 0.75f);\\n'
            '                }\\n'
            '                setVal(Config::ShadowResolution, EShadowResolution::x512);\\n'
            '                setVal(Config::ReflectionResolution, EReflectionResolution::Eighth);\\n'
            '                setVal(Config::AnisotropicFiltering, 4u);\\n'
            '            } else {\\n'
            '                // 4GB / older A13-A15 devices (iPhone 11/12/13/SE3, iPad Air 4/mini 6/iPad 10): sharp locked 60 FPS\\n'
            '                const bool lowDpiPhone = (!prof.isPad && prof.screenScale <= 2.1f);\\n'
            '                setVal(Config::OutputResolutionScale, lowDpiPhone ? EOutputResolutionScale::Scale60 : EOutputResolutionScale::Scale50);\\n'
            '                setVal(Config::ResolutionScale, lowDpiPhone ? ((prof.gpuFamily <= 6) ? 0.75f : 0.80f) : ((prof.gpuFamily <= 6) ? 0.70f : 0.75f));\\n'
            '                setVal(Config::ShadowResolution, EShadowResolution::x512);\\n'
            '                setVal(Config::ReflectionResolution, EReflectionResolution::Eighth);\\n'
            '                setVal(Config::AnisotropicFiltering, 2u);\\n'
            '            }\\n'
            '            break;\\n'
            '    }\\n'
            '}\\n'
            'static void ApplyIOSHardwareDefaults(bool applyValues)\\n'
            '{\\n'
            '    Config::PerformanceMode.DefaultValue = EPerformanceMode::Normal;\\n'
            '    Config::UnrestrictedThermal.DefaultValue = false;\\n'
            '    if (applyValues) {\\n'
            '        Config::PerformanceMode.Value = EPerformanceMode::Normal;\\n'
            '        Config::UnrestrictedThermal.Value = false;\\n'
            '    }\\n'
            '    ApplyIOSPerformanceModePreset(EPerformanceMode::Normal, applyValues);\\n'
            '}\\n'
            'static bool g_iosP2EcoLockActive = false;\\n'
            'static EPerformanceMode g_iosP2SavedMode = EPerformanceMode::Normal;\\n'
            'static EFrameGeneration g_iosP2SavedFrameGen = EFrameGeneration::Off;\\n'
            'static EMetalFXUpscaling g_iosP2SavedUpscale = EMetalFXUpscaling::Spatial;\\n'
            'static EOutputResolutionScale g_iosP2SavedOutScale = EOutputResolutionScale::Scale75;\\n'
            'static float g_iosP2SavedResScale = 0.75f;\\n'
            'static EShadowResolution g_iosP2SavedShadow = EShadowResolution::x512;\\n'
            'static EReflectionResolution g_iosP2SavedRefl = EReflectionResolution::Quarter;\\n'
            'static uint32_t g_iosP2SavedAniso = 4u;\\n'
            'static bool g_iosP2SavedThermal = true;\\n'
            'static bool g_iosP2SavedUnrestricted = false;\\n'
            'extern "C" bool MarathonIOS_EnforceMultiplayerEco(bool active)\\n'
            '{\\n'
            '    if (active && !g_iosP2EcoLockActive)\\n'
            '    {\\n'
            '        g_iosP2EcoLockActive = true;\\n'
            '        g_iosP2SavedMode = Config::PerformanceMode.Value;\\n'
            '        g_iosP2SavedFrameGen = Config::FrameGeneration.Value;\\n'
            '        g_iosP2SavedUpscale = Config::MetalFXUpscaling.Value;\\n'
            '        g_iosP2SavedOutScale = Config::OutputResolutionScale.Value;\\n'
            '        g_iosP2SavedResScale = Config::ResolutionScale.Value;\\n'
            '        g_iosP2SavedShadow = Config::ShadowResolution.Value;\\n'
            '        g_iosP2SavedRefl = Config::ReflectionResolution.Value;\\n'
            '        g_iosP2SavedAniso = Config::AnisotropicFiltering.Value;\\n'
            '        g_iosP2SavedThermal = Config::ThermalScaling.Value;\\n'
            '        g_iosP2SavedUnrestricted = Config::UnrestrictedThermal.Value;\\n'
            '        const EPerformanceMode prevMode = Config::PerformanceMode.Value;\\n'
            '        const EFrameGeneration prevFg = Config::FrameGeneration.Value;\\n'
            '        const EMetalFXUpscaling prevUpscale = Config::MetalFXUpscaling.Value;\\n'
            '        const EOutputResolutionScale prevOutScale = Config::OutputResolutionScale.Value;\\n'
            '        const float prevResScale = Config::ResolutionScale.Value;\\n'
            '        Config::PerformanceMode.Value = EPerformanceMode::Eco;\\n'
            '        Config::UnrestrictedThermal.Value = false;\\n'
            '        ApplyIOSPerformanceModePreset(EPerformanceMode::Eco, true);\\n'
            '        Config::PerformanceMode.InaccessibleValues.insert(EPerformanceMode::Normal);\\n'
            '        Config::PerformanceMode.InaccessibleValues.insert(EPerformanceMode::Boost);\\n'
            '        Config::PerformanceMode.InaccessibleValues.insert(EPerformanceMode::Ultra);\\n'
            '        Config::PerformanceMode.InaccessibleValues.insert(EPerformanceMode::Advanced);\\n'
            '        Config::FrameGeneration.InaccessibleValues.insert(EFrameGeneration::On);\\n'
            '        SyncIOSMetalFXFromConfig();\\n'
            '        const bool renderChanged = (prevMode != Config::PerformanceMode.Value) ||\\n'
            '                                   (prevFg != Config::FrameGeneration.Value) ||\\n'
            '                                   (prevUpscale != Config::MetalFXUpscaling.Value) ||\\n'
            '                                   (prevOutScale != Config::OutputResolutionScale.Value) ||\\n'
            '                                   (std::fabs(prevResScale - Config::ResolutionScale.Value) > 0.001f);\\n'
            '        MarathonIOS_PerfLogEvent("P2", renderChanged ? "Mandatory Eco 60 FPS ENABLED while 2P paired" : "Mandatory Eco 60 FPS LOCKED (already in Eco)");\\n'
            '        return renderChanged;\\n'
            '    }\\n'
            '    else if (!active && g_iosP2EcoLockActive)\\n'
            '    {\\n'
            '        g_iosP2EcoLockActive = false;\\n'
            '        const EPerformanceMode prevMode = Config::PerformanceMode.Value;\\n'
            '        const EFrameGeneration prevFg = Config::FrameGeneration.Value;\\n'
            '        const EMetalFXUpscaling prevUpscale = Config::MetalFXUpscaling.Value;\\n'
            '        const EOutputResolutionScale prevOutScale = Config::OutputResolutionScale.Value;\\n'
            '        const float prevResScale = Config::ResolutionScale.Value;\\n'
            '        const EPerformanceMode restoreMode = g_iosP2SavedMode;\\n'
            '        Config::PerformanceMode.Value = restoreMode;\\n'
            '        Config::UnrestrictedThermal.Value = g_iosP2SavedUnrestricted;\\n'
            '        ApplyIOSPerformanceModePreset(EPerformanceMode::Normal, false);\\n'
            '        if (restoreMode == EPerformanceMode::Advanced)\\n'
            '        {\\n'
            '            Config::FPS.Value = 60;\\n'
            '            Config::FrameGeneration.Value = g_iosP2SavedFrameGen;\\n'
            '            Config::MetalFXUpscaling.Value = g_iosP2SavedUpscale;\\n'
            '            Config::OutputResolutionScale.Value = g_iosP2SavedOutScale;\\n'
            '            Config::ResolutionScale.Value = g_iosP2SavedResScale;\\n'
            '            Config::ShadowResolution.Value = g_iosP2SavedShadow;\\n'
            '            Config::ReflectionResolution.Value = g_iosP2SavedRefl;\\n'
            '            Config::AnisotropicFiltering.Value = g_iosP2SavedAniso;\\n'
            '            Config::ThermalScaling.Value = g_iosP2SavedThermal;\\n'
            '        }\\n'
            '        else\\n'
            '        {\\n'
            '            ApplyIOSPerformanceModePreset(restoreMode, true);\\n'
            '        }\\n'
            '        SyncIOSMetalFXFromConfig();\\n'
            '        const bool renderChanged = (prevMode != Config::PerformanceMode.Value) ||\\n'
            '                                   (prevFg != Config::FrameGeneration.Value) ||\\n'
            '                                   (prevUpscale != Config::MetalFXUpscaling.Value) ||\\n'
            '                                   (prevOutScale != Config::OutputResolutionScale.Value) ||\\n'
            '                                   (std::fabs(prevResScale - Config::ResolutionScale.Value) > 0.001f);\\n'
            '        MarathonIOS_PerfLogEvent("P2", renderChanged ? "Restored previous PerformanceMode after 2P disconnect" : "Unlocked Eco 60 FPS after 2P disconnect (already Eco)");\\n'
            '        return renderChanged;\\n'
            '    }\\n'
            '    return false;\\n'
            '}\\n'
            'static bool g_iosModVideoOverrideActive = false;\\n'
            'static int g_iosModAppliedTier = 0;\\n'
            'static float g_iosModAppliedResCap = 1.00f;\\n'
            'static float g_iosModAppliedResFloor = 0.50f;\\n'
            'static float g_iosModSavedResScale = 0.75f;\\n'
            'static EShadowResolution g_iosModSavedShadow = EShadowResolution::x512;\\n'
            'static EReflectionResolution g_iosModSavedRefl = EReflectionResolution::Quarter;\\n'
            'static uint32_t g_iosModSavedAniso = 4u;\\n'
            'static float g_iosModAppliedResScale = 0.75f;\\n'
            'static EShadowResolution g_iosModAppliedShadow = EShadowResolution::x512;\\n'
            'static EReflectionResolution g_iosModAppliedRefl = EReflectionResolution::Quarter;\\n'
            'static uint32_t g_iosModAppliedAniso = 4u;\\n'
            'struct IOSModConfigSaveScope\\n'
            '{\\n'
            '    bool active = false;\\n'
            '    int tier = 0;\\n'
            '    float resCap = 1.00f;\\n'
            '    float resFloor = 0.50f;\\n'
            '    IOSModConfigSaveScope()\\n'
            '    {\\n'
            '        if (!g_iosModVideoOverrideActive) return;\\n'
            '        active = true;\\n'
            '        tier = g_iosModAppliedTier;\\n'
            '        resCap = MarathonIOS_GetModRenderScaleCap();\\n'
            '        resFloor = MarathonIOS_GetModRenderScaleFloor();\\n'
            '        if (std::fabs(Config::ResolutionScale.Value - g_iosModAppliedResScale) > 0.001f)\\n'
            '            g_iosModSavedResScale = Config::ResolutionScale.Value;\\n'
            '        if (Config::ShadowResolution.Value != g_iosModAppliedShadow)\\n'
            '            g_iosModSavedShadow = Config::ShadowResolution.Value;\\n'
            '        if (Config::ReflectionResolution.Value != g_iosModAppliedRefl)\\n'
            '            g_iosModSavedRefl = Config::ReflectionResolution.Value;\\n'
            '        if (Config::AnisotropicFiltering.Value != g_iosModAppliedAniso)\\n'
            '            g_iosModSavedAniso = Config::AnisotropicFiltering.Value;\\n'
            '        Config::ResolutionScale.Value = g_iosModSavedResScale;\\n'
            '        Config::ShadowResolution.Value = g_iosModSavedShadow;\\n'
            '        Config::ReflectionResolution.Value = g_iosModSavedRefl;\\n'
            '        Config::AnisotropicFiltering.Value = g_iosModSavedAniso;\\n'
            '    }\\n'
            '    ~IOSModConfigSaveScope()\\n'
            '    {\\n'
            '        if (!active || !g_iosModVideoOverrideActive || tier <= 0) return;\\n'
            '        const float targetRes = std::clamp(std::max(std::min(g_iosModSavedResScale, resCap), resFloor), 0.45f, 1.00f);\\n'
            '        const uint32_t maxAniso = (tier >= 2) ? 1u : 2u;\\n'
            '        const uint32_t targetAniso = std::min(g_iosModSavedAniso, maxAniso);\\n'
            '        Config::ResolutionScale.Value = targetRes;\\n'
            '        Config::ShadowResolution.Value = EShadowResolution::x512;\\n'
            '        Config::ReflectionResolution.Value = EReflectionResolution::Eighth;\\n'
            '        Config::AnisotropicFiltering.Value = targetAniso;\\n'
            '        g_iosModAppliedResScale = targetRes;\\n'
            '        g_iosModAppliedShadow = EShadowResolution::x512;\\n'
            '        g_iosModAppliedRefl = EReflectionResolution::Eighth;\\n'
            '        g_iosModAppliedAniso = targetAniso;\\n'
            '        MarathonIOS_SetRenderScale(targetRes);\\n'
            '    }\\n'
            '};\\n'
            'extern "C" bool MarathonIOS_SyncModRuntimeVideoOverrides(void)\\n'
            '{\\n'
            '    if (!MarathonIOS_IsModRuntimeActive() || g_iosP2EcoLockActive)\\n'
            '        return false;\\n'
            '    const bool keepUserRes = (MarathonIOS_GetEffectiveModResolutionOverride() == 1) ||\\n'
            '                             (MarathonIOS_GetEffectiveModThermalTierOverride() == 1);\\n'
            '    const int tier = keepUserRes ? 0 : MarathonIOS_GetModPerfTier();\\n'
            '    const float resCap = keepUserRes ? 1.00f : MarathonIOS_GetModRenderScaleCap();\\n'
            '    const float resFloor = keepUserRes ? 0.50f : MarathonIOS_GetModRenderScaleFloor();\\n'
            '    const bool resCapChanged = (std::fabs(resCap - g_iosModAppliedResCap) > 0.005f) ||\\n'
            '                               (std::fabs(resFloor - g_iosModAppliedResFloor) > 0.005f);\\n'
            '    if (tier <= 0)\\n'
            '    {\\n'
            '        if (!g_iosModVideoOverrideActive && !resCapChanged)\\n'
            '            return false;\\n'
            '        bool changed = false;\\n'
            '        if (g_iosModVideoOverrideActive)\\n'
            '        {\\n'
            '            g_iosModVideoOverrideActive = false;\\n'
            '            if (std::fabs(Config::ResolutionScale.Value - g_iosModAppliedResScale) <= 0.001f)\\n'
            '            {\\n'
            '                if (std::fabs(Config::ResolutionScale.Value - g_iosModSavedResScale) > 0.001f) changed = true;\\n'
            '                Config::ResolutionScale.Value = g_iosModSavedResScale;\\n'
            '                MarathonIOS_SetRenderScale(g_iosModSavedResScale);\\n'
            '            }\\n'
            '            if (Config::ShadowResolution.Value == g_iosModAppliedShadow)\\n'
            '            {\\n'
            '                if (Config::ShadowResolution.Value != g_iosModSavedShadow) changed = true;\\n'
            '                Config::ShadowResolution.Value = g_iosModSavedShadow;\\n'
            '            }\\n'
            '            if (Config::ReflectionResolution.Value == g_iosModAppliedRefl)\\n'
            '            {\\n'
            '                if (Config::ReflectionResolution.Value != g_iosModSavedRefl) changed = true;\\n'
            '                Config::ReflectionResolution.Value = g_iosModSavedRefl;\\n'
            '            }\\n'
            '            if (Config::AnisotropicFiltering.Value == g_iosModAppliedAniso)\\n'
            '            {\\n'
            '                if (Config::AnisotropicFiltering.Value != g_iosModSavedAniso) changed = true;\\n'
            '                Config::AnisotropicFiltering.Value = g_iosModSavedAniso;\\n'
            '            }\\n'
            '        }\\n'
            '        g_iosModAppliedTier = 0;\\n'
            '        g_iosModAppliedResCap = resCap;\\n'
            '        g_iosModAppliedResFloor = resFloor;\\n'
            '        return changed;\\n'
            '    }\\n'
            '    if (g_iosModVideoOverrideActive && tier == g_iosModAppliedTier && !resCapChanged)\\n'
            '        return false;\\n'
            '    if (!g_iosModVideoOverrideActive)\\n'
            '    {\\n'
            '        g_iosModVideoOverrideActive = true;\\n'
            '        g_iosModSavedResScale = Config::ResolutionScale.Value;\\n'
            '        g_iosModSavedShadow = Config::ShadowResolution.Value;\\n'
            '        g_iosModSavedRefl = Config::ReflectionResolution.Value;\\n'
            '        g_iosModSavedAniso = Config::AnisotropicFiltering.Value;\\n'
            '    }\\n'
            '    else\\n'
            '    {\\n'
            '        if (std::fabs(Config::ResolutionScale.Value - g_iosModAppliedResScale) > 0.001f)\\n'
            '            g_iosModSavedResScale = Config::ResolutionScale.Value;\\n'
            '        if (Config::ShadowResolution.Value != g_iosModAppliedShadow)\\n'
            '            g_iosModSavedShadow = Config::ShadowResolution.Value;\\n'
            '        if (Config::ReflectionResolution.Value != g_iosModAppliedRefl)\\n'
            '            g_iosModSavedRefl = Config::ReflectionResolution.Value;\\n'
            '        if (Config::AnisotropicFiltering.Value != g_iosModAppliedAniso)\\n'
            '            g_iosModSavedAniso = Config::AnisotropicFiltering.Value;\\n'
            '    }\\n'
            '    const float targetRes = std::clamp(std::max(std::min(g_iosModSavedResScale, resCap), resFloor), 0.45f, 1.00f);\\n'
            '    const EShadowResolution targetShadow = EShadowResolution::x512;\\n'
            '    const EReflectionResolution targetRefl = EReflectionResolution::Eighth;\\n'
            '    const uint32_t maxAniso = (tier >= 2) ? 1u : 2u;\\n'
            '    const uint32_t targetAniso = std::min(g_iosModSavedAniso, maxAniso);\\n'
            '    bool changed = false;\\n'
            '    if (std::fabs(Config::ResolutionScale.Value - targetRes) > 0.001f)\\n'
            '    {\\n'
            '        Config::ResolutionScale.Value = targetRes;\\n'
            '        MarathonIOS_SetRenderScale(targetRes);\\n'
            '        changed = true;\\n'
            '    }\\n'
            '    if (Config::ShadowResolution.Value != targetShadow)\\n'
            '    {\\n'
            '        Config::ShadowResolution.Value = targetShadow;\\n'
            '        changed = true;\\n'
            '    }\\n'
            '    if (Config::ReflectionResolution.Value != targetRefl)\\n'
            '    {\\n'
            '        Config::ReflectionResolution.Value = targetRefl;\\n'
            '        changed = true;\\n'
            '    }\\n'
            '    if (Config::AnisotropicFiltering.Value != targetAniso)\\n'
            '    {\\n'
            '        Config::AnisotropicFiltering.Value = targetAniso;\\n'
            '        changed = true;\\n'
            '    }\\n'
            '    g_iosModAppliedTier = tier;\\n'
            '    g_iosModAppliedResCap = resCap;\\n'
            '    g_iosModAppliedResFloor = resFloor;\\n'
            '    g_iosModAppliedResScale = targetRes;\\n'
            '    g_iosModAppliedShadow = targetShadow;\\n'
            '    g_iosModAppliedRefl = targetRefl;\\n'
            '    g_iosModAppliedAniso = targetAniso;\\n'
            '    if (changed)\\n'
            '    {\\n'
            '        char msg[160];\\n'
            '        std::snprintf(msg, sizeof(msg), "RAM internal video caps applied: tier=%d res=%.2f shadow=x512 refl=Eighth aniso=%u (zero swapchain resync)",\\n'
            '                      tier, targetRes, targetAniso);\\n'
            '        MarathonIOS_PerfLogEvent("MODPERF", msg);\\n'
            '    }\\n'
            '    return changed;\\n'
            '}\\n'
            '#endif',
            1
        )
        old_enum_tpl = '''CONFIG_DEFINE_ENUM_TEMPLATE(EUIAlignmentMode)
{
    { "Edge",    EUIAlignmentMode::Edge },
    { "Centre",  EUIAlignmentMode::Centre },
    { "Center",  EUIAlignmentMode::Centre }
};'''
        new_enum_tpl = '''CONFIG_DEFINE_ENUM_TEMPLATE(EUIAlignmentMode)
{
    { "Edge",    EUIAlignmentMode::Edge },
    { "Centre",  EUIAlignmentMode::Centre },
    { "Center",  EUIAlignmentMode::Centre }
};

CONFIG_DEFINE_ENUM_TEMPLATE(EPerformanceMode)
{
    { "Normal",   EPerformanceMode::Normal },
    { "Eco",      EPerformanceMode::Eco },
    { "Boost",    EPerformanceMode::Boost },
    { "Ultra",    EPerformanceMode::Ultra },
    { "Advanced", EPerformanceMode::Advanced }
};

CONFIG_DEFINE_ENUM_TEMPLATE(EMetalFXUpscaling)
{
    { "Off",      EMetalFXUpscaling::Off },
    { "Temporal", EMetalFXUpscaling::Temporal },
    { "Spatial",  EMetalFXUpscaling::Spatial }
};

CONFIG_DEFINE_ENUM_TEMPLATE(EFrameGeneration)
{
    { "Off", EFrameGeneration::Off },
    { "On",  EFrameGeneration::On }
};

CONFIG_DEFINE_ENUM_TEMPLATE(EOutputResolutionScale)
{
    { "50%",  EOutputResolutionScale::Scale50 },
    { "60%",  EOutputResolutionScale::Scale60 },
    { "75%",  EOutputResolutionScale::Scale75 },
    { "85%",  EOutputResolutionScale::Scale85 },
    { "100%", EOutputResolutionScale::Scale100 }
};

CONFIG_DEFINE_ENUM_TEMPLATE(EMultiplayerVideoQuality)
{
    { "Smooth",   EMultiplayerVideoQuality::Smooth },
    { "Balanced", EMultiplayerVideoQuality::Balanced },
    { "High",     EMultiplayerVideoQuality::High }
};

CONFIG_DEFINE_ENUM_TEMPLATE(EAudio3DMode)
{
    { "Off",           EAudio3DMode::Off },
    { "Auto",          EAudio3DMode::Auto },
    { "PhoneSpeakers", EAudio3DMode::PhoneSpeakers },
    { "TVSpeakers",    EAudio3DMode::TVSpeakers },
    { "Headphones",    EAudio3DMode::Headphones }
};

CONFIG_DEFINE_ENUM_TEMPLATE(EInputDevice)
{
    { "Touch",         EInputDevice::Touch },
    { "KeyboardMouse", EInputDevice::KeyboardMouse },
    { "Xbox",          EInputDevice::Xbox },
    { "PS",            EInputDevice::PS },
    { "Generic",       EInputDevice::Generic }
};

CONFIG_DEFINE_ENUM_TEMPLATE(EModPerfControlMode)
{
    { "Dynamic", EModPerfControlMode::Dynamic },
    { "Custom",  EModPerfControlMode::Custom }
};

CONFIG_DEFINE_ENUM_TEMPLATE(EModDrawDistanceOverride)
{
    { "Auto",     EModDrawDistanceOverride::Auto },
    { "Original", EModDrawDistanceOverride::Original },
    { "450m",     EModDrawDistanceOverride::Dist450m },
    { "300m",     EModDrawDistanceOverride::Dist300m },
    { "220m",     EModDrawDistanceOverride::Dist220m },
    { "160m",     EModDrawDistanceOverride::Dist160m },
    { "120m",     EModDrawDistanceOverride::Dist120m },
    { "90m",      EModDrawDistanceOverride::Dist90m },
    { "70m",      EModDrawDistanceOverride::Dist70m },
    { "50m",      EModDrawDistanceOverride::Dist50m }
};

CONFIG_DEFINE_ENUM_TEMPLATE(EModFrustumCullOverride)
{
    { "On",  EModFrustumCullOverride::On },
    { "Off", EModFrustumCullOverride::Off }
};

CONFIG_DEFINE_ENUM_TEMPLATE(EModShadowOverride)
{
    { "Auto",         EModShadowOverride::Auto },
    { "All4Cascades", EModShadowOverride::All4Cascades },
    { "Near1Cascade", EModShadowOverride::Near1Cascade },
    { "Off",          EModShadowOverride::Off }
};

CONFIG_DEFINE_ENUM_TEMPLATE(EModResolutionOverride)
{
    { "Auto",       EModResolutionOverride::Auto },
    { "UserPreset", EModResolutionOverride::UserPreset }
};

CONFIG_DEFINE_ENUM_TEMPLATE(EModFgOverride)
{
    { "Auto",    EModFgOverride::Auto },
    { "ForceOn", EModFgOverride::ForceOn },
    { "Off",     EModFgOverride::Off }
};

CONFIG_DEFINE_ENUM_TEMPLATE(EModThermalTierOverride)
{
    { "Auto", EModThermalTierOverride::Auto },
    { "Off",  EModThermalTierOverride::Off }
};'''
        assert old_enum_tpl in csrc, "Failed to locate EUIAlignmentMode enum template in user/config.cpp"
        csrc = csrc.replace(old_enum_tpl, new_enum_tpl, 1)

        ci_tpl_start = csrc.find("CONFIG_DEFINE_ENUM_TEMPLATE(EControllerIcons)")
        if ci_tpl_start != -1:
            ci_tpl_end = csrc.find("\\n};", ci_tpl_start)
            assert ci_tpl_end != -1, "Failed to locate EControllerIcons enum template end in user/config.cpp"
            if "KeyboardMouse" not in csrc[ci_tpl_start:ci_tpl_end]:
                csrc = (
                    csrc[:ci_tpl_end]
                    + ',\\n    { "KeyboardMouse", EControllerIcons::KeyboardMouse }'
                    + csrc[ci_tpl_end:]
                )

        old_res_cb = '''    Config::ResolutionScale.Callback = [](ConfigDef<float>* def)
    {
        def->Value = std::clamp(def->Value, 0.25f, 2.0f);
    };'''
        new_res_cb = '''    Config::ResolutionScale.Callback = [](ConfigDef<float>* def)
    {
#if defined(MARATHON_IOS_PORT)
        def->Value = std::clamp(def->Value, 0.50f, 1.00f);
        MarathonIOS_SetRenderScale(def->Value);
        char msg[64];
        std::snprintf(msg, sizeof(msg), "ResolutionScale=%.2f", def->Value);
        MarathonIOS_PerfLogEvent("CONFIG", msg);
#else
        def->Value = std::clamp(def->Value, 0.25f, 2.0f);
#endif
    };'''
        assert old_res_cb in csrc, "Failed to locate Config::ResolutionScale.Callback in user/config.cpp"
        csrc = csrc.replace(old_res_cb, new_res_cb, 1)

        old_cb_end = '''    Config::AlwaysUnlockedDebugSettings.Callback = [](ConfigDef<bool>* def)
    {
        if (def->Value)
            OptionsMenu::s_isDebugUnlocked = true;
    };'''
        new_cb_end = '''    Config::AlwaysUnlockedDebugSettings.Callback = [](ConfigDef<bool>* def)
    {
        if (def->Value)
            OptionsMenu::s_isDebugUnlocked = true;
    };
#if defined(MARATHON_IOS_PORT)
    Config::PerformanceMode.Callback = [](ConfigDef<EPerformanceMode>* def)
    {
        if (!def) return;
        if (MarathonIOS_P2IsConnected())
        {
            def->Value = EPerformanceMode::Eco;
            ApplyIOSPerformanceModePreset(EPerformanceMode::Eco, true);
            Config::PerformanceMode.InaccessibleValues.insert(EPerformanceMode::Normal);
            Config::PerformanceMode.InaccessibleValues.insert(EPerformanceMode::Boost);
            Config::PerformanceMode.InaccessibleValues.insert(EPerformanceMode::Ultra);
            Config::PerformanceMode.InaccessibleValues.insert(EPerformanceMode::Advanced);
            Config::FrameGeneration.InaccessibleValues.insert(EFrameGeneration::On);
            SyncIOSMetalFXFromConfig();
            return;
        }
        if (def->Value != EPerformanceMode::Advanced)
        {
            ApplyIOSPerformanceModePreset(def->Value, true);
        }
        SyncIOSMetalFXFromConfig();
    };
    Config::MultiplayerSplitScreen.Callback = [](ConfigDef<bool>* def)
    {
        if (!def) return;
        MarathonIOS_P2SetDedicatedScreenEnabled(def->Value);
    };
    Config::MultiplayerVideoQuality.Callback = [](ConfigDef<EMultiplayerVideoQuality>* def)
    {
        if (!def) return;
        MarathonIOS_P2SetVideoQuality(static_cast<int>(def->Value));
    };
    Config::Audio3DMode.Callback = [](ConfigDef<EAudio3DMode>* def)
    {
        if (!def) return;
        MarathonIOS_SetSpatialAudioMode(static_cast<int>(def->Value));
    };
    Config::InputDevice.ApplyCallback = [](ConfigDef<EInputDevice>* def)
    {
        if (!def) return;
        MarathonIOS_SetInputDevice(static_cast<int>(def->Value));
        // Automatically sync button icons to match the newly chosen Input Device
        Config::ControllerIcons.Value = EControllerIcons::Auto;
    };
    Config::Vibration.Callback = [](ConfigDef<bool>* def)
    {
        if (!def) return;
        MarathonIOS_SetControllerVibrationEnabled(def->Value);
    };
    Config::CloudSaveAutoSync.Callback = [](ConfigDef<bool>* def)
    {
        if (!def) return;
        MarathonIOS_CloudSaveSetAutoSyncEnabled(def->Value);
    };
    Config::MouseSensitivity.Callback = [](ConfigDef<float>* def)
    {
        if (!def) return;
        MarathonIOS_SetMouseSensitivity(def->Value);
    };
    Config::ThermalScaling.Callback = [](ConfigDef<bool>* def)
    {
        if (!def) return;
        MarathonIOS_SetThermalScalingEnabled(def->Value);
    };
    Config::UnrestrictedThermal.Callback = [](ConfigDef<bool>* def)
    {
        if (!def) return;
        MarathonIOS_SetUnrestrictedThermalEnabled(def->Value);
    };
    Config::FPS.Callback = [](ConfigDef<int32_t>* def)
    {
        if (!def) return;
        // Sonic '06 guest simulation MUST remain locked at 60 FPS (true 1x game & cutscene speed);
        // 120 FPS output is delivered exclusively via 2x MetalFX Frame Generation!
        def->Value = 60;
        MarathonIOS_SetBaseFpsLimit(60);
        MarathonIOS_SetTargetFPS(60);
        MarathonIOS_NotifyFrameGenChanged();
        MarathonIOS_PerfLogEvent("CONFIG", "Config::FPS=60 (locked 1x simulation)");
    };
    Config::MetalFXUpscaling.Callback = [](ConfigDef<EMetalFXUpscaling>* def)
    {
        if (!def) return;
        MarathonIOS_SetUpscaleMode(static_cast<int>(def->Value));
    };
    Config::FrameGeneration.Callback = [](ConfigDef<EFrameGeneration>* def)
    {
        if (!def) return;
        if (def->Value == EFrameGeneration::On &&
            def->InaccessibleValues.find(EFrameGeneration::On) != def->InaccessibleValues.end())
        {
            def->Value = EFrameGeneration::Off;
        }
        MarathonIOS_SetFrameGenMode(static_cast<int>(def->Value));
        if (def->Value == EFrameGeneration::On && Config::FPS.Value != 60)
        {
            Config::FPS.Value = 60;
            MarathonIOS_SetBaseFpsLimit(60);
            MarathonIOS_SetTargetFPS(60);
        }
        MarathonIOS_NotifyFrameGenChanged();
    };
    Config::OutputResolutionScale.Callback = [](ConfigDef<EOutputResolutionScale>* def)
    {
        if (!def) return;
        MarathonIOS_SetOutputResolutionScale(OutputScaleEnumToFloat(def->Value));
    };
    Config::ModPerfControlMode.Callback = [](ConfigDef<EModPerfControlMode>* def)
    {
        if (!def) return;
        MarathonIOS_SetModPerfControlMode(static_cast<int>(def->Value));
        if (MarathonIOS_IsModRuntimeActive() && !MarathonIOS_IsTVModeActive())
            MarathonIOS_RequestSwapChainResync();
    };
    Config::ModDrawDistanceOverride.Callback = [](ConfigDef<EModDrawDistanceOverride>* def)
    {
        if (!def) return;
        MarathonIOS_SetModDrawDistanceOverride(static_cast<int>(def->Value));
    };
    Config::ModFrustumCullOverride.Callback = [](ConfigDef<EModFrustumCullOverride>* def)
    {
        if (!def) return;
        MarathonIOS_SetModFrustumCullOverride(static_cast<int>(def->Value));
    };
    Config::ModShadowOverride.Callback = [](ConfigDef<EModShadowOverride>* def)
    {
        if (!def) return;
        MarathonIOS_SetModShadowOverride(static_cast<int>(def->Value));
    };
    Config::ModResolutionOverride.Callback = [](ConfigDef<EModResolutionOverride>* def)
    {
        if (!def) return;
        MarathonIOS_SetModResolutionOverride(static_cast<int>(def->Value));
        if (MarathonIOS_IsModRuntimeActive() && !MarathonIOS_IsTVModeActive())
            MarathonIOS_RequestSwapChainResync();
    };
    Config::ModFgOverride.Callback = [](ConfigDef<EModFgOverride>* def)
    {
        if (!def) return;
        MarathonIOS_SetModFgOverride(static_cast<int>(def->Value));
    };
    Config::ModThermalTierOverride.Callback = [](ConfigDef<EModThermalTierOverride>* def)
    {
        if (!def) return;
        MarathonIOS_SetModThermalTierOverride(static_cast<int>(def->Value));
        if (MarathonIOS_IsModRuntimeActive() && !MarathonIOS_IsTVModeActive())
            MarathonIOS_RequestSwapChainResync();
    };
#endif'''
        assert old_cb_end in csrc, "Failed to locate AlwaysUnlockedDebugSettings.Callback in user/config.cpp"
        csrc = csrc.replace(old_cb_end, new_cb_end, 1)

        old_cfg_first = '''    if (!std::filesystem::exists(configPath))
    {
        Config::Save();
        return;
    }'''
        new_cfg_first = '''    if (!std::filesystem::exists(configPath))
    {
#if defined(MARATHON_IOS_PORT)
        ApplyIOSHardwareDefaults(true);
        SyncIOSMetalFXFromConfig();
        Config::Save();
        std::error_code tuneEc;
        std::ofstream(GetUserPath() / "ios_hw_tuned_v8") << "8";
#else
        Config::Save();
#endif
        return;
    }'''
        assert old_cfg_first in csrc, "Failed to locate first-launch check in user/config.cpp"
        csrc = csrc.replace(old_cfg_first, new_cfg_first, 1)

        old_cfg_parse = '''        if (tomlStream.is_open())
            toml = toml::parse(tomlStream);'''
        new_cfg_parse = '''        if (tomlStream.is_open())
        {
#if defined(MARATHON_IOS_PORT)
            // Self-heal any legacy config.toml with duplicate [System]/[Video] headers by merging sections in order
            std::vector<std::string> secOrder;
            std::unordered_map<std::string, std::vector<std::string>> secLines;
            std::string curSec;
            std::string line;
            bool hadDuplicateHeader = false;
            while (std::getline(tomlStream, line))
            {
                std::string trimmed = line;
                while (!trimmed.empty() && (trimmed.back() == '\\\\r' || trimmed.back() == ' ' || trimmed.back() == '\\\\t'))
                    trimmed.pop_back();
                size_t firstNonWs = trimmed.find_first_not_of(" \\\\t");
                if (firstNonWs != std::string::npos)
                    trimmed = trimmed.substr(firstNonWs);
                if (trimmed.size() >= 3 && trimmed.front() == '[' && trimmed.back() == ']' && trimmed[1] != '[')
                {
                    if (secLines.find(trimmed) != secLines.end())
                    {
                        hadDuplicateHeader = true;
                    }
                    else
                    {
                        secOrder.push_back(trimmed);
                        secLines[trimmed] = {};
                    }
                    curSec = trimmed;
                }
                else
                {
                    if (secLines.find(curSec) == secLines.end())
                    {
                        secOrder.push_back(curSec);
                        secLines[curSec] = {};
                    }
                    secLines[curSec].push_back(line);
                }
            }
            std::ostringstream merged;
            for (const auto& sec : secOrder)
            {
                if (!sec.empty())
                    merged << sec << '\\\\n';
                for (const auto& l : secLines[sec])
                    merged << l << '\\\\n';
            }
            const std::string mergedStr = merged.str();
            std::istringstream mergedStream(mergedStr);
            toml = toml::parse(mergedStream);
            if (hadDuplicateHeader)
            {
                tomlStream.close();
                std::ofstream repairedOut(configPath, std::ios::trunc);
                if (repairedOut.is_open())
                    repairedOut << mergedStr;
            }
#else
            toml = toml::parse(tomlStream);
#endif
        }'''
        assert old_cfg_parse in csrc, "Failed to locate toml::parse(tomlStream) in user/config.cpp"
        csrc = csrc.replace(old_cfg_parse, new_cfg_parse, 1)

        old_cfg_catch = '''    catch (toml::parse_error& err)
    {
        LOGFN_ERROR("Failed to parse configuration: {}", err.what());
    }
}'''
        new_cfg_catch = '''    catch (toml::parse_error& err)
    {
        LOGFN_ERROR("Failed to parse configuration: {}", err.what());
    }
#if defined(MARATHON_IOS_PORT)
    {
        std::error_code tuneEc;
        auto markerPath = GetUserPath() / "ios_hw_tuned_v9";
        if (!std::filesystem::exists(markerPath, tuneEc))
        {
            // One-time v9 upgrade: clean Normal (locked 60 FPS) auto-calibrated preset + UnrestrictedThermal=OFF on launch
            ApplyIOSHardwareDefaults(true);
            Config::Save();
            std::ofstream(markerPath) << "9";
        }
        else
        {
            ApplyIOSHardwareDefaults(false);
            if (Config::PerformanceMode.Value != EPerformanceMode::Advanced)
            {
                ApplyIOSPerformanceModePreset(Config::PerformanceMode.Value, true);
            }
        }
        // Always lock guest simulation to 60 FPS (auto-fixes any saved config.toml with FPS=120 or FPS=30!)
        Config::FPS.Value = 60;
        SyncIOSMetalFXFromConfig();
    }
#endif
}'''
        assert old_cfg_catch in csrc, "Failed to locate Config::Load end in user/config.cpp"
        csrc = csrc.replace(old_cfg_catch, new_cfg_catch, 1)

        old_cfg_dir = '''    if (!std::filesystem::exists(userPath))
        std::filesystem::create_directory(userPath);'''
        new_cfg_dir = '''#if defined(MARATHON_IOS_PORT)
    IOSModConfigSaveScope iosModSaveScope;
#endif
    // MARATHON_IOS_SAFE_CONFIG_DIR: usa create_directories con error_code per evitare eccezioni al primo avvio su LiveContainer
    std::error_code cfgDirEc;
    if (!userPath.empty() && !std::filesystem::exists(userPath, cfgDirEc))
        std::filesystem::create_directories(userPath, cfgDirEc);'''
        assert old_cfg_dir in csrc, "Failed to locate create_directory in user/config.cpp"
        csrc = csrc.replace(old_cfg_dir, new_cfg_dir, 1)

        # Patch Config::GetPreferredControllerIcons(uint32_t in_userId) for per-player multi-device icon styles on iOS
        gpci_sig = "EControllerIcons Config::GetPreferredControllerIcons(uint32_t in_userId)"
        gpci_pos = csrc.find(gpci_sig)
        assert gpci_pos != -1, "Failed to locate GetPreferredControllerIcons in user/config.cpp"
        brace_open = csrc.find("{", gpci_pos)
        assert brace_open != -1, "Failed to locate opening brace of GetPreferredControllerIcons"
        depth = 0
        brace_close = -1
        for idx in range(brace_open, len(csrc)):
            if csrc[idx] == "{":
                depth += 1
            elif csrc[idx] == "}":
                depth -= 1
                if depth == 0:
                    brace_close = idx
                    break
        assert brace_close != -1, "Failed to locate closing brace of GetPreferredControllerIcons"
        orig_gpci_body = csrc[brace_open + 1:brace_close]
        new_gpci_body = '''
#if defined(MARATHON_IOS_PORT)
    const int style = MarathonIOS_GetPlayerControllerStyle(in_userId);
    switch (style)
    {
        case MARATHON_CTRL_STYLE_PS:
            return static_cast<EControllerIcons>(2);
        case MARATHON_CTRL_STYLE_KBM:
            return EControllerIcons::KeyboardMouse;
        case MARATHON_CTRL_STYLE_XBOX:
        case MARATHON_CTRL_STYLE_GENERIC:
        default:
            return EControllerIcons::Xbox;
    }
#else
''' + orig_gpci_body + '''#endif
'''
        csrc = csrc[:brace_open + 1] + new_gpci_body + csrc[brace_close:]

        cfg_p.write_text(csrc, encoding="utf-8")
        print("Patched user/config.cpp: InputDevice + per-player icons + PerformanceMode presets + ThermalScaling.")

ph_p = pathlib.Path(sys.argv[4])
if ph_p.exists():
    ph_src = ph_p.read_text(encoding="utf-8")
    if "MARATHON_IOS_PATH_CACHE_FIX" not in ph_src:
        old_bpc = '''inline void BuildPathCache(const std::string& gamePath) {
    for (const auto& entry : std::filesystem::recursive_directory_iterator(gamePath)) {
        std::string fullPath = entry.path().string();
        std::string key = toLower(fullPath);
        g_pathCache[key] = entry.path();
    }
}'''
        new_bpc = '''// MARATHON_IOS_PATH_CACHE_FIX: non-throwing iterator + lexically_normal() per APFS case-sensitive su iOS
inline void BuildPathCache(const std::string& gamePath) {
    std::error_code ec;
    for (const auto& entry : std::filesystem::recursive_directory_iterator(gamePath, ec)) {
        std::string fullPath = entry.path().lexically_normal().string();
        std::string key = toLower(fullPath);
        g_pathCache[key] = entry.path();
    }
}'''
        assert old_bpc in ph_src, "Failed to locate BuildPathCache in user/paths.h"
        ph_src = ph_src.replace(old_bpc, new_bpc, 1)
        ph_p.write_text(ph_src, encoding="utf-8")
        print("Patched user/paths.h: non-throwing BuildPathCache with lexically_normal().")

fs_p = pathlib.Path(sys.argv[5])
if fs_p.exists():
    fsrc = fs_p.read_text(encoding="utf-8")
    if "MARATHON_IOS_CASE_INSENSITIVE_FS" not in fsrc:
        old_open_fallback = '''    if (!fileStream.is_open()) {
        std::filesystem::path cachedPath = FindInPathCache(filePath.string());
        if (!cachedPath.empty()) {
            fileStream.open(cachedPath, fileOpenMode);
        }
    }'''
        new_open_fallback = '''    // MARATHON_IOS_CASE_INSENSITIVE_FS: aggiorna filePath con cachedPath su APFS case-sensitive (altrimenti XGetFileSizeA fallisce!)
    if (!fileStream.is_open()) {
        std::filesystem::path cachedPath = FindInPathCache(filePath.lexically_normal().string());
        if (!cachedPath.empty()) {
            fileStream.open(cachedPath, fileOpenMode);
            if (fileStream.is_open()) {
                filePath = std::move(cachedPath);
            }
        }
    }'''
        assert old_open_fallback in fsrc, "Failed to locate FindInPathCache fallback in kernel/io/file_system.cpp"
        fsrc = fsrc.replace(old_open_fallback, new_open_fallback, 1)

        old_attrs = '''uint32_t XGetFileAttributesA(const char* lpFileName)
{
    std::filesystem::path filePath = FileSystem::ResolvePath(lpFileName, true);
    if (std::filesystem::is_directory(filePath))
        return FILE_ATTRIBUTE_DIRECTORY;
    else if (std::filesystem::is_regular_file(filePath))
        return FILE_ATTRIBUTE_NORMAL;
    else
        return INVALID_FILE_ATTRIBUTES;
}'''
        new_attrs = '''#if defined(MARATHON_IOS_PORT)
#include <cctype>
#include <cstring>
#include <mutex>
#include <string>
#include <unordered_set>
#include <ios_mod_manager.h>

static std::mutex g_iosVfsMissMutex;
static std::unordered_set<std::string> g_iosVfsMissCache;
static constexpr size_t kMarathonIOSVfsMissCacheCap = 4096;

static bool MarathonIOS_BuildReadOnlyAssetProbeKey(const char* lpFileName, std::string& outKey)
{
    if (!lpFileName || lpFileName[0] == 0)
        return false;
    const size_t len = std::strlen(lpFileName);
    if (len == 0 || len > 256)
        return false;
    outKey.clear();
    outKey.reserve(len);
    for (size_t i = 0; i < len; ++i)
    {
        unsigned char uc = static_cast<unsigned char>(lpFileName[i]);
        char c = (uc == 92) ? '/' : static_cast<char>(std::tolower(uc));
        outKey.push_back(c);
    }
    // Never cache writable/save/config/log/mod paths — strictly read-only game asset probes!
    if (outKey.find("save") != std::string::npos ||
        outKey.find("mlsave") != std::string::npos ||
        outKey.find("config") != std::string::npos ||
        outKey.find(".sav") != std::string::npos ||
        outKey.find(".toml") != std::string::npos ||
        outKey.find(".log") != std::string::npos ||
        outKey.find(".ini") != std::string::npos ||
        outKey.find(".json") != std::string::npos ||
        outKey.find(".tmp") != std::string::npos ||
        outKey.find("cache") != std::string::npos ||
        outKey.find("logs/") != std::string::npos ||
        outKey.find("mods/") != std::string::npos)
    {
        return false;
    }
    return true;
}
#endif

uint32_t XGetFileAttributesA(const char* lpFileName)
{
#if defined(MARATHON_IOS_PORT)
    std::string iosMissKey;
    const bool iosUseMissCache = MarathonIOS_IsModRuntimeActive() &&
                                 MarathonIOS_BuildReadOnlyAssetProbeKey(lpFileName, iosMissKey);
    if (iosUseMissCache)
    {
        std::lock_guard<std::mutex> lk(g_iosVfsMissMutex);
        if (g_iosVfsMissCache.find(iosMissKey) != g_iosVfsMissCache.end())
            return INVALID_FILE_ATTRIBUTES;
    }
#endif
    std::filesystem::path filePath = FileSystem::ResolvePath(lpFileName, true);
    std::error_code ec;
    if (!std::filesystem::exists(filePath, ec))
    {
        std::filesystem::path cachedPath = FindInPathCache(filePath.lexically_normal().string());
        if (!cachedPath.empty())
            filePath = std::move(cachedPath);
    }
    if (std::filesystem::is_directory(filePath, ec))
        return FILE_ATTRIBUTE_DIRECTORY;
    else if (std::filesystem::is_regular_file(filePath, ec))
        return FILE_ATTRIBUTE_NORMAL;
    else
    {
#if defined(MARATHON_IOS_PORT)
        if (iosUseMissCache)
        {
            std::lock_guard<std::mutex> lk(g_iosVfsMissMutex);
            if (g_iosVfsMissCache.size() >= kMarathonIOSVfsMissCacheCap)
                g_iosVfsMissCache.clear();
            g_iosVfsMissCache.insert(std::move(iosMissKey));
        }
#endif
        return INVALID_FILE_ATTRIBUTES;
    }
}'''
        assert old_attrs in fsrc, "Failed to locate XGetFileAttributesA in kernel/io/file_system.cpp"
        fsrc = fsrc.replace(old_attrs, new_attrs, 1)

        # Zero-lag offline-first Google Drive cloud save trigger: mark save file writes and notify on ~FileHandle() AFTER stream.close()!
        old_fh_struct = '''struct FileHandle : KernelObject
{
    std::fstream stream;
    std::filesystem::path path;
};'''
        new_fh_struct = '''#if defined(MARATHON_IOS_PORT)
#include <cctype>
#include <ios_cloud_save.h>
static bool MarathonIOS_IsSaveFilePath(const std::filesystem::path& p)
{
    std::string s = p.generic_string();
    for (char& ch : s)
        ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
    return (s.find("/save/") != std::string::npos ||
            s.find("/mlsave/") != std::string::npos ||
            s.find("sonicnextsavedata") != std::string::npos);
}
#endif

struct FileHandle : KernelObject
{
    std::fstream stream;
    std::filesystem::path path;
#if defined(MARATHON_IOS_PORT)
    bool isSaveWrite = false;
    ~FileHandle() override
    {
        if (stream.is_open())
            stream.close();
        if (isSaveWrite)
            MarathonIOS_CloudSaveNotifyLocalSaveWritten();
    }
#endif
};'''
        assert old_fh_struct in fsrc, "Failed to locate struct FileHandle in kernel/io/file_system.cpp"
        fsrc = fsrc.replace(old_fh_struct, new_fh_struct, 1)

        old_xwrite = '''    hFile->stream.write((const char *)(lpBuffer), nNumberOfBytesToWrite);
    if (hFile->stream.bad())
        return FALSE;'''
        new_xwrite = '''    hFile->stream.write((const char *)(lpBuffer), nNumberOfBytesToWrite);
    if (hFile->stream.bad())
        return FALSE;
#if defined(MARATHON_IOS_PORT)
    if (!hFile->isSaveWrite && nNumberOfBytesToWrite > 0 && MarathonIOS_IsSaveFilePath(hFile->path))
        hFile->isSaveWrite = true;
#endif'''
        assert old_xwrite in fsrc, "Failed to locate XWriteFile body in kernel/io/file_system.cpp"
        fsrc = fsrc.replace(old_xwrite, new_xwrite, 1)

        fs_p.write_text(fsrc, encoding="utf-8")
        print("Patched kernel/io/file_system.cpp: case-insensitive APFS filePath update + non-throwing XGetFileAttributesA + Mod VFS miss cache + zero-lag CloudSave write hook.")

# 6b. kernel/xboxkrnl.cpp (or legacy kernel/imports.cpp): FIX CRITICO DEADLOCK CASUALE SU ARM64 (compare_exchange_weak spurious failure -> wait(true) / wait(0) infinito!)
imp_p = pathlib.Path(sys.argv[6])
if not imp_p.exists():
    imp_p = imp_p.parent / "imports.cpp"
if imp_p.exists():
    isrc = imp_p.read_text(encoding="utf-8")
    if "MARATHON_IOS_ARM64_CAS_FIX" not in isrc:
        old_ev_wait = '''        else if (timeout == INFINITE)
        {
            if (manualReset)
            {
                signaled.wait(false);
            }
            else
            {
                while (true)
                {
                    bool expected = true;
                    if (signaled.compare_exchange_weak(expected, false))
                        break;

                    signaled.wait(expected);
                }
            }
        }
        else
        {
            assert(false && "Unhandled timeout value.");
        }'''
        new_ev_wait = '''        // MARATHON_IOS_ARM64_CAS_FIX: su ARM64 LL/SC compare_exchange_weak può fallire spuriamente lasciando expected==true -> signaled.wait(true) freeza per sempre!
        else if (timeout == INFINITE)
        {
            if (manualReset)
            {
                while (!signaled.load())
                    signaled.wait(false);
            }
            else
            {
                while (true)
                {
                    bool expected = true;
                    if (signaled.compare_exchange_strong(expected, false))
                        break;

                    if (!expected)
                        signaled.wait(false);
                }
            }
        }
        else
        {
            auto deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(timeout);
            while (true)
            {
                if (manualReset)
                {
                    if (signaled.load())
                        return STATUS_SUCCESS;
                }
                else
                {
                    bool expected = true;
                    if (signaled.compare_exchange_strong(expected, false))
                        return STATUS_SUCCESS;
                }
                if (std::chrono::steady_clock::now() >= deadline)
                    return STATUS_TIMEOUT;
                std::this_thread::sleep_for(std::chrono::milliseconds(1));
            }
        }'''
        assert old_ev_wait in isrc, "Failed to locate Event::Wait in kernel/imports.cpp"
        isrc = isrc.replace(old_ev_wait, new_ev_wait, 1)

        old_sem_wait = '''        if (timeout == 0)
        {
            uint32_t currentCount = count.load();
            if (currentCount != 0)
            {
                if (count.compare_exchange_weak(currentCount, currentCount - 1))
                    return STATUS_SUCCESS;
            }

            return STATUS_TIMEOUT;
        }
        else if (timeout == INFINITE)
        {
            uint32_t currentCount;
            while (true)
            {
                currentCount = count.load();
                if (currentCount != 0)
                {
                    if (count.compare_exchange_weak(currentCount, currentCount - 1))
                        return STATUS_SUCCESS;
                }
                else
                {
                    count.wait(0);
                }
            }

            return STATUS_SUCCESS;
        }
        else
        {
            assert(false && "Unhandled timeout value.");
            return STATUS_TIMEOUT;
        }'''
        new_sem_wait = '''        if (timeout == 0)
        {
            uint32_t currentCount = count.load();
            while (currentCount != 0)
            {
                if (count.compare_exchange_strong(currentCount, currentCount - 1))
                    return STATUS_SUCCESS;
            }

            return STATUS_TIMEOUT;
        }
        else if (timeout == INFINITE)
        {
            uint32_t currentCount;
            while (true)
            {
                currentCount = count.load();
                if (currentCount != 0)
                {
                    if (count.compare_exchange_strong(currentCount, currentCount - 1))
                        return STATUS_SUCCESS;
                }
                else
                {
                    count.wait(0);
                }
            }

            return STATUS_SUCCESS;
        }
        else
        {
            auto deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(timeout);
            while (true)
            {
                uint32_t currentCount = count.load();
                if (currentCount != 0)
                {
                    if (count.compare_exchange_strong(currentCount, currentCount - 1))
                        return STATUS_SUCCESS;
                    continue;
                }
                if (std::chrono::steady_clock::now() >= deadline)
                    return STATUS_TIMEOUT;
                std::this_thread::sleep_for(std::chrono::milliseconds(1));
            }
        }'''
        assert old_sem_wait in isrc, "Failed to locate Semaphore::Wait in kernel/imports.cpp"
        isrc = isrc.replace(old_sem_wait, new_sem_wait, 1)

        old_enter_cs_variants = [
'''    while (true)
    {
        be<uint32_t> previousOwner = 0;

        if (owningThread.compare_exchange_weak(previousOwner, thisThread) || previousOwner == thisThread)
        {
            cs->RecursionCount = cs->RecursionCount.get() + 1;
            return;
        }

        owningThread.wait(previousOwner);
    }''',
'''    while (true) 
    {
        be<uint32_t> previousOwner = 0;

        if (owningThread.compare_exchange_weak(previousOwner, thisThread) || previousOwner == thisThread)
        {
            cs->RecursionCount = cs->RecursionCount.get() + 1;
            return;
        }

        owningThread.wait(previousOwner);
    }''',
        ]
        new_enter_cs = '''    while (true)
    {
        be<uint32_t> previousOwner = 0;

        if (owningThread.compare_exchange_strong(previousOwner, thisThread) || previousOwner == thisThread)
        {
            cs->RecursionCount = cs->RecursionCount.get() + 1;
            return;
        }

        if (previousOwner != 0)
            owningThread.wait(previousOwner);
    }'''
        matched_enter_cs = next((v for v in old_enter_cs_variants if v in isrc), None)
        assert matched_enter_cs is not None, "Failed to locate RtlEnterCriticalSection in kernel/imports.cpp"
        isrc = isrc.replace(matched_enter_cs, new_enter_cs, 1)

        old_try_cs = "    if (owningThread.compare_exchange_weak(previousOwner, thisThread) || previousOwner == thisThread)"
        new_try_cs = "    if (owningThread.compare_exchange_strong(previousOwner, thisThread) || previousOwner == thisThread)"
        assert old_try_cs in isrc, "Failed to locate RtlTryEnterCriticalSection in kernel/imports.cpp"
        isrc = isrc.replace(old_try_cs, new_try_cs, 1)

        isrc = isrc.replace(
            "if (spinLockRef.compare_exchange_weak(expected, g_ppcContext->r13.u32))",
            "if (spinLockRef.compare_exchange_strong(expected, g_ppcContext->r13.u32))"
        )
        isrc = isrc.replace(
            "if (spinLockRef.compare_exchange_weak(expected, thisThread))",
            "if (spinLockRef.compare_exchange_strong(expected, thisThread))"
        )
        imp_p.write_text(isrc, encoding="utf-8")
        print(f"Patched kernel/{imp_p.name}: fixed ARM64 compare_exchange_weak spurious-failure deadlocks in Event::Wait, Semaphore::Wait, RtlEnterCriticalSection.")

# 6c. app.cpp: Heartbeat Freeze Watchdog + rilevamento dinamico personaggio Sonic / Shadow / Silver per il tema del controller
app_p = pathlib.Path(sys.argv[7])
if app_p.exists():
    asrc = app_p.read_text(encoding="utf-8")
    if "MARATHON_IOS_CHARACTER_THEME" not in asrc:
        assert '#include "app.h"' in asrc, "Failed to locate #include \\"app.h\\" in app.cpp"
        asrc = asrc.replace(
            '#include "app.h"',
            '#include "app.h"\\n'
            '#if defined(MARATHON_IOS_PORT)\\n'
            '#define MARATHON_IOS_CHARACTER_THEME 1\\n'
            '#include <algorithm>\\n'
            '#include <atomic>\\n'
            '#include <cmath>\\n'
            '#include <cstdio>\\n'
            '#include <string_view>\\n'
            '#include <unordered_map>\\n'
            '#include <ios_virtual_controller.h>\\n'
            '#include <ios_p2_server.h>\\n'
            '#include <ios_mod_manager.h>\\n'
            '#include <ios_lossless_scaler.h>\\n'
            '#include <ui/options_menu.h>\\n'
            'extern "C" bool MarathonIOS_EnforceMultiplayerEco(bool active);\\n'
            'extern "C" bool MarathonIOS_SyncModRuntimeVideoOverrides(void);\\n'
            '#endif',
            1
        )
        old_app_upd = '''void App::Update(double in_deltaTime)
{
    if (HostThread::GetCurrentID() == g_mainThreadId)
    {
        SDL_PumpEvents();
        SDL_FlushEvents(SDL_EVENT_FIRST, SDL_EVENT_LAST);

        GameWindow::Update();
    }'''
        new_app_upd = '''void App::Update(double in_deltaTime)
{
#if defined(MARATHON_IOS_PORT)
    MarathonIOS_Heartbeat("App::Update");
    {
        // Mandatory Eco 60 FPS lock whenever Local 2P Multiplayer is paired (prevents overheating)
        // + full-widescreen coframebuffer0/1 resize sync when Dedicated 2P activates/deactivates
        // + bidirectional sync of live P2 browser Video Quality selector back to System Settings
        static bool s_iosP2EcoApplied = false;
        static double s_iosP2DisconnectSec = 0.0;
        static bool s_iosLastCoFboFull = false;
        const bool p2Connected = MarathonIOS_P2IsConnected();
        if (p2Connected)
        {
            s_iosP2DisconnectSec = 0.0;
            if (!s_iosP2EcoApplied)
            {
                s_iosP2EcoApplied = true;
                if (MarathonIOS_EnforceMultiplayerEco(true))
                {
                    Video::s_needsResize = true;
                    if (!MarathonIOS_IsTVModeActive())
                        MarathonIOS_RequestSwapChainResync();
                }
            }
        }
        else if (s_iosP2EcoApplied)
        {
            s_iosP2DisconnectSec += std::clamp(in_deltaTime, 0.0, 0.25);
            if (s_iosP2DisconnectSec >= 1.5)
            {
                s_iosP2EcoApplied = false;
                s_iosP2DisconnectSec = 0.0;
                if (MarathonIOS_EnforceMultiplayerEco(false))
                {
                    Video::s_needsResize = true;
                    if (!MarathonIOS_IsTVModeActive())
                        MarathonIOS_RequestSwapChainResync();
                }
            }
        }
        const bool wantCoFboFull = !MarathonIOS_P2IsTVModeLocked() &&
                                   MarathonIOS_P2GetDedicatedScreenEnabled() &&
                                   p2Connected;
        if (wantCoFboFull != s_iosLastCoFboFull)
        {
            s_iosLastCoFboFull = wantCoFboFull;
            Video::s_needsResize = true;
        }
        if (p2Connected)
        {
            const int liveQual = MarathonIOS_P2GetVideoQuality();
            if (liveQual >= 0 && liveQual <= 2 &&
                static_cast<int>(Config::MultiplayerVideoQuality.Value) != liveQual)
            {
                Config::MultiplayerVideoQuality.Value = static_cast<EMultiplayerVideoQuality>(liveQual);
            }
        }
        else if (MarathonIOS_IsModRuntimeActive())
        {
            // Build 2 (ZERO-FLASH): ONLY resize CAMetalLayer.drawableSize / swapchain during App::s_isLoading == true!
            if (MarathonIOS_SyncModLoadingOutScale(App::s_isLoading))
            {
                Video::s_needsResize = true;
                if (!MarathonIOS_IsTVModeActive())
                    MarathonIOS_RequestSwapChainResync();
            }
            // Mid-gameplay internal ResolutionScale shifts NEVER call MarathonIOS_RequestSwapChainResync()!
            if (MarathonIOS_SyncModRuntimeVideoOverrides())
            {
                Video::s_needsResize = true;
            }
        }
    }
#endif
    if (HostThread::GetCurrentID() == g_mainThreadId)
    {
        SDL_PumpEvents();
        SDL_FlushEvents(SDL_EVENT_FIRST, SDL_EVENT_LAST);
#if defined(MARATHON_IOS_PORT)
        if (MarathonIOS_IsAppSuspended())
        {
            MarathonIOS_WaitUntilActive();
            SDL_PumpEvents();
            SDL_FlushEvents(SDL_EVENT_FIRST, SDL_EVENT_LAST);
        }
#endif

        GameWindow::Update();
    }'''
        assert old_app_upd in asrc, "Failed to locate App::Update in app.cpp"
        asrc = asrc.replace(old_app_upd, new_app_upd, 1)

        old_dt_fix = '''    App::s_deltaTime = ctx.f1.f64;'''
        new_dt_fix = '''#if defined(MARATHON_IOS_PORT)
    if (ctx.f1.f64 > 0.1 || ctx.f1.f64 < 0.0)
        ctx.f1.f64 = 1.0 / static_cast<double>(Config::FPS.Value > 0 ? Config::FPS.Value : 60);
#endif
    App::s_deltaTime = ctx.f1.f64;'''
        assert old_dt_fix in asrc, "Failed to locate App::s_deltaTime assignment in app.cpp"
        asrc = asrc.replace(old_dt_fix, new_dt_fix, 1)

        old_doc_upd = '''// Sonicteam::DocMarathonState::Update
PPC_FUNC_IMPL(__imp__sub_825EA610);'''
        new_doc_upd = '''#if defined(MARATHON_IOS_PORT)
static std::atomic<PPCFunc*> g_iosOrigCameraSetAspectRatio{nullptr};
static std::atomic<PPCFunc*> g_iosOrigCameraUpdate{nullptr};
static std::atomic<bool> g_iosCameraHooksInstalled{false};

static bool IsIOSMainGameplayCamera(const Sonicteam::SoX::Scenery::CameraImp* pCam)
{
    if (!pCam || !g_memory.IsInMemoryRange(pCam))
        return false;
    if (pCam->m_Name.empty())
        return false;
    const std::string_view n(pCam->m_Name.c_str());
    if (n == "Main" || n == "MainCamera")
        return true;
    if (n.find("Shadow") != std::string_view::npos || n.find("shadow") != std::string_view::npos ||
        n.find("CSM") != std::string_view::npos || n.find("csm") != std::string_view::npos ||
        n.find("Rader") != std::string_view::npos || n.find("Radar") != std::string_view::npos ||
        n.find("Reflect") != std::string_view::npos || n.find("reflect") != std::string_view::npos ||
        n.find("Light") != std::string_view::npos || n.find("light") != std::string_view::npos)
        return false;
    return false;
}

static bool IsIOSPerspectiveProjMatrix(const Sonicteam::SoX::Math::Matrix4x4& mat, float& outAspect)
{
    const float m00 = mat.M[0][0].get();
    const float m11 = mat.M[1][1].get();
    const float a00 = std::fabs(m00);
    const float a11 = std::fabs(m11);
    if (a00 < 0.1f || a00 > 20.0f || a11 < 0.1f || a11 > 20.0f)
        return false;
    if (std::fabs(mat.M[0][1].get()) > 1e-3f || std::fabs(mat.M[1][0].get()) > 1e-3f ||
        std::fabs(mat.M[0][2].get()) > 1e-3f || std::fabs(mat.M[1][2].get()) > 1e-3f ||
        std::fabs(mat.M[0][3].get()) > 1e-3f || std::fabs(mat.M[1][3].get()) > 1e-3f ||
        std::fabs(mat.M[3][3].get()) > 1e-3f)
        return false;
    if (std::fabs(mat.M[2][3].get()) < 0.5f && std::fabs(mat.M[3][2].get()) < 0.5f)
        return false;
    outAspect = a11 / a00;
    return (outAspect > 0.25f && outAspect < 8.0f);
}

static void MultiplyIOSMat4(const Sonicteam::SoX::Math::Matrix4x4& a,
                            const Sonicteam::SoX::Math::Matrix4x4& b,
                            float out[4][4])
{
    for (int r = 0; r < 4; ++r)
    {
        for (int c = 0; c < 4; ++c)
        {
            float sum = 0.0f;
            for (int k = 0; k < 4; ++k)
                sum += a.M[r][k].get() * b.M[k][c].get();
            out[r][c] = sum;
        }
    }
}

static void WriteIOSMat4(Sonicteam::SoX::Math::Matrix4x4& dst, const float src[4][4])
{
    for (int r = 0; r < 4; ++r)
        for (int c = 0; c < 4; ++c)
            dst.M[r][c] = src[r][c];
}

static bool IsIOSMultiplayerStageActive()
{
    if (App::s_isLoading || App::s_isPaused || Video::s_viewportWidth == 0 || Video::s_viewportHeight == 0)
        return false;
    const auto pApp = App::s_pApp;
    const auto pGame = pApp ? pApp->GetGame() : nullptr;
    return pGame != nullptr && pGame->m_State == Sonicteam::GameImp::GameState_Stage && pGame->m_Screens.size() >= 2;
}

// In-flight virtual hook on CameraImp::SetAspectRatio(this, Vector2* pAspectRatio):
// Zero PPC stack calls, zero crash risk — intercepts every gameplay camera aspect update BEFORE rendering!
static void IOSHook_CameraSetAspectRatio(PPCContext& ctx, uint8_t* base)
{
    PPCFunc* origFn = g_iosOrigCameraSetAspectRatio.load(std::memory_order_acquire);
    if (!origFn)
        return;

    const int activeSplit = MarathonIOS_P2GetActiveSplitLayout();
    if (activeSplit == MARATHON_P2_SPLIT_NONE || !IsIOSMultiplayerStageActive() ||
        ctx.r3.u32 == 0 || ctx.r3.u32 >= PPC_MEMORY_SIZE ||
        ctx.r4.u32 == 0 || ctx.r4.u32 >= PPC_MEMORY_SIZE)
    {
        origFn(ctx, base);
        return;
    }

    auto* pCam = reinterpret_cast<Sonicteam::SoX::Scenery::CameraImp*>(base + ctx.r3.u32);
    auto* pVec = reinterpret_cast<Sonicteam::SoX::Math::Vector2*>(base + ctx.r4.u32);
    if (!IsIOSMainGameplayCamera(pCam))
    {
        origFn(ctx, base);
        return;
    }

    const float inX = pVec->X.get();
    const float inY = pVec->Y.get();
    const float screenAspect = static_cast<float>(Video::s_viewportWidth) / static_cast<float>(Video::s_viewportHeight);
    bool patched = false;
    if (inX > 0.001f && inY > 0.001f)
    {
        const float inRatio = inX / inY;
        if (activeSplit == MARATHON_P2_SPLIT_VERTICAL && inRatio < screenAspect * 0.78f)
        {
            pVec->X = inY * screenAspect;
            patched = true;
        }
        else if (activeSplit == MARATHON_P2_SPLIT_HORIZONTAL && inRatio > screenAspect * 1.30f)
        {
            pVec->Y = inX / screenAspect;
            patched = true;
        }
    }

    origFn(ctx, base);

    if (patched)
    {
        pVec->X = inX;
        pVec->Y = inY;
    }
}

// In-flight virtual hook on CameraImp::Update(out40, this):
// Guarantees 3D projection matrices for both P1 & P2 Main cameras match full widescreen screenAspect
// in Dedicated Fullscreen 2P (with automatic double-scale protection and zero PPC stack calls!).
static void IOSHook_CameraUpdate(PPCContext& ctx, uint8_t* base)
{
    PPCFunc* origFn = g_iosOrigCameraUpdate.load(std::memory_order_acquire);
    if (!origFn)
        return;

    static thread_local bool t_inCamUpdate = false;
    if (t_inCamUpdate || ctx.r4.u32 == 0 || ctx.r4.u32 >= PPC_MEMORY_SIZE)
    {
        origFn(ctx, base);
        return;
    }

    auto* pCam = reinterpret_cast<Sonicteam::SoX::Scenery::CameraImp*>(base + ctx.r4.u32);
    if (!IsIOSMainGameplayCamera(pCam) || !IsIOSMultiplayerStageActive())
    {
        origFn(ctx, base);
        return;
    }

    t_inCamUpdate = true;
    struct SavedOrigAspect { float x; float y; bool modified; };
    static std::unordered_map<const void*, SavedOrigAspect> s_savedCam;
    static uint32_t s_logCount = 0;

    const int activeSplit = MarathonIOS_P2GetActiveSplitLayout();
    const float screenAspect = static_cast<float>(Video::s_viewportWidth) / static_cast<float>(Video::s_viewportHeight);
    const float curX = pCam->m_AspectRatio.X.get();
    const float curY = pCam->m_AspectRatio.Y.get();
    if (curX > 0.001f && curY > 0.001f)
    {
        auto it = s_savedCam.find(pCam);
        if (it == s_savedCam.end())
        {
            it = s_savedCam.emplace(pCam, SavedOrigAspect{ curX, curY, false }).first;
        }
        const float curRatio = curX / curY;
        if (activeSplit == MARATHON_P2_SPLIT_VERTICAL)
        {
            if (curRatio < screenAspect * 0.78f)
            {
                pCam->m_AspectRatio.X = curY * screenAspect;
                it->second.modified = true;
            }
        }
        else if (activeSplit == MARATHON_P2_SPLIT_HORIZONTAL)
        {
            if (curRatio > screenAspect * 1.30f)
            {
                pCam->m_AspectRatio.Y = curX / screenAspect;
                it->second.modified = true;
            }
        }
        else if (it->second.modified)
        {
            pCam->m_AspectRatio.X = it->second.x;
            pCam->m_AspectRatio.Y = it->second.y;
            it->second.modified = false;
        }
    }

    const auto savedR3 = ctx.r3;
    const auto savedR4 = ctx.r4;
    origFn(ctx, base);

    if (activeSplit == MARATHON_P2_SPLIT_VERTICAL || activeSplit == MARATHON_P2_SPLIT_HORIZONTAL)
    {
        auto checkAndFixProj = [&](Sonicteam::SoX::Math::Matrix4x4& projMat,
                                   Sonicteam::SoX::Math::Matrix4x4* pViewProjMat,
                                   const char* tag) -> float
        {
            float projAspect = 0.0f;
            if (!IsIOSPerspectiveProjMatrix(projMat, projAspect))
                return 0.0f;

            const bool needWiden = (activeSplit == MARATHON_P2_SPLIT_VERTICAL && projAspect < screenAspect * 0.78f);
            const bool needTaller = (activeSplit == MARATHON_P2_SPLIT_HORIZONTAL && projAspect > screenAspect * 1.30f);
            if (!needWiden && !needTaller)
                return projAspect;

            // Step 1: Ask CameraImp::Update to rebuild natively using compensated m_AspectRatio once
            const float ratioFix = std::clamp(screenAspect / projAspect, 0.40f, 2.50f);
            const float prevX = pCam->m_AspectRatio.X.get();
            const float prevY = pCam->m_AspectRatio.Y.get();
            if (prevX > 0.001f && prevY > 0.001f)
            {
                if (needWiden)
                    pCam->m_AspectRatio.X = prevX * ratioFix;
                else
                    pCam->m_AspectRatio.Y = prevY / ratioFix;

                ctx.r3 = savedR3;
                ctx.r4 = savedR4;
                origFn(ctx, base);
            }

            // Step 2: If CameraImp::Update ignored m_AspectRatio, directly fix projMat[0][0] (or [1][1]) + ViewProj!
            float afterAspect = 0.0f;
            if (IsIOSPerspectiveProjMatrix(projMat, afterAspect))
            {
                const bool stillWrong =
                    (needWiden && afterAspect < screenAspect * 0.78f) ||
                    (needTaller && afterAspect > screenAspect * 1.30f);
                if (stillWrong)
                {
                    if (prevX > 0.001f && prevY > 0.001f)
                    {
                        pCam->m_AspectRatio.X = prevX;
                        pCam->m_AspectRatio.Y = prevY;
                    }
                    if (needWiden)
                    {
                        const float xMul = afterAspect / screenAspect; // ~0.5f -> doubles horizontal FOV to full widescreen
                        projMat.M[0][0] = projMat.M[0][0].get() * xMul;
                        if (pViewProjMat != nullptr)
                        {
                            // Recompute View*Proj cleanly using plain float[4][4] (avoids Matrix4x4 non-const copy ctor)
                            const float vp00 = pViewProjMat->M[0][0].get();
                            float rowVP[4][4], colVP[4][4];
                            MultiplyIOSMat4(pCam->m_ViewMatrix, projMat, rowVP);
                            MultiplyIOSMat4(projMat, pCam->m_ViewMatrix, colVP);
                            const float errRow = std::fabs(rowVP[0][0] - vp00 * xMul);
                            const float errCol = std::fabs(colVP[0][0] - vp00 * xMul);
                            WriteIOSMat4(*pViewProjMat, (errRow <= errCol) ? rowVP : colVP);
                        }
                    }
                    else
                    {
                        const float yMul = screenAspect / afterAspect; // ~0.5f -> doubles vertical FOV
                        projMat.M[1][1] = projMat.M[1][1].get() * yMul;
                        if (pViewProjMat != nullptr)
                        {
                            const float vp11 = pViewProjMat->M[1][1].get();
                            float rowVP[4][4], colVP[4][4];
                            MultiplyIOSMat4(pCam->m_ViewMatrix, projMat, rowVP);
                            MultiplyIOSMat4(projMat, pCam->m_ViewMatrix, colVP);
                            const float errRow = std::fabs(rowVP[1][1] - vp11 * yMul);
                            const float errCol = std::fabs(colVP[1][1] - vp11 * yMul);
                            WriteIOSMat4(*pViewProjMat, (errRow <= errCol) ? rowVP : colVP);
                        }
                    }
                    IsIOSPerspectiveProjMatrix(projMat, afterAspect);
                }
                if (s_logCount < 4)
                {
                    ++s_logCount;
                    char logBuf[224];
                    std::snprintf(logBuf, sizeof(logBuf),
                                  "Dedicated 2P %s '%s': m_Aspect=(%.3f,%.3f) projAspect %.3f -> %.3f (screen=%.3f, split=%d)",
                                  tag, pCam->m_Name.c_str(),
                                  pCam->m_AspectRatio.X.get(), pCam->m_AspectRatio.Y.get(),
                                  projAspect, afterAspect, screenAspect, activeSplit);
                    MarathonIOS_LogLine("P2_CAM", logBuf);
                }
                return afterAspect;
            }
            return projAspect;
        };

        const float a90 = checkAndFixProj(pCam->m_Field90, &pCam->m_FieldD0, "m_Field90");
        const float a30 = checkAndFixProj(pCam->m_FrameObserver.m_Field30, nullptr, "obs_Field30");
        const float a70 = checkAndFixProj(pCam->m_FrameObserver.m_Field70, nullptr, "obs_Field70");
        if (auto* pTransforms = pCam->m_FrameObserver.m_pTransforms.get();
            pTransforms != nullptr && g_memory.IsInMemoryRange(pTransforms))
        {
            auto* tBytes = reinterpret_cast<uint8_t*>(pTransforms);
            for (size_t off = 0x10; off + sizeof(Sonicteam::SoX::Math::Matrix4x4) <= sizeof(Sonicteam::SoX::Graphics::Transforms); off += 0x10)
            {
                auto& candMat = *reinterpret_cast<Sonicteam::SoX::Math::Matrix4x4*>(tBytes + off);
                float candAspect = 0.0f;
                if (IsIOSPerspectiveProjMatrix(candMat, candAspect))
                    checkAndFixProj(candMat, nullptr, "transforms");
            }
        }
        if (s_logCount < 2)
        {
            ++s_logCount;
            char logBuf[224];
            std::snprintf(logBuf, sizeof(logBuf),
                          "Dedicated 2P CamUpdate '%s': m_Aspect=(%.3f,%.3f) m90=%.3f f30=%.3f f70=%.3f screen=%.3f split=%d",
                          pCam->m_Name.c_str(),
                          pCam->m_AspectRatio.X.get(), pCam->m_AspectRatio.Y.get(),
                          a90, a30, a70, screenAspect, activeSplit);
            MarathonIOS_LogLine("P2_CAM", logBuf);
        }
    }

    t_inCamUpdate = false;
}

static void InstallIOSDedicated2PCameraHooks(Sonicteam::DocMarathonState* pDoc)
{
    if (g_iosCameraHooksInstalled.load(std::memory_order_acquire) || !pDoc || App::s_isLoading)
        return;

    const auto pGameMode = pDoc->GetDocMode<Sonicteam::GameMode>("GameMode");
    const auto pGame = pGameMode ? pGameMode->GetGame() : nullptr;
    if (!pGame || pGame->m_State != Sonicteam::GameImp::GameState_Stage || pGame->m_Screens.empty())
        return;

    Sonicteam::SoX::Scenery::CameraImp* pCam = pGame->GetCamera("Main", 0);
    if (!pCam || !g_memory.IsInMemoryRange(pCam))
        return;

    const auto* pVft = pCam->m_pVftable.get();
    if (!pVft || !g_memory.IsInMemoryRange(pVft))
        return;

    const uint32_t fpSetAspect = pVft->fpSetAspectRatio.get();
    const uint32_t fpUpdate = pVft->fpUpdate.get();

    if (fpSetAspect != 0 && fpSetAspect < PPC_MEMORY_SIZE)
    {
        if (PPCFunc* orig = g_memory.FindFunction(fpSetAspect); orig != nullptr && orig != &IOSHook_CameraSetAspectRatio)
        {
            g_iosOrigCameraSetAspectRatio.store(orig, std::memory_order_release);
            g_memory.InsertFunction(fpSetAspect, &IOSHook_CameraSetAspectRatio);
        }
    }
    if (fpUpdate != 0 && fpUpdate < PPC_MEMORY_SIZE)
    {
        if (PPCFunc* orig = g_memory.FindFunction(fpUpdate); orig != nullptr && orig != &IOSHook_CameraUpdate)
        {
            g_iosOrigCameraUpdate.store(orig, std::memory_order_release);
            g_memory.InsertFunction(fpUpdate, &IOSHook_CameraUpdate);
        }
    }

    g_iosCameraHooksInstalled.store(true, std::memory_order_release);
    char logBuf[160];
    std::snprintf(logBuf, sizeof(logBuf),
                  "Installed in-flight CameraImp hooks: fpSetAspect=0x%08X fpUpdate=0x%08X",
                  fpSetAspect, fpUpdate);
    MarathonIOS_LogLine("P2_CAM", logBuf);
}

// Step E3 + F2/F3: Universal Dynamic Mod Draw-Distance & Shadow Camera Culling Hook (strictly Mod-only; Vanilla 100% untouched!).
// Executes on the Guest PPC CPU thread inside PPC_FUNC(sub_825EA610) (Sonicteam::DocMarathonState::Update)
// where *GetPPCContext() is live and valid, right BEFORE __imp__sub_825EA610 runs FrustumCullingTask.
// NOTE: Pinned upstream commit 048de7b names GameImp's outer camera vector list \`m_Screens\` (offset 0x11D8; renamed \`m_vvspCameras\` later).
struct IOSModCamTrackEntry
{
    uintptr_t camPtr = 0;
    float origFar = 0.0f;
    float lastAppliedFar = 0.0f;
    bool isShadow = false;
    bool hasApplied = false;
};

static bool IOSModCamNameContainsCI(std::string_view haystack, std::string_view needle)
{
    if (needle.empty() || haystack.size() < needle.size())
        return false;
    auto toLowerAscii = [](unsigned char c) -> unsigned char {
        return (c >= 'A' && c <= 'Z') ? static_cast<unsigned char>(c + ('a' - 'A')) : c;
    };
    for (size_t i = 0; i + needle.size() <= haystack.size(); ++i)
    {
        bool match = true;
        for (size_t j = 0; j < needle.size(); ++j)
        {
            if (toLowerAscii(static_cast<unsigned char>(haystack[i + j])) !=
                toLowerAscii(static_cast<unsigned char>(needle[j])))
            {
                match = false;
                break;
            }
        }
        if (match)
            return true;
    }
    return false;
}

static bool IOSModCamNameStartsWithCI(std::string_view haystack, std::string_view prefix)
{
    if (prefix.empty() || haystack.size() < prefix.size())
        return false;
    auto toLowerAscii = [](unsigned char c) -> unsigned char {
        return (c >= 'A' && c <= 'Z') ? static_cast<unsigned char>(c + ('a' - 'A')) : c;
    };
    for (size_t i = 0; i < prefix.size(); ++i)
    {
        if (toLowerAscii(static_cast<unsigned char>(haystack[i])) !=
            toLowerAscii(static_cast<unsigned char>(prefix[i])))
            return false;
    }
    return true;
}

static bool IsIOSModShadowCameraName(std::string_view name)
{
    return IOSModCamNameStartsWithCI(name, "light") ||
           IOSModCamNameContainsCI(name, "shadow");
}

static bool IsIOSModReflectionCameraName(std::string_view name)
{
    return IOSModCamNameContainsCI(name, "reflect");
}

static bool IsIOSModExcludedCameraName(std::string_view name)
{
    // Skybox (MainSky, ReflectionSky), UI/HUD, menus, and cutscenes remain strictly EXEMPT.
    return IOSModCamNameContainsCI(name, "sky") ||
           IOSModCamNameContainsCI(name, "bg") ||
           IOSModCamNameContainsCI(name, "hud") ||
           IOSModCamNameContainsCI(name, "ui") ||
           IOSModCamNameContainsCI(name, "2d") ||
           IOSModCamNameContainsCI(name, "menu") ||
           IOSModCamNameContainsCI(name, "movie") ||
           IOSModCamNameContainsCI(name, "event") ||
           IOSModCamNameContainsCI(name, "demo");
}

static void ApplyIOSModDynamicDrawDistance(Sonicteam::DocMarathonState* pDoc)
{
    if (!MarathonIOS_IsModRuntimeActive())
        return;

    static IOSModCamTrackEntry s_modCamTracker[32]{};
    static uint32_t s_modCamTrackerCount = 0u;
    static uint32_t s_modCamDiscoveredCount = 0u;
    static uint32_t s_modCamDiscoveryUpdates = 0u;
    static uint32_t s_modCamOverwriteCount = 0u;

    const auto pGameMode = pDoc ? pDoc->GetDocMode<Sonicteam::GameMode>("GameMode") : nullptr;
    const auto pGame = pGameMode ? pGameMode->GetGame() : nullptr;
    const bool inActiveStage = (pGame != nullptr) &&
                               (pGame->m_State == Sonicteam::GameImp::GameState_Stage) &&
                               !App::s_isLoading &&
                               !pGame->m_Screens.empty() &&
                               g_memory.IsInMemoryRange(pGame->m_Screens.data());
    if (!inActiveStage)
    {
        s_modCamTrackerCount = 0u;
        s_modCamDiscoveredCount = 0u;
        s_modCamDiscoveryUpdates = 0u;
        s_modCamOverwriteCount = 0u;
        MarathonIOS_SetModActiveGamePtr(nullptr);
        MarathonIOS_ReportModCameraFarState(0.0f, 0.0f, 0u, 0u);
        MarathonIOS_SetModCameraDiscoverySummary("");
        return;
    }

    MarathonIOS_SetModActiveGamePtr(pGame);

    const bool activeGameplay = MarathonIOS_IsModActiveGameplay();
    const float farCap = MarathonIOS_GetModDynamicFarDistanceCap();
    const int effectiveModTier = activeGameplay ? MarathonIOS_GetModPerfTier() : 0;
    const size_t outerCount = std::min<size_t>(pGame->m_Screens.size(), 32u);

    bool hasPrimaryReport = false;
    bool primaryIsMain = false;
    float reportAppliedFar = 0.0f;
    float reportOrigFar = 0.0f;
    uint32_t shadowClampedCount = 0u;
    uint32_t validCamTotal = 0u;

    // First count valid cameras across all outer lists so late-spawned shadow cameras trigger a clean discovery update (max 4 per stage)
    for (size_t v = 0; v < outerCount; ++v)
    {
        const auto& camVec = pGame->m_Screens[v];
        if (camVec.empty() || !g_memory.IsInMemoryRange(camVec.data()))
            continue;
        const size_t camCount = std::min<size_t>(camVec.size(), 64u);
        for (size_t camIdx = 0; camIdx < camCount; ++camIdx)
        {
            auto* pBaseCam = camVec[camIdx].get();
            if (pBaseCam && g_memory.IsInMemoryRange(pBaseCam))
                ++validCamTotal;
        }
    }

    const bool shouldRefreshDiscovery =
        (validCamTotal > 0u) &&
        (s_modCamDiscoveryUpdates < 4u) &&
        (s_modCamDiscoveryUpdates == 0u || validCamTotal != s_modCamDiscoveredCount);

    char summaryBuf[384] = {};
    size_t summaryLen = 0u;

    for (size_t v = 0; v < outerCount; ++v)
    {
        const auto& camVec = pGame->m_Screens[v];
        if (camVec.empty() || !g_memory.IsInMemoryRange(camVec.data()))
            continue;
        const size_t camCount = std::min<size_t>(camVec.size(), 64u);
        for (size_t camIdx = 0; camIdx < camCount; ++camIdx)
        {
            auto* pBaseCam = camVec[camIdx].get();
            if (!pBaseCam || !g_memory.IsInMemoryRange(pBaseCam))
                continue;
            auto* pCam = reinterpret_cast<Sonicteam::SoX::Scenery::CameraImp*>(pBaseCam);
            const auto* pVft = pCam->m_pVftable.get();
            if (!pVft || !g_memory.IsInMemoryRange(pVft))
                continue;
            const uint32_t fpSetFar = pVft->fpSetFar.get();
            if (fpSetFar == 0u || fpSetFar >= PPC_MEMORY_SIZE || g_memory.FindFunction(fpSetFar) == nullptr)
                continue;

            const char* rawName = pCam->m_Name.empty() ? "" : pCam->m_Name.c_str();
            const std::string_view camName = rawName ? std::string_view(rawName) : std::string_view{};
            const float nearVal = pCam->m_Near.get();
            const float currentFar = pCam->m_Far.get();

            if (shouldRefreshDiscovery)
            {
                char discBuf[192];
                std::snprintf(discBuf, sizeof(discBuf),
                              "[MODCAM] v=%zu idx=%zu name='%.*s' near=%.1f far=%.1f",
                              v, camIdx,
                              static_cast<int>(std::min<size_t>(camName.size(), 48u)),
                              camName.data() ? camName.data() : "",
                              nearVal, currentFar);
                MarathonIOS_LogLine("MODCAM", discBuf);
                MarathonIOS_PerfLogEvent("MODCAM", discBuf);
                if (summaryLen + 8u < sizeof(summaryBuf))
                {
                    const int wrote = std::snprintf(
                        summaryBuf + summaryLen, sizeof(summaryBuf) - summaryLen,
                        "%sv%zu[%zu:%.*s=%.0f]",
                        (summaryLen > 0u) ? " " : "",
                        v, camIdx,
                        static_cast<int>(std::min<size_t>(camName.size(), 20u)),
                        camName.data() ? camName.data() : "?",
                        std::isfinite(currentFar) ? currentFar : 0.0f);
                    if (wrote > 0)
                        summaryLen = std::min<size_t>(summaryLen + static_cast<size_t>(wrote), sizeof(summaryBuf) - 1u);
                }
            }

            if (!std::isfinite(nearVal) || !std::isfinite(currentFar))
                continue;

            // Strict skybox / UI / menu / cutscene / reflection exclusion filter (never clamp sky/UI!)
            if (IsIOSModExcludedCameraName(camName))
                continue;

            const bool isShadowCam = IsIOSModShadowCameraName(camName);
            const bool isReflectionCam = !isShadowCam && IsIOSModReflectionCameraName(camName);
            if (!isShadowCam && nearVal <= 0.0f)
                continue;

            IOSModCamTrackEntry* entry = nullptr;
            const uintptr_t camKey = reinterpret_cast<uintptr_t>(pCam);
            for (uint32_t i = 0; i < s_modCamTrackerCount; ++i)
            {
                if (s_modCamTracker[i].camPtr == camKey)
                {
                    entry = &s_modCamTracker[i];
                    break;
                }
            }
            if (!entry)
            {
                const float minRegisterFar = isShadowCam ? 20.0f : 6000.0f;
                if (currentFar <= minRegisterFar || s_modCamTrackerCount >= 32u)
                    continue;
                entry = &s_modCamTracker[s_modCamTrackerCount++];
                entry->camPtr = camKey;
                entry->origFar = currentFar;
                entry->lastAppliedFar = currentFar;
                entry->isShadow = isShadowCam;
                entry->hasApplied = false;
            }

            if (isShadowCam)
            {
                // Step G1: Classify Light0..Light3 (and *shadow*) as shadow cameras (NEVER inflate scene camOver!).
                // PrepareCalculateCSM resets Light0..3 every frame before GetRenderWorldFBO runs (handled in Step G2).
                if (currentFar > entry->origFar)
                    entry->origFar = currentFar;

                const float safeMinFar = std::max(nearVal + 1.0f, 10.0f);
                const bool isCascade123 =
                    IOSModCamNameStartsWithCI(camName, "light1") ||
                    IOSModCamNameStartsWithCI(camName, "light2") ||
                    IOSModCamNameStartsWithCI(camName, "light3");

                const int shadowMode = MarathonIOS_GetEffectiveModShadowOverride();
                float targetFar = entry->origFar;
                if (shadowMode == 1)
                {
                    // Custom: Tutte (4 cascate) -> never clamp shadow cameras!
                    targetFar = entry->origFar;
                }
                else if (shadowMode == 3 || (shadowMode == 0 && effectiveModTier >= 4))
                {
                    targetFar = std::min(entry->origFar, safeMinFar);
                }
                else if (shadowMode == 2 || (shadowMode == 0 && effectiveModTier >= 2))
                {
                    if (isCascade123)
                    {
                        targetFar = std::min(entry->origFar, safeMinFar);
                    }
                    else
                    {
                        const float shadowTier23Cap = std::max(3500.0f, (farCap > 0.0f ? farCap : 22000.0f) * 0.45f);
                        targetFar = std::max(safeMinFar, std::min(entry->origFar, shadowTier23Cap));
                    }
                }

                const bool isClamped = (targetFar < entry->origFar - 5.0f);
                if (std::fabs(currentFar - targetFar) > 5.0f)
                {
                    pCam->SetFar(static_cast<double>(targetFar));
                    entry->lastAppliedFar = targetFar;
                    entry->hasApplied = isClamped;
                }
                else if (!isClamped)
                {
                    entry->lastAppliedFar = entry->origFar;
                    entry->hasApplied = false;
                }

                if (isClamped)
                    ++shadowClampedCount;
                continue;
            }

            if (isReflectionCam)
            {
                // Step G1: Universal non-sky Reflection* (e.g. Reflection0) clamp at Mod Tier >= 3 (ReflectionSky already exempt via "sky")
                if (currentFar > entry->origFar)
                    entry->origFar = currentFar;
                const float reflCap = (effectiveModTier >= 3 && farCap > 0.0f) ? std::max(5000.0f, farCap * 0.60f) : 0.0f;
                const float targetFar = (reflCap > 0.0f && entry->origFar > reflCap) ? reflCap : entry->origFar;
                if (std::fabs(currentFar - targetFar) > 50.0f)
                {
                    pCam->SetFar(static_cast<double>(targetFar));
                    entry->lastAppliedFar = targetFar;
                    entry->hasApplied = (reflCap > 0.0f && entry->origFar > reflCap);
                }
                else if (reflCap <= 0.0f)
                {
                    entry->lastAppliedFar = entry->origFar;
                    entry->hasApplied = false;
                }
                continue;
            }

            // Scene camera overwrite guard: detect if spring/script/RenderAction::SetClip resets m_Far above targetFar
            if (entry->hasApplied && currentFar > entry->lastAppliedFar + 10.0f)
            {
                ++s_modCamOverwriteCount;
                if (currentFar > entry->origFar)
                    entry->origFar = currentFar;
            }

            const float targetFar = (farCap > 0.0f && entry->origFar > farCap) ? farCap : entry->origFar;
            float appliedFar = currentFar;
            if (std::fabs(currentFar - targetFar) > 50.0f)
            {
                pCam->SetFar(static_cast<double>(targetFar));
                appliedFar = pCam->m_Far.get();
                entry->lastAppliedFar = targetFar;
                entry->hasApplied = (farCap > 0.0f && entry->origFar > farCap);
            }
            else if (farCap <= 0.0f)
            {
                entry->lastAppliedFar = entry->origFar;
                entry->hasApplied = false;
            }

            if (v == 0u || !hasPrimaryReport)
            {
                const bool isMain = (camName == "Main" || camName == "MainCamera");
                if (v == 0u && isMain)
                {
                    // Step J1 (Mod-only): Publish active Main camera matrices & clip parameters for pre-Metal frustum culling.
                    MarathonIOSModMainCameraSnapshot camSnap{};
                    for (int r = 0; r < 4; ++r)
                    {
                        for (int c = 0; c < 4; ++c)
                        {
                            camSnap.view[r * 4 + c] = pCam->m_ViewMatrix.M[r][c].get();
                            camSnap.field90[r * 4 + c] = pCam->m_Field90.M[r][c].get();
                            camSnap.fieldD0[r * 4 + c] = pCam->m_FieldD0.M[r][c].get();
                        }
                    }
                    camSnap.fov = pCam->m_FOV.get();
                    const float ax = pCam->m_AspectRatio.X.get();
                    const float ay = pCam->m_AspectRatio.Y.get();
                    camSnap.aspect = (std::isfinite(ax) && std::isfinite(ay) && ay > 0.001f) ? (ax / ay) : (16.0f / 9.0f);
                    camSnap.nearPlane = nearVal;
                    camSnap.farPlane = appliedFar;
                    camSnap.origFarPlane = entry->origFar;
                    camSnap.valid = 1u;
                    MarathonIOS_PublishModMainCamera(&camSnap);
                }
                if (!hasPrimaryReport || (isMain && !primaryIsMain))
                {
                    hasPrimaryReport = true;
                    primaryIsMain = isMain;
                    reportAppliedFar = appliedFar;
                    reportOrigFar = entry->origFar;
                }
            }
        }
    }

    if (shouldRefreshDiscovery && summaryLen > 0u)
    {
        s_modCamDiscoveredCount = validCamTotal;
        ++s_modCamDiscoveryUpdates;
        MarathonIOS_SetModCameraDiscoverySummary(summaryBuf);
    }

    if (hasPrimaryReport || shadowClampedCount > 0u)
        MarathonIOS_ReportModCameraFarState(reportAppliedFar, reportOrigFar, s_modCamOverwriteCount, shadowClampedCount);
}
#endif

// Sonicteam::DocMarathonState::Update
PPC_FUNC_IMPL(__imp__sub_825EA610);'''
        assert old_doc_upd in asrc, "Failed to locate DocMarathonState::Update declaration in app.cpp"
        asrc = asrc.replace(old_doc_upd, new_doc_upd, 1)

        old_doc_call = '''    App::Update(App::s_deltaTime);

    __imp__sub_825EA610(ctx, base);'''
        new_doc_call = '''    App::Update(App::s_deltaTime);
#if defined(MARATHON_IOS_PORT)
    InstallIOSDedicated2PCameraHooks(pDoc);
    ApplyIOSModDynamicDrawDistance(pDoc);
#endif

    __imp__sub_825EA610(ctx, base);'''
        assert old_doc_call in asrc, "Failed to locate __imp__sub_825EA610 call in app.cpp"
        asrc = asrc.replace(old_doc_call, new_doc_call, 1)

        old_gamemode = '''    if (const auto pGameMode = pDoc->GetDocMode<Sonicteam::GameMode>("GameMode"))
    {
        switch (pGameMode->GetGame()->m_State)'''
        new_gamemode = '''#if defined(MARATHON_IOS_PORT)
    {
        const auto pIOSGameMode = pDoc->GetDocMode<Sonicteam::GameMode>("GameMode");
        const auto pIOSGame = pIOSGameMode ? pIOSGameMode->GetGame() : nullptr;
        const bool iosPausedOrMenu = App::s_isLoading || App::s_isPaused || OptionsMenu::s_isVisible || (pIOSGame == nullptr);
        const bool iosInMessage = (pIOSGame != nullptr) && !iosPausedOrMenu && (pIOSGame->m_State == Sonicteam::GameImp::GameState_Message);
        const bool iosInGameplay = (pIOSGame != nullptr) && !iosPausedOrMenu && (pIOSGame->m_State == Sonicteam::GameImp::GameState_Stage);
        const bool iosInCutscene = (pIOSGame != nullptr) && !iosPausedOrMenu && !iosInGameplay && !iosInMessage;
        MarathonIOS_SetGameplayHapticsContext(iosInGameplay, iosInCutscene, iosPausedOrMenu);
        MarathonIOS_SetModActiveGameplay(iosInGameplay);
        if (!iosInGameplay)
        {
            MarathonIOSPlayerHapticsSnapshot idleSnap{};
            idleSnap.stateId = -1;
            idleSnap.gaugeFraction = 1.0f;
            idleSnap.isTalkingOrLocked = iosInMessage || iosPausedOrMenu;
            idleSnap.isInGameplay = false;
            MarathonIOS_UpdatePlayerHapticsSnapshot(0, &idleSnap);
            MarathonIOS_UpdatePlayerHapticsSnapshot(1, &idleSnap);
            MarathonIOS_SetContextualRTMode(MARATHON_CTX_RT_NONE, 0u);
            MarathonIOS_UpdateContextGaugeState(false, false, false);
        }
        if (pIOSGame == nullptr && !App::s_isLoading)
        {
            MarathonIOS_SetHUDCharacter(MARATHON_HUD_CHAR_NONE);
            MarathonIOS_SetCharacterTheme(MARATHON_THEME_SONIC);
            MarathonIOS_SetPlayerHUDCharacter(1, MARATHON_HUD_CHAR_NONE);
            MarathonIOS_SetPlayerCharacterTheme(1, MARATHON_THEME_SONIC);
        }
    }
#endif
    if (const auto pGameMode = pDoc->GetDocMode<Sonicteam::GameMode>("GameMode"))
    {
#if defined(MARATHON_IOS_PORT)
        if (const auto pGame = pGameMode->GetGame())
        {
            auto resolveThemeFromName = [](std::string_view name) -> int {
                if (name.find("shadow") != std::string_view::npos ||
                    name.find("rouge") != std::string_view::npos ||
                    name.find("omega") != std::string_view::npos)
                {
                    return MARATHON_THEME_SHADOW;
                }
                if (name.find("silver") != std::string_view::npos ||
                    name.find("blaze") != std::string_view::npos ||
                    name.find("amy") != std::string_view::npos)
                {
                    return MARATHON_THEME_SILVER;
                }
                return MARATHON_THEME_SONIC;
            };
            auto resolveHudCharFromName = [](std::string_view name) -> int {
                if (name.find("tails") != std::string_view::npos) return MARATHON_HUD_CHAR_TAILS;
                if (name.find("amy") != std::string_view::npos) return MARATHON_HUD_CHAR_AMY;
                if (name.find("knuckles") != std::string_view::npos) return MARATHON_HUD_CHAR_KNUCKLES;
                if (name.find("omega") != std::string_view::npos) return MARATHON_HUD_CHAR_OMEGA;
                if (name.find("rouge") != std::string_view::npos) return MARATHON_HUD_CHAR_ROUGE;
                if (name.find("blaze") != std::string_view::npos) return MARATHON_HUD_CHAR_BLAZE;
                if (name.find("shadow") != std::string_view::npos) return MARATHON_HUD_CHAR_SHADOW;
                if (name.find("silver") != std::string_view::npos) return MARATHON_HUD_CHAR_SILVER;
                if (name.find("sonic") != std::string_view::npos || name.find("princess") != std::string_view::npos) return MARATHON_HUD_CHAR_SONIC;
                return MARATHON_HUD_CHAR_NONE;
            };
            auto readPlayerCharName = [&](uint32_t playerIdx) -> std::string_view {
                if (pGame->m_spActorManager.get() != nullptr && pGame->m_PlayerData[playerIdx].ActorID != 0)
                {
                    if (const auto pPlayer = pGame->GetPlayer(playerIdx))
                    {
                        if (!pPlayer->m_Name.empty())
                            return pPlayer->m_Name.c_str();
                    }
                }
                if (!pGame->m_PlayerInfo[playerIdx].StartPlayer.empty())
                {
                    return pGame->m_PlayerInfo[playerIdx].StartPlayer.c_str();
                }
                return {};
            };

            const bool is2PMode = (pGame->m_Screens.size() >= 2);
            const std::string_view p1Name = readPlayerCharName(0);
            int theme = MARATHON_THEME_SONIC;
            if (!p1Name.empty())
            {
                theme = resolveThemeFromName(p1Name);
                MarathonIOS_SetCharacterTheme(theme);
            }

            // Authoritative Life-Counter HUD character in 1P (MainDisplayTask::m_pHUDMainDisplay -> true +0x00 HUDMainDisplay*)
            // with direct Player 1 actor name priority in 2P mode so P1 & P2 LEDs never cross-contaminate.
            int resolvedHudChar = MARATHON_HUD_CHAR_NONE;
            if (is2PMode && !p1Name.empty())
            {
                resolvedHudChar = resolveHudCharFromName(p1Name);
            }
            if (resolvedHudChar == MARATHON_HUD_CHAR_NONE)
            {
                if (pDoc->m_pRootTask.get() != nullptr)
                {
                    if (const auto pMainDisplay = pDoc->m_pRootTask->FindTask<Sonicteam::MainDisplayTask>("MainDisplayTask"))
                    {
                        if (const auto pHUDMainDisplay = pMainDisplay->m_pHUDMainDisplay.get())
                        {
                            const int hudChar = static_cast<int>(pHUDMainDisplay->m_Character.get());
                            if (hudChar >= MARATHON_HUD_CHAR_SONIC && hudChar <= MARATHON_HUD_CHAR_BLAZE)
                                resolvedHudChar = hudChar;
                        }
                    }
                }
            }
            if (resolvedHudChar == MARATHON_HUD_CHAR_NONE && !p1Name.empty())
            {
                resolvedHudChar = resolveHudCharFromName(p1Name);
            }
            if (resolvedHudChar != MARATHON_HUD_CHAR_NONE)
            {
                MarathonIOS_SetHUDCharacter(resolvedHudChar);
            }

            // Player 2 gets its own active character theme & DS4/DualSense LED color, falling back to P1 in menus/1P
            const std::string_view p2Name = readPlayerCharName(1);
            const int p2Theme = !p2Name.empty() ? resolveThemeFromName(p2Name) : theme;
            const int p2HudChar = !p2Name.empty() ? resolveHudCharFromName(p2Name) : resolvedHudChar;
            MarathonIOS_SetPlayerCharacterTheme(1, p2Theme);
            MarathonIOS_SetPlayerHUDCharacter(1, p2HudChar);
            static int s_lastIOSP2Theme = -1;
            if (p2Theme != s_lastIOSP2Theme)
            {
                s_lastIOSP2Theme = p2Theme;
                MarathonIOS_P2SetCharacterTheme(p2Theme);
            }

            // Engine-state driven controller haptics, DualSense adaptive trigger telemetry & contextual RT mode (60 Hz)
            // Reads real Sonic '06 player StateMachine2::m_StateID, ICommonContext, Action Gauge, Talk lock & m_LuaFile
            // so vibrations and the contextual RT toggle fire ONLY during authentic active gameplay.
            const bool activeStageGameplay = !App::s_isLoading && !App::s_isPaused && !OptionsMenu::s_isVisible &&
                                             (pGame->m_State == Sonicteam::GameImp::GameState_Stage);
            int p1ContextRTMode = MARATHON_CTX_RT_NONE;
            uint32_t p1ContextActorHash = 0u;
            bool p1HasValidContextGauge = false;
            float p1RawContextGauge = 0.0f;
            if (activeStageGameplay)
            {
                auto containsAsciiCI = [](std::string_view hay, std::string_view needle) -> bool {
                    if (needle.empty() || hay.size() < needle.size()) return false;
                    for (size_t i = 0; i + needle.size() <= hay.size(); ++i)
                    {
                        bool match = true;
                        for (size_t j = 0; j < needle.size(); ++j)
                        {
                            unsigned char a = static_cast<unsigned char>(hay[i + j]);
                            unsigned char b = static_cast<unsigned char>(needle[j]);
                            if (a >= 'A' && a <= 'Z') a = static_cast<unsigned char>(a - 'A' + 'a');
                            if (b >= 'A' && b <= 'Z') b = static_cast<unsigned char>(b - 'A' + 'a');
                            if (a != b) { match = false; break; }
                        }
                        if (match) return true;
                    }
                    return false;
                };
                auto fnv1aAppend = [](uint32_t h, std::string_view s) -> uint32_t {
                    for (unsigned char c : s)
                    {
                        if (c >= 'A' && c <= 'Z') c = static_cast<unsigned char>(c - 'A' + 'a');
                        h ^= static_cast<uint32_t>(c);
                        h *= 16777619u;
                    }
                    h ^= 0xFFu;
                    h *= 16777619u;
                    return h;
                };
                static float s_iosGaugeMaxSeen[2] = { 1.0f, 1.0f };
                const uint32_t activePlayers = is2PMode ? 2u : 1u;
                for (uint32_t playerIdx = 0; playerIdx < activePlayers; ++playerIdx)
                {
                    MarathonIOSPlayerHapticsSnapshot snap{};
                    snap.stateId = -1;
                    snap.animId = 0;
                    snap.postureFlags = 0;
                    snap.forwardSpeed = 0.0f;
                    snap.verticalSpeed = 0.0f;
                    snap.gaugeFraction = 1.0f;
                    snap.maturityFraction = 0.0f;
                    snap.ringCount = pGame->m_PlayerData[playerIdx].RingCount.get();
                    snap.isTalkingOrLocked = false;
                    snap.isInGameplay = true;

                    const float rawGauge = pGame->m_PlayerData[playerIdx].GaugeValue.get();
                    if (std::isfinite(rawGauge) && rawGauge >= 0.0f)
                    {
                        if (rawGauge > s_iosGaugeMaxSeen[playerIdx])
                            s_iosGaugeMaxSeen[playerIdx] = (rawGauge > 1.5f) ? std::max(100.0f, rawGauge) : 1.0f;
                        snap.gaugeFraction = std::clamp(rawGauge / s_iosGaugeMaxSeen[playerIdx], 0.0f, 1.0f);
                    }
                    const float rawMaturity = pGame->m_PlayerData[playerIdx].MaturityValue.get();
                    if (std::isfinite(rawMaturity) && rawMaturity >= 0.0f)
                    {
                        snap.maturityFraction = std::clamp((rawMaturity > 1.05f) ? (rawMaturity / 100.0f) : rawMaturity, 0.0f, 1.0f);
                    }

                    bool p1InCommonTalk = false;
                    const uint32_t actorId = pGame->m_PlayerData[playerIdx].ActorID.get();
                    if (pGame->m_spActorManager.get() != nullptr && actorId != 0u)
                    {
                        if (const auto pPlayer = pGame->GetPlayer(playerIdx))
                        {
                            if (const auto pGravity = pPlayer->m_spGravity.get())
                                snap.postureFlags |= pGravity->m_Flags.get();

                            if (const auto pStateMachine = pPlayer->GetStateMachine<Sonicteam::Player::State::Machine2>())
                            {
                                snap.stateId = static_cast<int32_t>(pStateMachine->m_StateID.get());
                                if (snap.stateId == static_cast<int32_t>(Sonicteam::Player::State::State_CommonTalk))
                                {
                                    snap.isTalkingOrLocked = true;
                                    if (playerIdx == 0u) p1InCommonTalk = true;
                                }

                                if (const auto pCommonCtx = pStateMachine->GetContext<Sonicteam::Player::State::CommonContext>())
                                {
                                    snap.animId = pCommonCtx->m_AnimationID.get();
                                    const float fwd = pCommonCtx->m_LastVelocityForward.get();
                                    const float vert = pCommonCtx->m_LastVelocityVertical.get();
                                    if (std::isfinite(fwd)) snap.forwardSpeed = fwd;
                                    if (std::isfinite(vert)) snap.verticalSpeed = vert;

                                    // Guard against FastContext (0x8200A728) & SnowBoardContext (0x8200ADD8) which only inherit ICommonContext
                                    const uint32_t ctxVft = pCommonCtx->Sonicteam::Player::IPlugIn::m_pVftable.ptr;
                                    if (ctxVft != 0x8200A728u && ctxVft != 0x8200ADD8u)
                                    {
                                        snap.postureFlags |= static_cast<uint32_t>(pCommonCtx->m_PostureFlags.get());
                                        const uint32_t cf = pCommonCtx->m_CommonContextIFFlags1.get() |
                                                            pCommonCtx->m_CommonContextIFFlags3.get();
                                        if ((cf & Sonicteam::Player::CommonContextIFFlags_OutOfControl) != 0)
                                            snap.isTalkingOrLocked = true;
                                    }
                                }
                            }

                            // Contextual RT toggle mode detection for Player 1 using authoritative Player::Object::m_LuaFile / m_PackageFile / m_Name
                            if (playerIdx == 0u && !p1InCommonTalk)
                            {
                                const std::string_view luaPath = (!pPlayer->m_LuaFile.empty() && pPlayer->m_LuaFile.size() < 256u)
                                    ? std::string_view(pPlayer->m_LuaFile.c_str(), pPlayer->m_LuaFile.size())
                                    : std::string_view{};
                                const std::string_view pkgPath = (!pPlayer->m_PackageFile.empty() && pPlayer->m_PackageFile.size() < 256u)
                                    ? std::string_view(pPlayer->m_PackageFile.c_str(), pPlayer->m_PackageFile.size())
                                    : std::string_view{};
                                const std::string_view actorName = (!pPlayer->m_Name.empty() && pPlayer->m_Name.size() < 128u)
                                    ? std::string_view(pPlayer->m_Name.c_str(), pPlayer->m_Name.size())
                                    : std::string_view{};

                                const bool isSolarisSuper =
                                    containsAsciiCI(luaPath, "super") ||
                                    containsAsciiCI(pkgPath, "super");
                                const bool isPrincessElise =
                                    containsAsciiCI(luaPath, "princess") ||
                                    containsAsciiCI(pkgPath, "princess") ||
                                    containsAsciiCI(actorName, "princess");
                                const bool isOtherNonSilver =
                                    containsAsciiCI(luaPath, "blaze") || containsAsciiCI(luaPath, "amy") ||
                                    containsAsciiCI(luaPath, "sonic") || containsAsciiCI(luaPath, "shadow") ||
                                    containsAsciiCI(luaPath, "tails") || containsAsciiCI(luaPath, "knuckles") ||
                                    containsAsciiCI(luaPath, "rouge") || containsAsciiCI(luaPath, "omega") ||
                                    containsAsciiCI(luaPath, "snow_board");
                                const bool isNormalSilver = !isSolarisSuper && !isPrincessElise && !isOtherNonSilver && (
                                    containsAsciiCI(luaPath, "venice") ||
                                    containsAsciiCI(luaPath, "silver") ||
                                    containsAsciiCI(pkgPath, "venice") ||
                                    containsAsciiCI(pkgPath, "silver") ||
                                    (luaPath.empty() && pkgPath.empty() && containsAsciiCI(actorName, "silver"))
                                );

                                if (isSolarisSuper)
                                    p1ContextRTMode = MARATHON_CTX_RT_SOLARIS_SUPER;
                                else if (isPrincessElise)
                                    p1ContextRTMode = MARATHON_CTX_RT_ELISE_SHIELD;
                                else if (isNormalSilver)
                                    p1ContextRTMode = MARATHON_CTX_RT_SILVER_PK;

                                if (p1ContextRTMode != MARATHON_CTX_RT_NONE)
                                {
                                    uint32_t h = 2166136261u ^ actorId;
                                    h *= 16777619u;
                                    h = fnv1aAppend(h, luaPath);
                                    h = fnv1aAppend(h, pkgPath);
                                    h = fnv1aAppend(h, actorName);
                                    p1ContextActorHash = (h == 0u) ? 1u : h;
                                }

                                // Strictly for SilverPsychokinesis and SonicEliseFlameShield (SolarisSuper intentionally excluded):
                                // verify IGauge plugin & finite PlayerData::GaugeValue (offset +0x24)
                                const bool trackContextGauge =
                                    (p1ContextRTMode == MARATHON_CTX_RT_SILVER_PK ||
                                     p1ContextRTMode == MARATHON_CTX_RT_ELISE_SHIELD);
                                if (trackContextGauge &&
                                    pPlayer->m_spGauge.get() != nullptr &&
                                    std::isfinite(rawGauge) && rawGauge >= 0.0f)
                                {
                                    p1HasValidContextGauge = true;
                                    p1RawContextGauge = rawGauge;
                                }
                            }
                        }
                    }

                    MarathonIOS_UpdatePlayerHapticsSnapshot(playerIdx, &snap);
                }
                if (!is2PMode)
                {
                    MarathonIOSPlayerHapticsSnapshot emptyP2{};
                    emptyP2.stateId = -1;
                    emptyP2.gaugeFraction = 1.0f;
                    emptyP2.isInGameplay = false;
                    MarathonIOS_UpdatePlayerHapticsSnapshot(1, &emptyP2);
                }
            }
            MarathonIOS_SetContextualRTMode(p1ContextRTMode, p1ContextActorHash);

            // Publish lock-free Action Gauge empty & falling-edge depletion sequence strictly for SilverPsychokinesis
            // and SonicEliseFlameShield (SolarisSuper is intentionally excluded).
            // Guards against false positives (missing player/IGauge, non-finite values, or uninitialized maxGauge <= 0).
            static float s_iosContextGaugeMaxSeen = 0.0f;
            static bool s_iosContextGaugeWasNonEmpty = false;
            static uint32_t s_iosContextGaugeActorHash = 0u;
            static int s_iosContextGaugeMode = MARATHON_CTX_RT_NONE;
            const bool gaugeTrackedMode =
                (p1ContextRTMode == MARATHON_CTX_RT_SILVER_PK ||
                 p1ContextRTMode == MARATHON_CTX_RT_ELISE_SHIELD);
            if (activeStageGameplay && gaugeTrackedMode && p1HasValidContextGauge)
            {
                if (s_iosContextGaugeActorHash != p1ContextActorHash || s_iosContextGaugeMode != p1ContextRTMode)
                {
                    s_iosContextGaugeActorHash = p1ContextActorHash;
                    s_iosContextGaugeMode = p1ContextRTMode;
                    s_iosContextGaugeMaxSeen = 0.0f;
                    s_iosContextGaugeWasNonEmpty = false;
                }
                if (p1RawContextGauge > s_iosContextGaugeMaxSeen)
                {
                    s_iosContextGaugeMaxSeen = p1RawContextGauge;
                }
                if (s_iosContextGaugeMaxSeen > 0.0f)
                {
                    const float emptyEps = (s_iosContextGaugeMaxSeen > 1.5f) ? 0.1f : 0.002f;
                    const float normRatio = p1RawContextGauge / s_iosContextGaugeMaxSeen;
                    const bool isEmptyNow = (p1RawContextGauge <= emptyEps) || (normRatio <= 0.002f);
                    const bool fellToEmpty = s_iosContextGaugeWasNonEmpty && isEmptyNow;
                    s_iosContextGaugeWasNonEmpty = !isEmptyNow;
                    MarathonIOS_UpdateContextGaugeState(true, isEmptyNow, fellToEmpty);
                }
                else
                {
                    MarathonIOS_UpdateContextGaugeState(false, false, false);
                }
            }
            else
            {
                s_iosContextGaugeMaxSeen = 0.0f;
                s_iosContextGaugeWasNonEmpty = false;
                s_iosContextGaugeActorHash = 0u;
                s_iosContextGaugeMode = MARATHON_CTX_RT_NONE;
                MarathonIOS_UpdateContextGaugeState(false, false, false);
            }
        }
#endif
        switch (pGameMode->GetGame()->m_State)'''
        assert old_gamemode in asrc, "Failed to locate GameMode block in app.cpp"
        asrc = asrc.replace(old_gamemode, new_gamemode, 1)
        app_p.write_text(asrc, encoding="utf-8")
        print("Patched app.cpp: added Freeze Watchdog, dynamic character theming, mandatory 2P Eco 60 FPS lock & Dedicated 2P anamorphic camera.")

sa = pathlib.Path(sys.argv[2])
if sa.exists():
    sa_src = sa.read_text(encoding="utf-8")
    if "MARATHON_IOS_ATOMIC_REF_POLYFILL" not in sa_src:
        polyfill = '''
#if defined(__APPLE__) && defined(__cplusplus)
#include <atomic>
#if !defined(__cpp_lib_atomic_ref) && !defined(MARATHON_IOS_ATOMIC_REF_POLYFILL)
#define MARATHON_IOS_ATOMIC_REF_POLYFILL 1
#include <condition_variable>
#include <cstddef>
#include <cstdint>
#include <cstring>
#include <mutex>
#include <type_traits>
namespace std {
namespace marathon_atomic_detail {
struct WaitBucket {
    std::mutex mtx;
    std::condition_variable cv;
};
inline WaitBucket& get_wait_bucket(const void* addr) noexcept {
    static auto* buckets = new WaitBucket[256]();
    const std::uint64_t h = static_cast<std::uint64_t>(reinterpret_cast<std::uintptr_t>(addr)) * 0x9E3779B97F4A7C15ull;
    const auto idx = static_cast<std::size_t>((h >> 56) & 255u);
    return buckets[idx];
}
constexpr memory_order fail_order_from_success(memory_order o) noexcept {
    if (o == memory_order_acq_rel) return memory_order_acquire;
    if (o == memory_order_release) return memory_order_relaxed;
    return o;
}
constexpr memory_order load_order_for_wait(memory_order o) noexcept {
    return (o == memory_order_relaxed) ? memory_order_acquire : o;
}
} // namespace marathon_atomic_detail

template <typename T>
class atomic_ref {
    static_assert(std::is_trivially_copyable_v<T>, "std::atomic_ref requires a trivially copyable type");
    T* ptr_;
public:
    using value_type = T;
    static constexpr std::size_t required_alignment = alignof(T);
    static constexpr bool is_always_lock_free = __atomic_always_lock_free(sizeof(T), nullptr);

    explicit atomic_ref(T& obj) noexcept : ptr_(&obj) {}
    atomic_ref(const atomic_ref&) noexcept = default;
    atomic_ref& operator=(const atomic_ref&) = delete;

    bool is_lock_free() const noexcept {
        return __atomic_is_lock_free(sizeof(T), ptr_);
    }

    T load(memory_order m = memory_order_seq_cst) const noexcept {
        T out{};
        __atomic_load(ptr_, &out, static_cast<int>(m));
        return out;
    }

    void store(T val, memory_order m = memory_order_seq_cst) const noexcept {
        __atomic_store(ptr_, &val, static_cast<int>(m));
    }

    T operator=(T desired) const noexcept {
        store(desired);
        return desired;
    }

    operator T() const noexcept {
        return load();
    }

    T exchange(T val, memory_order m = memory_order_seq_cst) const noexcept {
        T prev{};
        __atomic_exchange(ptr_, &val, &prev, static_cast<int>(m));
        return prev;
    }

    bool compare_exchange_strong(T& exp, T des, memory_order s, memory_order f) const noexcept {
        return __atomic_compare_exchange(ptr_, &exp, &des, false, static_cast<int>(s), static_cast<int>(f));
    }

    bool compare_exchange_strong(T& exp, T des, memory_order o = memory_order_seq_cst) const noexcept {
        return compare_exchange_strong(exp, des, o, marathon_atomic_detail::fail_order_from_success(o));
    }

    bool compare_exchange_weak(T& exp, T des, memory_order s, memory_order f) const noexcept {
        return __atomic_compare_exchange(ptr_, &exp, &des, true, static_cast<int>(s), static_cast<int>(f));
    }

    bool compare_exchange_weak(T& exp, T des, memory_order o = memory_order_seq_cst) const noexcept {
        return compare_exchange_weak(exp, des, o, marathon_atomic_detail::fail_order_from_success(o));
    }

    void wait(T old, memory_order m = memory_order_seq_cst) const noexcept {
        const memory_order loadOrder = marathon_atomic_detail::load_order_for_wait(m);
        T cur = load(loadOrder);
        if (std::memcmp(&cur, &old, sizeof(T)) != 0) return;
        auto& bucket = marathon_atomic_detail::get_wait_bucket(ptr_);
        std::unique_lock<std::mutex> lk(bucket.mtx);
        for (;;) {
            cur = load(loadOrder);
            if (std::memcmp(&cur, &old, sizeof(T)) != 0) break;
            bucket.cv.wait(lk);
        }
    }

    // In a hashed wait-bucket table, multiple distinct addresses share one condition_variable.
    // notify_one() MUST call bucket.cv.notify_all() so a waiter on a colliding critical section
    // can never steal the wakeup and permanently deadlock another Xbox 360 guest thread.
    void notify_one() const noexcept {
        auto& bucket = marathon_atomic_detail::get_wait_bucket(ptr_);
        {
            std::lock_guard<std::mutex> lk(bucket.mtx);
        }
        bucket.cv.notify_all();
    }

    void notify_all() const noexcept {
        auto& bucket = marathon_atomic_detail::get_wait_bucket(ptr_);
        {
            std::lock_guard<std::mutex> lk(bucket.mtx);
        }
        bucket.cv.notify_all();
    }

    T fetch_add(T v, memory_order m = memory_order_seq_cst) const noexcept requires (std::is_integral_v<T> && !std::is_same_v<T, bool>) {
        return __atomic_fetch_add(ptr_, v, static_cast<int>(m));
    }
    T fetch_sub(T v, memory_order m = memory_order_seq_cst) const noexcept requires (std::is_integral_v<T> && !std::is_same_v<T, bool>) {
        return __atomic_fetch_sub(ptr_, v, static_cast<int>(m));
    }
    T fetch_or(T v, memory_order m = memory_order_seq_cst) const noexcept requires (std::is_integral_v<T> && !std::is_same_v<T, bool>) {
        return __atomic_fetch_or(ptr_, v, static_cast<int>(m));
    }
    T fetch_and(T v, memory_order m = memory_order_seq_cst) const noexcept requires (std::is_integral_v<T> && !std::is_same_v<T, bool>) {
        return __atomic_fetch_and(ptr_, v, static_cast<int>(m));
    }
    T fetch_xor(T v, memory_order m = memory_order_seq_cst) const noexcept requires (std::is_integral_v<T> && !std::is_same_v<T, bool>) {
        return __atomic_fetch_xor(ptr_, v, static_cast<int>(m));
    }
    T operator+=(T v) const noexcept requires (std::is_integral_v<T> && !std::is_same_v<T, bool>) { return fetch_add(v) + v; }
    T operator-=(T v) const noexcept requires (std::is_integral_v<T> && !std::is_same_v<T, bool>) { return fetch_sub(v) - v; }
    T operator|=(T v) const noexcept requires (std::is_integral_v<T> && !std::is_same_v<T, bool>) { return fetch_or(v) | v; }
    T operator&=(T v) const noexcept requires (std::is_integral_v<T> && !std::is_same_v<T, bool>) { return fetch_and(v) & v; }
    T operator^=(T v) const noexcept requires (std::is_integral_v<T> && !std::is_same_v<T, bool>) { return fetch_xor(v) ^ v; }
    T operator++() const noexcept requires (std::is_integral_v<T> && !std::is_same_v<T, bool>) { return fetch_add(1) + 1; }
    T operator++(int) const noexcept requires (std::is_integral_v<T> && !std::is_same_v<T, bool>) { return fetch_add(1); }
    T operator--() const noexcept requires (std::is_integral_v<T> && !std::is_same_v<T, bool>) { return fetch_sub(1) - 1; }
    T operator--(int) const noexcept requires (std::is_integral_v<T> && !std::is_same_v<T, bool>) { return fetch_sub(1); }
};
} // namespace std
#endif
#endif
'''
        sa.write_text(sa_src + polyfill, encoding="utf-8")
        print("Patched stdafx.h with deadlock-free C++20 Apple libc++ std::atomic_ref polyfill (256 buckets, notify_all).")

# 8. apu/driver/sdl3_driver.cpp + apu/audio.cpp: 512-frame CoreAudio buffer (2x XAudio2 frame), post-call audio interruption suspend/restart/health hooks, USER_INTERACTIVE QoS + 400us early-wake precision pacing & guard macOS AVFoundationDriver on iOS
aud_p = pathlib.Path(sys.argv[8])
if aud_p.exists():
    asrc = aud_p.read_text(encoding="utf-8")
    if "MARATHON_IOS_AUDIO_OPT" not in asrc:
        old_audio_init = '    SDL_SetHint(SDL_HINT_AUDIO_CATEGORY, "playback");'
        new_audio_init = (
            '    SDL_SetHint(SDL_HINT_AUDIO_CATEGORY, "playback");\\n'
            '#if defined(MARATHON_IOS_PORT)\\n'
            '    // MARATHON_IOS_AUDIO_OPT: 512-frame CoreAudio buffer (~10.67ms at 48kHz = exact 2x Xbox 360 256-sample XAudio2 frame)\\n'
            '    // Prevents 1024-frame burst underruns/glitches on title screen BGM while keeping DSP wakeups low.\\n'
            '    SDL_SetHint(SDL_HINT_AUDIO_DEVICE_SAMPLE_FRAMES, "512");\\n'
            '#endif'
        )
        assert old_audio_init in asrc, "Failed to locate SDL_HINT_AUDIO_CATEGORY in apu/driver/sdl3_driver.cpp"
        asrc = asrc.replace(old_audio_init, new_audio_init, 1)

        # Post-call iOS Audio Recovery hooks (suspend on InterruptionBegan, clean reopen/resume on InterruptionEnded / RouteChange / MediaServicesWereReset / DidBecomeActive)
        if "SDL3AudioDriver::SDL3AudioDriver(" in asrc:
            old_sdl_hdr = '#include <ui/game_window.h>'
            new_sdl_hdr = (
                '#include <ui/game_window.h>\\n'
                '#if defined(MARATHON_IOS_PORT)\\n'
                '#include <atomic>\\n'
                '#include <mutex>\\n'
                '\\n'
                'namespace\\n'
                '{\\n'
                'static std::mutex g_iosSdlAudioMutex;\\n'
                'static SDL_AudioStream** g_iosActiveAudioStreamSlot = nullptr;\\n'
                'static size_t g_iosActiveAudioChannels = 2;\\n'
                'static std::atomic<bool> g_iosAudioSuspendedByInterruption{ false };\\n'
                '}\\n'
                '\\n'
                'extern "C" void MarathonIOS_AudioSuspendOutput(void)\\n'
                '{\\n'
                '    g_iosAudioSuspendedByInterruption.store(true, std::memory_order_release);\\n'
                '    std::lock_guard<std::mutex> lock(g_iosSdlAudioMutex);\\n'
                '    if (g_iosActiveAudioStreamSlot && *g_iosActiveAudioStreamSlot)\\n'
                '    {\\n'
                '        SDL_PauseAudioStreamDevice(*g_iosActiveAudioStreamSlot);\\n'
                '        SDL_ClearAudioStream(*g_iosActiveAudioStreamSlot);\\n'
                '    }\\n'
                '}\\n'
                '\\n'
                'extern "C" bool MarathonIOS_AudioIsOutputRunning(void)\\n'
                '{\\n'
                '    if (g_iosAudioSuspendedByInterruption.load(std::memory_order_acquire))\\n'
                '        return false;\\n'
                '    std::lock_guard<std::mutex> lock(g_iosSdlAudioMutex);\\n'
                '    if (!g_iosActiveAudioStreamSlot)\\n'
                '        return true;\\n'
                '    SDL_AudioStream* stream = *g_iosActiveAudioStreamSlot;\\n'
                '    if (!stream)\\n'
                '        return false;\\n'
                '    const SDL_AudioDeviceID devId = SDL_GetAudioStreamDevice(stream);\\n'
                '    return (devId != 0) && !SDL_AudioDevicePaused(devId);\\n'
                '}\\n'
                '\\n'
                'extern "C" bool MarathonIOS_AudioRestartOutput(bool forceReopen)\\n'
                '{\\n'
                '    std::lock_guard<std::mutex> lock(g_iosSdlAudioMutex);\\n'
                '    if (!g_iosActiveAudioStreamSlot)\\n'
                '    {\\n'
                '        g_iosAudioSuspendedByInterruption.store(false, std::memory_order_release);\\n'
                '        return true;\\n'
                '    }\\n'
                '    SDL_AudioStream* stream = *g_iosActiveAudioStreamSlot;\\n'
                '    const bool needReopen = forceReopen || (stream == nullptr) || (SDL_GetAudioStreamDevice(stream) == 0);\\n'
                '    if (needReopen)\\n'
                '    {\\n'
                '        if (stream)\\n'
                '        {\\n'
                '            SDL_DestroyAudioStream(stream);\\n'
                '            *g_iosActiveAudioStreamSlot = nullptr;\\n'
                '            stream = nullptr;\\n'
                '        }\\n'
                '        SDL_AudioSpec desired{};\\n'
                '        desired.freq = XAUDIO_SAMPLES_HZ;\\n'
                '        desired.format = SDL_AUDIO_F32;\\n'
                '        desired.channels = static_cast<int>(g_iosActiveAudioChannels > 0 ? g_iosActiveAudioChannels : 2);\\n'
                '        stream = SDL_OpenAudioDeviceStream(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK, &desired, nullptr, nullptr);\\n'
                '        if (!stream)\\n'
                '        {\\n'
                '            LOGFN_ERROR("iOS audio recovery: SDL_OpenAudioDeviceStream failed: {}", SDL_GetError());\\n'
                '            return false;\\n'
                '        }\\n'
                '        *g_iosActiveAudioStreamSlot = stream;\\n'
                '    }\\n'
                '    SDL_ClearAudioStream(stream);\\n'
                '    if (!SDL_ResumeAudioStreamDevice(stream))\\n'
                '    {\\n'
                '        LOGFN_ERROR("iOS audio recovery: SDL_ResumeAudioStreamDevice failed: {}", SDL_GetError());\\n'
                '        return false;\\n'
                '    }\\n'
                '    const SDL_AudioDeviceID devId = SDL_GetAudioStreamDevice(stream);\\n'
                '    if (devId == 0 || SDL_AudioDevicePaused(devId))\\n'
                '        return false;\\n'
                '    g_iosAudioSuspendedByInterruption.store(false, std::memory_order_release);\\n'
                '    return true;\\n'
                '}\\n'
                '#endif'
            )
            assert old_sdl_hdr in asrc, "Failed to locate #include <ui/game_window.h> in apu/driver/sdl3_driver.cpp"
            asrc = asrc.replace(old_sdl_hdr, new_sdl_hdr, 1)

            old_sdl_open = '    m_pAudioStream = SDL_OpenAudioDeviceStream(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK, &desired, nullptr, nullptr);'
            new_sdl_open = (
                '#if defined(MARATHON_IOS_PORT)\\n'
                '    std::lock_guard<std::mutex> iosAudioLock(g_iosSdlAudioMutex);\\n'
                '    g_iosActiveAudioStreamSlot = &m_pAudioStream;\\n'
                '    g_iosActiveAudioChannels = m_channels;\\n'
                '#endif\\n'
                '    m_pAudioStream = SDL_OpenAudioDeviceStream(SDL_AUDIO_DEVICE_DEFAULT_PLAYBACK, &desired, nullptr, nullptr);'
            )
            assert old_sdl_open in asrc, "Failed to locate SDL_OpenAudioDeviceStream in apu/driver/sdl3_driver.cpp"
            asrc = asrc.replace(old_sdl_open, new_sdl_open, 1)

            old_sdl_dtor = '''SDL3AudioDriver::~SDL3AudioDriver()
{
    if (m_pAudioStream)
        SDL_DestroyAudioStream(m_pAudioStream);
}'''
            new_sdl_dtor = '''SDL3AudioDriver::~SDL3AudioDriver()
{
#if defined(MARATHON_IOS_PORT)
    std::lock_guard<std::mutex> lock(g_iosSdlAudioMutex);
    if (g_iosActiveAudioStreamSlot == &m_pAudioStream)
        g_iosActiveAudioStreamSlot = nullptr;
#endif
    if (m_pAudioStream)
        SDL_DestroyAudioStream(m_pAudioStream);
}'''
            assert old_sdl_dtor in asrc, "Failed to locate ~SDL3AudioDriver in apu/driver/sdl3_driver.cpp"
            asrc = asrc.replace(old_sdl_dtor, new_sdl_dtor, 1)

            old_sdl_queued = '''int SDL3AudioDriver::GetQueuedBytes() {
    if (!m_pAudioStream)
        return -1;

    return SDL_GetAudioStreamQueued(m_pAudioStream);
}'''
            new_sdl_queued = '''int SDL3AudioDriver::GetQueuedBytes() {
#if defined(MARATHON_IOS_PORT)
    if (g_iosAudioSuspendedByInterruption.load(std::memory_order_acquire))
        return -1;
    std::lock_guard<std::mutex> lock(g_iosSdlAudioMutex);
#endif
    if (!m_pAudioStream)
        return -1;

    return SDL_GetAudioStreamQueued(m_pAudioStream);
}'''
            assert old_sdl_queued in asrc, "Failed to locate SDL3AudioDriver::GetQueuedBytes in apu/driver/sdl3_driver.cpp"
            asrc = asrc.replace(old_sdl_queued, new_sdl_queued, 1)

            old_sdl_put = '''void SDL3AudioDriver::Put(const float *pSamples, uint32_t frameCount) {
    if (!m_pAudioStream)
        return;

    SDL_PutAudioStreamData(m_pAudioStream, pSamples, static_cast<int>(frameCount * m_channels * sizeof(float)));
}'''
            new_sdl_put = '''void SDL3AudioDriver::Put(const float *pSamples, uint32_t frameCount) {
#if defined(MARATHON_IOS_PORT)
    if (g_iosAudioSuspendedByInterruption.load(std::memory_order_acquire))
        return;
    std::lock_guard<std::mutex> lock(g_iosSdlAudioMutex);
#endif
    if (!m_pAudioStream)
        return;

    SDL_PutAudioStreamData(m_pAudioStream, pSamples, static_cast<int>(frameCount * m_channels * sizeof(float)));
}'''
            assert old_sdl_put in asrc, "Failed to locate SDL3AudioDriver::Put in apu/driver/sdl3_driver.cpp"
            asrc = asrc.replace(old_sdl_put, new_sdl_put, 1)

        # Legacy pre-PR#504 layout where AudioThread lived inside sdl3_driver.cpp
        if "AudioThread(" in asrc:
            assert '#include <user/config.h>' in asrc, "Failed to locate #include <user/config.h> in legacy apu/driver/sdl3_driver.cpp"
            asrc = asrc.replace(
                '#include <user/config.h>',
                '#include <user/config.h>\\n'
                '#if defined(MARATHON_IOS_PORT)\\n'
                '#include <pthread/qos.h>\\n'
                '#include <ios_virtual_controller.h>\\n'
                '#endif',
                1
            )
            old_audio_loop = '''    GuestThreadContext ctx(0);

    size_t channels = g_downMixToStereo ? 2 : XAUDIO_NUM_CHANNELS;

    while (!g_audioThreadShouldExit)
    {'''
            new_audio_loop = '''    GuestThreadContext ctx(0);
#if defined(MARATHON_IOS_PORT)
    pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE, 0);
#endif

    size_t channels = g_downMixToStereo ? 2 : XAUDIO_NUM_CHANNELS;

    while (!g_audioThreadShouldExit)
    {
#if defined(MARATHON_IOS_PORT)
        if (MarathonIOS_IsAppSuspended())
        {
            std::this_thread::sleep_for(20ms);
            continue;
        }
#endif'''
            assert old_audio_loop in asrc, "Failed to locate AudioThread loop in legacy apu/driver/sdl3_driver.cpp"
            asrc = asrc.replace(old_audio_loop, new_audio_loop, 1)

            old_audio_spin = '''        std::this_thread::sleep_for(std::chrono::floor<std::chrono::milliseconds>(next - now));

        while (std::chrono::steady_clock::now() < next)
            std::this_thread::yield();'''
            new_audio_spin = '''#if defined(MARATHON_IOS_PORT)
        // Precision low-jitter audio pacing on iOS: wake 400us early to defeat XNU timer coalescing
        // slack (1-6ms) that starves the 187.5 Hz XAudio2 mixer on title/loading screens.
        const auto wake = next - std::chrono::microseconds(400);
        if (std::chrono::steady_clock::now() < wake)
            std::this_thread::sleep_until(wake);

        while (std::chrono::steady_clock::now() < next)
            std::this_thread::yield();
#else
        std::this_thread::sleep_for(std::chrono::floor<std::chrono::milliseconds>(next - now));

        while (std::chrono::steady_clock::now() < next)
            std::this_thread::yield();
#endif'''
            assert old_audio_spin in asrc, "Failed to locate AudioThread busy-spin in legacy apu/driver/sdl3_driver.cpp"
            asrc = asrc.replace(old_audio_spin, new_audio_spin, 1)

        aud_p.write_text(asrc, encoding="utf-8")
        print("Patched apu/driver/sdl3_driver.cpp: 512-frame CoreAudio buffer + post-call audio interruption recovery.")

# 8b. apu/audio.cpp (upstream PR #504+): USER_INTERACTIVE QoS + 400us early-wake precision pacing, suspend pause & keep iOS on SDL3 CoreAudio (skip macOS AVFoundationDriver)
aud_main_p = pathlib.Path(sys.argv[11]) if len(sys.argv) > 11 else pathlib.Path()
if aud_main_p.exists():
    amsrc = aud_main_p.read_text(encoding="utf-8")
    if "MARATHON_IOS_AUDIO_OPT" not in amsrc and "AudioThread(" in amsrc:
        assert '#include <user/config.h>' in amsrc, "Failed to locate #include <user/config.h> in apu/audio.cpp"
        amsrc = amsrc.replace(
            '#include <user/config.h>',
            '#include <user/config.h>\\n'
            '#if defined(MARATHON_IOS_PORT)\\n'
            '// MARATHON_IOS_AUDIO_OPT\\n'
            '#include <pthread/qos.h>\\n'
            '#include <ios_virtual_controller.h>\\n'
            '#endif',
            1
        )
        # Guard macOS-only AVFoundationDriver off on iOS (iOS builds use SDL3 CoreAudio + AVAudioSession)
        amsrc = amsrc.replace(
            '#ifdef __APPLE__\\n#include "driver/avfoundation_driver.h"',
            '#if defined(__APPLE__) && !defined(MARATHON_IOS_PORT)\\n#include "driver/avfoundation_driver.h"',
            1
        )
        amsrc = amsrc.replace(
            '#ifdef __APPLE__\\n    if (surround)',
            '#if defined(__APPLE__) && !defined(MARATHON_IOS_PORT)\\n    if (surround)',
            1
        )

        # Ensure 3D Audio uses a clean 2ch stereo CoreAudio stream (avoids destructive OS 5.1->2.0 downmix over HRTF/XTC)
        old_create_drv = '''static void CreateAudioDriver()
{
    bool surround = Config::ChannelConfiguration == EChannelConfiguration::Surround;'''
        new_create_drv = '''static void CreateAudioDriver()
{
    bool surround = Config::ChannelConfiguration == EChannelConfiguration::Surround;
#if defined(MARATHON_IOS_PORT)
    MarathonIOS_SetSpatialAudioMode(static_cast<int>(Config::Audio3DMode.Value));
    if (Config::Audio3DMode != EAudio3DMode::Off)
        surround = false;
#endif'''
        assert old_create_drv in amsrc, "Failed to locate CreateAudioDriver in apu/audio.cpp"
        amsrc = amsrc.replace(old_create_drv, new_create_drv, 1)

        old_cfg_cb = '''    if (configDef == &Config::ChannelConfiguration)
    {
        g_audioThreadShouldExit = true;
        g_audioThread->Join();

        CreateAudioDriver();
        CreateAudioThread();
    }'''
        new_cfg_cb = '''#if defined(MARATHON_IOS_PORT)
    if (configDef == &Config::Audio3DMode)
    {
        MarathonIOS_SetSpatialAudioMode(static_cast<int>(Config::Audio3DMode.Value));
        const bool wantSurround = (Config::Audio3DMode == EAudio3DMode::Off) &&
                                  (Config::ChannelConfiguration == EChannelConfiguration::Surround);
        const size_t wantChannels = wantSurround ? XAUDIO_NUM_CHANNELS : 2;
        if (g_driver && g_driver->m_channels != wantChannels)
        {
            g_audioThreadShouldExit = true;
            g_audioThread->Join();

            CreateAudioDriver();
            CreateAudioThread();
        }
        return;
    }
#endif

    if (configDef == &Config::ChannelConfiguration)
    {
        g_audioThreadShouldExit = true;
        g_audioThread->Join();

        CreateAudioDriver();
        CreateAudioThread();
    }'''
        assert old_cfg_cb in amsrc, "Failed to locate XAudioConfigValueChangedCallback block in apu/audio.cpp"
        amsrc = amsrc.replace(old_cfg_cb, new_cfg_cb, 1)

        old_main_loop = '''    GuestThreadContext ctx(0);

    while (!g_audioThreadShouldExit)
    {'''
        new_main_loop = '''    GuestThreadContext ctx(0);
#if defined(MARATHON_IOS_PORT)
    pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE, 0);
#endif

    while (!g_audioThreadShouldExit)
    {
#if defined(MARATHON_IOS_PORT)
        if (MarathonIOS_IsAppSuspended())
        {
            std::this_thread::sleep_for(20ms);
            continue;
        }
#endif'''
        assert old_main_loop in amsrc, "Failed to locate AudioThread loop in apu/audio.cpp"
        amsrc = amsrc.replace(old_main_loop, new_main_loop, 1)

        old_main_spin = '''        std::this_thread::sleep_for(std::chrono::floor<std::chrono::milliseconds>(next - now));

        while (std::chrono::steady_clock::now() < next)
            std::this_thread::yield();'''
        new_main_spin = '''#if defined(MARATHON_IOS_PORT)
        // Precision low-jitter audio pacing on iOS: wake 400us early to defeat XNU timer coalescing
        // slack (1-6ms) that starves the 187.5 Hz XAudio2 mixer on title/loading screens.
        const auto wake = next - std::chrono::microseconds(400);
        if (std::chrono::steady_clock::now() < wake)
            std::this_thread::sleep_until(wake);

        while (std::chrono::steady_clock::now() < next)
            std::this_thread::yield();
#else
        std::this_thread::sleep_for(std::chrono::floor<std::chrono::milliseconds>(next - now));

        while (std::chrono::steady_clock::now() < next)
            std::this_thread::yield();
#endif'''
        assert old_main_spin in amsrc, "Failed to locate AudioThread busy-spin in apu/audio.cpp"
        amsrc = amsrc.replace(old_main_spin, new_main_spin, 1)

        # Hook XAudioSubmitRenderDriverFrame so algorithmic 3D Audio DSP processes native 6-channel 5.1 PCM
        old_submit_2ch = '''        std::array<float, 2 * XAUDIO_NUM_SAMPLES> audioFrames;

        for (size_t i = 0; i < XAUDIO_NUM_SAMPLES; i++)
        {
            float ch0 = floatSamples[0 * XAUDIO_NUM_SAMPLES + i];
            float ch1 = floatSamples[1 * XAUDIO_NUM_SAMPLES + i];
            float ch2 = floatSamples[2 * XAUDIO_NUM_SAMPLES + i];
            float ch3 = floatSamples[3 * XAUDIO_NUM_SAMPLES + i];
            float ch4 = floatSamples[4 * XAUDIO_NUM_SAMPLES + i];
            float ch5 = floatSamples[5 * XAUDIO_NUM_SAMPLES + i];

            float samp0 = (ch0 + ch2 * 0.75f + ch4) * volume;
            float samp1 = (ch1 + ch2 * 0.75f + ch5) * volume;

            audioFrames[i * 2 + 0] = isnan(samp0) ? 0.0f : samp0;
            audioFrames[i * 2 + 1] = isnan(samp1) ? 0.0f : samp1;
        }

        g_driver->Put(audioFrames.data(), XAUDIO_NUM_SAMPLES);'''
        new_submit_2ch = '''        std::array<float, 2 * XAUDIO_NUM_SAMPLES> audioFrames;
        bool handledByIosAudio = false;

#if defined(MARATHON_IOS_PORT)
        {
            std::array<float, XAUDIO_NUM_CHANNELS * XAUDIO_NUM_SAMPLES> planar6;
            for (size_t j = 0; j < XAUDIO_NUM_CHANNELS; j++)
            {
                for (size_t i = 0; i < XAUDIO_NUM_SAMPLES; i++)
                {
                    float raw = floatSamples[j * XAUDIO_NUM_SAMPLES + i];
                    float s = raw * volume;
                    planar6[j * XAUDIO_NUM_SAMPLES + i] = isnan(s) ? 0.0f : s;
                }
            }
            // Always feed the lock-free 5.1 Acoustic-to-Haptics DSP (even when 3D Audio is Off)
            MarathonIOS_FeedAudioHaptics(planar6.data(), XAUDIO_NUM_SAMPLES);

            if (MarathonIOS_GetSpatialAudioMode() != MARATHON_AUDIO_3D_OFF)
            {
                if (MarathonIOS_ProcessXAudioFrame(planar6.data(), XAUDIO_NUM_SAMPLES, audioFrames.data()))
                {
                    g_driver->Put(audioFrames.data(), XAUDIO_NUM_SAMPLES);
                    handledByIosAudio = true;
                }
            }
        }
#endif

        if (!handledByIosAudio)
        {
            for (size_t i = 0; i < XAUDIO_NUM_SAMPLES; i++)
            {
                float ch0 = floatSamples[0 * XAUDIO_NUM_SAMPLES + i];
                float ch1 = floatSamples[1 * XAUDIO_NUM_SAMPLES + i];
                float ch2 = floatSamples[2 * XAUDIO_NUM_SAMPLES + i];
                float ch3 = floatSamples[3 * XAUDIO_NUM_SAMPLES + i];
                float ch4 = floatSamples[4 * XAUDIO_NUM_SAMPLES + i];
                float ch5 = floatSamples[5 * XAUDIO_NUM_SAMPLES + i];

                float samp0 = (ch0 + ch2 * 0.75f + ch4) * volume;
                float samp1 = (ch1 + ch2 * 0.75f + ch5) * volume;

                audioFrames[i * 2 + 0] = isnan(samp0) ? 0.0f : samp0;
                audioFrames[i * 2 + 1] = isnan(samp1) ? 0.0f : samp1;
            }

            g_driver->Put(audioFrames.data(), XAUDIO_NUM_SAMPLES);
        }'''
        assert old_submit_2ch in amsrc, "Failed to locate 2ch XAudioSubmitRenderDriverFrame block in apu/audio.cpp"
        amsrc = amsrc.replace(old_submit_2ch, new_submit_2ch, 1)

        old_submit_6ch = '''        std::array<float, XAUDIO_NUM_CHANNELS * XAUDIO_NUM_SAMPLES> audioFrames;

        for (size_t i = 0; i < XAUDIO_NUM_SAMPLES; i++)
        {
            for (size_t j = 0; j < XAUDIO_NUM_CHANNELS; j++)
            {
                float samp = floatSamples[j * XAUDIO_NUM_SAMPLES + i] * volume;
                audioFrames[i * XAUDIO_NUM_CHANNELS + j] = isnan(samp) ? 0.0f : samp;
            }
        }

        g_driver->Put(audioFrames.data(), XAUDIO_NUM_SAMPLES);'''
        new_submit_6ch = '''        std::array<float, XAUDIO_NUM_CHANNELS * XAUDIO_NUM_SAMPLES> audioFrames;
        bool handledByIosAudio = false;

#if defined(MARATHON_IOS_PORT)
        {
            std::array<float, XAUDIO_NUM_CHANNELS * XAUDIO_NUM_SAMPLES> planar6;
            for (size_t j = 0; j < XAUDIO_NUM_CHANNELS; j++)
            {
                for (size_t i = 0; i < XAUDIO_NUM_SAMPLES; i++)
                {
                    float raw = floatSamples[j * XAUDIO_NUM_SAMPLES + i];
                    float s = raw * volume;
                    planar6[j * XAUDIO_NUM_SAMPLES + i] = isnan(s) ? 0.0f : s;
                }
            }
            // Always feed the lock-free 5.1 Acoustic-to-Haptics DSP (even when 3D Audio is Off)
            MarathonIOS_FeedAudioHaptics(planar6.data(), XAUDIO_NUM_SAMPLES);

            if (MarathonIOS_GetSpatialAudioMode() != MARATHON_AUDIO_3D_OFF)
            {
                std::array<float, 2 * XAUDIO_NUM_SAMPLES> stereoOut{};
                if (MarathonIOS_ProcessXAudioFrame(planar6.data(), XAUDIO_NUM_SAMPLES, stereoOut.data()))
                {
                    audioFrames.fill(0.0f);
                    for (size_t i = 0; i < XAUDIO_NUM_SAMPLES; i++)
                    {
                        audioFrames[i * XAUDIO_NUM_CHANNELS + 0] = stereoOut[i * 2 + 0];
                        audioFrames[i * XAUDIO_NUM_CHANNELS + 1] = stereoOut[i * 2 + 1];
                    }
                    g_driver->Put(audioFrames.data(), XAUDIO_NUM_SAMPLES);
                    handledByIosAudio = true;
                }
            }
        }
#endif

        if (!handledByIosAudio)
        {
            for (size_t i = 0; i < XAUDIO_NUM_SAMPLES; i++)
            {
                for (size_t j = 0; j < XAUDIO_NUM_CHANNELS; j++)
                {
                    float samp = floatSamples[j * XAUDIO_NUM_SAMPLES + i] * volume;
                    audioFrames[i * XAUDIO_NUM_CHANNELS + j] = isnan(samp) ? 0.0f : samp;
                }
            }

            g_driver->Put(audioFrames.data(), XAUDIO_NUM_SAMPLES);
        }'''
        if old_submit_6ch in amsrc:
            amsrc = amsrc.replace(old_submit_6ch, new_submit_6ch, 1)

        aud_main_p.write_text(amsrc, encoding="utf-8")
        print("Patched apu/audio.cpp: USER_INTERACTIVE QoS + 400us precision pacing + suspend pause + iOS SDL3 audio guard + 3D Audio 5.1->Stereo DSP hook.")

# 9. kernel/heap.cpp: return freed >=64KB interior pages back to iOS Jetsam via madvise(MADV_FREE) without touching o1heap headers
heap_p = pathlib.Path(sys.argv[9])
if heap_p.exists():
    hsrc = heap_p.read_text(encoding="utf-8")
    if "MARATHON_IOS_JETSAM_DISCARD" not in hsrc:
        assert '#include "xdm.h"' in hsrc, "Failed to locate #include \\"xdm.h\\" in kernel/heap.cpp"
        hsrc = hsrc.replace(
            '#include "xdm.h"',
            '#include "xdm.h"\\n'
            '#if defined(MARATHON_IOS_PORT)\\n'
            '#include <cstdint>\\n'
            '#include <sys/mman.h>\\n'
            '// MARATHON_IOS_JETSAM_DISCARD: reclaim interior 16KB pages of freed >=64KB blocks for iOS Jetsam\\n'
            '// Skips the first 64 bytes so o1heap fragment headers & intrusive free-list pointers are NEVER touched.\\n'
            'static inline void MarathonIOSDiscardFreedPages(void* rawPtr, size_t payloadSize)\\n'
            '{\\n'
            '    if (!rawPtr || payloadSize < 65536) return;\\n'
            '    constexpr uintptr_t kPageSize = 16384;\\n'
            '    const uintptr_t start = (reinterpret_cast<uintptr_t>(rawPtr) + 64u + (kPageSize - 1u)) & ~(kPageSize - 1u);\\n'
            '    const uintptr_t end = (reinterpret_cast<uintptr_t>(rawPtr) + payloadSize) & ~(kPageSize - 1u);\\n'
            '    if (end > start)\\n'
            '    {\\n'
            '        madvise(reinterpret_cast<void*>(start), static_cast<size_t>(end - start), MADV_FREE);\\n'
            '    }\\n'
            '}\\n'
            '#endif',
            1
        )
        old_heap_methods = '''void Heap::Init()
{
    heap = o1heapInit(g_memory.Translate(0x20000), RESERVED_BEGIN - 0x20000);
    physicalHeap = o1heapInit(g_memory.Translate(RESERVED_END), 0x100000000 - RESERVED_END);
}

void* Heap::Alloc(size_t size)
{
    std::lock_guard lock(mutex);

    return o1heapAllocate(heap, std::max<size_t>(1, size));
}

void* Heap::AllocPhysical(size_t size, size_t alignment)
{
    size = std::max<size_t>(1, size);
    alignment = alignment == 0 ? 0x1000 : std::max<size_t>(16, alignment);

    std::lock_guard lock(physicalMutex);

    void* ptr = o1heapAllocate(physicalHeap, size + alignment);
    size_t aligned = ((size_t)ptr + alignment) & ~(alignment - 1);

    *((void**)aligned - 1) = ptr;
    *((size_t*)aligned - 2) = size + O1HEAP_ALIGNMENT;

    return (void*)aligned;
}

void Heap::Free(void* ptr)
{
    if (ptr >= physicalHeap)
    {
        std::lock_guard lock(physicalMutex);
        o1heapFree(physicalHeap, *((void**)ptr - 1));
    }
    else
    {
        std::lock_guard lock(mutex);
        o1heapFree(heap, ptr);
    }
}'''
        new_heap_methods = '''void Heap::Init()
{
    // MARATHON_IOS_HEAP_SAFE_INIT: idempotent & thread-safe so InstallerWizard / g_renderThread
    // cannot crash with SIGSEGV in Heap::AllocPhysical before KiSystemStartup() runs on fresh installs.
    if (g_memory.base == nullptr)
        return;

    {
        std::lock_guard lock(mutex);
        if (heap == nullptr)
            heap = o1heapInit(g_memory.Translate(0x20000), RESERVED_BEGIN - 0x20000);
    }
    {
        std::lock_guard lock(physicalMutex);
        if (physicalHeap == nullptr)
            physicalHeap = o1heapInit(g_memory.Translate(RESERVED_END), 0x100000000 - RESERVED_END);
    }
}

void* Heap::Alloc(size_t size)
{
    std::lock_guard lock(mutex);
    if (heap == nullptr)
    {
        if (g_memory.base == nullptr)
            return nullptr;
        heap = o1heapInit(g_memory.Translate(0x20000), RESERVED_BEGIN - 0x20000);
        if (heap == nullptr)
            return nullptr;
    }
    return o1heapAllocate(heap, std::max<size_t>(1, size));
}

void* Heap::AllocPhysical(size_t size, size_t alignment)
{
    size = std::max<size_t>(1, size);
    alignment = alignment == 0 ? 0x1000 : std::max<size_t>(16, alignment);

    std::lock_guard lock(physicalMutex);
    if (physicalHeap == nullptr)
    {
        if (g_memory.base == nullptr)
            return nullptr;
        physicalHeap = o1heapInit(g_memory.Translate(RESERVED_END), 0x100000000 - RESERVED_END);
        if (physicalHeap == nullptr)
            return nullptr;
    }
    void* ptr = o1heapAllocate(physicalHeap, size + alignment);
    if (ptr == nullptr)
        return nullptr;
    size_t aligned = ((size_t)ptr + alignment) & ~(alignment - 1);
    *((void**)aligned - 1) = ptr;
    *((size_t*)aligned - 2) = size + O1HEAP_ALIGNMENT;
    return (void*)aligned;
}

void Heap::Free(void* ptr)
{
    if (ptr == nullptr)
        return;

    if (physicalHeap != nullptr && ptr >= physicalHeap)
    {
        std::lock_guard lock(physicalMutex);
        void* rawPtr = *((void**)ptr - 1);
#if defined(MARATHON_IOS_PORT)
        const size_t rawSize = rawPtr ? (*((size_t*)rawPtr - 2) - O1HEAP_ALIGNMENT) : 0;
#endif
        o1heapFree(physicalHeap, rawPtr);
#if defined(MARATHON_IOS_PORT)
        MarathonIOSDiscardFreedPages(rawPtr, rawSize);
#endif
    }
    else if (heap != nullptr)
    {
        std::lock_guard lock(mutex);
#if defined(MARATHON_IOS_PORT)
        const size_t rawSize = (*((size_t*)ptr - 2) - O1HEAP_ALIGNMENT);
#endif
        o1heapFree(heap, ptr);
#if defined(MARATHON_IOS_PORT)
        MarathonIOSDiscardFreedPages(ptr, rawSize);
#endif
    }
}'''
        assert old_heap_methods in hsrc, "Failed to locate Heap::Init/Alloc/AllocPhysical/Free in kernel/heap.cpp"
        hsrc = hsrc.replace(old_heap_methods, new_heap_methods, 1)
        heap_p.write_text(hsrc, encoding="utf-8")
        print("Patched kernel/heap.cpp: idempotent lazy Heap::Init + null-safe AllocPhysical + 16KB interior MADV_FREE Jetsam reclamation.")

# 10. cpu/guest_thread.cpp: pin PowerPC guest threads to A18 Pro P-cores (QOS_CLASS_USER_INTERACTIVE) + ObjC autorelease pool guard
gt_p = pathlib.Path(sys.argv[10])
if gt_p.exists():
    gtsrc = gt_p.read_text(encoding="utf-8")
    if "MARATHON_IOS_QOS_THREAD" not in gtsrc:
        assert '#include "ppc_context.h"' in gtsrc, "Failed to locate #include \\"ppc_context.h\\" in cpu/guest_thread.cpp"
        gtsrc = gtsrc.replace(
            '#include "ppc_context.h"',
            '#include "ppc_context.h"\\n'
            '#if defined(MARATHON_IOS_PORT)\\n'
            '#include <pthread/qos.h>\\n'
            'extern "C" bool MarathonIOS_IsModRuntimeActive(void);\\n'
            'extern "C" void* objc_autoreleasePoolPush(void);\\n'
            'extern "C" void objc_autoreleasePoolPop(void*);\\n'
            '#endif',
            1
        )
        old_gt_start = '''uint32_t GuestThread::Start(const GuestThreadParams& params)
{
    const auto procMask = (uint8_t)(params.flags >> 24);'''
        new_gt_start = '''uint32_t GuestThread::Start(const GuestThreadParams& params)
{
#if defined(MARATHON_IOS_PORT)
    // MARATHON_IOS_QOS_THREAD: schedule PowerPC guest threads on Apple Silicon P-cores + drain ObjC autorelease pool on exit.
    // On Mod path, auxiliary Xbox 360 worker threads (CRI/audio/streaming) use USER_INITIATED so they never preempt main & g_renderThread on A18 Pro's 2 P-cores!
    if (MarathonIOS_IsModRuntimeActive() && (params.value != 0 || params.flags != 0))
    {
        pthread_set_qos_class_self_np(QOS_CLASS_USER_INITIATED, 0);
    }
    else
    {
        pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE, 0);
    }
    struct IOSAutoreleaseGuard {
        void* pool;
        IOSAutoreleaseGuard() : pool(objc_autoreleasePoolPush()) {}
        ~IOSAutoreleaseGuard() { if (pool) objc_autoreleasePoolPop(pool); }
    } iosPoolGuard;
#endif
    const auto procMask = (uint8_t)(params.flags >> 24);'''
        assert old_gt_start in gtsrc, "Failed to locate GuestThread::Start in cpu/guest_thread.cpp"
        gtsrc = gtsrc.replace(old_gt_start, new_gt_start, 1)
        gt_p.write_text(gtsrc, encoding="utf-8")
        print("Patched cpu/guest_thread.cpp: Apple Silicon P-core QoS + ObjC autorelease pool guard.")

# 6i. kernel/xam.cpp: thread-safe gListeners + null/invalid handle guard in XNotifyGetNext & XamNotifyCreateListener (fixes SIGSEGV in __imp__XNotifyGetNext+64)
xam_p = pathlib.Path(sys.argv[12])
if xam_p.exists():
    xsrc = xam_p.read_text(encoding="utf-8")
    if "MARATHON_IOS_XNOTIFY_SAFE" not in xsrc:
        old_glisteners = 'std::unordered_set<XamListener*> gListeners{};'
        new_glisteners = '''// MARATHON_IOS_XNOTIFY_SAFE: mutex + live-set handle validation prevents SIGSEGV on null/stale XNotify handles
static Mutex gListenersMutex{};
std::unordered_set<XamListener*> gListeners{};'''
        assert old_glisteners in xsrc, "Failed to locate gListeners in kernel/xam.cpp"
        xsrc = xsrc.replace(old_glisteners, new_glisteners, 1)

        old_ctor_dtor = '''XamListener::XamListener()
{
    gListeners.insert(this);
}

XamListener::~XamListener()
{
    gListeners.erase(this);
}'''
        new_ctor_dtor = '''XamListener::XamListener()
{
    std::lock_guard lock(gListenersMutex);
    gListeners.insert(this);
}

XamListener::~XamListener()
{
    std::lock_guard lock(gListenersMutex);
    gListeners.erase(this);
}'''
        assert old_ctor_dtor in xsrc, "Failed to locate XamListener ctor/dtor in kernel/xam.cpp"
        xsrc = xsrc.replace(old_ctor_dtor, new_ctor_dtor, 1)

        old_create_listener = '''uint32_t XamNotifyCreateListener(uint64_t qwAreas)
{
    auto* listener = CreateKernelObject<XamListener>();

    listener->areas = qwAreas;

    return GetKernelHandle(listener);
}'''
        new_create_listener = '''uint32_t XamNotifyCreateListener(uint64_t qwAreas)
{
    auto* listener = CreateKernelObject<XamListener>();
    if (!listener)
        return 0;

    listener->areas = qwAreas;

    return GetKernelHandle(listener);
}'''
        assert old_create_listener in xsrc, "Failed to locate XamNotifyCreateListener in kernel/xam.cpp"
        xsrc = xsrc.replace(old_create_listener, new_create_listener, 1)

        old_enqueue_event = '''void XamNotifyEnqueueEvent(uint32_t dwId, uint32_t dwParam)
{
    for (const auto& listener : gListeners)
    {
        if (((1 << MSG_AREA(dwId)) & listener->areas) == 0)
            continue;

        listener->notifications.emplace_back(dwId, dwParam);
    }
}'''
        new_enqueue_event = '''void XamNotifyEnqueueEvent(uint32_t dwId, uint32_t dwParam)
{
    std::lock_guard lock(gListenersMutex);
    for (const auto& listener : gListeners)
    {
        if (!listener || ((1ULL << MSG_AREA(dwId)) & listener->areas) == 0)
            continue;

        listener->notifications.emplace_back(dwId, dwParam);
    }
}'''
        assert old_enqueue_event in xsrc, "Failed to locate XamNotifyEnqueueEvent in kernel/xam.cpp"
        xsrc = xsrc.replace(old_enqueue_event, new_enqueue_event, 1)

        old_get_next = '''bool XNotifyGetNext(uint32_t hNotification, uint32_t dwMsgFilter, be<uint32_t>* pdwId, be<uint32_t>* pParam)
{
    auto& listener = *GetKernelObject<XamListener>(hNotification);'''
        new_get_next = '''bool XNotifyGetNext(uint32_t hNotification, uint32_t dwMsgFilter, be<uint32_t>* pdwId, be<uint32_t>* pParam)
{
    if (hNotification == 0 || hNotification == GUEST_INVALID_HANDLE_VALUE || hNotification >= PPC_MEMORY_SIZE)
        return false;

    std::lock_guard lock(gListenersMutex);
    auto* pListener = GetKernelObject<XamListener>(hNotification);
    if (!pListener || gListeners.find(pListener) == gListeners.end())
        return false;

    auto& listener = *pListener;'''
        assert old_get_next in xsrc, "Failed to locate XNotifyGetNext in kernel/xam.cpp"
        xsrc = xsrc.replace(old_get_next, new_get_next, 1)

        xam_p.write_text(xsrc, encoding="utf-8")
        print("Patched kernel/xam.cpp: thread-safe gListenersMutex + null/stale handle guard in XNotifyGetNext.")
PY_PATHS

echo "==> [7/8] Patch thirdparty/plume (UIKit CAMetalLayer landscape fix + ProMotion), SDL3 UIKit LiveContainer layout/rotation, game_window.cpp e video.cpp..."
python3 - \\
  "\${UPSTREAM_DIR}/thirdparty/plume/plume_apple.mm" \\
  "\${UPSTREAM_DIR}/thirdparty/plume/plume_metal.cpp" \\
  "\${UPSTREAM_DIR}/thirdparty/plume/CMakeLists.txt" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/ui/game_window.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/gpu/video.cpp" \\
  "\${UPSTREAM_DIR}/thirdparty/SDL/src/video/uikit/SDL_uikitvideo.m" \\
  "\${UPSTREAM_DIR}/thirdparty/SDL/src/video/uikit/SDL_uikitmetalview.m" \\
  "\${UPSTREAM_DIR}/thirdparty/SDL/src/video/uikit/SDL_uikitwindow.m" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/gpu/resources.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/gpu/texture_loader.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/gpu/pipeline_precompile.cpp" << 'PY_PLUME'
import sys, pathlib

mm = pathlib.Path(sys.argv[1])
metal_cpp = pathlib.Path(sys.argv[2])
cm = pathlib.Path(sys.argv[3])
gw_cpp = pathlib.Path(sys.argv[4])
vid_cpp = pathlib.Path(sys.argv[5])
sdl_uikit = pathlib.Path(sys.argv[6])
sdl_metalview = pathlib.Path(sys.argv[7])
sdl_window = pathlib.Path(sys.argv[8])
res_cpp = pathlib.Path(sys.argv[9])
tex_loader_cpp = pathlib.Path(sys.argv[10])
pipe_precompile_cpp = pathlib.Path(sys.argv[11])

# 1. plume_apple.mm: UIKit + CAMetalLayer real bounds*contentsScale (fixes LiveContainer portrait-squished half-screen!)
if mm.exists():
    src = mm.read_text(encoding="utf-8")
    if "MARATHON_PLUME_IOS_UIKIT" not in src:
        ios_impl = r'''#include <TargetConditionals.h>
#if TARGET_OS_IOS && !TARGET_OS_MACCATALYST
#define MARATHON_PLUME_IOS_UIKIT 1
#include "plume_apple.h"
#import <Foundation/Foundation.h>
#import <UIKit/UIKit.h>
#import <QuartzCore/QuartzCore.h>
#import <Metal/Metal.h>
#include <cmath>
#include <atomic>

extern "C" double MarathonIOS_GetEffectiveContentScale(double nativeScale);
extern "C" float MarathonIOS_GetOutputResolutionScale(void);
extern "C" void MarathonIOS_PerfLogEvent(const char* tag, const char* msg);
extern "C" bool MarathonIOS_MetalFXResizeLayerAtomically(void* metalLayerPtr, double contentScale, uint32_t width, uint32_t height);
extern "C" bool MarathonIOS_IsTVModeActive(void);
extern "C" bool MarathonIOS_IsFoldableDevice(void);
extern "C" bool MarathonIOS_GetDuoSeatedGameViewportRect(float* outX, float* outY, float* outW, float* outH);

namespace plume {

void presentIOSDrawable(void *drawablePtr, int targetFps) {
    (void)targetFps;
    id<MTLDrawable> drawable = (__bridge id<MTLDrawable>)drawablePtr;
    if (!drawable) return;
    // CRITICAL: Always call plain [drawable present]!
    // Using presentAfterMinimumDuration stacked on top of the CPU frame pacer stalls CoreAnimation's
    // 3-drawable ring across VBlanks and collapses 60 FPS -> 33-40 FPS!
    [drawable present];
}

void presentIOSDrawableOnCommandBuffer(void *cmdBufPtr, void *drawablePtr) {
    id<MTLCommandBuffer> cb = (__bridge id<MTLCommandBuffer>)cmdBufPtr;
    id<MTLDrawable> drawable = (__bridge id<MTLDrawable>)drawablePtr;
    if (!cb || !drawable) return;
    // Native kernel-scheduled Metal presentation: eliminates userspace GCD scheduled-handler thread hop
    // and links IOAccelerator GPU completion directly into CoreAnimation's display queue!
    [cb presentDrawable:drawable];
}

double getIOSCommandBufferGpuMs(void *cmdBufPtr) {
    id<MTLCommandBuffer> cb = (__bridge id<MTLCommandBuffer>)cmdBufPtr;
    if (!cb) return 0.0;
    const double gs = cb.GPUStartTime;
    const double ge = cb.GPUEndTime;
    return (ge > gs) ? ((ge - gs) * 1000.0) : 0.0;
}

bool getIOSDeviceSupportsBC(void *devicePtr) {
    if (!devicePtr) return false;
    id<MTLDevice> dev = (__bridge id<MTLDevice>)devicePtr;
    if (@available(iOS 16.4, *)) {
        if ([dev respondsToSelector:@selector(supportsBCTextureCompression)]) {
            return dev.supportsBCTextureCompression ? true : false;
        }
    }
    return false;
}

RenderDeviceVendor getRenderDeviceVendor(uint64_t) {
    return RenderDeviceVendor::APPLE;
}

static CGFloat getIOSNativeScaleFactor(UIWindow *uiWindow) {
#ifdef PLUME_APPLE_RETINA_ENABLED
    UIScreen *screen = nil;
    if (@available(iOS 13.0, *)) {
        if (uiWindow && uiWindow.windowScene && uiWindow.windowScene.screen) {
            screen = uiWindow.windowScene.screen;
        }
    }
    if (!screen) screen = uiWindow ? uiWindow.screen : nil;
    if (!screen) screen = [UIScreen mainScreen];
    CGFloat native = screen ? screen.nativeScale : 1.0;
    return (native > 0.0) ? native : 1.0;
#else
    (void)uiWindow;
    return 1.0;
#endif
}

static CGFloat getIOSScaleFactor(UIWindow *uiWindow) {
#ifdef PLUME_APPLE_RETINA_ENABLED
    // Dynamic OutputResolutionScale (0.45..1.00 of native Retina scale) controls swapchain pixel budget
    // cleanly while CAMetalLayer.contentsScale stays strictly at screen.nativeScale (Apple best practice!).
    CGFloat native = getIOSNativeScaleFactor(uiWindow);
    return (CGFloat)MarathonIOS_GetEffectiveContentScale((double)native);
#else
    (void)uiWindow;
    return 1.0;
#endif
}

static std::atomic<uint32_t> g_iosMetalCachedW{0};
static std::atomic<uint32_t> g_iosMetalCachedH{0};
static std::atomic<bool> g_iosMetalSyncPending{false};
static std::atomic<double> g_iosMetalLastSyncSec{0.0};
static std::atomic<float> g_iosLastSyncedOutScale{0.0f};

extern "C" void MarathonIOS_ResetMetalLayerCache(void) {
    g_iosMetalCachedW.store(0, std::memory_order_release);
    g_iosMetalCachedH.store(0, std::memory_order_release);
    g_iosMetalLastSyncSec.store(0.0, std::memory_order_release);
}

// Safely syncs UIWindow + SDL_uikitmetalview + CAMetalLayer on main thread (handles both iPhone LiveContainer & AirPlay/HDMI TV Mode!)
static void syncIOSMetalViewOnMainThread(CAMetalLayer *metalLayer) {
    if (!metalLayer) return;

    UIView *metalView = [metalLayer.delegate isKindOfClass:[UIView class]] ? (UIView *)metalLayer.delegate : nil;
    UIWindow *win = metalView ? metalView.window : nil;
    UIWindowScene *winScene = nil;
    if (@available(iOS 13.0, *)) {
        winScene = win ? win.windowScene : nil;
    }
    UIScreen *scr = (winScene && winScene.screen) ? winScene.screen : ((win && win.screen) ? win.screen : [UIScreen mainScreen]);
    const bool isExtSceneRole = (winScene != nil && ![winScene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]);
    const bool isTVExternal = MarathonIOS_IsTVModeActive() && (win != nil) &&
                              (isExtSceneRole || (scr != nil && scr != [UIScreen mainScreen]));

    if (@available(iOS 13.0, *)) {
        UIWindowScene *scene = win ? win.windowScene : nil;
        if (scene) {
            CGRect sceneBounds = scene.coordinateSpace.bounds;
            // On iOS 16+ inside LiveContainer, host phone scene may still be Portrait right after launch; gently request Landscape.
            // Never request forced Landscape on an external AirPlay/HDMI TV scene OR on confirmed foldable iPhone Duo hardware!
            if (!isTVExternal && !MarathonIOS_IsFoldableDevice()) {
                if (@available(iOS 16.0, *)) {
                    if (sceneBounds.size.height > sceneBounds.size.width) {
                        static int s_rotateAttempts = 0;
                        static CFAbsoluteTime s_lastRotateReq = 0.0;
                        CFAbsoluteTime now = CFAbsoluteTimeGetCurrent();
                        if (s_rotateAttempts < 5 && (now - s_lastRotateReq) >= 0.35) {
                            s_rotateAttempts++;
                            s_lastRotateReq = now;
                            if (win.rootViewController) {
                                [win.rootViewController setNeedsUpdateOfSupportedInterfaceOrientations];
                            }
                            UIWindowSceneGeometryPreferencesIOS *prefs =
                                [[UIWindowSceneGeometryPreferencesIOS alloc] initWithInterfaceOrientations:UIInterfaceOrientationMaskLandscape];
                            [scene requestGeometryUpdateWithPreferences:prefs errorHandler:^(NSError *error) {
                                (void)error;
                            }];
                        }
                    }
                }
            }
            // Keep UIWindow.frame aligned with UIWindowScene.coordinateSpace.bounds (never stuck at Portrait 402x874 on Landscape 874x402!)
            if (sceneBounds.size.width > 0 && sceneBounds.size.height > 0 &&
                !CGRectEqualToRect(win.frame, sceneBounds)) {
                win.frame = sceneBounds;
                [win setNeedsLayout];
                [win layoutIfNeeded];
            }
        }
    }

    // Never mutate metalLayer.frame directly on a UIView-backed layer; update via UIView when unrotated.
    if (metalView && metalView.superview && CGAffineTransformIsIdentity(metalView.transform)) {
        CGRect targetFrame = metalView.superview.bounds;
        float duoX = 0.0f, duoY = 0.0f, duoW = 0.0f, duoH = 0.0f;
        if (!isTVExternal && MarathonIOS_GetDuoSeatedGameViewportRect(&duoX, &duoY, &duoW, &duoH)) {
            targetFrame = CGRectMake((CGFloat)duoX, (CGFloat)duoY, (CGFloat)duoW, (CGFloat)duoH);
        }
        if (targetFrame.size.width > 0 && targetFrame.size.height > 0 &&
            !CGRectEqualToRect(metalView.frame, targetFrame)) {
            metalView.frame = targetFrame;
            [metalView setNeedsLayout];
            [metalView layoutIfNeeded];
        }
    }

    CGRect bounds = metalView ? metalView.bounds : metalLayer.bounds;
    CGFloat nativeScale = isTVExternal ? ((scr && scr.scale > 0.0) ? scr.scale : 1.0) : getIOSNativeScaleFactor(win);
    CGFloat drawScale = isTVExternal ? nativeScale : getIOSScaleFactor(win);
    if (drawScale <= 0.0) drawScale = 1.0;
    // Always enforce triple buffering (3 drawables) on ALL on-device iOS screens (60Hz & 120Hz ProMotion)!
    // When UIKit touch controls are visible over CAMetalLayer, backboardd must GPU-composite them: with only
    // 2 drawables, nextDrawable() stalls for 2 VBlanks (33.3ms -> 40 FPS) on 60Hz iPhones (e.g. iPhone 12 Pro)!
    // ALWAYS keep framebufferOnly = YES + opaque = YES for full Apple Silicon AFBC & Direct-to-Display scanout!
    if (!isTVExternal && metalLayer.maximumDrawableCount != 3) {
        metalLayer.maximumDrawableCount = 3;
    }
    if (!metalLayer.framebufferOnly) {
        metalLayer.framebufferOnly = YES;
    }
    if (!metalLayer.opaque) {
        metalLayer.opaque = YES;
    }

    double rawW = (double)bounds.size.width * (double)drawScale;
    double rawH = (double)bounds.size.height * (double)drawScale;
    if (isTVExternal && rawW > 1920.0) {
        // 1080p cap on external 4K TVs -> prevents Jetsam OOM & preserves locked 60 FPS!
        const double factor = 1920.0 / rawW;
        rawW = 1920.0;
        rawH = std::round(rawH * factor);
    }
    uint32_t w = (uint32_t)std::lround(rawW);
    uint32_t h = (uint32_t)std::lround(rawH);
    if (w > 0 && h > 0) {
        CGSize expected = CGSizeMake((CGFloat)w, (CGFloat)h);
        const bool scaleChanged = (std::fabs((double)metalLayer.contentsScale - (double)nativeScale) > 0.001);
        const bool sizeChanged = !CGSizeEqualToSize(metalLayer.drawableSize, expected);
        if (scaleChanged || sizeChanged) {
            // Keep CAMetalLayer.contentsScale strictly at nativeScale while scaling ONLY drawableSize!
            const bool bridged = MarathonIOS_MetalFXResizeLayerAtomically((__bridge void *)metalLayer, (double)nativeScale, w, h);
            if (sizeChanged) {
                char msg[192];
                std::snprintf(msg, sizeof(msg), "CAMetalLayer drawableSize -> %ux%u (tv=%d bounds=%.0fx%.0fpt native=%.2f drawScale=%.2f outScale=%.2f maxDrw=%lu bridge=%d)",
                              w, h, isTVExternal ? 1 : 0, bounds.size.width, bounds.size.height, (double)nativeScale, (double)drawScale,
                              (double)MarathonIOS_GetOutputResolutionScale(),
                              (unsigned long)metalLayer.maximumDrawableCount,
                              bridged ? 1 : 0);
                MarathonIOS_PerfLogEvent("SWAPCHAIN", msg);
            }
        }
        g_iosMetalCachedW.store(w, std::memory_order_release);
        g_iosMetalCachedH.store(h, std::memory_order_release);
    }
    g_iosLastSyncedOutScale.store(MarathonIOS_GetOutputResolutionScale(), std::memory_order_release);
}

void getIOSMetalLayerSize(void *layerPtr, uint32_t &dstWidth, uint32_t &dstHeight) {
    CAMetalLayer *metalLayer = (__bridge CAMetalLayer *)layerPtr;
    if (!metalLayer) {
        dstWidth = 0;
        dstHeight = 0;
        return;
    }

    if ([NSThread isMainThread]) {
        syncIOSMetalViewOnMainThread(metalLayer);
    } else {
        // Once cached and landscape, throttle main-thread UIKit layout sync to 0.5 Hz (2.0s) to avoid
        // waking the UIKit main RunLoop mid-frame; still reacts immediately on OutputResolutionScale change!
        const uint32_t cw = g_iosMetalCachedW.load(std::memory_order_relaxed);
        const uint32_t ch = g_iosMetalCachedH.load(std::memory_order_relaxed);
        const bool hasLandscapeCache = (cw > 0 && ch > 0 && cw >= ch);
        const float curOutScale = MarathonIOS_GetOutputResolutionScale();
        const bool scaleChanged = (std::fabs(curOutScale - g_iosLastSyncedOutScale.load(std::memory_order_acquire)) > 0.005f);
        const double nowSec = CFAbsoluteTimeGetCurrent();
        const double lastSec = g_iosMetalLastSyncSec.load(std::memory_order_relaxed);
        const double intervalSec = hasLandscapeCache ? 2.0 : 0.25;
        if (cw == 0 || ch == 0 || scaleChanged || (nowSec - lastSec) >= intervalSec) {
            bool expected = false;
            if (g_iosMetalSyncPending.compare_exchange_strong(expected, true, std::memory_order_acq_rel)) {
                g_iosMetalLastSyncSec.store(nowSec, std::memory_order_relaxed);
                dispatch_async(dispatch_get_main_queue(), ^{
                    syncIOSMetalViewOnMainThread(metalLayer);
                    g_iosMetalSyncPending.store(false, std::memory_order_release);
                });
            }
        }
    }

    uint32_t w = g_iosMetalCachedW.load(std::memory_order_acquire);
    uint32_t h = g_iosMetalCachedH.load(std::memory_order_acquire);
    if (w == 0 || h == 0) {
        CGSize ds = metalLayer.drawableSize;
        w = (uint32_t)std::lround(ds.width);
        h = (uint32_t)std::lround(ds.height);
        if (w == 0 || h == 0) {
            CGRect b = metalLayer.bounds;
            CGFloat sc = metalLayer.contentsScale > 0.0 ? metalLayer.contentsScale : 1.0;
            w = (uint32_t)std::lround(b.size.width * sc);
            h = (uint32_t)std::lround(b.size.height * sc);
        }
    }
    dstWidth = w;
    dstHeight = h;
}

static void readIOSWindowMetrics(void *windowHandle, CocoaWindowAttributes &outAttrs, int &outRefreshRate) {
    UIWindow *uiWindow = (__bridge UIWindow *)windowHandle;
    UIScreen *screen = nil;
    if (@available(iOS 13.0, *)) {
        if (uiWindow && uiWindow.windowScene && uiWindow.windowScene.screen) {
            screen = uiWindow.windowScene.screen;
        }
    }
    if (!screen) screen = uiWindow ? uiWindow.screen : nil;
    if (!screen) screen = [UIScreen mainScreen];
    // Prefer rootViewController.view.bounds -> UIWindowScene.coordinateSpace.bounds -> uiWindow.bounds (never stale UIScreen.mainScreen.bounds on fold/unfold!)
    CGRect bounds = CGRectZero;
    if (uiWindow && uiWindow.rootViewController && uiWindow.rootViewController.view) {
        bounds = uiWindow.rootViewController.view.bounds;
    }
    if (bounds.size.width <= 0 || bounds.size.height <= 0) {
        if (@available(iOS 13.0, *)) {
            if (uiWindow && uiWindow.windowScene) {
                bounds = uiWindow.windowScene.coordinateSpace.bounds;
            }
        }
    }
    if (bounds.size.width <= 0 || bounds.size.height <= 0) {
        bounds = uiWindow ? uiWindow.bounds : (screen ? screen.bounds : CGRectMake(0, 0, 1280, 720));
    }
    CGFloat scale = getIOSScaleFactor(uiWindow);
    outAttrs.x = (int)std::lround(bounds.origin.x);
    outAttrs.y = (int)std::lround(bounds.origin.y);
    outAttrs.width = (int)std::lround(bounds.size.width * scale);
    outAttrs.height = (int)std::lround(bounds.size.height * scale);
    outRefreshRate = screen ? (int)[screen maximumFramesPerSecond] : 60;
    if (outRefreshRate <= 0) outRefreshRate = 60;
}

CocoaWindow::CocoaWindow(void *window)
    : windowHandle(window), cachedRefreshRate(60) {
    cachedAttributes = {0, 0, 1280, 720};
    if ([NSThread isMainThread]) {
        int hz = 60;
        readIOSWindowMetrics(windowHandle, cachedAttributes, hz);
        cachedRefreshRate.store(hz);
    } else {
        updateWindowAttributesInternal(true);
        updateRefreshRateInternal(true);
    }
}

CocoaWindow::~CocoaWindow() {}

void CocoaWindow::updateWindowAttributesInternal(bool forceSync) {
    auto updateBlock = ^{
        CocoaWindowAttributes attrs{};
        int hz = 60;
        readIOSWindowMetrics(windowHandle, attrs, hz);
        std::lock_guard<std::mutex> lock(attributesMutex);
        cachedAttributes = attrs;
        cachedRefreshRate.store(hz);
    };
    if (forceSync) {
        dispatch_sync(dispatch_get_main_queue(), updateBlock);
    } else {
        dispatch_async(dispatch_get_main_queue(), updateBlock);
    }
}

void CocoaWindow::updateRefreshRateInternal(bool forceSync) {
    auto updateBlock = ^{
        UIWindow *uiWindow = (__bridge UIWindow *)windowHandle;
        UIScreen *screen = uiWindow ? uiWindow.screen : [UIScreen mainScreen];
        int hz = screen ? (int)[screen maximumFramesPerSecond] : 60;
        cachedRefreshRate.store(hz > 0 ? hz : 60);
    };
    if (forceSync) {
        dispatch_sync(dispatch_get_main_queue(), updateBlock);
    } else {
        dispatch_async(dispatch_get_main_queue(), updateBlock);
    }
}

void CocoaWindow::getWindowAttributes(CocoaWindowAttributes *attributes) const {
    if (!attributes) return;
    if ([NSThread isMainThread]) {
        CocoaWindowAttributes attrs{};
        int hz = 60;
        readIOSWindowMetrics(windowHandle, attrs, hz);
        std::lock_guard<std::mutex> lock(attributesMutex);
        const_cast<CocoaWindow *>(this)->cachedAttributes = attrs;
        const_cast<CocoaWindow *>(this)->cachedRefreshRate.store(hz);
        *attributes = attrs;
    } else {
        {
            std::lock_guard<std::mutex> lock(attributesMutex);
            *attributes = cachedAttributes;
        }
        const_cast<CocoaWindow *>(this)->updateWindowAttributesInternal(false);
    }
}

int CocoaWindow::getRefreshRate() const {
    if ([NSThread isMainThread]) {
        UIWindow *uiWindow = (__bridge UIWindow *)windowHandle;
        UIScreen *screen = uiWindow ? uiWindow.screen : [UIScreen mainScreen];
        int hz = screen ? (int)[screen maximumFramesPerSecond] : 60;
        if (hz <= 0) hz = 60;
        const_cast<CocoaWindow *>(this)->cachedRefreshRate.store(hz);
        return hz;
    }
    int rate = cachedRefreshRate.load();
    const_cast<CocoaWindow *>(this)->updateRefreshRateInternal(false);
    return rate > 0 ? rate : 60;
}

void CocoaWindow::toggleFullscreen() {
    // iOS apps always run fullscreen inside UIWindowScene.
}

} // namespace plume
#else
'''
        mm.write_text(ios_impl + src + "\\n#endif\\n", encoding="utf-8")
        print("Patched thirdparty/plume/plume_apple.mm with CAMetalLayer real pixel sizing + UIKit ProMotion.")

# 2. plume_metal.cpp: guard macOS-only Metal APIs + read CAMetalLayer size + sync actual nextDrawable texture size on iOS
if metal_cpp.exists():
    msrc = metal_cpp.read_text(encoding="utf-8")
    if "MARATHON_PLUME_IOS_METAL_PATCH" not in msrc:
        import re
        assert "namespace plume {" in msrc, "Failed to locate namespace plume in plume_metal.cpp"
        # Phase 3.5 Mod-path hooks on untouched upstream Metal-cpp calls (safe regexes, zero brittle local-var anchors):
        # 1. Wrap newSamplerState() for Tier >= 2 mipmapped 3D sampler lodMinClamp + maxAnisotropy=1 (2D single-mip UI untouched!)
        msrc, _ios_sampler_cnt = re.subn(
            r"(?P<dev>[A-Za-z0-9_.\\->]+?)->newSamplerState\\(\\s*(?P<desc>[A-Za-z0-9_.\\->]+?)\\s*\\)",
            r"iosCreateSamplerState(\\g<dev>, \\g<desc>)",
            msrc,
        )
        assert _ios_sampler_cnt >= 1, "Failed to locate newSamplerState() calls in plume_metal.cpp"
        # 2. Per-encoder Metal state deduplication on Mod path (pass-through on vanilla)
        _ios_dedup_total = 0
        for _mtl_fn, _ios_helper in (
            ("setRenderPipelineState", "iosDedupSetRenderPipelineState"),
            ("setDepthStencilState", "iosDedupSetDepthStencilState"),
            ("setCullMode", "iosDedupSetCullMode"),
            ("setFrontFacingWinding", "iosDedupSetFrontFacingWinding"),
            ("setViewport", "iosDedupSetViewport"),
            ("setViewports", "iosDedupSetViewports"),
            ("setScissorRect", "iosDedupSetScissorRect"),
            ("setScissorRects", "iosDedupSetScissorRects"),
        ):
            msrc, _n = re.subn(
                rf"(?P<indent>[ \\t]*)activeRenderEncoder->{_mtl_fn}\\((?P<args>[^;\\n]+)\\);",
                lambda m, fn=_mtl_fn, helper=_ios_helper: (
                    f"#if !PLUME_MACOS\\n"
                    f"{m.group('indent')}{helper}(activeRenderEncoder, {m.group('args')});\\n"
                    f"#else\\n"
                    f"{m.group('indent')}activeRenderEncoder->{fn}({m.group('args')});\\n"
                    f"#endif"
                ),
                msrc,
            )
            _ios_dedup_total += _n
        assert _ios_dedup_total >= 4, f"Expected >= 4 render encoder state setters in plume_metal.cpp, got {_ios_dedup_total}"

        msrc = msrc.replace(
            "namespace plume {",
            "// MARATHON_PLUME_IOS_METAL_PATCH\\n"
            "#if !PLUME_MACOS\\n"
            "#include <algorithm>\\n"
            "#include <atomic>\\n"
            "#include <chrono>\\n"
            "#include <cstdio>\\n"
            "#include <cstring>\\n"
            "#include <deque>\\n"
            "#include <unordered_map>\\n"
            "#include <vector>\\n"
            "#include \\"ios_bc_decode.h\\"\\n"
            'extern "C" void MarathonIOS_LogLine(const char* tag, const char* msg);\\n'
            'extern "C" bool MarathonIOS_IsAppSuspended(void);\\n'
            'extern "C" int MarathonIOS_GetTargetFPS(void);\\n'
            'extern "C" int MarathonIOS_GetEffectiveTargetFPS(void);\\n'
            'extern "C" void MarathonIOS_PerfRecordPlumePresent(void);\\n'
            'extern "C" void MarathonIOS_PerfRecordPlumeGpuMs(double gpuMs);\\n'
            'extern "C" void MarathonIOS_PerfRecordWaitFenceMs(double waitMs);\\n'
            'extern "C" void MarathonIOS_PerfRecordNextDrawableUs(uint64_t us);\\n'
            'extern "C" void MarathonIOS_PerfRecordMetalStats(uint32_t draws, uint32_t passes, uint32_t keptBarriers, uint32_t splitBarriers);\\n'
            'extern "C" void MarathonIOS_PerfRecordModPassStats(uint32_t drwMain, uint32_t drwZPre, uint32_t drwShdw, uint32_t drwRefl, uint32_t drwPost, uint32_t passMain, uint32_t passZPre, uint32_t passShdw, uint32_t passRefl, uint32_t passPost);\\n'
            'extern "C" void MarathonIOS_PerfRecordModShadowSkip(uint32_t skippedDraws);\\n'
            'extern "C" void MarathonIOS_PerfRecordModShadowCull(uint32_t culledDraws);\\n'
            'extern "C" bool MarathonIOS_IsModRuntimeActive(void);\\n'
            'extern "C" int MarathonIOS_GetModPerfTier(void);\\n'
            'extern "C" int MarathonIOS_GetEffectiveModShadowOverride(void);\\n'
            'extern "C" bool MarathonIOS_MetalFXOwnsPresentation(void);\\n'
            'extern "C" bool MarathonIOS_ConsumeSwapChainResync(void);\\n'
            'extern "C" bool MarathonIOS_MetalFXResizeLayerAtomically(void* metalLayerPtr, double contentScale, uint32_t width, uint32_t height);\\n'
            "#endif\\n"
            "namespace plume {\\n"
            "#if !PLUME_MACOS\\n"
            "    void getIOSMetalLayerSize(void *layerPtr, uint32_t &dstWidth, uint32_t &dstHeight);\\n"
            "    void presentIOSDrawable(void *drawablePtr, int targetFps);\\n"
            "    void presentIOSDrawableOnCommandBuffer(void *cmdBufPtr, void *drawablePtr);\\n"
            "    double getIOSCommandBufferGpuMs(void *cmdBufPtr);\\n"
            "    bool getIOSDeviceSupportsBC(void *devicePtr);\\n"
            "    MTL::ResourceUsage mapResourceUsage(RenderDescriptorRangeType type);\\n"
            "    MTL::PixelFormat mapPixelFormat(RenderFormat format);\\n"
            "    static std::atomic<bool> g_iosSupportsBC{true};\\n"
            "    static inline marathon_ios::BCFormat mapIOSBCFormat(RenderFormat format) {\\n"
            "        switch (format) {\\n"
            "            case RenderFormat::BC1_TYPELESS:\\n"
            "            case RenderFormat::BC1_UNORM:       return marathon_ios::BCFormat::BC1_UNORM;\\n"
            "            case RenderFormat::BC1_UNORM_SRGB:  return marathon_ios::BCFormat::BC1_SRGB;\\n"
            "            case RenderFormat::BC2_TYPELESS:\\n"
            "            case RenderFormat::BC2_UNORM:       return marathon_ios::BCFormat::BC2_UNORM;\\n"
            "            case RenderFormat::BC2_UNORM_SRGB:  return marathon_ios::BCFormat::BC2_SRGB;\\n"
            "            case RenderFormat::BC3_TYPELESS:\\n"
            "            case RenderFormat::BC3_UNORM:       return marathon_ios::BCFormat::BC3_UNORM;\\n"
            "            case RenderFormat::BC3_UNORM_SRGB:  return marathon_ios::BCFormat::BC3_SRGB;\\n"
            "            case RenderFormat::BC4_TYPELESS:\\n"
            "            case RenderFormat::BC4_UNORM:       return marathon_ios::BCFormat::BC4_UNORM;\\n"
            "            case RenderFormat::BC4_SNORM:       return marathon_ios::BCFormat::BC4_SNORM;\\n"
            "            case RenderFormat::BC5_TYPELESS:\\n"
            "            case RenderFormat::BC5_UNORM:       return marathon_ios::BCFormat::BC5_UNORM;\\n"
            "            case RenderFormat::BC5_SNORM:       return marathon_ios::BCFormat::BC5_SNORM;\\n"
            "            case RenderFormat::BC6H_TYPELESS:\\n"
            "            case RenderFormat::BC6H_SF16:       return marathon_ios::BCFormat::BC6H_SF16;\\n"
            "            case RenderFormat::BC6H_UF16:       return marathon_ios::BCFormat::BC6H_UF16;\\n"
            "            case RenderFormat::BC7_TYPELESS:\\n"
            "            case RenderFormat::BC7_UNORM:       return marathon_ios::BCFormat::BC7_UNORM;\\n"
            "            case RenderFormat::BC7_UNORM_SRGB:  return marathon_ios::BCFormat::BC7_SRGB;\\n"
            "            default:                            return marathon_ios::BCFormat::None;\\n"
            "        }\\n"
            "    }\\n"
            "    static inline MTL::PixelFormat mapIOSPixelFormat(RenderFormat format) {\\n"
            "        if (g_iosSupportsBC.load(std::memory_order_relaxed)) {\\n"
            "            return mapPixelFormat(format);\\n"
            "        }\\n"
            "        switch (mapIOSBCFormat(format)) {\\n"
            "            case marathon_ios::BCFormat::BC1_UNORM:\\n"
            "            case marathon_ios::BCFormat::BC2_UNORM:\\n"
            "            case marathon_ios::BCFormat::BC3_UNORM:\\n"
            "            case marathon_ios::BCFormat::BC7_UNORM: return MTL::PixelFormatRGBA8Unorm;\\n"
            "            case marathon_ios::BCFormat::BC1_SRGB:\\n"
            "            case marathon_ios::BCFormat::BC2_SRGB:\\n"
            "            case marathon_ios::BCFormat::BC3_SRGB:\\n"
            "            case marathon_ios::BCFormat::BC7_SRGB:  return MTL::PixelFormatRGBA8Unorm_sRGB;\\n"
            "            case marathon_ios::BCFormat::BC4_UNORM: return MTL::PixelFormatR8Unorm;\\n"
            "            case marathon_ios::BCFormat::BC4_SNORM: return MTL::PixelFormatR8Snorm;\\n"
            "            case marathon_ios::BCFormat::BC5_UNORM: return MTL::PixelFormatRG8Unorm;\\n"
            "            case marathon_ios::BCFormat::BC5_SNORM: return MTL::PixelFormatRG8Snorm;\\n"
            "            case marathon_ios::BCFormat::BC6H_UF16:\\n"
            "            case marathon_ios::BCFormat::BC6H_SF16: return MTL::PixelFormatRGBA16Float;\\n"
            "            default:                                return mapPixelFormat(format);\\n"
            "        }\\n"
            "    }\\n"
            "    static std::mutex g_iosDescriptorSetMutex;\\n"
            "    static std::atomic<uint64_t> g_iosAddressableGen{1};\\n"
            "    static std::atomic<uint64_t> g_iosDescriptorGen{1};\\n"
            "    static std::atomic<bool> g_iosSkipBulkPipelinePrecompile{false};\\n"
            "    // PASS 1 (Bug 2): Non-blocking GPU-completion deferred deletion queue (ZERO per-frame waitUntilCompleted!).\\n"
            "    // Keeps MTL::Texture / MTL::Buffer / MTLTextureView alive & resident until EVERY in-flight & currently-recording\\n"
            "    // MTL::CommandBuffer has finished on the GPU, preventing iOS 27.1 'bytes were detached' GPU page faults & 00000003 hangs.\\n"
            "    static std::atomic<uint64_t> g_iosSubmittedCbSerial{0};\\n"
            "    static std::atomic<uint64_t> g_iosCompletedCbSerial{0};\\n"
            "    struct IOSDeferredResource {\\n"
            "        MetalDevice* device = nullptr;\\n"
            "        MTL::Resource* resource = nullptr;\\n"
            "        bool removeFromDevice = false;\\n"
            "        bool addressable = false;\\n"
            "        uint64_t retireSerial = 0;\\n"
            "    };\\n"
            "    static std::mutex g_iosDeferredMutex;\\n"
            "    static std::deque<IOSDeferredResource> g_iosDeferredQueue;\\n"
            "    // PASS 2 (Task 1): Track latest submitted CB for background-ONLY GPU drain (ZERO per-frame waits!).\\n"
            "    static std::mutex g_iosLastCbMutex;\\n"
            "    static MTL::CommandBuffer* g_iosLastSubmittedCb = nullptr;\\n"
            "    static inline void attachIOSDeferredCompletion(MTL::CommandBuffer* cb) {\\n"
            "        if (cb == nullptr) return;\\n"
            "        const uint64_t serial = g_iosSubmittedCbSerial.fetch_add(1, std::memory_order_acq_rel) + 1ULL;\\n"
            "        {\\n"
            "            std::lock_guard<std::mutex> cbLock(g_iosLastCbMutex);\\n"
            "            cb->retain();\\n"
            "            if (g_iosLastSubmittedCb != nullptr) {\\n"
            "                g_iosLastSubmittedCb->release();\\n"
            "            }\\n"
            "            g_iosLastSubmittedCb = cb;\\n"
            "        }\\n"
            "        cb->addCompletedHandler([serial, cb](MTL::CommandBuffer* /*doneCb*/) {\\n"
            "            uint64_t cur = g_iosCompletedCbSerial.load(std::memory_order_acquire);\\n"
            "            while (cur < serial &&\\n"
            "                   !g_iosCompletedCbSerial.compare_exchange_weak(cur, serial, std::memory_order_acq_rel, std::memory_order_acquire)) {}\\n"
            "            std::lock_guard<std::mutex> cbLock(g_iosLastCbMutex);\\n"
            "            if (g_iosLastSubmittedCb == cb) {\\n"
            "                g_iosLastSubmittedCb->release();\\n"
            "                g_iosLastSubmittedCb = nullptr;\\n"
            "            }\\n"
            "        });\\n"
            "    }\\n"
            "    static inline void drainIOSDeferredReleases(bool forceAll) {\\n"
            "        std::vector<IOSDeferredResource> ready;\\n"
            "        {\\n"
            "            std::lock_guard<std::mutex> lock(g_iosDeferredMutex);\\n"
            "            if (g_iosDeferredQueue.empty()) return;\\n"
            "            const uint64_t completed = g_iosCompletedCbSerial.load(std::memory_order_acquire);\\n"
            "            while (!g_iosDeferredQueue.empty()) {\\n"
            "                if (!forceAll && g_iosDeferredQueue.front().retireSerial > completed) {\\n"
            "                    break;\\n"
            "                }\\n"
            "                ready.push_back(g_iosDeferredQueue.front());\\n"
            "                g_iosDeferredQueue.pop_front();\\n"
            "            }\\n"
            "        }\\n"
            "        for (const auto& item : ready) {\\n"
            "            if (item.removeFromDevice && item.device != nullptr && item.resource != nullptr) {\\n"
            "                item.device->removeResource(item.resource, item.addressable);\\n"
            "            }\\n"
            "            if (item.resource != nullptr) {\\n"
            "                item.resource->release();\\n"
            "            }\\n"
            "        }\\n"
            "    }\\n"
            "    static inline void drainIOSDeferredReleasesForDevice(MetalDevice* dev) {\\n"
            "        if (dev == nullptr) return;\\n"
            "        std::vector<IOSDeferredResource> ready;\\n"
            "        {\\n"
            "            std::lock_guard<std::mutex> lock(g_iosDeferredMutex);\\n"
            "            std::deque<IOSDeferredResource> remaining;\\n"
            "            while (!g_iosDeferredQueue.empty()) {\\n"
            "                auto item = g_iosDeferredQueue.front();\\n"
            "                g_iosDeferredQueue.pop_front();\\n"
            "                if (item.device == dev || item.device == nullptr) {\\n"
            "                    ready.push_back(item);\\n"
            "                } else {\\n"
            "                    remaining.push_back(item);\\n"
            "                }\\n"
            "            }\\n"
            "            g_iosDeferredQueue.swap(remaining);\\n"
            "        }\\n"
            "        for (const auto& item : ready) {\\n"
            "            if (item.removeFromDevice && item.device != nullptr && item.resource != nullptr) {\\n"
            "                item.device->removeResource(item.resource, item.addressable);\\n"
            "            }\\n"
            "            if (item.resource != nullptr) {\\n"
            "                item.resource->release();\\n"
            "            }\\n"
            "        }\\n"
            "    }\\n"
            "    static inline void deferIOSResourceRelease(MetalDevice* device, MTL::Resource* resource, bool removeFromDevice, bool addressable) {\\n"
            "        if (resource == nullptr) return;\\n"
            "        // +1 covers both all previously submitted CBs AND any currently-recording open CB!\\n"
            "        const uint64_t retireSerial = g_iosSubmittedCbSerial.load(std::memory_order_acquire) + 1ULL;\\n"
            "        std::vector<IOSDeferredResource> ready;\\n"
            "        {\\n"
            "            std::lock_guard<std::mutex> lock(g_iosDeferredMutex);\\n"
            "            g_iosDeferredQueue.push_back(IOSDeferredResource{device, resource, removeFromDevice, addressable, retireSerial});\\n"
            "            const uint64_t completed = g_iosCompletedCbSerial.load(std::memory_order_acquire);\\n"
            "            while (!g_iosDeferredQueue.empty() && g_iosDeferredQueue.front().retireSerial <= completed) {\\n"
            "                ready.push_back(g_iosDeferredQueue.front());\\n"
            "                g_iosDeferredQueue.pop_front();\\n"
            "            }\\n"
            "        }\\n"
            "        for (const auto& item : ready) {\\n"
            "            if (item.removeFromDevice && item.device != nullptr && item.resource != nullptr) {\\n"
            "                item.device->removeResource(item.resource, item.addressable);\\n"
            "            }\\n"
            "            if (item.resource != nullptr) {\\n"
            "                item.resource->release();\\n"
            "            }\\n"
            "        }\\n"
            "    }\\n"
            "    static thread_local const MTL::CommandEncoder* g_iosLastRenderEncoder = nullptr;\\n"
            "    static thread_local uint64_t g_iosLastRenderAddrGen = 0;\\n"
            "    static thread_local uint64_t g_iosLastRenderDescGen = 0;\\n"
            "    static thread_local const MetalFramebuffer* g_iosActiveBindFb = nullptr;\\n"
            "    static thread_local const MTL::CommandEncoder* g_iosLastComputeEncoder = nullptr;\\n"
            "    static thread_local uint64_t g_iosLastComputeAddrGen = 0;\\n"
            "    static thread_local uint64_t g_iosLastComputeDescGen = 0;\\n"
            "    static std::atomic<uint32_t> g_iosMetalCmdErrCount{0};\\n"
            "    static void logIOSMetalCmdBufferError(const char* stage, MTL::CommandBuffer* cmdBuffer) {\\n"
            "        if (!cmdBuffer || cmdBuffer->status() != MTL::CommandBufferStatusError) return;\\n"
            "        const char* lbl = (cmdBuffer->label() && cmdBuffer->label()->utf8String()) ? cmdBuffer->label()->utf8String() : \\"(unlabeled)\\";\\n"
            "        const char* errDesc = (cmdBuffer->error() && cmdBuffer->error()->localizedDescription())\\n"
            "            ? cmdBuffer->error()->localizedDescription()->utf8String() : \\"unknown GPU command buffer error\\";\\n"
            "        const uint32_t n = g_iosMetalCmdErrCount.fetch_add(1, std::memory_order_relaxed);\\n"
            "        if (n >= 24) return;\\n"
            "        char buf[512];\\n"
            "        std::snprintf(buf, sizeof(buf), \\"[%s:%s #%u] %s\\", stage, lbl, n + 1, errDesc);\\n"
            "        MarathonIOS_LogLine(\\"METAL_ERR\\", buf);\\n"
            "        if (n == 23) {\\n"
            "            MarathonIOS_LogLine(\\"METAL_ERR\\", \\"Further GPU command buffer errors suppressed (limit 24 reached)\\");\\n"
            "        }\\n"
            "    }\\n"
            "    // PASS 1 (Bug 3): Check whether a MTL::Texture (or its parentTexture) aliases an active color/depth attachment\\n"
            "    // of the current render pass so useResources(..., ResourceUsageRead) NEVER creates a TBDR attachment feedback loop!\\n"
            "    static inline bool matchesIOSActiveAttachmentTex(const MetalAttachment& att, MTL::Texture* tex) {\\n"
            "        if (tex == nullptr || (att.texture == nullptr && att.textureView == nullptr)) return false;\\n"
            "        MTL::Texture* attMtl = att.getTexture();\\n"
            "        if (attMtl == nullptr) return false;\\n"
            "        if (attMtl == tex) return true;\\n"
            "        MTL::Texture* attParent = attMtl->parentTexture();\\n"
            "        MTL::Texture* texParent = tex->parentTexture();\\n"
            "        if (attParent != nullptr && (attParent == tex || attParent == texParent)) return true;\\n"
            "        if (texParent != nullptr && texParent == attMtl) return true;\\n"
            "        return false;\\n"
            "    }\\n"
            "    static inline bool isIOSActiveFramebufferMtlTexture(const MetalFramebuffer* fb, MTL::Texture* tex) {\\n"
            "        if (fb == nullptr || tex == nullptr) return false;\\n"
            "        for (const auto& att : fb->colorAttachments) {\\n"
            "            if (matchesIOSActiveAttachmentTex(att, tex)) return true;\\n"
            "        }\\n"
            "        if (matchesIOSActiveAttachmentTex(fb->depthAttachment, tex)) return true;\\n"
            "        return false;\\n"
            "    }\\n"
            "    static inline bool isIOSTextureDescriptorRange(RenderDescriptorRangeType type) {\\n"
            "        return type == RenderDescriptorRangeType::TEXTURE ||\\n"
            "               type == RenderDescriptorRangeType::READ_WRITE_TEXTURE ||\\n"
            "               type == RenderDescriptorRangeType::FORMATTED_BUFFER ||\\n"
            "               type == RenderDescriptorRangeType::READ_WRITE_FORMATTED_BUFFER;\\n"
            "    }\\n"
            "    // Batched useResources() replaces N individual ObjC msgSend driver calls with 1-3 C-array calls per encoder!\\n"
            "    static inline void bindIOSAddressableResources(MTL::CommandEncoder* encoder, bool isCompute, MetalDevice* device) {\\n"
            "        if (encoder == nullptr || device == nullptr) return;\\n"
            "        static thread_local std::vector<const MTL::Resource*> s_addrBatch;\\n"
            "        s_addrBatch.clear();\\n"
            "        std::lock_guard<std::mutex> lock(device->resourcesMutex);\\n"
            "        s_addrBatch.reserve(device->gpuAddressableResources.size());\\n"
            "        for (const auto* resource : device->gpuAddressableResources) {\\n"
            "            if (resource != nullptr) s_addrBatch.push_back(resource);\\n"
            "        }\\n"
            "        if (s_addrBatch.empty()) return;\\n"
            "        const MTL::ResourceUsage usage = MTL::ResourceUsageRead | MTL::ResourceUsageWrite;\\n"
            "        if (isCompute) {\\n"
            "            static_cast<MTL::ComputeCommandEncoder*>(encoder)->useResources(\\n"
            "                s_addrBatch.data(), static_cast<NS::UInteger>(s_addrBatch.size()), usage);\\n"
            "        } else {\\n"
            "            static_cast<MTL::RenderCommandEncoder*>(encoder)->useResources(\\n"
            "                s_addrBatch.data(), static_cast<NS::UInteger>(s_addrBatch.size()), usage,\\n"
            "                MTL::RenderStageVertex | MTL::RenderStageFragment);\\n"
            "        }\\n"
            "    }\\n"
            "    static inline void bindIOSDescriptorSetResources(MTL::CommandEncoder* encoder, bool isCompute, const MetalDescriptorSet* descriptorSet) {\\n"
            "        if (encoder == nullptr || descriptorSet == nullptr) return;\\n"
            "        const MetalFramebuffer* activeFb = isCompute ? nullptr : g_iosActiveBindFb;\\n"
            "        static thread_local std::vector<const MTL::Resource*> s_readBatch;\\n"
            "        static thread_local std::vector<const MTL::Resource*> s_writeBatch;\\n"
            "        static thread_local std::vector<const MTL::Resource*> s_rwBatch;\\n"
            "        s_readBatch.clear();\\n"
            "        s_writeBatch.clear();\\n"
            "        s_rwBatch.clear();\\n"
            "        auto pushToUsageBatch = [&](const MTL::Resource* res, MTL::ResourceUsage usage) {\\n"
            "            if (res == nullptr) return;\\n"
            "            if (usage == MTL::ResourceUsageRead) {\\n"
            "                s_readBatch.push_back(res);\\n"
            "            } else if (usage == MTL::ResourceUsageWrite) {\\n"
            "                s_writeBatch.push_back(res);\\n"
            "            } else {\\n"
            "                s_rwBatch.push_back(res);\\n"
            "            }\\n"
            "        };\\n"
            "        std::lock_guard<std::mutex> lock(g_iosDescriptorSetMutex);\\n"
            "        for (const auto& entry : descriptorSet->resourceEntries) {\\n"
            "            if (entry.resource == nullptr) continue;\\n"
            "            const MTL::ResourceUsage usage = mapResourceUsage(entry.type);\\n"
            "            if (isIOSTextureDescriptorRange(entry.type)) {\\n"
            "                MTL::Texture* texRes = static_cast<MTL::Texture*>(entry.resource);\\n"
            "                // Skip active render-pass attachments so Metal TBDR NEVER sees a sampled-vs-attachment feedback hazard!\\n"
            "                if (activeFb != nullptr && isIOSActiveFramebufferMtlTexture(activeFb, texRes)) {\\n"
            "                    continue;\\n"
            "                }\\n"
            "                pushToUsageBatch(texRes, usage);\\n"
            "                // Also declare backing parentTexture() or buffer() for MetalTextureView / MetalBufferFormattedView\\n"
            "                // so Apple5/Paravirtual GPUs (resSet=0) ALWAYS have complete residency for view-backed slots!\\n"
            "                if (MTL::Texture* parentTex = texRes->parentTexture(); parentTex != nullptr && parentTex != texRes) {\\n"
            "                    if (activeFb == nullptr || !isIOSActiveFramebufferMtlTexture(activeFb, parentTex)) {\\n"
            "                        pushToUsageBatch(parentTex, usage);\\n"
            "                    }\\n"
            "                }\\n"
            "                if (MTL::Buffer* backingBuf = texRes->buffer(); backingBuf != nullptr) {\\n"
            "                    pushToUsageBatch(backingBuf, usage);\\n"
            "                }\\n"
            "            } else {\\n"
            "                pushToUsageBatch(entry.resource, usage);\\n"
            "            }\\n"
            "        }\\n"
            "        auto flushBatch = [&](const std::vector<const MTL::Resource*>& batch, MTL::ResourceUsage usage) {\\n"
            "            if (batch.empty()) return;\\n"
            "            if (isCompute) {\\n"
            "                static_cast<MTL::ComputeCommandEncoder*>(encoder)->useResources(\\n"
            "                    batch.data(), static_cast<NS::UInteger>(batch.size()), usage);\\n"
            "            } else {\\n"
            "                static_cast<MTL::RenderCommandEncoder*>(encoder)->useResources(\\n"
            "                    batch.data(), static_cast<NS::UInteger>(batch.size()), usage,\\n"
            "                    MTL::RenderStageVertex | MTL::RenderStageFragment);\\n"
            "            }\\n"
            "        };\\n"
            "        flushBatch(s_readBatch, MTL::ResourceUsageRead);\\n"
            "        flushBatch(s_writeBatch, MTL::ResourceUsageWrite);\\n"
            "        flushBatch(s_rwBatch, MTL::ResourceUsageRead | MTL::ResourceUsageWrite);\\n"
            "    }\\n"
            "    static inline bool isIOSIdentitySwizzle(const RenderComponentMapping &m) {\\n"
            "        return (m.r == RenderSwizzle::IDENTITY || m.r == RenderSwizzle::R) &&\\n"
            "               (m.g == RenderSwizzle::IDENTITY || m.g == RenderSwizzle::G) &&\\n"
            "               (m.b == RenderSwizzle::IDENTITY || m.b == RenderSwizzle::B) &&\\n"
            "               (m.a == RenderSwizzle::IDENTITY || m.a == RenderSwizzle::A);\\n"
            "    }\\n"
            "    // MARATHON_IOS_FLAT_PUSH_CONSTANTS & MARATHON_IOS_VB_OFFSET_FASTPATH:\\n"
            "    // Per-encoder flat caches on render thread (eliminates 15,000+ std::vector copies & redundant setVertexBuffer calls/frame!)\\n"
            "    static MTL::RenderCommandEncoder *g_iosLastPushEncoder = nullptr;\\n"
            "    static uint8_t g_iosLastPushBytes[64] = {};\\n"
            "    static uint32_t g_iosLastPushSize = 0;\\n"
            "    static uint32_t g_iosLastPushBinding = 0;\\n"
            "    static uint32_t g_iosLastPushStages = 0;\\n"
            "    static MTL::RenderCommandEncoder *g_iosBoundVBEncoder = nullptr;\\n"
            "    static MTL::Buffer *g_iosBoundVB[MAX_VERTEX_BUFFER_BINDINGS] = {};\\n"
            "    static uint64_t g_iosBoundVBOffset[MAX_VERTEX_BUFFER_BINDINGS] = {};\\n"
            "    static uint32_t g_iosFrameDraws = 0;\\n"
            "    static uint32_t g_iosFramePasses = 0;\\n"
            "    static uint32_t g_iosFrameKeptBarriers = 0;\\n"
            "    static uint32_t g_iosFrameSplitBarriers = 0;\\n"
            "    static uint32_t g_iosModActivePassKind = 0;\\n"
            "    static uint32_t g_iosModDrawsByPass[5] = {};\\n"
            "    static uint32_t g_iosModPassesByPass[5] = {};\\n"
            "    // Phase 2/Step A Mod Shadow Cascade Budget + Micro-Caster Culling (strictly inactive in vanilla)\\n"
            "    static uint32_t g_iosModPrevFrameShadowDraws = 0;\\n"
            "    static uint32_t g_iosModShadowDrawsAttempted = 0;\\n"
            "    static uint32_t g_iosModShadowDrawsSkipped = 0;\\n"
            "    static uint32_t g_iosModShadowDrawsCulled = 0;\\n"
            "    static uint32_t g_iosModShadowPassIndex = 0;\\n"
            "    static uint32_t g_iosModCurrentShadowPassDraws = 0;\\n"
            "    static bool g_iosModSkipShadowDraws = false;\\n"
            "    // Step A4 Mod-only null-safe TBDR attachment hazard matcher (direct ptr, MetalTextureView::parentTexture, ExtendedRenderTexture/MTL::Texture)\\n"
            "    static inline MTL::Texture* safeGetIOSModMtlTexture(const RenderTexture* tex) {\\n"
            "        if (tex == nullptr) return nullptr;\\n"
            "        if (const auto* drawable = dynamic_cast<const MetalDrawable*>(tex)) {\\n"
            "            return (drawable->mtl != nullptr) ? drawable->mtl->texture() : nullptr;\\n"
            "        }\\n"
            "        return static_cast<const ExtendedRenderTexture*>(tex)->getTexture();\\n"
            "    }\\n"
            "    static inline bool matchesIOSModAttachment(const MetalAttachment& att, const RenderTexture* tex) {\\n"
            "        if (tex == nullptr || (att.texture == nullptr && att.textureView == nullptr)) return false;\\n"
            "        if (static_cast<const RenderTexture*>(att.texture) == tex) return true;\\n"
            "        if (att.textureView != nullptr && att.textureView->parentTexture != nullptr &&\\n"
            "            static_cast<const RenderTexture*>(att.textureView->parentTexture) == tex) {\\n"
            "            return true;\\n"
            "        }\\n"
            "        MTL::Texture* attMtl = nullptr;\\n"
            "        if (att.textureView != nullptr) {\\n"
            "            attMtl = att.textureView->texture;\\n"
            "        } else if (att.texture != nullptr) {\\n"
            "            attMtl = safeGetIOSModMtlTexture(static_cast<const RenderTexture*>(att.texture));\\n"
            "        }\\n"
            "        MTL::Texture* texMtl = safeGetIOSModMtlTexture(tex);\\n"
            "        if (attMtl != nullptr && texMtl != nullptr) {\\n"
            "            if (attMtl == texMtl) return true;\\n"
            "            if (attMtl->parentTexture() != nullptr && (attMtl->parentTexture() == texMtl || attMtl->parentTexture() == texMtl->parentTexture())) return true;\\n"
            "            if (texMtl->parentTexture() != nullptr && texMtl->parentTexture() == attMtl) return true;\\n"
            "        }\\n"
            "        return false;\\n"
            "    }\\n"
            "    static inline bool isIOSModFramebufferAttachment(const MetalFramebuffer* fb, const RenderTexture* tex) {\\n"
            "        if (fb == nullptr || tex == nullptr) return false;\\n"
            "        for (const auto& att : fb->colorAttachments) {\\n"
            "            if (matchesIOSModAttachment(att, tex)) return true;\\n"
            "        }\\n"
            "        if (matchesIOSModAttachment(fb->depthAttachment, tex)) return true;\\n"
            "        return false;\\n"
            "    }\\n"
            "    // Step B1: Track skipped shadow depth maps that already received a clean clear so empty shadow passes are skipped\\n"
            "    static constexpr size_t kIOSModMaxClearedShadowTex = 16;\\n"
            "    static const MTL::Texture* g_iosModClearedShadowTex[kIOSModMaxClearedShadowTex]{};\\n"
            "    static uint32_t g_iosModClearedShadowTexCount = 0;\\n"
            "    static int g_iosModLastShadowClearTier = 0;\\n"
            "    static inline bool isIOSModShadowTexCleared(const MTL::Texture* tex) {\\n"
            "        if (tex == nullptr) return false;\\n"
            "        for (uint32_t i = 0; i < g_iosModClearedShadowTexCount; ++i) {\\n"
            "            if (g_iosModClearedShadowTex[i] == tex) return true;\\n"
            "        }\\n"
            "        return false;\\n"
            "    }\\n"
            "    static inline void markIOSModShadowTexCleared(const MTL::Texture* tex) {\\n"
            "        if (tex == nullptr || isIOSModShadowTexCleared(tex)) return;\\n"
            "        if (g_iosModClearedShadowTexCount < kIOSModMaxClearedShadowTex) {\\n"
            "            g_iosModClearedShadowTex[g_iosModClearedShadowTexCount++] = tex;\\n"
            "        }\\n"
            "    }\\n"
            "    static inline void unmarkIOSModShadowTexCleared(const MTL::Texture* tex) {\\n"
            "        if (tex == nullptr) return;\\n"
            "        for (uint32_t i = 0; i < g_iosModClearedShadowTexCount; ++i) {\\n"
            "            if (g_iosModClearedShadowTex[i] == tex) {\\n"
            "                g_iosModClearedShadowTex[i] = g_iosModClearedShadowTex[--g_iosModClearedShadowTexCount];\\n"
            "                return;\\n"
            "            }\\n"
            "        }\\n"
            "    }\\n"
            "    static inline void resetIOSModClearedShadowTex() {\\n"
            "        g_iosModClearedShadowTexCount = 0;\\n"
            "    }\\n"
            "    // Phase 3.5 Mod 3D Mipmap lodMinClamp (Tier 2: 1.0, Tier 3: 2.0, maxAnisotropy=1; 2D single-mip UI samplers untouched!)\\n"
            "    struct IOSModSamplerVariant {\\n"
            "        MTL::SamplerState* base = nullptr;\\n"
            "        MTL::SamplerState* tier2 = nullptr;\\n"
            "        MTL::SamplerState* tier3 = nullptr;\\n"
            "    };\\n"
            "    struct IOSModBoundSamplerSlot {\\n"
            "        MetalDescriptorSet* set = nullptr;\\n"
            "        MTL::ResourceID* tier2SlotPtr = nullptr;\\n"
            "        NS::UInteger argumentIndex = 0;\\n"
            "        MTL::SamplerState* baseState = nullptr;\\n"
            "    };\\n"
            "    static std::mutex g_iosModSamplerMutex;\\n"
            "    static std::unordered_map<MTL::SamplerState*, IOSModSamplerVariant> g_iosModSamplerVariants;\\n"
            "    static std::vector<IOSModBoundSamplerSlot> g_iosModBoundSamplers;\\n"
            "    static int g_iosModAppliedSamplerTier = 0;\\n"
            "    static inline void registerIOSModSamplerVariants(MTL::Device* mtlDev, MTL::SamplerState* baseState, MTL::SamplerDescriptor* desc) {\\n"
            "        if (!MarathonIOS_IsModRuntimeActive() || mtlDev == nullptr || baseState == nullptr || desc == nullptr) return;\\n"
            "        if (desc->mipFilter() == MTL::SamplerMipFilterNotMipmapped) return;\\n"
            "        const float origLodMin = desc->lodMinClamp();\\n"
            "        const NS::UInteger origMaxAniso = desc->maxAnisotropy();\\n"
            "        desc->setMaxAnisotropy(1);\\n"
            "        desc->setLodMinClamp(std::max(origLodMin, 1.0f));\\n"
            "        MTL::SamplerState* t2 = mtlDev->newSamplerState(desc);\\n"
            "        desc->setLodMinClamp(std::max(origLodMin, 2.0f));\\n"
            "        MTL::SamplerState* t3 = mtlDev->newSamplerState(desc);\\n"
            "        desc->setLodMinClamp(origLodMin);\\n"
            "        desc->setMaxAnisotropy(origMaxAniso);\\n"
            "        if (t2 == nullptr && t3 == nullptr) return;\\n"
            "        baseState->retain();\\n"
            "        std::lock_guard<std::mutex> lock(g_iosModSamplerMutex);\\n"
            "        g_iosModSamplerVariants[baseState] = IOSModSamplerVariant{baseState, t2, t3};\\n"
            "    }\\n"
            "    static inline MTL::SamplerState* iosCreateSamplerState(MTL::Device* mtlDev, MTL::SamplerDescriptor* desc) {\\n"
            "        MTL::SamplerState* baseState = mtlDev->newSamplerState(desc);\\n"
            "        registerIOSModSamplerVariants(mtlDev, baseState, desc);\\n"
            "        return baseState;\\n"
            "    }\\n"
            "    static inline MTL::SamplerState* resolveIOSModSamplerStateLocked(MTL::SamplerState* baseState, int tier) {\\n"
            "        if (tier < 2 || baseState == nullptr) return baseState;\\n"
            "        auto it = g_iosModSamplerVariants.find(baseState);\\n"
            "        if (it == g_iosModSamplerVariants.end()) return baseState;\\n"
            "        if (tier >= 3 && it->second.tier3 != nullptr) return it->second.tier3;\\n"
            "        if (it->second.tier2 != nullptr) return it->second.tier2;\\n"
            "        return baseState;\\n"
            "    }\\n"
            "    static inline MTL::SamplerState* resolveAndTrackIOSModSampler(MetalDescriptorSet* set, MTL::ResourceID* tier2SlotPtr, NS::UInteger argumentIndex, MTL::SamplerState* baseState, int tier) {\\n"
            "        if (!MarathonIOS_IsModRuntimeActive() || baseState == nullptr) return baseState;\\n"
            "        std::lock_guard<std::mutex> lock(g_iosModSamplerMutex);\\n"
            "        if (g_iosModSamplerVariants.find(baseState) == g_iosModSamplerVariants.end()) return baseState;\\n"
            "        bool updated = false;\\n"
            "        for (auto& slot : g_iosModBoundSamplers) {\\n"
            "            if (slot.set == set && slot.argumentIndex == argumentIndex && slot.tier2SlotPtr == tier2SlotPtr) {\\n"
            "                slot.baseState = baseState;\\n"
            "                updated = true;\\n"
            "                break;\\n"
            "            }\\n"
            "        }\\n"
            "        if (!updated && g_iosModBoundSamplers.size() < 4096u) {\\n"
            "            g_iosModBoundSamplers.push_back(IOSModBoundSamplerSlot{set, tier2SlotPtr, argumentIndex, baseState});\\n"
            "        }\\n"
            "        return resolveIOSModSamplerStateLocked(baseState, tier);\\n"
            "    }\\n"
            "    static inline void untrackIOSModDescriptorSetSamplers(MetalDescriptorSet* set) {\\n"
            "        if (!MarathonIOS_IsModRuntimeActive() || set == nullptr) return;\\n"
            "        std::lock_guard<std::mutex> lock(g_iosModSamplerMutex);\\n"
            "        g_iosModBoundSamplers.erase(\\n"
            "            std::remove_if(g_iosModBoundSamplers.begin(), g_iosModBoundSamplers.end(),\\n"
            "                           [set](const IOSModBoundSamplerSlot& s) { return s.set == set; }),\\n"
            "            g_iosModBoundSamplers.end());\\n"
            "    }\\n"
            "    static inline void refreshIOSModBoundSamplersForTier(int tier) {\\n"
            "        if (!MarathonIOS_IsModRuntimeActive() || tier == g_iosModAppliedSamplerTier) return;\\n"
            "        std::lock_guard<std::mutex> lock(g_iosModSamplerMutex);\\n"
            "        for (const auto& slot : g_iosModBoundSamplers) {\\n"
            "            if (slot.set == nullptr || slot.baseState == nullptr) continue;\\n"
            "            MTL::SamplerState* resolved = resolveIOSModSamplerStateLocked(slot.baseState, tier);\\n"
            "            if (resolved == nullptr) continue;\\n"
            "            if (slot.tier2SlotPtr != nullptr) {\\n"
            "                *slot.tier2SlotPtr = resolved->gpuResourceID();\\n"
            "            } else if (slot.set->argumentBuffer.argumentEncoder != nullptr) {\\n"
            "                slot.set->argumentBuffer.argumentEncoder->setSamplerState(resolved, slot.argumentIndex);\\n"
            "            }\\n"
            "        }\\n"
            "        g_iosModAppliedSamplerTier = tier;\\n"
            "    }\\n"
            "    // Phase 3.5 Per-Encoder Metal State Deduplication on Mod Path (vanilla passes straight through untouched)\\n"
            "    static MTL::RenderCommandEncoder *g_iosStateEnc = nullptr;\\n"
            "    static const MTL::RenderPipelineState *g_iosLastPSO = nullptr;\\n"
            "    static const MTL::DepthStencilState *g_iosLastDSS = nullptr;\\n"
            "    static bool g_iosHasCullMode = false;\\n"
            "    static MTL::CullMode g_iosLastCullMode = MTL::CullModeNone;\\n"
            "    static bool g_iosHasWinding = false;\\n"
            "    static MTL::Winding g_iosLastWinding = MTL::WindingClockwise;\\n"
            "    static bool g_iosHasViewport = false;\\n"
            "    static MTL::Viewport g_iosLastViewport = {};\\n"
            "    static bool g_iosHasScissor = false;\\n"
            "    static MTL::ScissorRect g_iosLastScissor = {};\\n"
            "    static inline void resetIOSRenderEncoderStateCache() {\\n"
            "        g_iosLastPushEncoder = nullptr;\\n"
            "        g_iosLastPushSize = 0;\\n"
            "        g_iosBoundVBEncoder = nullptr;\\n"
            "        g_iosStateEnc = nullptr;\\n"
            "        g_iosLastPSO = nullptr;\\n"
            "        g_iosLastDSS = nullptr;\\n"
            "        g_iosHasCullMode = false;\\n"
            "        g_iosHasWinding = false;\\n"
            "        g_iosHasViewport = false;\\n"
            "        g_iosHasScissor = false;\\n"
            "        for (uint32_t i = 0; i < MAX_VERTEX_BUFFER_BINDINGS; ++i) {\\n"
            "            g_iosBoundVB[i] = nullptr;\\n"
            "            g_iosBoundVBOffset[i] = 0;\\n"
            "        }\\n"
            "    }\\n"
            "    static inline void ensureIOSStateEnc(MTL::RenderCommandEncoder* enc) {\\n"
            "        if (g_iosStateEnc != enc) {\\n"
            "            g_iosStateEnc = enc;\\n"
            "            g_iosLastPSO = nullptr;\\n"
            "            g_iosLastDSS = nullptr;\\n"
            "            g_iosHasCullMode = false;\\n"
            "            g_iosHasWinding = false;\\n"
            "            g_iosHasViewport = false;\\n"
            "            g_iosHasScissor = false;\\n"
            "        }\\n"
            "    }\\n"
            "    static inline void iosDedupSetRenderPipelineState(MTL::RenderCommandEncoder* enc, const MTL::RenderPipelineState* pso) {\\n"
            "        if (MarathonIOS_IsModRuntimeActive()) {\\n"
            "            ensureIOSStateEnc(enc);\\n"
            "            if (g_iosLastPSO == pso) return;\\n"
            "            g_iosLastPSO = pso;\\n"
            "        }\\n"
            "        enc->setRenderPipelineState(pso);\\n"
            "    }\\n"
            "    static inline void iosDedupSetDepthStencilState(MTL::RenderCommandEncoder* enc, const MTL::DepthStencilState* dss) {\\n"
            "        if (MarathonIOS_IsModRuntimeActive()) {\\n"
            "            ensureIOSStateEnc(enc);\\n"
            "            if (g_iosLastDSS == dss) return;\\n"
            "            g_iosLastDSS = dss;\\n"
            "        }\\n"
            "        enc->setDepthStencilState(dss);\\n"
            "    }\\n"
            "    static inline void iosDedupSetCullMode(MTL::RenderCommandEncoder* enc, MTL::CullMode mode) {\\n"
            "        if (MarathonIOS_IsModRuntimeActive()) {\\n"
            "            ensureIOSStateEnc(enc);\\n"
            "            if (g_iosHasCullMode && g_iosLastCullMode == mode) return;\\n"
            "            g_iosHasCullMode = true;\\n"
            "            g_iosLastCullMode = mode;\\n"
            "        }\\n"
            "        enc->setCullMode(mode);\\n"
            "    }\\n"
            "    static inline void iosDedupSetFrontFacingWinding(MTL::RenderCommandEncoder* enc, MTL::Winding winding) {\\n"
            "        if (MarathonIOS_IsModRuntimeActive()) {\\n"
            "            ensureIOSStateEnc(enc);\\n"
            "            if (g_iosHasWinding && g_iosLastWinding == winding) return;\\n"
            "            g_iosHasWinding = true;\\n"
            "            g_iosLastWinding = winding;\\n"
            "        }\\n"
            "        enc->setFrontFacingWinding(winding);\\n"
            "    }\\n"
            "    static inline void iosDedupSetViewport(MTL::RenderCommandEncoder* enc, const MTL::Viewport& vp) {\\n"
            "        if (MarathonIOS_IsModRuntimeActive()) {\\n"
            "            ensureIOSStateEnc(enc);\\n"
            "            if (g_iosHasViewport && std::memcmp(&g_iosLastViewport, &vp, sizeof(vp)) == 0) return;\\n"
            "            g_iosHasViewport = true;\\n"
            "            g_iosLastViewport = vp;\\n"
            "        }\\n"
            "        enc->setViewport(vp);\\n"
            "    }\\n"
            "    static inline void iosDedupSetViewports(MTL::RenderCommandEncoder* enc, const MTL::Viewport* vps, NS::UInteger count) {\\n"
            "        if (MarathonIOS_IsModRuntimeActive()) {\\n"
            "            ensureIOSStateEnc(enc);\\n"
            "            if (count == 1u && vps != nullptr) {\\n"
            "                if (g_iosHasViewport && std::memcmp(&g_iosLastViewport, vps, sizeof(MTL::Viewport)) == 0) return;\\n"
            "                g_iosHasViewport = true;\\n"
            "                g_iosLastViewport = *vps;\\n"
            "            } else {\\n"
            "                g_iosHasViewport = false;\\n"
            "            }\\n"
            "        }\\n"
            "        enc->setViewports(vps, count);\\n"
            "    }\\n"
            "    static inline void iosDedupSetScissorRect(MTL::RenderCommandEncoder* enc, const MTL::ScissorRect& sr) {\\n"
            "        if (MarathonIOS_IsModRuntimeActive()) {\\n"
            "            ensureIOSStateEnc(enc);\\n"
            "            if (g_iosHasScissor && std::memcmp(&g_iosLastScissor, &sr, sizeof(sr)) == 0) return;\\n"
            "            g_iosHasScissor = true;\\n"
            "            g_iosLastScissor = sr;\\n"
            "        }\\n"
            "        enc->setScissorRect(sr);\\n"
            "    }\\n"
            "    static inline void iosDedupSetScissorRects(MTL::RenderCommandEncoder* enc, const MTL::ScissorRect* srs, NS::UInteger count) {\\n"
            "        if (MarathonIOS_IsModRuntimeActive()) {\\n"
            "            ensureIOSStateEnc(enc);\\n"
            "            if (count == 1u && srs != nullptr) {\\n"
            "                if (g_iosHasScissor && std::memcmp(&g_iosLastScissor, srs, sizeof(MTL::ScissorRect)) == 0) return;\\n"
            "                g_iosHasScissor = true;\\n"
            "                g_iosLastScissor = *srs;\\n"
            "            } else {\\n"
            "                g_iosHasScissor = false;\\n"
            "            }\\n"
            "        }\\n"
            "        enc->setScissorRects(srs, count);\\n"
            "    }\\n"
            "#else\\n"
            "    static inline MTL::SamplerState* iosCreateSamplerState(MTL::Device* mtlDev, MTL::SamplerDescriptor* desc) {\\n"
            "        return mtlDev->newSamplerState(desc);\\n"
            "    }\\n"
            "#endif",
            1
        )
        msrc = msrc.replace(
            "        layer->setDisplaySyncEnabled(vsyncEnabled);",
            "#if PLUME_MACOS\\n        layer->setDisplaySyncEnabled(vsyncEnabled);\\n#else\\n        (void)vsyncEnabled;\\n#endif"
        )
        msrc = msrc.replace(
            "        return layer->displaySyncEnabled();",
            "#if PLUME_MACOS\\n        return layer->displaySyncEnabled();\\n#else\\n        return true;\\n#endif"
        )
        # Use real CAMetalLayer size in MetalSwapChain::getWindowSize on iOS
        old_gws = '''    void MetalSwapChain::getWindowSize(uint32_t &dstWidth, uint32_t &dstHeight) const {
        MetalAutoreleasePool releasePool;
        CocoaWindowAttributes attributes;
        windowWrapper->getWindowAttributes(&attributes);
        dstWidth = attributes.width;
        dstHeight = attributes.height;
    }'''
        new_gws = '''    void MetalSwapChain::getWindowSize(uint32_t &dstWidth, uint32_t &dstHeight) const {
        MetalAutoreleasePool releasePool;
#if !PLUME_MACOS
        if (layer != nullptr) {
            uint32_t lw = 0, lh = 0;
            getIOSMetalLayerSize(layer, lw, lh);
            if (lw > 0 && lh > 0) {
                dstWidth = lw;
                dstHeight = lh;
                return;
            }
        }
#endif
        CocoaWindowAttributes attributes;
        windowWrapper->getWindowAttributes(&attributes);
        dstWidth = attributes.width;
        dstHeight = attributes.height;
    }'''
        assert old_gws in msrc, "Failed to locate MetalSwapChain::getWindowSize in plume_metal.cpp"
        msrc = msrc.replace(old_gws, new_gws, 1)

        # Also check CAMetalLayer drawableSize in MetalSwapChain::needsResize on iOS
        old_needs_resize = '''    bool MetalSwapChain::needsResize() const {
        MetalAutoreleasePool releasePool;
        uint32_t windowWidth, windowHeight;
        getWindowSize(windowWidth, windowHeight);
        return (layer == nullptr) || (width != windowWidth) || (height != windowHeight);
    }'''
        new_needs_resize = '''    bool MetalSwapChain::needsResize() const {
        MetalAutoreleasePool releasePool;
#if !PLUME_MACOS
        if (MarathonIOS_ConsumeSwapChainResync()) {
            return true;
        }
#endif
        uint32_t windowWidth, windowHeight;
        getWindowSize(windowWidth, windowHeight);
        if ((layer == nullptr) || (width != windowWidth) || (height != windowHeight)) {
            return true;
        }
#if !PLUME_MACOS
        const CGSize ds = layer->drawableSize();
        if (static_cast<uint32_t>(ds.width + 0.5) != width || static_cast<uint32_t>(ds.height + 0.5) != height) {
            return true;
        }
#endif
        return false;
    }'''
        assert old_needs_resize in msrc, "Failed to locate MetalSwapChain::needsResize in plume_metal.cpp"
        msrc = msrc.replace(old_needs_resize, new_needs_resize, 1)

        old_sc_resize = '''    bool MetalSwapChain::resize() {
        MetalAutoreleasePool releasePool;
        getWindowSize(width, height);

        if (width == 0 || height == 0) {
            return false;
        }

        const CGSize drawableSize = CGSizeMake(width, height);
        if (const CGSize current = layer->drawableSize(); !CGSizeEqualToSize(current, drawableSize)) {
            layer->setDrawableSize(drawableSize);

            for (uint32_t i = 0; i < MAX_DRAWABLES; i++) {
                MetalDrawable &drawable = drawables[i];
                drawable.desc.width = width;
                drawable.desc.height = height;
            }
        }

        return true;
    }'''
        new_sc_resize = '''    bool MetalSwapChain::resize() {
        MetalAutoreleasePool releasePool;
        const uint32_t prevW = width;
        const uint32_t prevH = height;
        getWindowSize(width, height);
        if (width == 0 || height == 0) {
            return false;
        }

        const CGSize drawableSize = CGSizeMake(width, height);
        const CGSize current = layer->drawableSize();
        const bool layerChanged = !CGSizeEqualToSize(current, drawableSize);
        const bool sizeChanged = (width != prevW || height != prevH);
        if (layerChanged || sizeChanged) {
#if !PLUME_MACOS
            // PASS 2 (Task 2): Release any retained stale-size drawables & drain completed deferred GPU textures
            // BEFORE atomically resizing CAMetalLayer under layerPresentMutex (zero Fold<->Unfold UAF or size mismatch!).
            for (uint32_t i = 0; i < MAX_DRAWABLES; i++) {
                MetalDrawable &drawable = drawables[i];
                if (drawable.mtl != nullptr) {
                    drawable.mtl->release();
                    drawable.mtl = nullptr;
                }
                drawable.desc.width = width;
                drawable.desc.height = height;
            }
            currentAvailableDrawableIndex = 0;
            MarathonIOS_MetalFXResizeLayerAtomically(layer, 0.0, width, height);
            drainIOSDeferredReleases(false);
#else
            layer->setDrawableSize(drawableSize);
            for (uint32_t i = 0; i < MAX_DRAWABLES; i++) {
                MetalDrawable &drawable = drawables[i];
                drawable.desc.width = width;
                drawable.desc.height = height;
            }
#endif
        }

        return true;
    }'''
        assert old_sc_resize in msrc, "Failed to locate MetalSwapChain::resize in plume_metal.cpp"
        msrc = msrc.replace(old_sc_resize, new_sc_resize, 1)

        # 2a. MetalBuffer / MetalBufferFormattedView / MetalTexture / MetalTextureView:
        #     - Fix Depth32Float_Stencil8 illegally receiving MTL::TextureUsageShaderWrite on iOS (root cause of Invalid Resource 00000009!)
        #     - Add MTL::TextureUsagePixelFormatView on iOS for swizzled/reinterpreted views (D3DFMT_L8 YUV movies, sRGB, depth/stencil)
        #     - Log any null Metal allocation directly to ios_debug.log & add null guards
        old_buf_ctor = '''        this->mtl = device->mtl->newBuffer(desc.size, mapResourceOption(desc.heapType));

        addressable = desc.flags & RenderBufferFlag::DEVICE_ADDRESSABLE;
        device->addResource(mtl, addressable);
    }

    MetalBuffer::~MetalBuffer() {
        MetalAutoreleasePool releasePool;
        device->removeResource(mtl, addressable);
        mtl->release();
    }'''
        new_buf_ctor = '''        const MTL::ResourceOptions bufOpts = mapResourceOption(desc.heapType);
        this->mtl = device->mtl->newBuffer(desc.size, bufOpts);
#if !PLUME_MACOS
        if (this->mtl == nullptr) {
            // Reclaim any completed deferred GPU allocations non-blockingly and retry once!
            drainIOSDeferredReleases(false);
            this->mtl = device->mtl->newBuffer(desc.size, bufOpts);
            if (this->mtl == nullptr && desc.heapType != RenderHeapType::DEFAULT) {
                this->mtl = device->mtl->newBuffer(desc.size, MTL::ResourceStorageModeShared);
            }
        }
        if (this->mtl == nullptr) {
            char errBuf[192];
            std::snprintf(errBuf, sizeof(errBuf), "newBuffer FAILED: size=%llu heap=%d flags=0x%x",
                static_cast<unsigned long long>(desc.size), static_cast<int>(desc.heapType), static_cast<unsigned>(desc.flags));
            MarathonIOS_LogLine("METAL_ERR", errBuf);
        }
#endif

        addressable = desc.flags & RenderBufferFlag::DEVICE_ADDRESSABLE;
        device->addResource(mtl, addressable);
    }

    MetalBuffer::~MetalBuffer() {
        MetalAutoreleasePool releasePool;
#if !PLUME_MACOS
        if (mtl != nullptr) {
            deferIOSResourceRelease(device, mtl, true, addressable);
            mtl = nullptr;
        }
#else
        device->removeResource(mtl, addressable);
        if (mtl != nullptr) {
            mtl->release();
        }
#endif
    }'''
        assert old_buf_ctor in msrc, "Failed to locate MetalBuffer ctor/dtor in plume_metal.cpp"
        msrc = msrc.replace(old_buf_ctor, new_buf_ctor, 1)

        # PASS 1 (Bug 1): Null-safe MetalBuffer::map / unmap / setName / getDeviceAddress (prevents SIGSEGV if newBuffer failed!)
        old_buf_map = '''    void* MetalBuffer::map(uint32_t subresource, const RenderRange* readRange) {
        MetalAutoreleasePool releasePool;
        return mtl->contents();
    }

    void MetalBuffer::unmap(uint32_t subresource, const RenderRange* writtenRange) {
        MetalAutoreleasePool releasePool;
        if (mtl->storageMode() == MTL::StorageModeManaged) {'''
        new_buf_map = '''    void* MetalBuffer::map(uint32_t subresource, const RenderRange* readRange) {
        if (mtl == nullptr) return nullptr;
        MetalAutoreleasePool releasePool;
        return mtl->contents();
    }

    void MetalBuffer::unmap(uint32_t subresource, const RenderRange* writtenRange) {
        if (mtl == nullptr) return;
        MetalAutoreleasePool releasePool;
        if (mtl->storageMode() == MTL::StorageModeManaged) {'''
        assert old_buf_map in msrc, "Failed to locate MetalBuffer::map/unmap in plume_metal.cpp"
        msrc = msrc.replace(old_buf_map, new_buf_map, 1)

        msrc = msrc.replace(
            "    void MetalBuffer::setName(const std::string &name) {\\n        MetalAutoreleasePool releasePool;\\n        const NS::String *label = NS::String::string(name.c_str(), NS::UTF8StringEncoding);\\n        mtl->setLabel(label);\\n    }",
            "    void MetalBuffer::setName(const std::string &name) {\\n        if (mtl == nullptr) return;\\n        MetalAutoreleasePool releasePool;\\n        const NS::String *label = NS::String::string(name.c_str(), NS::UTF8StringEncoding);\\n        mtl->setLabel(label);\\n    }",
            1
        )
        msrc = msrc.replace(
            "        return mtl->gpuAddress();",
            "        return (mtl != nullptr) ? mtl->gpuAddress() : 0ULL;",
            1
        )

        old_bfv = '''        // Create texture with configured descriptor and alignment
        MTL::TextureDescriptor *descriptor = MTL::TextureDescriptor::textureBufferDescriptor(pixelFormat, width, options, usage);
        this->texture = buffer->mtl->newTexture(descriptor, 0, bytesPerRow);
    }

    MetalBufferFormattedView::~MetalBufferFormattedView() {
        MetalAutoreleasePool releasePool;
        texture->release();
    }'''
        new_bfv = '''        // Create texture with configured descriptor and alignment
        MTL::TextureDescriptor *descriptor = MTL::TextureDescriptor::textureBufferDescriptor(pixelFormat, width, options, usage);
        this->texture = (buffer->mtl != nullptr) ? buffer->mtl->newTexture(descriptor, 0, bytesPerRow) : nullptr;
#if !PLUME_MACOS
        if (this->texture != nullptr && buffer->device != nullptr) {
            buffer->device->addResource(this->texture, false);
        } else if (this->texture == nullptr) {
            char errBuf[192];
            std::snprintf(errBuf, sizeof(errBuf), "MetalBufferFormattedView newTexture FAILED: fmt=%d w=%u bpr=%llu",
                static_cast<int>(format), width, static_cast<unsigned long long>(bytesPerRow));
            MarathonIOS_LogLine("METAL_ERR", errBuf);
        }
#endif
    }

    MetalBufferFormattedView::~MetalBufferFormattedView() {
        MetalAutoreleasePool releasePool;
#if !PLUME_MACOS
        if (texture != nullptr) {
            deferIOSResourceRelease(buffer ? buffer->device : nullptr, texture, true, false);
            texture = nullptr;
        }
#else
        if (texture != nullptr) {
            texture->release();
        }
#endif
    }'''
        assert old_bfv in msrc, "Failed to locate MetalBufferFormattedView in plume_metal.cpp"
        msrc = msrc.replace(old_bfv, new_bfv, 1)

        old_tex_ctor = '''        descriptor->setTextureType(textureType);
        descriptor->setStorageMode(MTL::StorageModePrivate);
        descriptor->setPixelFormat(mapPixelFormat(desc.format));
        descriptor->setWidth(desc.width);
        descriptor->setHeight(desc.height);
        descriptor->setDepth(desc.depth);
        descriptor->setMipmapLevelCount(desc.mipLevels);
        descriptor->setArrayLength(desc.arraySize);
        descriptor->setSampleCount(desc.multisampling.sampleCount);

        MTL::TextureUsage usage = mapTextureUsage(desc.flags);
        // Add shader write usage if this texture might be used as a resolve target
        if (desc.multisampling.sampleCount == 1 && (usage & MTL::TextureUsageRenderTarget)) {
            usage |= MTL::TextureUsageShaderWrite;
        }
        descriptor->setUsage(usage);

        this->mtl = device->mtl->newTexture(descriptor);
        device->addResource(mtl);

        // Release resources
        descriptor->release();
    }

    MetalTexture::~MetalTexture() {
        MetalAutoreleasePool releasePool;
        device->removeResource(mtl);
        mtl->release();
    }'''
        new_tex_ctor = '''#if !PLUME_MACOS
        const MTL::PixelFormat pixelFormat = mapIOSPixelFormat(desc.format);
#else
        const MTL::PixelFormat pixelFormat = mapPixelFormat(desc.format);
#endif
        descriptor->setTextureType(textureType);
        descriptor->setStorageMode(MTL::StorageModePrivate);
        descriptor->setPixelFormat(pixelFormat);
        descriptor->setWidth(desc.width);
        descriptor->setHeight(desc.height);
        descriptor->setDepth(desc.depth);
        descriptor->setMipmapLevelCount(desc.mipLevels);
        descriptor->setArrayLength(desc.arraySize);
        descriptor->setSampleCount(desc.multisampling.sampleCount);

        MTL::TextureUsage usage = mapTextureUsage(desc.flags);
        const bool isDepthPixelFormat =
            (pixelFormat == MTL::PixelFormatDepth16Unorm) ||
            (pixelFormat == MTL::PixelFormatDepth32Float) ||
            (pixelFormat == MTL::PixelFormatDepth32Float_Stencil8);
        // Add shader write usage ONLY for single-sample COLOR render targets (never depth/stencil -> prevents Invalid Resource 00000009!)
        if (desc.multisampling.sampleCount == 1 && (usage & MTL::TextureUsageRenderTarget) && !isDepthPixelFormat) {
            usage |= MTL::TextureUsageShaderWrite;
        }
        if (isDepthPixelFormat) {
            usage &= ~MTL::TextureUsageShaderWrite;
        }
#if !PLUME_MACOS
        // Always allow PixelFormatView on iOS so swizzled Xbox 360 DXT/BC/L8/RGBA/depth texture views NEVER fail!
        usage |= MTL::TextureUsagePixelFormatView;
#endif
        descriptor->setUsage(usage);

        this->mtl = device->mtl->newTexture(descriptor);
#if !PLUME_MACOS
        if (this->mtl == nullptr) {
            drainIOSDeferredReleases(false);
            this->mtl = device->mtl->newTexture(descriptor);
        }
        if (this->mtl == nullptr) {
            char errBuf[256];
            std::snprintf(errBuf, sizeof(errBuf),
                "newTexture FAILED: fmt=%d mtlFmt=%lu %ux%ux%u mips=%u arr=%u samples=%u flags=0x%x usage=0x%lx",
                static_cast<int>(desc.format), static_cast<unsigned long>(pixelFormat),
                desc.width, desc.height, desc.depth, desc.mipLevels, desc.arraySize,
                desc.multisampling.sampleCount, static_cast<unsigned>(desc.flags), static_cast<unsigned long>(usage));
            MarathonIOS_LogLine("METAL_ERR", errBuf);
        }
#endif
        device->addResource(mtl);

        // Release resources
        descriptor->release();
    }

    MetalTexture::~MetalTexture() {
        MetalAutoreleasePool releasePool;
#if !PLUME_MACOS
        unmarkIOSModShadowTexCleared(mtl);
        if (mtl != nullptr) {
            deferIOSResourceRelease(device, mtl, true, false);
            mtl = nullptr;
        }
#else
        device->removeResource(mtl);
        if (mtl != nullptr) {
            mtl->release();
        }
#endif
    }'''
        assert old_tex_ctor in msrc, "Failed to locate MetalTexture ctor/dtor in plume_metal.cpp"
        msrc = msrc.replace(old_tex_ctor, new_tex_ctor, 1)

        msrc = msrc.replace(
            "    void MetalTexture::setName(const std::string &name) {\\n        MetalAutoreleasePool releasePool;\\n        mtl->setLabel(NS::String::string(name.c_str(), NS::UTF8StringEncoding));\\n    }",
            "    void MetalTexture::setName(const std::string &name) {\\n        if (mtl == nullptr) return;\\n        MetalAutoreleasePool releasePool;\\n        mtl->setLabel(NS::String::string(name.c_str(), NS::UTF8StringEncoding));\\n    }",
            1
        )

        old_tex_view = '''        this->texture = texture->mtl->newTextureView(
            mapPixelFormat(desc.format),
            mapTextureViewType(desc.dimension, texture->desc.multisampling.sampleCount, arraySize),
            { desc.mipSlice, mipLevels },
            { desc.arrayIndex, arraySize },
            mapTextureSwizzleChannels(desc.componentMapping)
        );
    }

    MetalTextureView::~MetalTextureView() {
        MetalAutoreleasePool releasePool;
        texture->release();
    }'''
        new_tex_view = '''#if !PLUME_MACOS
        const MTL::PixelFormat viewPixelFormat = mapIOSPixelFormat(desc.format);
        const MTL::TextureType viewType = mapTextureViewType(desc.dimension, texture->desc.multisampling.sampleCount, arraySize);
        if (texture->mtl != nullptr &&
            viewPixelFormat == texture->mtl->pixelFormat() &&
            viewType == texture->mtl->textureType() &&
            desc.mipSlice == 0 && mipLevels == texture->mtl->mipmapLevelCount() &&
            desc.arrayIndex == 0 && arraySize == texture->mtl->arrayLength() &&
            isIOSIdentitySwizzle(desc.componentMapping)) {
            this->texture = texture->mtl->retain();
        } else {
            this->texture = (texture->mtl != nullptr) ? texture->mtl->newTextureView(
                viewPixelFormat,
                viewType,
                { desc.mipSlice, mipLevels },
                { desc.arrayIndex, arraySize },
                mapTextureSwizzleChannels(desc.componentMapping)
            ) : nullptr;
        }
#else
        const MTL::PixelFormat viewPixelFormat = mapPixelFormat(desc.format);
        this->texture = (texture->mtl != nullptr) ? texture->mtl->newTextureView(
            viewPixelFormat,
            mapTextureViewType(desc.dimension, texture->desc.multisampling.sampleCount, arraySize),
            { desc.mipSlice, mipLevels },
            { desc.arrayIndex, arraySize },
            mapTextureSwizzleChannels(desc.componentMapping)
        ) : nullptr;
#endif
#if !PLUME_MACOS
        if (this->texture != nullptr && this->texture != texture->mtl && texture->device != nullptr) {
            texture->device->addResource(this->texture, false);
        }
        if (this->texture == nullptr) {
            char errBuf[256];
            std::snprintf(errBuf, sizeof(errBuf),
                "newTextureView FAILED: parentNull=%d viewFmt=%d parentFmt=%d dim=%d mips=%u/%u arr=%u/%u",
                texture->mtl == nullptr ? 1 : 0, static_cast<int>(desc.format), static_cast<int>(texture->desc.format),
                static_cast<int>(desc.dimension), desc.mipSlice, mipLevels, desc.arrayIndex, arraySize);
            MarathonIOS_LogLine("METAL_ERR", errBuf);
        }
#endif
    }

    MetalTextureView::~MetalTextureView() {
        MetalAutoreleasePool releasePool;
#if !PLUME_MACOS
        if (texture != nullptr) {
            const bool isDistinctView = (parentTexture == nullptr || texture != parentTexture->mtl);
            deferIOSResourceRelease(
                (isDistinctView && parentTexture != nullptr) ? parentTexture->device : nullptr,
                texture,
                isDistinctView,
                false);
            texture = nullptr;
        }
#else
        if (texture != nullptr) {
            texture->release();
        }
#endif
    }'''
        assert old_tex_view in msrc, "Failed to locate MetalTextureView ctor/dtor in plume_metal.cpp"
        msrc = msrc.replace(old_tex_view, new_tex_view, 1)

        # 2a-bc. MetalCommandList::copyTextureRegion: software BC1-BC7 decode on Apple A13-A16 GPUs (zero cost when supportsBCTextureCompression == YES)
        old_copy_tex = '''            activeBlitEncoder->pushDebugGroup(MTLSTR("CopyTextureRegion"));
            activeBlitEncoder->copyFromBuffer(
                srcBuffer->mtl,
                srcLocation.placedFootprint.offset,
                bytesPerRow,
                bytesPerImage,
                size,
                dstTexture->mtl,
                dstLocation.subresource.arrayIndex,
                dstLocation.subresource.mipLevel,
                dstOrigin
            );
            activeBlitEncoder->popDebugGroup();'''
        new_copy_tex = '''            activeBlitEncoder->pushDebugGroup(MTLSTR("CopyTextureRegion"));
#if !PLUME_MACOS
            const marathon_ios::BCFormat iosBcFmt = g_iosSupportsBC.load(std::memory_order_relaxed)
                ? marathon_ios::BCFormat::None
                : mapIOSBCFormat(dstTexture->desc.format);
            if (iosBcFmt != marathon_ios::BCFormat::None && dstTexture->mtl != nullptr && srcBuffer->mtl != nullptr) {
                const uint32_t dstBpp = marathon_ios::GetBCDecodedBytesPerPixel(iosBcFmt);
                const uint32_t dstBytesPerRow = static_cast<uint32_t>(size.width) * dstBpp;
                const uint32_t dstBytesPerImage = dstBytesPerRow * static_cast<uint32_t>(size.height);
                const size_t totalDecodedBytes = static_cast<size_t>(dstBytesPerImage) * static_cast<size_t>(size.depth);
                const uint8_t *srcBase = static_cast<const uint8_t *>(srcBuffer->mtl->contents());
                MTL::Buffer *decodedBuf = (srcBase != nullptr && totalDecodedBytes > 0)
                    ? dstTexture->device->mtl->newBuffer(totalDecodedBytes, MTL::ResourceStorageModeShared)
                    : nullptr;
                if (decodedBuf != nullptr) {
                    marathon_ios::DecodeBCImage(
                        iosBcFmt,
                        srcBase + srcLocation.placedFootprint.offset,
                        bytesPerRow,
                        bytesPerImage,
                        static_cast<uint8_t *>(decodedBuf->contents()),
                        dstBytesPerRow,
                        dstBytesPerImage,
                        static_cast<uint32_t>(size.width),
                        static_cast<uint32_t>(size.height),
                        static_cast<uint32_t>(size.depth)
                    );
                    activeBlitEncoder->copyFromBuffer(
                        decodedBuf,
                        0,
                        dstBytesPerRow,
                        dstBytesPerImage,
                        size,
                        dstTexture->mtl,
                        dstLocation.subresource.arrayIndex,
                        dstLocation.subresource.mipLevel,
                        dstOrigin
                    );
                    mtl->addCompletedHandler([decodedBuf](MTL::CommandBuffer *) {
                        decodedBuf->release();
                    });
                }
            } else
#endif
            if (srcBuffer != nullptr && srcBuffer->mtl != nullptr && dstTexture != nullptr && dstTexture->mtl != nullptr) {
                activeBlitEncoder->copyFromBuffer(
                    srcBuffer->mtl,
                    srcLocation.placedFootprint.offset,
                    bytesPerRow,
                    bytesPerImage,
                    size,
                    dstTexture->mtl,
                    dstLocation.subresource.arrayIndex,
                    dstLocation.subresource.mipLevel,
                    dstOrigin
                );
            }
            activeBlitEncoder->popDebugGroup();'''
        assert old_copy_tex in msrc, "Failed to locate copyFromBuffer in MetalCommandList::copyTextureRegion"
        msrc = msrc.replace(old_copy_tex, new_copy_tex, 1)

        # 2b. MetalShader / MetalComputePipeline / MetalGraphicsPipeline: avoid dispatch_get_main_queue() leak & log shader/PSO errors to ios_debug.log
        old_shader_dispatch = '''        NS::Error *error = nullptr;
        const dispatch_data_t dispatchData = dispatch_data_create(data, size, dispatch_get_main_queue(), ^{});
        library = device->mtl->newLibrary(dispatchData, &error);

        if (error != nullptr) {
            fprintf(stderr, "MTLDevice newLibraryWithSource: failed with error %s.\\\\n", error->localizedDescription()->utf8String());
            return;
        }'''
        new_shader_dispatch = '''        NS::Error *error = nullptr;
        const dispatch_data_t dispatchData = dispatch_data_create(data, size, nullptr, DISPATCH_DATA_DESTRUCTOR_DEFAULT);
        library = device->mtl->newLibrary(dispatchData, &error);
        if (dispatchData != nullptr) {
            dispatch_release(dispatchData);
        }

        if (error != nullptr || library == nullptr) {
            const char* errStr = (error && error->localizedDescription()) ? error->localizedDescription()->utf8String() : "null MTLLibrary";
            fprintf(stderr, "MTLDevice newLibraryWithSource: failed with error %s.\\\\n", errStr);
#if !PLUME_MACOS
            MarathonIOS_LogLine("METAL_ERR", errStr);
#endif
            return;
        }'''
        assert old_shader_dispatch in msrc, "Failed to locate dispatch_data_create in MetalShader"
        msrc = msrc.replace(old_shader_dispatch, new_shader_dispatch, 1)

        msrc = msrc.replace(
            "        functionName->release();\\n        library->release();",
            "        if (functionName != nullptr) functionName->release();\\n        if (library != nullptr) library->release();",
            1
        )

        old_create_fn = '''        NS::Error *error = nullptr;
        MTL::Function *function = library->newFunction(functionName, values, &error);
        values->release();

        if (error != nullptr) {
            fprintf(stderr, "MTLLibrary newFunction: failed with error: %s.\\\\n", error->localizedDescription()->utf8String());
            return nullptr;
        }'''
        new_create_fn = '''        if (library == nullptr) {
            values->release();
            return nullptr;
        }
        NS::Error *error = nullptr;
        MTL::Function *function = library->newFunction(functionName, values, &error);
        values->release();

        if (error != nullptr || function == nullptr) {
            const char* errStr = (error && error->localizedDescription()) ? error->localizedDescription()->utf8String() : "null MTLFunction";
            fprintf(stderr, "MTLLibrary newFunction: failed with error: %s.\\\\n", errStr);
#if !PLUME_MACOS
            MarathonIOS_LogLine("METAL_ERR", errStr);
#endif
            return nullptr;
        }'''
        assert old_create_fn in msrc, "Failed to locate MetalShader::createFunction in plume_metal.cpp"
        msrc = msrc.replace(old_create_fn, new_create_fn, 1)

        old_cpso_err = '''        if (error != nullptr) {
            fprintf(stderr, "MTLDevice newComputePipelineStateWithDescriptor: failed with error %s.\\\\n", error->localizedDescription()->utf8String());
            return;
        }'''
        new_cpso_err = '''        if (error != nullptr || state.pipelineState == nullptr) {
            const char* errStr = (error && error->localizedDescription()) ? error->localizedDescription()->utf8String() : "null ComputePipelineState";
            fprintf(stderr, "MTLDevice newComputePipelineStateWithDescriptor: failed with error %s.\\\\n", errStr);
#if !PLUME_MACOS
            MarathonIOS_LogLine("METAL_ERR", errStr);
#endif
            return;
        }'''
        assert old_cpso_err in msrc, "Failed to locate MetalComputePipeline error check in plume_metal.cpp"
        msrc = msrc.replace(old_cpso_err, new_cpso_err, 1)

        old_gpso_err = '''        if (error != nullptr) {
            fprintf(stderr, "MTLDevice newRenderPipelineState: failed with error %s.\\\\n", error->localizedDescription()->utf8String());
            return;
        }'''
        new_gpso_err = '''        if (error != nullptr || state.renderPipelineState == nullptr) {
            const char* errStr = (error && error->localizedDescription()) ? error->localizedDescription()->utf8String() : "null RenderPipelineState";
            fprintf(stderr, "MTLDevice newRenderPipelineState: failed with error %s.\\\\n", errStr);
#if !PLUME_MACOS
            MarathonIOS_LogLine("METAL_ERR", errStr);
#endif
            return;
        }'''
        assert old_gpso_err in msrc, "Failed to locate MetalGraphicsPipeline error check in plume_metal.cpp"
        msrc = msrc.replace(old_gpso_err, new_gpso_err, 1)

        # 2c. MetalDescriptorSet: thread-safe resourceEntries mutex + null guards + generation counter for pre-draw useResource()
        old_ds_dtor = '''    MetalDescriptorSet::~MetalDescriptorSet() {
        MetalAutoreleasePool releasePool;
        for (const auto &entry : resourceEntries) {
            if (entry.resource != nullptr) {
                entry.resource->release();
            }
        }

        if (argumentBuffer.mtl != nullptr) {
            argumentBuffer.mtl->release();
        }
    }'''
        new_ds_dtor = '''    MetalDescriptorSet::~MetalDescriptorSet() {
        MetalAutoreleasePool releasePool;
#if !PLUME_MACOS
        untrackIOSModDescriptorSetSamplers(this);
#endif
        std::vector<MTL::Resource*> toRelease;
        {
#if !PLUME_MACOS
            std::lock_guard<std::mutex> lock(g_iosDescriptorSetMutex);
#endif
            toRelease.reserve(resourceEntries.size());
            for (auto &entry : resourceEntries) {
                if (entry.resource != nullptr) {
                    toRelease.push_back(entry.resource);
                    entry.resource = nullptr;
                }
            }
        }
        for (MTL::Resource* res : toRelease) {
#if !PLUME_MACOS
            deferIOSResourceRelease(nullptr, res, false, false);
#else
            res->release();
#endif
        }

        if (argumentBuffer.mtl != nullptr) {
#if !PLUME_MACOS
            deferIOSResourceRelease(nullptr, argumentBuffer.mtl, false, false);
            argumentBuffer.mtl = nullptr;
#else
            argumentBuffer.mtl->release();
#endif
        }
    }'''
        assert old_ds_dtor in msrc, "Failed to locate MetalDescriptorSet::~MetalDescriptorSet in plume_metal.cpp"
        msrc = msrc.replace(old_ds_dtor, new_ds_dtor, 1)

        old_ds_set = '''        if (descriptor != nullptr) {
            const uint32_t argumentIndex = descriptorIndex - indexBase + bindingIndex;
            const uint32_t argumentOffset = argumentIndex * sizeof(uint64_t);

            // For Tier 2, get pointer to argument buffer for direct writes
            uint8_t *bufferPtr = nullptr;
            if (device->useArgumentBuffersTier2) {
                bufferPtr = static_cast<uint8_t*>(argumentBuffer.mtl->contents()) + argumentBuffer.offset;
            }

            switch (dtype) {
                case MTL::DataTypeTexture: {
                    const TextureDescriptor *textureDescriptor = static_cast<const TextureDescriptor *>(descriptor);
                    nativeResource = textureDescriptor->texture;
                    MTL::Texture *nativeTexture = static_cast<MTL::Texture *>(nativeResource);
                    if (device->useArgumentBuffersTier2) {
                        *reinterpret_cast<MTL::ResourceID*>(bufferPtr + argumentOffset) = nativeTexture->gpuResourceID();
                    } else {
                        argumentBuffer.argumentEncoder->setTexture(nativeTexture, argumentIndex);
                    }
                    nativeTexture->retain();
                    break;
                }
                case MTL::DataTypePointer: {
                    const BufferDescriptor *bufferDescriptor = static_cast<const BufferDescriptor *>(descriptor);
                    nativeResource = bufferDescriptor->buffer;
                    MTL::Buffer *nativeBuffer = static_cast<MTL::Buffer *>(nativeResource);
                    if (device->useDirectBufferAddresses) {
                        uint64_t gpuAddress = nativeBuffer->gpuAddress() + bufferDescriptor->offset;
                        *reinterpret_cast<uint64_t*>(bufferPtr + argumentOffset) = gpuAddress;
                    } else {
                        argumentBuffer.argumentEncoder->setBuffer(nativeBuffer, bufferDescriptor->offset, argumentIndex);
                    }
                    nativeBuffer->retain();
                    break;
                }
                case MTL::DataTypeSampler: {
                    const SamplerDescriptor *samplerDescriptor = static_cast<const SamplerDescriptor *>(descriptor);
                    if (device->useArgumentBuffersTier2) {
                        *reinterpret_cast<MTL::ResourceID*>(bufferPtr + argumentOffset) = samplerDescriptor->state->gpuResourceID();
                    } else {
                        argumentBuffer.argumentEncoder->setSamplerState(samplerDescriptor->state, argumentIndex);
                    }
                    break;
                }

                default:
                    assert(false && "Unsupported descriptor type.");
            }
        }

        if (argumentBuffer.mtl->storageMode() == MTL::StorageModeManaged) {
            argumentBuffer.mtl->didModifyRange(NS::Range(argumentBuffer.offset, argumentBuffer.mtl->length() - argumentBuffer.offset));
        }

        MTL::Resource *oldResource = resourceEntries[descriptorIndex].resource;
        if (oldResource != nullptr) {
            oldResource->release();
        }

        resourceEntries[descriptorIndex].resource = nativeResource;
        resourceEntries[descriptorIndex].type = descriptorType;'''
        new_ds_set = '''        const uint32_t argumentIndex = descriptorIndex - indexBase + bindingIndex;
        const uint32_t argumentOffset = argumentIndex * sizeof(uint64_t);
        uint8_t *bufferPtr = nullptr;
        if (device->useArgumentBuffersTier2 && argumentBuffer.mtl != nullptr) {
            bufferPtr = static_cast<uint8_t*>(argumentBuffer.mtl->contents()) + argumentBuffer.offset;
        }

        MTL::Resource *oldResource = nullptr;
        {
#if !PLUME_MACOS
            // Atomic across argument buffer write + resourceEntries + generation bump so RenderThread NEVER
            // observes a new gpuResourceID in argumentBuffer before bindIOSDescriptorSetResources sees it!
            std::lock_guard<std::mutex> lock(g_iosDescriptorSetMutex);
#endif
            if (descriptor != nullptr) {
                switch (dtype) {
                    case MTL::DataTypeTexture: {
                        const TextureDescriptor *textureDescriptor = static_cast<const TextureDescriptor *>(descriptor);
                        nativeResource = textureDescriptor->texture;
                        MTL::Texture *nativeTexture = static_cast<MTL::Texture *>(nativeResource);
                        if (nativeTexture != nullptr) {
                            if (device->useArgumentBuffersTier2) {
                                if (bufferPtr != nullptr) {
                                    *reinterpret_cast<MTL::ResourceID*>(bufferPtr + argumentOffset) = nativeTexture->gpuResourceID();
                                }
                            } else {
                                argumentBuffer.argumentEncoder->setTexture(nativeTexture, argumentIndex);
                            }
                            nativeTexture->retain();
                        } else {
#if !PLUME_MACOS
                            MarathonIOS_LogLine("METAL_ERR", "setDescriptor received null MTL::Texture");
#endif
                        }
                        break;
                    }
                    case MTL::DataTypePointer: {
                        const BufferDescriptor *bufferDescriptor = static_cast<const BufferDescriptor *>(descriptor);
                        nativeResource = bufferDescriptor->buffer;
                        MTL::Buffer *nativeBuffer = static_cast<MTL::Buffer *>(nativeResource);
                        if (nativeBuffer != nullptr) {
                            if (device->useDirectBufferAddresses) {
                                if (bufferPtr != nullptr) {
                                    uint64_t gpuAddress = nativeBuffer->gpuAddress() + bufferDescriptor->offset;
                                    *reinterpret_cast<uint64_t*>(bufferPtr + argumentOffset) = gpuAddress;
                                }
                            } else {
                                argumentBuffer.argumentEncoder->setBuffer(nativeBuffer, bufferDescriptor->offset, argumentIndex);
                            }
                            nativeBuffer->retain();
                        } else {
#if !PLUME_MACOS
                            MarathonIOS_LogLine("METAL_ERR", "setDescriptor received null MTL::Buffer");
#endif
                        }
                        break;
                    }
                    case MTL::DataTypeSampler: {
                        const SamplerDescriptor *samplerDescriptor = static_cast<const SamplerDescriptor *>(descriptor);
                        if (samplerDescriptor->state != nullptr) {
                            MTL::SamplerState *boundSampler = samplerDescriptor->state;
#if !PLUME_MACOS
                            if (MarathonIOS_IsModRuntimeActive()) {
                                MTL::ResourceID *tier2SlotPtr = (device->useArgumentBuffersTier2 && bufferPtr != nullptr)
                                    ? reinterpret_cast<MTL::ResourceID*>(bufferPtr + argumentOffset)
                                    : nullptr;
                                boundSampler = resolveAndTrackIOSModSampler(
                                    this, tier2SlotPtr, argumentIndex, samplerDescriptor->state, MarathonIOS_GetModPerfTier());
                            }
#endif
                            if (device->useArgumentBuffersTier2) {
                                if (bufferPtr != nullptr) {
                                    *reinterpret_cast<MTL::ResourceID*>(bufferPtr + argumentOffset) = boundSampler->gpuResourceID();
                                }
                            } else {
                                argumentBuffer.argumentEncoder->setSamplerState(boundSampler, argumentIndex);
                            }
                        }
                        break;
                    }

                    default:
                        assert(false && "Unsupported descriptor type.");
                }
            } else {
                // Clear stale GPU resource ID / pointer in argument buffer when a descriptor slot is unbound!
                if (dtype == MTL::DataTypeTexture) {
                    if (device->useArgumentBuffersTier2) {
                        if (bufferPtr != nullptr) {
                            *reinterpret_cast<uint64_t*>(bufferPtr + argumentOffset) = 0ULL;
                        }
                    } else {
                        argumentBuffer.argumentEncoder->setTexture(nullptr, argumentIndex);
                    }
                } else if (dtype == MTL::DataTypePointer) {
                    if (device->useDirectBufferAddresses) {
                        if (bufferPtr != nullptr) {
                            *reinterpret_cast<uint64_t*>(bufferPtr + argumentOffset) = 0ULL;
                        }
                    } else {
                        argumentBuffer.argumentEncoder->setBuffer(nullptr, 0, argumentIndex);
                    }
                }
            }

            if (argumentBuffer.mtl != nullptr && argumentBuffer.mtl->storageMode() == MTL::StorageModeManaged) {
                argumentBuffer.mtl->didModifyRange(NS::Range(argumentBuffer.offset, argumentBuffer.mtl->length() - argumentBuffer.offset));
            }

            oldResource = resourceEntries[descriptorIndex].resource;
            resourceEntries[descriptorIndex].resource = nativeResource;
            resourceEntries[descriptorIndex].type = descriptorType;
#if !PLUME_MACOS
            if (nativeResource != nullptr) {
                g_iosDescriptorGen.fetch_add(1, std::memory_order_release);
            }
#endif
        }
        if (oldResource != nullptr) {
#if !PLUME_MACOS
            deferIOSResourceRelease(nullptr, oldResource, false, false);
#else
            oldResource->release();
#endif
        }'''
        assert old_ds_set in msrc, "Failed to locate MetalDescriptorSet::setDescriptor in plume_metal.cpp"
        msrc = msrc.replace(old_ds_set, new_ds_set, 1)

        # 2d. MetalSwapChain::present: transfer drawable ownership, RETAINED commandBuffer() on iOS, log Metal errors
        old_present_drawable = '''        const MetalDrawable &drawable = drawables[textureIndex];
        assert(drawable.mtl != nullptr && "Cannot present without a valid drawable.");

        // Create a new command buffer just for presenting
        MTL::CommandBuffer *presentBuffer = commandQueue->mtl->commandBufferWithUnretainedReferences();
        presentBuffer->setLabel(MTLSTR("Present Command Buffer"));
        presentBuffer->enqueue();

        for (uint32_t i = 0; i < waitSemaphoreCount; i++) {
            MetalCommandSemaphore *interfaceSemaphore = static_cast<MetalCommandSemaphore *>(waitSemaphores[i]);
            presentBuffer->encodeWait(interfaceSemaphore->mtl, interfaceSemaphore->mtlEventValue++);
        }

        const uint64_t presentId = ++currentPresentId;

        // According to Apple, presenting via scheduled handler is more performant than using the presentDrawable method.
        // We grab the underlying drawable because we might've acquired a new one by now and the old one would have been released.
        CA::MetalDrawable *drawableMtl = drawable.mtl->retain();'''
        new_present_drawable = '''        MetalDrawable &drawable = drawables[textureIndex];
        CA::MetalDrawable *drawableMtl = drawable.mtl;
        drawable.mtl = nullptr;
#if !PLUME_MACOS
        if (MarathonIOS_IsAppSuspended()) {
            // PASS 2 (Task 1): NEVER commit a Present Command Buffer while app is backgrounded!
            if (drawableMtl != nullptr) {
                drawableMtl->release();
                drawableMtl = nullptr;
            }
            const uint64_t presentId = ++currentPresentId;
            {
                std::lock_guard lock(lastPresentedIdMutex);
                lastPresentedId = std::max(lastPresentedId, presentId);
            }
            lastPresentedIdCondVar.notify_all();
            return false;
        }
#endif
        if (drawableMtl == nullptr) {
#if !PLUME_MACOS
            // Single-owner deferred MetalFX FrameGen presentation: Plume held ZERO CAMetalDrawables
            // during 3D rendering so RunMetalFXPacerThread exclusively owns the 3-drawable pool!
            // Still consume waitSemaphores and advance presentId/lastPresentedId so wait() stays synced.
            MTL::CommandBuffer *syncBuffer = commandQueue->mtl->commandBuffer();
            syncBuffer->setLabel(MTLSTR("Deferred MetalFX Present Sync"));
            syncBuffer->enqueue();
            for (uint32_t i = 0; i < waitSemaphoreCount; i++) {
                MetalCommandSemaphore *interfaceSemaphore = static_cast<MetalCommandSemaphore *>(waitSemaphores[i]);
                syncBuffer->encodeWait(interfaceSemaphore->mtl, interfaceSemaphore->mtlEventValue++);
            }
            const uint64_t presentId = ++currentPresentId;
            syncBuffer->addCompletedHandler([presentId, this](MTL::CommandBuffer* cmdBuffer) {
                logIOSMetalCmdBufferError("present-deferred", cmdBuffer);
                {
                    std::lock_guard lock(lastPresentedIdMutex);
                    lastPresentedId = std::max(lastPresentedId, presentId);
                }
                lastPresentedIdCondVar.notify_all();
            });
            attachIOSDeferredCompletion(syncBuffer);
            syncBuffer->commit();
            return true;
#else
            return false;
#endif
        }

        // Create a new command buffer just for presenting (RETAINED references on iOS to prevent InvalidResource faults!)
#if !PLUME_MACOS
        MTL::CommandBuffer *presentBuffer = commandQueue->mtl->commandBuffer();
#else
        MTL::CommandBuffer *presentBuffer = commandQueue->mtl->commandBufferWithUnretainedReferences();
#endif
        presentBuffer->setLabel(MTLSTR("Present Command Buffer"));
        presentBuffer->enqueue();

        for (uint32_t i = 0; i < waitSemaphoreCount; i++) {
            MetalCommandSemaphore *interfaceSemaphore = static_cast<MetalCommandSemaphore *>(waitSemaphores[i]);
            presentBuffer->encodeWait(interfaceSemaphore->mtl, interfaceSemaphore->mtlEventValue++);
        }

        const uint64_t presentId = ++currentPresentId;'''
        assert old_present_drawable in msrc, "Failed to locate drawable retain in MetalSwapChain::present"
        msrc = msrc.replace(old_present_drawable, new_present_drawable, 1)

        old_present_sched = '''        presentBuffer->addScheduledHandler([drawableMtl](MTL::CommandBuffer* cmdBuffer) {
            drawableMtl->present();
        });'''
        new_present_sched = '''#if !PLUME_MACOS
        // Apple-recommended scheduled-handler presentation (matches upstream Plume & avoids 40 FPS
        // CAImageQueue VBlank stalling observed with presentDrawable: on 60Hz iOS OLED displays!).
        presentBuffer->addScheduledHandler([drawableMtl](MTL::CommandBuffer* cmdBuffer) {
            (void)cmdBuffer;
            presentIOSDrawable(drawableMtl, 60);
            MarathonIOS_PerfRecordPlumePresent();
        });
#else
        presentBuffer->addScheduledHandler([drawableMtl](MTL::CommandBuffer* cmdBuffer) {
            drawableMtl->present();
        });
#endif'''
        assert old_present_sched in msrc, "Failed to locate presentBuffer scheduled handler in plume_metal.cpp"
        msrc = msrc.replace(old_present_sched, new_present_sched, 1)

        old_present_done = '''        presentBuffer->addCompletedHandler([drawableMtl, presentId, this](MTL::CommandBuffer* cmdBuffer) {
            currentAvailableDrawableIndex = (currentAvailableDrawableIndex + 1) % MAX_DRAWABLES;
            drawableMtl->release();'''
        new_present_done = '''#if !PLUME_MACOS
        attachIOSDeferredCompletion(presentBuffer);
#endif
        presentBuffer->addCompletedHandler([drawableMtl, presentId, this](MTL::CommandBuffer* cmdBuffer) {
#if !PLUME_MACOS
            logIOSMetalCmdBufferError("present", cmdBuffer);
#endif
            drawableMtl->release();'''
        assert old_present_done in msrc, "Failed to locate presentBuffer completed handler in plume_metal.cpp"
        msrc = msrc.replace(old_present_done, new_present_done, 1)

        # 2e. MetalSwapChain::acquireTexture: skip while suspended + single-owner deferred MetalFX + release stale slot before nextDrawable()
        old_acq_full = '''        // Create a command buffer just to encode the signal
        MetalAutoreleasePool releasePool;
        MTL::CommandBuffer *acquireBuffer = commandQueue->mtl->commandBufferWithUnretainedReferences();
        acquireBuffer->setLabel(MTLSTR("Acquire Drawable Command Buffer"));
        const MetalCommandSemaphore *interfaceSemaphore = static_cast<MetalCommandSemaphore *>(signalSemaphore);
        acquireBuffer->enqueue();
        acquireBuffer->encodeSignalEvent(interfaceSemaphore->mtl, interfaceSemaphore->mtlEventValue);
        acquireBuffer->commit();

        CA::MetalDrawable *nextDrawable = layer->nextDrawable();
        if (nextDrawable == nullptr) {
            fprintf(stderr, "No more drawables available for rendering.\\\\n");
            return false;
        }

        // Set the texture index and drawable data
        *textureIndex = currentAvailableDrawableIndex;
        MetalDrawable &drawable = drawables[currentAvailableDrawableIndex];
        drawable.desc.width = width;
        drawable.desc.height = height;
        drawable.desc.flags = RenderTextureFlag::RENDER_TARGET;
        drawable.desc.format = mapRenderFormat(nextDrawable->texture()->pixelFormat());
        if (drawable.mtl) {
            // Release our reference before replacing.
            drawable.mtl->release();
        }
        drawable.mtl = nextDrawable;

        drawable.mtl->retain();

        return true;'''
        new_acq_full = '''        MetalAutoreleasePool releasePool;
#if !PLUME_MACOS
        if (MarathonIOS_IsAppSuspended()) {
            return false;
        }
#endif
        const uint32_t slotIndex = currentAvailableDrawableIndex;
        MetalDrawable &drawable = drawables[slotIndex];
        if (drawable.mtl != nullptr) {
            // Release any previous drawable before asking iOS CAMetalLayer (3-drawable pool) for the next one.
            drawable.mtl->release();
            drawable.mtl = nullptr;
        }
#if !PLUME_MACOS
        if (MarathonIOS_MetalFXOwnsPresentation()) {
            // Single-owner MetalFX FrameGen: hold ZERO CAMetalDrawables on the Plume render thread!
            // RunMetalFXPacerThread acquires & presents Frame A (interp) and Frame B (real) ONLY after
            // MTLSharedEventListener signals GPU completion, keeping all 3 layer drawables free!
            MTL::CommandBuffer *acquireBuffer = commandQueue->mtl->commandBuffer();
            acquireBuffer->setLabel(MTLSTR("Acquire Deferred MetalFX Command Buffer"));
            const MetalCommandSemaphore *interfaceSemaphore = static_cast<MetalCommandSemaphore *>(signalSemaphore);
            acquireBuffer->enqueue();
            acquireBuffer->encodeSignalEvent(interfaceSemaphore->mtl, interfaceSemaphore->mtlEventValue);
            attachIOSDeferredCompletion(acquireBuffer);
            acquireBuffer->commit();

            *textureIndex = slotIndex;
            currentAvailableDrawableIndex = (slotIndex + 1) % MAX_DRAWABLES;
            drawable.desc.width = width;
            drawable.desc.height = height;
            drawable.desc.flags = RenderTextureFlag::RENDER_TARGET;
            drawable.desc.format = desc.format;
            drawable.mtl = nullptr;
            return true;
        }
#endif

#if !PLUME_MACOS
        const auto tNextDrw0 = std::chrono::steady_clock::now();
        CA::MetalDrawable *nextDrawable = layer->nextDrawable();
        const uint64_t nextDrwUs = static_cast<uint64_t>(
            std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - tNextDrw0).count());
        MarathonIOS_PerfRecordNextDrawableUs(nextDrwUs);
#else
        CA::MetalDrawable *nextDrawable = layer->nextDrawable();
#endif
        if (nextDrawable == nullptr) {
            fprintf(stderr, "No more drawables available for rendering.\\\\n");
            return false;
        }
#if !PLUME_MACOS
        if (nextDrawable->texture() != nullptr) {
            const uint32_t texW = static_cast<uint32_t>(nextDrawable->texture()->width());
            const uint32_t texH = static_cast<uint32_t>(nextDrawable->texture()->height());
            if (texW != width || texH != height) {
                return false;
            }
        }
#endif
        // Signal acquire semaphore only once a valid drawable has been obtained.
#if !PLUME_MACOS
        MTL::CommandBuffer *acquireBuffer = commandQueue->mtl->commandBuffer();
#else
        MTL::CommandBuffer *acquireBuffer = commandQueue->mtl->commandBufferWithUnretainedReferences();
#endif
        acquireBuffer->setLabel(MTLSTR("Acquire Drawable Command Buffer"));
        const MetalCommandSemaphore *interfaceSemaphore = static_cast<MetalCommandSemaphore *>(signalSemaphore);
        acquireBuffer->enqueue();
        acquireBuffer->encodeSignalEvent(interfaceSemaphore->mtl, interfaceSemaphore->mtlEventValue);
#if !PLUME_MACOS
        attachIOSDeferredCompletion(acquireBuffer);
#endif
        acquireBuffer->commit();

        // Set the texture index and drawable data, then advance round-robin index safely on render thread
        *textureIndex = slotIndex;
        currentAvailableDrawableIndex = (slotIndex + 1) % MAX_DRAWABLES;
        drawable.desc.width = width;
        drawable.desc.height = height;
        drawable.desc.flags = RenderTextureFlag::RENDER_TARGET;
        drawable.desc.format = mapRenderFormat(nextDrawable->texture()->pixelFormat());
        drawable.mtl = nextDrawable;
        drawable.mtl->retain();

        return true;'''
        assert old_acq_full in msrc, "Failed to locate acquireTexture body in plume_metal.cpp"
        msrc = msrc.replace(old_acq_full, new_acq_full, 1)

        # 2f. MetalCommandList::begin/end & MetalCommandQueue::executeCommandLists: RETAINED commandBuffer() on Vanilla, unretained on Mod + draw/pass/barrier stats on iOS
        old_cl_begin = '''        startedEncoding = false;
        mtl = queue->mtl->commandBufferWithUnretainedReferences();'''
        new_cl_begin = '''        startedEncoding = false;
#if !PLUME_MACOS
        drainIOSDeferredReleases(false);
        resetIOSRenderEncoderStateCache();
        g_iosFrameDraws = 0;
        g_iosFramePasses = 0;
        g_iosFrameKeptBarriers = 0;
        g_iosFrameSplitBarriers = 0;
        if (MarathonIOS_IsModRuntimeActive()) {
            const int modTier = MarathonIOS_GetModPerfTier();
            if (modTier < g_iosModLastShadowClearTier) {
                resetIOSModClearedShadowTex();
            }
            g_iosModLastShadowClearTier = modTier;
            refreshIOSModBoundSamplersForTier(modTier);
            g_iosModActivePassKind = 0;
            std::memset(g_iosModDrawsByPass, 0, sizeof(g_iosModDrawsByPass));
            std::memset(g_iosModPassesByPass, 0, sizeof(g_iosModPassesByPass));
            g_iosModShadowDrawsAttempted = 0;
            g_iosModShadowDrawsSkipped = 0;
            g_iosModShadowDrawsCulled = 0;
            g_iosModShadowPassIndex = 0;
            g_iosModCurrentShadowPassDraws = 0;
            g_iosModSkipShadowDraws = false;
        } else if (g_iosModClearedShadowTexCount > 0 || g_iosModLastShadowClearTier != 0) {
            resetIOSModClearedShadowTex();
            g_iosModLastShadowClearTier = 0;
        }
        mtl = MarathonIOS_IsModRuntimeActive()
            ? queue->mtl->commandBufferWithUnretainedReferences()
            : queue->mtl->commandBuffer();
#else
        mtl = queue->mtl->commandBufferWithUnretainedReferences();
#endif'''
        assert old_cl_begin in msrc, "Failed to locate MetalCommandList::begin commandBuffer in plume_metal.cpp"
        msrc = msrc.replace(old_cl_begin, new_cl_begin, 1)

        old_cl_commit = '''    void MetalCommandList::commit() {
        mtl->commit();
        mtl->release();
        mtl = nullptr;
    }'''
        new_cl_commit = '''    void MetalCommandList::commit() {
#if !PLUME_MACOS
        if (MarathonIOS_IsAppSuspended()) {
            // PASS 2 (Task 1): NEVER submit GPU work while backgrounded (prevents gpus_ReturnNotPermittedKillClient!)
            if (mtl != nullptr) {
                mtl->release();
                mtl = nullptr;
            }
            return;
        }
        attachIOSDeferredCompletion(mtl);
#endif
        mtl->commit();
        mtl->release();
        mtl = nullptr;
    }'''
        assert old_cl_commit in msrc, "Failed to locate MetalCommandList::commit in plume_metal.cpp"
        msrc = msrc.replace(old_cl_commit, new_cl_commit, 1)

        old_cl_end = '''        for (uint32_t i = 0; i < MAX_VERTEX_BUFFER_BINDINGS; i++) {
            vertexBuffers[i] = nullptr;
            vertexBufferOffsets[i] = 0;
        }
    }'''
        new_cl_end = '''        for (uint32_t i = 0; i < MAX_VERTEX_BUFFER_BINDINGS; i++) {
            vertexBuffers[i] = nullptr;
            vertexBufferOffsets[i] = 0;
        }
#if !PLUME_MACOS
        if (g_iosFrameDraws > 0 || g_iosFramePasses > 0) {
            MarathonIOS_PerfRecordMetalStats(g_iosFrameDraws, g_iosFramePasses, g_iosFrameKeptBarriers, g_iosFrameSplitBarriers);
            if (MarathonIOS_IsModRuntimeActive()) {
                g_iosModPrevFrameShadowDraws = g_iosModShadowDrawsAttempted;
                MarathonIOS_PerfRecordModShadowSkip(g_iosModShadowDrawsSkipped);
                MarathonIOS_PerfRecordModShadowCull(g_iosModShadowDrawsCulled);
                MarathonIOS_PerfRecordModPassStats(
                    g_iosModDrawsByPass[0], g_iosModDrawsByPass[1], g_iosModDrawsByPass[2],
                    g_iosModDrawsByPass[3], g_iosModDrawsByPass[4],
                    g_iosModPassesByPass[0], g_iosModPassesByPass[1], g_iosModPassesByPass[2],
                    g_iosModPassesByPass[3], g_iosModPassesByPass[4]);
            }
        }
        g_iosModSkipShadowDraws = false;
        resetIOSRenderEncoderStateCache();
#endif
    }'''
        assert old_cl_end in msrc, "Failed to locate MetalCommandList::end tail in plume_metal.cpp"
        msrc = msrc.replace(old_cl_end, new_cl_end, 1)

        # 2f1. Step A4 / Step B3 Mod-only TBDR non-attachment barrier pass keeper (strictly inactive on Vanilla!)
        #      gpu/video.cpp FlushBarriers() emits RenderBarrierStage::GRAPHICS | RenderBarrierStage::COPY;
        #      keeping the active render pass when no barrier touches the active framebuffer attachments avoids
        #      redundant TBDR tile store/reload splits while preserving strict fence ordering on prior encoders.
        old_barriers_tail = '''        // End passes on all barriers to finish work and update the appropriate barrier fences.
        endOtherEncoders(EncoderType::None);
        handlePendingClears();

        setBarrier(srcStageMask, destStageMask);
    }'''
        new_barriers_tail = '''#if !PLUME_MACOS
        if (MarathonIOS_IsModRuntimeActive() &&
            activeType == EncoderType::Render &&
            activeRenderEncoder != nullptr &&
            targetFramebuffer != nullptr &&
            bufferBarriersCount == 0 &&
            !pendingClears.active &&
            textureBarriersCount > 0 &&
            (stages & ~(RenderBarrierStage::GRAPHICS | RenderBarrierStage::COPY)) == 0) {
            bool touchesActiveTarget = false;
            for (uint32_t i = 0; i < textureBarriersCount; ++i) {
                if (textureBarriers[i].layout == RenderTextureLayout::PRESENT ||
                    isIOSModFramebufferAttachment(targetFramebuffer, textureBarriers[i].texture)) {
                    touchesActiveTarget = true;
                    break;
                }
            }
            if (!touchesActiveTarget) {
                setBarrier(srcStageMask, destStageMask);
                barrierWait(MetalBarrierStage::GRAPHICS, activeRenderEncoder);
                ++g_iosFrameKeptBarriers;
                return;
            }
        }
        if (MarathonIOS_IsModRuntimeActive() &&
            activeType == EncoderType::Render &&
            activeRenderEncoder != nullptr) {
            ++g_iosFrameSplitBarriers;
        }
#endif
        // End passes on all barriers to finish work and update the appropriate barrier fences.
        endOtherEncoders(EncoderType::None);
        handlePendingClears();

        setBarrier(srcStageMask, destStageMask);
    }'''
        assert old_barriers_tail in msrc, "Failed to locate MetalCommandList::barriers tail in plume_metal.cpp"
        msrc = msrc.replace(old_barriers_tail, new_barriers_tail, 1)

        # 2f1b. Step B1 Mod-only empty shadow pass skip (clears once on transition frame, then skips empty TBDR shadow clears!)
        old_clear_ds = '''        if (clearDepth || clearStencil) {
            // For full framebuffer clears, use the more efficient load action clear
            if (clearRectsCount == 0) {
                const size_t depthIndex = targetFramebuffer->colorAttachments.size();'''
        new_clear_ds = '''        if (clearDepth || clearStencil) {
            // For full framebuffer clears, use the more efficient load action clear
            if (clearRectsCount == 0) {
#if !PLUME_MACOS
                if (MarathonIOS_IsModRuntimeActive() && g_iosModActivePassKind == 2u && g_iosModSkipShadowDraws) {
                    const MTL::Texture *depthMtl = targetFramebuffer->depthAttachment.getTexture();
                    if (isIOSModShadowTexCleared(depthMtl)) {
                        return;
                    }
                    markIOSModShadowTexCleared(depthMtl);
                }
#endif
                const size_t depthIndex = targetFramebuffer->colorAttachments.size();'''
        assert old_clear_ds in msrc, "Failed to locate MetalCommandList::clearDepthStencil full clear in plume_metal.cpp"
        msrc = msrc.replace(old_clear_ds, new_clear_ds, 1)

        old_wait_cb = '''        // Create a new command buffer to encode the wait semaphores into
        MetalAutoreleasePool releasePool;
        MTL::CommandBuffer* cmdBuffer = mtl->commandBufferWithUnretainedReferences();
        cmdBuffer->setLabel(MTLSTR("Wait Command Buffer"));
        cmdBuffer->enqueue();

        for (uint32_t i = 0; i < waitSemaphoreCount; i++) {
            MetalCommandSemaphore *interfaceSemaphore = static_cast<MetalCommandSemaphore *>(waitSemaphores[i]);
            cmdBuffer->encodeWait(interfaceSemaphore->mtl, interfaceSemaphore->mtlEventValue++);
        }

        cmdBuffer->commit();'''
        new_wait_cb = '''        // Create a new command buffer to encode the wait semaphores into
        MetalAutoreleasePool releasePool;
#if !PLUME_MACOS
        MTL::CommandBuffer* cmdBuffer = mtl->commandBuffer();
#else
        MTL::CommandBuffer* cmdBuffer = mtl->commandBufferWithUnretainedReferences();
#endif
        cmdBuffer->setLabel(MTLSTR("Wait Command Buffer"));
        cmdBuffer->enqueue();

        for (uint32_t i = 0; i < waitSemaphoreCount; i++) {
            MetalCommandSemaphore *interfaceSemaphore = static_cast<MetalCommandSemaphore *>(waitSemaphores[i]);
            cmdBuffer->encodeWait(interfaceSemaphore->mtl, interfaceSemaphore->mtlEventValue++);
        }

#if !PLUME_MACOS
        attachIOSDeferredCompletion(cmdBuffer);
#endif
        cmdBuffer->commit();'''
        assert old_wait_cb in msrc, "Failed to locate MetalCommandQueue::executeCommandLists wait cmdBuffer in plume_metal.cpp"
        msrc = msrc.replace(old_wait_cb, new_wait_cb, 1)

        # 2f2. MARATHON_IOS_FLAT_PUSH_CONSTANTS & MARATHON_IOS_VB_OFFSET_FASTPATH:
        #      Eliminate 15,000+ std::vector<PushConstantData> deep copies & redundant setVertexBuffer calls per frame!
        old_set_pc = '''        pushConstants.resize(activeGraphicsPipelineLayout->pushConstantRanges.size());
        pushConstants[rangeIndex].data.resize(alignUp(range.size));
        memcpy(pushConstants[rangeIndex].data.data() + offset, data, size == 0 ? range.size : size);
        pushConstants[rangeIndex].binding = range.binding;
        pushConstants[rangeIndex].set = range.set;
        pushConstants[rangeIndex].offset = range.offset;
        pushConstants[rangeIndex].size = alignUp(range.size);
        pushConstants[rangeIndex].stageFlags = range.stageFlags;

        dirtyGraphicsState.pushConstants = 1;'''
        new_set_pc = '''        const uint32_t alignedSize = alignUp(range.size);
        const uint32_t copySize = (size == 0) ? range.size : size;
        if (pushConstants.size() != activeGraphicsPipelineLayout->pushConstantRanges.size()) {
            pushConstants.resize(activeGraphicsPipelineLayout->pushConstantRanges.size());
        }
        auto &pc = pushConstants[rangeIndex];
        if (pc.data.size() != alignedSize) {
            pc.data.resize(alignedSize);
        }
#if !PLUME_MACOS
        if (pc.binding == range.binding &&
            pc.set == range.set &&
            pc.offset == range.offset &&
            pc.size == alignedSize &&
            pc.stageFlags == range.stageFlags &&
            std::memcmp(pc.data.data() + offset, data, copySize) == 0) {
            return;
        }
#endif
        memcpy(pc.data.data() + offset, data, copySize);
        pc.binding = range.binding;
        pc.set = range.set;
        pc.offset = range.offset;
        pc.size = alignedSize;
        pc.stageFlags = range.stageFlags;

        dirtyGraphicsState.pushConstants = 1;'''
        assert old_set_pc in msrc, "Failed to locate MetalCommandList::setGraphicsPushConstants in plume_metal.cpp"
        msrc = msrc.replace(old_set_pc, new_set_pc, 1)

        old_set_vb = '''                const uint32_t bufferIndex = startSlot + i;
                vertexBuffers[bufferIndex] = interfaceBuffer->mtl;
                vertexBufferOffsets[bufferIndex] = newOffset;
                dirtyGraphicsState.vertexBufferSlots |= 1 << bufferIndex;'''
        new_set_vb = '''                const uint32_t bufferIndex = startSlot + i;
#if !PLUME_MACOS
                if (vertexBuffers[bufferIndex] != interfaceBuffer->mtl || vertexBufferOffsets[bufferIndex] != newOffset) {
                    vertexBuffers[bufferIndex] = interfaceBuffer->mtl;
                    vertexBufferOffsets[bufferIndex] = newOffset;
                    dirtyGraphicsState.vertexBufferSlots |= 1 << bufferIndex;
                }
#else
                vertexBuffers[bufferIndex] = interfaceBuffer->mtl;
                vertexBufferOffsets[bufferIndex] = newOffset;
                dirtyGraphicsState.vertexBufferSlots |= 1 << bufferIndex;
#endif'''
        assert old_set_vb in msrc, "Failed to locate MetalCommandList::setVertexBuffers loop in plume_metal.cpp"
        msrc = msrc.replace(old_set_vb, new_set_vb, 1)

        old_bind_vb_pc = '''        // Vertex buffers - use bitmask for per-slot tracking
        if (dirtyGraphicsState.vertexBufferSlots != 0) {
            uint32_t vertexBufferSlots = dirtyGraphicsState.vertexBufferSlots;
            while (vertexBufferSlots > 0) {
                const uint32_t i = __builtin_ctzll(vertexBufferSlots);
                activeRenderEncoder->setVertexBuffer(vertexBuffers[i], vertexBufferOffsets[i], VERTEX_BUFFERS_BINDING_INDEX + i);
                vertexBufferSlots &= ~(1U << i);
            }
            dirtyGraphicsState.vertexBufferSlots = 0;
        }'''
        new_bind_vb_pc = '''        // Vertex buffers - use bitmask for per-slot tracking
        if (dirtyGraphicsState.vertexBufferSlots != 0) {
#if !PLUME_MACOS
            if (g_iosBoundVBEncoder != activeRenderEncoder) {
                g_iosBoundVBEncoder = activeRenderEncoder;
                for (uint32_t s = 0; s < MAX_VERTEX_BUFFER_BINDINGS; ++s) {
                    g_iosBoundVB[s] = nullptr;
                    g_iosBoundVBOffset[s] = 0;
                }
            }
            uint32_t vertexBufferSlots = dirtyGraphicsState.vertexBufferSlots;
            while (vertexBufferSlots > 0) {
                const uint32_t i = __builtin_ctzll(vertexBufferSlots);
                MTL::Buffer *buf = vertexBuffers[i];
                const uint64_t off = vertexBufferOffsets[i];
                if (g_iosBoundVB[i] != buf) {
                    activeRenderEncoder->setVertexBuffer(buf, off, VERTEX_BUFFERS_BINDING_INDEX + i);
                    g_iosBoundVB[i] = buf;
                    g_iosBoundVBOffset[i] = off;
                } else if (buf != nullptr && g_iosBoundVBOffset[i] != off) {
                    activeRenderEncoder->setVertexBufferOffset(off, VERTEX_BUFFERS_BINDING_INDEX + i);
                    g_iosBoundVBOffset[i] = off;
                }
                vertexBufferSlots &= ~(1U << i);
            }
#else
            uint32_t vertexBufferSlots = dirtyGraphicsState.vertexBufferSlots;
            while (vertexBufferSlots > 0) {
                const uint32_t i = __builtin_ctzll(vertexBufferSlots);
                activeRenderEncoder->setVertexBuffer(vertexBuffers[i], vertexBufferOffsets[i], VERTEX_BUFFERS_BINDING_INDEX + i);
                vertexBufferSlots &= ~(1U << i);
            }
#endif
            dirtyGraphicsState.vertexBufferSlots = 0;
        }'''
        assert old_bind_vb_pc in msrc, "Failed to locate checkForUpdatesInGraphicsState vertexBufferSlots in plume_metal.cpp"
        msrc = msrc.replace(old_bind_vb_pc, new_bind_vb_pc, 1)

        old_flush_pc = '''        // Push constants
        if (dirtyGraphicsState.pushConstants) {
            if (pushConstants != stateCache.lastPushConstants) {
                for (const PushConstantData &pushConstant : pushConstants) {
                    const uint32_t bindIndex = PUSH_CONSTANTS_BINDING_INDEX + pushConstant.binding;
                    if (pushConstant.stageFlags & RenderShaderStageFlag::VERTEX) {
                        activeRenderEncoder->setVertexBytes(pushConstant.data.data(), pushConstant.size, bindIndex);
                    }
                    if (pushConstant.stageFlags & RenderShaderStageFlag::PIXEL) {
                        activeRenderEncoder->setFragmentBytes(pushConstant.data.data(), pushConstant.size, bindIndex);
                    }
                }
                stateCache.lastPushConstants = pushConstants;
            }
            dirtyGraphicsState.pushConstants = 0;
        }'''
        new_flush_pc = '''        // Push constants
        if (dirtyGraphicsState.pushConstants) {
#if !PLUME_MACOS
            if (pushConstants.size() == 1 && pushConstants[0].size <= sizeof(g_iosLastPushBytes)) {
                const PushConstantData &pc = pushConstants[0];
                const uint32_t stages = static_cast<uint32_t>(pc.stageFlags);
                if (g_iosLastPushEncoder != activeRenderEncoder ||
                    g_iosLastPushBinding != pc.binding ||
                    g_iosLastPushStages != stages ||
                    g_iosLastPushSize != pc.size ||
                    std::memcmp(g_iosLastPushBytes, pc.data.data(), pc.size) != 0) {
                    const uint32_t bindIndex = PUSH_CONSTANTS_BINDING_INDEX + pc.binding;
                    if (pc.stageFlags & RenderShaderStageFlag::VERTEX) {
                        activeRenderEncoder->setVertexBytes(pc.data.data(), pc.size, bindIndex);
                    }
                    if (pc.stageFlags & RenderShaderStageFlag::PIXEL) {
                        activeRenderEncoder->setFragmentBytes(pc.data.data(), pc.size, bindIndex);
                    }
                    g_iosLastPushEncoder = activeRenderEncoder;
                    g_iosLastPushBinding = pc.binding;
                    g_iosLastPushStages = stages;
                    g_iosLastPushSize = pc.size;
                    std::memcpy(g_iosLastPushBytes, pc.data.data(), pc.size);
                }
            } else {
                g_iosLastPushEncoder = nullptr;
                if (pushConstants != stateCache.lastPushConstants) {
                    for (const PushConstantData &pushConstant : pushConstants) {
                        const uint32_t bindIndex = PUSH_CONSTANTS_BINDING_INDEX + pushConstant.binding;
                        if (pushConstant.stageFlags & RenderShaderStageFlag::VERTEX) {
                            activeRenderEncoder->setVertexBytes(pushConstant.data.data(), pushConstant.size, bindIndex);
                        }
                        if (pushConstant.stageFlags & RenderShaderStageFlag::PIXEL) {
                            activeRenderEncoder->setFragmentBytes(pushConstant.data.data(), pushConstant.size, bindIndex);
                        }
                    }
                    stateCache.lastPushConstants = pushConstants;
                }
            }
#else
            if (pushConstants != stateCache.lastPushConstants) {
                for (const PushConstantData &pushConstant : pushConstants) {
                    const uint32_t bindIndex = PUSH_CONSTANTS_BINDING_INDEX + pushConstant.binding;
                    if (pushConstant.stageFlags & RenderShaderStageFlag::VERTEX) {
                        activeRenderEncoder->setVertexBytes(pushConstant.data.data(), pushConstant.size, bindIndex);
                    }
                    if (pushConstant.stageFlags & RenderShaderStageFlag::PIXEL) {
                        activeRenderEncoder->setFragmentBytes(pushConstant.data.data(), pushConstant.size, bindIndex);
                    }
                }
                stateCache.lastPushConstants = pushConstants;
            }
#endif
            dirtyGraphicsState.pushConstants = 0;
        }'''
        assert old_flush_pc in msrc, "Failed to locate checkForUpdatesInGraphicsState pushConstants in plume_metal.cpp"
        msrc = msrc.replace(old_flush_pc, new_flush_pc, 1)

        # 2f3. Zero-AutoreleasePool-churn per-draw hot path + render pass counter on iOS
        old_draw_pair = '''        MetalAutoreleasePool releasePool;
        checkActiveRenderEncoder();
        checkForUpdatesInGraphicsState();

        activeRenderEncoder->drawPrimitives(activeRenderState->primitiveType, startVertexLocation, vertexCountPerInstance, instanceCount, startInstanceLocation);
    }

    void MetalCommandList::drawIndexedInstanced(const uint32_t indexCountPerInstance, const uint32_t instanceCount, const uint32_t startIndexLocation, const int32_t baseVertexLocation, const uint32_t startInstanceLocation) {
        assert(activeGraphicsPipelineLayout != nullptr);

        MetalAutoreleasePool releasePool;
        checkActiveRenderEncoder();
        checkForUpdatesInGraphicsState();

        activeRenderEncoder->drawIndexedPrimitives(currentPrimitiveType, indexCountPerInstance, currentIndexType, indexBuffer, indexBufferOffset + (startIndexLocation * indexTypeSize), instanceCount, baseVertexLocation, startInstanceLocation);'''
        new_draw_pair = '''#if PLUME_MACOS
        MetalAutoreleasePool releasePool;
#else
        if (MarathonIOS_IsModRuntimeActive()) {
            if (g_iosModActivePassKind == 2u) {
                ++g_iosModShadowDrawsAttempted;
                ++g_iosModCurrentShadowPassDraws;
                if (g_iosModSkipShadowDraws) {
                    ++g_iosModShadowDrawsSkipped;
                    return;
                }
                if (targetFramebuffer != nullptr) {
                    unmarkIOSModShadowTexCleared(targetFramebuffer->depthAttachment.getTexture());
                }
            }
            ++g_iosModDrawsByPass[g_iosModActivePassKind];
        }
        ++g_iosFrameDraws;
#endif
        checkActiveRenderEncoder();
        checkForUpdatesInGraphicsState();

        activeRenderEncoder->drawPrimitives(activeRenderState->primitiveType, startVertexLocation, vertexCountPerInstance, instanceCount, startInstanceLocation);
    }

    void MetalCommandList::drawIndexedInstanced(const uint32_t indexCountPerInstance, const uint32_t instanceCount, const uint32_t startIndexLocation, const int32_t baseVertexLocation, const uint32_t startInstanceLocation) {
        assert(activeGraphicsPipelineLayout != nullptr);

#if PLUME_MACOS
        MetalAutoreleasePool releasePool;
#else
        if (MarathonIOS_IsModRuntimeActive()) {
            if (g_iosModActivePassKind == 2u) {
                ++g_iosModShadowDrawsAttempted;
                ++g_iosModCurrentShadowPassDraws;
                if (g_iosModSkipShadowDraws) {
                    ++g_iosModShadowDrawsSkipped;
                    return;
                }
                const int modShadowOverride = MarathonIOS_GetEffectiveModShadowOverride();
                const int modTier = MarathonIOS_GetModPerfTier();
                if (modShadowOverride != 1 && modTier >= 2 && instanceCount == 1u && indexCountPerInstance > 0u) {
                    const uint32_t cullThresh = (modTier >= 3) ? 96u : 48u;
                    if (indexCountPerInstance <= cullThresh) {
                        ++g_iosModShadowDrawsCulled;
                        return;
                    }
                }
                if (targetFramebuffer != nullptr) {
                    unmarkIOSModShadowTexCleared(targetFramebuffer->depthAttachment.getTexture());
                }
            }
            ++g_iosModDrawsByPass[g_iosModActivePassKind];
        }
        ++g_iosFrameDraws;
#endif
        checkActiveRenderEncoder();
        checkForUpdatesInGraphicsState();

        activeRenderEncoder->drawIndexedPrimitives(currentPrimitiveType, indexCountPerInstance, currentIndexType, indexBuffer, indexBufferOffset + (startIndexLocation * indexTypeSize), instanceCount, baseVertexLocation, startInstanceLocation);'''
        assert old_draw_pair in msrc, "Failed to locate drawInstanced/drawIndexedInstanced in plume_metal.cpp"
        msrc = msrc.replace(old_draw_pair, new_draw_pair, 1)

        old_check_re = '''        if (activeRenderEncoder == nullptr) {
            // target frame buffer & sample positions affect the descriptor
            MTL::RenderPassDescriptor *renderDescriptor = MTL::RenderPassDescriptor::renderPassDescriptor();'''
        new_check_re = '''        if (activeRenderEncoder == nullptr) {
#if !PLUME_MACOS
            MetalAutoreleasePool passPool;
            resetIOSRenderEncoderStateCache();
            ++g_iosFramePasses;
            if (MarathonIOS_IsModRuntimeActive()) {
                ++g_iosModPassesByPass[g_iosModActivePassKind];
            }
#endif
            // target frame buffer & sample positions affect the descriptor
            MTL::RenderPassDescriptor *renderDescriptor = MTL::RenderPassDescriptor::renderPassDescriptor();'''
        assert old_check_re in msrc, "Failed to locate checkActiveRenderEncoder pass creation in plume_metal.cpp"
        msrc = msrc.replace(old_check_re, new_check_re, 1)

        # 2f4. Eliminate 40-100+ pointless timestampQueryFence hardware GPU fence signals per frame on iOS
        #      (GPU timing on iOS already comes directly from cmdBuffer->GPUEndTime() - GPUStartTime()!)
        msrc = msrc.replace(
            "            activeRenderEncoder->updateFence(timestampQueryFence, MTL::RenderStageVertex | MTL::RenderStageFragment);",
            "#if PLUME_MACOS\\n            activeRenderEncoder->updateFence(timestampQueryFence, MTL::RenderStageVertex | MTL::RenderStageFragment);\\n#endif",
            1
        )
        msrc = msrc.replace(
            "            activeComputeEncoder->updateFence(timestampQueryFence);",
            "#if PLUME_MACOS\\n            activeComputeEncoder->updateFence(timestampQueryFence);\\n#endif",
            1
        )
        msrc = msrc.replace(
            "            activeBlitEncoder->updateFence(timestampQueryFence);",
            "#if PLUME_MACOS\\n            activeBlitEncoder->updateFence(timestampQueryFence);\\n#endif",
            1
        )
        msrc = msrc.replace(
            "            activeResolveComputeEncoder->updateFence(timestampQueryFence);",
            "#if PLUME_MACOS\\n            activeResolveComputeEncoder->updateFence(timestampQueryFence);\\n#endif",
            1
        )

        # 2g. CRITICAL FIX: Declare useResource() BEFORE draw/dispatch calls (NOT after draws inside endActive*Encoder!)
        #     + Fix deprecated 2-arg renderEncoder->useResource() to 3-arg with RenderStageVertex | RenderStageFragment
        #     + Lock g_iosDescriptorSetMutex around resourceEntries iteration
        old_compute_enc = '''        // Descriptor sets
        if (dirtyComputeState.descriptorSets) {
            activeComputePipelineLayout->bindDescriptorSets(activeComputeEncoder, computeDescriptorSets, MAX_DESCRIPTOR_SET_BINDINGS, true, dirtyComputeState.descriptorSetDirtyIndex, currentEncoderDescriptorSets, device->residencySet != nullptr);
            dirtyComputeState.descriptorSets = 0;
            dirtyComputeState.descriptorSetDirtyIndex = MAX_DESCRIPTOR_SET_BINDINGS;
        }'''
        new_compute_enc = '''        // Descriptor sets
        if (dirtyComputeState.descriptorSets) {
            activeComputePipelineLayout->bindDescriptorSets(activeComputeEncoder, computeDescriptorSets, MAX_DESCRIPTOR_SET_BINDINGS, true, dirtyComputeState.descriptorSetDirtyIndex, currentEncoderDescriptorSets, device->residencySet != nullptr);
            dirtyComputeState.descriptorSets = 0;
            dirtyComputeState.descriptorSetDirtyIndex = MAX_DESCRIPTOR_SET_BINDINGS;
        }
#if !PLUME_MACOS
        if (device->residencySet == nullptr && activeComputeEncoder != nullptr) {
            const uint64_t addrGen = g_iosAddressableGen.load(std::memory_order_acquire);
            const uint64_t descGen = g_iosDescriptorGen.load(std::memory_order_acquire);
            if (g_iosLastComputeEncoder != activeComputeEncoder) {
                bindEncoderResources(activeComputeEncoder, true);
                g_iosLastComputeEncoder = activeComputeEncoder;
                g_iosLastComputeAddrGen = addrGen;
                g_iosLastComputeDescGen = descGen;
            } else {
                if (addrGen != g_iosLastComputeAddrGen) {
                    bindIOSAddressableResources(activeComputeEncoder, true, device);
                    g_iosLastComputeAddrGen = addrGen;
                }
                if (descGen != g_iosLastComputeDescGen) {
                    for (const auto* descriptorSet : currentEncoderDescriptorSets) {
                        bindIOSDescriptorSetResources(activeComputeEncoder, true, descriptorSet);
                    }
                    g_iosLastComputeDescGen = descGen;
                }
            }
        }
#endif'''
        assert old_compute_enc in msrc, "Failed to locate compute descriptorSets block in plume_metal.cpp"
        msrc = msrc.replace(old_compute_enc, new_compute_enc, 1)

        old_end_compute = '''    void MetalCommandList::endActiveComputeEncoder() {
        if (activeComputeEncoder != nullptr) {
            bindEncoderResources(activeComputeEncoder, true);'''
        new_end_compute = '''    void MetalCommandList::endActiveComputeEncoder() {
        if (activeComputeEncoder != nullptr) {
#if PLUME_MACOS
            bindEncoderResources(activeComputeEncoder, true);
#else
            g_iosLastComputeEncoder = nullptr;
#endif'''
        assert old_end_compute in msrc, "Failed to locate endActiveComputeEncoder in plume_metal.cpp"
        msrc = msrc.replace(old_end_compute, new_end_compute, 1)

        old_render_ds = '''        // Descriptor sets
        if (dirtyGraphicsState.descriptorSets) {
            if (activeGraphicsPipelineLayout) {
                activeGraphicsPipelineLayout->bindDescriptorSets(activeRenderEncoder, renderDescriptorSets, MAX_DESCRIPTOR_SET_BINDINGS, false, dirtyGraphicsState.descriptorSetDirtyIndex, currentEncoderDescriptorSets, device->residencySet != nullptr);
            }
            dirtyGraphicsState.descriptorSets = 0;
            dirtyGraphicsState.descriptorSetDirtyIndex = MAX_DESCRIPTOR_SET_BINDINGS;
        }'''
        new_render_ds = '''#if !PLUME_MACOS
        g_iosActiveBindFb = targetFramebuffer;
#endif
        // Descriptor sets
        if (dirtyGraphicsState.descriptorSets) {
            if (activeGraphicsPipelineLayout) {
                activeGraphicsPipelineLayout->bindDescriptorSets(activeRenderEncoder, renderDescriptorSets, MAX_DESCRIPTOR_SET_BINDINGS, false, dirtyGraphicsState.descriptorSetDirtyIndex, currentEncoderDescriptorSets, device->residencySet != nullptr);
            }
            dirtyGraphicsState.descriptorSets = 0;
            dirtyGraphicsState.descriptorSetDirtyIndex = MAX_DESCRIPTOR_SET_BINDINGS;
        }
#if !PLUME_MACOS
        if (device->residencySet == nullptr && activeRenderEncoder != nullptr) {
            const uint64_t addrGen = g_iosAddressableGen.load(std::memory_order_acquire);
            const uint64_t descGen = g_iosDescriptorGen.load(std::memory_order_acquire);
            if (g_iosLastRenderEncoder != activeRenderEncoder) {
                bindEncoderResources(activeRenderEncoder, false);
                g_iosLastRenderEncoder = activeRenderEncoder;
                g_iosLastRenderAddrGen = addrGen;
                g_iosLastRenderDescGen = descGen;
            } else {
                if (addrGen != g_iosLastRenderAddrGen) {
                    bindIOSAddressableResources(activeRenderEncoder, false, device);
                    g_iosLastRenderAddrGen = addrGen;
                }
                if (descGen != g_iosLastRenderDescGen) {
                    for (uint32_t s = 0; s < MAX_DESCRIPTOR_SET_BINDINGS; ++s) {
                        if (renderDescriptorSets[s] != nullptr) {
                            currentEncoderDescriptorSets.insert(renderDescriptorSets[s]);
                        }
                    }
                    for (const auto* descriptorSet : currentEncoderDescriptorSets) {
                        bindIOSDescriptorSetResources(activeRenderEncoder, false, descriptorSet);
                    }
                    g_iosLastRenderDescGen = descGen;
                }
            }
        }
        g_iosActiveBindFb = nullptr;
#endif'''
        assert old_render_ds in msrc, "Failed to locate graphics descriptorSets block in plume_metal.cpp"
        msrc = msrc.replace(old_render_ds, new_render_ds, 1)

        old_end_render = '''    void MetalCommandList::endActiveRenderEncoder() {
        if (activeRenderEncoder != nullptr) {
            bindEncoderResources(activeRenderEncoder, false);'''
        new_end_render = '''    void MetalCommandList::endActiveRenderEncoder() {
        if (activeRenderEncoder != nullptr) {
#if PLUME_MACOS
            bindEncoderResources(activeRenderEncoder, false);
#else
            g_iosLastRenderEncoder = nullptr;
            g_iosActiveBindFb = nullptr;
            resetIOSRenderEncoderStateCache();
#endif'''
        assert old_end_render in msrc, "Failed to locate endActiveRenderEncoder in plume_metal.cpp"
        msrc = msrc.replace(old_end_render, new_end_render, 1)

        old_bind_enc = '''    void MetalCommandList::bindEncoderResources(MTL::CommandEncoder* encoder, bool isCompute) {
        if (device->residencySet != nullptr) {
            // No need to do anything if residency sets are in use.
            return;
        }

        if (isCompute) {
            auto* computeEncoder = static_cast<MTL::ComputeCommandEncoder*>(encoder);
            {
                std::lock_guard lock(device->resourcesMutex);
                for (const auto* resource : device->gpuAddressableResources) {
                    computeEncoder->useResource(resource, MTL::ResourceUsageRead | MTL::ResourceUsageWrite);
                }
            }
            for (const auto* descriptorSet : currentEncoderDescriptorSets) {
                for (const auto& entry : descriptorSet->resourceEntries) {
                    if (entry.resource != nullptr) {
                        computeEncoder->useResource(entry.resource, mapResourceUsage(entry.type));
                    }
                }
            }
        } else {
            auto* renderEncoder = static_cast<MTL::RenderCommandEncoder*>(encoder);
            {
                std::lock_guard lock(device->resourcesMutex);
                for (const auto* resource : device->gpuAddressableResources) {
                    renderEncoder->useResource(resource, MTL::ResourceUsageRead | MTL::ResourceUsageWrite);
                }
            }
            for (const auto* descriptorSet : currentEncoderDescriptorSets) {
                for (const auto& entry : descriptorSet->resourceEntries) {
                    if (entry.resource != nullptr) {
                        renderEncoder->useResource(entry.resource, mapResourceUsage(entry.type), MTL::RenderStageVertex | MTL::RenderStageFragment);
                    }
                }
            }
        }
    }'''
        new_bind_enc = '''    void MetalCommandList::bindEncoderResources(MTL::CommandEncoder* encoder, bool isCompute) {
        if (device->residencySet != nullptr || encoder == nullptr) {
            // No need to do anything if residency sets are in use.
            return;
        }

#if !PLUME_MACOS
        g_iosActiveBindFb = isCompute ? nullptr : targetFramebuffer;
        if (isCompute) {
            for (uint32_t s = 0; s < MAX_DESCRIPTOR_SET_BINDINGS; ++s) {
                if (computeDescriptorSets[s] != nullptr) {
                    currentEncoderDescriptorSets.insert(computeDescriptorSets[s]);
                }
            }
        } else {
            for (uint32_t s = 0; s < MAX_DESCRIPTOR_SET_BINDINGS; ++s) {
                if (renderDescriptorSets[s] != nullptr) {
                    currentEncoderDescriptorSets.insert(renderDescriptorSets[s]);
                }
            }
        }
        bindIOSAddressableResources(encoder, isCompute, device);
        for (const auto* descriptorSet : currentEncoderDescriptorSets) {
            bindIOSDescriptorSetResources(encoder, isCompute, descriptorSet);
        }
        g_iosActiveBindFb = nullptr;
#else
        if (isCompute) {
            auto* computeEncoder = static_cast<MTL::ComputeCommandEncoder*>(encoder);
            {
                std::lock_guard lock(device->resourcesMutex);
                for (const auto* resource : device->gpuAddressableResources) {
                    if (resource != nullptr) {
                        computeEncoder->useResource(resource, MTL::ResourceUsageRead | MTL::ResourceUsageWrite);
                    }
                }
            }
            for (const auto* descriptorSet : currentEncoderDescriptorSets) {
                for (const auto& entry : descriptorSet->resourceEntries) {
                    if (entry.resource != nullptr) {
                        computeEncoder->useResource(entry.resource, mapResourceUsage(entry.type));
                    }
                }
            }
        } else {
            auto* renderEncoder = static_cast<MTL::RenderCommandEncoder*>(encoder);
            {
                std::lock_guard lock(device->resourcesMutex);
                for (const auto* resource : device->gpuAddressableResources) {
                    if (resource != nullptr) {
                        renderEncoder->useResource(resource, MTL::ResourceUsageRead | MTL::ResourceUsageWrite, MTL::RenderStageVertex | MTL::RenderStageFragment);
                    }
                }
            }
            for (const auto* descriptorSet : currentEncoderDescriptorSets) {
                for (const auto& entry : descriptorSet->resourceEntries) {
                    if (entry.resource != nullptr) {
                        renderEncoder->useResource(entry.resource, mapResourceUsage(entry.type), MTL::RenderStageVertex | MTL::RenderStageFragment);
                    }
                }
            }
        }
#endif
    }'''
        assert old_bind_enc in msrc, "Failed to locate MetalCommandList::bindEncoderResources in plume_metal.cpp"
        msrc = msrc.replace(old_bind_enc, new_bind_enc, 1)

        old_bind_ds_track = '''            if (!usingResidencySets) {
                // Track descriptor set for later resource binding
                encoderDescriptorSets.insert(const_cast<MetalDescriptorSet*>(descriptorSet));
            }'''
        new_bind_ds_track = '''            if (!usingResidencySets) {
                // Track descriptor set and IMMEDIATELY declare its resources BEFORE draw/dispatch on iOS!
                const bool inserted = encoderDescriptorSets.insert(const_cast<MetalDescriptorSet*>(descriptorSet)).second;
#if !PLUME_MACOS
                if (inserted && ((isCompute && g_iosLastComputeEncoder == encoder) || (!isCompute && g_iosLastRenderEncoder == encoder))) {
                    bindIOSDescriptorSetResources(encoder, isCompute, descriptorSet);
                }
#else
                (void)inserted;
#endif
            }'''
        assert old_bind_ds_track in msrc, "Failed to locate MetalPipelineLayout::bindDescriptorSets tracking in plume_metal.cpp"
        msrc = msrc.replace(old_bind_ds_track, new_bind_ds_track, 1)

        # 2h. Log Metal command buffer errors & GPU time on fence completion
        old_exec_done = '''        if (signalFence != nullptr) {
            interfaceCommandList->mtl->addCompletedHandler([signalFence](MTL::CommandBuffer* cmdBuffer) {
                dispatch_semaphore_signal(static_cast<MetalCommandFence *>(signalFence)->semaphore);
            });
        }'''
        new_exec_done = '''        if (signalFence != nullptr) {
#if !PLUME_MACOS
            interfaceCommandList->mtl->addCompletedHandler([signalFence](MTL::CommandBuffer* cmdBuffer) {
                logIOSMetalCmdBufferError("exec", cmdBuffer);
                MarathonIOS_PerfRecordPlumeGpuMs(getIOSCommandBufferGpuMs(cmdBuffer));
                dispatch_semaphore_signal(static_cast<MetalCommandFence *>(signalFence)->semaphore);
            });
#else
            interfaceCommandList->mtl->addCompletedHandler([signalFence](MTL::CommandBuffer* cmdBuffer) {
                dispatch_semaphore_signal(static_cast<MetalCommandFence *>(signalFence)->semaphore);
            });
#endif
        }'''
        assert old_exec_done in msrc, "Failed to locate executeCommandLists completed handler in plume_metal.cpp"
        msrc = msrc.replace(old_exec_done, new_exec_done, 1)

        old_wait_fence = '''    void MetalCommandQueue::waitForCommandFence(RenderCommandFence *fence) {
        MetalAutoreleasePool releasePool;
        const MetalCommandFence *metalFence = static_cast<MetalCommandFence *>(fence);
        dispatch_semaphore_wait(metalFence->semaphore, DISPATCH_TIME_FOREVER);
    }'''
        new_wait_fence = '''    void MetalCommandQueue::waitForCommandFence(RenderCommandFence *fence) {
        MetalAutoreleasePool releasePool;
        const MetalCommandFence *metalFence = static_cast<MetalCommandFence *>(fence);
#if !PLUME_MACOS
        const auto tWf0 = std::chrono::steady_clock::now();
        while (dispatch_semaphore_wait(metalFence->semaphore, dispatch_time(DISPATCH_TIME_NOW, 5LL * NSEC_PER_SEC)) != 0) {
            if (!MarathonIOS_IsAppSuspended()) {
                MarathonIOS_LogLine("METAL_WARN", "waitForCommandFence stalled >5s waiting for GPU completion");
            }
        }
        const double wfMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - tWf0).count();
        MarathonIOS_PerfRecordWaitFenceMs(wfMs);
#else
        dispatch_semaphore_wait(metalFence->semaphore, DISPATCH_TIME_FOREVER);
#endif
    }'''
        assert old_wait_fence in msrc, "Failed to locate MetalCommandQueue::waitForCommandFence in plume_metal.cpp"
        msrc = msrc.replace(old_wait_fence, new_wait_fence, 1)

        # 2i. Hardware MTLResidencySet on iOS 18+ (Apple6+ / A18 Pro): eliminates per-encoder useResources(Read|Write)
        #     GPU hazard serialization in high-draw-call open zones like Soleanna Hub World!
        #     Uses thread-safe resourcesMutex in addResource/removeResource + retained commandBuffer() on iOS,
        #     while keeping batched pre-draw useResources() fallback automatically on iOS 17.
        old_res_create = '''        nullBuffer = createBuffer(RenderBufferDesc::DefaultBuffer(16, RenderBufferFlag::VERTEX));

        if (supportsResidencySets) {
            MTL::ResidencySetDescriptor* residencySetDescriptor = MTL::ResidencySetDescriptor::alloc()->init();
            residencySet = mtl->newResidencySet(residencySetDescriptor, nullptr);
            residencySetDescriptor->release();
        }'''
        new_res_create = '''        nullBuffer = createBuffer(RenderBufferDesc::DefaultBuffer(16, RenderBufferFlag::VERTEX));

        if (supportsResidencySets) {
            MTL::ResidencySetDescriptor* residencySetDescriptor = MTL::ResidencySetDescriptor::alloc()->init();
            residencySet = mtl->newResidencySet(residencySetDescriptor, nullptr);
            residencySetDescriptor->release();
#if !PLUME_MACOS
            if (residencySet != nullptr) {
                if (nullBuffer != nullptr) {
                    addResource(static_cast<MetalBuffer*>(nullBuffer.get())->mtl, false);
                }
                residencySet->requestResidency();
            }
#endif
        }
#if !PLUME_MACOS
        {
            const bool bcSupported = getIOSDeviceSupportsBC(mtl);
            const bool isApple6 = mtl->supportsFamily(MTL::GPUFamilyApple6);
            g_iosSupportsBC.store(bcSupported, std::memory_order_relaxed);
            g_iosSkipBulkPipelinePrecompile.store(!isApple6 || residencySet == nullptr, std::memory_order_release);
            char gpuBuf[256];
            std::snprintf(gpuBuf, sizeof(gpuBuf),
                "GPU=%s argTier2=%d directAddr=%d bda=%d metal3=%d apple6=%d uma=%d resSet=%d bc=%d",
                description.name.c_str(), useArgumentBuffersTier2 ? 1 : 0, useDirectBufferAddresses ? 1 : 0,
                capabilities.bufferDeviceAddress ? 1 : 0,
                mtl->supportsFamily(MTL::GPUFamilyMetal3) ? 1 : 0,
                isApple6 ? 1 : 0,
                capabilities.uma ? 1 : 0,
                residencySet != nullptr ? 1 : 0,
                bcSupported ? 1 : 0);
            MarathonIOS_LogLine("METAL_INFO", gpuBuf);
        }
#endif'''
        assert old_res_create in msrc, "Failed to locate nullBuffer/residencySet creation in MetalDevice::MetalDevice"
        msrc = msrc.replace(old_res_create, new_res_create, 1)

        old_dev_dtor = '''        nullBuffer.reset();

        if (residencySet != nullptr) {
            residencySet->endResidency();
            residencySet->release();
        }'''
        new_dev_dtor = '''        nullBuffer.reset();
#if !PLUME_MACOS
        drainIOSDeferredReleasesForDevice(this);
#endif

        if (residencySet != nullptr) {
            residencySet->endResidency();
            residencySet->release();
        }'''
        assert old_dev_dtor in msrc, "Failed to locate MetalDevice::~MetalDevice in plume_metal.cpp"
        msrc = msrc.replace(old_dev_dtor, new_dev_dtor, 1)

        # 2j. Defensive null-guards for MetalQueryPool, timestampCounterSet, and addResource/removeResource (+ addressable generation counter)
        old_qp = '''        MTL::CounterSampleBufferDescriptor *sampleBufferDesc = MTL::CounterSampleBufferDescriptor::alloc()->init();
        sampleBufferDesc->setCounterSet(device->timestampCounterSet);
        sampleBufferDesc->setStorageMode(MTL::StorageModeShared);
        sampleBufferDesc->setSampleCount(queryCount);
        sampleBuffer = device->mtl->newCounterSampleBuffer(sampleBufferDesc, nullptr);
        sampleBufferDesc->release();

        results.resize(queryCount, 0);
    }

    MetalQueryPool::~MetalQueryPool() {
        MetalAutoreleasePool releasePool;
        sampleBuffer->release();
    }

    void MetalQueryPool::queryResults() {
        MetalAutoreleasePool releasePool;
        const NS::Data* data = sampleBuffer->resolveCounterRange(NS::Range(0, results.size()));
        std::memcpy(results.data(), data->mutableBytes(), results.size() * sizeof(uint64_t));
    }'''
        new_qp = '''        if (device->timestampCounterSet != nullptr) {
            MTL::CounterSampleBufferDescriptor *sampleBufferDesc = MTL::CounterSampleBufferDescriptor::alloc()->init();
            sampleBufferDesc->setCounterSet(device->timestampCounterSet);
            sampleBufferDesc->setStorageMode(MTL::StorageModeShared);
            sampleBufferDesc->setSampleCount(queryCount);
            sampleBuffer = device->mtl->newCounterSampleBuffer(sampleBufferDesc, nullptr);
            sampleBufferDesc->release();
        } else {
            sampleBuffer = nullptr;
        }

        results.resize(queryCount, 0);
    }

    MetalQueryPool::~MetalQueryPool() {
        MetalAutoreleasePool releasePool;
        if (sampleBuffer != nullptr) {
            sampleBuffer->release();
        }
    }

    void MetalQueryPool::queryResults() {
        if (sampleBuffer == nullptr) {
            return;
        }
        MetalAutoreleasePool releasePool;
        const NS::Data* data = sampleBuffer->resolveCounterRange(NS::Range(0, results.size()));
        if (data != nullptr && data->mutableBytes() != nullptr) {
            std::memcpy(results.data(), data->mutableBytes(), results.size() * sizeof(uint64_t));
        }
    }'''
        assert old_qp in msrc, "Failed to locate MetalQueryPool in plume_metal.cpp"
        msrc = msrc.replace(old_qp, new_qp, 1)

        old_wt = '''        const MetalQueryPool *interfaceQueryPool = static_cast<const MetalQueryPool *>(queryPool);

        MTL::ComputeCommandEncoder *computeEncoder = activeComputeEncoder != nullptr ? activeComputeEncoder : activeResolveComputeEncoder;'''
        new_wt = '''#if !PLUME_MACOS
        // GPU frame time on iOS is read directly from cmdBuffer->GPUEndTime() - GPUStartTime();
        // skipping dummy timestamp Blit encoders + 40-100+ timestampQueryFence signals saves major GPU overhead!
        (void)queryPool;
        (void)queryIndex;
        return;
#endif
        const MetalQueryPool *interfaceQueryPool = static_cast<const MetalQueryPool *>(queryPool);
        if (interfaceQueryPool->sampleBuffer == nullptr) {
            return;
        }

        MTL::ComputeCommandEncoder *computeEncoder = activeComputeEncoder != nullptr ? activeComputeEncoder : activeResolveComputeEncoder;'''
        assert old_wt in msrc, "Failed to locate MetalCommandList::writeTimestamp in plume_metal.cpp"
        msrc = msrc.replace(old_wt, new_wt, 1)

        msrc = msrc.replace(
            "    MTL::CounterSet* MetalDevice::findTimestampCounterSet() const {\\n        for (uint32_t setIndex = 0; setIndex < mtl->counterSets()->count(); setIndex++){",
            "    MTL::CounterSet* MetalDevice::findTimestampCounterSet() const {\\n        if (mtl->counterSets() == nullptr) return nullptr;\\n        for (uint32_t setIndex = 0; setIndex < mtl->counterSets()->count(); setIndex++){",
            1
        )
        old_add_res = '''    void MetalDevice::addResource(MTL::Resource *resource, bool addressable) {
        if (residencySet != nullptr || addressable) {
            std::lock_guard lock(resourcesMutex);
            if (residencySet != nullptr) {
                residencySet->addAllocation(resource);
                residencySet->commit();
            }
            if (addressable) {
                gpuAddressableResources.push_back(resource);
            }
        }
    }'''
        new_add_res = '''    void MetalDevice::addResource(MTL::Resource *resource, bool addressable) {
        if (resource == nullptr) return;
        if (residencySet != nullptr || addressable) {
            std::lock_guard lock(resourcesMutex);
            if (residencySet != nullptr) {
                residencySet->addAllocation(resource);
                residencySet->commit();
            }
            if (addressable) {
                gpuAddressableResources.push_back(resource);
#if !PLUME_MACOS
                g_iosAddressableGen.fetch_add(1, std::memory_order_release);
#endif
            }
        }
    }'''
        assert old_add_res in msrc, "Failed to locate MetalDevice::addResource in plume_metal.cpp"
        msrc = msrc.replace(old_add_res, new_add_res, 1)

        old_rem_res = '''    void MetalDevice::removeResource(MTL::Resource *resource, bool addressable) {
        if (residencySet != nullptr || addressable) {
            std::lock_guard lock(resourcesMutex);
            if (residencySet != nullptr) {
                residencySet->removeAllocation(resource);
                residencySet->commit();
            }'''
        new_rem_res = '''    void MetalDevice::removeResource(MTL::Resource *resource, bool addressable) {
        if (resource == nullptr) return;
        if (residencySet != nullptr || addressable) {
            std::lock_guard lock(resourcesMutex);
            if (residencySet != nullptr) {
                residencySet->removeAllocation(resource);
                residencySet->commit();
            }'''
        assert old_rem_res in msrc, "Failed to locate MetalDevice::removeResource in plume_metal.cpp"
        msrc = msrc.replace(old_rem_res, new_rem_res, 1)

        old_dev_sel = '''        // Device Selection
        NS::Array* devices = MTL::CopyAllDevices();
        MTL::Device *preferredDevice = nullptr;
        for (NS::UInteger i = 0; i < devices->count(); i++) {
            MTL::Device *device = (MTL::Device *)devices->object(i);
            const NS::String *preferredDeviceNameNS = NS::String::string(preferredDeviceName.c_str(), NS::UTF8StringEncoding);
            if (device->name()->isEqualToString(preferredDeviceNameNS)) {
                preferredDevice = device;
                break;
            }
        }

        mtl = preferredDevice ? preferredDevice : MTL::CreateSystemDefaultDevice();
        mtl->retain();
        devices->release();'''
        new_dev_sel = '''        // Device Selection
#if PLUME_MACOS
        NS::Array* devices = MTL::CopyAllDevices();
        MTL::Device *preferredDevice = nullptr;
        for (NS::UInteger i = 0; i < devices->count(); i++) {
            MTL::Device *device = (MTL::Device *)devices->object(i);
            const NS::String *preferredDeviceNameNS = NS::String::string(preferredDeviceName.c_str(), NS::UTF8StringEncoding);
            if (device->name()->isEqualToString(preferredDeviceNameNS)) {
                preferredDevice = device;
                break;
            }
        }

        mtl = preferredDevice ? preferredDevice : MTL::CreateSystemDefaultDevice();
        mtl->retain();
        devices->release();
#else
        (void)preferredDeviceName;
        mtl = MTL::CreateSystemDefaultDevice();
        if (mtl) {
            mtl->retain();
        }
#endif'''
        if old_dev_sel in msrc:
            msrc = msrc.replace(old_dev_sel, new_dev_sel, 1)

        old_iface_devs = '''        // Fill device names.
        const NS::Array* devices = MTL::CopyAllDevices();
        for (NS::UInteger i = 0; i < devices->count(); i++) {
            NS::String* deviceName = ((MTL::Device *)devices->object(i))->name();
            deviceNames.push_back(std::string(deviceName->utf8String()));
        }'''
        new_iface_devs = '''        // Fill device names.
#if PLUME_MACOS
        const NS::Array* devices = MTL::CopyAllDevices();
        for (NS::UInteger i = 0; i < devices->count(); i++) {
            NS::String* deviceName = ((MTL::Device *)devices->object(i))->name();
            deviceNames.push_back(std::string(deviceName->utf8String()));
        }
#else
        MTL::Device* defaultDev = MTL::CreateSystemDefaultDevice();
        if (defaultDev) {
            deviceNames.push_back(std::string(defaultDev->name()->utf8String()));
            defaultDev->release();
        }
#endif'''
        if old_iface_devs in msrc:
            msrc = msrc.replace(old_iface_devs, new_iface_devs, 1)

        # 2k. Expose zero-overhead Metal object accessors & encoder flush for native Apple MetalFX in gpu/video.cpp
        old_tail = '''    std::unique_ptr<RenderInterface> CreateMetalInterface() {
        std::unique_ptr<MetalInterface> createdInterface = std::make_unique<MetalInterface>();
        return createdInterface->isValid() ? std::move(createdInterface) : nullptr;
    }
}'''
        new_tail = '''    std::unique_ptr<RenderInterface> CreateMetalInterface() {
        std::unique_ptr<MetalInterface> createdInterface = std::make_unique<MetalInterface>();
        return createdInterface->isValid() ? std::move(createdInterface) : nullptr;
    }

#if !PLUME_MACOS
    void* getIOSMetalTexturePtr(const RenderTexture* tex) {
        if (!tex) return nullptr;
        return static_cast<const ExtendedRenderTexture*>(tex)->getTexture();
    }

    void* getIOSMetalCommandBufferPtr(const RenderCommandList* cl) {
        if (!cl) return nullptr;
        return static_cast<const MetalCommandList*>(cl)->mtl;
    }

    void* getIOSMetalCommandQueuePtr(const RenderCommandQueue* q) {
        if (!q) return nullptr;
        return static_cast<const MetalCommandQueue*>(q)->mtl;
    }

    void* getIOSMetalLayerPtr(const RenderSwapChain* sc) {
        if (!sc) return nullptr;
        return static_cast<const MetalSwapChain*>(sc)->layer;
    }

    void* getIOSMetalDrawableTexturePtr(const RenderSwapChain* sc, uint32_t index) {
        if (!sc) return nullptr;
        const auto* msc = static_cast<const MetalSwapChain*>(sc);
        if (index >= msc->drawables.size()) return nullptr;
        return msc->drawables[index].mtl ? msc->drawables[index].mtl->texture() : nullptr;
    }

    void flushIOSMetalCommandListEncoders(RenderCommandList* cl) {
        if (!cl) return;
        auto* mcl = static_cast<MetalCommandList*>(cl);
        mcl->endActiveRenderEncoder();
        mcl->endActiveComputeEncoder();
        mcl->endActiveBlitEncoder();
        mcl->endActiveResolveTextureComputeEncoder();
    }

    void setIOSModActivePassKind(uint32_t kind) {
        g_iosModActivePassKind = (kind < 5u) ? kind : 4u;
    }

    void setIOSModShadowCascadeState(uint32_t passKind, bool isNewShadowPass) {
        g_iosModActivePassKind = (passKind < 5u) ? passKind : 4u;
        if (!MarathonIOS_IsModRuntimeActive() || g_iosModActivePassKind != 2u) {
            g_iosModSkipShadowDraws = false;
            return;
        }
        if (isNewShadowPass && g_iosModCurrentShadowPassDraws > 0u) {
            ++g_iosModShadowPassIndex;
            g_iosModCurrentShadowPassDraws = 0u;
        }
        const int shadowMode = MarathonIOS_GetEffectiveModShadowOverride();
        if (shadowMode == 1) {
            // Custom: Tutte (4 cascate) -> never skip shadow draws!
            g_iosModSkipShadowDraws = false;
            return;
        }
        if (shadowMode == 2) {
            // Custom: Solo vicina (1 cascata) -> keep cascade 0, skip cascades 1..3 unconditionally!
            g_iosModSkipShadowDraws = (g_iosModShadowPassIndex >= 1u);
            return;
        }
        if (shadowMode == 3) {
            // Custom: Spente -> skip all shadow passes unconditionally!
            g_iosModSkipShadowDraws = true;
            return;
        }
        const int tier = MarathonIOS_GetModPerfTier();
        // Step I1: Tier 0=4 cascades, Tier 1=3 cascades, Tier 2-3=1 cascade (skip cascades 1..3), Tier 4=0 cascades (skip all)
        const uint32_t maxCascades = (tier >= 4) ? 0u : ((tier >= 2) ? 1u : ((tier == 1) ? 3u : 4u));
        const uint32_t shadowSkipThreshold = (tier >= 4) ? 1500u : 3000u;
        g_iosModSkipShadowDraws = (g_iosModPrevFrameShadowDraws > shadowSkipThreshold) && (g_iosModShadowPassIndex >= maxCascades);
    }

    bool isIOSModSkippingShadowPass() {
        return g_iosModSkipShadowDraws;
    }

    void recordIOSModSkippedShadowDraw() {
        ++g_iosModShadowDrawsAttempted;
        ++g_iosModCurrentShadowPassDraws;
        ++g_iosModShadowDrawsSkipped;
    }
#endif
}
#if !PLUME_MACOS
extern "C" bool MarathonIOS_ShouldSkipBulkPipelinePrecompile(void) {
    return plume::g_iosSkipBulkPipelinePrecompile.load(std::memory_order_acquire);
}
extern "C" void MarathonIOS_DrainPlumeInFlightGPU(void) {
    // PASS 2 (Task 1): Called ONLY during UIApplicationWillResignActive / DidEnterBackground
    // (NEVER per-frame!) to guarantee zero Metal command buffers remain in flight on iOS background entry.
    MTL::CommandBuffer* cb = nullptr;
    {
        std::lock_guard<std::mutex> cbLock(plume::g_iosLastCbMutex);
        if (plume::g_iosLastSubmittedCb != nullptr) {
            cb = plume::g_iosLastSubmittedCb;
            plume::g_iosLastSubmittedCb = nullptr;
        }
    }
    if (cb != nullptr) {
        if (cb->status() < MTL::CommandBufferStatusCompleted) {
            cb->waitUntilCompleted();
        }
        cb->release();
    }
    plume::drainIOSDeferredReleases(false);
}
#endif'''
        assert old_tail in msrc, "Failed to locate CreateMetalInterface tail in plume_metal.cpp"
        msrc = msrc.replace(old_tail, new_tail, 1)

        metal_cpp.write_text(msrc, encoding="utf-8")
        print("Patched thirdparty/plume/plume_metal.cpp for iOS Metal + MetalFX native accessors.")

# 3. thirdparty/plume/CMakeLists.txt: skip plume_vulkan.cpp on iOS when building pure Metal 3
if cm.exists():
    csrc = cm.read_text(encoding="utf-8")
    if 'NOT CMAKE_SYSTEM_NAME STREQUAL "iOS"' not in csrc and "plume_vulkan.cpp" in csrc:
        csrc = csrc.replace(
            "set(PLUME_SOURCES\\n    plume_vulkan.cpp\\n    plume_vulkan.h\\n)",
            'set(PLUME_SOURCES)\\nif(NOT CMAKE_SYSTEM_NAME STREQUAL "iOS")\\n    list(APPEND PLUME_SOURCES plume_vulkan.cpp plume_vulkan.h)\\nendif()'
        )
        cm.write_text(csrc, encoding="utf-8")
        print("Patched thirdparty/plume/CMakeLists.txt to use pure Metal 3 on iOS.")

# 4. MarathonRecomp/ui/game_window.cpp: Fullscreen Landscape Metal SDL flags + UIKit window + live window size sync + background/foreground lifecycle
if gw_cpp.exists():
    gsrc = gw_cpp.read_text(encoding="utf-8")
    if "SDL_PROP_WINDOW_UIKIT_WINDOW_POINTER" not in gsrc:
        gsrc = (
            "#if defined(MARATHON_IOS_PORT)\\n"
            "#include <cstdio>\\n"
            "#include <ios_virtual_controller.h>\\n"
            "#endif\\n" + gsrc
        )
        # 4a. Set Landscape orientations & touch-to-mouse hints before SDL_InitSubSystem(SDL_INIT_VIDEO)
        gsrc = gsrc.replace(
            "    if (!SDL_InitSubSystem(SDL_INIT_VIDEO) && sdlVideoDriver)",
            "#if defined(MARATHON_IOS_PORT)\\n"
            '    SDL_SetHint(SDL_HINT_ORIENTATIONS, MarathonIOS_IsFoldableDevice() ? "LandscapeLeft LandscapeRight Portrait" : "LandscapeLeft LandscapeRight");\\n'
            '    SDL_SetHint(SDL_HINT_TOUCH_MOUSE_EVENTS, "1");\\n'
            '    SDL_SetHint(SDL_HINT_MOUSE_TOUCH_EVENTS, "0");\\n'
            '    SDL_SetHint(SDL_HINT_IOS_HIDE_HOME_INDICATOR, "2");\\n'
            '    SDL_SetHint(SDL_HINT_JOYSTICK_HIDAPI, "0");\\n'
            '    SDL_SetHint(SDL_HINT_JOYSTICK_HIDAPI_STEAM, "0");\\n'
            '    SDL_SetHint(SDL_HINT_JOYSTICK_MFI, "1");\\n'
            "#endif\\n"
            "    if (!SDL_InitSubSystem(SDL_INIT_VIDEO) && sdlVideoDriver)",
            1
        )
        # 4b. UIKit window handle & Metal layer
        gsrc = gsrc.replace(
            "#elif defined(__APPLE__)\\n    s_renderWindow.window = SDL_GetPointerProperty(SDL_GetWindowProperties(s_pWindow), SDL_PROP_WINDOW_COCOA_WINDOW_POINTER, nullptr);\\n    s_renderWindow.view = SDL_Metal_GetLayer(SDL_Metal_CreateView(s_pWindow));",
            "#elif defined(MARATHON_IOS_PORT)\\n    s_renderWindow.window = SDL_GetPointerProperty(SDL_GetWindowProperties(s_pWindow), SDL_PROP_WINDOW_UIKIT_WINDOW_POINTER, nullptr);\\n    s_renderWindow.view = SDL_Metal_GetLayer(SDL_Metal_CreateView(s_pWindow));\\n#elif defined(__APPLE__)\\n    s_renderWindow.window = SDL_GetPointerProperty(SDL_GetWindowProperties(s_pWindow), SDL_PROP_WINDOW_COCOA_WINDOW_POINTER, nullptr);\\n    s_renderWindow.view = SDL_Metal_GetLayer(SDL_Metal_CreateView(s_pWindow));",
            1
        )
        # 4c. Sync actual iOS window size & focus right after SDL_ShowWindow
        gsrc = gsrc.replace(
            "    SDL_ShowWindow(s_pWindow);",
            "    SDL_ShowWindow(s_pWindow);\\n#if defined(MARATHON_IOS_PORT)\\n    SDL_GetWindowSize(s_pWindow, &s_width, &s_height);\\n    s_isFocused = true;\\n#endif",
            1
        )
        # 4d. Always create fullscreen high-DPI Metal window on iOS (keep flags in scope for subsequent lines)
        gsrc = gsrc.replace(
            "    SDL_WindowFlags flags = SDL_WINDOW_HIDDEN | SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY;",
            "    SDL_WindowFlags flags =\\n"
            "#if defined(MARATHON_IOS_PORT)\\n"
            "        SDL_WINDOW_FULLSCREEN | SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY | SDL_WINDOW_METAL;\\n"
            "    return flags;\\n"
            "#else\\n"
            "        SDL_WINDOW_HIDDEN | SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY;\\n"
            "#endif",
            1
        )
        # 4e. Also handle SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED on iOS rotation + iOS background/foreground lifecycle events
        gsrc = gsrc.replace(
            "        case SDL_EVENT_WINDOW_RESIZED:\\n            g_isResizing = true;\\n            Config::WindowSize = -1;\\n            GameWindow::s_width = event->window.data1;\\n            GameWindow::s_height = event->window.data2;",
            "        case SDL_EVENT_WINDOW_PIXEL_SIZE_CHANGED:\\n        case SDL_EVENT_WINDOW_RESIZED:\\n            g_isResizing = true;\\n            Config::WindowSize = -1;\\n            SDL_GetWindowSize(GameWindow::s_pWindow, &GameWindow::s_width, &GameWindow::s_height);",
            1
        )
        old_focus_lost = '''        case SDL_EVENT_WINDOW_FOCUS_LOST:
            GameWindow::s_isFocused = false;
            SDL_ShowCursor();
            break;

        case SDL_EVENT_WINDOW_FOCUS_GAINED:
            GameWindow::s_isFocused = true;
            break;'''
        new_focus_lost = '''        case SDL_EVENT_WINDOW_FOCUS_LOST:
            GameWindow::s_isFocused = false;
            SDL_ShowCursor();
            break;

        case SDL_EVENT_WINDOW_FOCUS_GAINED:
            GameWindow::s_isFocused = true;
            break;

#if defined(MARATHON_IOS_PORT)
        case SDL_EVENT_WILL_ENTER_BACKGROUND:
        case SDL_EVENT_DID_ENTER_BACKGROUND:
            GameWindow::s_isFocused = false;
            MarathonIOS_SetAppSuspended(true);
            break;

        case SDL_EVENT_WILL_ENTER_FOREGROUND:
        case SDL_EVENT_DID_ENTER_FOREGROUND:
            GameWindow::s_isFocused = true;
            MarathonIOS_SetAppSuspended(false);
            break;
#endif'''
        assert old_focus_lost in gsrc, "Failed to locate SDL_EVENT_WINDOW_FOCUS_LOST in ui/game_window.cpp"
        gsrc = gsrc.replace(old_focus_lost, new_focus_lost, 1)
        gw_cpp.write_text(gsrc, encoding="utf-8")
        print("Patched MarathonRecomp/ui/game_window.cpp for iOS Fullscreen Landscape Metal + live resize sync + background lifecycle.")

# 5. MarathonRecomp/gpu/video.cpp: pure Metal 3 + live ImGui touch coordinate scaling + watchdog heartbeats + MarathonIOS_MapWindowPointToImGui
if vid_cpp.exists():
    vsrc = vid_cpp.read_text(encoding="utf-8")
    if "MARATHON_IOS_NATIVE_METAL" not in vsrc:
        vsrc = (
            "#if defined(MARATHON_IOS_PORT)\\n"
            "#include <algorithm>\\n"
            "#include <atomic>\\n"
            "#include <chrono>\\n"
            "#include <cmath>\\n"
            "#include <cstdio>\\n"
            "#include <cstring>\\n"
            "#if defined(__aarch64__)\\n"
            "#include <arm_neon.h>\\n"
            "#endif\\n"
            "#include <pthread/qos.h>\\n"
            "#include <ios_virtual_controller.h>\\n"
            "#include <ios_lossless_scaler.h>\\n"
            "#include <ios_mod_manager.h>\\n"
            "#include <ios_p2_server.h>\\n"
            "#include <ios_cloud_save.h>\\n"
            "#include <ctime>\\n"
            "#include <locale/locale.h>\\n"
            "static std::atomic<uint64_t> g_iosPerfLastEncodeUs{0};\\n"
            'extern "C" void MarathonIOS_MapWindowPointToImGui(float winX, float winY, float* outX, float* outY);\\n'
            'extern "C" void* objc_autoreleasePoolPush(void);\\n'
            'extern "C" void objc_autoreleasePoolPop(void*);\\n'
            "namespace plume {\\n"
            "    struct RenderTexture;\\n"
            "    struct RenderCommandList;\\n"
            "    struct RenderCommandQueue;\\n"
            "    struct RenderSwapChain;\\n"
            "    void* getIOSMetalTexturePtr(const RenderTexture* tex);\\n"
            "    void* getIOSMetalCommandBufferPtr(const RenderCommandList* cl);\\n"
            "    void* getIOSMetalCommandQueuePtr(const RenderCommandQueue* q);\\n"
            "    void* getIOSMetalLayerPtr(const RenderSwapChain* sc);\\n"
            "    void* getIOSMetalDrawableTexturePtr(const RenderSwapChain* sc, uint32_t index);\\n"
            "    void flushIOSMetalCommandListEncoders(RenderCommandList* cl);\\n"
            "    void setIOSModActivePassKind(uint32_t kind);\\n"
            "    void setIOSModShadowCascadeState(uint32_t passKind, bool isNewShadowPass);\\n"
            "    bool isIOSModSkippingShadowPass();\\n"
            "    void recordIOSModSkippedShadowDraw();\\n"
            "}\\n"
            "#endif\\n" + vsrc
        )
        vsrc = vsrc.replace(
            "#elif defined(MARATHON_RECOMP_METAL)\\n                g_backend = (interfaceFunction == CreateVulkanInterface) ? Backend::VULKAN : Backend::METAL;",
            "#elif defined(MARATHON_IOS_NATIVE_METAL)\\n                g_backend = Backend::METAL;\\n#elif defined(MARATHON_RECOMP_METAL)\\n                g_backend = (interfaceFunction == CreateVulkanInterface) ? Backend::VULKAN : Backend::METAL;"
        )
        vsrc = vsrc.replace(
            "#elif defined(MARATHON_RECOMP_METAL)\\n    g_backend = Config::GraphicsAPI == EGraphicsAPI::Vulkan ? Backend::VULKAN : Backend::METAL;",
            "#elif defined(MARATHON_IOS_NATIVE_METAL)\\n    g_backend = Backend::METAL;\\n#elif defined(MARATHON_RECOMP_METAL)\\n    g_backend = Config::GraphicsAPI == EGraphicsAPI::Vulkan ? Backend::VULKAN : Backend::METAL;"
        )
        vsrc = vsrc.replace(
            "#elif defined(MARATHON_RECOMP_METAL)\\n    interfaceFunctions.push_back((g_backend == Backend::VULKAN) ? CreateVulkanInterface : CreateMetalInterface);\\n    interfaceFunctions.push_back((g_backend == Backend::VULKAN) ? CreateMetalInterface : CreateVulkanInterface);",
            "#elif defined(MARATHON_IOS_NATIVE_METAL)\\n    interfaceFunctions.push_back(CreateMetalInterface);\\n#elif defined(MARATHON_RECOMP_METAL)\\n    interfaceFunctions.push_back((g_backend == Backend::VULKAN) ? CreateVulkanInterface : CreateMetalInterface);\\n    interfaceFunctions.push_back((g_backend == Backend::VULKAN) ? CreateMetalInterface : CreateVulkanInterface);"
        )
        # Triple buffering (3 drawables) on ALL iOS displays (60Hz & 120Hz) so UIKit touch overlay compositing
        # by backboardd never starves CAMetalLayer into a 2-VBlank 40 FPS nextDrawable() stall on 60Hz iPhones!
        old_metal_tb = '''        case Backend::METAL:
            bufferCount = 2;
            break;'''
        new_metal_tb = '''        case Backend::METAL:
#if defined(MARATHON_IOS_PORT)
            bufferCount = 3;
#else
            bufferCount = 2;
#endif
            break;'''
        assert old_metal_tb in vsrc, "Failed to locate Backend::METAL triple buffering switch in gpu/video.cpp"
        vsrc = vsrc.replace(old_metal_tb, new_metal_tb, 1)
        # Live SDL_GetWindowSize in DrawImGui() + viewport sync on iOS rotation
        old_mouse_scale = '''    uint32_t width = g_swapChain->getWidth();
    uint32_t height = g_swapChain->getHeight();
    float mousePosScaleX = static_cast<float>(width) / static_cast<float>(GameWindow::s_width);
    float mousePosScaleY = static_cast<float>(height) / static_cast<float>(GameWindow::s_height);'''
        new_mouse_scale = '''    uint32_t width = g_swapChain->getWidth();
    uint32_t height = g_swapChain->getHeight();
#if defined(MARATHON_IOS_PORT)
    if (width > 0 && height > 0 && (Video::s_viewportWidth == 0 || Video::s_viewportHeight == 0 ||
        (Config::AspectRatio != EAspectRatio::Original && (Video::s_viewportWidth != width || Video::s_viewportHeight != height))))
    {
        Video::ComputeViewportDimensions();
        io.DisplaySize = { static_cast<float>(Video::s_viewportWidth), static_cast<float>(Video::s_viewportHeight) };
    }
    int liveWinW = GameWindow::s_width;
    int liveWinH = GameWindow::s_height;
    if (GameWindow::s_pWindow != nullptr)
    {
        SDL_GetWindowSize(GameWindow::s_pWindow, &liveWinW, &liveWinH);
        if (liveWinW > 0 && liveWinH > 0)
        {
            GameWindow::s_width = liveWinW;
            GameWindow::s_height = liveWinH;
        }
    }
    float mousePosScaleX = (liveWinW > 0) ? (static_cast<float>(width) / static_cast<float>(liveWinW)) : 1.0f;
    float mousePosScaleY = (liveWinH > 0) ? (static_cast<float>(height) / static_cast<float>(liveWinH)) : 1.0f;
#else
    float mousePosScaleX = static_cast<float>(width) / static_cast<float>(GameWindow::s_width);
    float mousePosScaleY = static_cast<float>(height) / static_cast<float>(GameWindow::s_height);
#endif'''
        assert old_mouse_scale in vsrc, "Failed to locate DrawImGui mousePosScale in gpu/video.cpp"
        vsrc = vsrc.replace(old_mouse_scale, new_mouse_scale, 1)

        # Enhanced Sonic '06 styled top-left FPS HUD overlay for iOS (safe-area + LB-clearance aware, smooth 0.25s refresh, suspend-spike proof)
        old_draw_fps = '''static void DrawFPS()
{
    if (!Config::ShowFPS)
        return;

    double time = ImGui::GetTime();
    static double updateTime = time;
    static double fps = 0;
    static double totalDeltaTime = 0.0;
    static uint32_t totalDeltaCount = 0;

    totalDeltaTime += g_presentProfiler.value.load();
    totalDeltaCount++;

    if (time - updateTime >= 1.0f)
    {
        fps = 1000.0 / std::max(totalDeltaTime / static_cast<double>(totalDeltaCount), 1.0);
        updateTime = time;
        totalDeltaTime = 0.0;
        totalDeltaCount = 0;
    }

    auto drawList = ImGui::GetBackgroundDrawList();

    auto fmt = fmt::format("FPS: {:.2f}", fps);
    auto fontSize = Scale(10);
    auto textSize = g_pFntRodin->CalcTextSizeA(fontSize, FLT_MAX, 0, fmt.c_str());

    ImVec2 min = { Scale(40), Scale(30) };
    ImVec2 max = { min.x + std::max(Scale(75), textSize.x + Scale(10)), min.y + Scale(15) };
    ImVec2 textPos = { min.x + Scale(2), CENTRE_TEXT_VERT(min, max, textSize) + Scale(0.2f) };

    drawList->AddRectFilled(min, max, IM_COL32(0, 0, 0, 200));
    drawList->AddText(g_pFntRodin, fontSize, textPos, IM_COL32_WHITE, fmt.c_str());
}'''
        new_draw_fps = '''#if defined(MARATHON_IOS_PORT)
static void DrawFPS()
{
    // MARATHON_IOS_FPS_OVERLAY: Sonic '06 styled top-left FPS HUD overlay (safe-area & touch-control aware)
    static bool s_hasPrevSample = false;
    static std::chrono::steady_clock::time_point s_prevFrameTime{};
    static double s_accumSec = 0.0;
    static uint32_t s_accumFrames = 0;
    static double s_displayFps = 0.0;
    static double s_displayMs = 0.0;

    if (!Config::ShowFPS)
    {
        s_hasPrevSample = false;
        s_accumSec = 0.0;
        s_accumFrames = 0;
        s_displayFps = 0.0;
        s_displayMs = 0.0;
        return;
    }

    if (!g_pFntRodin)
        return;

    const auto now = std::chrono::steady_clock::now();
    if (s_hasPrevSample)
    {
        const double dt = std::chrono::duration<double>(now - s_prevFrameTime).count();
        if (dt > 0.0005 && dt < 0.5)
        {
            s_accumSec += dt;
            s_accumFrames++;
            if (s_accumSec >= 0.25 || (s_displayFps <= 0.0 && s_accumFrames >= 2))
            {
                s_displayFps = static_cast<double>(s_accumFrames) / s_accumSec;
                s_displayMs = (s_accumSec * 1000.0) / static_cast<double>(s_accumFrames);
                s_accumSec = 0.0;
                s_accumFrames = 0;
            }
        }
    }
    s_prevFrameTime = now;
    s_hasPrevSample = true;

    auto* drawList = ImGui::GetBackgroundDrawList();
    if (!drawList)
        return;

    const int fgBaseTarget = MarathonIOS_GetFrameGenBaseFPS();
    const int fgOutTarget = MarathonIOS_GetFrameGenOutputFPS();
    const int fgMult = MarathonIOS_GetFrameGenMultiplier();
    const char* mfxTag = MarathonIOS_GetActiveBackendTag();
    const int shownBaseFps = static_cast<int>(std::lround(s_displayFps));

    std::string label;
    double evalFps = s_displayFps;
    double targetFps = 60.0;
    if (fgBaseTarget > 0 && fgOutTarget > 0 && fgMult >= 2)
    {
        double measuredOut = MarathonIOS_GetMeasuredOutputFPS();
        if (measuredOut <= 1.0 && s_displayFps > 0.0)
            measuredOut = s_displayFps * static_cast<double>(fgMult);
        const int shownOutFps = static_cast<int>(std::lround(measuredOut));
        label = (s_displayFps > 0.0)
            ? fmt::format("FPS {:>2}/{:>3} [{}]", shownBaseFps, shownOutFps, mfxTag)
            : fmt::format("FPS --/--- [{}]", mfxTag);
        evalFps = measuredOut;
        targetFps = static_cast<double>(fgOutTarget);
    }
    else if (MarathonIOS_IsMetalFXActive())
    {
        label = (s_displayFps > 0.0)
            ? fmt::format("FPS {:>3} [{}]", shownBaseFps, mfxTag)
            : fmt::format("FPS  -- [{}]", mfxTag);
        const int effectiveTarget = MarathonIOS_GetEffectiveTargetFPS();
        targetFps = static_cast<double>(effectiveTarget > 0 ? effectiveTarget : (Config::FPS.Value > 0 ? Config::FPS.Value : 60));
    }
    else
    {
        label = (s_displayFps > 0.0)
            ? fmt::format("FPS {:>3}  {:.1f}ms", shownBaseFps, s_displayMs)
            : std::string("FPS  --  --.-ms");
        const int effectiveTarget = MarathonIOS_GetEffectiveTargetFPS();
        targetFps = static_cast<double>(effectiveTarget > 0 ? effectiveTarget : (Config::FPS.Value > 0 ? Config::FPS.Value : 60));
    }

    if (MarathonIOS_IsLowPowerModeEnabled())
    {
        label += " LPM";
    }

    const float fontSize = Scale(18.0f, true);
    const ImVec2 textSize = g_pFntRodin->CalcTextSizeA(fontSize, FLT_MAX, 0.0f, label.c_str());

    float anchorWinX = 24.0f;
    float anchorWinY = 18.0f;
    MarathonIOS_GetFPSOverlayAnchorPoints(&anchorWinX, &anchorWinY);

    float posX = 0.0f;
    float posY = 0.0f;
    MarathonIOS_MapWindowPointToImGui(anchorWinX, anchorWinY, &posX, &posY);

    const float minMarginX = Scale(16.0f, true);
    const float minMarginY = Scale(12.0f, true);
    posX = std::max(posX, minMarginX);
    posY = std::max(posY, minMarginY);

    const float padLeft = Scale(13.0f, true);
    const float padRight = Scale(10.0f, true);
    const float padY = Scale(5.0f, true);
    const float boxW = std::max(Scale(156.0f, true), textSize.x + padLeft + padRight);
    const float boxH = textSize.y + padY * 2.0f;

    const ImVec2 disp = ImGui::GetIO().DisplaySize;
    if (disp.x > boxW + minMarginX)
        posX = std::min(posX, disp.x - boxW - minMarginX);
    if (disp.y > boxH + minMarginY)
        posY = std::min(posY, disp.y - boxH - minMarginY);

    const ImVec2 minPos = { posX, posY };
    const ImVec2 maxPos = { posX + boxW, posY + boxH };
    const float rounding = Scale(4.0f, true);

    const double ratio = (evalFps > 0.0 && targetFps > 0.0) ? (evalFps / targetFps) : 1.0;
    ImU32 accentCol = IM_COL32(82, 245, 148, 255);
    if (ratio < 0.70)
        accentCol = IM_COL32(255, 92, 92, 255);
    else if (ratio < 0.90)
        accentCol = IM_COL32(255, 210, 64, 255);

    SetShaderModifier(IMGUI_SHADER_MODIFIER_NONE);
    ResetGradient();

    drawList->AddRectFilled(minPos, maxPos, IM_COL32(8, 14, 28, 210), rounding);
    drawList->AddRectFilled(
        ImVec2(minPos.x + Scale(3.0f, true), minPos.y + Scale(3.5f, true)),
        ImVec2(minPos.x + Scale(6.5f, true), maxPos.y - Scale(3.5f, true)),
        accentCol,
        Scale(1.5f, true)
    );
    drawList->AddRect(minPos, maxPos, IM_COL32(64, 156, 255, 200), rounding, 0, Scale(1.2f, true));

    const ImVec2 textPos = {
        minPos.x + padLeft,
        CENTRE_TEXT_VERT(minPos, maxPos, textSize) + Scale(0.5f, true)
    };
    const float shadowOff = Scale(1.2f, true);
    drawList->AddText(g_pFntRodin, fontSize, ImVec2(textPos.x + shadowOff, textPos.y + shadowOff), IM_COL32(0, 0, 0, 220), label.c_str());
    drawList->AddText(g_pFntRodin, fontSize, textPos, IM_COL32_WHITE, label.c_str());
}
#else
static void DrawFPS()
{
    if (!Config::ShowFPS)
        return;

    double time = ImGui::GetTime();
    static double updateTime = time;
    static double fps = 0;
    static double totalDeltaTime = 0.0;
    static uint32_t totalDeltaCount = 0;

    totalDeltaTime += g_presentProfiler.value.load();
    totalDeltaCount++;

    if (time - updateTime >= 1.0f)
    {
        fps = 1000.0 / std::max(totalDeltaTime / static_cast<double>(totalDeltaCount), 1.0);
        updateTime = time;
        totalDeltaTime = 0.0;
        totalDeltaCount = 0;
    }

    auto drawList = ImGui::GetBackgroundDrawList();

    auto fmt = fmt::format("FPS: {:.2f}", fps);
    auto fontSize = Scale(10);
    auto textSize = g_pFntRodin->CalcTextSizeA(fontSize, FLT_MAX, 0, fmt.c_str());

    ImVec2 min = { Scale(40), Scale(30) };
    ImVec2 max = { min.x + std::max(Scale(75), textSize.x + Scale(10)), min.y + Scale(15) };
    ImVec2 textPos = { min.x + Scale(2), CENTRE_TEXT_VERT(min, max, textSize) + Scale(0.2f) };

    drawList->AddRectFilled(min, max, IM_COL32(0, 0, 0, 200));
    drawList->AddText(g_pFntRodin, fontSize, textPos, IM_COL32_WHITE, fmt.c_str());
}
#endif'''
        assert old_draw_fps in vsrc, "Failed to locate DrawFPS() in gpu/video.cpp"
        vsrc = vsrc.replace(old_draw_fps, new_draw_fps, 1)

        # Skip desktop ApplyLowEndDefaults() on iOS (replaced by smart first-launch iOS hardware auto-config in config.cpp)
        vsrc = vsrc.replace(
            "    if (lowEndType || lowEndMemory || lowEndUMA)\\n    {\\n        // Switch to low end defaults if a non-discrete GPU was detected or a low amount of VRAM was detected.\\n        // Checking for UMA on D3D12 seems to be a reliable way to detect integrated GPUs.\\n        ApplyLowEndDefaults();\\n    }",
            "#if !defined(MARATHON_IOS_PORT)\\n    if (lowEndType || lowEndMemory || lowEndUMA)\\n    {\\n        // Switch to low end defaults if a non-discrete GPU was detected or a low amount of VRAM was detected.\\n        // Checking for UMA on D3D12 seems to be a reliable way to detect integrated GPUs.\\n        ApplyLowEndDefaults();\\n    }\\n#endif",
            1
        )

        # Freeze watchdog heartbeats + background pause guard in Video::Present() & RenderThread ExecuteCommandList
        old_vid_present = '''void Video::Present()
{
    g_readyForCommands = false;

    g_renderQueue.enqueue(RenderCommands::ExecutePendingStretchRectCommands{});

    DrawImGui();

    g_renderQueue.enqueue(RenderCommands::ExecuteCommandList{});

    g_executedCommandList.wait(false);
    g_executedCommandList = false;'''
        new_vid_present = '''void Video::Present()
{
#if defined(MARATHON_IOS_PORT)
    if (MarathonIOS_IsAppSuspended())
    {
        MarathonIOS_WaitUntilActive();
    }
    MarathonIOS_Heartbeat("Video::Present:Begin");
#endif
    g_readyForCommands = false;

    g_renderQueue.enqueue(RenderCommands::ExecutePendingStretchRectCommands{});

    DrawImGui();

    g_renderQueue.enqueue(RenderCommands::ExecuteCommandList{});

#if defined(MARATHON_IOS_PORT)
    MarathonIOS_Heartbeat("Video::Present:WaitRender");
#endif
    g_executedCommandList.wait(false);
    g_executedCommandList = false;
#if defined(MARATHON_IOS_PORT)
    MarathonIOS_Heartbeat("Video::Present:SwapPresent");
#endif'''
        assert old_vid_present in vsrc, "Failed to locate Video::Present in gpu/video.cpp"
        vsrc = vsrc.replace(old_vid_present, new_vid_present, 1)

        old_vid_fence = '''    if (g_commandListStates[g_frame])
    {
        g_frameFenceProfiler.Begin();
        g_queue->waitForCommandFence(g_commandFences[g_frame].get());'''
        new_vid_fence = '''    if (g_commandListStates[g_frame])
    {
#if defined(MARATHON_IOS_PORT)
        MarathonIOS_Heartbeat("Video::Present:WaitFence");
#endif
        g_frameFenceProfiler.Begin();
        g_queue->waitForCommandFence(g_commandFences[g_frame].get());'''
        assert old_vid_fence in vsrc, "Failed to locate waitForCommandFence in gpu/video.cpp"
        vsrc = vsrc.replace(old_vid_fence, new_vid_fence, 1)

        old_present_chk = '''    g_quadIndexData.reset();

    CheckSwapChain();'''
        new_present_chk = '''    g_quadIndexData.reset();
#if defined(MARATHON_IOS_PORT)
    if (MarathonIOS_IsAppSuspended())
    {
        MarathonIOS_WaitUntilActive();
    }
    // SINGLE AUTHORITATIVE iOS BASE-FPS PACER (BEFORE CheckSwapChain!) + ZERO-OVERHEAD PERF TELEMETRY:
    double iosPaceSleepMs = 0.0;
    double iosAcquireMs = 0.0;
    int32_t iosTargetBaseFps = 0;
    {
        using namespace std::chrono_literals;
        const int32_t fgBaseFps = MarathonIOS_GetFrameGenBaseFPS();
        // Sonic '06 guest simulation MUST ALWAYS pace at strictly 60 FPS (true 1.0x gameplay & cutscene speed!).
        // 120 FPS output is delivered via 60Hz base + 2x MetalFX Frame Generation on the dedicated Pacer thread.
        const int32_t targetBaseFps = (fgBaseFps > 0) ? fgBaseFps : 60;
        iosTargetBaseFps = targetBaseFps;
        // On native 60Hz displays with VSync ON and FG=Off, hardware VSync already paces strictly to 60Hz;
        // bypassing the redundant CPU sleep_until eliminates phase beats against 59.8Hz VBlanks!
        // On 120Hz ProMotion displays (or VSync=Off / FG=On), CPU pacing stays strictly active at 60Hz (true 1x speed!).
        const bool useCpuBasePacer = MarathonIOS_ShouldUseCpuBasePacer(Config::VSync.Value);

        static std::chrono::steady_clock::time_point s_iosPaceNext{};
        static int32_t s_iosLastTargetFps = 0;

        if (targetBaseFps > 0 && useCpuBasePacer)
        {
            const auto period = std::chrono::nanoseconds(1000000000LL / targetBaseFps);
            const auto tPace0 = std::chrono::steady_clock::now();
            auto now = tPace0;
            if (s_iosLastTargetFps != targetBaseFps || s_iosPaceNext.time_since_epoch().count() == 0)
            {
                s_iosLastTargetFps = targetBaseFps;
                s_iosPaceNext = now + period;
            }
            else
            {
                if (now < s_iosPaceNext)
                {
                    // Wake 500us early so OS sleep jitter never overshoots VBlank while minimizing spin-wait heat
                    const auto wake = s_iosPaceNext - 500us;
                    if (now < wake)
                    {
                        std::this_thread::sleep_until(wake);
                    }
                    while ((now = std::chrono::steady_clock::now()) < s_iosPaceNext)
                    {
                        std::this_thread::yield();
                    }
                }
                s_iosPaceNext += period;
                if (s_iosPaceNext < now)
                {
                    s_iosPaceNext = now + period;
                }
            }
            iosPaceSleepMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - tPace0).count();
        }
        else
        {
            s_iosLastTargetFps = 0;
            s_iosPaceNext = {};
        }
    }
    const auto tAcq0 = std::chrono::steady_clock::now();
#endif
    CheckSwapChain();
#if defined(MARATHON_IOS_PORT)
    {
        const auto tAfterAcq = std::chrono::steady_clock::now();
        iosAcquireMs = std::chrono::duration<double, std::milli>(tAfterAcq - tAcq0).count();
        static std::chrono::steady_clock::time_point s_iosPrevPresent{};
        double frameMs = 0.0;
        if (s_iosPrevPresent.time_since_epoch().count() != 0)
        {
            frameMs = std::chrono::duration<double, std::milli>(tAfterAcq - s_iosPrevPresent).count();
        }
        s_iosPrevPresent = tAfterAcq;
        const auto intSz = RenderResolution::GetInternalSize();
        const double encMs = static_cast<double>(g_iosPerfLastEncodeUs.exchange(0, std::memory_order_relaxed)) / 1000.0;
        MarathonIOS_PerfRecordBaseFrame(
            frameMs, iosPaceSleepMs, iosAcquireMs, encMs,
            g_swapChain ? g_swapChain->getWidth() : 0,
            g_swapChain ? g_swapChain->getHeight() : 0,
            static_cast<uint32_t>(Video::s_viewportWidth),
            static_cast<uint32_t>(Video::s_viewportHeight),
            intSz.Width, intSz.Height,
            Config::FPS.Value, iosTargetBaseFps,
            Config::ResolutionScale.Value, Config::VSync.Value);
    }
#endif'''
        assert old_present_chk in vsrc, "Failed to locate Video::Present CheckSwapChain in gpu/video.cpp"
        vsrc = vsrc.replace(old_present_chk, new_present_chk, 1)

        # Trigger live internal/output resolution resize whenever PerformanceMode, ThermalScaling, MetalFXUpscaling or OutputResolutionScale changes in Video Options
        old_vid_cfg_cb = '''    Video::s_needsResize |=
        config == &Config::AspectRatio ||
        config == &Config::ResolutionScale ||
        config == &Config::AntiAliasing ||
        config == &Config::ShadowResolution ||
        config == &Config::ReflectionResolution;

    // Config options that require pipeline recompilation
    bool shouldRecompile =
        config == &Config::AntiAliasing ||
        config == &Config::TransparencyAntiAliasing ||
        config == &Config::RadialBlur;'''
        new_vid_cfg_cb = '''    Video::s_needsResize |=
        config == &Config::AspectRatio ||
        config == &Config::ResolutionScale ||
        config == &Config::PerformanceMode ||
        config == &Config::ThermalScaling ||
        config == &Config::UnrestrictedThermal ||
        config == &Config::MetalFXUpscaling ||
        config == &Config::OutputResolutionScale ||
        config == &Config::ModPerfControlMode ||
        config == &Config::ModResolutionOverride ||
        config == &Config::ModThermalTierOverride ||
        config == &Config::AntiAliasing ||
        config == &Config::ShadowResolution ||
        config == &Config::ReflectionResolution;

    // Config options that require pipeline recompilation
    bool shouldRecompile =
        config == &Config::AntiAliasing ||
        config == &Config::TransparencyAntiAliasing ||
        config == &Config::RadialBlur;
#if defined(MARATHON_IOS_PORT)
    static auto s_iosLastAA = Config::AntiAliasing.Value;
    static auto s_iosLastTransAA = Config::TransparencyAntiAliasing.Value;
    static auto s_iosLastBlur = Config::RadialBlur.Value;
    if (config == &Config::PerformanceMode &&
        (s_iosLastAA != Config::AntiAliasing.Value ||
         s_iosLastTransAA != Config::TransparencyAntiAliasing.Value ||
         s_iosLastBlur != Config::RadialBlur.Value))
    {
        shouldRecompile = true;
    }
    s_iosLastAA = Config::AntiAliasing.Value;
    s_iosLastTransAA = Config::TransparencyAntiAliasing.Value;
    s_iosLastBlur = Config::RadialBlur.Value;
#endif'''
        assert old_vid_cfg_cb in vsrc, "Failed to locate VideoConfigValueChangedCallback in gpu/video.cpp"
        vsrc = vsrc.replace(old_vid_cfg_cb, new_vid_cfg_cb, 1)

        # Native Apple MetalFX: pre-allocated UI overlay texture (clean HUD separation), 3D depth capture, and ExecuteCommandList MetalFX encode hook
        old_begin_cl = '''static void BeginCommandList()
{
    g_renderTarget = g_backBuffer;
    g_depthStencil = nullptr;
    g_framebuffer = nullptr;'''
        new_begin_cl = '''#if defined(MARATHON_IOS_PORT)
static std::unique_ptr<RenderTexture> g_iosUiOverlayTexture;
static std::unique_ptr<RenderFramebuffer> g_iosUiOverlayFramebuffer;
static std::vector<std::unique_ptr<RenderTexture>> g_iosRetiredUiTextures[4];
static std::vector<std::unique_ptr<RenderFramebuffer>> g_iosRetiredUiFramebuffers[4];
static uint32_t g_iosUiOverlayWidth = 0;
static uint32_t g_iosUiOverlayHeight = 0;
static bool g_iosUiOverlayHasContent = false;
static RenderTexture* g_iosFrameDepthTexture = nullptr;
static inline void MarathonIOS_RetireUiOverlay()
{
    const uint32_t slot = g_frame & 3u;
    if (g_iosUiOverlayFramebuffer)
        g_iosRetiredUiFramebuffers[slot].push_back(std::move(g_iosUiOverlayFramebuffer));
    if (g_iosUiOverlayTexture)
        g_iosRetiredUiTextures[slot].push_back(std::move(g_iosUiOverlayTexture));
}
static bool g_iosFrameSawTopHalf = false;
static bool g_iosFrameSawBottomHalf = false;
static bool g_iosFrameSawLeftHalf = false;
static bool g_iosFrameSawRightHalf = false;
static int g_iosLastSplitLayout = 0;
static int g_iosSplitGraceFrames = 0;
// MARATHON_IOS_CONST_CACHE: Incremental NEON pre-swapped shader constants + per-frame 2-way bit-exact
// XXH3_64bits + memcmp constant buffer deduplication cache (collapses 127 MB/frame constant churn on 15k-draw mods!)
static uint32_t g_iosSwappedVS[0x400]{};
static uint32_t g_iosSwappedPS[0x380]{};
struct MarathonIOSConstCacheEntry
{
    uint64_t hash = 0;
    const RenderBuffer* buffer = nullptr;
    uint64_t offset = 0;
    uint8_t* memory = nullptr;
    uint64_t deviceAddress = 0;
    uint32_t gen = 0;
};
static constexpr size_t kMarathonIOSConstCacheSets = 512;
static MarathonIOSConstCacheEntry g_iosConstCacheVS[kMarathonIOSConstCacheSets * 2];
static MarathonIOSConstCacheEntry g_iosConstCachePS[kMarathonIOSConstCacheSets * 2];
static MarathonIOSConstCacheEntry g_iosConstCacheShared[kMarathonIOSConstCacheSets * 2];
// Phase 2 Mod-only 8x larger 4-way constant cache (2048 sets x 4 ways = 8192 slots, lazily allocated only when mods active!)
// + monotonic high-water active-byte hashing (100% bit-exact since bytes >= highWater are guaranteed 0x00).
static constexpr size_t kMarathonIOSModConstCacheSets = 2048;
static constexpr size_t kMarathonIOSModConstCacheWays = 4;
static std::vector<MarathonIOSConstCacheEntry> g_iosModConstCacheVS;
static std::vector<MarathonIOSConstCacheEntry> g_iosModConstCachePS;
static std::vector<MarathonIOSConstCacheEntry> g_iosModConstCacheShared;
static uint32_t g_iosSwappedVSHighWater = 64u;
static uint32_t g_iosSwappedPSHighWater = 64u;
static bool g_iosSwappedVSDeferred = false;
static bool g_iosSwappedPSDeferred = false;
static uint32_t g_iosModLastPassKind = 4u;
static const GuestSurface* g_iosModLastShadowDepth = nullptr;
static bool g_iosModConstCacheBypass = false;
static uint32_t g_iosModConstCacheProbeCountdown = 0u;
static uint32_t g_iosModVsConstHits = 0u;
static uint32_t g_iosModVsConstMisses = 0u;
static uint32_t g_iosConstCacheGen = 1;
static uint32_t g_iosConstCacheHits = 0;
static uint32_t g_iosConstCacheMisses = 0;
static uint64_t g_iosConstUploadBytes = 0;
static std::unique_ptr<RenderBuffer> g_iosZeroSurveyBuffer;

static inline uint32_t MarathonIOS_CalcD3DTris(uint32_t primType, uint32_t count)
{
    switch (primType)
    {
    case D3DPT_TRIANGLELIST:  return count / 3u;
    case D3DPT_TRIANGLESTRIP: return (count >= 3u) ? (count - 2u) : 0u;
    case D3DPT_TRIANGLEFAN:   return (count >= 3u) ? (count - 2u) : 0u;
    case D3DPT_QUADLIST:      return (count / 4u) * 2u;
    default:                  return 0u;
    }
}

// =================================================================================================
// STEP J (MOD-ONLY): Universal Pre-Metal Frustum & Distance Culling (Zero Guesswork / Fail-Open)
// Strictly inactive on Vanilla (!MarathonIOS_IsModRuntimeActive()). Zero heap allocations per draw.
// =================================================================================================
static GuestBuffer* g_iosModCurVB0 = nullptr;
static uint32_t g_iosModCurVB0Offset = 0u;
static uint32_t g_iosModCurVB0Stride = 0u;
static GuestBuffer* g_iosModCurIB = nullptr;
static uint32_t g_iosModCullStageEpoch = 0u;
static uint32_t g_iosModCullDraws = 0u;
static uint32_t g_iosModCullTris = 0u;
static uint32_t g_iosModKeptTris = 0u;
static uint32_t g_iosModBigTris = 0u;
static uint32_t g_iosModLastBigTris = 0u;
static uint32_t g_iosModCullStatusFrameCounter = 0u;

enum IOSModCullMode : uint8_t
{
    IOS_MOD_CULL_CALIBRATING = 0,
    IOS_MOD_CULL_WVP = 1,
    IOS_MOD_CULL_VP_W = 2,
    IOS_MOD_CULL_V_P_W = 3,
    IOS_MOD_CULL_UNSUPPORTED = 4
};

struct IOSModShaderCalibEntry
{
    const GuestShader* shader = nullptr;
    uint8_t mode = IOS_MOD_CULL_CALIBRATING;
    uint8_t drawsSeen = 0u;
    uint8_t vpTransposed = 0u;
    uint8_t vTransposed = 0u;
    uint8_t pTransposed = 0u;
    uint8_t wTransposed = 0u;
    uint8_t wvpTransposed = 0u;
    uint8_t pad = 0u;
    int16_t vSlot = -1;
    int16_t pSlot = -1;
    int16_t vpSlot = -1;
    int16_t wSlot = -1;
    int16_t wvpSlot = -1;
};

static constexpr uint32_t kIOSModShaderCalibCap = 64u;
static IOSModShaderCalibEntry g_iosModShaderCalib[kIOSModShaderCalibCap]{};
static uint32_t g_iosModCalibratedCount = 0u;
static uint32_t g_iosModUnsupportedCount = 0u;
static int16_t g_iosModRepVSlot = -1;
static int16_t g_iosModRepPSlot = -1;
static int16_t g_iosModRepVPSlot = -1;
static int16_t g_iosModRepWSlot = -1;
static uint8_t g_iosModRepMode = IOS_MOD_CULL_UNSUPPORTED;

struct IOSModAabbCacheEntry
{
    uint64_t keyHash = 0u;
    const GuestBuffer* vb = nullptr;
    const GuestBuffer* ib = nullptr;
    const GuestVertexDeclaration* decl = nullptr;
    uint32_t vbOffset = 0u;
    uint32_t vbStride = 0u;
    uint32_t startIndex = 0u;
    uint32_t primCount = 0u;
    int32_t baseVertexIndex = 0;
    uint32_t vbGen = 0u;
    uint32_t ibGen = 0u;
    float minX = 0.0f, minY = 0.0f, minZ = 0.0f;
    float maxX = 0.0f, maxY = 0.0f, maxZ = 0.0f;
    uint8_t occupied = 0u;
    uint8_t uncullable = 0u;
};

static constexpr uint32_t kIOSModAabbCacheCap = 8192u; // power of 2
static IOSModAabbCacheEntry g_iosModAabbCache[kIOSModAabbCacheCap]{};
static uint32_t g_iosModCachedMeshCount = 0u;

struct IOSModFrameCamState
{
    bool valid = false;
    bool hasVP = false;
    bool hasInvVP = false;
    bool hasV = false;
    bool hasP = false;
    bool wIsWorldUnits = false;
    float farCap = 0.0f;
    float V[16]{};       // row-vector View (p * V)
    float P[16]{};       // row-vector Proj (p * P)
    float VP[16]{};      // row-vector ViewProj (p * VP)
    float invVP[16]{};   // inverse of VP (M_wvp_row * invVP == W_row)
    float VT[16]{};
    float PT[16]{};
    float VPT[16]{};
    float invVPT[16]{};  // transpose of invVP (invVPT * M_wvp_col == W_col)
    float rawF90[16]{};
    float rawFD0[16]{};
};

static IOSModFrameCamState g_iosModFrameCam{};

static inline void MarathonIOS_MatTranspose(const float a[16], float out[16])
{
    for (int r = 0; r < 4; ++r)
        for (int c = 0; c < 4; ++c)
            out[r * 4 + c] = a[c * 4 + r];
}

static inline void MarathonIOS_MatMul(const float a[16], const float b[16], float out[16])
{
    for (int r = 0; r < 4; ++r)
    {
        for (int c = 0; c < 4; ++c)
        {
            out[r * 4 + c] =
                a[r * 4 + 0] * b[0 * 4 + c] +
                a[r * 4 + 1] * b[1 * 4 + c] +
                a[r * 4 + 2] * b[2 * 4 + c] +
                a[r * 4 + 3] * b[3 * 4 + c];
        }
    }
}

static inline bool MarathonIOS_MatIsFinite(const float m[16])
{
    for (int i = 0; i < 16; ++i)
        if (!std::isfinite(m[i])) return false;
    return true;
}

static inline bool MarathonIOS_MatInvert4x4(const float m[16], float invOut[16])
{
    double a[4][8];
    for (int r = 0; r < 4; ++r)
    {
        for (int c = 0; c < 4; ++c)
        {
            a[r][c] = static_cast<double>(m[r * 4 + c]);
            a[r][c + 4] = (r == c) ? 1.0 : 0.0;
        }
    }
    for (int col = 0; col < 4; ++col)
    {
        int pivot = col;
        double maxAbs = std::fabs(a[col][col]);
        for (int r = col + 1; r < 4; ++r)
        {
            const double v = std::fabs(a[r][col]);
            if (v > maxAbs) { maxAbs = v; pivot = r; }
        }
        if (maxAbs < 1e-10)
            return false;
        if (pivot != col)
        {
            for (int c = 0; c < 8; ++c)
                std::swap(a[col][c], a[pivot][c]);
        }
        const double invP = 1.0 / a[col][col];
        for (int c = 0; c < 8; ++c)
            a[col][c] *= invP;
        for (int r = 0; r < 4; ++r)
        {
            if (r == col) continue;
            const double f = a[r][col];
            if (f == 0.0) continue;
            for (int c = 0; c < 8; ++c)
                a[r][c] -= f * a[col][c];
        }
    }
    for (int r = 0; r < 4; ++r)
    {
        for (int c = 0; c < 4; ++c)
        {
            const float val = static_cast<float>(a[r][c + 4]);
            if (!std::isfinite(val)) return false;
            invOut[r * 4 + c] = val;
        }
    }
    return true;
}

static inline bool MarathonIOS_MatNearlyEqual(const float a[16], const float b[16], float baseTol)
{
    for (int i = 0; i < 16; ++i)
    {
        if (!std::isfinite(a[i]) || !std::isfinite(b[i]))
            return false;
        const float tol = baseTol + 0.002f * std::fabs(b[i]);
        if (std::fabs(a[i] - b[i]) > tol)
            return false;
    }
    return true;
}

static inline bool MarathonIOS_IsPerspectiveProjRow(const float p[16])
{
    if (!MarathonIOS_MatIsFinite(p)) return false;
    // Row-vector D3D perspective matrix has non-zero p[0], p[5], |p[11]| (~1), p[15]==0, off-diagonals ~0
    return std::fabs(p[0]) > 0.1f && std::fabs(p[5]) > 0.1f &&
           std::fabs(p[11]) > 0.5f && std::fabs(p[11]) < 2.0f &&
           std::fabs(p[15]) < 0.01f &&
           std::fabs(p[1]) < 0.01f && std::fabs(p[2]) < 0.01f && std::fabs(p[3]) < 0.01f &&
           std::fabs(p[4]) < 0.01f && std::fabs(p[6]) < 0.01f && std::fabs(p[7]) < 0.01f &&
           std::fabs(p[12]) < 0.01f && std::fabs(p[13]) < 0.01f;
}

static inline bool MarathonIOS_IsAffineRow(const float w[16], float tol)
{
    if (!MarathonIOS_MatIsFinite(w)) return false;
    if (std::fabs(w[3]) > tol || std::fabs(w[7]) > tol ||
        std::fabs(w[11]) > tol || std::fabs(w[15] - 1.0f) > tol)
        return false;
    for (int r = 0; r < 3; ++r)
    {
        const float len2 = w[r * 4 + 0] * w[r * 4 + 0] + w[r * 4 + 1] * w[r * 4 + 1] + w[r * 4 + 2] * w[r * 4 + 2];
        if (len2 < 1e-6f || len2 > 1e8f) return false;
    }
    return true;
}

static inline bool MarathonIOS_IsPerspectiveClipRow(const float m[16])
{
    if (!MarathonIOS_MatIsFinite(m)) return false;
    // Perspective WVP cannot have [0,0,0,1] in the 4th column (that would be orthographic / 2D UI)
    const float wVecMag = std::fabs(m[3]) + std::fabs(m[7]) + std::fabs(m[11]);
    return wVecMag > 1e-4f;
}

static inline void MarathonIOS_ReadVSConstMat4(uint32_t slot, float out[16])
{
    const uint32_t* src = &g_vertexShaderConstants[slot * 4u];
    for (uint32_t i = 0; i < 16u; ++i)
    {
        const uint32_t w = __builtin_bswap32(src[i]);
        std::memcpy(&out[i], &w, 4u);
    }
}

static inline float MarathonIOS_ReadBEFloat(const uint8_t* p)
{
    uint32_t raw = 0u;
    std::memcpy(&raw, p, 4u);
    raw = __builtin_bswap32(raw);
    float out = 0.0f;
    std::memcpy(&out, &raw, 4u);
    return out;
}

static inline uint16_t MarathonIOS_ReadBEU16(const uint8_t* p)
{
    uint16_t raw = 0u;
    std::memcpy(&raw, p, 2u);
    return __builtin_bswap16(raw);
}

static inline uint32_t MarathonIOS_ReadBEU32(const uint8_t* p)
{
    uint32_t raw = 0u;
    std::memcpy(&raw, p, 4u);
    return __builtin_bswap32(raw);
}

static inline float MarathonIOS_HalfToFloat(uint16_t h)
{
    const uint32_t sign = static_cast<uint32_t>(h & 0x8000u) << 16;
    const uint32_t exp = (h >> 10) & 0x1Fu;
    const uint32_t mant = h & 0x03FFu;
    uint32_t fBits = 0u;
    if (exp == 0u)
    {
        if (mant == 0u)
        {
            fBits = sign;
        }
        else
        {
            uint32_t m = mant;
            uint32_t e = 127u - 14u;
            while ((m & 0x0400u) == 0u) { m <<= 1; --e; }
            m &= 0x03FFu;
            fBits = sign | (e << 23) | (m << 13);
        }
    }
    else if (exp == 31u)
    {
        fBits = sign | 0x7F800000u | (mant << 13);
    }
    else
    {
        fBits = sign | ((exp + (127u - 15u)) << 23) | (mant << 13);
    }
    float out = 0.0f;
    std::memcpy(&out, &fBits, 4u);
    return out;
}

static void MarathonIOS_PublishModCullSummary()
{
    const char* modeStr = "UNSUPPORTED";
    if (g_iosModRepMode == IOS_MOD_CULL_WVP) modeStr = "WVP";
    else if (g_iosModRepMode == IOS_MOD_CULL_VP_W) modeStr = "VP+W";
    else if (g_iosModRepMode == IOS_MOD_CULL_V_P_W) modeStr = "V+P+W";
    char buf[256];
    std::snprintf(buf, sizeof(buf),
                  "endian=BE mode=%s slots=[v=%d p=%d vp=%d w=%d] calibrated=%u unsupported=%u cachedMeshes=%u bigTri=%uk",
                  modeStr,
                  static_cast<int>(g_iosModRepVSlot),
                  static_cast<int>(g_iosModRepPSlot),
                  static_cast<int>(g_iosModRepVPSlot),
                  static_cast<int>(g_iosModRepWSlot),
                  g_iosModCalibratedCount,
                  g_iosModUnsupportedCount,
                  g_iosModCachedMeshCount,
                  (g_iosModLastBigTris + 500u) / 1000u);
    MarathonIOS_SetModCullStatusSummary(buf);
}

static void MarathonIOS_ResetModCullCaches()
{
    for (auto& e : g_iosModShaderCalib) e = {};
    for (auto& e : g_iosModAabbCache) e = {};
    g_iosModCalibratedCount = 0u;
    g_iosModUnsupportedCount = 0u;
    g_iosModCachedMeshCount = 0u;
    g_iosModRepVSlot = -1;
    g_iosModRepPSlot = -1;
    g_iosModRepVPSlot = -1;
    g_iosModRepWSlot = -1;
    g_iosModRepMode = IOS_MOD_CULL_UNSUPPORTED;
    g_iosModCurVB0 = nullptr;
    g_iosModCurVB0Offset = 0u;
    g_iosModCurVB0Stride = 0u;
    g_iosModCurIB = nullptr;
    MarathonIOS_PublishModCullSummary();
}

static void MarathonIOS_PrepareModFrameCamera()
{
    g_iosModFrameCam.valid = false;
    g_iosModFrameCam.hasVP = false;
    g_iosModFrameCam.hasInvVP = false;
    g_iosModFrameCam.hasV = false;
    g_iosModFrameCam.hasP = false;
    g_iosModFrameCam.wIsWorldUnits = false;
    g_iosModFrameCam.farCap = MarathonIOS_GetModDynamicFarDistanceCap();

    MarathonIOSModMainCameraSnapshot snap{};
    if (!MarathonIOS_ReadModMainCamera(&snap) || !snap.valid)
        return;

    // Identify V (row-vector affine View matrix) from snap.view (handling either row- or col-major storage)
    float candV[16];
    float candVT[16];
    std::memcpy(candV, snap.view, sizeof(candV));
    MarathonIOS_MatTranspose(candV, candVT);
    if (MarathonIOS_IsAffineRow(candV, 0.05f))
    {
        std::memcpy(g_iosModFrameCam.V, candV, sizeof(candV));
        std::memcpy(g_iosModFrameCam.VT, candVT, sizeof(candVT));
        g_iosModFrameCam.hasV = true;
    }
    else if (MarathonIOS_IsAffineRow(candVT, 0.05f))
    {
        std::memcpy(g_iosModFrameCam.V, candVT, sizeof(candVT));
        std::memcpy(g_iosModFrameCam.VT, candV, sizeof(candV));
        g_iosModFrameCam.hasV = true;
    }

    std::memcpy(g_iosModFrameCam.rawF90, snap.field90, sizeof(snap.field90));
    std::memcpy(g_iosModFrameCam.rawFD0, snap.fieldD0, sizeof(snap.fieldD0));

    // Identify P (row-vector perspective Proj) from field90, fieldD0, inv(V)*fieldD0, or derived from fov/aspect/near/far
    float f90T[16], fd0T[16];
    MarathonIOS_MatTranspose(snap.field90, f90T);
    MarathonIOS_MatTranspose(snap.fieldD0, fd0T);

    if (MarathonIOS_IsPerspectiveProjRow(snap.field90))
    {
        std::memcpy(g_iosModFrameCam.P, snap.field90, sizeof(snap.field90));
        g_iosModFrameCam.hasP = true;
    }
    else if (MarathonIOS_IsPerspectiveProjRow(f90T))
    {
        std::memcpy(g_iosModFrameCam.P, f90T, sizeof(f90T));
        g_iosModFrameCam.hasP = true;
    }
    else if (MarathonIOS_IsPerspectiveProjRow(snap.fieldD0))
    {
        std::memcpy(g_iosModFrameCam.P, snap.fieldD0, sizeof(snap.fieldD0));
        g_iosModFrameCam.hasP = true;
    }
    else if (MarathonIOS_IsPerspectiveProjRow(fd0T))
    {
        std::memcpy(g_iosModFrameCam.P, fd0T, sizeof(fd0T));
        g_iosModFrameCam.hasP = true;
    }

    // If fieldD0 (or transpose) is already VP = V * P, recover exact P via inv(V) * fieldD0 (LH/RH & FOV-unit agnostic!)
    if (!g_iosModFrameCam.hasP && g_iosModFrameCam.hasV)
    {
        float invV[16], candP[16];
        if (MarathonIOS_MatInvert4x4(g_iosModFrameCam.V, invV))
        {
            MarathonIOS_MatMul(invV, snap.fieldD0, candP);
            if (MarathonIOS_IsPerspectiveProjRow(candP))
            {
                std::memcpy(g_iosModFrameCam.P, candP, sizeof(candP));
                std::memcpy(g_iosModFrameCam.VP, snap.fieldD0, sizeof(snap.fieldD0));
                g_iosModFrameCam.hasP = true;
                g_iosModFrameCam.hasVP = true;
            }
            else
            {
                MarathonIOS_MatMul(invV, fd0T, candP);
                if (MarathonIOS_IsPerspectiveProjRow(candP))
                {
                    std::memcpy(g_iosModFrameCam.P, candP, sizeof(candP));
                    std::memcpy(g_iosModFrameCam.VP, fd0T, sizeof(fd0T));
                    g_iosModFrameCam.hasP = true;
                    g_iosModFrameCam.hasVP = true;
                }
            }
        }
    }

    if (!g_iosModFrameCam.hasP &&
        std::isfinite(snap.fov) && snap.fov > 0.05f && snap.fov < 179.0f &&
        std::isfinite(snap.aspect) && snap.aspect > 0.2f && snap.aspect < 5.0f &&
        std::isfinite(snap.nearPlane) && snap.nearPlane > 0.001f &&
        std::isfinite(snap.farPlane) && snap.farPlane > snap.nearPlane + 1.0f)
    {
        const float fovRad = (snap.fov > 3.15f) ? (snap.fov * (3.14159265f / 180.0f)) : snap.fov;
        const float yScale = 1.0f / std::tan(fovRad * 0.5f);
        const float xScale = yScale / snap.aspect;
        const float zf = snap.farPlane;
        const float zn = snap.nearPlane;
        std::memset(g_iosModFrameCam.P, 0, sizeof(g_iosModFrameCam.P));
        g_iosModFrameCam.P[0] = xScale;
        g_iosModFrameCam.P[5] = yScale;
        g_iosModFrameCam.P[10] = zf / (zn - zf);
        g_iosModFrameCam.P[11] = -1.0f;
        g_iosModFrameCam.P[14] = (zn * zf) / (zn - zf);
        g_iosModFrameCam.hasP = true;
    }

    if (g_iosModFrameCam.hasP)
    {
        MarathonIOS_MatTranspose(g_iosModFrameCam.P, g_iosModFrameCam.PT);
        g_iosModFrameCam.wIsWorldUnits = (std::fabs(std::fabs(g_iosModFrameCam.P[11]) - 1.0f) < 0.05f);
    }

    if (!g_iosModFrameCam.hasVP && g_iosModFrameCam.hasV && g_iosModFrameCam.hasP)
    {
        MarathonIOS_MatMul(g_iosModFrameCam.V, g_iosModFrameCam.P, g_iosModFrameCam.VP);
        if (MarathonIOS_IsPerspectiveClipRow(g_iosModFrameCam.VP))
        {
            g_iosModFrameCam.hasVP = true;
        }
    }
    else if (!g_iosModFrameCam.hasVP && MarathonIOS_IsPerspectiveClipRow(snap.fieldD0))
    {
        std::memcpy(g_iosModFrameCam.VP, snap.fieldD0, sizeof(snap.fieldD0));
        g_iosModFrameCam.hasVP = true;
    }
    else if (!g_iosModFrameCam.hasVP && MarathonIOS_IsPerspectiveClipRow(fd0T))
    {
        std::memcpy(g_iosModFrameCam.VP, fd0T, sizeof(fd0T));
        g_iosModFrameCam.hasVP = true;
    }

    if (g_iosModFrameCam.hasVP)
    {
        MarathonIOS_MatTranspose(g_iosModFrameCam.VP, g_iosModFrameCam.VPT);
        if (MarathonIOS_MatInvert4x4(g_iosModFrameCam.VP, g_iosModFrameCam.invVP))
        {
            MarathonIOS_MatTranspose(g_iosModFrameCam.invVP, g_iosModFrameCam.invVPT);
            g_iosModFrameCam.hasInvVP = true;
        }
    }
    g_iosModFrameCam.valid = g_iosModFrameCam.hasVP && g_iosModFrameCam.hasInvVP;
}

static inline bool MarathonIOS_SpotCheckWvpRow(const float mRow[16], const float invVP[16], float tol)
{
    // If mRow = W_row * VP_row, then (mRow * invVP) has [0, 0, 0, 1] in its 4th column (just 4 dot products!).
    for (int r = 0; r < 4; ++r)
    {
        const float col3 =
            mRow[r * 4 + 0] * invVP[0 * 4 + 3] +
            mRow[r * 4 + 1] * invVP[1 * 4 + 3] +
            mRow[r * 4 + 2] * invVP[2 * 4 + 3] +
            mRow[r * 4 + 3] * invVP[3 * 4 + 3];
        const float expected = (r == 3) ? 1.0f : 0.0f;
        if (!std::isfinite(col3) || std::fabs(col3 - expected) > tol)
            return false;
    }
    return true;
}

static IOSModShaderCalibEntry* MarathonIOS_FindOrCreateShaderCalib(const GuestShader* sh)
{
    if (sh == nullptr) return nullptr;
    IOSModShaderCalibEntry* freeEntry = nullptr;
    for (uint32_t i = 0; i < kIOSModShaderCalibCap; ++i)
    {
        if (g_iosModShaderCalib[i].shader == sh)
            return &g_iosModShaderCalib[i];
        if (freeEntry == nullptr && g_iosModShaderCalib[i].shader == nullptr)
            freeEntry = &g_iosModShaderCalib[i];
    }
    if (freeEntry != nullptr)
    {
        *freeEntry = {};
        freeEntry->shader = sh;
    }
    return freeEntry;
}

static void MarathonIOS_CalibrateShaderStep(IOSModShaderCalibEntry* entry)
{
    if (!entry || !g_iosModFrameCam.valid) return;
    ++entry->drawsSeen;

    int16_t foundV = -1, foundP = -1, foundVP = -1, foundWVP = -1, foundW = -1;
    uint8_t vT = 0u, pT = 0u, vpT = 0u, wvpT = 0u, wT = 0u;
    bool wvpIsNonIdentity = false;

    float m[16], mT[16], wCand[16];
    for (uint32_t slot = 0u; slot <= 252u; ++slot)
    {
        MarathonIOS_ReadVSConstMat4(slot, m);
        if (!MarathonIOS_MatIsFinite(m))
            continue;

        if (foundVP < 0)
        {
            if (MarathonIOS_MatNearlyEqual(m, g_iosModFrameCam.VP, 0.02f))
            {
                foundVP = static_cast<int16_t>(slot);
                vpT = 0u;
            }
            else if (MarathonIOS_MatNearlyEqual(m, g_iosModFrameCam.VPT, 0.02f))
            {
                foundVP = static_cast<int16_t>(slot);
                vpT = 1u;
            }
        }
        if (foundV < 0 && g_iosModFrameCam.hasV)
        {
            if (MarathonIOS_MatNearlyEqual(m, g_iosModFrameCam.V, 0.02f))
            {
                foundV = static_cast<int16_t>(slot);
                vT = 0u;
            }
            else if (MarathonIOS_MatNearlyEqual(m, g_iosModFrameCam.VT, 0.02f))
            {
                foundV = static_cast<int16_t>(slot);
                vT = 1u;
            }
        }
        if (foundP < 0 && g_iosModFrameCam.hasP)
        {
            if (MarathonIOS_MatNearlyEqual(m, g_iosModFrameCam.P, 0.02f))
            {
                foundP = static_cast<int16_t>(slot);
                pT = 0u;
            }
            else if (MarathonIOS_MatNearlyEqual(m, g_iosModFrameCam.PT, 0.02f))
            {
                foundP = static_cast<int16_t>(slot);
                pT = 1u;
            }
        }
        // Check Mode A (WVP) proof: M_row * inv(VP) == valid affine World matrix
        if (foundWVP < 0 || !wvpIsNonIdentity)
        {
            if (MarathonIOS_IsPerspectiveClipRow(m) && MarathonIOS_SpotCheckWvpRow(m, g_iosModFrameCam.invVP, 0.02f))
            {
                MarathonIOS_MatMul(m, g_iosModFrameCam.invVP, wCand);
                if (MarathonIOS_IsAffineRow(wCand, 0.02f))
                {
                    const bool nonId = !MarathonIOS_MatNearlyEqual(m, g_iosModFrameCam.VP, 0.02f);
                    if (foundWVP < 0 || (nonId && !wvpIsNonIdentity))
                    {
                        foundWVP = static_cast<int16_t>(slot);
                        wvpT = 0u;
                        wvpIsNonIdentity = nonId;
                    }
                }
            }
            else
            {
                MarathonIOS_MatTranspose(m, mT);
                if (MarathonIOS_IsPerspectiveClipRow(mT) && MarathonIOS_SpotCheckWvpRow(mT, g_iosModFrameCam.invVP, 0.02f))
                {
                    MarathonIOS_MatMul(mT, g_iosModFrameCam.invVP, wCand);
                    if (MarathonIOS_IsAffineRow(wCand, 0.02f))
                    {
                        const bool nonId = !MarathonIOS_MatNearlyEqual(mT, g_iosModFrameCam.VP, 0.02f);
                        if (foundWVP < 0 || (nonId && !wvpIsNonIdentity))
                        {
                            foundWVP = static_cast<int16_t>(slot);
                            wvpT = 1u;
                            wvpIsNonIdentity = nonId;
                        }
                    }
                }
            }
        }
    }

    // Search for an independent affine World slot distinct from V/P/VP/WVP
    if (foundVP >= 0 || (foundV >= 0 && foundP >= 0))
    {
        for (uint32_t slot = 0u; slot <= 252u; ++slot)
        {
            const int16_t s = static_cast<int16_t>(slot);
            if ((foundV >= 0 && std::abs(s - foundV) < 4) ||
                (foundP >= 0 && std::abs(s - foundP) < 4) ||
                (foundVP >= 0 && std::abs(s - foundVP) < 4) ||
                (foundWVP >= 0 && std::abs(s - foundWVP) < 4))
                continue;
            MarathonIOS_ReadVSConstMat4(slot, m);
            if (MarathonIOS_IsAffineRow(m, 0.01f))
            {
                if (!g_iosModFrameCam.hasV || (!MarathonIOS_MatNearlyEqual(m, g_iosModFrameCam.V, 0.02f) && !MarathonIOS_MatNearlyEqual(m, g_iosModFrameCam.VT, 0.02f)))
                {
                    foundW = s;
                    wT = 0u;
                    break;
                }
            }
            else
            {
                MarathonIOS_MatTranspose(m, mT);
                if (MarathonIOS_IsAffineRow(mT, 0.01f))
                {
                    if (!g_iosModFrameCam.hasV || (!MarathonIOS_MatNearlyEqual(mT, g_iosModFrameCam.V, 0.02f) && !MarathonIOS_MatNearlyEqual(mT, g_iosModFrameCam.VT, 0.02f)))
                    {
                        foundW = s;
                        wT = 1u;
                        break;
                    }
                }
            }
        }
    }

    if (entry->drawsSeen == 1u)
    {
        entry->vSlot = foundV; entry->vTransposed = vT;
        entry->pSlot = foundP; entry->pTransposed = pT;
        entry->vpSlot = foundVP; entry->vpTransposed = vpT;
        entry->wvpSlot = foundWVP; entry->wvpTransposed = wvpT;
        entry->wSlot = foundW; entry->wTransposed = wT;
        return;
    }

    // Reconcile across draws (draws 2..6): keep only slots that stay valid consistently!
    if (entry->wvpSlot >= 0)
    {
        MarathonIOS_ReadVSConstMat4(static_cast<uint32_t>(entry->wvpSlot), m);
        const float* mRow = m;
        if (entry->wvpTransposed) { MarathonIOS_MatTranspose(m, mT); mRow = mT; }
        if (!MarathonIOS_IsPerspectiveClipRow(mRow) || !MarathonIOS_SpotCheckWvpRow(mRow, g_iosModFrameCam.invVP, 0.03f))
            entry->wvpSlot = -1;
    }
    if (entry->vpSlot >= 0)
    {
        MarathonIOS_ReadVSConstMat4(static_cast<uint32_t>(entry->vpSlot), m);
        const float* ref = entry->vpTransposed ? g_iosModFrameCam.VPT : g_iosModFrameCam.VP;
        if (!MarathonIOS_MatNearlyEqual(m, ref, 0.02f))
            entry->vpSlot = -1;
    }
    if (entry->vSlot >= 0)
    {
        MarathonIOS_ReadVSConstMat4(static_cast<uint32_t>(entry->vSlot), m);
        const float* ref = entry->vTransposed ? g_iosModFrameCam.VT : g_iosModFrameCam.V;
        if (!MarathonIOS_MatNearlyEqual(m, ref, 0.02f))
            entry->vSlot = -1;
    }
    if (entry->pSlot >= 0)
    {
        MarathonIOS_ReadVSConstMat4(static_cast<uint32_t>(entry->pSlot), m);
        const float* ref = entry->pTransposed ? g_iosModFrameCam.PT : g_iosModFrameCam.P;
        if (!MarathonIOS_MatNearlyEqual(m, ref, 0.02f))
            entry->pSlot = -1;
    }
    if (entry->wSlot >= 0)
    {
        MarathonIOS_ReadVSConstMat4(static_cast<uint32_t>(entry->wSlot), m);
        const float* mRow = m;
        if (entry->wTransposed) { MarathonIOS_MatTranspose(m, mT); mRow = mT; }
        if (!MarathonIOS_IsAffineRow(mRow, 0.02f))
            entry->wSlot = -1;
    }

    if (entry->drawsSeen < 4u)
        return;

    // Lock calibration once verified across >= 4 draws (or mark UNSUPPORTED fail-open by draw 6)
    if (entry->wvpSlot >= 0 && (entry->vpSlot != entry->wvpSlot || entry->wSlot < 0))
    {
        entry->mode = IOS_MOD_CULL_WVP;
        ++g_iosModCalibratedCount;
        g_iosModRepMode = IOS_MOD_CULL_WVP;
        g_iosModRepVSlot = entry->vSlot;
        g_iosModRepPSlot = entry->pSlot;
        g_iosModRepVPSlot = entry->wvpSlot;
        g_iosModRepWSlot = entry->wSlot;
        MarathonIOS_PublishModCullSummary();
    }
    else if (entry->vpSlot >= 0 && entry->wSlot >= 0)
    {
        entry->mode = IOS_MOD_CULL_VP_W;
        ++g_iosModCalibratedCount;
        g_iosModRepMode = IOS_MOD_CULL_VP_W;
        g_iosModRepVSlot = entry->vSlot;
        g_iosModRepPSlot = entry->pSlot;
        g_iosModRepVPSlot = entry->vpSlot;
        g_iosModRepWSlot = entry->wSlot;
        MarathonIOS_PublishModCullSummary();
    }
    else if (entry->vSlot >= 0 && entry->pSlot >= 0 && entry->wSlot >= 0)
    {
        entry->mode = IOS_MOD_CULL_V_P_W;
        ++g_iosModCalibratedCount;
        g_iosModRepMode = IOS_MOD_CULL_V_P_W;
        g_iosModRepVSlot = entry->vSlot;
        g_iosModRepPSlot = entry->pSlot;
        g_iosModRepVPSlot = -1;
        g_iosModRepWSlot = entry->wSlot;
        MarathonIOS_PublishModCullSummary();
    }
    else if (entry->drawsSeen >= 6u)
    {
        entry->mode = IOS_MOD_CULL_UNSUPPORTED;
        ++g_iosModUnsupportedCount;
        MarathonIOS_PublishModCullSummary();
    }
}

static inline uint64_t MarathonIOS_HashAabbKey(
    const GuestBuffer* vb, const GuestBuffer* ib, const GuestVertexDeclaration* decl,
    uint32_t vbOffset, uint32_t vbStride, uint32_t startIndex, uint32_t primCount, int32_t baseVertexIndex)
{
    uint64_t h = reinterpret_cast<uintptr_t>(vb) ^ (reinterpret_cast<uintptr_t>(ib) * 0x9E3779B97F4A7C15ULL);
    h ^= (reinterpret_cast<uintptr_t>(decl) * 0xBF58476D1CE4E5B9ULL);
    h ^= (static_cast<uint64_t>(vbOffset) << 32) ^ static_cast<uint64_t>(vbStride);
    h = (h ^ (h >> 30)) * 0xBF58476D1CE4E5B9ULL;
    h ^= (static_cast<uint64_t>(startIndex) << 32) ^ static_cast<uint64_t>(primCount);
    h ^= static_cast<uint64_t>(static_cast<uint32_t>(baseVertexIndex)) * 0x94D049BB133111EBULL;
    h = (h ^ (h >> 27)) * 0x94D049BB133111EBULL;
    h ^= (h >> 31);
    return h ? h : 1ULL;
}

static const IOSModAabbCacheEntry* MarathonIOS_GetOrBuildStaticAabb(
    const GuestBuffer* vb, const GuestBuffer* ib, const GuestVertexDeclaration* decl,
    uint32_t vbOffset, uint32_t vbStride, uint32_t startIndex, uint32_t primCount, int32_t baseVertexIndex,
    uint32_t vbGen, uint32_t ibGen)
{
    if (!vb || !ib || !decl || !vb->mappedMemory || !ib->mappedMemory || vbStride < 6u || primCount == 0u || primCount > 262144u)
        return nullptr;

    const uint64_t keyHash = MarathonIOS_HashAabbKey(vb, ib, decl, vbOffset, vbStride, startIndex, primCount, baseVertexIndex);
    const uint32_t mask = kIOSModAabbCacheCap - 1u;
    const uint32_t startSlot = static_cast<uint32_t>(keyHash) & mask;
    uint32_t targetSlot = startSlot;
    for (uint32_t probe = 0u; probe < 8u; ++probe)
    {
        const uint32_t idx = (startSlot + probe) & mask;
        auto& e = g_iosModAabbCache[idx];
        if (e.occupied && e.keyHash == keyHash &&
            e.vb == vb && e.ib == ib && e.decl == decl &&
            e.vbOffset == vbOffset && e.vbStride == vbStride &&
            e.startIndex == startIndex && e.primCount == primCount &&
            e.baseVertexIndex == baseVertexIndex)
        {
            if (e.vbGen == vbGen && e.ibGen == ibGen)
                return &e;
            targetSlot = idx;
            break;
        }
        if (!e.occupied)
        {
            targetSlot = idx;
            break;
        }
    }

    // Inspect vertex declaration: strictly exclude skinned meshes (BLENDINDICES / BLENDWEIGHT) and locate stream-0 POSITION
    if (!decl->vertexElements || decl->vertexElementCount == 0u || decl->vertexElementCount > 64u)
        return nullptr;
    int32_t posOffset = -1;
    uint32_t posType = 0u;
    for (uint32_t i = 0u; i < decl->vertexElementCount; ++i)
    {
        const auto& el = decl->vertexElements[i];
        const uint16_t stream = el.stream.get();
        const uint32_t elType = el.type.get();
        if (stream == 255u || elType == D3DDECLTYPE_UNUSED)
            break;
        if (el.usage == D3DDECLUSAGE_BLENDINDICES || el.usage == D3DDECLUSAGE_BLENDWEIGHT)
            return nullptr; // NEVER cull skinned characters/bones!
        if (stream == 0u && el.usage == D3DDECLUSAGE_POSITION && el.usageIndex == 0u && posOffset < 0)
        {
            if (elType == D3DDECLTYPE_FLOAT3 || elType == D3DDECLTYPE_FLOAT4 || elType == D3DDECLTYPE_FLOAT16_4)
            {
                posOffset = static_cast<int32_t>(el.offset.get());
                posType = elType;
            }
        }
    }
    if (posOffset < 0)
        return nullptr;

    const uint32_t posBytes = (posType == D3DDECLTYPE_FLOAT16_4) ? 8u : 12u;
    if (static_cast<uint32_t>(posOffset) + posBytes > vbStride)
        return nullptr;

    auto& dst = g_iosModAabbCache[targetSlot];
    const bool wasOccupied = (dst.occupied != 0u);
    dst.keyHash = keyHash;
    dst.vb = vb;
    dst.ib = ib;
    dst.decl = decl;
    dst.vbOffset = vbOffset;
    dst.vbStride = vbStride;
    dst.startIndex = startIndex;
    dst.primCount = primCount;
    dst.baseVertexIndex = baseVertexIndex;
    dst.vbGen = vbGen;
    dst.ibGen = ibGen;
    dst.occupied = 1u;
    dst.uncullable = 1u; // Fail-open until scan completes cleanly!
    if (!wasOccupied)
        ++g_iosModCachedMeshCount;

    const bool isIdx32 = (ib->guestFormat == D3DFMT_INDEX32);
    const uint64_t idxElemSize = isIdx32 ? 4ULL : 2ULL;
    const uint64_t ibEndByte = (static_cast<uint64_t>(startIndex) + static_cast<uint64_t>(primCount)) * idxElemSize;
    if (ibEndByte > static_cast<uint64_t>(ib->dataSize))
        return &dst;

    const uint8_t* ibPtr = static_cast<const uint8_t*>(ib->mappedMemory) + static_cast<uint64_t>(startIndex) * idxElemSize;
    const uint8_t* vbBase = static_cast<const uint8_t*>(vb->mappedMemory);
    const uint64_t vbSize = static_cast<uint64_t>(vb->dataSize);

    float minX = 1e30f, minY = 1e30f, minZ = 1e30f;
    float maxX = -1e30f, maxY = -1e30f, maxZ = -1e30f;
    uint32_t validVerts = 0u;

    for (uint32_t i = 0u; i < primCount; ++i)
    {
        const uint32_t rawIdx = isIdx32
            ? MarathonIOS_ReadBEU32(ibPtr + static_cast<size_t>(i) * 4u)
            : static_cast<uint32_t>(MarathonIOS_ReadBEU16(ibPtr + static_cast<size_t>(i) * 2u));
        // Ignore primitive restart sentinel (0xFFFF for INDEX16 / 0xFFFFFFFF for INDEX32)
        if ((!isIdx32 && rawIdx == 0xFFFFu) || (isIdx32 && rawIdx == 0xFFFFFFFFu))
            continue;
        const int64_t vIdx = static_cast<int64_t>(rawIdx) + static_cast<int64_t>(baseVertexIndex);
        if (vIdx < 0)
            return &dst;
        const uint64_t byteOff = static_cast<uint64_t>(vbOffset) + static_cast<uint64_t>(vIdx) * static_cast<uint64_t>(vbStride) + static_cast<uint64_t>(posOffset);
        if (byteOff + posBytes > vbSize)
            return &dst;

        float x = 0.0f, y = 0.0f, z = 0.0f;
        const uint8_t* vp = vbBase + byteOff;
        if (posType == D3DDECLTYPE_FLOAT16_4)
        {
            x = MarathonIOS_HalfToFloat(MarathonIOS_ReadBEU16(vp + 0u));
            y = MarathonIOS_HalfToFloat(MarathonIOS_ReadBEU16(vp + 2u));
            z = MarathonIOS_HalfToFloat(MarathonIOS_ReadBEU16(vp + 4u));
        }
        else
        {
            x = MarathonIOS_ReadBEFloat(vp + 0u);
            y = MarathonIOS_ReadBEFloat(vp + 4u);
            z = MarathonIOS_ReadBEFloat(vp + 8u);
        }
        if (!std::isfinite(x) || !std::isfinite(y) || !std::isfinite(z))
            return &dst;

        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (z < minZ) minZ = z;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        if (z > maxZ) maxZ = z;
        ++validVerts;
    }

    if (validVerts == 0u)
        return &dst;

    const float dx = (maxX - minX) * 0.5f;
    const float dy = (maxY - minY) * 0.5f;
    const float dz = (maxZ - minZ) * 0.5f;
    const float radiusSq = dx * dx + dy * dy + dz * dz;
    // Never cull skyboxes / massive stage envelopes (radius > 120,000 world units)
    if (!std::isfinite(radiusSq) || radiusSq > (120000.0f * 120000.0f))
        return &dst;

    dst.minX = minX; dst.minY = minY; dst.minZ = minZ;
    dst.maxX = maxX; dst.maxY = maxY; dst.maxZ = maxZ;
    dst.uncullable = 0u;
    return &dst;
}

static inline bool MarathonIOS_ShouldCullModMainDraw(const RenderCommands::DrawIndexedPrimitive& args, uint32_t& outDrawTris)
{
    outDrawTris = 0u;
    if (!MarathonIOS_IsModRuntimeActive())
        return false;

    // Strict Main 3D world pass filter (directly from current render target & depth stencil state, BEFORE FlushRenderStateForRenderThread!)
    auto renderTarget = g_pipelineState.colorWriteEnable ? g_renderTarget : nullptr;
    auto depthStencil = (g_pipelineState.zEnable || g_pipelineState.stencilEnable) ? g_depthStencil : nullptr;
    if (renderTarget == nullptr || depthStencil == nullptr || !g_pipelineState.zEnable)
        return false;
    if (!g_pendingResolves.empty() || g_pipelineState.enableConditionalSurvey)
        return false;
    const auto internalSize = RenderResolution::GetInternalSize();
    if (internalSize.Width >= 2 && internalSize.Height >= 2 &&
        renderTarget->width <= internalSize.Width / 2 &&
        renderTarget->height <= internalSize.Height / 2)
        return false; // Reflection pass -> never cull!
    if (g_viewport.width < 400.0f || g_viewport.height < 200.0f)
        return false; // Small viewport / UI -> never cull!

    const uint32_t drawTris = MarathonIOS_CalcD3DTris(args.primitiveType, args.primCount);
    outDrawTris = drawTris;
    if (!MarathonIOS_IsModFrustumCullEnabled())
        return false;
    if (args.primitiveType != D3DPT_TRIANGLELIST && args.primitiveType != D3DPT_TRIANGLESTRIP)
        return false;
    if (drawTris < 24u)
        return false;
    if (args.primCount > 262144u)
    {
        g_iosModBigTris += drawTris;
        return false;
    }
    if (!g_iosModFrameCam.valid)
        return false;

    const GuestShader* vs = g_pipelineState.vertexShader;
    const GuestVertexDeclaration* decl = g_pipelineState.vertexDeclaration;
    if (!vs || !decl || !g_iosModCurVB0 || !g_iosModCurIB)
    {
        g_iosModBigTris += drawTris;
        return false;
    }

    uint32_t vbGen = 0u, ibGen = 0u;
    if (MarathonIOS_ModCullIsBufferDynamic(g_iosModCurVB0, &vbGen) ||
        MarathonIOS_ModCullIsBufferDynamic(g_iosModCurIB, &ibGen))
    {
        g_iosModBigTris += drawTris;
        return false; // Dynamic VB/IB -> never cull!
    }

    IOSModShaderCalibEntry* calib = MarathonIOS_FindOrCreateShaderCalib(vs);
    if (!calib)
    {
        g_iosModBigTris += drawTris;
        return false;
    }
    if (calib->mode == IOS_MOD_CULL_CALIBRATING)
    {
        MarathonIOS_CalibrateShaderStep(calib);
        return false; // Never cull while calibrating!
    }
    if (calib->mode == IOS_MOD_CULL_UNSUPPORTED)
    {
        g_iosModBigTris += drawTris;
        return false;
    }

    // Build row-vector clip matrix M (clip = localPos_row * M) + per-draw runtime verification (strict fail-open!)
    float M[16];
    float tmpA[16], tmpB[16], wMat[16];
    bool hasWMat = false;
    if (calib->mode == IOS_MOD_CULL_WVP)
    {
        MarathonIOS_ReadVSConstMat4(static_cast<uint32_t>(calib->wvpSlot), tmpA);
        if (calib->wvpTransposed)
            MarathonIOS_MatTranspose(tmpA, M);
        else
            std::memcpy(M, tmpA, sizeof(M));
        if (!MarathonIOS_IsPerspectiveClipRow(M) || !MarathonIOS_SpotCheckWvpRow(M, g_iosModFrameCam.invVP, 0.05f))
        {
            g_iosModBigTris += drawTris;
            return false;
        }
    }
    else if (calib->mode == IOS_MOD_CULL_VP_W)
    {
        MarathonIOS_ReadVSConstMat4(static_cast<uint32_t>(calib->vpSlot), tmpA);
        const float* vpRef = calib->vpTransposed ? g_iosModFrameCam.VPT : g_iosModFrameCam.VP;
        if (!MarathonIOS_MatNearlyEqual(tmpA, vpRef, 0.03f))
        {
            g_iosModBigTris += drawTris;
            return false;
        }
        MarathonIOS_ReadVSConstMat4(static_cast<uint32_t>(calib->wSlot), tmpB);
        if (calib->wTransposed)
            MarathonIOS_MatTranspose(tmpB, wMat);
        else
            std::memcpy(wMat, tmpB, sizeof(wMat));
        if (!MarathonIOS_IsAffineRow(wMat, 0.03f))
        {
            g_iosModBigTris += drawTris;
            return false;
        }
        hasWMat = true;
        MarathonIOS_MatMul(wMat, g_iosModFrameCam.VP, M);
        if (!MarathonIOS_IsPerspectiveClipRow(M))
        {
            g_iosModBigTris += drawTris;
            return false;
        }
    }
    else if (calib->mode == IOS_MOD_CULL_V_P_W)
    {
        MarathonIOS_ReadVSConstMat4(static_cast<uint32_t>(calib->vSlot), tmpA);
        const float* vRef = calib->vTransposed ? g_iosModFrameCam.VT : g_iosModFrameCam.V;
        if (!MarathonIOS_MatNearlyEqual(tmpA, vRef, 0.03f))
        {
            g_iosModBigTris += drawTris;
            return false;
        }
        MarathonIOS_ReadVSConstMat4(static_cast<uint32_t>(calib->pSlot), tmpA);
        const float* pRef = calib->pTransposed ? g_iosModFrameCam.PT : g_iosModFrameCam.P;
        if (!MarathonIOS_MatNearlyEqual(tmpA, pRef, 0.03f))
        {
            g_iosModBigTris += drawTris;
            return false;
        }
        MarathonIOS_ReadVSConstMat4(static_cast<uint32_t>(calib->wSlot), tmpB);
        if (calib->wTransposed)
            MarathonIOS_MatTranspose(tmpB, wMat);
        else
            std::memcpy(wMat, tmpB, sizeof(wMat));
        if (!MarathonIOS_IsAffineRow(wMat, 0.03f))
        {
            g_iosModBigTris += drawTris;
            return false;
        }
        hasWMat = true;
        MarathonIOS_MatMul(wMat, g_iosModFrameCam.VP, M);
        if (!MarathonIOS_IsPerspectiveClipRow(M))
        {
            g_iosModBigTris += drawTris;
            return false;
        }
    }
    else
    {
        g_iosModBigTris += drawTris;
        return false;
    }

    const IOSModAabbCacheEntry* aabb = MarathonIOS_GetOrBuildStaticAabb(
        g_iosModCurVB0, g_iosModCurIB, decl,
        g_iosModCurVB0Offset, g_iosModCurVB0Stride,
        args.startIndex, args.primCount, args.baseVertexIndex,
        vbGen, ibGen);
    if (!aabb || aabb->uncullable)
    {
        g_iosModBigTris += drawTris;
        return false;
    }

    // Build 2: Tighter IB-derived AABB padding (+8% + 150.0 world units — still strictly anti-pop-in)
    const float cx0 = (aabb->minX + aabb->maxX) * 0.5f;
    const float cy0 = (aabb->minY + aabb->maxY) * 0.5f;
    const float cz0 = (aabb->minZ + aabb->maxZ) * 0.5f;
    float padX = 150.0f, padY = 150.0f, padZ = 150.0f;
    if (hasWMat)
    {
        const float sx = std::sqrt(wMat[0] * wMat[0] + wMat[1] * wMat[1] + wMat[2] * wMat[2]);
        const float sy = std::sqrt(wMat[4] * wMat[4] + wMat[5] * wMat[5] + wMat[6] * wMat[6]);
        const float sz = std::sqrt(wMat[8] * wMat[8] + wMat[9] * wMat[9] + wMat[10] * wMat[10]);
        padX = 150.0f / std::clamp(sx, 0.1f, 10.0f);
        padY = 150.0f / std::clamp(sy, 0.1f, 10.0f);
        padZ = 150.0f / std::clamp(sz, 0.1f, 10.0f);
    }
    const float ex = (aabb->maxX - aabb->minX) * 0.54f + padX;
    const float ey = (aabb->maxY - aabb->minY) * 0.54f + padY;
    const float ez = (aabb->maxZ - aabb->minZ) * 0.54f + padZ;

    const float xs[2] = { cx0 - ex, cx0 + ex };
    const float ys[2] = { cy0 - ey, cy0 + ey };
    const float zs[2] = { cz0 - ez, cz0 + ez };

    // 6-plane clip-space frustum + behind-camera + farCap distance test across all 8 corners
    const bool useFarCap = g_iosModFrameCam.wIsWorldUnits && (g_iosModFrameCam.farCap > 0.0f);
    const float farLimit = g_iosModFrameCam.farCap + 150.0f;
    uint32_t outMask = 0xFFu; // bits: 0=left, 1=right, 2=bottom, 3=top, 4=near, 5=far, 6=behind, 7=farCap

    for (int ix = 0; ix < 2; ++ix)
    {
        const float px = xs[ix];
        for (int iy = 0; iy < 2; ++iy)
        {
            const float py = ys[iy];
            for (int iz = 0; iz < 2; ++iz)
            {
                const float pz = zs[iz];
                const float cx = px * M[0] + py * M[4] + pz * M[8] + M[12];
                const float cy = px * M[1] + py * M[5] + pz * M[9] + M[13];
                const float cz = px * M[2] + py * M[6] + pz * M[10] + M[14];
                const float cw = px * M[3] + py * M[7] + pz * M[11] + M[15];
                if (!std::isfinite(cx) || !std::isfinite(cy) || !std::isfinite(cz) || !std::isfinite(cw))
                    return false;

                uint32_t cornerOut = 0u;
                if (cx < -cw) cornerOut |= (1u << 0);
                if (cx > cw)  cornerOut |= (1u << 1);
                if (cy < -cw) cornerOut |= (1u << 2);
                if (cy > cw)  cornerOut |= (1u << 3);
                if (cz < 0.0f) cornerOut |= (1u << 4);
                if (cz > cw)   cornerOut |= (1u << 5);
                if (cw <= 0.0f) cornerOut |= (1u << 6);
                if (useFarCap && cw > farLimit) cornerOut |= (1u << 7);

                outMask &= cornerOut;
                if (outMask == 0u)
                    return false; // At least one corner is inside/straddling every plane -> keep!
            }
        }
    }

    return (outMask != 0u);
}

static inline void MarathonIOS_ByteSwapCopy32(uint8_t* dst8, const uint8_t* src8, size_t size)
{
    size_t i = 0;
#if defined(__aarch64__)
    for (; i + 64 <= size; i += 64)
    {
        vst1q_u8(dst8 + i +  0, vrev32q_u8(vld1q_u8(src8 + i +  0)));
        vst1q_u8(dst8 + i + 16, vrev32q_u8(vld1q_u8(src8 + i + 16)));
        vst1q_u8(dst8 + i + 32, vrev32q_u8(vld1q_u8(src8 + i + 32)));
        vst1q_u8(dst8 + i + 48, vrev32q_u8(vld1q_u8(src8 + i + 48)));
    }
    for (; i + 16 <= size; i += 16)
    {
        vst1q_u8(dst8 + i, vrev32q_u8(vld1q_u8(src8 + i)));
    }
#endif
    for (; i + 4 <= size; i += 4)
    {
        uint32_t v;
        std::memcpy(&v, src8 + i, 4);
        v = __builtin_bswap32(v);
        std::memcpy(dst8 + i, &v, 4);
    }
}

static inline UploadAllocation MarathonIOS_UploadCachedConstants(
    MarathonIOSConstCacheEntry* cache,
    const void* data,
    uint32_t size,
    uint32_t alignment)
{
    const uint64_t hash = XXH3_64bits(data, size);
    const size_t base = (static_cast<size_t>(hash) & (kMarathonIOSConstCacheSets - 1)) * 2;
    const uint32_t gen = g_iosConstCacheGen;
    for (size_t w = 0; w < 2; ++w)
    {
        auto& e = cache[base + w];
        if (e.gen == gen && e.hash == hash && e.memory != nullptr && std::memcmp(e.memory, data, size) == 0)
        {
            ++g_iosConstCacheHits;
            return { e.buffer, e.offset, e.memory, e.deviceAddress };
        }
    }
    ++g_iosConstCacheMisses;
    g_iosConstUploadBytes += (size + alignment - 1) & ~(alignment - 1);
    auto alloc = g_uploadAllocators[g_frame].allocate<false>(static_cast<const uint8_t*>(data), size, alignment);
    const size_t victim = (cache[base].gen != gen) ? 0u : ((cache[base + 1].gen != gen) ? 1u : (static_cast<size_t>(hash >> 16) & 1u));
    auto& dst = cache[base + victim];
    dst.hash = hash;
    dst.buffer = alloc.buffer;
    dst.offset = alloc.offset;
    dst.memory = alloc.memory;
    dst.deviceAddress = alloc.deviceAddress;
    dst.gen = gen;
    return alloc;
}

static inline UploadAllocation MarathonIOS_UploadCachedConstantsMod(
    std::vector<MarathonIOSConstCacheEntry>& modCache,
    const void* data,
    uint32_t fullSize,
    uint32_t alignment,
    bool allowBypass)
{
    // Step D3: Keep PS and Shared constant caches ALWAYS active (high material/boolean reuse saves ~1.0-1.5MB/frame DRAM traffic!).
    // Only allow adaptive hashing bypass on the per-draw VS pool under extreme draw volume (>= 6000 VS ops/frame) with < 15% hit rate.
    if (allowBypass && g_iosModConstCacheBypass)
    {
        ++g_iosModVsConstMisses;
        ++g_iosConstCacheMisses;
        g_iosConstUploadBytes += (fullSize + alignment - 1) & ~(alignment - 1);
        return g_uploadAllocators[g_frame].allocate<false>(static_cast<const uint8_t*>(data), fullSize, alignment);
    }
    if (modCache.empty())
    {
        modCache.resize(kMarathonIOSModConstCacheSets * kMarathonIOSModConstCacheWays);
    }
    const uint64_t hash = XXH3_64bits(data, fullSize);
    const size_t base = (static_cast<size_t>(hash) & (kMarathonIOSModConstCacheSets - 1)) * kMarathonIOSModConstCacheWays;
    const uint32_t gen = g_iosConstCacheGen;
    size_t freeSlot = kMarathonIOSModConstCacheWays;
    for (size_t w = 0; w < kMarathonIOSModConstCacheWays; ++w)
    {
        auto& e = modCache[base + w];
        if (e.gen == gen)
        {
            if (e.hash == hash && e.memory != nullptr && std::memcmp(e.memory, data, fullSize) == 0)
            {
                if (allowBypass)
                    ++g_iosModVsConstHits;
                ++g_iosConstCacheHits;
                return { e.buffer, e.offset, e.memory, e.deviceAddress };
            }
        }
        else if (freeSlot == kMarathonIOSModConstCacheWays)
        {
            freeSlot = w;
        }
    }
    if (allowBypass)
        ++g_iosModVsConstMisses;
    ++g_iosConstCacheMisses;
    g_iosConstUploadBytes += (fullSize + alignment - 1) & ~(alignment - 1);
    auto alloc = g_uploadAllocators[g_frame].allocate<false>(static_cast<const uint8_t*>(data), fullSize, alignment);
    const size_t victim = (freeSlot < kMarathonIOSModConstCacheWays)
        ? freeSlot
        : ((static_cast<size_t>(hash >> 16) + gen) & (kMarathonIOSModConstCacheWays - 1u));
    auto& dst = modCache[base + victim];
    dst.hash = hash;
    dst.buffer = alloc.buffer;
    dst.offset = alloc.offset;
    dst.memory = alloc.memory;
    dst.deviceAddress = alloc.deviceAddress;
    dst.gen = gen;
    return alloc;
}
#endif

static void BeginCommandList()
{
#if defined(MARATHON_IOS_PORT)
    {
        // Safe deferred UI overlay release: g_commandFences[g_frame] has already completed before BeginCommandList().
        const uint32_t retireSlot = g_frame & 3u;
        g_iosRetiredUiFramebuffers[retireSlot].clear();
        g_iosRetiredUiTextures[retireSlot].clear();
    }
    if (g_iosConstCacheHits + g_iosConstCacheMisses > 0)
    {
        MarathonIOS_PerfRecordConstCacheStats(g_iosConstCacheHits, g_iosConstCacheMisses, static_cast<uint32_t>((g_iosConstUploadBytes + 1023ULL) >> 10));
    }
    if (MarathonIOS_IsModRuntimeActive())
    {
        const uint32_t totalVsOps = g_iosModVsConstHits + g_iosModVsConstMisses;
        if (g_iosModConstCacheBypass)
        {
            if (g_iosModConstCacheProbeCountdown > 0u)
            {
                --g_iosModConstCacheProbeCountdown;
            }
            if (g_iosModConstCacheProbeCountdown == 0u || totalVsOps < 6000u)
            {
                // Re-probe 1 full frame every 120 frames (or immediately once draw volume drops below 6000 VS ops/frame)
                g_iosModConstCacheBypass = false;
                g_iosModConstCacheProbeCountdown = 0u;
            }
        }
        else if (totalVsOps >= 6000u)
        {
            const uint32_t vsHitPct = static_cast<uint32_t>((static_cast<uint64_t>(g_iosModVsConstHits) * 100ULL) / totalVsOps);
            if (vsHitPct < 15u)
            {
                g_iosModConstCacheBypass = true;
                g_iosModConstCacheProbeCountdown = 120u;
            }
        }
        // Step J (Mod-only): Flush previous frame's Main cull metrics, check stage epoch reset, prepare frame Main camera
        if (g_iosModCullDraws > 0u || g_iosModCullTris > 0u || g_iosModKeptTris > 0u)
        {
            MarathonIOS_PerfRecordModMainCull(g_iosModCullDraws, g_iosModCullTris, g_iosModKeptTris);
        }
        g_iosModLastBigTris = g_iosModBigTris;
        g_iosModBigTris = 0u;
        g_iosModCullDraws = 0u;
        g_iosModCullTris = 0u;
        g_iosModKeptTris = 0u;
        const uint32_t epoch = MarathonIOS_GetModCullStageEpoch();
        if (epoch != g_iosModCullStageEpoch)
        {
            g_iosModCullStageEpoch = epoch;
            MarathonIOS_ResetModCullCaches();
        }
        if ((++g_iosModCullStatusFrameCounter % 60u) == 0u)
        {
            MarathonIOS_PublishModCullSummary();
        }
        MarathonIOS_PrepareModFrameCamera();
    }
    else
    {
        g_iosModConstCacheBypass = false;
        g_iosModConstCacheProbeCountdown = 0u;
    }
    g_iosModVsConstHits = 0u;
    g_iosModVsConstMisses = 0u;
    g_iosConstCacheHits = 0;
    g_iosConstCacheMisses = 0;
    g_iosConstUploadBytes = 0;
    ++g_iosConstCacheGen;
    if (g_iosConstCacheGen == 0)
    {
        std::memset(g_iosConstCacheVS, 0, sizeof(g_iosConstCacheVS));
        std::memset(g_iosConstCachePS, 0, sizeof(g_iosConstCachePS));
        std::memset(g_iosConstCacheShared, 0, sizeof(g_iosConstCacheShared));
        if (!g_iosModConstCacheVS.empty())
            std::memset(g_iosModConstCacheVS.data(), 0, g_iosModConstCacheVS.size() * sizeof(MarathonIOSConstCacheEntry));
        if (!g_iosModConstCachePS.empty())
            std::memset(g_iosModConstCachePS.data(), 0, g_iosModConstCachePS.size() * sizeof(MarathonIOSConstCacheEntry));
        if (!g_iosModConstCacheShared.empty())
            std::memset(g_iosModConstCacheShared.data(), 0, g_iosModConstCacheShared.size() * sizeof(MarathonIOSConstCacheEntry));
        g_iosConstCacheGen = 1;
    }
    g_iosModLastPassKind = 4u;
    g_iosModLastShadowDepth = nullptr;
    g_iosUiOverlayHasContent = false;
    g_iosFrameDepthTexture = nullptr;
    g_iosFrameSawTopHalf = false;
    g_iosFrameSawBottomHalf = false;
    g_iosFrameSawLeftHalf = false;
    g_iosFrameSawRightHalf = false;
#endif
    g_renderTarget = g_backBuffer;
    g_depthStencil = nullptr;
    g_framebuffer = nullptr;'''
        assert old_begin_cl in vsrc, "Failed to locate BeginCommandList() in gpu/video.cpp"
        vsrc = vsrc.replace(old_begin_cl, new_begin_cl, 1)

        old_intermed_alloc = '''            g_intermediaryBackBufferTextureWidth = width;
            g_intermediaryBackBufferTextureHeight = height;

            g_backBuffer->framebuffers.clear();
            PurgeSurfaceVariantFramebuffers();'''
        new_intermed_alloc = '''            g_intermediaryBackBufferTextureWidth = width;
            g_intermediaryBackBufferTextureHeight = height;
#if defined(MARATHON_IOS_PORT)
            if (MarathonIOS_NeedsSeparateUiOverlay())
            {
                if (width > 0 && height > 0 && (g_iosUiOverlayWidth != width || g_iosUiOverlayHeight != height || !g_iosUiOverlayTexture))
                {
                    MarathonIOS_RetireUiOverlay();
                    g_iosUiOverlayTexture = g_device->createTexture(RenderTextureDesc::Texture2D(width, height, 1, BACKBUFFER_FORMAT, RenderTextureFlag::RENDER_TARGET));
                    if (g_iosUiOverlayTexture)
                    {
                        const RenderTexture* uiAtt = g_iosUiOverlayTexture.get();
                        RenderFramebufferDesc uiFbDesc{};
                        uiFbDesc.colorAttachments = &uiAtt;
                        uiFbDesc.colorAttachmentsCount = 1;
                        g_iosUiOverlayFramebuffer = g_device->createFramebuffer(uiFbDesc);
                        g_iosUiOverlayWidth = width;
                        g_iosUiOverlayHeight = height;
                    }
                }
            }
            else if (g_iosUiOverlayTexture || g_iosUiOverlayFramebuffer)
            {
                // Retire old UI overlay safely until GPU finishes previous frame (zero mid-flight use-after-free on mode switches!)
                MarathonIOS_RetireUiOverlay();
                g_iosUiOverlayWidth = 0;
                g_iosUiOverlayHeight = 0;
            }
            g_iosFrameDepthTexture = nullptr;
#endif

            g_backBuffer->framebuffers.clear();
            PurgeSurfaceVariantFramebuffers();'''
        assert old_intermed_alloc in vsrc, "Failed to locate intermediary backbuffer resize in gpu/video.cpp"
        vsrc = vsrc.replace(old_intermed_alloc, new_intermed_alloc, 1)

        old_set_fb = '''static void SetFramebuffer(GuestSurface* renderTarget, GuestSurface* depthStencil, bool settingForClear)
{
    if (settingForClear || g_dirtyStates.renderTargetAndDepthStencil)'''
        new_set_fb = '''static void SetFramebuffer(GuestSurface* renderTarget, GuestSurface* depthStencil, bool settingForClear)
{
#if defined(MARATHON_IOS_PORT)
    if (depthStencil != nullptr && depthStencil->texture != nullptr && depthStencil->width >= 256 && depthStencil->height >= 144)
    {
        g_iosFrameDepthTexture = depthStencil->texture;
    }
    if (MarathonIOS_IsModRuntimeActive())
    {
        const auto internalSize = RenderResolution::GetInternalSize();
        uint32_t passKind = 4u;
        if (renderTarget != nullptr && depthStencil != nullptr)
        {
            if (internalSize.Width >= 2 && internalSize.Height >= 2 &&
                renderTarget->width <= internalSize.Width / 2 &&
                renderTarget->height <= internalSize.Height / 2)
            {
                passKind = 3u; // Reflection
            }
            else
            {
                passKind = 0u; // Main
            }
        }
        else if (renderTarget == nullptr && depthStencil != nullptr)
        {
            if (depthStencil->width == depthStencil->height &&
                depthStencil->width >= 256 &&
                depthStencil->width != internalSize.Width)
            {
                passKind = 2u; // ShadowDepth
            }
            else
            {
                passKind = 1u; // ZPrepass
            }
        }
        else
        {
            passKind = 4u; // PostOrUI
        }
        plume::setIOSModActivePassKind(passKind);
        const bool isNewShadowPass = (passKind == 2u) &&
            (settingForClear || g_iosModLastPassKind != 2u || depthStencil != g_iosModLastShadowDepth);
        plume::setIOSModShadowCascadeState(passKind, isNewShadowPass);
        g_iosModLastPassKind = passKind;
        if (passKind == 2u)
        {
            g_iosModLastShadowDepth = depthStencil;
        }
    }
#endif
    if (settingForClear || g_dirtyStates.renderTargetAndDepthStencil)'''
        assert old_set_fb in vsrc, "Failed to locate SetFramebuffer in gpu/video.cpp"
        vsrc = vsrc.replace(old_set_fb, new_set_fb, 1)

        old_draw_imgui_cmd = '''static void ProcRenderCommand(const RenderCommands::DrawImGui& args)
{
    // Make sure the backbuffer is the current target.
    AddBarrier(g_backBuffer, RenderTextureLayout::COLOR_WRITE);
    FlushBarriers();
    SetFramebuffer(g_backBuffer, nullptr, false);'''
        new_draw_imgui_cmd = '''static void ProcRenderCommand(const RenderCommands::DrawImGui& args)
{
#if defined(MARATHON_IOS_PORT)
    // Clean UI/HUD separation ONLY when MTLFXTemporalScaler or 2x FrameGen is active (prevents HUD warping/ghosting).
    // When FG=Off & Temporal=Off (Spatial/Native on all 60Hz devices), draw ImGui directly onto g_backBuffer:
    // eliminates 1 full-screen render pass + ~24 MB/frame DRAM bandwidth (clear + write + composite sample)!
    const bool iosWantSeparateUi =
        MarathonIOS_NeedsSeparateUiOverlay() &&
        g_backBuffer != nullptr &&
        g_backBuffer->texture == g_intermediaryBackBufferTexture.get();
    if (iosWantSeparateUi && (!g_iosUiOverlayTexture || !g_iosUiOverlayFramebuffer ||
                              g_iosUiOverlayWidth != g_intermediaryBackBufferTextureWidth ||
                              g_iosUiOverlayHeight != g_intermediaryBackBufferTextureHeight) &&
        g_intermediaryBackBufferTextureWidth > 0 && g_intermediaryBackBufferTextureHeight > 0)
    {
        MarathonIOS_RetireUiOverlay();
        g_iosUiOverlayTexture = g_device->createTexture(RenderTextureDesc::Texture2D(
            g_intermediaryBackBufferTextureWidth, g_intermediaryBackBufferTextureHeight, 1, BACKBUFFER_FORMAT, RenderTextureFlag::RENDER_TARGET));
        if (g_iosUiOverlayTexture)
        {
            const RenderTexture* uiAtt = g_iosUiOverlayTexture.get();
            RenderFramebufferDesc uiFbDesc{};
            uiFbDesc.colorAttachments = &uiAtt;
            uiFbDesc.colorAttachmentsCount = 1;
            g_iosUiOverlayFramebuffer = g_device->createFramebuffer(uiFbDesc);
            g_iosUiOverlayWidth = g_intermediaryBackBufferTextureWidth;
            g_iosUiOverlayHeight = g_intermediaryBackBufferTextureHeight;
        }
    }
    const bool iosSeparateUi =
        iosWantSeparateUi &&
        g_iosUiOverlayTexture != nullptr &&
        g_iosUiOverlayFramebuffer != nullptr;
    if (iosSeparateUi)
    {
        if (MarathonIOS_IsModRuntimeActive())
        {
            plume::setIOSModActivePassKind(4u);
        }
        auto& uiCmd = g_commandLists[g_frame];
        uiCmd->barriers(RenderBarrierStage::GRAPHICS, RenderTextureBarrier(g_iosUiOverlayTexture.get(), RenderTextureLayout::COLOR_WRITE));
        uiCmd->setFramebuffer(g_iosUiOverlayFramebuffer.get());
        uiCmd->clearColor(0, RenderColor(0.0f, 0.0f, 0.0f, 0.0f));
        g_framebuffer = g_iosUiOverlayFramebuffer.get();
        g_dirtyStates.renderTargetAndDepthStencil = true;
        g_iosUiOverlayHasContent = true;
    }
    else
#endif
    {
        // Make sure the backbuffer is the current target.
        AddBarrier(g_backBuffer, RenderTextureLayout::COLOR_WRITE);
        FlushBarriers();
        SetFramebuffer(g_backBuffer, nullptr, false);
    }'''
        assert old_draw_imgui_cmd in vsrc, "Failed to locate ProcRenderCommand(DrawImGui) in gpu/video.cpp"
        vsrc = vsrc.replace(old_draw_imgui_cmd, new_draw_imgui_cmd, 1)

        old_exec_gamma = '''            auto &commandList = g_commandLists[g_frame];
            commandList->barriers(RenderBarrierStage::GRAPHICS, srcBarriers, std::size(srcBarriers));
            commandList->setGraphicsPipelineLayout(g_pipelineLayout.get());
            commandList->setPipeline(g_gammaCorrectionPipeline.get());
            commandList->setGraphicsDescriptorSet(g_textureDescriptorSet.get(), 0);
            SetRootDescriptor(g_uploadAllocators[g_frame].allocate<false>(&constants, sizeof(constants), 0x100), 2);
            commandList->setFramebuffer(framebuffer.get());
            commandList->setViewports(RenderViewport(0.0f, 0.0f, g_swapChain->getWidth(), g_swapChain->getHeight()));
            commandList->setScissors(RenderRect(0, 0, g_swapChain->getWidth(), g_swapChain->getHeight()));
            commandList->drawInstanced(3, 1, 0, 0);
            commandList->barriers(RenderBarrierStage::GRAPHICS, RenderTextureBarrier(swapChainTexture, RenderTextureLayout::PRESENT));'''
        new_exec_gamma = '''            auto &commandList = g_commandLists[g_frame];
            bool iosMetalFXEncoded = false;
            bool iosHasDrawable = true;
#if defined(MARATHON_IOS_PORT)
            {
                // Per-frame 2P split-screen detector with 8-frame hysteresis (instantly cleared on pause/loading/options)
                int rawSplit = MARATHON_P2_SPLIT_NONE;
                if (g_iosFrameSawTopHalf && g_iosFrameSawBottomHalf)
                    rawSplit = MARATHON_P2_SPLIT_HORIZONTAL;
                else if (g_iosFrameSawLeftHalf && g_iosFrameSawRightHalf)
                    rawSplit = MARATHON_P2_SPLIT_VERTICAL;

                int effectiveSplit = MARATHON_P2_SPLIT_NONE;
                if (App::s_isLoading || App::s_isPaused || OptionsMenu::s_isVisible)
                {
                    g_iosLastSplitLayout = MARATHON_P2_SPLIT_NONE;
                    g_iosSplitGraceFrames = 0;
                    effectiveSplit = MARATHON_P2_SPLIT_NONE;
                }
                else if (rawSplit != MARATHON_P2_SPLIT_NONE)
                {
                    g_iosLastSplitLayout = rawSplit;
                    g_iosSplitGraceFrames = 8;
                    effectiveSplit = rawSplit;
                }
                else if (g_iosSplitGraceFrames > 0)
                {
                    --g_iosSplitGraceFrames;
                    effectiveSplit = g_iosLastSplitLayout;
                }
                else
                {
                    g_iosLastSplitLayout = MARATHON_P2_SPLIT_NONE;
                    effectiveSplit = MARATHON_P2_SPLIT_NONE;
                }
                MarathonIOS_P2SetDetectedSplitLayout(effectiveSplit);
            }
            const int activeP2Split = MarathonIOS_P2GetActiveSplitLayout();
            void* iosDrawableTex = (g_backend == Backend::METAL)
                ? plume::getIOSMetalDrawableTexturePtr(g_swapChain.get(), g_backBufferIndex)
                : nullptr;
            iosHasDrawable = (g_backend != Backend::METAL) || (iosDrawableTex != nullptr);
            const bool iosReactiveDirectGammaBlit =
                iosHasDrawable &&
                MarathonIOS_IsModRuntimeActive() &&
                MarathonIOS_IsReactiveNativeActive() &&
                (activeP2Split == MARATHON_P2_SPLIT_NONE) &&
                !g_iosUiOverlayHasContent;
            if (iosReactiveDirectGammaBlit)
            {
                MarathonIOS_NotifyReactiveDirectBlit(App::s_isLoading);
            }
            if (!iosReactiveDirectGammaBlit && g_backend == Backend::METAL && (MarathonIOS_IsMetalFXActive() || !iosHasDrawable))
            {
                commandList->barriers(RenderBarrierStage::GRAPHICS, srcBarriers, std::size(srcBarriers));
                if (g_iosUiOverlayHasContent && g_iosUiOverlayTexture != nullptr)
                {
                    commandList->barriers(RenderBarrierStage::GRAPHICS, RenderTextureBarrier(g_iosUiOverlayTexture.get(), RenderTextureLayout::SHADER_READ));
                }
                RenderTexture* depthTex = g_iosFrameDepthTexture ? g_iosFrameDepthTexture : (g_depthStencil ? g_depthStencil->texture : nullptr);
                if (depthTex != nullptr)
                {
                    commandList->barriers(RenderBarrierStage::GRAPHICS, RenderTextureBarrier(depthTex, RenderTextureLayout::SHADER_READ));
                }
                plume::flushIOSMetalCommandListEncoders(commandList.get());

                const auto internalSize = RenderResolution::GetInternalSize();
                MarathonIOSMetalFXFrameInput mfxIn{};
                mfxIn.commandQueueMtl = plume::getIOSMetalCommandQueuePtr(g_queue.get());
                mfxIn.metalLayerPtr = plume::getIOSMetalLayerPtr(g_swapChain.get());
                mfxIn.commandBufferMtl = plume::getIOSMetalCommandBufferPtr(commandList.get());
                mfxIn.sceneColorTexMtl = plume::getIOSMetalTexturePtr(g_intermediaryBackBufferTexture.get());
                mfxIn.depthTexMtl = depthTex ? plume::getIOSMetalTexturePtr(depthTex) : nullptr;
                mfxIn.uiOverlayTexMtl = (g_iosUiOverlayHasContent && g_iosUiOverlayTexture) ? plume::getIOSMetalTexturePtr(g_iosUiOverlayTexture.get()) : nullptr;
                mfxIn.drawableTexMtl = iosDrawableTex;
                mfxIn.internalWidth = internalSize.Width;
                mfxIn.internalHeight = internalSize.Height;
                mfxIn.outputWidth = g_swapChain->getWidth();
                mfxIn.outputHeight = g_swapChain->getHeight();
                mfxIn.viewportOffsetX = constants.viewportOffsetX;
                mfxIn.viewportOffsetY = constants.viewportOffsetY;
                mfxIn.viewportWidth = static_cast<uint32_t>(constants.viewportWidth);
                mfxIn.viewportHeight = static_cast<uint32_t>(constants.viewportHeight);
                mfxIn.gamma = constants.gamma;
                mfxIn.deltaTimeSec = static_cast<float>(App::s_deltaTime > 0.0001 ? App::s_deltaTime : (1.0 / 60.0));
                mfxIn.isLoading = App::s_isLoading;
                mfxIn.hasValidCameraMatrices = false;
                mfxIn.cameraJitterApplied = false;
                mfxIn.jitterOffsetX = 0.0f;
                mfxIn.jitterOffsetY = 0.0f;
                if (activeP2Split == MARATHON_P2_SPLIT_HORIZONTAL)
                {
                    // Dedicated 2P Host: Player 1 full-screen (Top half of split-screen)
                    mfxIn.sceneCropX = 0.0f;
                    mfxIn.sceneCropY = 0.0f;
                    mfxIn.sceneCropW = 1.0f;
                    mfxIn.sceneCropH = 0.5f;
                }
                else if (activeP2Split == MARATHON_P2_SPLIT_VERTICAL)
                {
                    // Dedicated 2P Host: Player 1 full-screen (Left half of split-screen)
                    mfxIn.sceneCropX = 0.0f;
                    mfxIn.sceneCropY = 0.0f;
                    mfxIn.sceneCropW = 0.5f;
                    mfxIn.sceneCropH = 1.0f;
                }
                else
                {
                    mfxIn.sceneCropX = 0.0f;
                    mfxIn.sceneCropY = 0.0f;
                    mfxIn.sceneCropW = 1.0f;
                    mfxIn.sceneCropH = 1.0f;
                }

                const auto tEnc0 = std::chrono::steady_clock::now();
                iosMetalFXEncoded = MarathonIOS_MetalFXEncodeFrame(&mfxIn);
                if (!MarathonIOS_IsModRuntimeActive())
                {
                    const uint64_t encUs = static_cast<uint64_t>(
                        std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - tEnc0).count());
                    g_iosPerfLastEncodeUs.store(encUs, std::memory_order_relaxed);
                }
            }
#endif
            if (!iosMetalFXEncoded && iosHasDrawable)
            {
#if defined(MARATHON_IOS_PORT)
                if (MarathonIOS_IsModRuntimeActive())
                {
                    plume::setIOSModActivePassKind(4u);
                }
#endif
                commandList->barriers(RenderBarrierStage::GRAPHICS, srcBarriers, std::size(srcBarriers));
                commandList->setGraphicsPipelineLayout(g_pipelineLayout.get());
                commandList->setPipeline(g_gammaCorrectionPipeline.get());
                commandList->setGraphicsDescriptorSet(g_textureDescriptorSet.get(), 0);
                SetRootDescriptor(g_uploadAllocators[g_frame].allocate<false>(&constants, sizeof(constants), 0x100), 2);
                commandList->setFramebuffer(framebuffer.get());
                commandList->setViewports(RenderViewport(0.0f, 0.0f, g_swapChain->getWidth(), g_swapChain->getHeight()));
                commandList->setScissors(RenderRect(0, 0, g_swapChain->getWidth(), g_swapChain->getHeight()));
                commandList->drawInstanced(3, 1, 0, 0);
            }
#if defined(MARATHON_IOS_PORT)
            if (g_backend == Backend::METAL && MarathonIOS_P2NeedsVideoCapture() && g_intermediaryBackBufferTexture != nullptr)
            {
                plume::flushIOSMetalCommandListEncoders(commandList.get());
                MarathonIOS_P2CaptureMetalFrame(
                    plume::getIOSMetalCommandBufferPtr(commandList.get()),
                    plume::getIOSMetalTexturePtr(g_intermediaryBackBufferTexture.get()),
                    (g_iosUiOverlayHasContent && g_iosUiOverlayTexture) ? plume::getIOSMetalTexturePtr(g_iosUiOverlayTexture.get()) : nullptr,
                    constants.gamma);
            }
#endif
            commandList->barriers(RenderBarrierStage::GRAPHICS, RenderTextureBarrier(swapChainTexture, RenderTextureLayout::PRESENT));'''
        assert old_exec_gamma in vsrc, "Failed to locate gamma correction blit in ProcRenderCommand(ExecuteCommandList)"
        vsrc = vsrc.replace(old_exec_gamma, new_exec_gamma, 1)

        # Zero-busy-spin iOS FPS limiter synced with Thermal Guardian & ProMotion 120Hz hardware VBlank (skipped when FrameGen paced above)
        old_fps_wait = '''    if (Config::FPS >= FPS_MIN && Config::FPS < FPS_MAX)
    {
        using namespace std::chrono_literals;

        static std::chrono::steady_clock::time_point s_next;

        auto now = std::chrono::steady_clock::now();

        if (now < s_next)
        {
            std::this_thread::sleep_for(std::chrono::floor<std::chrono::milliseconds>(s_next - now - 2ms));

            while ((now = std::chrono::steady_clock::now()) < s_next)
                std::this_thread::yield();
        }
        else
        {
            s_next = now;
        }

        s_next += 1000000000ns / Config::FPS;
    }'''
        new_fps_wait = '''#if !defined(MARATHON_IOS_PORT)
    if (Config::FPS >= FPS_MIN && Config::FPS < FPS_MAX)
    {
        using namespace std::chrono_literals;

        static std::chrono::steady_clock::time_point s_next;

        auto now = std::chrono::steady_clock::now();

        if (now < s_next)
        {
            std::this_thread::sleep_for(std::chrono::floor<std::chrono::milliseconds>(s_next - now - 2ms));

            while ((now = std::chrono::steady_clock::now()) < s_next)
                std::this_thread::yield();
        }
        else
        {
            s_next = now;
        }

        s_next += 1000000000ns / Config::FPS;
    }
#endif'''
        assert old_fps_wait in vsrc, "Failed to locate FPS limiter block in gpu/video.cpp"
        vsrc = vsrc.replace(old_fps_wait, new_fps_wait, 1)

        # Pin g_renderThread to Apple Silicon P-cores (QOS_CLASS_USER_INTERACTIVE) + drain ObjC autorelease pool per batch
        rt_start = vsrc.find('static HostThread g_renderThread("Render Thread", []')
        assert rt_start != -1, "Failed to locate g_renderThread in gpu/video.cpp"
        rt_end = vsrc.find("    });", rt_start)
        assert rt_end != -1, "Failed to locate g_renderThread end in gpu/video.cpp"
        rt_block = vsrc[rt_start:rt_end + len("    });")]
        prio_line = "        HostThread::SetCurrentThreadPriority(HostThreadPriority::High);"
        assert prio_line in rt_block, "Failed to locate SetCurrentThreadPriority in g_renderThread"
        rt_block = rt_block.replace(
            prio_line,
            prio_line + "\\n#if defined(MARATHON_IOS_PORT)\\n        pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE, 0);\\n#endif",
            1
        )
        ctx_init_block = (
            "            if (ctx == nullptr)\\n"
            "                ctx = std::make_unique<GuestThreadContext>(0);"
        )
        assert ctx_init_block in rt_block, "Failed to locate GuestThreadContext init in g_renderThread"
        rt_block = rt_block.replace(
            ctx_init_block,
            "#if defined(MARATHON_IOS_PORT)\\n"
            "            // MARATHON_IOS_RENDER_CTX_GUARD: on fresh installs InstallerWizard runs before KiSystemStartup();\\n"
            "            // only construct GuestThreadContext once guest memory & physicalHeap are initialized.\\n"
            "            if (ctx == nullptr && g_memory.base != nullptr && g_userHeap.physicalHeap != nullptr)\\n"
            "                ctx = std::make_unique<GuestThreadContext>(0);\\n"
            "#else\\n"
            + ctx_init_block + "\\n"
            "#endif",
            1
        )
        visit_block = (
            "            for (size_t i = 0; i < count; i++)\\n"
            "                std::visit([](const auto& cmd) { ProcRenderCommand(cmd); }, commands[i]);"
        )
        assert visit_block in rt_block, "Failed to locate std::visit loop in g_renderThread"
        rt_block = rt_block.replace(
            visit_block,
            "#if defined(MARATHON_IOS_PORT)\\n"
            "            const bool iosModTimeBatch = MarathonIOS_IsModRuntimeActive();\\n"
            "            const auto tIosBatch0 = iosModTimeBatch ? std::chrono::steady_clock::now() : std::chrono::steady_clock::time_point{};\\n"
            "            void* pool = objc_autoreleasePoolPush();\\n"
            "#endif\\n"
            + visit_block + "\\n"
            "#if defined(MARATHON_IOS_PORT)\\n"
            "            objc_autoreleasePoolPop(pool);\\n"
            "            if (iosModTimeBatch)\\n"
            "            {\\n"
            "                const uint64_t batchUs = static_cast<uint64_t>(\\n"
            "                    std::chrono::duration_cast<std::chrono::microseconds>(std::chrono::steady_clock::now() - tIosBatch0).count());\\n"
            "                g_iosPerfLastEncodeUs.fetch_add(batchUs, std::memory_order_relaxed);\\n"
            "            }\\n"
            "#endif",
            1
        )
        vsrc = vsrc[:rt_start] + rt_block + vsrc[rt_end + len("    });"):]

        vsrc = vsrc.replace(
            "    g_renderQueue.enqueue(RenderCommands::BeginCommandList{});",
            "    g_renderQueue.enqueue(RenderCommands::BeginCommandList{});\\n#if defined(MARATHON_IOS_PORT)\\n    MarathonIOS_Heartbeat(\\"Video::Present:Done\\");\\n#endif",
            1
        )
        vsrc = vsrc.replace(
            "static void ProcRenderCommand(const RenderCommands::ExecuteCommandList& cmd)\\n{",
            "static void ProcRenderCommand(const RenderCommands::ExecuteCommandList& cmd)\\n{\\n#if defined(MARATHON_IOS_PORT)\\n    struct MarathonIOSRenderScope {\\n        MarathonIOSRenderScope() { MarathonIOS_RenderThreadEnter(); }\\n        ~MarathonIOSRenderScope() { MarathonIOS_RenderThreadLeave(); }\\n    } iosRenderScope;\\n    MarathonIOS_RenderHeartbeat(\\"Render:ExecuteCommandList\\");\\n#endif",
            1
        )

        # MARATHON_IOS_NEON_CONST_UPLOAD: Vectorized ARM64 NEON 64-byte unrolled ByteSwap in UploadAllocator::allocate<true>
        # + no-op deduplication in SetVertexShaderConstants/SetPixelShaderConstants (cuts constant buffer L2/SLC thrashing on heavy mods!)
        old_upload_bs = '''        if constexpr (TByteSwap)
        {
            auto destination = reinterpret_cast<T*>(result.memory);

            for (size_t i = 0; i < size; i += sizeof(T))
            {
                *destination = ByteSwap(*memory);
                ++destination;
                ++memory;
            }
        }'''
        new_upload_bs = '''        if constexpr (TByteSwap)
        {
#if defined(MARATHON_IOS_PORT) && defined(__aarch64__)
            if constexpr (sizeof(T) == 4)
            {
                const uint8_t* src8 = reinterpret_cast<const uint8_t*>(memory);
                uint8_t* dst8 = result.memory;
                size_t i = 0;
                for (; i + 64 <= size; i += 64)
                {
                    vst1q_u8(dst8 + i +  0, vrev32q_u8(vld1q_u8(src8 + i +  0)));
                    vst1q_u8(dst8 + i + 16, vrev32q_u8(vld1q_u8(src8 + i + 16)));
                    vst1q_u8(dst8 + i + 32, vrev32q_u8(vld1q_u8(src8 + i + 32)));
                    vst1q_u8(dst8 + i + 48, vrev32q_u8(vld1q_u8(src8 + i + 48)));
                }
                for (; i + 16 <= size; i += 16)
                {
                    vst1q_u8(dst8 + i, vrev32q_u8(vld1q_u8(src8 + i)));
                }
                for (; i + 4 <= size; i += 4)
                {
                    uint32_t v;
                    std::memcpy(&v, src8 + i, 4);
                    v = __builtin_bswap32(v);
                    std::memcpy(dst8 + i, &v, 4);
                }
            }
            else
#endif
            {
                auto destination = reinterpret_cast<T*>(result.memory);

                for (size_t i = 0; i < size; i += sizeof(T))
                {
                    *destination = ByteSwap(*memory);
                    ++destination;
                    ++memory;
                }
            }
        }'''
        assert old_upload_bs in vsrc, "Failed to locate UploadAllocator::allocate ByteSwap loop in gpu/video.cpp"
        vsrc = vsrc.replace(old_upload_bs, new_upload_bs, 1)

        old_set_consts = '''static void ProcRenderCommand(const RenderCommands::SetVertexShaderConstants& args)
{
    assert((args.index * sizeof(uint32_t) + args.size) <= sizeof(g_vertexShaderConstants));

    memcpy(&g_vertexShaderConstants[args.index], args.memory, args.size);
    g_dirtyStates.vertexShaderConstants = true;
}

static void ProcRenderCommand(const RenderCommands::SetPixelShaderConstants& args)
{
    assert((args.index * sizeof(uint32_t) + args.size) <= sizeof(g_pixelShaderConstants));

    memcpy(&g_pixelShaderConstants[args.index], args.memory, args.size);
    g_dirtyStates.pixelShaderConstants = true;
}'''
        new_set_consts = '''static void ProcRenderCommand(const RenderCommands::SetVertexShaderConstants& args)
{
    assert((args.index * sizeof(uint32_t) + args.size) <= sizeof(g_vertexShaderConstants));
#if defined(MARATHON_IOS_PORT)
    if (MarathonIOS_IsModRuntimeActive() && plume::isIOSModSkippingShadowPass())
    {
        // Step C2.3: Defer NEON byte-swapping during skipped shadow passes (1 bulk sync on exit vs 11,688+ per-draw swaps!)
        memcpy(&g_vertexShaderConstants[args.index], args.memory, args.size);
        g_iosSwappedVSDeferred = true;
        g_dirtyStates.vertexShaderConstants = true;
        return;
    }
    if (!g_iosSwappedVSDeferred && std::memcmp(&g_vertexShaderConstants[args.index], args.memory, args.size) == 0)
        return;
    memcpy(&g_vertexShaderConstants[args.index], args.memory, args.size);
    if (!g_iosSwappedVSDeferred)
    {
        MarathonIOS_ByteSwapCopy32(
            reinterpret_cast<uint8_t*>(&g_iosSwappedVS[args.index]),
            reinterpret_cast<const uint8_t*>(args.memory),
            args.size);
    }
    const uint32_t vsEndByte = (static_cast<uint32_t>(args.index * sizeof(uint32_t) + args.size) + 15u) & ~15u;
    if (vsEndByte > g_iosSwappedVSHighWater)
        g_iosSwappedVSHighWater = (vsEndByte <= sizeof(g_iosSwappedVS)) ? vsEndByte : static_cast<uint32_t>(sizeof(g_iosSwappedVS));
#else
    memcpy(&g_vertexShaderConstants[args.index], args.memory, args.size);
#endif
    g_dirtyStates.vertexShaderConstants = true;
}

static void ProcRenderCommand(const RenderCommands::SetPixelShaderConstants& args)
{
    assert((args.index * sizeof(uint32_t) + args.size) <= sizeof(g_pixelShaderConstants));
#if defined(MARATHON_IOS_PORT)
    if (MarathonIOS_IsModRuntimeActive() && plume::isIOSModSkippingShadowPass())
    {
        memcpy(&g_pixelShaderConstants[args.index], args.memory, args.size);
        g_iosSwappedPSDeferred = true;
        g_dirtyStates.pixelShaderConstants = true;
        return;
    }
    if (!g_iosSwappedPSDeferred && std::memcmp(&g_pixelShaderConstants[args.index], args.memory, args.size) == 0)
        return;
    memcpy(&g_pixelShaderConstants[args.index], args.memory, args.size);
    if (!g_iosSwappedPSDeferred)
    {
        MarathonIOS_ByteSwapCopy32(
            reinterpret_cast<uint8_t*>(&g_iosSwappedPS[args.index]),
            reinterpret_cast<const uint8_t*>(args.memory),
            args.size);
    }
    const uint32_t psEndByte = (static_cast<uint32_t>(args.index * sizeof(uint32_t) + args.size) + 15u) & ~15u;
    if (psEndByte > g_iosSwappedPSHighWater)
        g_iosSwappedPSHighWater = (psEndByte <= sizeof(g_iosSwappedPS)) ? psEndByte : static_cast<uint32_t>(sizeof(g_iosSwappedPS));
#else
    memcpy(&g_pixelShaderConstants[args.index], args.memory, args.size);
#endif
    g_dirtyStates.pixelShaderConstants = true;
}'''
        assert old_set_consts in vsrc, "Failed to locate SetVertexShaderConstants/SetPixelShaderConstants in gpu/video.cpp"
        vsrc = vsrc.replace(old_set_consts, new_set_consts, 1)

        old_flush_consts = '''    if (g_dirtyStates.vertexShaderConstants)
    {
        auto vertexShaderConstants = g_uploadAllocators[g_frame].allocate<true>(g_vertexShaderConstants, sizeof(g_vertexShaderConstants), 0x100);
        SetRootDescriptor(vertexShaderConstants, 0);
    }

    if (g_dirtyStates.pixelShaderConstants)
    {
        auto pixelShaderConstants = g_uploadAllocators[g_frame].allocate<true>(g_pixelShaderConstants, sizeof(g_pixelShaderConstants), 0x100);
        SetRootDescriptor(pixelShaderConstants, 1);
    }

    if (g_dirtyStates.sharedConstants)
    {
        auto sharedConstants = g_uploadAllocators[g_frame].allocate<false>(&g_sharedConstants, sizeof(g_sharedConstants), 0x100);
        SetRootDescriptor(sharedConstants, 2);
    }'''
        new_flush_consts = '''#if defined(MARATHON_IOS_PORT)
    const uint32_t iosConstAlign = (g_backend == Backend::METAL) ? 0x10u : 0x100u;
    if (MarathonIOS_IsModRuntimeActive())
    {
        if (!plume::isIOSModSkippingShadowPass())
        {
            if (g_iosSwappedVSDeferred)
            {
                MarathonIOS_ByteSwapCopy32(
                    reinterpret_cast<uint8_t*>(g_iosSwappedVS),
                    reinterpret_cast<const uint8_t*>(g_vertexShaderConstants),
                    sizeof(g_vertexShaderConstants));
                g_iosSwappedVSDeferred = false;
                g_dirtyStates.vertexShaderConstants = true;
            }
            if (g_iosSwappedPSDeferred)
            {
                MarathonIOS_ByteSwapCopy32(
                    reinterpret_cast<uint8_t*>(g_iosSwappedPS),
                    reinterpret_cast<const uint8_t*>(g_pixelShaderConstants),
                    sizeof(g_pixelShaderConstants));
                g_iosSwappedPSDeferred = false;
                g_dirtyStates.pixelShaderConstants = true;
            }
            if (g_dirtyStates.vertexShaderConstants)
            {
                auto vertexShaderConstants = MarathonIOS_UploadCachedConstantsMod(
                    g_iosModConstCacheVS, g_iosSwappedVS, sizeof(g_iosSwappedVS), iosConstAlign, true);
                SetRootDescriptor(vertexShaderConstants, 0);
            }

            if (g_dirtyStates.pixelShaderConstants)
            {
                auto pixelShaderConstants = MarathonIOS_UploadCachedConstantsMod(
                    g_iosModConstCachePS, g_iosSwappedPS, sizeof(g_iosSwappedPS), iosConstAlign, false);
                SetRootDescriptor(pixelShaderConstants, 1);
            }

            if (g_dirtyStates.sharedConstants)
            {
                auto sharedConstants = MarathonIOS_UploadCachedConstantsMod(
                    g_iosModConstCacheShared, &g_sharedConstants, sizeof(g_sharedConstants), iosConstAlign, false);
                SetRootDescriptor(sharedConstants, 2);
            }
        }
    }
    else
    {
        if (g_dirtyStates.vertexShaderConstants)
        {
            auto vertexShaderConstants = MarathonIOS_UploadCachedConstants(g_iosConstCacheVS, g_iosSwappedVS, sizeof(g_iosSwappedVS), iosConstAlign);
            SetRootDescriptor(vertexShaderConstants, 0);
        }

        if (g_dirtyStates.pixelShaderConstants)
        {
            auto pixelShaderConstants = MarathonIOS_UploadCachedConstants(g_iosConstCachePS, g_iosSwappedPS, sizeof(g_iosSwappedPS), iosConstAlign);
            SetRootDescriptor(pixelShaderConstants, 1);
        }

        if (g_dirtyStates.sharedConstants)
        {
            auto sharedConstants = MarathonIOS_UploadCachedConstants(g_iosConstCacheShared, &g_sharedConstants, sizeof(g_sharedConstants), iosConstAlign);
            SetRootDescriptor(sharedConstants, 2);
        }
    }
#else
    if (g_dirtyStates.vertexShaderConstants)
    {
        auto vertexShaderConstants = g_uploadAllocators[g_frame].allocate<true>(g_vertexShaderConstants, sizeof(g_vertexShaderConstants), 0x100);
        SetRootDescriptor(vertexShaderConstants, 0);
    }

    if (g_dirtyStates.pixelShaderConstants)
    {
        auto pixelShaderConstants = g_uploadAllocators[g_frame].allocate<true>(g_pixelShaderConstants, sizeof(g_pixelShaderConstants), 0x100);
        SetRootDescriptor(pixelShaderConstants, 1);
    }

    if (g_dirtyStates.sharedConstants)
    {
        auto sharedConstants = g_uploadAllocators[g_frame].allocate<false>(&g_sharedConstants, sizeof(g_sharedConstants), 0x100);
        SetRootDescriptor(sharedConstants, 2);
    }
#endif'''
        assert old_flush_consts in vsrc, "Failed to locate FlushRenderStateForRenderThread constants block in gpu/video.cpp"
        vsrc = vsrc.replace(old_flush_consts, new_flush_consts, 1)

        # Step A2: Preserve dirty VS/PS/Shared flags across g_dirtyStates reset when skipping Mod shadow cascades
        # so clean PS/Shared constants are NEVER forced to re-upload on the next main-pass draw!
        old_dirty_reset = '''    if (g_dirtyStates.indices && (g_backend == Backend::D3D12 || g_indexBufferView.buffer.ref != nullptr))
        commandList->setIndexBuffer(&g_indexBufferView);

    g_dirtyStates = DirtyStates(false);'''
        new_dirty_reset = '''    if (g_dirtyStates.indices && (g_backend == Backend::D3D12 || g_indexBufferView.buffer.ref != nullptr))
        commandList->setIndexBuffer(&g_indexBufferView);

#if defined(MARATHON_IOS_PORT)
    if (MarathonIOS_IsModRuntimeActive() && plume::isIOSModSkippingShadowPass())
    {
        const bool keepVS = g_dirtyStates.vertexShaderConstants;
        const bool keepPS = g_dirtyStates.pixelShaderConstants;
        const bool keepShared = g_dirtyStates.sharedConstants;
        g_dirtyStates = DirtyStates(false);
        g_dirtyStates.vertexShaderConstants = keepVS;
        g_dirtyStates.pixelShaderConstants = keepPS;
        g_dirtyStates.sharedConstants = keepShared;
    }
    else
    {
        g_dirtyStates = DirtyStates(false);
    }
#else
    g_dirtyStates = DirtyStates(false);
#endif'''
        assert old_dirty_reset in vsrc, "Failed to locate g_dirtyStates reset in FlushRenderStateForRenderThread in gpu/video.cpp"
        vsrc = vsrc.replace(old_dirty_reset, new_dirty_reset, 1)

        # Step C2.3: Early Host CPU short-circuit for skipped Mod shadow draws BEFORE FlushRenderStateForRenderThread(),
        # PopulateBarriersForStretchRect(), FlushBarriers(), CreateGraphicsPipelineInRenderThread(), setPipeline(),
        # setVertexBuffers(), setIndexBuffer(), DrawPrimitiveUP upload allocation, and draw* calls!
        # Leaves ALL g_dirtyStates untouched so the next non-skipped pass flushes 100% accurately.
        old_draw_cmds = '''static void ProcRenderCommand(const RenderCommands::DrawPrimitive& args)
{
    SetPrimitiveType(args.primitiveType);

    FlushRenderStateForRenderThread();

    auto& commandList = g_commandLists[g_frame];
    commandList->drawInstanced(args.primitiveCount, 1, args.startVertex, 0);
}

static void ProcRenderCommand(const RenderCommands::DrawIndexedPrimitive& args)
{
    SetPrimitiveType(args.primitiveType);
    FlushRenderStateForRenderThread();

    g_commandLists[g_frame]->drawIndexedInstanced(args.primCount, 1, args.startIndex, args.baseVertexIndex, 0);
}

static void ProcRenderCommand(const RenderCommands::DrawPrimitiveUP& args)
{
    SetPrimitiveType(args.primitiveType);
    SetDirtyValue(g_dirtyStates.pipelineState, g_pipelineState.vertexStrides[0], static_cast<uint8_t>(args.vertexStreamZeroStride));

    auto allocation = g_uploadAllocators[g_frame].allocate<true>(reinterpret_cast<const uint32_t*>(args.vertexStreamZeroData), args.vertexStreamZeroSize, 0x4);

    auto& vertexBufferView = g_vertexBufferViews[0];
    vertexBufferView.size = args.primitiveCount * args.vertexStreamZeroStride;
    vertexBufferView.buffer = allocation.buffer->at(allocation.offset);
    g_inputSlots[0].stride = args.vertexStreamZeroStride;
    g_dirtyStates.vertexStreamFirst = 0;

    uint32_t indexCount = 0;

    if (args.primitiveType == D3DPT_QUADLIST)
        indexCount = g_quadIndexData.prepare(args.primitiveCount);
    else if (!g_capabilities.triangleFan && args.primitiveType == D3DPT_TRIANGLEFAN)
        indexCount = g_triangleFanIndexData.prepare(args.primitiveCount);

    FlushRenderStateForRenderThread();

    if (indexCount != 0)
        g_commandLists[g_frame]->drawIndexedInstanced(indexCount, 1, 0, 0, 0);
    else
        g_commandLists[g_frame]->drawInstanced(args.primitiveCount, 1, 0, 0);
}'''
        new_draw_cmds = '''#if defined(MARATHON_IOS_PORT)
static inline bool MarathonIOS_ShouldSkipModShadowDrawEarly()
{
    if (!MarathonIOS_IsModRuntimeActive())
        return false;
    auto renderTarget = g_pipelineState.colorWriteEnable ? g_renderTarget : nullptr;
    auto depthStencil = (g_pipelineState.zEnable || g_pipelineState.stencilEnable) ? g_depthStencil : nullptr;
    if (renderTarget != nullptr || depthStencil == nullptr)
        return false;
    if (!g_pendingResolves.empty())
        return false;
    const auto internalSize = RenderResolution::GetInternalSize();
    if (depthStencil->width != depthStencil->height ||
        depthStencil->width < 256 ||
        depthStencil->width == internalSize.Width)
        return false;
    const bool isNewShadowPass = (g_iosModLastPassKind != 2u || depthStencil != g_iosModLastShadowDepth);
    plume::setIOSModShadowCascadeState(2u, isNewShadowPass);
    g_iosModLastPassKind = 2u;
    g_iosModLastShadowDepth = depthStencil;
    if (!plume::isIOSModSkippingShadowPass())
        return false;
    plume::recordIOSModSkippedShadowDraw();
    return true;
}
#endif

static void ProcRenderCommand(const RenderCommands::DrawPrimitive& args)
{
#if defined(MARATHON_IOS_PORT)
    if (MarathonIOS_ShouldSkipModShadowDrawEarly())
        return;
#endif
    SetPrimitiveType(args.primitiveType);

    FlushRenderStateForRenderThread();

    auto& commandList = g_commandLists[g_frame];
    commandList->drawInstanced(args.primitiveCount, 1, args.startVertex, 0);
}

static void ProcRenderCommand(const RenderCommands::DrawIndexedPrimitive& args)
{
#if defined(MARATHON_IOS_PORT)
    if (MarathonIOS_IsModRuntimeActive())
    {
        if (MarathonIOS_ShouldSkipModShadowDrawEarly())
            return;
        uint32_t modMainTris = 0u;
        if (MarathonIOS_ShouldCullModMainDraw(args, modMainTris))
        {
            ++g_iosModCullDraws;
            g_iosModCullTris += modMainTris;
            return;
        }
        if (modMainTris > 0u)
            g_iosModKeptTris += modMainTris;
    }
#endif
    SetPrimitiveType(args.primitiveType);
    FlushRenderStateForRenderThread();

    g_commandLists[g_frame]->drawIndexedInstanced(args.primCount, 1, args.startIndex, args.baseVertexIndex, 0);
}

static void ProcRenderCommand(const RenderCommands::DrawPrimitiveUP& args)
{
#if defined(MARATHON_IOS_PORT)
    if (MarathonIOS_ShouldSkipModShadowDrawEarly())
        return;
#endif
    SetPrimitiveType(args.primitiveType);
    SetDirtyValue(g_dirtyStates.pipelineState, g_pipelineState.vertexStrides[0], static_cast<uint8_t>(args.vertexStreamZeroStride));

    auto allocation = g_uploadAllocators[g_frame].allocate<true>(reinterpret_cast<const uint32_t*>(args.vertexStreamZeroData), args.vertexStreamZeroSize, 0x4);

    auto& vertexBufferView = g_vertexBufferViews[0];
    vertexBufferView.size = args.primitiveCount * args.vertexStreamZeroStride;
    vertexBufferView.buffer = allocation.buffer->at(allocation.offset);
    g_inputSlots[0].stride = args.vertexStreamZeroStride;
    g_dirtyStates.vertexStreamFirst = 0;

    uint32_t indexCount = 0;

    if (args.primitiveType == D3DPT_QUADLIST)
        indexCount = g_quadIndexData.prepare(args.primitiveCount);
    else if (!g_capabilities.triangleFan && args.primitiveType == D3DPT_TRIANGLEFAN)
        indexCount = g_triangleFanIndexData.prepare(args.primitiveCount);

    FlushRenderStateForRenderThread();

    if (indexCount != 0)
        g_commandLists[g_frame]->drawIndexedInstanced(indexCount, 1, 0, 0, 0);
    else
        g_commandLists[g_frame]->drawInstanced(args.primitiveCount, 1, 0, 0);
}'''
        assert old_draw_cmds in vsrc, "Failed to locate DrawPrimitive/DrawIndexedPrimitive/DrawPrimitiveUP in gpu/video.cpp"
        vsrc = vsrc.replace(old_draw_cmds, new_draw_cmds, 1)

        # Step J3 (Mod-only): Track stream-0 VB & IB bindings + invalidate destroyed buffers/shaders in Mod cull caches (Vanilla untouched!)
        old_destruct_res = '''static void ProcRenderCommand(const RenderCommands::DestructResource& args)
{
    g_tempResources[g_renderFrame].push_back(args.resource);
}'''
        new_destruct_res = '''static void ProcRenderCommand(const RenderCommands::DestructResource& args)
{
#if defined(MARATHON_IOS_PORT)
    if (MarathonIOS_IsModRuntimeActive() && args.resource != nullptr)
    {
        if (static_cast<const GuestResource*>(g_iosModCurVB0) == args.resource)
        {
            g_iosModCurVB0 = nullptr;
            g_iosModCurVB0Offset = 0u;
            g_iosModCurVB0Stride = 0u;
        }
        if (static_cast<const GuestResource*>(g_iosModCurIB) == args.resource)
        {
            g_iosModCurIB = nullptr;
        }
        MarathonIOS_ModCullNotifyBufferDestroy(args.resource);
        for (uint32_t i = 0; i < kIOSModShaderCalibCap; ++i)
        {
            if (static_cast<const GuestResource*>(g_iosModShaderCalib[i].shader) == args.resource)
            {
                g_iosModShaderCalib[i] = {};
            }
        }
    }
#endif
    g_tempResources[g_renderFrame].push_back(args.resource);
}'''
        assert old_destruct_res in vsrc, "Failed to locate ProcRenderCommand(DestructResource) in gpu/video.cpp"
        vsrc = vsrc.replace(old_destruct_res, new_destruct_res, 1)

        old_set_stream_src = '''static void ProcRenderCommand(const RenderCommands::SetStreamSource& args)
{
    SetDirtyValue(g_dirtyStates.pipelineState, g_pipelineState.vertexStrides[args.index], static_cast<uint8_t>(args.buffer != nullptr ? args.stride : 0));'''
        new_set_stream_src = '''static void ProcRenderCommand(const RenderCommands::SetStreamSource& args)
{
#if defined(MARATHON_IOS_PORT)
    if (MarathonIOS_IsModRuntimeActive() && args.index == 0u)
    {
        g_iosModCurVB0 = args.buffer;
        g_iosModCurVB0Offset = (args.buffer != nullptr) ? args.offset : 0u;
        g_iosModCurVB0Stride = (args.buffer != nullptr) ? args.stride : 0u;
    }
#endif
    SetDirtyValue(g_dirtyStates.pipelineState, g_pipelineState.vertexStrides[args.index], static_cast<uint8_t>(args.buffer != nullptr ? args.stride : 0));'''
        assert old_set_stream_src in vsrc, "Failed to locate ProcRenderCommand(SetStreamSource) in gpu/video.cpp"
        vsrc = vsrc.replace(old_set_stream_src, new_set_stream_src, 1)

        old_set_indices = '''static void ProcRenderCommand(const RenderCommands::SetIndices& args)
{
    SetDirtyValue(g_dirtyStates.indices, g_indexBufferView.buffer, args.buffer != nullptr ? args.buffer->buffer->at(0) : RenderBufferReference{});'''
        new_set_indices = '''static void ProcRenderCommand(const RenderCommands::SetIndices& args)
{
#if defined(MARATHON_IOS_PORT)
    if (MarathonIOS_IsModRuntimeActive())
    {
        g_iosModCurIB = args.buffer;
    }
#endif
    SetDirtyValue(g_dirtyStates.indices, g_indexBufferView.buffer, args.buffer != nullptr ? args.buffer->buffer->at(0) : RenderBufferReference{});'''
        assert old_set_indices in vsrc, "Failed to locate ProcRenderCommand(SetIndices) in gpu/video.cpp"
        vsrc = vsrc.replace(old_set_indices, new_set_indices, 1)

        old_cond_survey = '''static void ProcRenderCommand(const RenderCommands::SetConditionalSurvey& args)
{
    if (args.enabled)
    {
        // Clear previous survey result first.
        auto uploadBuffer = g_device->createBuffer(RenderBufferDesc::UploadBuffer(sizeof(uint32_t)));
        memset(uploadBuffer->map(), 0, sizeof(uint32_t));
        uploadBuffer->unmap();

        auto& commandList = g_commandLists[g_frame];
        commandList->barriers(RenderBarrierStage::COPY, RenderBufferBarrier(g_conditionalSurveyBuffer.get(), RenderBufferAccess::WRITE));
        commandList->copyBufferRegion(g_conditionalSurveyBuffer->at(args.index * sizeof(uint32_t)), uploadBuffer->at(0), sizeof(uint32_t));
        commandList->barriers(RenderBarrierStage::GRAPHICS, RenderBufferBarrier(g_conditionalSurveyBuffer.get(), RenderBufferAccess::READ | RenderBufferAccess::WRITE));

        g_tempBuffers[g_frame].emplace_back(std::move(uploadBuffer));
    }'''
        new_cond_survey = '''static void ProcRenderCommand(const RenderCommands::SetConditionalSurvey& args)
{
    if (args.enabled)
    {
#if defined(MARATHON_IOS_PORT)
        // Reuse a single persistent zeroed 4-byte buffer (eliminates per-call MTLBuffer alloc/free + residencySet->commit() churn!)
        if (g_iosZeroSurveyBuffer == nullptr)
        {
            g_iosZeroSurveyBuffer = g_device->createBuffer(RenderBufferDesc::UploadBuffer(sizeof(uint32_t)));
            if (g_iosZeroSurveyBuffer != nullptr)
            {
                void* zeroMapped = g_iosZeroSurveyBuffer->map();
                if (zeroMapped != nullptr)
                {
                    memset(zeroMapped, 0, sizeof(uint32_t));
                    g_iosZeroSurveyBuffer->unmap();
                }
            }
        }
        if (g_iosZeroSurveyBuffer != nullptr)
        {
            auto& commandList = g_commandLists[g_frame];
            commandList->barriers(RenderBarrierStage::COPY, RenderBufferBarrier(g_conditionalSurveyBuffer.get(), RenderBufferAccess::WRITE));
            commandList->copyBufferRegion(g_conditionalSurveyBuffer->at(args.index * sizeof(uint32_t)), g_iosZeroSurveyBuffer->at(0), sizeof(uint32_t));
            commandList->barriers(RenderBarrierStage::GRAPHICS, RenderBufferBarrier(g_conditionalSurveyBuffer.get(), RenderBufferAccess::READ | RenderBufferAccess::WRITE));
        }
#else
        // Clear previous survey result first.
        auto uploadBuffer = g_device->createBuffer(RenderBufferDesc::UploadBuffer(sizeof(uint32_t)));
        memset(uploadBuffer->map(), 0, sizeof(uint32_t));
        uploadBuffer->unmap();

        auto& commandList = g_commandLists[g_frame];
        commandList->barriers(RenderBarrierStage::COPY, RenderBufferBarrier(g_conditionalSurveyBuffer.get(), RenderBufferAccess::WRITE));
        commandList->copyBufferRegion(g_conditionalSurveyBuffer->at(args.index * sizeof(uint32_t)), uploadBuffer->at(0), sizeof(uint32_t));
        commandList->barriers(RenderBarrierStage::GRAPHICS, RenderBufferBarrier(g_conditionalSurveyBuffer.get(), RenderBufferAccess::READ | RenderBufferAccess::WRITE));

        g_tempBuffers[g_frame].emplace_back(std::move(uploadBuffer));
#endif
    }'''
        assert old_cond_survey in vsrc, "Failed to locate ProcRenderCommand(SetConditionalSurvey) in gpu/video.cpp"
        vsrc = vsrc.replace(old_cond_survey, new_cond_survey, 1)

        # PASS 1 (Bug 1): Null-safe ProcRenderCommand(UnlockTextureRect) so a failed UploadAllocator map NEVER SIGSEGVs in memcpy
        old_unlock_tex = '''static void ProcRenderCommand(const RenderCommands::UnlockTextureRect& args)
{
    AddBarrier(args.texture, RenderTextureLayout::COPY_DEST);
    FlushBarriers();

    uint32_t pitch = ComputeTexturePitch(args.texture);
    uint32_t slicePitch = pitch * args.texture->height;

    auto allocation = g_uploadAllocators[g_frame].allocate(slicePitch, PLACEMENT_ALIGNMENT);
    memcpy(allocation.memory, args.texture->mappedMemory, slicePitch);

    g_commandLists[g_frame]->copyTextureRegion(
        RenderTextureCopyLocation::Subresource(args.texture->texture, 0),
        RenderTextureCopyLocation::PlacedFootprint(allocation.buffer, args.texture->format, args.texture->width, args.texture->height, 1, pitch / RenderFormatSize(args.texture->format), allocation.offset));
}'''
        new_unlock_tex = '''static void ProcRenderCommand(const RenderCommands::UnlockTextureRect& args)
{
#if defined(MARATHON_IOS_PORT)
    if (args.texture == nullptr || args.texture->texture == nullptr || args.texture->mappedMemory == nullptr)
        return;
#endif
    AddBarrier(args.texture, RenderTextureLayout::COPY_DEST);
    FlushBarriers();

    uint32_t pitch = ComputeTexturePitch(args.texture);
    uint32_t slicePitch = pitch * args.texture->height;

    auto allocation = g_uploadAllocators[g_frame].allocate(slicePitch, PLACEMENT_ALIGNMENT);
#if defined(MARATHON_IOS_PORT)
    if (allocation.memory == nullptr || allocation.buffer == nullptr)
    {
        MarathonIOS_LogLine("METAL_ERR", "UnlockTextureRect: upload allocation mapped memory is NULL — skipping copy safely");
        return;
    }
#endif
    memcpy(allocation.memory, args.texture->mappedMemory, slicePitch);

    g_commandLists[g_frame]->copyTextureRegion(
        RenderTextureCopyLocation::Subresource(args.texture->texture, 0),
        RenderTextureCopyLocation::PlacedFootprint(allocation.buffer, args.texture->format, args.texture->width, args.texture->height, 1, pitch / RenderFormatSize(args.texture->format), allocation.offset));
}'''
        assert old_unlock_tex in vsrc, "Failed to locate ProcRenderCommand(UnlockTextureRect) in gpu/video.cpp"
        vsrc = vsrc.replace(old_unlock_tex, new_unlock_tex, 1)

        # PASS 1 (Bug 3): Prevent TBDR active-attachment feedback loop if any stale texture slot still points at
        # the currently bound renderTarget or depthStencil descriptor index after StretchRect/Resolve flushing.
        old_set_fb_flush = '''    SetFramebuffer(renderTarget, depthStencil, false);
    ApplyDeferredVariantClears(renderTarget, depthStencil);
    FlushViewport();'''
        new_set_fb_flush = '''    SetFramebuffer(renderTarget, depthStencil, false);
    ApplyDeferredVariantClears(renderTarget, depthStencil);
    FlushViewport();
#if defined(MARATHON_IOS_PORT)
    {
        uint32_t activeRtDesc = 0u;
        if (renderTarget != nullptr)
        {
            if (renderTarget == g_backBuffer && g_intermediaryBackBufferTextureDescriptorIndex != 0u)
                activeRtDesc = g_intermediaryBackBufferTextureDescriptorIndex;
            else if (renderTarget->variant != nullptr)
                activeRtDesc = renderTarget->variant->descriptorIndex;
            else
                activeRtDesc = renderTarget->descriptorIndex;
        }
        uint32_t activeDsDesc = 0u;
        if (depthStencil != nullptr)
        {
            activeDsDesc = (depthStencil->variant != nullptr) ? depthStencil->variant->descriptorIndex : depthStencil->descriptorIndex;
        }
        if (activeRtDesc != 0u || activeDsDesc != 0u)
        {
            for (size_t slot = 0; slot < 16; ++slot)
            {
                const uint32_t idx2d = g_sharedConstants.texture2DIndices[slot];
                if ((activeRtDesc != 0u && idx2d == activeRtDesc) || (activeDsDesc != 0u && idx2d == activeDsDesc))
                {
                    SetDirtyValue(g_dirtyStates.sharedConstants, g_sharedConstants.texture2DIndices[slot], static_cast<uint32_t>(TEXTURE_DESCRIPTOR_NULL_TEXTURE_2D));
                }
                const uint32_t idxArr = g_sharedConstants.texture2DArrayIndices[slot];
                if ((activeRtDesc != 0u && idxArr == activeRtDesc) || (activeDsDesc != 0u && idxArr == activeDsDesc))
                {
                    SetDirtyValue(g_dirtyStates.sharedConstants, g_sharedConstants.texture2DArrayIndices[slot], static_cast<uint32_t>(TEXTURE_DESCRIPTOR_NULL_TEXTURE_2D_ARRAY));
                }
            }
        }
    }
#endif'''
        assert old_set_fb_flush in vsrc, "Failed to locate SetFramebuffer/ApplyDeferredVariantClears in FlushRenderStateForRenderThread in gpu/video.cpp"
        vsrc = vsrc.replace(old_set_fb_flush, new_set_fb_flush, 1)

        # Export exact 0-frame-lag touch coordinate mapper for InstallerWizard & MessageWindow
        vsrc += '''
#if defined(MARATHON_IOS_PORT)
extern "C" void MarathonIOS_MapWindowPointToImGui(float winX, float winY, float* outX, float* outY)
{
    if (!outX || !outY) return;
    if (!g_swapChain)
    {
        *outX = winX;
        *outY = winY;
        return;
    }
    int liveWinW = GameWindow::s_width;
    int liveWinH = GameWindow::s_height;
    if (GameWindow::s_pWindow != nullptr)
    {
        SDL_GetWindowSize(GameWindow::s_pWindow, &liveWinW, &liveWinH);
        if (liveWinW > 0 && liveWinH > 0)
        {
            GameWindow::s_width = liveWinW;
            GameWindow::s_height = liveWinH;
        }
    }
    uint32_t width = g_swapChain->getWidth();
    uint32_t height = g_swapChain->getHeight();
    float scaleX = (liveWinW > 0) ? (static_cast<float>(width) / static_cast<float>(liveWinW)) : 1.0f;
    float scaleY = (liveWinH > 0) ? (static_cast<float>(height) / static_cast<float>(liveWinH)) : 1.0f;
    float offsetX = (static_cast<float>(width) - static_cast<float>(Video::s_viewportWidth)) / 2.0f;
    float offsetY = (static_cast<float>(height) - static_cast<float>(Video::s_viewportHeight)) / 2.0f;
    *outX = winX * scaleX - offsetX;
    *outY = winY * scaleY - offsetY;
}
#endif
'''
        vid_cpp.write_text(vsrc, encoding="utf-8")
        print("Patched MarathonRecomp/gpu/video.cpp for pure Metal 3 + watchdog heartbeats + live iOS touch coordinate mapping + Mod pre-Metal culling.")

# 5b. MarathonRecomp/gpu/resources.cpp: Step J3 Mod-only VB/IB Unlock invalidation hook (strictly inactive in Vanilla!)
if res_cpp.exists():
    rsrc = res_cpp.read_text(encoding="utf-8")
    if "MARATHON_IOS_MOD_CULL_UNLOCK_HOOK" not in rsrc:
        rsrc = (
            "#if defined(MARATHON_IOS_PORT)\\n"
            "// MARATHON_IOS_MOD_CULL_UNLOCK_HOOK\\n"
            "#include <ios_lossless_scaler.h>\\n"
            "#include <ios_mod_manager.h>\\n"
            "#endif\\n" + rsrc
        )
        old_unlock_pair = '''static void UnlockVertexBuffer(GuestBuffer* buffer)
{
    UnlockBuffer<uint32_t>(buffer);
}

static void UnlockIndexBuffer(GuestBuffer* buffer)
{
    if (buffer->guestFormat == D3DFMT_INDEX32)
        UnlockBuffer<uint32_t>(buffer);
    else
        UnlockBuffer<uint16_t>(buffer);
}'''
        new_unlock_pair = '''static void UnlockVertexBuffer(GuestBuffer* buffer)
{
#if defined(MARATHON_IOS_PORT)
    if (buffer != nullptr && !buffer->lockedReadOnly && MarathonIOS_IsModRuntimeActive())
        MarathonIOS_ModCullNotifyBufferUnlock(buffer);
#endif
    UnlockBuffer<uint32_t>(buffer);
}

static void UnlockIndexBuffer(GuestBuffer* buffer)
{
#if defined(MARATHON_IOS_PORT)
    if (buffer != nullptr && !buffer->lockedReadOnly && MarathonIOS_IsModRuntimeActive())
        MarathonIOS_ModCullNotifyBufferUnlock(buffer);
#endif
    if (buffer->guestFormat == D3DFMT_INDEX32)
        UnlockBuffer<uint32_t>(buffer);
    else
        UnlockBuffer<uint16_t>(buffer);
}'''
        assert old_unlock_pair in rsrc, "Failed to locate UnlockVertexBuffer/UnlockIndexBuffer in gpu/resources.cpp"
        rsrc = rsrc.replace(old_unlock_pair, new_unlock_pair, 1)
        res_cpp.write_text(rsrc, encoding="utf-8")
        print("Patched MarathonRecomp/gpu/resources.cpp: Mod-only VB/IB Unlock invalidation hooks.")

# 6. SDL3 AirPlay/HDMI External Display Scene & Screen Guards (zero crash on connect/disconnect/lock/unlock!)
if sdl_uikit.exists():
    ssrc = sdl_uikit.read_text(encoding="utf-8")
    if "MARATHON_IOS_AIRPLAY_SCENE_FIX" not in ssrc:
        old_scene = '''        // First, try to find an active foreground scene
        for (UIScene *scene in connectedScenes) {
            if ([scene isKindOfClass:[UIWindowScene class]]) {
                UIWindowScene *windowScene = (UIWindowScene *)scene;
                if (windowScene.activationState == UISceneActivationStateForegroundActive) {
                    return windowScene;
                }
            }
        }

        // If no active scene, return any foreground scene
        for (UIScene *scene in connectedScenes) {
            if ([scene isKindOfClass:[UIWindowScene class]]) {
                UIWindowScene *windowScene = (UIWindowScene *)scene;
                if (windowScene.activationState == UISceneActivationStateForegroundInactive) {
                    return windowScene;
                }
            }
        }

        // Last resort: return first window scene
        for (UIScene *scene in connectedScenes) {
            if ([scene isKindOfClass:[UIWindowScene class]]) {
                return (UIWindowScene *)scene;
            }
        }'''
        new_scene = '''        /* MARATHON_IOS_AIRPLAY_SCENE_FIX: exclusively select UIWindowSceneSessionRoleApplication */
        for (UIScene *scene in connectedScenes) {
            if ([scene isKindOfClass:[UIWindowScene class]]) {
                UIWindowScene *windowScene = (UIWindowScene *)scene;
                if (![windowScene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) continue;
                if (windowScene.activationState == UISceneActivationStateForegroundActive) {
                    return windowScene;
                }
            }
        }

        for (UIScene *scene in connectedScenes) {
            if ([scene isKindOfClass:[UIWindowScene class]]) {
                UIWindowScene *windowScene = (UIWindowScene *)scene;
                if (![windowScene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) continue;
                if (windowScene.activationState == UISceneActivationStateForegroundInactive) {
                    return windowScene;
                }
            }
        }

        for (UIScene *scene in connectedScenes) {
            if ([scene isKindOfClass:[UIWindowScene class]]) {
                UIWindowScene *windowScene = (UIWindowScene *)scene;
                if (![windowScene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) continue;
                return windowScene;
            }
        }'''
        if old_scene in ssrc:
            ssrc = ssrc.replace(old_scene, new_scene, 1)
            sdl_uikit.write_text(ssrc, encoding="utf-8")
            print("Patched SDL_uikitvideo.m to filter non-application window scenes across all UIKit_GetActiveWindowScene loops.")

sdl_appdel = sdl_uikit.parent / "SDL_uikitappdelegate.m"
if sdl_appdel.exists():
    adsrc = sdl_appdel.read_text(encoding="utf-8")
    if "MARATHON_IOS_AIRPLAY_SCENE_FIX" not in adsrc:
        old_cfg = '''    // This doesn't appear to be called, but it needs to be implemented to signal that we support the UIScene life cycle
    UISceneConfiguration *config = [[UISceneConfiguration alloc] initWithName:@"SDLSceneConfiguration" sessionRole:connectingSceneSession.role];'''
        new_cfg = '''    /* MARATHON_IOS_AIRPLAY_SCENE_FIX: route Application -> SDLUIKitSceneDelegate and ExternalDisplay (AirPlay/HDMI) -> KronosExternalDisplaySceneDelegate */
    extern void MarathonIOS_LogLine(const char *category, const char *msg) __attribute__((weak));
    NSString *role = connectingSceneSession.role ?: @"";
    if (![role isEqualToString:UIWindowSceneSessionRoleApplication]) {
        if (MarathonIOS_LogLine != NULL) {
            NSString *cfgLog = [NSString stringWithFormat:@"configForConnecting role=%@", role];
            MarathonIOS_LogLine("TVMODE", cfgLog.UTF8String);
        }
        NSString *cfgName = [role isEqualToString:@"UIWindowSceneSessionRoleExternalDisplayNonInteractive"]
            ? @"ExternalDisplayConfiguration"
            : @"ExternalDisplayLegacyConfiguration";
        UISceneConfiguration *extConfig = [[UISceneConfiguration alloc] initWithName:cfgName sessionRole:connectingSceneSession.role];
        extConfig.sceneClass = [UIWindowScene class];
        Class extDelClass = NSClassFromString(@"KronosExternalDisplaySceneDelegate");
        extConfig.delegateClass = extDelClass ?: [SDLUIKitSceneDelegate class];
        return extConfig;
    }
    UISceneConfiguration *config = [[UISceneConfiguration alloc] initWithName:@"SDLSceneConfiguration" sessionRole:connectingSceneSession.role];'''

        old_conn = '''    if (![scene isKindOfClass:[UIWindowScene class]]) {
        return;
    }'''
        new_conn = '''    if (![scene isKindOfClass:[UIWindowScene class]]) {
        return;
    }
    if (![session.role isEqualToString:UIWindowSceneSessionRoleApplication]) {
        /* Safety net: if iOS ever routes an external display scene to SDLUIKitSceneDelegate,
           immediately create & retain a non-key UIWindow(windowScene:) so no external scene is dropped! */
        extern void MarathonIOS_LogLine(const char *category, const char *msg) __attribute__((weak));
        static UIWindow *s_marathonFallbackExtWin = nil;
        UIWindowScene *ws = (UIWindowScene *)scene;
        CGRect bounds = ws.coordinateSpace.bounds;
        if (bounds.size.width <= 0.0 || bounds.size.height <= 0.0) {
            bounds = ws.screen ? ws.screen.bounds : CGRectMake(0.0, 0.0, 1280.0, 720.0);
        }
        UIWindow *extWin = [[UIWindow alloc] initWithWindowScene:ws];
        extWin.frame = bounds;
        extWin.backgroundColor = [UIColor blackColor];
        extWin.userInteractionEnabled = NO;
        UIViewController *extVC = [[UIViewController alloc] init];
        extVC.view.backgroundColor = [UIColor blackColor];
        extVC.view.frame = extWin.bounds;
        extVC.view.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
        extWin.rootViewController = extVC;
        extWin.hidden = NO;
        s_marathonFallbackExtWin = extWin;
        if ([self respondsToSelector:@selector(setWindow:)]) {
            [(id<UIWindowSceneDelegate>)self setWindow:extWin];
        }
        if (MarathonIOS_LogLine != NULL) {
            NSString *fbLog = [NSString stringWithFormat:@"SDLUIKitSceneDelegate fallback willConnect role=%@ bounds=%.0fx%.0f",
                               (session.role ?: @"?"), bounds.size.width, bounds.size.height];
            MarathonIOS_LogLine("TVMODE", fbLog.UTF8String);
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            [[NSNotificationCenter defaultCenter] postNotificationName:@"MarathonIOSExternalDisplayChanged"
                                                                object:ws
                                                              userInfo:@{ @"window": extWin }];
        });
        return;
    }'''

        old_post = '''- (void)postFinishLaunch
{
    [self performSelector:@selector(hideLaunchScreen) withObject:nil afterDelay:0.0];'''
        new_post = '''- (void)postFinishLaunch
{
    static BOOL s_marathonSdlMainStarted = NO;
    if (s_marathonSdlMainStarted) {
        return;
    }
    s_marathonSdlMainStarted = YES;
    [self performSelector:@selector(hideLaunchScreen) withObject:nil afterDelay:0.0];'''

        old_fg = '''- (void)sceneDidBecomeActive:(UIScene *)scene
{
    SDL_OnApplicationDidEnterForeground();
}

- (void)sceneWillResignActive:(UIScene *)scene
{
    SDL_OnApplicationWillEnterBackground();
}

- (void)sceneWillEnterForeground:(UIScene *)scene
{
    SDL_OnApplicationWillEnterForeground();
}

- (void)sceneDidEnterBackground:(UIScene *)scene
{
    SDL_OnApplicationDidEnterBackground();
}'''
        new_fg = '''- (void)sceneDidBecomeActive:(UIScene *)scene
{
    if (![scene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) {
        [[NSNotificationCenter defaultCenter] postNotificationName:@"MarathonIOSExternalDisplayChanged" object:nil];
        return;
    }
    SDL_OnApplicationDidEnterForeground();
}

- (void)sceneWillResignActive:(UIScene *)scene
{
    if (![scene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) return;
    SDL_OnApplicationWillEnterBackground();
}

- (void)sceneWillEnterForeground:(UIScene *)scene
{
    if (![scene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) return;
    SDL_OnApplicationWillEnterForeground();
}

- (void)sceneDidEnterBackground:(UIScene *)scene
{
    if (![scene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) return;
    SDL_OnApplicationDidEnterBackground();
}'''
        duo_orient_cat = '''

#if !defined(SDL_PLATFORM_TVOS) && !defined(SDL_PLATFORM_VISIONOS)
#include <stdbool.h>
extern bool MarathonIOS_IsFoldableDevice(void) __attribute__((weak));

@interface SDLUIKitDelegate (MarathonIOSDuoOrientation)
@end

@implementation SDLUIKitDelegate (MarathonIOSDuoOrientation)
- (UIInterfaceOrientationMask)application:(UIApplication *)application supportedInterfaceOrientationsForWindow:(UIWindow *)window
{
    (void)application;
    (void)window;
    /* MARATHON_IOS_DUO_ORIENTATION_FIX: allow Portrait unconditionally on foldable iPhone Duo (NEVER gated on HingeSt); keep standard iPhones/iPads strictly Landscape-only! */
    if ([UIDevice currentDevice].userInterfaceIdiom == UIUserInterfaceIdiomPhone &&
        MarathonIOS_IsFoldableDevice != NULL && MarathonIOS_IsFoldableDevice()) {
        return UIInterfaceOrientationMaskPortrait | UIInterfaceOrientationMaskLandscapeLeft | UIInterfaceOrientationMaskLandscapeRight;
    }
    return UIInterfaceOrientationMaskLandscape;
}
@end

API_AVAILABLE(ios(13.0))
@interface SDLUIKitSceneDelegate (MarathonIOSDuoScene)
@end

API_AVAILABLE(ios(13.0))
@implementation SDLUIKitSceneDelegate (MarathonIOSDuoScene)
- (UIInterfaceOrientationMask)application:(UIApplication *)application supportedInterfaceOrientationsForWindow:(UIWindow *)window
{
    (void)application;
    (void)window;
    if ([UIDevice currentDevice].userInterfaceIdiom == UIUserInterfaceIdiomPhone &&
        MarathonIOS_IsFoldableDevice != NULL && MarathonIOS_IsFoldableDevice()) {
        return UIInterfaceOrientationMaskPortrait | UIInterfaceOrientationMaskLandscapeLeft | UIInterfaceOrientationMaskLandscapeRight;
    }
    return UIInterfaceOrientationMaskLandscape;
}

- (void)windowScene:(UIWindowScene *)windowScene
    didUpdateCoordinateSpace:(id<UICoordinateSpace>)previousCoordinateSpace
    interfaceOrientation:(UIInterfaceOrientation)previousInterfaceOrientation
    traitCollection:(UITraitCollection *)previousTraitCollection
{
    (void)previousCoordinateSpace;
    (void)previousInterfaceOrientation;
    (void)previousTraitCollection;
    if (!windowScene || ![windowScene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]) {
        return;
    }
    CGRect sceneBounds = windowScene.coordinateSpace.bounds;
    if (sceneBounds.size.width > 0 && sceneBounds.size.height > 0) {
        for (UIWindow *win in windowScene.windows) {
            if (!CGRectEqualToRect(win.frame, sceneBounds)) {
                win.frame = sceneBounds;
                [win setNeedsLayout];
                [win layoutIfNeeded];
            }
        }
    }
    [[NSNotificationCenter defaultCenter] postNotificationName:@"MarathonIOSSceneGeometryChanged" object:windowScene];
}
@end
#endif'''
        if old_cfg in adsrc and old_conn in adsrc and old_post in adsrc and old_fg in adsrc:
            adsrc = (adsrc
                     .replace(old_cfg, new_cfg, 1)
                     .replace(old_conn, new_conn, 1)
                     .replace(old_post, new_post, 1)
                     .replace(old_fg, new_fg, 1))
            last_end = adsrc.rfind("@end")
            if last_end != -1 and "MARATHON_IOS_DUO_ORIENTATION_FIX" not in adsrc:
                insert_pos = last_end + len("@end")
                adsrc = adsrc[:insert_pos] + duo_orient_cat + adsrc[insert_pos:]
            sdl_appdel.write_text(adsrc, encoding="utf-8")
            print("Patched SDL_uikitappdelegate.m (AirPlay/HDMI external scene isolation + SDLUIKitSceneDelegate Duo orientation & live fold/unfold geometry sync + single main() guard).")

sdl_vc = sdl_uikit.parent / "SDL_uikitviewcontroller.m"
if sdl_vc.exists():
    vcsrc = sdl_vc.read_text(encoding="utf-8")
    if "MARATHON_IOS_DUO_ORIENTATION_FIX" not in vcsrc:
        import re as _re_vc

        def _replace_objc_method_body(src_text, method_sig_regex, new_method_code):
            m = _re_vc.search(method_sig_regex, src_text)
            if not m:
                return src_text, False
            brace_open = src_text.find("{", m.end() - 1)
            if brace_open == -1:
                return src_text, False
            depth = 0
            idx = brace_open
            while idx < len(src_text):
                ch = src_text[idx]
                if ch == "{":
                    depth += 1
                elif ch == "}":
                    depth -= 1
                    if depth == 0:
                        return src_text[:m.start()] + new_method_code + src_text[idx + 1:], True
                idx += 1
            return src_text, False

        new_orient_method = '''- (UIInterfaceOrientationMask)supportedInterfaceOrientations
{
#if !defined(SDL_PLATFORM_TVOS) && !defined(SDL_PLATFORM_VISIONOS)
    /* MARATHON_IOS_DUO_ORIENTATION_FIX: allow Portrait unconditionally on foldable iPhone Duo (NEVER gated on HingeSt);
       strictly lock standard iPhones and all iPads/iPad mini to Landscape even with Portrait in Info.plist! */
    if ([UIDevice currentDevice].userInterfaceIdiom == UIUserInterfaceIdiomPhone &&
        MarathonIOS_IsFoldableDevice != NULL && MarathonIOS_IsFoldableDevice()) {
        return UIInterfaceOrientationMaskPortrait | UIInterfaceOrientationMaskLandscapeLeft | UIInterfaceOrientationMaskLandscapeRight;
    }
    return UIInterfaceOrientationMaskLandscape;
#else
    return UIKit_GetSupportedOrientations(window);
#endif
}'''
        assert "@implementation SDL_uikitviewcontroller" in vcsrc, "Failed to locate @implementation SDL_uikitviewcontroller in SDL_uikitviewcontroller.m"
        vcsrc = vcsrc.replace(
            "@implementation SDL_uikitviewcontroller",
            "#include <stdbool.h>\\nextern bool MarathonIOS_IsFoldableDevice(void) __attribute__((weak));\\n\\n@implementation SDL_uikitviewcontroller",
            1
        )
        vcsrc, replaced_orient = _replace_objc_method_body(
            vcsrc,
            r"-\\s*\\(\\s*(?:UIInterfaceOrientationMask|NSUInteger)\\s*\\)\\s*supportedInterfaceOrientations\\s*\\{",
            new_orient_method
        )
        if not replaced_orient:
            old_vc_ret = "return UIKit_GetSupportedOrientations(window);"
            assert old_vc_ret in vcsrc, "Failed to locate supportedInterfaceOrientations in SDL_uikitviewcontroller.m"
            vcsrc = vcsrc.replace(
                old_vc_ret,
                '''#if !defined(SDL_PLATFORM_TVOS) && !defined(SDL_PLATFORM_VISIONOS)
    /* MARATHON_IOS_DUO_ORIENTATION_FIX */
    if ([UIDevice currentDevice].userInterfaceIdiom == UIUserInterfaceIdiomPhone &&
        MarathonIOS_IsFoldableDevice != NULL && MarathonIOS_IsFoldableDevice()) {
        return UIInterfaceOrientationMaskPortrait | UIInterfaceOrientationMaskLandscapeLeft | UIInterfaceOrientationMaskLandscapeRight;
    }
    return UIInterfaceOrientationMaskLandscape;
#endif
    return UIKit_GetSupportedOrientations(window);''',
                1
            )
        if True:

            # Edge-to-edge full-bleed root VC overrides (prevents top status-bar black strip & home-bar intrusion on iPhone Duo + all iPhones)
            vcsrc, replaced_sb = _replace_objc_method_body(
                vcsrc,
                r"-\\s*\\(\\s*BOOL\\s*\\)\\s*prefersStatusBarHidden\\s*\\{",
                "- (BOOL)prefersStatusBarHidden\\n{\\n    return YES;\\n}"
            )
            vcsrc, replaced_hi = _replace_objc_method_body(
                vcsrc,
                r"-\\s*\\(\\s*BOOL\\s*\\)\\s*prefersHomeIndicatorAutoHidden\\s*\\{",
                "- (BOOL)prefersHomeIndicatorAutoHidden\\n{\\n    return YES;\\n}"
            )
            extra_vc_methods = "\\n#if !defined(SDL_PLATFORM_TVOS) && !defined(SDL_PLATFORM_VISIONOS)\\n"
            if not replaced_sb:
                extra_vc_methods += "- (BOOL)prefersStatusBarHidden\\n{\\n    return YES;\\n}\\n\\n"
            if not replaced_hi:
                extra_vc_methods += "- (BOOL)prefersHomeIndicatorAutoHidden\\n{\\n    return YES;\\n}\\n\\n"
            if "edgesForExtendedLayout" not in vcsrc:
                extra_vc_methods += "- (UIRectEdge)edgesForExtendedLayout\\n{\\n    return UIRectEdgeAll;\\n}\\n\\n- (BOOL)extendedLayoutIncludesOpaqueBars\\n{\\n    return YES;\\n}\\n\\n"
            if "viewWillTransitionToSize:" not in vcsrc:
                extra_vc_methods += '''- (void)viewWillTransitionToSize:(CGSize)size withTransitionCoordinator:(id<UIViewControllerTransitionCoordinator>)coordinator
{
    [super viewWillTransitionToSize:size withTransitionCoordinator:coordinator];
    [coordinator animateAlongsideTransition:^(id<UIViewControllerTransitionCoordinatorContext> ctx) {
        (void)ctx;
        UIWindow *win = self.view.window;
        if (@available(iOS 13.0, *)) {
            UIWindowScene *scene = win ? win.windowScene : nil;
            if (scene) {
                CGRect sceneBounds = scene.coordinateSpace.bounds;
                if (sceneBounds.size.width > 0 && sceneBounds.size.height > 0 &&
                    !CGRectEqualToRect(win.frame, sceneBounds)) {
                    win.frame = sceneBounds;
                }
            }
        }
        [self.view setNeedsLayout];
        [self.view layoutIfNeeded];
    } completion:^(id<UIViewControllerTransitionCoordinatorContext> ctx) {
        (void)ctx;
        if (@available(iOS 13.0, *)) {
            [[NSNotificationCenter defaultCenter] postNotificationName:@"MarathonIOSSceneGeometryChanged" object:self.view.window.windowScene];
        }
    }];
}
'''
            extra_vc_methods += "#endif\\n"
            impl_pos = vcsrc.find("@implementation SDL_uikitviewcontroller")
            end_pos = vcsrc.find("\\n@end", impl_pos) if impl_pos != -1 else -1
            if end_pos != -1:
                vcsrc = vcsrc[:end_pos] + "\\n" + extra_vc_methods + vcsrc[end_pos:]
            sdl_vc.write_text(vcsrc, encoding="utf-8")
            print("Patched SDL_uikitviewcontroller.m (foldable-only Portrait + prefersStatusBarHidden/prefersHomeIndicatorAutoHidden/edgesForExtendedLayout/viewWillTransitionToSize).")

sdl_modes = sdl_uikit.parent / "SDL_uikitmodes.m"
if sdl_modes.exists():
    umsrc = sdl_modes.read_text(encoding="utf-8")
    if "MARATHON_IOS_AIRPLAY_SCENE_FIX" not in umsrc:
        old_add_disp = '''bool UIKit_AddDisplay(UIScreen *uiscreen, bool send_event)
{
    UIScreenMode *uiscreenmode = uiscreen.currentMode;'''
        new_add_disp = '''bool UIKit_AddDisplay(UIScreen *uiscreen, bool send_event)
{
#ifndef SDL_PLATFORM_TVOS
    /* MARATHON_IOS_AIRPLAY_SCENE_FIX: skip secondary AirPlay/HDMI UIScreens in SDL display enumeration (prevents currentMode=nil / 0x0 crash) */
    if (uiscreen != [UIScreen mainScreen]) {
        return true;
    }
#endif
    UIScreenMode *uiscreenmode = uiscreen.currentMode;'''
        if old_add_disp in umsrc:
            umsrc = umsrc.replace(old_add_disp, new_add_disp, 1)
            sdl_modes.write_text(umsrc, encoding="utf-8")
            print("Patched SDL_uikitmodes.m (UIKit_AddDisplay skips secondary AirPlay/HDMI UIScreen).")

# 7. SDL_uikitmetalview.m: initialize Metal view with live UIWindowScene/computed frame & sync superview/window bounds in layoutSubviews
if sdl_metalview.exists():
    mvsrc = sdl_metalview.read_text(encoding="utf-8")
    if "MARATHON_IOS_METALVIEW_LAYOUT_FIX" not in mvsrc:
        assert '#import "SDL_uikitwindow.h"' in mvsrc, "Failed to locate SDL_uikitwindow.h import in SDL_uikitmetalview.m"
        mvsrc = mvsrc.replace(
            '#import "SDL_uikitwindow.h"',
            '#import "SDL_uikitvideo.h"\\n#import "SDL_uikitwindow.h"\\n#include <math.h>\\n#include <stdbool.h>\\nextern double MarathonIOS_GetEffectiveContentScale(double nativeScale) __attribute__((weak));\\nextern bool MarathonIOS_IsTVModeActive(void) __attribute__((weak));\\nextern bool MarathonIOS_GetDuoSeatedGameViewportRect(float* outX, float* outY, float* outW, float* outH) __attribute__((weak));',
            1
        )
        old_layout = '''- (void)layoutSubviews
{
    [super layoutSubviews];
    [self updateDrawableSize];
}'''
        new_layout = '''- (void)layoutSubviews
{
    /* MARATHON_IOS_METALVIEW_LAYOUT_FIX */
    [super layoutSubviews];
#ifndef SDL_PLATFORM_VISIONOS
    if (@available(iOS 13.0, tvOS 13.0, *)) {
        UIWindow *win = self.window;
        UIWindowScene *scene = win ? win.windowScene : nil;
        if (scene) {
            CGRect sceneBounds = scene.coordinateSpace.bounds;
            if (sceneBounds.size.width > 0 && sceneBounds.size.height > 0 &&
                !CGRectEqualToRect(win.frame, sceneBounds)) {
                win.frame = sceneBounds;
            }
        }
    }
    if (self.superview && CGAffineTransformIsIdentity(self.transform)) {
        CGRect targetFrame = self.superview.bounds;
        const BOOL isTVExtRoleLayout = (self.window != nil && self.window.windowScene != nil &&
                                        ![self.window.windowScene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]);
        const BOOL isTVExtLayout = (MarathonIOS_IsTVModeActive != NULL && MarathonIOS_IsTVModeActive() &&
                                    self.window != nil &&
                                    (isTVExtRoleLayout || (self.window.screen != nil && self.window.screen != [UIScreen mainScreen])));
        float duoX = 0.0f, duoY = 0.0f, duoW = 0.0f, duoH = 0.0f;
        if (!isTVExtLayout && MarathonIOS_GetDuoSeatedGameViewportRect != NULL &&
            MarathonIOS_GetDuoSeatedGameViewportRect(&duoX, &duoY, &duoW, &duoH)) {
            targetFrame = CGRectMake((CGFloat)duoX, (CGFloat)duoY, (CGFloat)duoW, (CGFloat)duoH);
        }
        if (targetFrame.size.width > 0 && targetFrame.size.height > 0 &&
            !CGRectEqualToRect(self.frame, targetFrame)) {
            self.frame = targetFrame;
        }
    }
#endif
    [self updateDrawableSize];
}'''
        assert old_layout in mvsrc, "Failed to locate layoutSubviews in SDL_uikitmetalview.m"
        mvsrc = mvsrc.replace(old_layout, new_layout, 1)

        old_update_drw = '''    size.width *= self.layer.contentsScale;
    size.height *= self.layer.contentsScale;'''
        new_update_drw = '''    CGFloat drawScale = self.layer.contentsScale;
    const BOOL isTVExtRole = (self.window != nil && self.window.windowScene != nil &&
                              ![self.window.windowScene.session.role isEqualToString:UIWindowSceneSessionRoleApplication]);
    const BOOL isTVExt = (MarathonIOS_IsTVModeActive != NULL && MarathonIOS_IsTVModeActive() &&
                          self.window != nil &&
                          (isTVExtRole || (self.window.screen != nil && self.window.screen != [UIScreen mainScreen])));
    if (!isTVExt && MarathonIOS_GetEffectiveContentScale != NULL) {
        drawScale = (CGFloat)MarathonIOS_GetEffectiveContentScale((double)drawScale);
    }
    size.width = round(size.width * drawScale);
    size.height = round(size.height * drawScale);
    if (isTVExt && size.width > 1920.0) {
        CGFloat factor = 1920.0 / size.width;
        size.width = 1920.0;
        size.height = round(size.height * factor);
    }'''
        assert old_update_drw in mvsrc, "Failed to locate updateDrawableSize scale multiply in SDL_uikitmetalview.m"
        mvsrc = mvsrc.replace(old_update_drw, new_update_drw, 1)

        old_init = '''        metalview = [[SDL_uikitmetalview alloc] initWithFrame:data.uiwindow.bounds
                                                        scale:scale];'''
        new_init = '''        CGRect viewFrame = data.uiwindow.bounds;
#ifndef SDL_PLATFORM_VISIONOS
        if (@available(iOS 13.0, tvOS 13.0, *)) {
            UIWindowScene *scene = data.uiwindow.windowScene;
            if (scene && scene.coordinateSpace.bounds.size.width > 0 && scene.coordinateSpace.bounds.size.height > 0) {
                viewFrame = scene.coordinateSpace.bounds;
                if (!CGRectEqualToRect(data.uiwindow.frame, viewFrame)) {
                    data.uiwindow.frame = viewFrame;
                }
            }
        }
        if (viewFrame.size.width <= 0 || viewFrame.size.height <= 0) {
            viewFrame = UIKit_ComputeViewFrame(window, data.uiwindow.screen);
        }
#endif
        metalview = [[SDL_uikitmetalview alloc] initWithFrame:viewFrame
                                                        scale:scale];'''
        assert old_init in mvsrc, "Failed to locate initWithFrame in SDL_uikitmetalview.m"
        mvsrc = mvsrc.replace(old_init, new_init, 1)
        sdl_metalview.write_text(mvsrc, encoding="utf-8")
        print("Patched SDL_uikitmetalview.m for LiveContainer scene-aligned frame + native contentsScale + scaled drawableSize.")

# 8. SDL_uikitwindow.m: patch UIKit_GetSupportedOrientations (unconditional Portrait on foldable Duo, Landscape-only on standard iPhones/iPads) + UIKit_ShowWindow rotation/bounds sync
if sdl_window.exists():
    wsrc = sdl_window.read_text(encoding="utf-8")
    if "MARATHON_IOS_WINDOW_ROTATION_FIX" not in wsrc:
        import re as _re_win
        wsrc = '#include <stdbool.h>\\nextern bool MarathonIOS_IsFoldableDevice(void) __attribute__((weak));\\n\\n' + wsrc

        # Directly patch UIKit_GetSupportedOrientations(SDL_Window *window) so SDL3 NEVER locks foldable Duo to Landscape via SDL_HINT_ORIENTATIONS or non-resizable window flags!
        m_gso = _re_win.search(r"(?:NSUInteger|UIInterfaceOrientationMask)\\s+UIKit_GetSupportedOrientations\\s*\\(\\s*SDL_Window\\s*\\*\\s*window\\s*\\)\\s*\\{", wsrc)
        if m_gso:
            insert_gso = '''
#if !defined(SDL_PLATFORM_TVOS) && !defined(SDL_PLATFORM_VISIONOS)
    /* MARATHON_IOS_DUO_ORIENTATION_FIX: allow Portrait unconditionally on foldable iPhone Duo (NEVER gated on HingeSt);
       strictly lock standard iPhones and all iPads/iPad mini to Landscape! */
    if ([UIDevice currentDevice].userInterfaceIdiom == UIUserInterfaceIdiomPhone &&
        MarathonIOS_IsFoldableDevice != NULL && MarathonIOS_IsFoldableDevice()) {
        return UIInterfaceOrientationMaskPortrait | UIInterfaceOrientationMaskLandscapeLeft | UIInterfaceOrientationMaskLandscapeRight;
    }
    return UIInterfaceOrientationMaskLandscape;
#endif'''
            wsrc = wsrc[:m_gso.end()] + insert_gso + wsrc[m_gso.end():]

        old_show = '''void UIKit_ShowWindow(SDL_VideoDevice *_this, SDL_Window *window)
{
    @autoreleasepool {
        SDL_UIKitWindowData *data = (__bridge SDL_UIKitWindowData *)window->internal;
        [data.uiwindow makeKeyAndVisible];'''
        new_show = '''void UIKit_ShowWindow(SDL_VideoDevice *_this, SDL_Window *window)
{
    @autoreleasepool {
        /* MARATHON_IOS_WINDOW_ROTATION_FIX */
        SDL_UIKitWindowData *data = (__bridge SDL_UIKitWindowData *)window->internal;
        [data.uiwindow makeKeyAndVisible];
#if !defined(SDL_PLATFORM_TVOS) && !defined(SDL_PLATFORM_VISIONOS)
        if (@available(iOS 16.0, *)) {
            [data.viewcontroller setNeedsUpdateOfSupportedInterfaceOrientations];
            UIWindowScene *scene = data.uiwindow.windowScene;
            const BOOL isFoldablePhone =
                ([UIDevice currentDevice].userInterfaceIdiom == UIUserInterfaceIdiomPhone &&
                 MarathonIOS_IsFoldableDevice != NULL && MarathonIOS_IsFoldableDevice());
            if (scene && !isFoldablePhone) {
                UIWindowSceneGeometryPreferencesIOS *prefs =
                    [[UIWindowSceneGeometryPreferencesIOS alloc] initWithInterfaceOrientations:UIInterfaceOrientationMaskLandscape];
                [scene requestGeometryUpdateWithPreferences:prefs errorHandler:^(NSError *error) {
                    (void)error;
                }];
            }
        }
        if (@available(iOS 13.0, *)) {
            UIWindowScene *scene = data.uiwindow.windowScene;
            if (scene) {
                CGRect sceneBounds = scene.coordinateSpace.bounds;
                if (sceneBounds.size.width > 0 && sceneBounds.size.height > 0 &&
                    !CGRectEqualToRect(data.uiwindow.frame, sceneBounds)) {
                    data.uiwindow.frame = sceneBounds;
                }
            }
        }
        [data.uiwindow setNeedsLayout];
        [data.uiwindow layoutIfNeeded];
#endif'''
        assert old_show in wsrc, "Failed to locate UIKit_ShowWindow in SDL_uikitwindow.m"
        wsrc = wsrc.replace(old_show, new_show, 1)
        sdl_window.write_text(wsrc, encoding="utf-8")
        print("Patched SDL_uikitwindow.m with foldable-only UIKit_GetSupportedOrientations + iOS 16+ Landscape geometry request + UIWindow frame sync.")

# 10. MarathonRecomp/gpu/texture_loader.cpp: PASS 1 (Bug 1) — Null-safe LoadTexture (DDS + STB) with fallback retry & bounds checks
#     Prevents SIGSEGV (_platform_memmove dst=0x0, size=131072) when uploadBuffer->map() returns nullptr under memory pressure!
if tex_loader_cpp.exists():
    tlsrc = tex_loader_cpp.read_text(encoding="utf-8")
    if "MARATHON_IOS_LOADTEXTURE_NULL_GUARD" not in tlsrc:
        old_tl_head = '''static bool LoadTexture(GuestTexture& texture, const uint8_t* data, size_t dataSize, RenderComponentMapping componentMapping)
{
    ddspp::Descriptor ddsDesc;
    if (ddspp::decode_header((unsigned char *)(data), ddsDesc) != ddspp::Error)'''
        new_tl_head = '''#if defined(MARATHON_IOS_PORT)
#include <cstdio>
extern "C" void MarathonIOS_LogLine(const char* tag, const char* msg);
#endif
// MARATHON_IOS_LOADTEXTURE_NULL_GUARD
static bool LoadTexture(GuestTexture& texture, const uint8_t* data, size_t dataSize, RenderComponentMapping componentMapping)
{
#if defined(MARATHON_IOS_PORT)
    if (data == nullptr || dataSize == 0)
    {
        MarathonIOS_LogLine("METAL_WARN", "LoadTexture: null or empty source buffer — skipping safely");
        return false;
    }
#endif
    ddspp::Descriptor ddsDesc;
    if (dataSize >= 128 && ddspp::decode_header((unsigned char *)(data), ddsDesc) != ddspp::Error)'''
        assert old_tl_head in tlsrc, "Failed to locate LoadTexture entry in gpu/texture_loader.cpp"
        tlsrc = tlsrc.replace(old_tl_head, new_tl_head, 1)

        old_tl_dds_upload = '''        auto uploadBuffer = Video::GetRenderDevice()->createBuffer(RenderBufferDesc::UploadBuffer(curDstOffset));
        auto mappedMemory = static_cast<uint8_t*>(uploadBuffer->map());

        for (auto& slice : slices)
        {
            const uint8_t* srcData = data + ddsDesc.headerSize + slice.srcOffset;
            uint8_t* dstData = mappedMemory + slice.dstOffset;

            if (slice.srcRowPitch == slice.dstRowPitch)
            {
                memcpy(dstData, srcData, slice.srcRowPitch * slice.rowCount * slice.depth);
            }
            else
            {
                for (size_t i = 0; i < slice.rowCount * slice.depth; i++)
                {
                    memcpy(dstData, srcData, slice.srcRowPitch);
                    srcData += slice.srcRowPitch;
                    dstData += slice.dstRowPitch;
                }
            }
        }'''
        new_tl_dds_upload = '''#if defined(MARATHON_IOS_PORT)
        if (texture.texture == nullptr || curDstOffset == 0)
        {
            MarathonIOS_LogLine("METAL_ERR", "LoadTexture(DDS): texture allocation failed or curDstOffset==0 — skipping safely");
            return false;
        }
#endif
        auto uploadBuffer = Video::GetRenderDevice()->createBuffer(RenderBufferDesc::UploadBuffer(curDstOffset));
        uint8_t* mappedMemory = (uploadBuffer != nullptr) ? static_cast<uint8_t*>(uploadBuffer->map()) : nullptr;
#if defined(MARATHON_IOS_PORT)
        if (mappedMemory == nullptr)
        {
            // Retry once with a fresh shared UploadBuffer (MetalBuffer ctor drains completed GPU releases on retry)
            uploadBuffer = Video::GetRenderDevice()->createBuffer(RenderBufferDesc::UploadBuffer(curDstOffset));
            mappedMemory = (uploadBuffer != nullptr) ? static_cast<uint8_t*>(uploadBuffer->map()) : nullptr;
        }
        if (mappedMemory == nullptr)
        {
            char errBuf[192];
            std::snprintf(errBuf, sizeof(errBuf),
                          "LoadTexture(DDS): uploadBuffer->map() returned NULL (bytes=%u, %ux%u) — skipping safely",
                          curDstOffset, ddsDesc.width, ddsDesc.height);
            MarathonIOS_LogLine("METAL_ERR", errBuf);
            return false;
        }
#endif

        for (auto& slice : slices)
        {
            const size_t srcBegin = static_cast<size_t>(ddsDesc.headerSize) + static_cast<size_t>(slice.srcOffset);
            const size_t sliceSrcBytes = static_cast<size_t>(slice.srcRowPitch) * static_cast<size_t>(slice.rowCount) * static_cast<size_t>(slice.depth);
            if (srcBegin > dataSize || sliceSrcBytes > (dataSize - srcBegin))
            {
#if defined(MARATHON_IOS_PORT)
                MarathonIOS_LogLine("METAL_WARN", "LoadTexture(DDS): truncated DDS slice exceeds dataSize — clamping safely");
#endif
                continue;
            }
            const uint8_t* srcData = data + srcBegin;
            uint8_t* dstData = mappedMemory + slice.dstOffset;

            if (slice.srcRowPitch == slice.dstRowPitch)
            {
                memcpy(dstData, srcData, sliceSrcBytes);
            }
            else
            {
                for (size_t i = 0; i < slice.rowCount * slice.depth; i++)
                {
                    memcpy(dstData, srcData, slice.srcRowPitch);
                    srcData += slice.srcRowPitch;
                    dstData += slice.dstRowPitch;
                }
            }
        }'''
        assert old_tl_dds_upload in tlsrc, "Failed to locate DDS uploadBuffer->map() in gpu/texture_loader.cpp"
        tlsrc = tlsrc.replace(old_tl_dds_upload, new_tl_dds_upload, 1)

        old_tl_stb_upload = '''        auto uploadBuffer = Video::GetRenderDevice()->createBuffer(RenderBufferDesc::UploadBuffer(slicePitch));
        auto mappedMemory = static_cast<uint8_t*>(uploadBuffer->map());

        if (rowPitch == (width * 4))'''
        new_tl_stb_upload = '''#if defined(MARATHON_IOS_PORT)
        if (texture.texture == nullptr || slicePitch == 0)
        {
            stbi_image_free(stbImage);
            MarathonIOS_LogLine("METAL_ERR", "LoadTexture(STB): texture allocation failed — skipping safely");
            return false;
        }
#endif
        auto uploadBuffer = Video::GetRenderDevice()->createBuffer(RenderBufferDesc::UploadBuffer(slicePitch));
        uint8_t* mappedMemory = (uploadBuffer != nullptr) ? static_cast<uint8_t*>(uploadBuffer->map()) : nullptr;
#if defined(MARATHON_IOS_PORT)
        if (mappedMemory == nullptr)
        {
            uploadBuffer = Video::GetRenderDevice()->createBuffer(RenderBufferDesc::UploadBuffer(slicePitch));
            mappedMemory = (uploadBuffer != nullptr) ? static_cast<uint8_t*>(uploadBuffer->map()) : nullptr;
        }
        if (mappedMemory == nullptr)
        {
            stbi_image_free(stbImage);
            char errBuf[192];
            std::snprintf(errBuf, sizeof(errBuf),
                          "LoadTexture(STB): uploadBuffer->map() returned NULL (bytes=%u, %dx%d) — skipping safely",
                          slicePitch, width, height);
            MarathonIOS_LogLine("METAL_ERR", errBuf);
            return false;
        }
#endif

        if (rowPitch == (width * 4))'''
        assert old_tl_stb_upload in tlsrc, "Failed to locate STB uploadBuffer->map() in gpu/texture_loader.cpp"
        tlsrc = tlsrc.replace(old_tl_stb_upload, new_tl_stb_upload, 1)

        tex_loader_cpp.write_text(tlsrc, encoding="utf-8")
        print("Patched MarathonRecomp/gpu/texture_loader.cpp with null-safe LoadTexture upload guards & retry.")

# 11. MarathonRecomp/gpu/pipeline_precompile.cpp: PASS 1 (Bug 4) — Eliminate 1077 MB/44s cold-boot diskwrites_resource burst
#     Cap background PSO compiler threads to 2 on iOS, skip bulk 1,487-PSO precompile on paravirtual/non-Apple6 GPUs
#     (on-demand compiles only used pipelines), and pace Apple6+ precompile during logos to avoid Metal shader cache write spikes.
if pipe_precompile_cpp.exists():
    ppsrc = pipe_precompile_cpp.read_text(encoding="utf-8")
    if "MARATHON_IOS_PSO_DISKWRITE_GUARD" not in ppsrc:
        old_pp_threads = '''static std::vector<std::unique_ptr<HostThread>> g_pipelineCompilerThreads = []()
    {
        size_t threadCount = std::max(2u, (std::thread::hardware_concurrency() * 2) / 3);'''
        new_pp_threads = '''// MARATHON_IOS_PSO_DISKWRITE_GUARD
#if defined(MARATHON_IOS_PORT)
#include <chrono>
extern "C" bool MarathonIOS_ShouldSkipBulkPipelinePrecompile(void);
extern "C" void MarathonIOS_LogLine(const char* tag, const char* msg);
#endif
static std::vector<std::unique_ptr<HostThread>> g_pipelineCompilerThreads = []()
    {
#if defined(MARATHON_IOS_PORT)
        size_t threadCount = 2u;
#else
        size_t threadCount = std::max(2u, (std::thread::hardware_concurrency() * 2) / 3);
#endif'''
        assert old_pp_threads in ppsrc, "Failed to locate g_pipelineCompilerThreads in gpu/pipeline_precompile.cpp"
        ppsrc = ppsrc.replace(old_pp_threads, new_pp_threads, 1)

        old_pp_loop = '''                for (auto pipelineState : g_pipelineStateCache)
                {'''
        new_pp_loop = '''#if defined(MARATHON_IOS_PORT)
                if (MarathonIOS_ShouldSkipBulkPipelinePrecompile())
                {
                    MarathonIOS_LogLine("METAL_INFO", "Skipping bulk 1487-PSO precompile on non-Apple6/Paravirtual GPU (on-demand PSOs active; avoids 1GB Metal cache diskwrite burst)");
                    type = PipelineTaskType::Null;
                    --g_pendingPipelineTaskCount;
                    break;
                }
                uint32_t iosPrecompileCount = 0u;
#endif
                for (auto pipelineState : g_pipelineStateCache)
                {
#if defined(MARATHON_IOS_PORT)
                    if (!App::s_isLoading && (++iosPrecompileCount & 3u) == 0u)
                    {
                        std::this_thread::sleep_for(std::chrono::milliseconds(2));
                    }
#endif'''
        assert old_pp_loop in ppsrc, "Failed to locate PrecompilePipelines loop in gpu/pipeline_precompile.cpp"
        ppsrc = ppsrc.replace(old_pp_loop, new_pp_loop, 1)

        pipe_precompile_cpp.write_text(ppsrc, encoding="utf-8")
        print("Patched MarathonRecomp/gpu/pipeline_precompile.cpp with iOS PSO disk-write burst & concurrency guard.")
PY_PLUME

echo "==> [8/8] Integrazione CMake iOS (FreeType/FFmpeg/NFD/CURL, Host Tools Override, Metal iOS SDK, SDL_main)..."
python3 - \\
  "\${UPSTREAM_DIR}/CMakeLists.txt" \\
  "\${UPSTREAM_DIR}/thirdparty/CMakeLists.txt" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/CMakeLists.txt" \\
  "\${UPSTREAM_DIR}/MarathonRecompLib/CMakeLists.txt" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/install/update_checker.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/main.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/mod/mod_loader.cpp" << 'PY_CMAKE'
import sys, pathlib

root_cm = pathlib.Path(sys.argv[1])
tp_cm = pathlib.Path(sys.argv[2])
app_cm = pathlib.Path(sys.argv[3])
lib_cm = pathlib.Path(sys.argv[4])
upd_cpp = pathlib.Path(sys.argv[5])
main_cpp = pathlib.Path(sys.argv[6])
mod_loader_cpp = pathlib.Path(sys.argv[7])

# 1. Root CMakeLists.txt: include iOS config BEFORE thirdparty/tools, split host tools vs iOS cross-compile
rsrc = root_cm.read_text(encoding="utf-8")
if "MARATHON_IOS_HOST_TOOLS_ONLY" not in rsrc:
    rsrc = rsrc.replace(
        'add_subdirectory(\${MARATHON_RECOMP_THIRDPARTY_ROOT})\\nadd_subdirectory(\${MARATHON_RECOMP_TOOLS_ROOT})',
        'option(MARATHON_IOS_HOST_TOOLS_ONLY "Build only macOS host tools" OFF)\\n'
        'include("\${CMAKE_SOURCE_DIR}/cmake/MarathonRecompIOS.cmake" OPTIONAL)\\n'
        'include("\${CMAKE_SOURCE_DIR}/cmake/iOSPortTarget.cmake" OPTIONAL)\\n'
        'if(NOT MARATHON_IOS_HOST_TOOLS_ONLY)\\n'
        '    add_subdirectory(\${MARATHON_RECOMP_THIRDPARTY_ROOT})\\n'
        'endif()\\n'
        'if(CMAKE_SYSTEM_NAME STREQUAL "iOS")\\n'
        '    marathon_setup_ios_host_tools()\\n'
        'else()\\n'
        '    add_subdirectory(\${MARATHON_RECOMP_TOOLS_ROOT})\\n'
        '    if(TARGET XenosRecomp)\\n'
        '        target_compile_definitions(XenosRecomp PRIVATE MARATHON_RECOMP)\\n'
        '    endif()\\n'
        'endif()'
    )
    rsrc = rsrc.replace(
        'add_subdirectory("MarathonRecompLib")\\nadd_subdirectory("MarathonRecomp")',
        'if(NOT MARATHON_IOS_HOST_TOOLS_ONLY)\\n'
        '    add_subdirectory("MarathonRecompLib")\\n'
        '    add_subdirectory("MarathonRecomp")\\n'
        'endif()'
    )
    root_cm.write_text(rsrc, encoding="utf-8")
    print("Patched root CMakeLists.txt for iOS FreeType/FFmpeg/NFD/CURL + host-tools split build.")

# 2. thirdparty/CMakeLists.txt: skip AppKit nativefiledialog-extended & desktop ffmpeg-core on iOS
tsrc = tp_cm.read_text(encoding="utf-8")
if "marathon_setup_ios_thirdparty" not in tsrc:
    tsrc = tsrc.replace(
        'add_subdirectory("\${MARATHON_RECOMP_THIRDPARTY_ROOT}/nativefiledialog-extended")',
        'if(NOT CMAKE_SYSTEM_NAME STREQUAL "iOS")\\n'
        '    add_subdirectory("\${MARATHON_RECOMP_THIRDPARTY_ROOT}/nativefiledialog-extended")\\n'
        'endif()'
    )
    tsrc = tsrc.replace(
        'add_subdirectory("\${MARATHON_RECOMP_THIRDPARTY_ROOT}/ffmpeg-core")',
        'if(CMAKE_SYSTEM_NAME STREQUAL "iOS")\\n'
        '    marathon_setup_ios_thirdparty()\\n'
        'else()\\n'
        '    add_subdirectory("\${MARATHON_RECOMP_THIRDPARTY_ROOT}/ffmpeg-core")\\n'
        'endif()'
    )
    tp_cm.write_text(tsrc, encoding="utf-8")
    print("Patched thirdparty/CMakeLists.txt to replace nativefiledialog-extended and ffmpeg-core on iOS.")

# 3. MarathonRecomp/CMakeLists.txt: SDL_MAIN_HANDLED, iOS OS sources + SKIP_PCH, iOS bundle, CURL stub, iPhoneOS metal SDK
asrc = app_cm.read_text(encoding="utf-8")
if "os/ios/ios_platform.mm" not in asrc:
    # 3a. Let SDL3 drive UIApplicationMain on iOS + unlock FMA/NEON vectorization (-ffp-model=precise) for host engine ONLY (recompiled PPC keeps strict FP!)
    asrc = asrc.replace(
        "    add_compile_options(-ffp-model=strict)",
        '    if (CMAKE_SYSTEM_NAME STREQUAL "iOS")\\n'
        '        add_compile_options(-ffp-model=precise)\\n'
        '    else()\\n'
        '        add_compile_options(-ffp-model=strict)\\n'
        '    endif()',
        1
    )
    asrc = asrc.replace(
        "add_compile_definitions(\\n    SDL_MAIN_HANDLED",
        'if (NOT CMAKE_SYSTEM_NAME STREQUAL "iOS")\\n'
        '    add_compile_definitions(SDL_MAIN_HANDLED)\\n'
        'endif()\\n'
        'add_compile_definitions('
    )
    # 3b. First elseif (APPLE): OS sources (abilita -fobjc-arc su tutti i .mm iOS per prevenire crash MRC al primo avvio!)
    asrc = asrc.replace(
        'elseif (APPLE)\\n    set(MARATHON_RECOMP_OS_CXX_SOURCES',
        'elseif (CMAKE_SYSTEM_NAME STREQUAL "iOS")\\n'
        '    set(MARATHON_RECOMP_OS_CXX_SOURCES\\n'
        '        "os/ios/ios_platform.mm"\\n'
        '        "os/ios/nfd_ios.mm"\\n'
        '        "os/ios/curl_ios_stub.mm"\\n'
        '        "os/ios/ios_virtual_controller.mm"\\n'
        '        "os/ios/ios_mod_manager.mm"\\n'
        '        "os/ios/ios_lossless_scaler.mm"\\n'
        '        "os/ios/ios_p2_server.mm"\\n'
        '        "os/ios/ios_cloud_save.mm"\\n'
        '    )\\n'
        '    set_source_files_properties(\${MARATHON_RECOMP_OS_CXX_SOURCES} PROPERTIES\\n'
        '        SKIP_PRECOMPILE_HEADERS ON\\n'
        '        COMPILE_OPTIONS "-fobjc-arc"\\n'
        '    )\\n'
        'elseif (APPLE)\\n    set(MARATHON_RECOMP_OS_CXX_SOURCES',
        1
    )
    # 3c. Second elseif (APPLE): add_executable MACOSX_BUNDLE without macOS icns/plist
    asrc = asrc.replace(
        'elseif (APPLE)\\n    # Create version number for app bundle.',
        'elseif (CMAKE_SYSTEM_NAME STREQUAL "iOS")\\n'
        '    add_executable(MarathonRecomp MACOSX_BUNDLE \${MARATHON_RECOMP_CXX_SOURCES})\\n'
        'elseif (APPLE)\\n    # Create version number for app bundle.',
        1
    )
    # 3d. Skip desktop find_package(CURL REQUIRED) on iOS (uses CURL::libcurl NSURLSession stub)
    asrc = asrc.replace(
        "find_package(CURL REQUIRED)",
        'if (NOT CMAKE_SYSTEM_NAME STREQUAL "iOS")\\n'
        '    find_package(CURL REQUIRED)\\n'
        'endif()'
    )
    # 3e. Compile helper Metal shaders with iPhoneOS SDK on iOS instead of macosx SDK
    asrc = asrc.replace(
        '    set(XCRUN_TOOL "/usr/bin/xcrun")',
        '    set(XCRUN_TOOL "/usr/bin/xcrun")\\n'
        '    if (CMAKE_SYSTEM_NAME STREQUAL "iOS")\\n'
        '        set(MARATHON_METAL_SDK "iphoneos")\\n'
        '        set(MARATHON_METAL_IOS_FLAG "-mios-version-min=${p.deploymentTarget}")\\n'
        '    else()\\n'
        '        set(MARATHON_METAL_SDK "macosx")\\n'
        '        set(MARATHON_METAL_IOS_FLAG "")\\n'
        '    endif()'
    )
    asrc = asrc.replace(
        "COMMAND \${XCRUN_TOOL} -sdk macosx metal -o \${MSL_FILE_OUT_PATH}.ir -c \${MSL_FILE_PATH}",
        "COMMAND \${XCRUN_TOOL} -sdk \${MARATHON_METAL_SDK} metal \${MARATHON_METAL_IOS_FLAG} -o \${MSL_FILE_OUT_PATH}.ir -c \${MSL_FILE_PATH}"
    )
    asrc = asrc.replace(
        "COMMAND \${XCRUN_TOOL} -sdk macosx metallib -o \${MSL_FILE_OUT_PATH}.metallib \${MSL_FILE_OUT_PATH}.ir",
        "COMMAND \${XCRUN_TOOL} -sdk \${MARATHON_METAL_SDK} metallib -o \${MSL_FILE_OUT_PATH}.metallib \${MSL_FILE_OUT_PATH}.ir"
    )
    asrc += '\\nif(COMMAND marathon_configure_ios_target)\\n    marathon_configure_ios_target(MarathonRecomp)\\nendif()\\n'
    app_cm.write_text(asrc, encoding="utf-8")
    print("Patched MarathonRecomp/CMakeLists.txt with iOS OS sources, bundle, CURL stub, and iPhoneOS Metal helper shaders.")

# 4. MarathonRecompLib/CMakeLists.txt: do not call target_compile_definitions on IMPORTED XenosRecomp + hide static PPC symbols on iOS
lsrc = lib_cm.read_text(encoding="utf-8")
lchanged = False
if 'NOT CMAKE_SYSTEM_NAME STREQUAL "iOS"' not in lsrc:
    lsrc = lsrc.replace(
        "target_compile_definitions(XenosRecomp PRIVATE MARATHON_RECOMP)",
        'if (NOT CMAKE_SYSTEM_NAME STREQUAL "iOS")\\n'
        '    target_compile_definitions(XenosRecomp PRIVATE MARATHON_RECOMP)\\n'
        'endif()'
    )
    lchanged = True
if "target_compile_options(MarathonRecompLib PRIVATE -fvisibility=hidden" not in lsrc:
    lsrc += (
        '\\nif (CMAKE_SYSTEM_NAME STREQUAL "iOS")\\n'
        '    target_compile_options(MarathonRecompLib PRIVATE -fvisibility=hidden $<$<CONFIG:Release>:-O3>)\\n'
        'endif()\\n'
    )
    lchanged = True
if lchanged:
    lib_cm.write_text(lsrc, encoding="utf-8")
    print("Patched MarathonRecompLib/CMakeLists.txt for IMPORTED XenosRecomp compatibility + -fvisibility=hidden -O3 on iOS.")

# 5. update_checker.cpp: std::system() is unavailable on iOS SDK -> use MarathonIOS_OpenURL
if upd_cpp.exists():
    usrc = upd_cpp.read_text(encoding="utf-8")
    if "MarathonIOS_OpenURL" not in usrc:
        usrc = usrc.replace(
            "#elif defined(__APPLE__)\\n    std::string command = \\"open \\" + std::string(VISIT_URL) + \\" &\\";\\n    std::system(command.c_str());",
            "#elif defined(MARATHON_IOS_PORT)\\n    MarathonIOS_OpenURL(VISIT_URL);\\n#elif defined(__APPLE__)\\n    std::string command = \\"open \\" + std::string(VISIT_URL) + \\" &\\";\\n    std::system(command.c_str());"
        )
        upd_cpp.write_text(usrc, encoding="utf-8")
        print("Patched install/update_checker.cpp to use MarathonIOS_OpenURL instead of unavailable std::system().")

# 6. main.cpp: include <SDL3/SDL_main.h> + writable Documents/MarathonRecomp cwd on iOS (fixes Feather read-only bundle!) + attach touch gamepad on game start
if main_cpp.exists():
    msrc = main_cpp.read_text(encoding="utf-8")
    if "SDL3/SDL_main.h" not in msrc:
        msrc = (
            "#if defined(MARATHON_IOS_PORT)\\n"
            "#include <SDL3/SDL_main.h>\\n"
            "#include <pthread/qos.h>\\n"
            "#include <ios_virtual_controller.h>\\n"
            "#endif\\n" + msrc
        )
        msrc = msrc.replace(
            "std::filesystem::current_path(os::process::GetExecutablePath().parent_path(), ec);",
            "#if defined(MARATHON_IOS_PORT)\\n"
            "        std::filesystem::current_path(os::process::GetWorkingDirectory(), ec);\\n"
            "#else\\n"
            "        std::filesystem::current_path(os::process::GetExecutablePath().parent_path(), ec);\\n"
            "#endif",
            1
        )
        msrc = msrc.replace(
            "    if (timeDifferenceSeconds > TimeBetweenUpdateChecksInSeconds)\\n"
            "    {\\n"
            "        UpdateChecker::initialize();\\n"
            "        UpdateChecker::start();\\n"
            "        Config::LastChecked = timeNow;\\n"
            "        Config::Save();\\n"
            "    }",
            "#if !defined(MARATHON_IOS_PORT)\\n"
            "    if (timeDifferenceSeconds > TimeBetweenUpdateChecksInSeconds)\\n"
            "    {\\n"
            "        UpdateChecker::initialize();\\n"
            "        UpdateChecker::start();\\n"
            "        Config::LastChecked = timeNow;\\n"
            "        Config::Save();\\n"
            "    }\\n"
            "#else\\n"
            "    // MARATHON_IOS_SKIP_DESKTOP_UPDATE_CHECK: evita il thread UpdateChecker desktop al primo avvio su LiveContainer\\n"
            "    (void)timeDifferenceSeconds;\\n"
            "    (void)timeNow;\\n"
            "#endif",
            1
        )
        msrc = msrc.replace(
            "    // TODO: Remove this when FPS change is supported.\\n    Config::FPS = 60;",
            "#if defined(MARATHON_IOS_PORT)\\n"
            "    // Strictly lock Sonic '06 guest simulation to 60 FPS (true 1x speed; 120 FPS uses 2x MetalFX FrameGen!)\\n"
            "    Config::FPS = 60;\\n"
            "    MarathonIOS_SetTargetFPS(60);\\n"
            "#else\\n"
            "    // TODO: Remove this when FPS change is supported.\\n"
            "    Config::FPS = 60;\\n"
            "#endif",
            1
        )
        msrc = msrc.replace(
            "    if (runInstallerWizard)",
            "#if defined(MARATHON_IOS_PORT)\\n"
            "    {\\n"
            "        char bootInfo[160];\\n"
            "        snprintf(bootInfo, sizeof(bootInfo), \\"memBase=%p installed=%d runInstaller=%d\\", (void*)g_memory.base, isGameInstalled ? 1 : 0, runInstallerWizard ? 1 : 0);\\n"
            "        MarathonIOS_LogLine(\\"BOOT\\", bootInfo);\\n"
            "        MarathonIOS_SetGuestMemoryBase(g_memory.base);\\n"
            "        // MARATHON_IOS_EARLY_HEAP_INIT: initialize g_userHeap before InstallerWizard starts g_renderThread\\n"
            "        // (prevents Frame-0 SIGSEGV in Heap::AllocPhysical on fresh Feather/LiveContainer installs).\\n"
            "        if (g_memory.base != nullptr)\\n"
            "            g_userHeap.Init();\\n"
            "    }\\n"
            "#endif\\n"
            "    if (runInstallerWizard)",
            1
        )
        msrc = msrc.replace(
            "    // ModLoader::Init();",
            "#if defined(MARATHON_IOS_PORT)\\n"
            "    // MARATHON_IOS_CHAOSLOADER_MODS: load mods from Documents/MarathonRecomp/mods (ChaosLoaderiOS compatible)\\n"
            "    ModLoader::Init();\\n"
            "#else\\n"
            "    // ModLoader::Init();\\n"
            "#endif",
            1
        )
        msrc = msrc.replace(
            "    KiSystemStartup();",
            "#if defined(MARATHON_IOS_PORT)\\n"
            "    pthread_set_qos_class_self_np(QOS_CLASS_USER_INTERACTIVE, 0);\\n"
            "    MarathonIOS_LogLine(\\"BOOT\\", \\"Starting KiSystemStartup()...\\");\\n"
            "#endif\\n"
            "    KiSystemStartup();",
            1
        )
        msrc = msrc.replace(
            "GuestThread::Start({ entry, 0, 0 });",
            "#if defined(MARATHON_IOS_PORT)\\n"
            "    MarathonIOS_LogLine(\\"BOOT\\", \\"Attaching Sonic '06 virtual controller and starting GuestThread...\\");\\n"
            "    MarathonIOS_AttachVirtualController(nullptr);\\n"
            "#endif\\n"
            "    GuestThread::Start({ entry, 0, 0 });",
            1
        )
        main_cpp.write_text(msrc, encoding="utf-8")
        print("Patched main.cpp: SDL3/SDL_main.h, writable iOS cwd, skip desktop UpdateChecker, ModLoader::Init(), boot diagnostics, and virtual controller attach.")

# 7. mod/mod_loader.cpp: headless ChaosLoaderiOS + Documents/MarathonRecomp/mods loader with O(1) case-insensitive APFS lookup + streaming Sonic '06 U8 .arc merger
if mod_loader_cpp.exists():
    mlsrc = mod_loader_cpp.read_text(encoding="utf-8")
    if "MARATHON_IOS_CHAOSLOADER_BRIDGE" not in mlsrc:
        assert '#include "mod_loader.h"' in mlsrc, "Failed to locate #include \\"mod_loader.h\\" in mod/mod_loader.cpp"
        mlsrc = mlsrc.replace(
            '#include "mod_loader.h"',
            '#include "mod_loader.h"\\n'
            '#if defined(MARATHON_IOS_PORT)\\n'
            '// MARATHON_IOS_CHAOSLOADER_BRIDGE\\n'
            '// MARATHON_IOS_U8_ARC_MERGER\\n'
            '#include <algorithm>\\n'
            '#include <array>\\n'
            '#include <atomic>\\n'
            '#include <cctype>\\n'
            '#include <cmath>\\n'
            '#include <cstdint>\\n'
            '#include <cstdio>\\n'
            '#include <cstring>\\n'
            '#include <fstream>\\n'
            '#include <memory>\\n'
            '#include <mutex>\\n'
            '#include <string>\\n'
            '#include <string_view>\\n'
            '#include <vector>\\n'
            '#include <ios_mod_manager.h>\\n'
            '#include <ios_virtual_controller.h>\\n'
            'std::string_view XamGetRootPath(const std::string_view& root);\\n'
            '#endif',
            1
        )
        old_mod_struct = '''struct Mod
{
    ModType type{};
    std::vector<std::filesystem::path> includeDirs;
    bool merge = false;
    ankerl::unordered_dense::set<std::filesystem::path> readOnly;
};'''
        new_mod_struct = '''struct Mod
{
    ModType type{};
    std::string name;
    std::vector<std::filesystem::path> includeDirs;
    bool merge = false;
    ankerl::unordered_dense::set<std::filesystem::path> readOnly;
#if defined(MARATHON_IOS_PORT)
    ankerl::unordered_dense::map<std::string, std::filesystem::path> fileIndex;
    ankerl::unordered_dense::set<std::string> readOnlyLower;
#endif
};'''
        assert old_mod_struct in mlsrc, "Failed to locate struct Mod in mod/mod_loader.cpp"
        mlsrc = mlsrc.replace(old_mod_struct, new_mod_struct, 1)

        old_g_mods = 'static std::vector<Mod> g_mods;'
        new_g_mods = '''static std::vector<Mod> g_mods;
#if defined(MARATHON_IOS_PORT)
namespace marathon_ios_mods
{
    inline std::atomic<uint64_t> g_modInitGeneration{ 0 };
    std::filesystem::path ResolveModPath(std::string_view root, const std::filesystem::path& fsPath, bool canBeMergedAr);
}
#endif'''
        assert old_g_mods in mlsrc, "Failed to locate static std::vector<Mod> g_mods; in mod/mod_loader.cpp"
        mlsrc = mlsrc.replace(old_g_mods, new_g_mods, 1)

        old_save_resolve = '''    if (root == "save")
    {
        if (!ModLoader::s_saveFilePath.empty())
        {
            if (path == "SYS-DATA")
                return ModLoader::s_saveFilePath;
            else
                return ModLoader::s_saveFilePath.parent_path() / path;
        }

        return {};
    }'''
        new_save_resolve = '''    if (root == "save")
    {
        if (!ModLoader::s_saveFilePath.empty())
        {
            if (path == "SYS-DATA" || path == "SonicNextSaveData.bin")
                return ModLoader::s_saveFilePath;
            else
                return ModLoader::s_saveFilePath.parent_path() / path;
        }

        return {};
    }'''
        assert old_save_resolve in mlsrc, "Failed to locate save root resolve in mod/mod_loader.cpp"
        mlsrc = mlsrc.replace(old_save_resolve, new_save_resolve, 1)

        old_cache_decl = '    thread_local xxHashMap<std::filesystem::path> s_cache;'
        new_cache_decl = '''    thread_local xxHashMap<std::filesystem::path> s_cache;
#if defined(MARATHON_IOS_PORT)
    thread_local uint64_t s_cacheGen = 0;
    const uint64_t curGen = marathon_ios_mods::g_modInitGeneration.load(std::memory_order_relaxed);
    if (s_cacheGen != curGen)
    {
        s_cache.clear();
        s_cacheGen = curGen;
    }
#endif'''
        assert old_cache_decl in mlsrc, "Failed to locate thread_local s_cache in mod/mod_loader.cpp"
        mlsrc = mlsrc.replace(old_cache_decl, new_cache_decl, 1)

        old_lookup_loop = '''    for (auto& mod : g_mods)
    {
        if (mod.type == ModType::UMM && mod.merge && canBeMerged && !mod.readOnly.contains(fsPath))
            continue;

        for (auto& includeDir : mod.includeDirs)
        {
            std::filesystem::path modPath = includeDir / fsPath;
            if (std::filesystem::exists(modPath))
                return s_cache.emplace(hash, modPath).first->second;
        }
    }'''
        new_lookup_loop = '''#if defined(MARATHON_IOS_PORT)
    std::filesystem::path resolved = marathon_ios_mods::ResolveModPath(root, fsPath, canBeMerged);
    return s_cache.emplace(hash, std::move(resolved)).first->second;
#else
    for (auto& mod : g_mods)
    {
        if (mod.type == ModType::UMM && mod.merge && canBeMerged && !mod.readOnly.contains(fsPath))
            continue;

        for (auto& includeDir : mod.includeDirs)
        {
            std::filesystem::path modPath = includeDir / fsPath;
            if (std::filesystem::exists(modPath))
                return s_cache.emplace(hash, modPath).first->second;
        }
    }
#endif'''
        assert old_lookup_loop in mlsrc, "Failed to locate mod lookup loop in mod/mod_loader.cpp"
        mlsrc = mlsrc.replace(old_lookup_loop, new_lookup_loop, 1)

        old_init_sig = 'void ModLoader::Init()\\n{'
        assert old_init_sig in mlsrc, "Failed to locate ModLoader::Init() in mod/mod_loader.cpp"
        ios_helpers_and_init = '''#if defined(MARATHON_IOS_PORT)
namespace marathon_ios_mods
{
    static constexpr uint32_t kU8Signature = 0x55AA382Du;
    static constexpr uint32_t kU8MaxNodes = 500000u;

    static std::string ToLowerAscii(std::string s)
    {
        std::transform(s.begin(), s.end(), s.begin(),
                       [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
        return s;
    }

    static std::string NormalizeRelPathLower(std::string rel)
    {
        std::replace(rel.begin(), rel.end(), '\\\\\\\\', '/');
        while (!rel.empty() && (rel.front() == ' ' || rel.front() == '\\\\t' || rel.front() == '"' || rel.front() == '\\\\''))
            rel.erase(rel.begin());
        while (!rel.empty() && (rel.back() == ' ' || rel.back() == '\\\\t' || rel.back() == '"' || rel.back() == '\\\\'' || rel.back() == '\\\\r'))
            rel.pop_back();
        while (!rel.empty() && rel.front() == '/')
            rel.erase(rel.begin());
        while (!rel.empty() && rel.back() == '/')
            rel.pop_back();
        return ToLowerAscii(std::move(rel));
    }

    static std::filesystem::path FindChildCaseInsensitive(const std::filesystem::path& dir,
                                                          std::string_view targetName)
    {
        std::error_code ec;
        std::filesystem::path direct = dir / std::u8string_view(reinterpret_cast<const char8_t*>(targetName.data()), targetName.size());
        if (std::filesystem::exists(direct, ec))
            return direct;
        std::string want = ToLowerAscii(std::string(targetName));
        for (const auto& entry : std::filesystem::directory_iterator(dir, std::filesystem::directory_options::skip_permission_denied, ec))
        {
            if (ToLowerAscii(entry.path().filename().string()) == want)
                return entry.path();
        }
        return {};
    }

    static std::filesystem::path ResolveRelativePathCaseInsensitive(const std::filesystem::path& baseDir,
                                                                    std::string rel)
    {
        std::replace(rel.begin(), rel.end(), '\\\\\\\\', '/');
        while (!rel.empty() && (rel.front() == '/' || rel.front() == ' '))
            rel.erase(rel.begin());
        while (!rel.empty() && (rel.back() == '/' || rel.back() == ' '))
            rel.pop_back();
        if (rel.empty() || rel == ".")
            return baseDir;

        std::filesystem::path cur = baseDir;
        size_t pos = 0;
        while (pos < rel.size())
        {
            size_t slash = rel.find('/', pos);
            std::string seg = (slash == std::string::npos) ? rel.substr(pos) : rel.substr(pos, slash - pos);
            pos = (slash == std::string::npos) ? rel.size() : slash + 1;
            if (seg.empty() || seg == ".")
                continue;
            if (seg == "..")
            {
                cur = cur.parent_path();
                continue;
            }
            std::filesystem::path matched = FindChildCaseInsensitive(cur, seg);
            if (matched.empty())
                return {};
            cur = std::move(matched);
        }
        return cur;
    }

    static inline uint32_t ReadBE32(const uint8_t* p)
    {
        return (static_cast<uint32_t>(p[0]) << 24) |
               (static_cast<uint32_t>(p[1]) << 16) |
               (static_cast<uint32_t>(p[2]) << 8) |
               static_cast<uint32_t>(p[3]);
    }

    static inline void WriteBE32(uint8_t* p, uint32_t v)
    {
        p[0] = static_cast<uint8_t>((v >> 24) & 0xFFu);
        p[1] = static_cast<uint8_t>((v >> 16) & 0xFFu);
        p[2] = static_cast<uint8_t>((v >> 8) & 0xFFu);
        p[3] = static_cast<uint8_t>(v & 0xFFu);
    }

    static inline uint64_t AlignUp32(uint64_t v)
    {
        return (v + 31ull) & ~31ull;
    }

    static inline void Fnv1a64Update(uint64_t& h, const void* data, size_t len)
    {
        const auto* bytes = static_cast<const uint8_t*>(data);
        for (size_t i = 0; i < len; ++i)
        {
            h ^= static_cast<uint64_t>(bytes[i]);
            h *= 1099511628211ull;
        }
    }

    static inline void Fnv1a64UpdateStr(uint64_t& h, std::string_view s)
    {
        Fnv1a64Update(h, s.data(), s.size());
        const uint8_t sep = 0xFFu;
        Fnv1a64Update(h, &sep, 1);
    }

    static inline void Fnv1a64UpdateU64(uint64_t& h, uint64_t v)
    {
        Fnv1a64Update(h, &v, sizeof(v));
    }

    static inline void HashFileMetadata(uint64_t& h, const std::filesystem::path& p)
    {
        Fnv1a64UpdateStr(h, p.generic_string());
        std::error_code ec;
        const uint64_t sz = std::filesystem::file_size(p, ec);
        Fnv1a64UpdateU64(h, ec ? 0ull : sz);
        ec.clear();
        const auto mtime = std::filesystem::last_write_time(p, ec);
        const uint64_t ticks = ec ? 0ull : static_cast<uint64_t>(mtime.time_since_epoch().count());
        Fnv1a64UpdateU64(h, ticks);
    }

    static std::mutex s_u8MergeMutex;

    struct U8Node
    {
        bool isDir = false;
        std::string name;
        std::string lowerName;
        std::filesystem::path srcPath;
        uint32_t srcOffset = 0;
        uint32_t srcLength = 0;
        uint32_t uncompressedSize = 0;
        std::vector<std::unique_ptr<U8Node>> children;
    };

    static bool HasU8Signature(const std::filesystem::path& arcPath)
    {
        std::ifstream f(arcPath, std::ios::binary);
        if (!f.is_open())
            return false;
        uint8_t sig[4] = {};
        f.read(reinterpret_cast<char*>(sig), sizeof(sig));
        return f.gcount() == 4 && ReadBE32(sig) == kU8Signature;
    }

    static bool OverlayU8Archive(const std::filesystem::path& arcPath,
                                 U8Node& rootDir,
                                 std::array<uint8_t, 16>& outHeaderExtra,
                                 bool captureHeaderExtra)
    {
        std::error_code ec;
        const uint64_t fileSize = std::filesystem::file_size(arcPath, ec);
        if (ec || fileSize < 32ull || fileSize > 0xFFFFFFFFull)
            return false;

        std::ifstream f(arcPath, std::ios::binary);
        if (!f.is_open())
            return false;

        uint8_t hdr[32] = {};
        f.read(reinterpret_cast<char*>(hdr), sizeof(hdr));
        if (f.gcount() != 32)
            return false;

        if (ReadBE32(hdr) != kU8Signature)
            return false;

        const uint32_t entriesOffset = ReadBE32(hdr + 4);
        const uint32_t entriesLength = ReadBE32(hdr + 8);
        if (entriesOffset < 32u || entriesLength < 16u ||
            static_cast<uint64_t>(entriesOffset) + static_cast<uint64_t>(entriesLength) > fileSize)
            return false;

        if (captureHeaderExtra)
            std::memcpy(outHeaderExtra.data(), hdr + 16, 16);

        std::vector<uint8_t> table(entriesLength);
        f.seekg(static_cast<std::streamoff>(entriesOffset), std::ios::beg);
        f.read(reinterpret_cast<char*>(table.data()), static_cast<std::streamsize>(entriesLength));
        if (static_cast<uint64_t>(f.gcount()) != entriesLength)
            return false;

        const uint32_t rootFlags = ReadBE32(table.data());
        const uint32_t rootType = (rootFlags >> 24) & 0xFFu;
        const uint32_t totalNodes = ReadBE32(table.data() + 8);
        if (rootType != 1u || totalNodes == 0u || totalNodes > kU8MaxNodes ||
            static_cast<uint64_t>(totalNodes) * 16ull > entriesLength)
            return false;

        const uint32_t strTableOff = totalNodes * 16u;

        auto readName = [&](uint32_t nameOff, std::string& outName) -> bool
        {
            const uint64_t start = static_cast<uint64_t>(strTableOff) + static_cast<uint64_t>(nameOff);
            if (start >= table.size())
                return false;
            size_t end = static_cast<size_t>(start);
            while (end < table.size() && table[end] != 0)
                ++end;
            outName.assign(reinterpret_cast<const char*>(table.data() + start), end - static_cast<size_t>(start));
            return true;
        };

        auto parseEntry = [&](auto& self, uint32_t idx, U8Node& targetDir, bool isRoot) -> uint32_t
        {
            if (idx >= totalNodes)
                return UINT32_MAX;

            const uint8_t* rec = table.data() + static_cast<size_t>(idx) * 16u;
            const uint32_t flags = ReadBE32(rec);
            const uint32_t offset = ReadBE32(rec + 4);
            const uint32_t length = ReadBE32(rec + 8);
            const uint32_t uncompSize = ReadBE32(rec + 12);

            const uint32_t type = (flags >> 24) & 0xFFu;
            const uint32_t nameOff = flags & 0x00FFFFFFu;

            std::string entryName;
            if (!readName(nameOff, entryName))
                return UINT32_MAX;

            if (!isRoot && entryName.empty())
            {
                if (type == 1u)
                    return (length > idx && length <= totalNodes) ? length : (idx + 1u);
                return idx + 1u;
            }

            if (type == 1u)
            {
                if (length <= idx || length > totalNodes)
                    return UINT32_MAX;

                U8Node* dirPtr = &targetDir;
                if (!isRoot)
                {
                    const std::string lowerName = ToLowerAscii(entryName);
                    U8Node* existing = nullptr;
                    size_t existingIdx = SIZE_MAX;
                    for (size_t i = 0; i < targetDir.children.size(); ++i)
                    {
                        if (targetDir.children[i]->lowerName == lowerName)
                        {
                            existing = targetDir.children[i].get();
                            existingIdx = i;
                            break;
                        }
                    }

                    if (existing && existing->isDir)
                    {
                        dirPtr = existing;
                    }
                    else
                    {
                        auto newDir = std::make_unique<U8Node>();
                        newDir->isDir = true;
                        newDir->name = std::move(entryName);
                        newDir->lowerName = lowerName;
                        dirPtr = newDir.get();
                        if (existingIdx != SIZE_MAX)
                            targetDir.children[existingIdx] = std::move(newDir);
                        else
                            targetDir.children.emplace_back(std::move(newDir));
                    }
                }

                uint32_t childIdx = idx + 1u;
                while (childIdx < length)
                {
                    const uint32_t nextIdx = self(self, childIdx, *dirPtr, false);
                    if (nextIdx == UINT32_MAX || nextIdx <= childIdx)
                        return UINT32_MAX;
                    childIdx = nextIdx;
                }
                return length;
            }
            else if (type == 0u)
            {
                if (length > 0u &&
                    static_cast<uint64_t>(offset) + static_cast<uint64_t>(length) > fileSize)
                    return UINT32_MAX;

                const std::string lowerName = ToLowerAscii(entryName);
                for (size_t i = 0; i < targetDir.children.size(); ++i)
                {
                    if (targetDir.children[i]->lowerName == lowerName)
                    {
                        if (!targetDir.children[i]->isDir)
                        {
                            // Preserve existing base entry casing while overriding payload
                            targetDir.children[i]->srcPath = arcPath;
                            targetDir.children[i]->srcOffset = offset;
                            targetDir.children[i]->srcLength = length;
                            targetDir.children[i]->uncompressedSize = uncompSize;
                        }
                        else
                        {
                            auto replacement = std::make_unique<U8Node>();
                            replacement->isDir = false;
                            replacement->name = std::move(entryName);
                            replacement->lowerName = lowerName;
                            replacement->srcPath = arcPath;
                            replacement->srcOffset = offset;
                            replacement->srcLength = length;
                            replacement->uncompressedSize = uncompSize;
                            targetDir.children[i] = std::move(replacement);
                        }
                        return idx + 1u;
                    }
                }

                auto fileNode = std::make_unique<U8Node>();
                fileNode->isDir = false;
                fileNode->name = std::move(entryName);
                fileNode->lowerName = lowerName;
                fileNode->srcPath = arcPath;
                fileNode->srcOffset = offset;
                fileNode->srcLength = length;
                fileNode->uncompressedSize = uncompSize;
                targetDir.children.emplace_back(std::move(fileNode));
                return idx + 1u;
            }

            return UINT32_MAX;
        };

        const uint32_t endIdx = parseEntry(parseEntry, 0u, rootDir, true);
        return endIdx == totalNodes;
    }

    static void SortU8Tree(U8Node& dir)
    {
        std::sort(dir.children.begin(), dir.children.end(),
                  [](const std::unique_ptr<U8Node>& a, const std::unique_ptr<U8Node>& b)
                  {
                      if (a->lowerName != b->lowerName)
                          return a->lowerName < b->lowerName;
                      return a->name < b->name;
                  });
        for (auto& child : dir.children)
        {
            if (child->isDir)
                SortU8Tree(*child);
        }
    }

    static bool WriteMergedU8Archive(const U8Node& rootDir,
                                     const std::array<uint8_t, 16>& baseHeaderExtra,
                                     const std::filesystem::path& outputPath,
                                     size_t& outFileCount,
                                     uint64_t& outTotalBytes)
    {
        struct FlatEntry
        {
            const U8Node* node = nullptr;
            uint32_t parentIndex = 0;
            uint32_t nextIndex = 0;
            uint32_t nameOffset = 0;
            uint32_t dataOffset = 0;
        };

        std::vector<FlatEntry> flat;
        std::string stringTable;
        bool hasData = false;
        bool anyCompressed = false;
        size_t fileCount = 0;

        auto flatten = [&](auto& self, const U8Node& node, uint32_t parentIndex, bool isRoot) -> void
        {
            const uint32_t myIndex = static_cast<uint32_t>(flat.size());
            FlatEntry fe;
            fe.node = &node;
            fe.parentIndex = isRoot ? 0u : parentIndex;
            fe.nameOffset = static_cast<uint32_t>(stringTable.size());
            if (!isRoot && !node.name.empty())
                stringTable.append(node.name);
            stringTable.push_back('\\\\0');
            flat.push_back(fe);

            if (node.isDir)
            {
                for (const auto& child : node.children)
                    self(self, *child, myIndex, false);
                flat[myIndex].nextIndex = static_cast<uint32_t>(flat.size());
            }
            else
            {
                hasData = true;
                ++fileCount;
                if (node.uncompressedSize != 0u)
                    anyCompressed = true;
            }
        };

        flatten(flatten, rootDir, 0u, true);
        if (flat.empty() || flat.size() > kU8MaxNodes || stringTable.size() > 0x00FFFFFFu)
            return false;

        const uint32_t entriesOffset = 0x20u;
        const uint64_t entriesLength64 = static_cast<uint64_t>(flat.size()) * 16ull + static_cast<uint64_t>(stringTable.size());
        if (entriesLength64 > 0xFFFFFFFFull)
            return false;
        const uint32_t entriesLength = static_cast<uint32_t>(entriesLength64);

        const uint64_t dataStart = hasData
            ? AlignUp32(static_cast<uint64_t>(entriesOffset) + entriesLength64)
            : (static_cast<uint64_t>(entriesOffset) + entriesLength64);
        if (dataStart > 0xFFFFFFFFull)
            return false;

        uint64_t curDataPos = dataStart;
        for (auto& fe : flat)
        {
            if (fe.node->isDir)
                continue;
            curDataPos = AlignUp32(curDataPos);
            if (curDataPos + static_cast<uint64_t>(fe.node->srcLength) > 0xFFFFFFFFull)
                return false;
            fe.dataOffset = static_cast<uint32_t>(curDataPos);
            curDataPos += static_cast<uint64_t>(fe.node->srcLength);
        }

        uint8_t header[32] = {};
        WriteBE32(header + 0, kU8Signature);
        WriteBE32(header + 4, entriesOffset);
        WriteBE32(header + 8, entriesLength);
        WriteBE32(header + 12, static_cast<uint32_t>(dataStart));

        bool extraAllZero = true;
        for (uint8_t b : baseHeaderExtra)
        {
            if (b != 0)
            {
                extraAllZero = false;
                break;
            }
        }
        if (!extraAllZero)
        {
            std::memcpy(header + 16, baseHeaderExtra.data(), 16);
        }
        else if (anyCompressed)
        {
            WriteBE32(header + 16, 0xE4F91200u);
            WriteBE32(header + 20, 0x00000402u);
        }
        else
        {
            WriteBE32(header + 24, 0xD03D6D01u);
            WriteBE32(header + 28, 0x00006301u);
        }

        std::filesystem::path tmpPath = outputPath;
        tmpPath += ".tmp";

        std::error_code ec;
        std::filesystem::create_directories(outputPath.parent_path(), ec);

        std::ofstream out(tmpPath, std::ios::binary | std::ios::trunc);
        if (!out.is_open())
            return false;

        out.write(reinterpret_cast<const char*>(header), sizeof(header));

        uint8_t rec[16] = {};
        for (const auto& fe : flat)
        {
            if (fe.node->isDir)
            {
                WriteBE32(rec + 0, (1u << 24) | (fe.nameOffset & 0x00FFFFFFu));
                WriteBE32(rec + 4, fe.parentIndex);
                WriteBE32(rec + 8, fe.nextIndex);
                WriteBE32(rec + 12, 0u);
            }
            else
            {
                WriteBE32(rec + 0, (0u << 24) | (fe.nameOffset & 0x00FFFFFFu));
                WriteBE32(rec + 4, fe.dataOffset);
                WriteBE32(rec + 8, fe.node->srcLength);
                WriteBE32(rec + 12, fe.node->uncompressedSize);
            }
            out.write(reinterpret_cast<const char*>(rec), sizeof(rec));
        }

        out.write(stringTable.data(), static_cast<std::streamsize>(stringTable.size()));
        if (!out.good())
        {
            out.close();
            std::filesystem::remove(tmpPath, ec);
            return false;
        }

        uint64_t outPos = static_cast<uint64_t>(entriesOffset) + entriesLength64;
        static constexpr char kZeroPad[32] = {};
        std::vector<char> copyBuf(256u * 1024u);
        std::ifstream srcStream;
        std::filesystem::path openSrcPath;

        for (const auto& fe : flat)
        {
            if (fe.node->isDir)
                continue;

            while (outPos < static_cast<uint64_t>(fe.dataOffset))
            {
                const size_t chunk = static_cast<size_t>(std::min<uint64_t>(sizeof(kZeroPad), static_cast<uint64_t>(fe.dataOffset) - outPos));
                out.write(kZeroPad, static_cast<std::streamsize>(chunk));
                outPos += chunk;
            }

            uint32_t remaining = fe.node->srcLength;
            if (remaining == 0u)
                continue;

            if (openSrcPath != fe.node->srcPath)
            {
                srcStream.close();
                srcStream.clear();
                srcStream.open(fe.node->srcPath, std::ios::binary);
                if (!srcStream.is_open())
                {
                    out.close();
                    std::filesystem::remove(tmpPath, ec);
                    return false;
                }
                openSrcPath = fe.node->srcPath;
            }

            srcStream.clear();
            srcStream.seekg(static_cast<std::streamoff>(fe.node->srcOffset), std::ios::beg);
            if (!srcStream.good())
            {
                out.close();
                std::filesystem::remove(tmpPath, ec);
                return false;
            }

            while (remaining > 0u)
            {
                const size_t toRead = static_cast<size_t>(std::min<uint32_t>(remaining, static_cast<uint32_t>(copyBuf.size())));
                srcStream.read(copyBuf.data(), static_cast<std::streamsize>(toRead));
                if (static_cast<size_t>(srcStream.gcount()) != toRead)
                {
                    out.close();
                    std::filesystem::remove(tmpPath, ec);
                    return false;
                }
                out.write(copyBuf.data(), static_cast<std::streamsize>(toRead));
                if (!out.good())
                {
                    out.close();
                    std::filesystem::remove(tmpPath, ec);
                    return false;
                }
                remaining -= static_cast<uint32_t>(toRead);
                outPos += toRead;
            }
        }

        out.flush();
        const bool ok = out.good();
        out.close();
        srcStream.close();
        if (!ok)
        {
            std::filesystem::remove(tmpPath, ec);
            return false;
        }

        std::filesystem::rename(tmpPath, outputPath, ec);
        if (ec)
        {
            std::filesystem::remove(tmpPath, ec);
            return false;
        }

        outFileCount = fileCount;
        outTotalBytes = outPos;
        return true;
    }

    static std::filesystem::path ResolveBaseArchivePath(std::string_view root, const std::string& lowerRel)
    {
        std::error_code ec;
        if (!root.empty())
        {
            const std::string_view mounted = XamGetRootPath(root);
            if (!mounted.empty())
            {
                std::filesystem::path mountedRoot(std::u8string_view(reinterpret_cast<const char8_t*>(mounted.data()), mounted.size()));
                std::filesystem::path candidate = ResolveRelativePathCaseInsensitive(mountedRoot, lowerRel);
                if (!candidate.empty() && std::filesystem::is_regular_file(candidate, ec))
                    return candidate;
            }
        }

        if (root.empty() || root == "game")
        {
            std::filesystem::path candidate = ResolveRelativePathCaseInsensitive(GetGamePath(), lowerRel);
            if (!candidate.empty() && std::filesystem::is_regular_file(candidate, ec))
                return candidate;
        }

        return {};
    }

    static std::string SanitizeCacheFilename(const std::string& lowerRel)
    {
        std::string name;
        const size_t slash = lowerRel.find_last_of('/');
        const std::string base = (slash == std::string::npos) ? lowerRel : lowerRel.substr(slash + 1);
        name.reserve(base.size());
        for (unsigned char c : base)
        {
            if (std::isalnum(c) || c == '_' || c == '-' || c == '.')
                name.push_back(static_cast<char>(c));
            else
                name.push_back('_');
        }
        return name.empty() ? std::string("merged.arc") : name;
    }

    static bool IsPathInModReadOnly(const Mod& mod, const std::string& lowerRel)
    {
        if (mod.readOnlyLower.empty() || lowerRel.empty())
            return false;
        if (mod.readOnlyLower.contains(lowerRel))
            return true;
        const size_t lastSlash = lowerRel.rfind('/');
        if (lastSlash != std::string::npos && lastSlash + 1 < lowerRel.size())
            return mod.readOnlyLower.contains(lowerRel.substr(lastSlash + 1));
        return false;
    }

    std::filesystem::path ResolveModPath(std::string_view root, const std::filesystem::path& fsPath, bool canBeMergedAr)
    {
        const std::string lowerRel = NormalizeRelPathLower(fsPath.generic_string());
        if (lowerRel.empty())
            return {};

        const bool isU8Arc = lowerRel.ends_with(".arc");

        struct ModHit
        {
            const Mod* mod;
            std::filesystem::path path;
        };
        std::vector<ModHit> hits;

        for (const auto& mod : g_mods)
        {
            if (mod.type == ModType::UMM && mod.merge && canBeMergedAr && !IsPathInModReadOnly(mod, lowerRel))
                continue;

            auto idxIt = mod.fileIndex.find(lowerRel);
            if (idxIt != mod.fileIndex.end())
            {
                if (!isU8Arc)
                    return idxIt->second;
                hits.push_back({ &mod, idxIt->second });
                continue;
            }

            for (const auto& includeDir : mod.includeDirs)
            {
                std::filesystem::path modPath = includeDir / fsPath;
                std::error_code ec;
                if (std::filesystem::is_regular_file(modPath, ec))
                {
                    if (!isU8Arc)
                        return modPath;
                    hits.push_back({ &mod, std::move(modPath) });
                    break;
                }
            }
        }

        if (hits.empty())
            return {};

        // If highest-priority mod explicitly marks this .arc as Read-only, replace vanilla directly without merging
        if (IsPathInModReadOnly(*hits[0].mod, lowerRel))
            return hits[0].path;

        // Build bottom-up merge stack: Vanilla Base .arc -> Lowest Priority Mod -> ... -> Highest Priority Mod
        std::vector<std::filesystem::path> sources;
        std::filesystem::path baseArc = ResolveBaseArchivePath(root, lowerRel);
        if (!baseArc.empty())
            sources.emplace_back(std::move(baseArc));
        for (size_t i = hits.size(); i-- > 0;)
            sources.emplace_back(hits[i].path);

        // Brand-new .arc provided by a single mod with no vanilla counterpart
        if (sources.size() <= 1)
            return hits[0].path;

        for (const auto& src : sources)
        {
            if (!HasU8Signature(src))
            {
                char msg[256];
                std::snprintf(msg, sizeof(msg), "Non-U8 arc fallback: %s", lowerRel.c_str());
                MarathonIOS_LogLine("MODS", msg);
                return hits[0].path;
            }
        }

        uint64_t keyHash = 14695981039346656037ull;
        Fnv1a64UpdateStr(keyHash, "U8MERGE_V1");
        Fnv1a64UpdateStr(keyHash, lowerRel);
        for (const auto& src : sources)
            HashFileMetadata(keyHash, src);

        const std::filesystem::path cacheDir = GetUserPath() / "mods" / ".merged_arc_cache";
        char hexKey[32];
        std::snprintf(hexKey, sizeof(hexKey), "%016llx_", static_cast<unsigned long long>(keyHash));
        const std::filesystem::path cachePath = cacheDir / (std::string(hexKey) + SanitizeCacheFilename(lowerRel));

        std::lock_guard<std::mutex> lock(s_u8MergeMutex);

        std::error_code ec;
        if (std::filesystem::is_regular_file(cachePath, ec) && std::filesystem::file_size(cachePath, ec) >= 32ull && !ec)
        {
            char msg[256];
            std::snprintf(msg, sizeof(msg), "Cached U8 arc: %s (sources=%zu)", lowerRel.c_str(), sources.size());
            MarathonIOS_LogLine("MODS", msg);
            return cachePath;
        }

        U8Node mergedRoot;
        mergedRoot.isDir = true;
        std::array<uint8_t, 16> baseExtra{};

        for (size_t s = 0; s < sources.size(); ++s)
        {
            if (!OverlayU8Archive(sources[s], mergedRoot, baseExtra, s == 0))
            {
                char msg[256];
                std::snprintf(msg, sizeof(msg), "U8 parse failed, fallback: %s", lowerRel.c_str());
                MarathonIOS_LogLine("MODS", msg);
                return hits[0].path;
            }
        }

        SortU8Tree(mergedRoot);

        size_t mergedFiles = 0;
        uint64_t mergedBytes = 0;
        if (!WriteMergedU8Archive(mergedRoot, baseExtra, cachePath, mergedFiles, mergedBytes))
        {
            char msg[256];
            std::snprintf(msg, sizeof(msg), "U8 write failed, fallback: %s", lowerRel.c_str());
            MarathonIOS_LogLine("MODS", msg);
            return hits[0].path;
        }

        char msg[280];
        std::snprintf(msg, sizeof(msg), "Merged U8 arc: %s (sources=%zu, files=%zu, %.1fMB)",
                      lowerRel.c_str(), sources.size(), mergedFiles,
                      static_cast<double>(mergedBytes) / (1024.0 * 1024.0));
        MarathonIOS_LogLine("MODS", msg);
        return cachePath;
    }

    static void SyncMergedArcCache(const std::filesystem::path& modsRoot)
    {
        const std::filesystem::path cacheDir = modsRoot / ".merged_arc_cache";
        std::error_code ec;
        if (g_mods.empty())
        {
            if (std::filesystem::exists(cacheDir, ec))
                std::filesystem::remove_all(cacheDir, ec);
            return;
        }

        uint64_t setHash = 14695981039346656037ull;
        Fnv1a64UpdateStr(setHash, "U8SET_V4");
        for (const auto& mod : g_mods)
        {
            Fnv1a64UpdateStr(setHash, mod.name);
            std::vector<std::string> roSorted(mod.readOnlyLower.begin(), mod.readOnlyLower.end());
            std::sort(roSorted.begin(), roSorted.end());
            for (const auto& ro : roSorted)
                Fnv1a64UpdateStr(setHash, ro);

            std::vector<std::pair<std::string, std::filesystem::path>> trackedEntries;
            for (const auto& kv : mod.fileIndex)
            {
                if (kv.first.ends_with(".arc"))
                    trackedEntries.emplace_back(kv.first, kv.second);
            }
            std::sort(trackedEntries.begin(), trackedEntries.end(),
                      [](const auto& a, const auto& b) { return a.first < b.first; });
            for (const auto& kv : trackedEntries)
            {
                Fnv1a64UpdateStr(setHash, kv.first);
                HashFileMetadata(setHash, kv.second);
            }
        }

        char newTag[24];
        std::snprintf(newTag, sizeof(newTag), "%016llx", static_cast<unsigned long long>(setHash));

        const std::filesystem::path stampPath = cacheDir / ".active_set_hash";
        std::string existingTag;
        {
            std::ifstream in(stampPath);
            if (in.is_open())
                std::getline(in, existingTag);
        }

        if (existingTag == newTag)
            return;

        if (std::filesystem::is_directory(cacheDir, ec))
        {
            for (const auto& entry : std::filesystem::directory_iterator(cacheDir, std::filesystem::directory_options::skip_permission_denied, ec))
            {
                const std::string fn = entry.path().filename().string();
                if (fn.ends_with(".arc") || fn.ends_with(".lub") || fn.ends_with(".tmp"))
                    std::filesystem::remove(entry.path(), ec);
            }
        }
        else
        {
            std::filesystem::create_directories(cacheDir, ec);
        }

        std::ofstream out(stampPath, std::ios::trunc);
        if (out.is_open())
            out << newTag << '\\\\n';
    }

    static bool IsMetadataOnlyModFile(const std::string& lowerRel)
    {
        if (lowerRel == "mod.ini" || lowerRel == "config.ini" || lowerRel == "configschema.json" ||
            lowerRel == "mod.json" || lowerRel == "readme.txt" || lowerRel == "readme.md" ||
            lowerRel == "changelog.txt" || lowerRel == "changelog.md" || lowerRel == "license.txt")
            return true;
        if (lowerRel.ends_with(".dll") || lowerRel.ends_with(".hmm") || lowerRel.ends_with(".ds_store"))
            return true;
        return false;
    }

    static void IndexModDirectoryFiles(Mod& mod, const std::filesystem::path& rootDir)
    {
        std::error_code ec;
        if (!std::filesystem::is_directory(rootDir, ec))
            return;

        for (auto it = std::filesystem::recursive_directory_iterator(
                 rootDir, std::filesystem::directory_options::skip_permission_denied, ec);
             !ec && it != std::filesystem::recursive_directory_iterator();
             it.increment(ec))
        {
            const std::string fname = it->path().filename().string();
            if (!fname.empty() && (fname[0] == '.' || fname == "__MACOSX"))
            {
                if (it->is_directory(ec))
                    it.disable_recursion_pending();
                continue;
            }
            if (!it->is_regular_file(ec))
                continue;

            std::filesystem::path rel = it->path().lexically_relative(rootDir);
            std::string lowerRel = ToLowerAscii(rel.generic_string());
            if (lowerRel.empty() || IsMetadataOnlyModFile(lowerRel))
                continue;

            mod.fileIndex.try_emplace(lowerRel, it->path());
        }
    }

    static void AddIncludeDirAndNestedRoots(Mod& mod, const std::filesystem::path& incDir)
    {
        std::error_code ec;
        if (incDir.empty() || !std::filesystem::is_directory(incDir, ec))
            return;

        auto addUnique = [&](const std::filesystem::path& dir)
        {
            for (const auto& existing : mod.includeDirs)
            {
                if (existing == dir)
                    return;
            }
            mod.includeDirs.emplace_back(dir);
            IndexModDirectoryFiles(mod, dir);
        };

        addUnique(incDir);

        // Many Sonic '06 mods pack files under game/xenon/..., game/win32/..., or disk/xenon/... without listing game/ as IncludeDir0
        for (const char* nested : { "game", "disk" })
        {
            std::filesystem::path sub = FindChildCaseInsensitive(incDir, nested);
            if (!sub.empty() && std::filesystem::is_directory(sub, ec))
            {
                if (!FindChildCaseInsensitive(sub, "xenon").empty() ||
                    !FindChildCaseInsensitive(sub, "win32").empty() ||
                    !FindChildCaseInsensitive(sub, "work").empty())
                {
                    addUnique(sub);
                }
            }
        }
    }

    static void ParseReadOnlyList(Mod& mod, const std::string& rawList)
    {
        if (rawList.empty())
            return;
        std::string_view split = rawList;
        while (!split.empty())
        {
            size_t comma = split.find(',');
            std::string_view item = (comma == std::string_view::npos) ? split : split.substr(0, comma);
            std::string normalized = NormalizeRelPathLower(std::string(item));
            if (!normalized.empty())
            {
                mod.readOnly.emplace(normalized);
                mod.readOnlyLower.emplace(std::move(normalized));
            }
            if (comma == std::string_view::npos)
                break;
            split.remove_prefix(comma + 1);
        }
    }

    static void LoadSingleModFolder(const std::filesystem::path& modDirectoryPath,
                                    const std::filesystem::path& explicitIniPath,
                                    bool& foundModSaveFilePath)
    {
        std::error_code ec;
        if (!std::filesystem::is_directory(modDirectoryPath, ec))
            return;

        std::filesystem::path modIniFilePath = explicitIniPath;
        if (modIniFilePath.empty())
            modIniFilePath = FindChildCaseInsensitive(modDirectoryPath, "mod.ini");

        Mod mod;
        mod.name = modDirectoryPath.filename().string();
        std::string modSaveFilePathU8;

        IniFile modIni;
        const bool hasIni = !modIniFilePath.empty() && modIni.read(modIniFilePath);
        if (hasIni)
        {
            std::string title = modIni.getString("Desc", "Title", modIni.getString("Details", "Name", ""));
            if (!title.empty())
                mod.name = title;

            const bool isUmm = modIni.contains("Details") || modIni.contains("Filesystem");
            if (isUmm)
            {
                mod.type = ModType::UMM;
                AddIncludeDirAndNestedRoots(mod, modDirectoryPath);
                mod.merge = modIni.getBool("Details", "Merge", modIni.getBool("Filesystem", "Merge", false));

                std::string readOnly = modIni.getString("Details", "Read-only", modIni.getString("Filesystem", "Read-only", std::string()));
                ParseReadOnlyList(mod, readOnly);

                if (!foundModSaveFilePath)
                    modSaveFilePathU8 = modIni.getString("Details", "Save", modIni.getString("Filesystem", "Save", std::string()));
            }

            std::string mainReadOnly = modIni.getString("Main", "Read-only", std::string());
            ParseReadOnlyList(mod, mainReadOnly);

            // Always honor HMM [Main] IncludeDir* (also supports hybrid Sonic '06 mods with both [Details] and [Main])
            const size_t includeDirCount = modIni.get<size_t>("Main", "IncludeDirCount", 0);
            if (includeDirCount > 0)
            {
                if (!isUmm)
                    mod.type = ModType::HMM;
                for (size_t j = 0; j < includeDirCount; ++j)
                {
                    std::string includeDirU8 = modIni.getString("Main", fmt::format("IncludeDir{}", j), "");
                    if (!includeDirU8.empty())
                    {
                        std::filesystem::path resolved = ResolveRelativePathCaseInsensitive(modDirectoryPath, includeDirU8);
                        if (!resolved.empty())
                            AddIncludeDirAndNestedRoots(mod, resolved);
                    }
                }
            }

            if (!foundModSaveFilePath && modSaveFilePathU8.empty())
                modSaveFilePathU8 = modIni.getString("Main", "SaveFile", std::string());

            // Fallback when mod.ini has no IncludeDir* (e.g. ChaosLoaderiOS generated mod.ini or loose mod folder)
            if (mod.includeDirs.empty())
            {
                mod.type = ModType::HMM;
                AddIncludeDirAndNestedRoots(mod, modDirectoryPath);
            }
        }
        else
        {
            // Loose mod folder with no mod.ini -> index the folder directly
            mod.type = ModType::HMM;
            AddIncludeDirAndNestedRoots(mod, modDirectoryPath);
        }

        if (!modSaveFilePathU8.empty())
        {
            std::replace(modSaveFilePathU8.begin(), modSaveFilePathU8.end(), '\\\\\\\\', '/');
            std::filesystem::path saveTarget = modDirectoryPath / std::u8string_view(reinterpret_cast<const char8_t*>(modSaveFilePathU8.c_str()));
            if (mod.type == ModType::HMM && saveTarget.extension().empty())
                saveTarget /= "SonicNextSaveData.bin";
            ModLoader::s_saveFilePath = std::move(saveTarget);
            foundModSaveFilePath = true;
        }

        if (!mod.includeDirs.empty())
            g_mods.emplace_back(std::move(mod));
    }

    static void ApplyModCodes(const std::vector<std::string>& codes)
    {
        if (codes.empty())
            return;
        for (auto& def : g_configDefinitions)
        {
            if (!def->IsHidden() || def->GetSection() != "Codes")
                continue;
            for (const auto& code : codes)
            {
                if (def->GetName() == code)
                {
                    LOGFN_UTILITY("Loading mod code: \\\\"{}\\\\"", code);
                    *static_cast<bool*>(const_cast<void*>(def->GetValue())) = true;
                    break;
                }
            }
        }
    }

    struct ChaosProfileCollector
    {
        std::vector<std::string> enabledMods;
        std::vector<std::string> enabledCodes;
    };

    static void OnChaosEnabledMod(const char* value, void* userData)
    {
        if (value && value[0] != '\\\\0' && userData)
            static_cast<ChaosProfileCollector*>(userData)->enabledMods.emplace_back(value);
    }

    static void OnChaosEnabledCode(const char* value, void* userData)
    {
        if (value && value[0] != '\\\\0' && userData)
            static_cast<ChaosProfileCollector*>(userData)->enabledCodes.emplace_back(value);
    }
}

void ModLoader::Init()
{
    using namespace marathon_ios_mods;
    g_mods.clear();
    MarathonIOS_SetModRuntimeState(false, 0u, 0u);
    g_modInitGeneration.fetch_add(1, std::memory_order_relaxed);
    MarathonIOS_EnsureModsDirectory();

    const std::filesystem::path& userPath = GetUserPath();
    const std::filesystem::path modsRoot = userPath / "mods";
    std::error_code ec;
    std::filesystem::create_directories(modsRoot, ec);

    bool foundModSaveFilePath = false;
    std::string activeSource = "None";
    std::vector<std::string> enabledCodes;

    // 1. Optional upstream cpkredir.ini + ModsDb.ini compatibility
    IniFile configIni;
    bool hasCpkRedir = configIni.read(userPath / "cpkredir.ini") || configIni.read(GetGamePath() / "cpkredir.ini");
    if (hasCpkRedir && configIni.getBool("CPKREDIR", "Enabled", true))
    {
        if (configIni.getBool("CPKREDIR", "EnableSaveFileRedirection", false))
        {
            std::string saveFilePathU8 = configIni.getString("CPKREDIR", "SaveFileFallback", "");
            if (!saveFilePathU8.empty())
                ModLoader::s_saveFilePath = std::u8string_view(reinterpret_cast<const char8_t*>(saveFilePathU8.c_str()));
            else
                ModLoader::s_saveFilePath = userPath / "mlsave";
            ModLoader::s_saveFilePath /= "SonicNextSaveData.bin";
        }
        if (configIni.getString("CPKREDIR", "LogType", std::string()) == "console")
        {
            os::process::ShowConsole();
            s_isLogTypeConsole = true;
        }
        std::string modsDbIniPathU8 = configIni.getString("CPKREDIR", "ModsDbIni", "");
        if (!modsDbIniPathU8.empty())
        {
            std::replace(modsDbIniPathU8.begin(), modsDbIniPathU8.end(), '\\\\\\\\', '/');
            std::filesystem::path dbPath(std::u8string_view(reinterpret_cast<const char8_t*>(modsDbIniPathU8.c_str())));
            if (dbPath.is_relative())
                dbPath = userPath / dbPath;
            IniFile modsDbIni;
            if (modsDbIni.read(dbPath))
            {
                activeSource = "cpkredir.ini";
                const size_t activeModCount = modsDbIni.get<size_t>("Main", "ActiveModCount", 0);
                for (size_t i = 0; i < activeModCount; ++i)
                {
                    std::string modId = modsDbIni.getString("Main", fmt::format("ActiveMod{}", i), "");
                    if (modId.empty()) continue;
                    std::string modIniU8 = modsDbIni.getString("Mods", modId, "");
                    if (modIniU8.empty()) continue;
                    std::replace(modIniU8.begin(), modIniU8.end(), '\\\\\\\\', '/');
                    std::filesystem::path iniPath(std::u8string_view(reinterpret_cast<const char8_t*>(modIniU8.c_str())));
                    if (iniPath.is_relative())
                        iniPath = dbPath.parent_path() / iniPath;
                    LoadSingleModFolder(iniPath.parent_path(), iniPath, foundModSaveFilePath);
                }
                const size_t codeCount = modsDbIni.get<size_t>("Codes", "CodeCount", 0);
                for (size_t i = 0; i < codeCount; ++i)
                {
                    std::string codeName = modsDbIni.getString("Codes", fmt::format("Code{}", i), "");
                    if (!codeName.empty()) enabledCodes.emplace_back(std::move(codeName));
                }
            }
        }
    }

    // 2. ChaosLoaderiOS profile (mods/.modloader/profiles/profiles.json + Default.json, or ModsConfig.toml)
    if (activeSource == "None")
    {
        ChaosProfileCollector collector;
        char sourceLabel[64] = {};
        std::string userRootStr = userPath.string();
        if (MarathonIOS_LoadChaosLoaderProfile(userRootStr.c_str(),
                                               &OnChaosEnabledMod,
                                               &OnChaosEnabledCode,
                                               &collector,
                                               sourceLabel,
                                               sizeof(sourceLabel)))
        {
            activeSource = (sourceLabel[0] != '\\\\0') ? std::string(sourceLabel) : std::string("ChaosLoaderiOS");
            for (const auto& folderName : collector.enabledMods)
            {
                std::filesystem::path modDir = FindChildCaseInsensitive(modsRoot, folderName);
                if (!modDir.empty())
                    LoadSingleModFolder(modDir, {}, foundModSaveFilePath);
            }
            enabledCodes = std::move(collector.enabledCodes);
        }
    }

    // 3. Direct mods/ModsDb.ini (without cpkredir.ini)
    if (activeSource == "None")
    {
        std::filesystem::path directDb = FindChildCaseInsensitive(modsRoot, "ModsDb.ini");
        IniFile modsDbIni;
        if (!directDb.empty() && modsDbIni.read(directDb))
        {
            activeSource = "ModsDb.ini";
            const size_t activeModCount = modsDbIni.get<size_t>("Main", "ActiveModCount", 0);
            for (size_t i = 0; i < activeModCount; ++i)
            {
                std::string modId = modsDbIni.getString("Main", fmt::format("ActiveMod{}", i), "");
                if (modId.empty()) continue;
                std::string modIniU8 = modsDbIni.getString("Mods", modId, "");
                if (modIniU8.empty()) continue;
                std::replace(modIniU8.begin(), modIniU8.end(), '\\\\\\\\', '/');
                std::filesystem::path iniPath(std::u8string_view(reinterpret_cast<const char8_t*>(modIniU8.c_str())));
                if (iniPath.is_relative())
                    iniPath = modsRoot / iniPath;
                if (!std::filesystem::exists(iniPath, ec))
                {
                    // Handle Windows absolute path in ModsDb.ini by matching the parent folder name inside mods/
                    std::filesystem::path modDir = FindChildCaseInsensitive(modsRoot, iniPath.parent_path().filename().string());
                    if (!modDir.empty())
                        LoadSingleModFolder(modDir, {}, foundModSaveFilePath);
                }
                else
                {
                    LoadSingleModFolder(iniPath.parent_path(), iniPath, foundModSaveFilePath);
                }
            }
            const size_t codeCount = modsDbIni.get<size_t>("Codes", "CodeCount", 0);
            for (size_t i = 0; i < codeCount; ++i)
            {
                std::string codeName = modsDbIni.getString("Codes", fmt::format("Code{}", i), "");
                if (!codeName.empty()) enabledCodes.emplace_back(std::move(codeName));
            }
        }
    }

    // 4. Zero-config auto-discovery: load all subfolders directly inside Documents/MarathonRecomp/mods/
    if (activeSource == "None")
    {
        std::vector<std::filesystem::path> discoveredDirs;
        for (const auto& entry : std::filesystem::directory_iterator(modsRoot, std::filesystem::directory_options::skip_permission_denied, ec))
        {
            if (!entry.is_directory(ec)) continue;
            const std::string fname = entry.path().filename().string();
            if (fname.empty() || fname[0] == '.' || fname == "__MACOSX") continue;
            discoveredDirs.emplace_back(entry.path());
        }
        std::sort(discoveredDirs.begin(), discoveredDirs.end());
        if (!discoveredDirs.empty())
        {
            activeSource = "AutoScan";
            for (const auto& dir : discoveredDirs)
                LoadSingleModFolder(dir, {}, foundModSaveFilePath);
        }
    }

    ApplyModCodes(enabledCodes);
    SyncMergedArcCache(modsRoot);

    size_t totalIndexedFiles = 0;
    std::string namesSummary;
    for (size_t i = 0; i < g_mods.size(); ++i)
    {
        totalIndexedFiles += g_mods[i].fileIndex.size();
        if (i < 6)
        {
            if (!namesSummary.empty()) namesSummary += ", ";
            namesSummary += g_mods[i].name;
        }
    }
    if (g_mods.size() > 6)
        namesSummary += fmt::format(" (+{} more)", g_mods.size() - 6);

    MarathonIOS_SetModRuntimeState(!g_mods.empty(), static_cast<uint32_t>(g_mods.size()), static_cast<uint32_t>(totalIndexedFiles));

    char modLog[320];
    std::snprintf(modLog, sizeof(modLog), "source=%s active=%zu files=%zu%s%s",
                  activeSource.c_str(), g_mods.size(), totalIndexedFiles,
                  namesSummary.empty() ? "" : " -> ", namesSummary.c_str());
    MarathonIOS_LogLine("MODS", modLog);
}
#else
void ModLoader::Init()
{'''
        mlsrc = mlsrc.replace(old_init_sig, ios_helpers_and_init, 1)
        mlsrc += '\\n#endif // MARATHON_IOS_PORT\\n'
        mod_loader_cpp.write_text(mlsrc, encoding="utf-8")
        print("Patched mod/mod_loader.cpp: headless ChaosLoaderiOS + streaming Sonic '06 U8 .arc merger + O(1) case-insensitive APFS index.")
PY_CMAKE

echo "==> [8b/8] Ultrawide / Widescreen Fix (Cutscenes Hor+ / EventCamera, Loading & Interlude CSDs, Pre-rendered WMV/SFD Movies)..."
python3 - \\
  "\${UPSTREAM_DIR}/MarathonRecomp/user/config_def.h" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/ui/black_bar.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/patches/loading_patches.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/patches/aspect_ratio_patches.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/gpu/video.cpp" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/patches/csd_modifier_manager.h" \\
  "\${UPSTREAM_DIR}/MarathonRecomp/patches/csd_modifier_manager.cpp" << 'PY_ULTRAWIDE'
import sys, pathlib

cfg_def = pathlib.Path(sys.argv[1])
black_bar_cpp = pathlib.Path(sys.argv[2])
loading_cpp = pathlib.Path(sys.argv[3])
aspect_cpp = pathlib.Path(sys.argv[4])
video_cpp = pathlib.Path(sys.argv[5])
csd_mgr_h = pathlib.Path(sys.argv[6])
csd_mgr_cpp = pathlib.Path(sys.argv[7])

# 1. user/config_def.h: default CutsceneAspectRatio to Unlocked on iOS so ultrawide cutscenes work out of the box
if cfg_def.exists():
    dsrc = cfg_def.read_text(encoding="utf-8")
    if "MARATHON_IOS_ULTRAWIDE_CUTSCENE_DEFAULT" not in dsrc:
        old_cut_def = 'CONFIG_DEFINE_ENUM_LOCALISED("Video", ECutsceneAspectRatio, CutsceneAspectRatio, ECutsceneAspectRatio::Original, false);'
        new_cut_def = (
            '// MARATHON_IOS_ULTRAWIDE_CUTSCENE_DEFAULT\\n'
            '#if defined(MARATHON_IOS_PORT)\\n'
            'CONFIG_DEFINE_ENUM_LOCALISED("Video", ECutsceneAspectRatio, CutsceneAspectRatio, ECutsceneAspectRatio::Unlocked, false);\\n'
            '#else\\n'
            'CONFIG_DEFINE_ENUM_LOCALISED("Video", ECutsceneAspectRatio, CutsceneAspectRatio, ECutsceneAspectRatio::Original, false);\\n'
            '#endif'
        )
        assert old_cut_def in dsrc, "Failed to locate CutsceneAspectRatio definition in user/config_def.h"
        dsrc = dsrc.replace(old_cut_def, new_cut_def, 1)
        cfg_def.write_text(dsrc, encoding="utf-8")
        print("Patched user/config_def.h: CutsceneAspectRatio defaults to Unlocked on iOS.")

# 2. ui/black_bar.cpp: prevent stale black pillarboxes from remaining stuck during App::s_isLoading when ultrawide is active
if black_bar_cpp.exists():
    bsrc = black_bar_cpp.read_text(encoding="utf-8")
    if "MARATHON_IOS_ULTRAWIDE_FIX" not in bsrc:
        assert '#include <app.h>' in bsrc, "Failed to locate #include <app.h> in ui/black_bar.cpp"
        bsrc = bsrc.replace(
            '#include <app.h>',
            '#include <app.h>\\n#if defined(MARATHON_IOS_PORT)\\n#include <user/config.h>\\n#endif',
            1
        )
        old_bb_vis = '    if (!g_isVisible)\\n        return;'
        new_bb_vis = '''#if defined(MARATHON_IOS_PORT)
    // MARATHON_IOS_ULTRAWIDE_FIX: Clear stale black pillarboxes during loading/interlude screens when ultrawide is active.
    if (App::s_isLoading && Config::AspectRatio != EAspectRatio::Original && g_aspectRatio > WIDE_ASPECT_RATIO)
    {
        g_isVisible = false;
        g_isEdgeFade = false;
        s_margin = 0.0f;
        return;
    }
#endif

    if (!g_isVisible)
        return;'''
        assert old_bb_vis in bsrc, "Failed to locate g_isVisible guard in ui/black_bar.cpp"
        bsrc = bsrc.replace(old_bb_vis, new_bb_vis, 1)
        black_bar_cpp.write_text(bsrc, encoding="utf-8")
        print("Patched ui/black_bar.cpp: cleared stale pillarboxes during loading screens in ultrawide mode.")

# 3. patches/loading_patches.cpp: hide stale black bars as soon as loading thread starts when ultrawide is active
if loading_cpp.exists():
    lsrc = loading_cpp.read_text(encoding="utf-8")
    if "MARATHON_IOS_ULTRAWIDE_FIX" not in lsrc:
        assert '#include <app.h>' in lsrc, "Failed to locate #include <app.h> in patches/loading_patches.cpp"
        lsrc = lsrc.replace(
            '#include <app.h>',
            '#include <app.h>\\n#if defined(MARATHON_IOS_PORT)\\n#include <ios_lossless_scaler.h>\\n#include <ios_mod_manager.h>\\n#include <patches/aspect_ratio_patches.h>\\n#include <ui/black_bar.h>\\n#endif',
            1
        )
        old_load_start = '    App::s_isLoading = true;'
        new_load_start = '''    App::s_isLoading = true;
#if defined(MARATHON_IOS_PORT)
    // MARATHON_IOS_ULTRAWIDE_FIX: Ensure loading/interlude screens never inherit stale 16:9 black bars in ultrawide.
    if (Config::AspectRatio != EAspectRatio::Original && g_aspectRatio > WIDE_ASPECT_RATIO)
        BlackBar::Hide();
    // Phase 3 Mod Stage-Transition Reset: restore Tier 0 full scale & clear emergency render-skip between stages (vanilla untouched).
    if (MarathonIOS_IsModRuntimeActive())
        MarathonIOS_NotifyModStageTransition();
#endif'''
        assert old_load_start in lsrc, "Failed to locate App::s_isLoading = true in patches/loading_patches.cpp"
        lsrc = lsrc.replace(old_load_start, new_load_start, 1)
        loading_cpp.write_text(lsrc, encoding="utf-8")
        print("Patched patches/loading_patches.cpp: hid stale black bars on loading start in ultrawide.")

# 3b. patches/csd_modifier_manager.{h,cpp} (upstream PR #509/#511+): track ultrawide CSD category & foreground UI cast flags per project node
if csd_mgr_h.exists() and csd_mgr_cpp.exists():
    mhsrc = csd_mgr_h.read_text(encoding="utf-8")
    if "FindNodeUltrawideCategory" not in mhsrc:
        old_decl = '    static CsdModifier* FindNodeModifier(uint32_t in_data);'
        new_decl = '''    static CsdModifier* FindNodeModifier(uint32_t in_data);
#if defined(MARATHON_IOS_PORT)
    static uint8_t FindNodeUltrawideCategory(uint32_t in_data);
    static bool IsNodeUltrawideForeground(uint32_t in_data);
#endif'''
        assert old_decl in mhsrc, "Failed to locate FindNodeModifier declaration in patches/csd_modifier_manager.h"
        mhsrc = mhsrc.replace(old_decl, new_decl, 1)
        csd_mgr_h.write_text(mhsrc, encoding="utf-8")
        print("Patched patches/csd_modifier_manager.h: exposed FindNodeUltrawideCategory & IsNodeUltrawideForeground.")

    mcsrc = csd_mgr_cpp.read_text(encoding="utf-8")
    if "FindNodeUltrawideCategory" not in mcsrc:
        old_info = '    std::map<const void*, XXH64_hash_t> Paths{};'
        new_info = '''    std::map<const void*, XXH64_hash_t> Paths{};
#if defined(MARATHON_IOS_PORT)
    std::map<const void*, uint8_t> UltrawideCategories{};
    std::map<const void*, bool> UltrawideForegroundNodes{};
#endif'''
        assert old_info in mcsrc, "Failed to locate CsdProjectInfo::Paths in patches/csd_modifier_manager.cpp"
        mcsrc = mcsrc.replace(old_info, new_info, 1)

        old_emp = '    rProject.Paths[in_pKey] = hash;'
        new_emp = '''    rProject.Paths[in_pKey] = hash;
#if defined(MARATHON_IOS_PORT)
    // True Ultrawide Loading Screen Classification:
    //   1 = sprite/loading/ or sprite/nowloading/
    //   2 = sprite/interlude/map_twn/ (Hub/Soleanna stage loading: backdrop uniform cover, minimap/title 1:1)
    //   3 = sprite/interlude/ (non-tips), sprite/stagetitle/, sprite/stage_title/, sprite/stage/ (Action stage loading e.g. Aquatic Base: backdrop uniform cover, UI 1:1)
    //   4 = sprite/background/
    //   5 = sprite/interlude/tips_x/* (Character loading: Silver/Sonic/Shadow — strict 1:1 centered on OLED black, NEVER stretched or cropped)
    auto toLowerCopy = [](std::string_view sv) -> std::string {
        std::string out;
        out.reserve(sv.size());
        for (const char ch : sv)
            out.push_back((ch >= 'A' && ch <= 'Z') ? static_cast<char>(ch - 'A' + 'a') : ch);
        return out;
    };
    const std::string lowerPath = toLowerCopy(in_value);
    uint8_t uwCategory = 0;
    if (lowerPath.starts_with("sprite/interlude/tips_x/") ||
        lowerPath.starts_with("sprite/interlude/tips/") ||
        lowerPath == "sprite/interlude/tips_x")
        uwCategory = 5;
    else if (lowerPath.starts_with("sprite/loading/") || lowerPath.starts_with("sprite/nowloading/"))
        uwCategory = 1;
    else if (lowerPath.starts_with("sprite/interlude/map_twn/"))
        uwCategory = 2;
    else if (lowerPath.starts_with("sprite/interlude/") ||
             lowerPath.starts_with("sprite/stagetitle") ||
             lowerPath.starts_with("sprite/stage_title") ||
             lowerPath.starts_with("sprite/stage/"))
        uwCategory = 3;
    else if (lowerPath.starts_with("sprite/background/"))
        uwCategory = 4;

    if (uwCategory != 0)
    {
        rProject.UltrawideCategories[in_pKey] = uwCategory;

        // Only flag unambiguous foreground/character leaf casts (NEVER generic "title"/"map"/"loading"
        // which commonly name stage-background casts or parent CastNodes such as stagetitle/map_twn!).
        const size_t lastSlash = lowerPath.rfind('/');
        if (lastSlash != std::string::npos && lastSlash + 1 < lowerPath.size())
        {
            const std::string_view leaf = std::string_view(lowerPath).substr(lastSlash + 1);
            const bool isExplicitBg =
                leaf.find("bg") != std::string_view::npos ||
                leaf.find("back") != std::string_view::npos;
            if (!isExplicitBg)
            {
                static constexpr const char* kFgTokens[] = {
                    "mini", "radar", "pin", "cursor", "icon", "arrow", "emblem", "logo",
                    "char", "sonic", "shadow", "silver", "tails", "knuckles", "rouge",
                    "blaze", "amy", "omega"
                };
                for (const char* tok : kFgTokens)
                {
                    if (leaf.find(tok) != std::string_view::npos)
                    {
                        rProject.UltrawideForegroundNodes[in_pKey] = true;
                        break;
                    }
                }
            }
        }
    }
#endif'''
        assert old_emp in mcsrc, "Failed to locate rProject.Paths[in_pKey] in patches/csd_modifier_manager.cpp"
        mcsrc = mcsrc.replace(old_emp, new_emp, 1)

        old_after_find = 'static size_t _GetTotalModifierCount('
        new_after_find = '''#if defined(MARATHON_IOS_PORT)
uint8_t CsdModifierManager::FindNodeUltrawideCategory(const uint32_t in_data)
{
    std::lock_guard lock(g_Mutex);
    const auto* pTranslated = g_memory.Translate(in_data);

    for (const auto& [pProject, rProjectInfo] : g_Projects)
    {
        const auto it = rProjectInfo.UltrawideCategories.find(pTranslated);
        if (it != rProjectInfo.UltrawideCategories.end())
            return it->second;
    }

    return 0;
}

bool CsdModifierManager::IsNodeUltrawideForeground(const uint32_t in_data)
{
    std::lock_guard lock(g_Mutex);
    const auto* pTranslated = g_memory.Translate(in_data);

    for (const auto& [pProject, rProjectInfo] : g_Projects)
    {
        const auto it = rProjectInfo.UltrawideForegroundNodes.find(pTranslated);
        if (it != rProjectInfo.UltrawideForegroundNodes.end())
            return it->second;
    }

    return false;
}
#endif

static size_t _GetTotalModifierCount('''
        assert old_after_find in mcsrc, "Failed to locate _GetTotalModifierCount in patches/csd_modifier_manager.cpp"
        mcsrc = mcsrc.replace(old_after_find, new_after_find, 1)

        csd_mgr_cpp.write_text(mcsrc, encoding="utf-8")
        print("Patched patches/csd_modifier_manager.cpp: tracked loading/interlude/tips/stagetitle/background CSD categories & foreground cast flags for true ultrawide.")

# 4. patches/aspect_ratio_patches.cpp:
#    - Real-time 3D cutscenes (EventEntityTask::Update): disable 16:9 black bars & sync 16:9 EventCamera aspect ratio for true Hor+
#    - True Ultrawide Loading Screens:
#      * Stage/Hub backdrops (map_twn, interlude, stagetitle, loading): uniform aspect-fill cover (CSD_CROP_TO_FIT — zero stretch, zero black bars)
#      * Foreground UI (stage title, minimap, mission text, "Loading...") & Character loading screens (tips_so_x/tips_sh_x/tips_si_x): strict 1:1 unstretched proportions (never CSD_STRETCH_H on textured quads, never CSD_CROP_TO_FIT on characters/foreground)
#      * Untextured full-width fills (stride == 0x0C): edge-to-edge pure black/fade (CSD_STRETCH_H)
#      * NoSyncThread loading targetScale guard: prevent 1280/vpW distortion when m_spFrameBufferObject is null
#    - Pre-rendered 1280x720 WMV/SFD movies (MovieObjectWmv::Draw): use clean aspect-fill (MOVIE_CROP_WIDE math) when ultrawide is active
if aspect_cpp.exists():
    asrc = aspect_cpp.read_text(encoding="utf-8")
    if "MARATHON_IOS_ULTRAWIDE_FIX" not in asrc:
        assert '#include <app.h>' in asrc, "Failed to locate #include <app.h> in patches/aspect_ratio_patches.cpp"
        asrc = asrc.replace(
            '#include <app.h>',
            '#include <app.h>\\n#if defined(MARATHON_IOS_PORT)\\n#include <cfloat>\\n#include <cmath>\\n#include <cstdint>\\n#include <ios_p2_server.h>\\n#include <ios_virtual_controller.h>\\n#endif',
            1
        )

        # Support new upstream CsdModifierManager overhaul (PR #509/#511+) AND legacy g_projects layout
        if 'static CsdModifier* g_pSceneModifier{};' in asrc:
            old_scene_decl = 'static CsdModifier* g_pSceneModifier{};'
            new_scene_decl = '''static CsdModifier* g_pSceneModifier{};
#if defined(MARATHON_IOS_PORT)
// MARATHON_IOS_ULTRAWIDE_FIX
static uint8_t g_currentCsdCategory = 0;
static bool g_currentCastNodeForeground = false;
static bool g_currentCastForeground = false;

static inline bool IsIosUltrawideActive()
{
    return Config::AspectRatio != EAspectRatio::Original && g_aspectRatio > WIDE_ASPECT_RATIO;
}
#endif'''
            asrc = asrc.replace(old_scene_decl, new_scene_decl, 1)

            old_scene_start = '    g_pSceneModifier = CsdModifierManager::FindNodeModifier(ctx.r3.u32);'
            new_scene_start = '''    g_pSceneModifier = CsdModifierManager::FindNodeModifier(ctx.r3.u32);
#if defined(MARATHON_IOS_PORT)
    const auto prevCsdCategory = g_currentCsdCategory;
    const auto prevCastNodeFg = g_currentCastNodeForeground;
    const auto prevCastFg = g_currentCastForeground;
    g_currentCsdCategory = CsdModifierManager::FindNodeUltrawideCategory(ctx.r3.u32);
    g_currentCastNodeForeground = false;
    g_currentCastForeground = false;
#endif'''
            assert old_scene_start in asrc, "Failed to locate g_pSceneModifier lookup in sub_828C8F60"
            asrc = asrc.replace(old_scene_start, new_scene_start, 1)

            old_scene_end = '    __imp__sub_828C8F60(ctx, base);\\n}'
            new_scene_end = '''    __imp__sub_828C8F60(ctx, base);
#if defined(MARATHON_IOS_PORT)
    g_currentCsdCategory = prevCsdCategory;
    g_currentCastNodeForeground = prevCastNodeFg;
    g_currentCastForeground = prevCastFg;
#endif
}'''
            assert old_scene_end in asrc, "Failed to locate sub_828C8F60 tail call in patches/aspect_ratio_patches.cpp"
            asrc = asrc.replace(old_scene_end, new_scene_end, 1)

            old_cast_node_hook = '    g_pCastNodeModifier = CsdModifierManager::FindNodeModifier(r10.u32 + r27.u32);'
            new_cast_node_hook = '''    g_pCastNodeModifier = CsdModifierManager::FindNodeModifier(r10.u32 + r27.u32);
#if defined(MARATHON_IOS_PORT)
    g_currentCastNodeForeground = CsdModifierManager::IsNodeUltrawideForeground(r10.u32 + r27.u32);
#endif'''
            assert old_cast_node_hook in asrc, "Failed to locate RenderCsdCastNodeMidAsmHook in patches/aspect_ratio_patches.cpp"
            asrc = asrc.replace(old_cast_node_hook, new_cast_node_hook, 1)

            old_cast_hook = '    g_pCastModifier = CsdModifierManager::FindNodeModifier(r4.u32);'
            new_cast_hook = '''    g_pCastModifier = CsdModifierManager::FindNodeModifier(r4.u32);
#if defined(MARATHON_IOS_PORT)
    g_currentCastForeground = CsdModifierManager::IsNodeUltrawideForeground(r4.u32);
#endif'''
            assert old_cast_hook in asrc, "Failed to locate RenderCsdCastMidAsmHook in patches/aspect_ratio_patches.cpp"
            asrc = asrc.replace(old_cast_hook, new_cast_hook, 1)

            old_flags_const = '    const auto flags = pModifier->GetFlags();'
            assert old_flags_const in asrc, "Failed to locate pModifier->GetFlags() in Draw() of patches/aspect_ratio_patches.cpp"
            asrc = asrc.replace(old_flags_const, '    auto flags = pModifier->GetFlags();', 1)

            old_get_transform = '    const auto transform = GetTransform(pModifier, flags);'
            new_get_transform = '''    auto transform = GetTransform(pModifier, flags);
#if defined(MARATHON_IOS_PORT)
    // True Edge-to-Edge Ultrawide Loading Screens (ZERO 16:9 Pillarboxes, ZERO Horizontal Stretch):
    //   1) Untextured full-width fills (stride == 0x0C): stretch edge-to-edge (CSD_STRETCH_H) for seamless OLED black/fade.
    //   2) Textured quads: NEVER stretch horizontally!
    //   3) ALL Stage/Hub loading background artwork (both full-bleed Soleanna AND letterboxed action stages like Aquatic Base
    //      spanning >= 85% of 16:9 width and >= 55% of 16:9 height, plus half-screen background tiles):
    //      apply UNIFORM aspect-fill ("cover") scaling on BOTH X and Y by:
    //        coverScale = screenAspect / (16.0f / 9.0f)   (~1.223x on iPhone 16 Pro 2.174:1)
    //      centered at the screen midpoint — 100% edge-to-edge width, ZERO black sidebars, ZERO aspect distortion!
    //   4) Character loading screens (g_currentCsdCategory == 5: sprite/interlude/tips_x/*) and ALL foreground UI
    //      (stage titles, square minimap, A/X hint icons, tip text, "CARICAMENTO IN CORSO...", >>>):
    //      keep exact 1:1 unstretched proportions (never stretched, never vertically cropped).
    if (IsIosUltrawideActive() && (g_currentCsdCategory != 0 || App::s_isLoading) && ctx.r5.u32 >= 4 && ctx.r5.u32 <= 64)
    {
        float minX = FLT_MAX, maxX = -FLT_MAX;
        float minY = FLT_MAX, maxY = -FLT_MAX;
        for (size_t i = 0; i < ctx.r5.u32; i++)
        {
            const auto* v = reinterpret_cast<const Chao::CSD::Vertex*>(stack + (i * stride));
            minX = std::min(minX, float(v->X));
            maxX = std::max(maxX, float(v->X));
            minY = std::min(minY, float(v->Y));
            maxY = std::max(maxY, float(v->Y));
        }
        const float quadW = maxX - minX;
        const float quadH = maxY - minY;
        const bool isUntexturedFill = (stride == 0x0C);
        const bool isFullWidthFill = (minX <= 24.0f && maxX >= 1256.0f && quadW >= 1232.0f);
        const bool isFullWidthBackdrop =
            !isUntexturedFill &&
            quadW >= (1280.0f * 0.85f) && quadH >= (720.0f * 0.55f) &&
            minX <= 128.0f && maxX >= 1152.0f;
        const bool isHalfTiledBackdrop =
            !isUntexturedFill &&
            quadH >= (720.0f * 0.55f) &&
            quadW >= 616.0f &&
            ((minX <= 16.0f && maxX >= 624.0f) || (minX <= 656.0f && maxX >= 1264.0f));
        // Only reject unambiguous foreground/character leaf casts (never parent CastNodes like stagetitle/map_twn).
        const bool isForegroundLeafCast = g_currentCastForeground;
        const bool hasExplicitLayout = (flags & (
            CSD_STRETCH_H | CSD_CROP_TO_FIT | CSD_CROP_TO_WIDESCREEN |
            CSD_EXTEND_LEFT | CSD_EXTEND_RIGHT | CSD_REPEAT_LEFT | CSD_REPEAT_RIGHT |
            CSD_CHEVRON | CSD_OFFSET_SCALE_TOP_LEFT | CSD_OFFSET_SCALE_BOTTOM_RIGHT)) != 0;

        if (!hasExplicitLayout)
        {
            if (isUntexturedFill && isFullWidthFill)
            {
                // Solid/gradient fills (e.g. OLED black backdrop / screen fade) span edge-to-edge cleanly.
                flags |= CSD_STRETCH_H;
                transform = GetTransform(pModifier, flags);
            }
            else if ((isFullWidthBackdrop || isHalfTiledBackdrop) && !isForegroundLeafCast && g_currentCsdCategory != 5)
            {
                // True uniform aspect-fill ("cover") on BOTH X and Y:
                //   coverScale = screenAspect / (16.0f / 9.0f)
                // Guarantees 100% edge-to-edge width with ZERO black sidebars and ZERO horizontal stretch!
                const float screenAspect = viewportWidth / viewportHeight;
                const float coverScale = screenAspect / WIDE_ASPECT_RATIO;
                float uniformScale = g_aspectRatioScale * coverScale;
                float originX = 640.0f;
                float originY = 360.0f;
                if (isFullWidthBackdrop && (minX > 2.0f || maxX < 1278.0f))
                {
                    // Slightly inset full-width stage frame (e.g. 90% width): expand uniformly around its
                    // horizontal midpoint so left and right edges still reach 0..viewportWidth with zero black bars,
                    // while keeping originY = 360.0f to preserve vertical framing above bottom tip text.
                    uniformScale = std::max(uniformScale, viewportWidth / quadW);
                    originX = (minX + maxX) * 0.5f;
                }
                flags |= CSD_CROP_TO_FIT;
                transform.Origin.X = originX;
                transform.Origin.Y = originY;
                transform.Offset.X = viewportWidth * 0.5f;
                transform.Offset.Y = viewportHeight * 0.5f;
                transform.Scale.X = uniformScale;
                transform.Scale.Y = uniformScale;
            }
        }
    }
#endif'''
            assert old_get_transform in asrc, "Failed to locate GetTransform(pModifier, flags) in Draw() of patches/aspect_ratio_patches.cpp"
            asrc = asrc.replace(old_get_transform, new_get_transform, 1)

            # Dedicated Fullscreen 2P (Vertical Split): keep 2D CSD HUD at exact 1:1 widescreen proportions!
            # 1) Right-aligned multiplayer HUD (tagdisplay/battledisplay Action Gauge, authored in 0..640 space)
            #    must shift from right-of-640 to right-of-viewportWidth so it anchors cleanly in the bottom-right corner.
            old_mp_align = '''            if ((in_flags & CSD_MULTIPLAYER) != 0 && g_aspectRatio > WIDE_ASPECT_RATIO)
                result.Offset.X = g_aspectRatioMultiplayerOffsetX * 2.0f;'''
            new_mp_align = '''#if defined(MARATHON_IOS_PORT)
            if ((in_flags & CSD_MULTIPLAYER) != 0)
            {
                if (MarathonIOS_P2GetActiveSplitLayout() == MARATHON_P2_SPLIT_VERTICAL)
                    result.Offset.X = viewportWidth - 640.0f * g_aspectRatioScale;
                else if (g_aspectRatio > WIDE_ASPECT_RATIO)
                    result.Offset.X = g_aspectRatioMultiplayerOffsetX * 2.0f;
            }
#else
            if ((in_flags & CSD_MULTIPLAYER) != 0 && g_aspectRatio > WIDE_ASPECT_RATIO)
                result.Offset.X = g_aspectRatioMultiplayerOffsetX * 2.0f;
#endif'''
            assert old_mp_align in asrc, "Failed to locate CSD_MULTIPLAYER offset override in GetTransform()"
            asrc = asrc.replace(old_mp_align, new_mp_align, 1)

            # 2) Do NOT double targetScaleX on coframebuffer0/1 when Dedicated 2P already expands X by 2.0x!
            #    AND during App::s_isLoading, if m_spFrameBufferObject is null/unbound while rendering to the ultrawide
            #    backbuffer on NoSyncThread, force targetScaleX/Y = 1.0f so loading screens are never squashed/stretched!
            old_cofbo_scale = '''            else if (fboName.starts_with("coframebuffer"))
            {
                // coframebufferN is stretched 2x wide on the x-axis.
                // Following plain viewport will squash CSD.
                targetScaleX *= 2;
            }
        }'''
            new_cofbo_scale = '''            else if (fboName.starts_with("coframebuffer"))
            {
                // coframebufferN is stretched 2x wide on the x-axis.
                // Following plain viewport will squash CSD — UNLESS Dedicated Fullscreen 2P
                // expands each player's half-screen back to full widescreen (2.0x on X).
#if defined(MARATHON_IOS_PORT)
                if (MarathonIOS_P2GetActiveSplitLayout() != MARATHON_P2_SPLIT_VERTICAL)
                    targetScaleX *= 2;
#else
                targetScaleX *= 2;
#endif
            }
        }
#if defined(MARATHON_IOS_PORT)
        else if (App::s_isLoading && IsIosUltrawideActive())
        {
            // NoSyncThread loading render directly to ultrawide backbuffer: prevent 1280/vpW distortion.
            targetScaleX = 1.0f;
            targetScaleY = 1.0f;
        }
#endif'''
            assert old_cofbo_scale in asrc, "Failed to locate coframebuffer targetScaleX *= 2 in Draw()"
            asrc = asrc.replace(old_cofbo_scale, new_cofbo_scale, 1)
        else:
            old_paths_decl = 'static std::map<Chao::CSD::Project*, ptrdiff_t> g_projects{};'
            new_paths_decl = '''static std::map<Chao::CSD::Project*, ptrdiff_t> g_projects{};
#if defined(MARATHON_IOS_PORT)
// MARATHON_IOS_ULTRAWIDE_FIX
enum class UltrawideCsdCategory : uint8_t
{
    None = 0,
    Loading,
    InterludeMap,
    InterludeGeneric,
    Background,
    CharacterTips
};

static std::map<const void*, UltrawideCsdCategory> g_ultrawideCsdCategories{};
static UltrawideCsdCategory g_currentCsdCategory = UltrawideCsdCategory::None;

static inline bool IsIosUltrawideActive()
{
    return Config::AspectRatio != EAspectRatio::Original && g_aspectRatio > WIDE_ASPECT_RATIO;
}

static inline UltrawideCsdCategory ClassifyUltrawideCsdPath(const std::string_view& value)
{
    if (value.starts_with("sprite/interlude/tips_x/") ||
        value.starts_with("sprite/interlude/tips/") ||
        value == "sprite/interlude/tips_x")
        return UltrawideCsdCategory::CharacterTips;
    if (value.starts_with("sprite/loading/") || value.starts_with("sprite/nowloading/"))
        return UltrawideCsdCategory::Loading;
    if (value.starts_with("sprite/interlude/map_twn/"))
        return UltrawideCsdCategory::InterludeMap;
    if (value.starts_with("sprite/interlude/") ||
        value.starts_with("sprite/stagetitle") ||
        value.starts_with("sprite/stage_title") ||
        value.starts_with("sprite/stage/"))
        return UltrawideCsdCategory::InterludeGeneric;
    if (value.starts_with("sprite/background/"))
        return UltrawideCsdCategory::Background;
    return UltrawideCsdCategory::None;
}
#endif'''
            assert old_paths_decl in asrc, "Failed to locate g_pSceneModifier or g_projects declaration in patches/aspect_ratio_patches.cpp"
            asrc = asrc.replace(old_paths_decl, new_paths_decl, 1)

            old_emplace = '    g_paths.emplace(key, hash);'
            new_emplace = '''    g_paths.emplace(key, hash);
#if defined(MARATHON_IOS_PORT)
    if (const auto category = ClassifyUltrawideCsdPath(value); category != UltrawideCsdCategory::None)
        g_ultrawideCsdCategories[key] = category;
#endif'''
            assert old_emplace in asrc, "Failed to locate g_paths.emplace in patches/aspect_ratio_patches.cpp"
            asrc = asrc.replace(old_emplace, new_emplace, 1)

            old_erase = '        g_paths.erase(lower, upper);'
            new_erase = '''        g_paths.erase(lower, upper);
#if defined(MARATHON_IOS_PORT)
        g_ultrawideCsdCategories.erase(
            g_ultrawideCsdCategories.lower_bound(key),
            g_ultrawideCsdCategories.upper_bound(key + length));
#endif'''
            assert old_erase in asrc, "Failed to locate g_paths.erase in patches/aspect_ratio_patches.cpp"
            asrc = asrc.replace(old_erase, new_erase, 1)

            old_scene_render_start = '    g_sceneModifier = FindCsdModifier(ctx.r3.u32);'
            new_scene_render_start = '''    g_sceneModifier = FindCsdModifier(ctx.r3.u32);
#if defined(MARATHON_IOS_PORT)
    const auto prevCsdCategory = g_currentCsdCategory;
    {
        std::lock_guard lock(g_pathMutex);
        const auto catIt = g_ultrawideCsdCategories.find(g_memory.Translate(ctx.r3.u32));
        g_currentCsdCategory = (catIt != g_ultrawideCsdCategories.end()) ? catIt->second : UltrawideCsdCategory::None;
    }
#endif'''
            assert old_scene_render_start in asrc, "Failed to locate g_sceneModifier lookup in sub_828C8F60"
            asrc = asrc.replace(old_scene_render_start, new_scene_render_start, 1)

            old_scene_render_end = '    __imp__sub_828C8F60(ctx, base);\\n}'
            new_scene_render_end = '''    __imp__sub_828C8F60(ctx, base);
#if defined(MARATHON_IOS_PORT)
    g_currentCsdCategory = prevCsdCategory;
#endif
}'''
            assert old_scene_render_end in asrc, "Failed to locate sub_828C8F60 tail call in patches/aspect_ratio_patches.cpp"
            asrc = asrc.replace(old_scene_render_end, new_scene_render_end, 1)

            old_draw_scale = '    auto needsStretch = g_aspectRatio >= WIDE_ASPECT_RATIO;'
            new_draw_scale = '''#if defined(MARATHON_IOS_PORT)
    // True Edge-to-Edge Ultrawide Loading Screens: untextured fills stretch edge-to-edge;
    // ALL full-width stage/hub backdrops (including letterboxed action stages like Aquatic Base >= 85% width & >= 55% height,
    // plus half-screen tiles) use uniform aspect-fill (CSD_CROP); CharacterTips & foreground UI stay exact 1:1 unstretched.
    if (IsIosUltrawideActive() && (g_currentCsdCategory != UltrawideCsdCategory::None || App::s_isLoading) && ctx.r5.u32 >= 4 && ctx.r5.u32 <= 64)
    {
        float minX = FLT_MAX, maxX = -FLT_MAX;
        float minY = FLT_MAX, maxY = -FLT_MAX;
        for (size_t i = 0; i < ctx.r5.u32; i++)
        {
            const auto* v = getVertex(i);
            minX = std::min(minX, float(v->X));
            maxX = std::max(maxX, float(v->X));
            minY = std::min(minY, float(v->Y));
            maxY = std::max(maxY, float(v->Y));
        }
        const float quadW = maxX - minX;
        const float quadH = maxY - minY;
        const bool isUntexturedFill = (stride == 0x0C);
        const bool isFullWidthFill = (minX <= 24.0f && maxX >= 1256.0f && quadW >= 1232.0f);
        const bool isFullWidthBackdrop =
            !isUntexturedFill &&
            quadW >= (1280.0f * 0.85f) && quadH >= (720.0f * 0.55f) &&
            minX <= 128.0f && maxX >= 1152.0f;
        const bool isHalfTiledBackdrop =
            !isUntexturedFill &&
            quadH >= (720.0f * 0.55f) &&
            quadW >= 616.0f &&
            ((minX <= 16.0f && maxX >= 624.0f) || (minX <= 656.0f && maxX >= 1264.0f));
        const bool hasExplicitLayout = (modifier.Flags & (
            CSD_STRETCH_HORIZONTAL | CSD_CROP | CSD_EXTEND_LEFT | CSD_EXTEND_RIGHT |
            CSD_CHEVRON | CSD_OFFSET_SCALE_LEFT | CSD_OFFSET_SCALE_RIGHT)) != 0;

        if (!hasExplicitLayout)
        {
            if (isUntexturedFill && isFullWidthFill)
            {
                modifier.Flags |= CSD_STRETCH_HORIZONTAL;
            }
            else if ((isFullWidthBackdrop || isHalfTiledBackdrop) && g_currentCsdCategory != UltrawideCsdCategory::CharacterTips)
            {
                modifier.Flags = (modifier.Flags & ~CSD_SCALE) | CSD_CROP;
            }
        }
    }
#endif

    auto needsStretch = g_aspectRatio >= WIDE_ASPECT_RATIO;'''
            assert old_draw_scale in asrc, "Failed to locate needsStretch in Draw() of patches/aspect_ratio_patches.cpp"
            asrc = asrc.replace(old_draw_scale, new_draw_scale, 1)

            old_loading_mods = '''    { HashStr("sprite/loading/loading/Scene_0000/Loading"), { CSD_ALIGN_BOTTOM_RIGHT | CSD_SCALE | CSD_MODIFIER_NARROW_ONLY } },
    { HashStr("sprite/loading/loading/Scene_0000/Loading_02"), { CSD_ALIGN_BOTTOM_RIGHT | CSD_SCALE | CSD_MODIFIER_NARROW_ONLY } },'''
            new_loading_mods = '''#if defined(MARATHON_IOS_PORT)
    { HashStr("sprite/loading/loading/Scene_0000/Loading"), { CSD_ALIGN_BOTTOM_RIGHT | CSD_SCALE } },
    { HashStr("sprite/loading/loading/Scene_0000/Loading_02"), { CSD_ALIGN_BOTTOM_RIGHT | CSD_SCALE } },
#else
    { HashStr("sprite/loading/loading/Scene_0000/Loading"), { CSD_ALIGN_BOTTOM_RIGHT | CSD_SCALE | CSD_MODIFIER_NARROW_ONLY } },
    { HashStr("sprite/loading/loading/Scene_0000/Loading_02"), { CSD_ALIGN_BOTTOM_RIGHT | CSD_SCALE | CSD_MODIFIER_NARROW_ONLY } },
#endif'''
            if old_loading_mods in asrc:
                asrc = asrc.replace(old_loading_mods, new_loading_mods, 1)

        old_event_update = '''// Sonicteam::EventEntityTask::Update
PPC_FUNC_IMPL(__imp__sub_8264AC48);
PPC_FUNC(sub_8264AC48)
{
    if (Config::CutsceneAspectRatio == ECutsceneAspectRatio::Original)
        BlackBar::Show();

    __imp__sub_8264AC48(ctx, base);
}'''
        new_event_update = '''// Sonicteam::EventEntityTask::Update
PPC_FUNC_IMPL(__imp__sub_8264AC48);
PPC_FUNC(sub_8264AC48)
{
#if defined(MARATHON_IOS_PORT)
    const bool ultrawideActive = IsIosUltrawideActive();
    if (ultrawideActive)
    {
        BlackBar::Hide();
    }
    else if (Config::CutsceneAspectRatio == ECutsceneAspectRatio::Original)
    {
        BlackBar::Show();
    }
#else
    if (Config::CutsceneAspectRatio == ECutsceneAspectRatio::Original)
        BlackBar::Show();
#endif

    __imp__sub_8264AC48(ctx, base);

#if defined(MARATHON_IOS_PORT)
    // Pass active ultrawide aspect ratio to any 16:9 event/scene camera for true Hor+ rendering (no stretching).
    if (ultrawideActive && Video::s_viewportWidth > 0 && Video::s_viewportHeight > 0)
    {
        if (const auto pApp = App::s_pApp)
        {
            if (const auto pGame = pApp->GetGame(); pGame && !pGame->m_Screens.empty())
            {
                const float vpW = static_cast<float>(Video::s_viewportWidth);
                const float vpH = static_cast<float>(Video::s_viewportHeight);
                for (const auto& spCamera : pGame->m_Screens[0])
                {
                    const auto pCameraImp = reinterpret_cast<Sonicteam::SoX::Scenery::CameraImp*>(spCamera.get());
                    if (!pCameraImp || pCameraImp->m_AspectRatio.Y <= 0.0f)
                        continue;

                    const float camRatio = float(pCameraImp->m_AspectRatio.X) / float(pCameraImp->m_AspectRatio.Y);
                    if (std::fabs(camRatio - WIDE_ASPECT_RATIO) < 0.05f && std::fabs(camRatio - g_aspectRatio) > 0.01f)
                    {
                        pCameraImp->SetAspectRatio(vpW, vpH);
                    }
                }
            }
        }
    }
#endif
}'''
        assert old_event_update in asrc, "Failed to locate EventEntityTask::Update (sub_8264AC48) in patches/aspect_ratio_patches.cpp"
        asrc = asrc.replace(old_event_update, new_event_update, 1)

        old_movie_crop = '''        if (g_aspectRatio > aspectRatioMovie)
        {
            if ((movieModifier.Flags & MOVIE_CROP_WIDE) != 0)
            {
                // Crop vertically at wide aspect ratios.
                height = 2.0f * (g_aspectRatio / aspectRatioMovie);
            }'''
        new_movie_crop = '''        if (g_aspectRatio > aspectRatioMovie)
        {
#if defined(MARATHON_IOS_PORT)
            if ((movieModifier.Flags & MOVIE_CROP_WIDE) != 0 || IsIosUltrawideActive())
#else
            if ((movieModifier.Flags & MOVIE_CROP_WIDE) != 0)
#endif
            {
                // Crop vertically at wide aspect ratios (clean aspect-fill, zero horizontal stretching).
                height = 2.0f * (g_aspectRatio / aspectRatioMovie);
            }'''
        assert old_movie_crop in asrc, "Failed to locate MOVIE_CROP_WIDE branch in MovieObjectWmv::Draw"
        asrc = asrc.replace(old_movie_crop, new_movie_crop, 1)

        aspect_cpp.write_text(asrc, encoding="utf-8")
        print("Patched patches/aspect_ratio_patches.cpp: ultrawide cutscenes/EventCamera Hor+, loading/interlude CSDs, and WMV/SFD aspect-fill.")

# 4b. patches/misc_patches.cpp: authoritative Life-Counter HUD character LED sync from proven +0x00 HUDMainDisplay* (r31)
# in SetLifeBarAnimation & SetRingBarIndex (avoids multiple-inheritance +0x08 Task* offset bug in sub_824DCF40!).
misc_patches_cpp = aspect_cpp.parent / "misc_patches.cpp"
if misc_patches_cpp.exists():
    msrc = misc_patches_cpp.read_text(encoding="utf-8")
    if "MARATHON_IOS_HUD_CHAR_HOOK" not in msrc:
        assert '#include <app.h>' in msrc, "Failed to locate #include <app.h> in patches/misc_patches.cpp"
        msrc = msrc.replace(
            '#include <app.h>',
            '#include <app.h>\\n#if defined(MARATHON_IOS_PORT)\\n#define MARATHON_IOS_HUD_CHAR_HOOK 1\\n#include <ios_virtual_controller.h>\\n#endif',
            1
        )
        old_set_ring_bar = '''void SetRingBarIndex(PPCRegister& r5, PPCRegister& r31)
{
    if (!Config::RestoreContextualHUDColors)
        return;

    auto pHUDMainDisplay = (Sonicteam::HUDMainDisplay*)g_memory.Translate(r31.u32);

    r5.u32 = pHUDMainDisplay->m_Character;
}'''
        new_set_ring_bar = '''void SetRingBarIndex(PPCRegister& r5, PPCRegister& r31)
{
    auto pHUDMainDisplay = (Sonicteam::HUDMainDisplay*)g_memory.Translate(r31.u32);
#if defined(MARATHON_IOS_PORT)
    const bool isIOS2P = (App::s_pApp && App::s_pApp->GetGame() && App::s_pApp->GetGame()->m_Screens.size() >= 2);
    if (!isIOS2P && pHUDMainDisplay != nullptr)
    {
        const int hudChar = static_cast<int>(pHUDMainDisplay->m_Character.get());
        if (hudChar >= MARATHON_HUD_CHAR_SONIC && hudChar <= MARATHON_HUD_CHAR_BLAZE)
            MarathonIOS_SetHUDCharacter(hudChar);
    }
#endif
    if (!Config::RestoreContextualHUDColors)
        return;

    r5.u32 = pHUDMainDisplay->m_Character;
}'''
        assert old_set_ring_bar in msrc, "Failed to locate SetRingBarIndex in patches/misc_patches.cpp"
        msrc = msrc.replace(old_set_ring_bar, new_set_ring_bar, 1)

        old_set_life_bar_branch = "    if (Config::RestoreContextualHUDColors)"
        new_set_life_bar_branch = '''#if defined(MARATHON_IOS_PORT)
    if (!(App::s_pApp && App::s_pApp->GetGame() && App::s_pApp->GetGame()->m_Screens.size() >= 2))
    {
        if (auto pIOSHud = (Sonicteam::HUDMainDisplay*)g_memory.Translate(r31.u32))
        {
            const int hudChar = static_cast<int>(pIOSHud->m_Character.get());
            if (hudChar >= MARATHON_HUD_CHAR_SONIC && hudChar <= MARATHON_HUD_CHAR_BLAZE)
                MarathonIOS_SetHUDCharacter(hudChar);
        }
    }
#endif
    if (Config::RestoreContextualHUDColors)'''
        assert old_set_life_bar_branch in msrc, "Failed to locate Config::RestoreContextualHUDColors in patches/misc_patches.cpp"
        msrc = msrc.replace(old_set_life_bar_branch, new_set_life_bar_branch, 1)

        misc_patches_cpp.write_text(msrc, encoding="utf-8")
        print("Patched patches/misc_patches.cpp: authoritative +0x00 HUDMainDisplay* life-counter LED sync (MARATHON_IOS_HUD_CHAR_HOOK).")

# 4c. patches/video_patches.cpp: Step G2 Mod-only universal shadow CPU cut (FurtherObjectShadows + GetRenderWorldFBO Light0..Light3 direct-memory clamp)
video_patches_cpp = aspect_cpp.parent / "video_patches.cpp"
if video_patches_cpp.exists():
    vpsrc = video_patches_cpp.read_text(encoding="utf-8")
    if "MARATHON_IOS_MOD_SHADOW_CUT" not in vpsrc:
        assert '#include <app.h>' in vpsrc, "Failed to locate #include <app.h> in patches/video_patches.cpp"
        vpsrc = vpsrc.replace(
            '#include <app.h>',
            '#include <app.h>\\n'
            '#if defined(MARATHON_IOS_PORT)\\n'
            '#define MARATHON_IOS_MOD_SHADOW_CUT 1\\n'
            '#include <algorithm>\\n'
            '#include <cmath>\\n'
            '#include <string_view>\\n'
            '#include <ios_mod_manager.h>\\n'
            '#include <ios_lossless_scaler.h>\\n'
            '#endif',
            1
        )
        old_shadow_hooks = '''std::string g_renderWorldFBO;

void GetRenderWorldFBO(PPCRegister& name)
{
    const auto pName = xpointer(reinterpret_cast<char*>(name.u32));
    g_renderWorldFBO = std::string(pName.get());
}

void FurtherObjectShadows(PPCRegister& scope)
{
    if (g_renderWorldFBO != "shadowmap")
        return;

    scope.u32 = 1;
}'''
        new_shadow_hooks = '''std::string g_renderWorldFBO;

#if defined(MARATHON_IOS_PORT)
static bool IOSVideoPatchEqCI(std::string_view a, std::string_view b)
{
    if (a.size() != b.size())
        return false;
    for (size_t i = 0; i < a.size(); ++i)
    {
        unsigned char ca = static_cast<unsigned char>(a[i]);
        unsigned char cb = static_cast<unsigned char>(b[i]);
        if (ca >= 'A' && ca <= 'Z') ca = static_cast<unsigned char>(ca + ('a' - 'A'));
        if (cb >= 'A' && cb <= 'Z') cb = static_cast<unsigned char>(cb + ('a' - 'A'));
        if (ca != cb)
            return false;
    }
    return true;
}

// Step G2: Direct-memory Light0..Light3 shadow camera clamp right as "shadowmap" begins (AFTER PrepareCalculateCSM).
// CRITICAL MIDASM-HOOK SAFETY: ZERO GuestToHostFunction calls, ZERO Camera::SetFar(), ZERO heap allocations!
static void ApplyIOSModShadowMapCameraClampDirect()
{
    if (!MarathonIOS_IsModRuntimeActive() || !MarathonIOS_IsModActiveGameplay() || App::s_isLoading)
        return;

    const int shadowMode = MarathonIOS_GetEffectiveModShadowOverride();
    if (shadowMode == 1)
        return; // Custom: Tutte (4 cascate) -> never clamp Light0..Light3!
    const int modTier = MarathonIOS_GetModPerfTier();
    if (shadowMode == 0 && modTier < 2)
        return;

    auto* pGame = static_cast<Sonicteam::GameImp*>(MarathonIOS_GetModActiveGamePtr());
    if (!pGame || !g_memory.IsInMemoryRange(pGame))
        return;
    if (pGame->m_State != Sonicteam::GameImp::GameState_Stage || pGame->m_Screens.empty())
        return;
    if (!g_memory.IsInMemoryRange(pGame->m_Screens.data()))
        return;

    const float farCap = MarathonIOS_GetModDynamicFarDistanceCap();
    const float light0Tier23Cap = std::max(3500.0f, (farCap > 0.0f ? farCap : 22000.0f) * 0.45f);
    const size_t outerCount = std::min<size_t>(pGame->m_Screens.size(), 32u);

    for (size_t v = 0; v < outerCount; ++v)
    {
        const auto& camVec = pGame->m_Screens[v];
        if (camVec.empty() || !g_memory.IsInMemoryRange(camVec.data()))
            continue;
        const size_t camCount = std::min<size_t>(camVec.size(), 64u);
        for (size_t camIdx = 0; camIdx < camCount; ++camIdx)
        {
            auto* pBaseCam = camVec[camIdx].get();
            if (!pBaseCam || !g_memory.IsInMemoryRange(pBaseCam))
                continue;
            auto* pCam = reinterpret_cast<Sonicteam::SoX::Scenery::CameraImp*>(pBaseCam);
            const char* rawName = pCam->m_Name.empty() ? "" : pCam->m_Name.c_str();
            if (!rawName || rawName[0] == '\\\\0')
                continue;
            const std::string_view camName(rawName);
            const bool isLight0 = IOSVideoPatchEqCI(camName, "Light0");
            const bool isLight123 = !isLight0 && (
                IOSVideoPatchEqCI(camName, "Light1") ||
                IOSVideoPatchEqCI(camName, "Light2") ||
                IOSVideoPatchEqCI(camName, "Light3")
            );
            if (!isLight0 && !isLight123)
                continue;

            const float nearVal = pCam->m_Near.get();
            const float curFar = pCam->m_Far.get();
            if (!std::isfinite(nearVal) || !std::isfinite(curFar))
                continue;
            const float safeMinFar = std::max(nearVal + 1.0f, 10.0f);

            if (shadowMode == 3 || (shadowMode == 0 && modTier >= 4))
            {
                pCam->m_Far = safeMinFar;
            }
            else
            {
                if (isLight123)
                {
                    pCam->m_Far = safeMinFar;
                }
                else
                {
                    const float clamped = std::max(safeMinFar, std::min(curFar, light0Tier23Cap));
                    pCam->m_Far = clamped;
                }
            }
        }
    }
}
#endif

void GetRenderWorldFBO(PPCRegister& name)
{
    const auto* pName = static_cast<const char*>(g_memory.Translate(name.u32));
    g_renderWorldFBO = pName ? std::string(pName) : std::string();
#if defined(MARATHON_IOS_PORT)
    if (MarathonIOS_IsModRuntimeActive())
    {
        MarathonIOS_RecordModRenderWorldFBO(g_renderWorldFBO.c_str());
        if (g_renderWorldFBO == "shadowmap")
        {
            ApplyIOSModShadowMapCameraClampDirect();
        }
    }
#endif
}

void FurtherObjectShadows(PPCRegister& scope)
{
    if (g_renderWorldFBO != "shadowmap")
    {
#if defined(MARATHON_IOS_PORT)
        if (MarathonIOS_IsModRuntimeActive())
            MarathonIOS_RecordModFurtherShadowHook(false, scope.u32);
#endif
        return;
    }

#if defined(MARATHON_IOS_PORT)
    // Step H1 + Build 2: Runs ONCE at stage RenderScript load (while Tier == 0).
    // On Mods, keep original Xbox 360 shadow-caster scope unless user explicitly chose "Tutte (4 cascate)" in Custom.
    // Vanilla stays 100% untouched.
    if (MarathonIOS_IsModRuntimeActive() && MarathonIOS_GetEffectiveModShadowOverride() != 1)
    {
        MarathonIOS_RecordModFurtherShadowHook(true, scope.u32);
        return;
    }
#endif

    scope.u32 = 1;
}'''
        assert old_shadow_hooks in vpsrc, "Failed to locate GetRenderWorldFBO/FurtherObjectShadows in patches/video_patches.cpp"
        vpsrc = vpsrc.replace(old_shadow_hooks, new_shadow_hooks, 1)
        video_patches_cpp.write_text(vpsrc, encoding="utf-8")
        print("Patched patches/video_patches.cpp: Step G2 Mod-only FurtherObjectShadows & GetRenderWorldFBO Light0..Light3 direct shadow cut.")

# 5. gpu/video.cpp: unclamp any hardcoded 1280x720 or centered 16:9 pillarbox viewport/scissor on ultrawide render targets
if video_cpp.exists():
    vsrc = video_cpp.read_text(encoding="utf-8")
    if "MARATHON_IOS_ULTRAWIDE_VP_FIX" not in vsrc:
        old_set_vp = '''static void ProcRenderCommand(const RenderCommands::SetViewport& args)
{
    SetDirtyValue<float>(g_dirtyStates.viewport, g_viewport.x, args.x);
    SetDirtyValue<float>(g_dirtyStates.viewport, g_viewport.y, args.y);
    SetDirtyValue<float>(g_dirtyStates.viewport, g_viewport.width, args.width);
    SetDirtyValue<float>(g_dirtyStates.viewport, g_viewport.height, args.height);'''
        new_set_vp = '''static void ProcRenderCommand(const RenderCommands::SetViewport& args)
{
    float vpX = args.x;
    float vpY = args.y;
    float vpW = args.width;
    float vpH = args.height;
#if defined(MARATHON_IOS_PORT)
    // MARATHON_IOS_ULTRAWIDE_VP_FIX: Remove any hardcoded 1280x720 or centered 16:9 pillarbox
    // viewport clamp submitted onto an ultrawide target when ultrawide aspect ratio is active.
    if (Config::AspectRatio != EAspectRatio::Original && g_renderTarget != nullptr &&
        g_renderTarget->width > g_renderTarget->height && g_renderTarget->height > 0)
    {
        const float rtW = static_cast<float>(g_renderTarget->width);
        const float rtH = static_cast<float>(g_renderTarget->height);
        const float rtAspect = rtW / rtH;
        if (rtAspect > WIDE_ASPECT_RATIO + 0.02f && vpH > 0.0f)
        {
            const bool isHardcoded720p =
                (vpX == 0.0f && vpY == 0.0f && vpW == 1280.0f && vpH == 720.0f &&
                 (g_renderTarget->width != 1280 || g_renderTarget->height != 720));
            const bool isCentered16x9Pillarbox =
                (vpY == 0.0f && std::fabs(vpH - rtH) <= 2.0f && vpX > 1.0f && vpW < rtW - 2.0f &&
                 std::fabs(vpX - (rtW - vpW) * 0.5f) <= 2.5f &&
                 std::fabs((vpW / vpH) - WIDE_ASPECT_RATIO) < 0.03f);
            if (App::s_isLoading || isHardcoded720p || isCentered16x9Pillarbox)
            {
                vpX = 0.0f;
                vpY = 0.0f;
                vpW = rtW;
                vpH = rtH;
            }
        }
    }
    // MARATHON_IOS_P2_SPLIT_DETECT: Track per-frame half-screen viewports (Top+Bottom or Left+Right)
    // on full-resolution scene render targets so Dedicated Fullscreen 2P activates ONLY in actual 2P gameplay!
    if (g_renderTarget != nullptr && g_renderTarget->width >= 640 && g_renderTarget->height >= 360)
    {
        const float rtW = static_cast<float>(g_renderTarget->width);
        const float rtH = static_cast<float>(g_renderTarget->height);
        const bool fullW = (vpX <= 4.0f && vpW >= rtW * 0.90f);
        const bool halfH = (vpH >= rtH * 0.40f && vpH <= rtH * 0.58f);
        if (fullW && halfH)
        {
            if (vpY <= rtH * 0.08f)
                g_iosFrameSawTopHalf = true;
            else if (vpY >= rtH * 0.42f && vpY <= rtH * 0.58f)
                g_iosFrameSawBottomHalf = true;
        }
        const bool fullH = (vpY <= 4.0f && vpH >= rtH * 0.90f);
        const bool halfW = (vpW >= rtW * 0.40f && vpW <= rtW * 0.58f);
        if (fullH && halfW)
        {
            if (vpX <= rtW * 0.08f)
                g_iosFrameSawLeftHalf = true;
            else if (vpX >= rtW * 0.42f && vpX <= rtW * 0.58f)
                g_iosFrameSawRightHalf = true;
        }
    }
#endif
    SetDirtyValue<float>(g_dirtyStates.viewport, g_viewport.x, vpX);
    SetDirtyValue<float>(g_dirtyStates.viewport, g_viewport.y, vpY);
    SetDirtyValue<float>(g_dirtyStates.viewport, g_viewport.width, vpW);
    SetDirtyValue<float>(g_dirtyStates.viewport, g_viewport.height, vpH);'''
        assert old_set_vp in vsrc, "Failed to locate ProcRenderCommand(SetViewport) in gpu/video.cpp"
        vsrc = vsrc.replace(old_set_vp, new_set_vp, 1)

        old_set_sc = '''static void ProcRenderCommand(const RenderCommands::SetScissorRect& args)
{
    SetDirtyValue<int32_t>(g_dirtyStates.scissorRect, g_scissorRect.top, args.top);
    SetDirtyValue<int32_t>(g_dirtyStates.scissorRect, g_scissorRect.left, args.left);
    SetDirtyValue<int32_t>(g_dirtyStates.scissorRect, g_scissorRect.bottom, args.bottom);
    SetDirtyValue<int32_t>(g_dirtyStates.scissorRect, g_scissorRect.right, args.right);
}'''
        new_set_sc = '''static void ProcRenderCommand(const RenderCommands::SetScissorRect& args)
{
    int32_t sTop = args.top;
    int32_t sLeft = args.left;
    int32_t sBottom = args.bottom;
    int32_t sRight = args.right;
#if defined(MARATHON_IOS_PORT)
    if (Config::AspectRatio != EAspectRatio::Original && g_renderTarget != nullptr &&
        g_renderTarget->width > g_renderTarget->height && g_renderTarget->height > 0)
    {
        const float rtW = static_cast<float>(g_renderTarget->width);
        const float rtH = static_cast<float>(g_renderTarget->height);
        const float rtAspect = rtW / rtH;
        if (rtAspect > WIDE_ASPECT_RATIO + 0.02f)
        {
            const float scW = static_cast<float>(sRight - sLeft);
            const float scH = static_cast<float>(sBottom - sTop);
            const bool isHardcoded720p =
                (sLeft == 0 && sTop == 0 && sRight == 1280 && sBottom == 720 &&
                 (g_renderTarget->width != 1280 || g_renderTarget->height != 720));
            const bool isCentered16x9Pillarbox =
                (sTop == 0 && std::fabs(scH - rtH) <= 2.0f && sLeft > 1 && scW < rtW - 2.0f &&
                 std::fabs(static_cast<float>(sLeft) - (rtW - scW) * 0.5f) <= 2.5f &&
                 scH > 0.0f && std::fabs((scW / scH) - WIDE_ASPECT_RATIO) < 0.03f);
            // During App::s_isLoading, never allow any 16:9 scissor box to clip zoomed ultrawide loading
            // backgrounds or loading tip text next to A/X button icons; also ensures pure-black full-screen clears.
            if (App::s_isLoading || isHardcoded720p || isCentered16x9Pillarbox)
            {
                sLeft = 0;
                sTop = 0;
                sRight = static_cast<int32_t>(g_renderTarget->width);
                sBottom = static_cast<int32_t>(g_renderTarget->height);
            }
        }
    }
#endif
    SetDirtyValue<int32_t>(g_dirtyStates.scissorRect, g_scissorRect.top, sTop);
    SetDirtyValue<int32_t>(g_dirtyStates.scissorRect, g_scissorRect.left, sLeft);
    SetDirtyValue<int32_t>(g_dirtyStates.scissorRect, g_scissorRect.bottom, sBottom);
    SetDirtyValue<int32_t>(g_dirtyStates.scissorRect, g_scissorRect.right, sRight);
}'''
        assert old_set_sc in vsrc, "Failed to locate ProcRenderCommand(SetScissorRect) in gpu/video.cpp"
        vsrc = vsrc.replace(old_set_sc, new_set_sc, 1)

        video_cpp.write_text(vsrc, encoding="utf-8")
        print("Patched gpu/video.cpp: unclamped hardcoded 16:9/720p viewport and scissor rects on ultrawide render targets.")

    # 5b. gpu/video.cpp: FIX FATAL SIGNAL 10 (SIGBUS) CRASH ON SONIC'S STORY / EVENT CUTSCENES (sub_82559928 -> sub_82554218)!
    # Upstream commit 233d707 ("Cleanup kernel imports #542") removed GUEST_FUNCTION_STUB and deleted 14 unimplemented
    # Xbox 360 D3D9 GPU command-buffer stubs, causing scripts/render/render_event.lua (e.g. Sonic's Story e0007) to fall
    # into recompiled D3D9 hardware ring-buffer code (__imp__sub_82559928 -> __imp__sub_82554218) and SIGBUS on PROT_NONE memory.
    # Restore safe no-op PPC_FUNC stubs ONLY for whichever of those 14 symbols are not yet implemented in video.cpp/guest_device.cpp.
    vsrc = video_cpp.read_text(encoding="utf-8")
    if "MARATHON_IOS_D3D9_STUBS_RESTORE" not in vsrc:
        guest_dev_cpp = video_cpp.parent / "guest_device.cpp"
        combined_gpu_src = vsrc + (guest_dev_cpp.read_text(encoding="utf-8") if guest_dev_cpp.exists() else "")
        d3d9_deleted_stubs = [
            "sub_8253EB38",
            "sub_8253EB78",
            "sub_82543BE0", # SetGammaRamp
            "sub_82543C68", # SetGammaRamp
            "sub_8272FAD0",
            "sub_82558E00",
            "sub_82559928", # Crashes render_event.lua (e0007 / Sonic's Story) with SIGBUS if unstubbed!
            "sub_82559C18",
            "sub_82700C18", # D3DXFilterTexture
            "sub_8254D598", # BeginConditional
            "sub_8254D7B0", # BeginConditional
            "sub_8254D9D0", # BeginConditional
            "sub_8254DB90", # BeginConditional
            "sub_8254DD40", # SetScreenExtentQueryMode
        ]
        missing_stubs = [sym for sym in d3d9_deleted_stubs if sym not in combined_gpu_src]
        if missing_stubs:
            stub_block = "\\n#if defined(MARATHON_IOS_PORT)\\n// MARATHON_IOS_D3D9_STUBS_RESTORE: prevent SIGBUS in unimplemented Xbox 360 D3D9 GPU ring-buffer functions (upstream 233d707 regression)\\n"
            for sym in missing_stubs:
                stub_block += f"PPC_FUNC({sym}) {{}}\\n"
            stub_block += "#endif\\n"
            vsrc = vsrc + stub_block
            video_cpp.write_text(vsrc, encoding="utf-8")
            print(f"Patched gpu/video.cpp: restored {len(missing_stubs)} deleted D3D9 GPU stubs ({', '.join(missing_stubs)}) to prevent SIGBUS crash.")

    # 5c. gpu/video.cpp: Native Sonic '06 Google Drive Cloud Save Conflict Dialog + Options Confirmation & Reload Modals
    vsrc = video_cpp.read_text(encoding="utf-8")
    if "MARATHON_IOS_CLOUD_SAVE_DIALOGS" not in vsrc:
        assert '#include "video.h"' in vsrc, "Failed to locate #include \\"video.h\\" in gpu/video.cpp"
        vsrc = vsrc.replace(
            '#include "video.h"',
            '#include "video.h"\\n'
            '#if defined(MARATHON_IOS_PORT)\\n'
            '#include <ios_cloud_save.h>\\n'
            '#include <locale/locale.h>\\n'
            '#include <atomic>\\n'
            '#include <ctime>\\n'
            '#include <cstdio>\\n'
            '#include <cstring>\\n'
            '#endif',
            1
        )
        cloud_dialog_impl = '''#if defined(MARATHON_IOS_PORT)
// MARATHON_IOS_CLOUD_SAVE_DIALOGS
static std::atomic<int> g_iosCloudModalRequest{0};

extern "C" void MarathonIOS_RequestCloudSaveModal(int modalKind)
{
    g_iosCloudModalRequest.store(modalKind, std::memory_order_release);
}

static std::string FormatIOSCloudSaveTimestampAndSize(int64_t epochSec, uint64_t sizeBytes)
{
    char dateBuf[32] = "Unknown";
    if (epochSec > 0)
    {
        time_t t = static_cast<time_t>(epochSec);
        struct tm tmBuf{};
        if (localtime_r(&t, &tmBuf) != nullptr)
        {
            std::snprintf(dateBuf, sizeof(dateBuf), "%04d-%02d-%02d %02d:%02d",
                          tmBuf.tm_year + 1900, tmBuf.tm_mon + 1, tmBuf.tm_mday,
                          tmBuf.tm_hour, tmBuf.tm_min);
        }
    }
    char sizeBuf[32] = "";
    if (sizeBytes >= 1024ULL * 1024ULL)
        std::snprintf(sizeBuf, sizeof(sizeBuf), "%.1f MB", static_cast<double>(sizeBytes) / (1024.0 * 1024.0));
    else if (sizeBytes > 0)
        std::snprintf(sizeBuf, sizeof(sizeBuf), "%llu KB", static_cast<unsigned long long>((sizeBytes + 1023ULL) / 1024ULL));
    else
        std::snprintf(sizeBuf, sizeof(sizeBuf), "0 KB");
    return std::string(dateBuf) + " (" + sizeBuf + ")";
}

static void DrawIOSCloudSaveDialogs()
{
    enum class ActiveCloudModal : int
    {
        None = 0,
        NotConfigured = 1,
        ConfirmSignOut = 2,
        ConfirmUpload = 3,
        ConfirmDownload = 4,
        Conflict = 5,
        ReloadPrompt = 6
    };

    static ActiveCloudModal s_activeModal = ActiveCloudModal::None;
    static std::string s_modalText{};
    static std::vector<std::string> s_modalButtons{};
    static int s_modalResult = -1;
    static int s_defaultBtn = 0;
    static int s_cancelBtn = 1;
    static bool s_reloadFadeBegun = false;

    if (s_reloadFadeBegun)
        return;

    if (s_activeModal == ActiveCloudModal::None)
    {
        if (!App::s_isInit || MessageWindow::s_isVisible || InstallerWizard::s_isVisible ||
            OptionsMenu::s_state == OptionsMenuState::Restarting)
        {
            return;
        }

        const int req = g_iosCloudModalRequest.exchange(0, std::memory_order_acq_rel);
        if (req == 1)
        {
            s_activeModal = ActiveCloudModal::NotConfigured;
            s_modalText = Localise("CloudSave_NotConfigured_Msg");
            s_modalButtons = { Localise("Common_OK") };
            s_defaultBtn = 0;
            s_cancelBtn = 0;
            s_modalResult = -1;
        }
        else if (req == 2)
        {
            s_activeModal = ActiveCloudModal::ConfirmSignOut;
            s_modalText = Localise("CloudSave_Confirm_SignOut");
            s_modalButtons = { Localise("Common_Yes"), Localise("Common_No") };
            s_defaultBtn = 1;
            s_cancelBtn = 1;
            s_modalResult = -1;
        }
        else if (req == 3)
        {
            s_activeModal = ActiveCloudModal::ConfirmUpload;
            s_modalText = Localise("CloudSave_Confirm_Upload");
            s_modalButtons = { Localise("Common_Yes"), Localise("Common_No") };
            s_defaultBtn = 1;
            s_cancelBtn = 1;
            s_modalResult = -1;
        }
        else if (req == 4)
        {
            s_activeModal = ActiveCloudModal::ConfirmDownload;
            s_modalText = Localise("CloudSave_Confirm_Download");
            s_modalButtons = { Localise("Common_Yes"), Localise("Common_No") };
            s_defaultBtn = 1;
            s_cancelBtn = 1;
            s_modalResult = -1;
        }
        else if (MarathonIOS_CloudSaveHasPendingConflict())
        {
            MarathonCloudSaveStatusSnapshot snap{};
            MarathonIOS_CloudSaveGetStatusSnapshot(&snap);
            std::string localLine = Localise("CloudSave_Conflict_LocalLabel") + ": " +
                                    FormatIOSCloudSaveTimestampAndSize(snap.localMtimeEpoch, snap.localSizeBytes);
            std::string cloudLine = Localise("CloudSave_Conflict_CloudLabel") + ": " +
                                    FormatIOSCloudSaveTimestampAndSize(snap.remoteMtimeEpoch, snap.remoteSizeBytes);
            if (snap.remoteDevice[0] != '\\\\0' && std::strcmp(snap.remoteDevice, "Google Drive") != 0)
                cloudLine += std::string(" - ") + snap.remoteDevice;

            s_activeModal = ActiveCloudModal::Conflict;
            s_modalText = Localise("CloudSave_Conflict_Header") + "\\\\n\\\\n" + localLine + "\\\\n" + cloudLine;
            s_modalButtons = {
                Localise("CloudSave_Conflict_UseCloud"),
                Localise("CloudSave_Conflict_KeepLocal"),
                Localise("CloudSave_Conflict_Cancel")
            };
            s_defaultBtn = 2;
            s_cancelBtn = 2;
            s_modalResult = -1;
        }
        else if (MarathonIOS_CloudSaveConsumeReloadNotice())
        {
            s_activeModal = ActiveCloudModal::ReloadPrompt;
            s_modalText = Localise("CloudSave_Downloaded_Msg");
            s_modalButtons = {
                Localise("CloudSave_Downloaded_Restart"),
                Localise("CloudSave_Downloaded_Later")
            };
            s_defaultBtn = 0;
            s_cancelBtn = 1;
            s_modalResult = -1;
        }
        else
        {
            return;
        }
    }

    if (MessageWindow::Open(s_modalText, &s_modalResult, s_modalButtons, s_defaultBtn, s_cancelBtn) == MSG_CLOSED)
    {
        const ActiveCloudModal finished = s_activeModal;
        const int chosen = s_modalResult;
        s_activeModal = ActiveCloudModal::None;
        s_modalResult = -1;

        if (finished == ActiveCloudModal::ConfirmSignOut && chosen == 0)
        {
            MarathonIOS_CloudSaveSignOut();
        }
        else if (finished == ActiveCloudModal::ConfirmUpload && chosen == 0)
        {
            MarathonIOS_CloudSaveUploadNow();
        }
        else if (finished == ActiveCloudModal::ConfirmDownload && chosen == 0)
        {
            MarathonIOS_CloudSaveDownloadNow();
        }
        else if (finished == ActiveCloudModal::Conflict)
        {
            if (chosen == 0)
                MarathonIOS_CloudSaveResolveConflict(MARATHON_CLOUD_CONFLICT_USE_CLOUD);
            else if (chosen == 1)
                MarathonIOS_CloudSaveResolveConflict(MARATHON_CLOUD_CONFLICT_KEEP_LOCAL);
            else
                MarathonIOS_CloudSaveResolveConflict(MARATHON_CLOUD_CONFLICT_CANCEL);
        }
        else if (finished == ActiveCloudModal::ReloadPrompt && chosen == 0)
        {
            s_reloadFadeBegun = true;
            Fader::FadeOut(1, []() { App::Restart({ "--use-cwd", "--skip-logos" }); });
        }
    }
}
#endif
'''
        old_mw_draw = "    ButtonWindow::Draw();\\n    MessageWindow::Draw();"
        new_mw_draw = (
            "    ButtonWindow::Draw();\\n"
            "#if defined(MARATHON_IOS_PORT)\\n"
            "    DrawIOSCloudSaveDialogs();\\n"
            "#endif\\n"
            "    MessageWindow::Draw();"
        )
        assert old_mw_draw in vsrc, "Failed to locate MessageWindow::Draw() in gpu/video.cpp"
        old_draw_imgui = "static void DrawImGui()"
        assert old_draw_imgui in vsrc, "Failed to locate static void DrawImGui() in gpu/video.cpp"
        vsrc = vsrc.replace(old_draw_imgui, cloud_dialog_impl + "\\n" + old_draw_imgui, 1)
        vsrc = vsrc.replace(old_mw_draw, new_mw_draw, 1)
        video_cpp.write_text(vsrc, encoding="utf-8")
        print("Patched gpu/video.cpp: wired native Sonic '06 Google Drive Cloud Save Conflict Dialog & confirmation modals.")

# 6. gpu/render_resolution.cpp: allocate full-widescreen coframebuffer0/1 & codepthstencil in Dedicated Fullscreen 2P
#    so both Smartphone 1 and Smartphone 2 render 3D scenes at native widescreen aspect ratio + 2x sharper horizontal detail!
render_res_cpp = video_cpp.parent / "render_resolution.cpp"
if render_res_cpp.exists():
    rsrc = render_res_cpp.read_text(encoding="utf-8")
    if "MARATHON_IOS_DEDICATED_COFBO" not in rsrc:
        assert '#include "render_resolution.h"' in rsrc, "Failed to locate #include \\"render_resolution.h\\" in gpu/render_resolution.cpp"
        rsrc = rsrc.replace(
            '#include "render_resolution.h"',
            '#include "render_resolution.h"\\n#if defined(MARATHON_IOS_PORT)\\n#define MARATHON_IOS_DEDICATED_COFBO 1\\n#include <ios_p2_server.h>\\n#endif',
            1
        )
        old_cofbo = '''    if (name.starts_with("coframebuffer") || name == "codepthstencil")
        return BufferSize { internalSize.Width / 2, internalSize.Height };'''
        new_cofbo = '''    if (name.starts_with("coframebuffer") || name == "codepthstencil")
    {
#if defined(MARATHON_IOS_PORT)
        if (!MarathonIOS_P2IsTVModeLocked() &&
            MarathonIOS_P2GetDedicatedScreenEnabled() &&
            MarathonIOS_P2IsConnected())
        {
            return internalSize;
        }
#endif
        return BufferSize { internalSize.Width / 2, internalSize.Height };
    }'''
        assert old_cofbo in rsrc, "Failed to locate coframebuffer BufferSize in gpu/render_resolution.cpp"
        rsrc = rsrc.replace(old_cofbo, new_cofbo, 1)
        render_res_cpp.write_text(rsrc, encoding="utf-8")
        print("Patched gpu/render_resolution.cpp: full-widescreen coframebuffer0/1 in Dedicated Fullscreen 2P.")
PY_ULTRAWIDE

echo "==> Patch iOS Clean-Room applicata con successo!"
`;
}

export function generateReadmeMd(_p: WorkflowTemplateParams): string {
  return `<div align="center">

<img src="ios/AppIcon.jpg" alt="KronosiOS App Icon" width="128" height="128" />

# KronosiOS

### Native Clean-Room iOS & iPadOS Port of *MarathonRecomp* v1.0.0 (*Sonic the Hedgehog 2006*)

**Native \`arm64\` · Metal 3 (Plume) · MetalFX Spatial Upscaling · 120Hz ProMotion · DualSense Adaptive Haptics · Local 2P & TV Mode**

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

**KronosiOS** brings [sonicnext-dev/MarathonRecomp](https://github.com/sonicnext-dev/MarathonRecomp.git) (**v1.0.0**, pinned to verified upstream commit \`048de7b788f575286277352c7c51b337dc24a68c\`) natively to iPhone and iPad using a clean-room modular overlay architecture inspired by [hiperema95-ctrl/edgyios](https://github.com/hiperema95-ctrl/edgyios).

Instead of maintaining a stale fork, the GitHub Actions CI pipeline clones upstream \`MarathonRecomp\` fresh on every build, applies the clean-room iOS overlay patches, cross-compiles all native \`arm64\` static libraries and Metal shaders on Apple Silicon runners, and outputs a ready-to-sideload \`.ipa\` (\`KronosiOS-v1.0.0-iOS-arm64.ipa\`) — **no Mac required**.

---

## Key iOS Features

### Graphics, Performance & Display
- **Native Metal 3 Rendering (\`Plume\`):** Full Metal 3 translation layer with hardware-accelerated command encoding and precompiled AIR/MetalLib shaders (zero runtime JIT requirement).
- **MetalFX Spatial Upscaling (\`A14+\`):** Crisp resolution upscaling with configurable internal resolution scale and MSAA options.
- **120Hz ProMotion & Frame Generation:** Smooth high-refresh-rate gameplay on ProMotion iPhones and iPads, with clean 60Hz fallback on standard displays.
- **Adaptive BC1–BC7 Texture Support:** Uses native hardware BC1–BC7 decompression on Apple GPU Family 7+ (\`A14\` and newer) and automatically falls back to optimized software BC1–BC7 decoding on \`A13\` devices.
- **Full-Screen & Ultrawide Support:** Edge-to-edge display adaptation across notch, Dynamic Island, and iPad aspect ratios.
- **Thermal Protection & Watchdog Recovery:** Continuous iOS thermal state monitoring (\`NSProcessInfoThermalState\`), graceful foreground/background Metal pause/resume, and automatic swap-chain recovery.

### Controllers, DualSense Haptics & Per-Character Lightbar
- **Universal Input Support:** Play with **Touch Controls**, **DualSense**, **DualShock 4 (DS4)**, **Xbox Wireless**, **MFi**, **Generic Bluetooth/USB Controllers** (with a built-in interactive button remapper), or **Keyboard & Mouse**.
- **Engine-State-Driven DualSense Haptics & Adaptive Triggers:**
  - Triggered strictly by real in-game character states and animations — never on unused face buttons, menus, or NPC conversations.
  - **Progressive Charge & Kinetic Resistance:** Gradual Spin Dash charge rumble and progressive **Silver Psychokinesis \`R2\` adaptive trigger resistance** that scales dynamically with captured objects and Action Gauge consumption.
  - **Dedicated Vibration ON/OFF Toggle:** Instant controller vibration toggle directly inside the in-game Input Options menu.
- **Per-Character Lightbar Sync (1P & 2P Independent):** Reads the active character directly from the in-game life-counter HUD — never hijacked by nearby buddy NPCs — updating DualSense / DS4 LED colors accurately for **Sonic** (Cobalt Blue), **Shadow** (Vivid Crimson), **Silver** (Cyan), **Tails** (Yellow), **Knuckles** (Red), **Blaze** (Purple), **Rouge** (Pink), **Omega** (Orange), and **Amy** (Rose), independently for Player 1 and Player 2 in split-screen!

### Action-Gauge Touch Controls & Localized Quick-HUD (Gear Menu)
- **Ultra-Low-Latency Direct Multi-Touch Overlay:** Direct \`UITouch\` handling with zero \`UIButton\` lag, smooth ABXY thumb-sliding, dynamic Sonic / Shadow / Silver theming, configurable opacity, tactile feedback, and auto-fade timer (\`4s\` / \`8s\` / \`Off\`).
- **Always-Accessible Auto-Fading Gear Button:** Even when physical controllers are connected and the virtual sticks hide cleanly, the Gear icon remains accessible (auto-fading after inactivity and waking on tap) so you can toggle TV Mode, 2P, or Diagnostics anytime.
- **15-Language System Auto-Localization:** Every Quick-HUD control, Gear option, controller mapper prompt, diagnostic toast, and Companion 2P interface automatically matches your iOS system language (\`en\`, \`it\`, \`ja\`, \`de\`, \`fr\`, \`es\`, \`pt\`, \`zh-Hans\`, \`zh-Hant\`, \`ko\`, \`ru\`, \`nl\`, \`pl\`, \`tr\`, \`ar\`), alongside the 6 in-game text languages.

### TV Mode (AirPlay / USB-C HDMI) + OLED Blackout
- **Dedicated External Display Mode:** Mirrors gameplay cleanly to your TV via AirPlay or USB-C/HDMI while keeping your iPhone/iPad as a dedicated controller or control surface.
- **Virtual ↔ Physical Controller Switch:** Switch between virtual touch P1 and physical P1/P2 controllers directly inside the TV Mode Gear bar.
- **4-Second OLED Battery-Saving Blackout:** When using physical controllers in TV Mode, the iPhone screen fades smoothly to pure black after 4 seconds to save OLED battery — tap anywhere to wake the Gear controls, and if a physical controller disconnects, control automatically returns to the virtual pad.

### Local 2-Player Multiplayer & Zero-Install Companion Web Pad
- **2-Player Bluetooth Support:** Connect two physical controllers for local Tag/Battle split-screen with automatic P1/P2 assignment and independent LED colors.
- **Built-in LAN Companion Web Controller:** Tap the **2P** icon in the Quick-HUD to spin up a 100% local Wi-Fi/Hotspot server (\`Network.framework\`) with an on-screen QR code — a second player can scan it on any phone or tablet browser and join instantly with zero app install.

### 3D Spatial Audio, Zero-Copy XISO, DLC, Mods & 10-Second Diagnostic \`LOG\`
- **iOS 3D Spatial Audio & Cutscenes:** Native 3D Audio DSP, static FFmpeg XMA/audio decoding, hardware-assisted VideoToolbox cutscene playback, and seamless \`AVAudioSession\` call/Bluetooth route recovery.
- **Direct Streaming \`.xiso\` / \`.iso\` Loader:** Select your 6+ GB Xbox 360 disc image directly inside the iOS Files launcher — the custom \`pread()\` streaming reader uses under 4 MB of RAM with zero PC extraction required.
- **Separate Official DLC & ChaosLoaderiOS Mod Support:** Import all 7 official Xbox 360 DLC packages separately in the launcher. Install and organize mods externally with [**ChaosLoaderiOS**](https://github.com/hiperema95-ctrl/ChaosLoaderiOS) into \`On My iPhone -> KronosiOS -> MarathonRecomp/mods/\` — KronosiOS automatically reads ChaosLoaderiOS profiles (\`mods/.modloader/profiles/Default.json\`, \`ModsConfig.toml\`), \`mod.ini\`, and loose mod folders on boot with case-insensitive iOS APFS path resolution (no built-in mod manager UI required).
- **10-Second Compact Diagnostic \`LOG\` + Native iOS Share Sheet:** Tap **\`LOG\`** in the Quick-HUD bar to monitor Video/Metal/FPS, Audio, Controllers/Haptics, and Thermal/RAM anomalies for 10 seconds (or tap again to stop early). KronosiOS saves a deduplicated ultra-compact snapshot (\`<= 12 KB\`) and automatically opens the native iOS Share Sheet (\`Save to Files\`, \`AirDrop\`, \`Messages\`, etc.) for effortless bug reporting.

---

## iOS & Metal Mod Optimization Playbook (AI-Ready Resource)

The low-level Apple Silicon and Metal optimization techniques engineered while building **KronosiOS** for heavy, high-poly community mods have been documented in a standalone, universal open-source playbook designed for any iOS/iPadOS console static recompilation project:

- **Repository:** [https://github.com/hiperema95-ctrl/ios-metal-recomp-playbook](https://github.com/hiperema95-ctrl/ios-metal-recomp-playbook)

**What the playbook covers:**
- **Vanilla Freeze architecture:** strict runtime isolation so mod optimizations never affect Vanilla gameplay.
- **Full-Session Flight Recorder profiling:** crash-safe 1Hz diagnostics, true \`realCpu\` (\`tot - wf - acq - pace\`), and \`usPerKTri\` silent GPU clock-down detection.
- **Pre-Metal Frustum & Distance Culling:** zero-hardcoded-address shader matrix auto-calibration and tight Index-Buffer AABBs (with skinned-mesh exclusion).
- **Zero-Flash Dynamic Scaling:** locked gameplay swapchain (\`CAMetalLayer.drawableSize\`), \`MTLFXSpatialScaler\` \`inputContentWidth\`/\`inputContentHeight\` scaling, and loading-screen-only output caps.
- **Apple Silicon Thermals, Multi-FPS Budgets & \`FG2x\` Recovery:** proactive anti-cook scaling and seamless Frame Generation auto-resume.
- **iOS Platform Fixes & UX:** unconditional post-call \`AVAudioSession\` recovery and Dynamic vs. Custom Advanced Mod controls.

> **For AI Coding Agents:** Developers can feed the single-file context bundle [\`llms-full.txt\`](https://raw.githubusercontent.com/hiperema95-ctrl/ios-metal-recomp-playbook/main/llms-full.txt) directly into **Gemini**, **Google AI Studio**, **Claude**, **Cursor**, or **Antigravity** to apply these architectures and avoid known dead-ends on future iOS/Metal ports.

---

## Device Compatibility

**Minimum OS Requirement:** **iOS 17.0 / iPadOS 17.0 or later** (\`arm64\` physical devices).

| SoC Family | Supported Devices | Metal 3 | MetalFX | BC1–BC7 Textures | Max Refresh Rate | Notes |
| :--- | :--- | :---: | :---: | :---: | :---: | :--- |
| **A18 / A18 Pro** | iPhone 16, 16 Plus, 16 Pro, 16 Pro Max, 16e | Full | Hardware | Hardware (GPU7+) | 60Hz / **120Hz ProMotion** | Peak performance, USB-C TV Mode, full FrameGen |
| **A17 Pro** | iPhone 15 Pro, 15 Pro Max, iPad mini (A17 Pro) | Full | Hardware | Hardware (GPU7+) | 60Hz / **120Hz ProMotion** | Peak performance, USB-C DisplayPort TV Mode |
| **A16 Bionic** | iPhone 14 Pro, 14 Pro Max, iPhone 15, 15 Plus, iPad (A16) | Full | Hardware | Hardware (GPU7+) | 60Hz / **120Hz ProMotion** | Recommended experience with MetalFX |
| **A15 Bionic** | iPhone 13 / mini / Pro / Pro Max, iPhone 14 / Plus, iPhone SE (3rd gen), iPad mini (6th gen) | Full | Hardware | Hardware (GPU7+) | 60Hz / **120Hz ProMotion** | Smooth gameplay, HW BC1–BC7 + MetalFX |
| **A14 Bionic** | iPhone 12 / mini / Pro / Pro Max, iPad Air (4th gen), iPad (10th gen) | Full | Hardware | Hardware (GPU7+) | 60Hz | Full Metal 3 + MetalFX + HW BC1–BC7 |
| **A13 Bionic** | iPhone 11 / 11 Pro / 11 Pro Max, iPhone SE (2nd gen), iPad (9th gen) | Full | — | Software Fallback | 60Hz | Automatic SW BC1–BC7 decoder; 720p recommended |
| **Apple M1 / M2 / M3 / M4** | iPad Pro (M1–M4), iPad Air (M1–M3) | Full | Hardware | Hardware (GPU7+) | 60Hz / **120Hz ProMotion** | Desktop-class throughput & USB-C 4K TV Mode |

> **Unsupported Devices:** Devices running iOS/iPadOS 16 or earlier, 32-bit hardware, or A12-and-older devices with \`< 4 GB\` RAM are not supported and may be terminated by iOS Jetsam memory limits.

---

## Repositories, Open-Source Libraries & Apple Frameworks

KronosiOS is built strictly on open-source software and native Apple iOS system frameworks — **zero third-party cloud APIs, analytics SDKs, ad networks, or external telemetry services are used anywhere in the app.**

### Upstream Repositories & Open-Source Dependencies
| Project / Library | Role in KronosiOS | License |
| :--- | :--- | :--- |
| [**sonicnext-dev/MarathonRecomp**](https://github.com/sonicnext-dev/MarathonRecomp.git) | Core *Sonic '06* Xbox 360 static recompilation runtime (pinned \`048de7b788f575286277352c7c51b337dc24a68c\` / v1.0.0) | GPL-3.0 |
| **XenonRecomp** & **XenosRecomp** | Upstream PowerPC (Xenon) & GPU (Xenos) static recompilation toolchain | Open Source (Upstream) |
| **Plume** | Metal 3 Rendering Hardware Interface (RHI) & shader translation layer | Open Source (Upstream) |
| **SDL3** | Cross-platform windowing, event loop, and audio/input integration | zlib |
| **FFmpeg** (\`arm64\` static iOS build) | Native XMA audio & video stream decoding | LGPL-2.1 |
| **FreeType** | Font rasterization for UI & launcher | FTL / GPL-2.0 |
| **Dear ImGui** | In-game overlay, options menus, and installer UI | MIT |
| **zstd** & **xxHash** | Fast asset decompression and content hashing | BSD-3 / BSD-2 |
| **toml++** & **stb** | Configuration parsing and lightweight image/media helpers | MIT / Public Domain |
| **DXC** (Host Build Tool) | Build-time DXIL shader compilation during GitHub Actions CI | LLVM / NCSA |
| [**hiperema95-ctrl/edgyios**](https://github.com/hiperema95-ctrl/edgyios) | Clean-room iOS overlay & GitHub Actions build architecture inspiration | Open Source |

### Native Apple iOS Frameworks Used (100% On-Device)
- **Graphics & Display:** \`Metal\`, \`MetalFX\` (weak-linked), \`QuartzCore\`, \`CoreGraphics\`, \`CoreImage\`, \`ImageIO\`, \`IOSurface\`, \`VideoToolbox\`, \`CoreMedia\`, \`CoreVideo\`
- **Controllers & Haptics:** \`GameController\`, \`CoreHaptics\`
- **Audio:** \`AVFoundation\`, \`AudioToolbox\`
- **UI, Storage & Local Networking:** \`UIKit\`, \`Foundation\`, \`CoreFoundation\`, \`UniformTypeIdentifiers\`, \`Network\` (strictly local LAN for 2P Companion Web Pad), \`Security\`

---

## Building the \`.ipa\` on GitHub Actions (No Mac Required)

1. **Fork or push** this repository to GitHub (Public repositories are safe — \`.gitignore\` and an automated CI audit step block any protected Xbox 360 binaries from ever being committed).
2. Extract the **3 required build inputs** from **your own legally owned** Xbox 360 copy of *Sonic the Hedgehog (2006)*:
   - \`default.xex\` (disc root)
   - \`shader.arc\` (\`/xenon/archives/shader.arc\`)
   - \`shader_lt.arc\` (\`/xenon/archives/shader_lt.arc\`)
3. Go to **GitHub → Settings → Secrets and variables → Actions → New repository secret**:
   - Create **\`GAME_FILES_ARCHIVE_URL\`** pointing to a private direct-download \`.zip\` containing \`default.xex\`, \`shader.arc\`, and \`shader_lt.arc\`.
   - **Using Google Drive?** Set sharing to *"Anyone with the link (Viewer)"* and use:
     \`https://drive.usercontent.google.com/download?id=YOUR_FILE_ID&export=download&confirm=t\`
     *(The workflow also automatically normalizes standard \`https://drive.google.com/file/d/YOUR_FILE_ID/view?usp=sharing\` links.)*
   - *(Alternatively, configure the 3 separate secrets: \`DEFAULT_XEX_URL\`, \`SHADER_ARC_URL\`, and \`SHADER_LT_ARC_URL\`.)*
4. Open **Actions → Build KronosiOS v1.0.0 iOS IPA → Run workflow**.
5. Download the build artifact **\`KronosiOS-v1.0.0-iOS-arm64.ipa\`** and install it on your iPhone or iPad using **Feather**, **LiveContainer**, **SideStore**, or **AltStore**.

---

## Installing Game Data on iPhone / iPad

1. Launch **KronosiOS** on your iPhone or iPad (iOS / iPadOS 17.0+).
2. **Base Game (Direct \`.xiso\` / \`.iso\`):** In the initial launcher step, pick your **\`.xiso\` / \`.iso\`** image directly from the iOS Files app (or place it in \`On My iPhone -> KronosiOS -> MarathonRecomp/\` for instant zero-copy detection).
3. **DLC (Separate Import):** In the **Select DLC** launcher step, add your legally owned Xbox 360 STFS/XContent DLC packages or extracted DLC folders (*Very Hard* Sonic/Shadow/Silver, *Team Attack Amigo*, *Mission Packs*).
4. **Mods (via ChaosLoaderiOS):** Install, toggle, and prioritize mods externally using [**ChaosLoaderiOS**](https://github.com/hiperema95-ctrl/ChaosLoaderiOS) targeting \`Files -> On My iPhone -> KronosiOS -> MarathonRecomp/mods/\` (or drop mod folders directly into \`mods/\`). KronosiOS loads enabled mods automatically on launch.

---

## Legal & Copyright Disclaimer

**KronosiOS** is an **unofficial, non-commercial fan project** created strictly for technical preservation and educational purposes. It is **not affiliated with, endorsed by, or authorized by SEGA Corporation, Sonic Team, Microsoft Corporation, or Apple Inc.**

All trademarks, service marks, game titles, characters, music, and assets — including *Sonic the Hedgehog* — are the exclusive property of **SEGA Corporation** and their respective owners. No copyrighted game binaries, archives, shaders, or assets are distributed in this repository.

Please read **[LEGAL.md](LEGAL.md)** in full before building, distributing, or contributing.
`;
}

export function generateLegalMd(_p: WorkflowTemplateParams): string {
  return `# Legal, Copyright, Licensing & Privacy Notice — KronosiOS

**Last Updated:** 2026  
**Project:** KronosiOS (Clean-Room iOS & iPadOS Port Overlay for \`sonicnext-dev/MarathonRecomp\` v1.0.0)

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
- Original Xbox 360 executables (\`default.xex\`) or original Xbox executables (\`default.xbe\`)
- Game shader archives (\`shader.arc\`, \`shader_lt.arc\`) or compiled proprietary shader blobs
- Game disc images (\`.iso\`, \`.xiso\`), game archives (\`.arc\`), textures, 3D models, animations, scripts, audio/XMA streams, music, cutscenes, or voice data
- Official Xbox 360 downloadable content (DLC) packages or STFS/XContent containers
- Proprietary console firmware, BIOS files, SDKs, or cryptographic keys
- Any copyrighted intellectual property belonging to **SEGA Corporation**, **Sonic Team**, or **Microsoft Corporation**

---

## 3. User Ownership Requirement & Clean-Room Static Recompilation

To compile or run **KronosiOS**, you **must** supply game files extracted exclusively from **your own legally acquired retail copy** of *Sonic the Hedgehog (2006)* for Xbox 360.

- **Clean-Room Interoperability:** This repository provides only platform adaptation layers (Metal 3 rendering integration, iOS touch/gamepad input, audio/video bridging, and build tooling) enabling user-supplied statically recompiled binaries to run on Apple \`arm64\` hardware.
- **Ephemeral CI Build Isolation:** When compiling via GitHub Actions:
  1. User-supplied build inputs (\`default.xex\`, \`shader.arc\`, \`shader_lt.arc\`) are downloaded transiently inside an isolated, ephemeral CI runner VM via private user-configured GitHub Secrets.
  2. Temporary copyrighted game inputs are securely removed prior to packaging the output \`.ipa\`.
  3. \`.gitignore\` and an automated CI copyright-audit step fail the build immediately if any protected game binary or archive is ever detected inside the tracked repository tree.
- **No Redistribution of Compiled Game Binaries:** Do **not** publicly redistribute compiled \`.ipa\` packages containing statically recompiled code or proprietary shaders derived from your personal copy of the game. Built artifacts are strictly for personal, non-commercial use by the lawful owner of the original software.

---

## 4. Open-Source License & Upstream Attributions

The original iOS integration code in this repository is made available under the **GNU General Public License v3.0 (GPL-3.0)** to remain fully compatible with upstream \`MarathonRecomp\`. When linked with upstream GPL-3.0 components, the resulting combined work is governed by the terms of the **GPL-3.0**.

### Upstream Repositories & Third-Party Open-Source Libraries
| Component | Upstream Source | License |
| :--- | :--- | :--- |
| **MarathonRecomp** | \`sonicnext-dev/MarathonRecomp\` (v1.0.0 / \`048de7b788f575286277352c7c51b337dc24a68c\`) | GPL-3.0 |
| **XenonRecomp / XenosRecomp** | Upstream Xenon PPC & Xenos GPU static recompilers | Upstream Open Source |
| **Plume** | Metal 3 RHI translation layer (upstream submodule) | Upstream Open Source |
| **SDL3** | Simple DirectMedia Layer 3 | zlib License |
| **FFmpeg** | Static \`arm64\` iOS audio/video decoding libraries (\`libavcodec\`, \`libavformat\`, \`libavutil\`, \`libswresample\`) | LGPL-2.1 (no GPL-incompatible non-free flags) |
| **FreeType** | FreeType font rendering library | FreeType License (FTL) / GPL-2.0 |
| **Dear ImGui** | Immediate-mode graphical user interface | MIT License |
| **zstd** | Zstandard lossless compression | BSD-3-Clause / GPL-2.0 |
| **xxHash** | Extremely fast non-cryptographic hashing | BSD-2-Clause |
| **toml++** | C++ TOML configuration parser | MIT License |
| **stb** | Single-file public domain / MIT helper libraries | MIT / Public Domain |
| **DirectXShaderCompiler (DXC)** | Host build-time shader compiler (CI only, not shipped in \`.ipa\`) | University of Illinois / NCSA (LLVM) |
| **edgyios (Inspiration)** | \`hiperema95-ctrl/edgyios\` — clean-room iOS overlay build workflow inspiration | Open Source |

All third-party libraries remain the property of their respective authors and are governed by their individual licenses.

---

## 5. Native Apple Frameworks & Zero-Telemetry Privacy Disclosure

KronosiOS links exclusively against standard, public Apple iOS/iPadOS system frameworks (\`Foundation\`, \`UIKit\`, \`Metal\`, \`MetalFX\`, \`QuartzCore\`, \`CoreGraphics\`, \`CoreImage\`, \`ImageIO\`, \`IOSurface\`, \`CoreHaptics\`, \`GameController\`, \`AVFoundation\`, \`AudioToolbox\`, \`CoreMedia\`, \`CoreVideo\`, \`VideoToolbox\`, \`UniformTypeIdentifiers\`, \`Network\`, \`CoreFoundation\`, \`Security\`).

- **Zero Telemetry & Zero Analytics:** KronosiOS contains **no** third-party analytics SDKs, crash-reporting servers, advertising frameworks, tracking identifiers, or background telemetry.
- **100% Local Networking:** The built-in Player 2 Companion Web Controller binds strictly to the device's local Wi-Fi / Personal Hotspot interface via Apple \`Network.framework\` and transmits zero data over the public internet.
- **User-Initiated Diagnostics Only:** The Quick-HUD \`LOG\` diagnostic recorder captures a compact technical snapshot (\`<= 12 KB\`) locally in the app's sandbox (\`Documents/MarathonRecomp/Logs/\`) and only leaves the device if and where the user explicitly shares it via the native iOS Share Sheet (\`UIActivityViewController\`).

---

## 6. Disclaimer of Warranty & Limitation of Liability

THIS SOFTWARE AND DOCUMENTATION ARE PROVIDED **"AS IS"**, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR CONTRIBUTORS BE LIABLE FOR ANY CLAIM, DAMAGES, OR OTHER LIABILITY ARISING FROM THE USE OF THIS SOFTWARE.

---

## 7. Intellectual Property & Rights-Holder Notice (DMCA Compliance)

We fully respect the intellectual property rights of **SEGA Corporation**, **Microsoft Corporation**, **Apple Inc.**, and all third-party creators. Although this repository is audited to contain zero copyrighted game assets, if you are a rights holder or authorized representative and believe any file in this repository inadvertently infringes your copyright or trademark rights, please open a repository issue or contact the repository maintainer directly with identification of the specific material. Valid requests will be reviewed and addressed promptly in good faith.
`;
}
