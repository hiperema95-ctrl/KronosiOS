// Clean-room Software BC1-BC7 (DXT1/DXT3/DXT5/ATI1/ATI2/BC6H/BC7) Texture Decoder for iOS Metal
// Used ONLY on Apple GPUs where MTLDevice.supportsBCTextureCompression == NO
// (Apple A13 / A14 / A15 / A16: iPhone 11..15, SE 2/3, iPad 9/10/Air 4/mini 6/A16).
// On Apple9 (iPhone 15 Pro / 16 series) and M1-M4 iPads, hardware BC decompression is used directly (0% CPU overhead).
#pragma once

#include <algorithm>
#include <cstdint>
#include <cstring>

namespace marathon_ios {

enum class BCFormat : uint8_t {
    None = 0,
    BC1_UNORM,
    BC1_SRGB,
    BC2_UNORM,
    BC2_SRGB,
    BC3_UNORM,
    BC3_SRGB,
    BC4_UNORM,
    BC4_SNORM,
    BC5_UNORM,
    BC5_SNORM,
    BC6H_UF16,
    BC6H_SF16,
    BC7_UNORM,
    BC7_SRGB
};

static inline uint32_t GetBCDecodedBytesPerPixel(BCFormat fmt) {
    switch (fmt) {
        case BCFormat::BC4_UNORM:
        case BCFormat::BC4_SNORM:
            return 1;
        case BCFormat::BC5_UNORM:
        case BCFormat::BC5_SNORM:
            return 2;
        case BCFormat::BC6H_UF16:
        case BCFormat::BC6H_SF16:
            return 8; // RGBA16Float
        case BCFormat::None:
            return 0;
        default:
            return 4; // RGBA8
    }
}

static inline uint32_t GetBCBlockBytes(BCFormat fmt) {
    switch (fmt) {
        case BCFormat::BC1_UNORM:
        case BCFormat::BC1_SRGB:
        case BCFormat::BC4_UNORM:
        case BCFormat::BC4_SNORM:
            return 8;
        case BCFormat::None:
            return 0;
        default:
            return 16;
    }
}

namespace detail {

static inline uint16_t ReadU16LE(const uint8_t* p) {
    return static_cast<uint16_t>(p[0]) | (static_cast<uint16_t>(p[1]) << 8);
}

static inline uint32_t ReadU32LE(const uint8_t* p) {
    return static_cast<uint32_t>(p[0]) |
           (static_cast<uint32_t>(p[1]) << 8) |
           (static_cast<uint32_t>(p[2]) << 16) |
           (static_cast<uint32_t>(p[3]) << 24);
}

static inline uint64_t ReadU64LE(const uint8_t* p) {
    return static_cast<uint64_t>(ReadU32LE(p)) |
           (static_cast<uint64_t>(ReadU32LE(p + 4)) << 32);
}

struct BitReader128 {
    uint64_t lo;
    uint64_t hi;
    uint32_t pos;

    explicit BitReader128(const uint8_t* block)
        : lo(ReadU64LE(block)), hi(ReadU64LE(block + 8)), pos(0) {}

    uint32_t Read(uint32_t bits) {
        if (bits == 0) return 0;
        uint32_t val = 0;
        if (pos < 64) {
            if (pos + bits <= 64) {
                val = static_cast<uint32_t>((lo >> pos) & ((1ULL << bits) - 1ULL));
            } else {
                const uint32_t loBits = 64 - pos;
                const uint32_t hiBits = bits - loBits;
                val = static_cast<uint32_t>(lo >> pos) |
                      (static_cast<uint32_t>(hi & ((1ULL << hiBits) - 1ULL)) << loBits);
            }
        } else {
            val = static_cast<uint32_t>((hi >> (pos - 64)) & ((1ULL << bits) - 1ULL));
        }
        pos += bits;
        return val;
    }

    uint32_t PeekAt(uint32_t bitPos, uint32_t bits) const {
        if (bits == 0) return 0;
        if (bitPos < 64) {
            if (bitPos + bits <= 64) {
                return static_cast<uint32_t>((lo >> bitPos) & ((1ULL << bits) - 1ULL));
            }
            const uint32_t loBits = 64 - bitPos;
            const uint32_t hiBits = bits - loBits;
            return static_cast<uint32_t>(lo >> bitPos) |
                   (static_cast<uint32_t>(hi & ((1ULL << hiBits) - 1ULL)) << loBits);
        }
        return static_cast<uint32_t>((hi >> (bitPos - 64)) & ((1ULL << bits) - 1ULL));
    }
};

static inline void DecodeRGB565(uint16_t c, uint8_t& r, uint8_t& g, uint8_t& b) {
    const uint32_t r5 = (c >> 11) & 0x1F;
    const uint32_t g6 = (c >> 5) & 0x3F;
    const uint32_t b5 = c & 0x1F;
    r = static_cast<uint8_t>((r5 << 3) | (r5 >> 2));
    g = static_cast<uint8_t>((g6 << 2) | (g6 >> 4));
    b = static_cast<uint8_t>((b5 << 3) | (b5 >> 2));
}

static inline void DecodeBC1Block(const uint8_t* src, uint8_t outRGBA[16 * 4], bool forceFourColor) {
    const uint16_t c0 = ReadU16LE(src);
    const uint16_t c1 = ReadU16LE(src + 2);
    const uint32_t indices = ReadU32LE(src + 4);

    uint8_t pal[4][4];
    DecodeRGB565(c0, pal[0][0], pal[0][1], pal[0][2]);
    pal[0][3] = 255;
    DecodeRGB565(c1, pal[1][0], pal[1][1], pal[1][2]);
    pal[1][3] = 255;

    if (forceFourColor || c0 > c1) {
        pal[2][0] = static_cast<uint8_t>((2 * pal[0][0] + pal[1][0] + 1) / 3);
        pal[2][1] = static_cast<uint8_t>((2 * pal[0][1] + pal[1][1] + 1) / 3);
        pal[2][2] = static_cast<uint8_t>((2 * pal[0][2] + pal[1][2] + 1) / 3);
        pal[2][3] = 255;
        pal[3][0] = static_cast<uint8_t>((pal[0][0] + 2 * pal[1][0] + 1) / 3);
        pal[3][1] = static_cast<uint8_t>((pal[0][1] + 2 * pal[1][1] + 1) / 3);
        pal[3][2] = static_cast<uint8_t>((pal[0][2] + 2 * pal[1][2] + 1) / 3);
        pal[3][3] = 255;
    } else {
        pal[2][0] = static_cast<uint8_t>((pal[0][0] + pal[1][0]) >> 1);
        pal[2][1] = static_cast<uint8_t>((pal[0][1] + pal[1][1]) >> 1);
        pal[2][2] = static_cast<uint8_t>((pal[0][2] + pal[1][2]) >> 1);
        pal[2][3] = 255;
        pal[3][0] = 0;
        pal[3][1] = 0;
        pal[3][2] = 0;
        pal[3][3] = 0;
    }

    for (uint32_t i = 0; i < 16; ++i) {
        const uint32_t idx = (indices >> (i * 2)) & 0x3u;
        outRGBA[i * 4 + 0] = pal[idx][0];
        outRGBA[i * 4 + 1] = pal[idx][1];
        outRGBA[i * 4 + 2] = pal[idx][2];
        outRGBA[i * 4 + 3] = pal[idx][3];
    }
}

static inline void DecodeBC4UnormBlock(const uint8_t* src, uint8_t outR[16]) {
    const uint32_t a0 = src[0];
    const uint32_t a1 = src[1];
    uint8_t lut[8];
    lut[0] = static_cast<uint8_t>(a0);
    lut[1] = static_cast<uint8_t>(a1);
    if (a0 > a1) {
        for (uint32_t i = 1; i <= 6; ++i) {
            lut[i + 1] = static_cast<uint8_t>(((7 - i) * a0 + i * a1 + 3) / 7);
        }
    } else {
        for (uint32_t i = 1; i <= 4; ++i) {
            lut[i + 1] = static_cast<uint8_t>(((5 - i) * a0 + i * a1 + 2) / 5);
        }
        lut[6] = 0;
        lut[7] = 255;
    }
    uint64_t bits = 0;
    for (uint32_t b = 0; b < 6; ++b) {
        bits |= static_cast<uint64_t>(src[2 + b]) << (b * 8);
    }
    for (uint32_t i = 0; i < 16; ++i) {
        outR[i] = lut[(bits >> (i * 3)) & 0x7u];
    }
}

static inline void DecodeBC4SnormBlock(const uint8_t* src, uint8_t outR[16]) {
    int32_t a0 = static_cast<int8_t>(src[0]);
    int32_t a1 = static_cast<int8_t>(src[1]);
    if (a0 == -128) a0 = -127;
    if (a1 == -128) a1 = -127;
    int8_t lut[8];
    lut[0] = static_cast<int8_t>(a0);
    lut[1] = static_cast<int8_t>(a1);
    if (a0 > a1) {
        for (int32_t i = 1; i <= 6; ++i) {
            const int32_t num = (7 - i) * a0 + i * a1;
            const int32_t v = (num >= 0) ? ((num + 3) / 7) : ((num - 3) / 7);
            lut[i + 1] = static_cast<int8_t>(std::clamp(v, -127, 127));
        }
    } else {
        for (int32_t i = 1; i <= 4; ++i) {
            const int32_t num = (5 - i) * a0 + i * a1;
            const int32_t v = (num >= 0) ? ((num + 2) / 5) : ((num - 2) / 5);
            lut[i + 1] = static_cast<int8_t>(std::clamp(v, -127, 127));
        }
        lut[6] = -127;
        lut[7] = 127;
    }
    uint64_t bits = 0;
    for (uint32_t b = 0; b < 6; ++b) {
        bits |= static_cast<uint64_t>(src[2 + b]) << (b * 8);
    }
    for (uint32_t i = 0; i < 16; ++i) {
        outR[i] = static_cast<uint8_t>(lut[(bits >> (i * 3)) & 0x7u]);
    }
}

static inline void DecodeBC2Block(const uint8_t* src, uint8_t outRGBA[16 * 4]) {
    DecodeBC1Block(src + 8, outRGBA, true);
    const uint64_t alphaBits = ReadU64LE(src);
    for (uint32_t i = 0; i < 16; ++i) {
        const uint32_t nib = static_cast<uint32_t>((alphaBits >> (i * 4)) & 0xFu);
        outRGBA[i * 4 + 3] = static_cast<uint8_t>((nib << 4) | nib);
    }
}

static inline void DecodeBC3Block(const uint8_t* src, uint8_t outRGBA[16 * 4]) {
    DecodeBC1Block(src + 8, outRGBA, true);
    uint8_t alpha[16];
    DecodeBC4UnormBlock(src, alpha);
    for (uint32_t i = 0; i < 16; ++i) {
        outRGBA[i * 4 + 3] = alpha[i];
    }
}

static inline void DecodeBC5Block(const uint8_t* src, uint8_t outRG[16 * 2], bool isSigned) {
    uint8_t ch0[16];
    uint8_t ch1[16];
    if (isSigned) {
        DecodeBC4SnormBlock(src, ch0);
        DecodeBC4SnormBlock(src + 8, ch1);
    } else {
        DecodeBC4UnormBlock(src, ch0);
        DecodeBC4UnormBlock(src + 8, ch1);
    }
    for (uint32_t i = 0; i < 16; ++i) {
        outRG[i * 2 + 0] = ch0[i];
        outRG[i * 2 + 1] = ch1[i];
    }
}

// Direct3D 11 / Khronos BPTC 2-subset (64 entries, 1 bit/texel) & 3-subset (64 entries, 2 bits/texel) partition tables
static constexpr uint16_t kBPTCPartition2[64] = {
    0xCCCC, 0x8888, 0xEEEE, 0xECC8, 0xC880, 0xFEEC, 0xFEC8, 0xEC80,
    0xC800, 0xFFEC, 0xFE80, 0xE800, 0xFFE8, 0xFF00, 0xFFF0, 0xF000,
    0xF710, 0x008E, 0x7100, 0x08CE, 0x008C, 0x7310, 0x3100, 0x8CCE,
    0x088C, 0x3110, 0x6666, 0x366C, 0x17E8, 0x0FF0, 0x718E, 0x399C,
    0xAAAA, 0xF0F0, 0x5A5A, 0x33CC, 0x3C3C, 0x55AA, 0x9696, 0xA55A,
    0x73CE, 0x13C8, 0x324C, 0x3BDC, 0x6996, 0xC33C, 0x9966, 0x0660,
    0x0272, 0x04E4, 0x4E40, 0x2720, 0xC936, 0x936C, 0x39C6, 0x639C,
    0x9336, 0x9CC6, 0x817E, 0xE718, 0xCCF0, 0x0FCC, 0x7744, 0xEE22
};

static constexpr uint32_t kBPTCPartition3[64] = {
    0xAA685050u, 0x6A5A5040u, 0x5A5A4200u, 0x5450A0A8u,
    0xA5A50000u, 0xA0A05050u, 0x5555A0A0u, 0x5A5A5050u,
    0xAA550000u, 0xAA555500u, 0xAAAA5500u, 0x90909090u,
    0x94949494u, 0xA4A4A4A4u, 0xA9A59450u, 0x2A0A4250u,
    0xA5945040u, 0x0A425054u, 0xA5A5A500u, 0x55A0A0A0u,
    0xA8A85454u, 0x6A6A4040u, 0xA4A45000u, 0x1A1A0500u,
    0x0050A4A4u, 0xAAA59090u, 0x14696914u, 0x69691400u,
    0xA08585A0u, 0xAA821414u, 0x50A4A450u, 0x6A5A0200u,
    0xA9A58000u, 0x5090A0A8u, 0xA8A09050u, 0x24242424u,
    0x00AA5500u, 0x24924924u, 0x24499224u, 0x50A50A50u,
    0x500AA550u, 0xAAAA4444u, 0x66660000u, 0xA5A0A5A0u,
    0x50A050A0u, 0x69286928u, 0x44AAAA44u, 0x66666600u,
    0xAA444444u, 0x54A854A8u, 0x95809580u, 0x96969600u,
    0xA85454A8u, 0x80959580u, 0xAA141414u, 0x96960000u,
    0xAAAA1414u, 0xA05050A0u, 0xA0A5A5A0u, 0x96000000u,
    0x40804080u, 0xA9A8A9A8u, 0xAAAAAA44u, 0x2A4A5254u
};

static constexpr uint8_t kBPTCAnchor2[64] = {
    15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15,
    15,  2,  8,  2,  2,  8,  8, 15,  2,  8,  2,  2,  8,  8,  2,  2,
    15, 15,  6,  8,  2,  8, 15, 15,  2,  8,  2,  2,  2, 15, 15,  6,
     6,  2,  6,  8, 15, 15,  2,  2, 15, 15, 15, 15, 15,  2,  2, 15
};

static constexpr uint8_t kBPTCAnchor3_2[64] = {
     3,  3, 15, 15,  8,  3, 15, 15,  8,  8,  6,  6,  6,  5,  3,  3,
     3,  3,  8, 15,  3,  3,  6, 10,  5,  8,  8,  6,  8,  5, 15, 15,
     8, 15,  3,  5,  6, 10,  8, 15, 15,  3, 15,  5, 15, 15, 15, 15,
     3, 15,  5,  5,  5,  8,  5, 10,  5, 10,  8, 13, 15, 12,  3,  3
};

static constexpr uint8_t kBPTCAnchor3_3[64] = {
    15,  8,  8,  3, 15, 15,  3,  8, 15, 15, 15, 15, 15, 15, 15,  8,
    15,  8, 15,  3, 15,  8, 15,  8,  3, 15,  6, 10, 15, 15, 10,  8,
    15,  3, 15, 10, 10,  8,  9, 10,  6, 15,  8, 15,  3,  6,  6,  8,
    15,  3, 15, 15, 15, 15, 15, 15, 15, 15, 15, 15,  3, 15, 15,  8
};

static constexpr uint8_t kBPTCWeights2[4]  = { 0, 21, 43, 64 };
static constexpr uint8_t kBPTCWeights3[8]  = { 0, 9, 18, 27, 37, 46, 55, 64 };
static constexpr uint8_t kBPTCWeights4[16] = { 0, 4, 9, 13, 17, 21, 26, 30, 34, 38, 43, 47, 51, 55, 60, 64 };

static inline uint8_t BPTCInterpolate(uint32_t e0, uint32_t e1, uint32_t idx, uint32_t indexBits) {
    uint32_t w = 0;
    if (indexBits == 2) w = kBPTCWeights2[idx & 3u];
    else if (indexBits == 3) w = kBPTCWeights3[idx & 7u];
    else w = kBPTCWeights4[idx & 15u];
    return static_cast<uint8_t>((((64u - w) * e0 + w * e1 + 32u) >> 6));
}

static inline uint8_t BC7Unquantize(uint32_t val, uint32_t bits) {
    val <<= (8u - bits);
    return static_cast<uint8_t>(val | (val >> bits));
}

static inline void DecodeBC7Block(const uint8_t* src, uint8_t outRGBA[16 * 4]) {
    const uint8_t firstByte = src[0];
    if (firstByte == 0) {
        std::memset(outRGBA, 0, 16 * 4);
        return;
    }

    uint32_t mode = 0;
    while (((firstByte >> mode) & 1u) == 0u) {
        ++mode;
    }

    struct BC7ModeInfo {
        uint8_t subsets;
        uint8_t partitionBits;
        uint8_t rotationBits;
        uint8_t indexSelectionBit;
        uint8_t colorBits;
        uint8_t alphaBits;
        uint8_t endpointPBits;
        uint8_t sharedPBits;
        uint8_t indexBits;
        uint8_t indexBits2;
    };

    static constexpr BC7ModeInfo kModes[8] = {
        { 3, 4, 0, 0, 4, 0, 1, 0, 3, 0 }, // Mode 0
        { 2, 6, 0, 0, 6, 0, 0, 1, 3, 0 }, // Mode 1
        { 3, 6, 0, 0, 5, 0, 0, 0, 2, 0 }, // Mode 2
        { 2, 6, 0, 0, 7, 0, 1, 0, 2, 0 }, // Mode 3
        { 1, 0, 2, 1, 5, 6, 0, 0, 2, 3 }, // Mode 4
        { 1, 0, 2, 0, 7, 8, 0, 0, 2, 2 }, // Mode 5
        { 1, 0, 0, 0, 7, 7, 1, 0, 4, 0 }, // Mode 6
        { 2, 6, 0, 0, 5, 5, 1, 0, 2, 0 }, // Mode 7
    };

    const BC7ModeInfo& m = kModes[mode];
    BitReader128 br(src);
    br.Read(mode + 1); // consume mode bits

    const uint32_t partition = br.Read(m.partitionBits);
    const uint32_t rotation = br.Read(m.rotationBits);
    const uint32_t indexSelection = br.Read(m.indexSelectionBit);

    const uint32_t numEndpoints = static_cast<uint32_t>(m.subsets) * 2u;
    uint32_t ep[6][4] = {};

    for (uint32_t c = 0; c < 3; ++c) {
        for (uint32_t i = 0; i < numEndpoints; ++i) {
            ep[i][c] = br.Read(m.colorBits);
        }
    }
    if (m.alphaBits > 0) {
        for (uint32_t i = 0; i < numEndpoints; ++i) {
            ep[i][3] = br.Read(m.alphaBits);
        }
    }

    uint32_t colorPrec = m.colorBits;
    uint32_t alphaPrec = m.alphaBits;
    if (m.endpointPBits) {
        for (uint32_t i = 0; i < numEndpoints; ++i) {
            const uint32_t p = br.Read(1);
            ep[i][0] = (ep[i][0] << 1) | p;
            ep[i][1] = (ep[i][1] << 1) | p;
            ep[i][2] = (ep[i][2] << 1) | p;
            if (m.alphaBits > 0) {
                ep[i][3] = (ep[i][3] << 1) | p;
            }
        }
        colorPrec += 1;
        if (m.alphaBits > 0) alphaPrec += 1;
    } else if (m.sharedPBits) {
        for (uint32_t s = 0; s < m.subsets; ++s) {
            const uint32_t p = br.Read(1);
            for (uint32_t k = 0; k < 2; ++k) {
                const uint32_t i = s * 2 + k;
                ep[i][0] = (ep[i][0] << 1) | p;
                ep[i][1] = (ep[i][1] << 1) | p;
                ep[i][2] = (ep[i][2] << 1) | p;
            }
        }
        colorPrec += 1;
    }

    for (uint32_t i = 0; i < numEndpoints; ++i) {
        ep[i][0] = BC7Unquantize(ep[i][0], colorPrec);
        ep[i][1] = BC7Unquantize(ep[i][1], colorPrec);
        ep[i][2] = BC7Unquantize(ep[i][2], colorPrec);
        ep[i][3] = (alphaPrec > 0) ? BC7Unquantize(ep[i][3], alphaPrec) : 255u;
    }

    uint8_t subsetOf[16];
    uint8_t anchor1 = 0xFF;
    uint8_t anchor2 = 0xFF;
    if (m.subsets == 1) {
        std::memset(subsetOf, 0, sizeof(subsetOf));
    } else if (m.subsets == 2) {
        const uint16_t mask = kBPTCPartition2[partition & 63u];
        anchor1 = kBPTCAnchor2[partition & 63u];
        for (uint32_t i = 0; i < 16; ++i) {
            subsetOf[i] = static_cast<uint8_t>((mask >> i) & 1u);
        }
    } else {
        const uint32_t mask = kBPTCPartition3[partition & 63u];
        anchor1 = kBPTCAnchor3_2[partition & 63u];
        anchor2 = kBPTCAnchor3_3[partition & 63u];
        for (uint32_t i = 0; i < 16; ++i) {
            subsetOf[i] = static_cast<uint8_t>((mask >> (i * 2)) & 3u);
        }
    }

    uint8_t idx1[16];
    for (uint32_t i = 0; i < 16; ++i) {
        const bool isAnchor = (i == 0 || i == anchor1 || i == anchor2);
        idx1[i] = static_cast<uint8_t>(br.Read(isAnchor ? (m.indexBits - 1u) : m.indexBits));
    }

    uint8_t idx2[16] = {};
    if (m.indexBits2 > 0) {
        for (uint32_t i = 0; i < 16; ++i) {
            const bool isAnchor = (i == 0);
            idx2[i] = static_cast<uint8_t>(br.Read(isAnchor ? (m.indexBits2 - 1u) : m.indexBits2));
        }
    }

    for (uint32_t i = 0; i < 16; ++i) {
        const uint32_t s = subsetOf[i];
        const uint32_t e0 = s * 2u;
        const uint32_t e1 = e0 + 1u;

        uint32_t colorIdx = idx1[i];
        uint32_t colorIdxBits = m.indexBits;
        uint32_t alphaIdx = idx1[i];
        uint32_t alphaIdxBits = m.indexBits;

        if (m.indexBits2 > 0) {
            if (indexSelection == 0) {
                alphaIdx = idx2[i];
                alphaIdxBits = m.indexBits2;
            } else {
                colorIdx = idx2[i];
                colorIdxBits = m.indexBits2;
            }
        }

        uint8_t r = BPTCInterpolate(ep[e0][0], ep[e1][0], colorIdx, colorIdxBits);
        uint8_t g = BPTCInterpolate(ep[e0][1], ep[e1][1], colorIdx, colorIdxBits);
        uint8_t b = BPTCInterpolate(ep[e0][2], ep[e1][2], colorIdx, colorIdxBits);
        uint8_t a = (m.alphaBits > 0) ? BPTCInterpolate(ep[e0][3], ep[e1][3], alphaIdx, alphaIdxBits) : 255u;

        if (rotation == 1) std::swap(r, a);
        else if (rotation == 2) std::swap(g, a);
        else if (rotation == 3) std::swap(b, a);

        outRGBA[i * 4 + 0] = r;
        outRGBA[i * 4 + 1] = g;
        outRGBA[i * 4 + 2] = b;
        outRGBA[i * 4 + 3] = a;
    }
}

static inline int32_t SignExtend(int32_t val, uint32_t bits) {
    const uint32_t shift = 32u - bits;
    return (val << shift) >> shift;
}

static inline int32_t BC6HUnquantize(int32_t val, uint32_t bits, bool isSigned) {
    if (!isSigned) {
        if (bits >= 15) return val;
        if (val == 0) return 0;
        if (val == ((1 << bits) - 1)) return 0xFFFF;
        return ((val << 16) + 0x8000) >> bits;
    }
    if (bits >= 16) return val;
    bool neg = false;
    if (val < 0) {
        neg = true;
        val = -val;
    }
    int32_t unq = 0;
    if (val == 0) {
        unq = 0;
    } else if (val >= ((1 << (bits - 1)) - 1)) {
        unq = 0x7FFF;
    } else {
        unq = ((val << 15) + 0x4000) >> (bits - 1);
    }
    return neg ? -unq : unq;
}

static inline uint16_t BC6HFinishUnquantize(int32_t val, bool isSigned) {
    if (!isSigned) {
        return static_cast<uint16_t>((val * 31) >> 6);
    }
    val = (val < 0) ? -(((-val) * 31) >> 5) : ((val * 31) >> 5);
    uint16_t signBit = 0;
    if (val < 0) {
        signBit = 0x8000u;
        val = -val;
    }
    if (val > 0x7BFF) val = 0x7BFF;
    return static_cast<uint16_t>(signBit | static_cast<uint16_t>(val));
}

static inline uint32_t ReverseBits(uint32_t v, uint32_t n) {
    uint32_t r = 0;
    for (uint32_t i = 0; i < n; ++i) {
        r = (r << 1) | ((v >> i) & 1u);
    }
    return r;
}

static inline void DecodeBC6HBlock(const uint8_t* src, uint16_t outRGBA16F[16 * 4], bool isSigned) {
    BitReader128 br(src);
    const uint32_t mode2 = br.PeekAt(0, 2);
    const uint32_t mode5 = br.PeekAt(0, 5);

    int modeIdx = -1;
    if (mode2 == 0x00) modeIdx = 0;
    else if (mode2 == 0x01) modeIdx = 1;
    else {
        switch (mode5) {
            case 0x02: modeIdx = 2; break;
            case 0x06: modeIdx = 3; break;
            case 0x0A: modeIdx = 4; break;
            case 0x0E: modeIdx = 5; break;
            case 0x12: modeIdx = 6; break;
            case 0x16: modeIdx = 7; break;
            case 0x1A: modeIdx = 8; break;
            case 0x1E: modeIdx = 9; break;
            case 0x03: modeIdx = 10; break;
            case 0x07: modeIdx = 11; break;
            case 0x0B: modeIdx = 12; break;
            case 0x0F: modeIdx = 13; break;
            default: modeIdx = -1; break;
        }
    }

    if (modeIdx < 0) {
        for (uint32_t i = 0; i < 16; ++i) {
            outRGBA16F[i * 4 + 0] = 0;
            outRGBA16F[i * 4 + 1] = 0;
            outRGBA16F[i * 4 + 2] = 0;
            outRGBA16F[i * 4 + 3] = 0x3C00u;
        }
        return;
    }

    const bool twoSubsets = (modeIdx <= 9);
    const bool transformed = (modeIdx != 9 && modeIdx != 10);
    static constexpr uint8_t kEpBits[14] = { 10, 7, 11, 11, 11, 9, 8, 8, 8, 6, 10, 11, 12, 16 };
    static constexpr uint8_t kDeltaR[14] = {  5, 6,  5,  4,  4, 5, 6, 5, 5, 6, 10,  9,  8,  4 };
    static constexpr uint8_t kDeltaG[14] = {  5, 6,  4,  5,  4, 5, 5, 6, 5, 6, 10,  9,  8,  4 };
    static constexpr uint8_t kDeltaB[14] = {  5, 6,  4,  4,  5, 5, 5, 5, 6, 6, 10,  9,  8,  4 };

    const uint32_t epPrec = kEpBits[modeIdx];
    const uint32_t dPrec[3] = { kDeltaR[modeIdx], kDeltaG[modeIdx], kDeltaB[modeIdx] };

    int32_t r0 = 0, g0 = 0, b0 = 0, r1 = 0, g1 = 0, b1 = 0;
    int32_t r2 = 0, g2 = 0, b2 = 0, r3 = 0, g3 = 0, b3 = 0;
    uint32_t partition = 0;

    auto gbits = [&](uint32_t pos, uint32_t len) -> int32_t {
        return static_cast<int32_t>(br.PeekAt(pos, len));
    };

    switch (modeIdx) {
        case 0: // 10.5.5.5
            g2 = gbits(2, 1) << 4; b2 = gbits(3, 1) << 4; b3 = gbits(4, 1) << 4;
            r0 = gbits(5, 10); g0 = gbits(15, 10); b0 = gbits(25, 10);
            r1 = gbits(35, 5); g3 |= gbits(40, 1) << 4; g2 |= gbits(41, 4);
            g1 = gbits(45, 5); b3 |= gbits(50, 1); g3 |= gbits(51, 4);
            b1 = gbits(55, 5); b3 |= gbits(60, 1) << 1; b2 |= gbits(61, 4);
            r2 = gbits(65, 5); b3 |= gbits(70, 1) << 2; r3 = gbits(71, 5); b3 |= gbits(76, 1) << 3;
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 1: // 7.6.6.6
            g2 = gbits(2, 1) << 5; g3 = gbits(3, 2) << 4;
            r0 = gbits(5, 7); b3 = gbits(12, 2); b2 = gbits(14, 1) << 4;
            g0 = gbits(15, 7); b2 |= gbits(22, 1) << 5; b3 |= gbits(23, 1) << 2; g2 |= gbits(24, 1) << 4;
            b0 = gbits(25, 7); b3 |= gbits(32, 1) << 3; b3 |= gbits(33, 1) << 5; b3 |= gbits(34, 1) << 4;
            r1 = gbits(35, 6); g2 |= gbits(41, 4); g1 = gbits(45, 6); g3 |= gbits(51, 4);
            b1 = gbits(55, 6); b2 |= gbits(61, 4); r2 = gbits(65, 6); r3 = gbits(71, 6);
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 2: // 11.5.4.4
            r0 = gbits(5, 10); g0 = gbits(15, 10); b0 = gbits(25, 10);
            r1 = gbits(35, 5); r0 |= gbits(40, 1) << 10; g2 = gbits(41, 4);
            g1 = gbits(45, 4); g0 |= gbits(49, 1) << 10; b3 = gbits(50, 1); g3 = gbits(51, 4);
            b1 = gbits(55, 4); b0 |= gbits(59, 1) << 10; b3 |= gbits(60, 1) << 1; b2 = gbits(61, 4);
            r2 = gbits(65, 5); b3 |= gbits(70, 1) << 2; r3 = gbits(71, 5); b3 |= gbits(76, 1) << 3;
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 3: // 11.4.5.4
            r0 = gbits(5, 10); g0 = gbits(15, 10); b0 = gbits(25, 10);
            r1 = gbits(35, 4); r0 |= gbits(39, 1) << 10; g3 = gbits(40, 1) << 4; g2 = gbits(41, 4);
            g1 = gbits(45, 5); g0 |= gbits(50, 1) << 10; g3 |= gbits(51, 4);
            b1 = gbits(55, 4); b0 |= gbits(59, 1) << 10; b3 = gbits(60, 1) << 1; b2 = gbits(61, 4);
            r2 = gbits(65, 4); b3 |= gbits(69, 1); b3 |= gbits(70, 1) << 2;
            r3 = gbits(71, 4); g2 |= gbits(75, 1) << 4; b3 |= gbits(76, 1) << 3;
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 4: // 11.4.4.5
            r0 = gbits(5, 10); g0 = gbits(15, 10); b0 = gbits(25, 10);
            r1 = gbits(35, 4); r0 |= gbits(39, 1) << 10; b2 = gbits(40, 1) << 4; g2 = gbits(41, 4);
            g1 = gbits(45, 4); g0 |= gbits(49, 1) << 10; b3 = gbits(50, 1); g3 = gbits(51, 4);
            b1 = gbits(55, 5); b0 |= gbits(60, 1) << 10; b2 |= gbits(61, 4);
            r2 = gbits(65, 4); b3 |= gbits(69, 1) << 1; b3 |= gbits(70, 1) << 2;
            r3 = gbits(71, 4); b3 |= gbits(75, 1) << 4; b3 |= gbits(76, 1) << 3;
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 5: // 9.5.5.5
            r0 = gbits(5, 9); b2 = gbits(14, 1) << 4;
            g0 = gbits(15, 9); g2 = gbits(24, 1) << 4;
            b0 = gbits(25, 9); b3 = gbits(34, 1) << 4;
            r1 = gbits(35, 5); g3 = gbits(40, 1) << 4; g2 |= gbits(41, 4);
            g1 = gbits(45, 5); b3 |= gbits(50, 1); g3 |= gbits(51, 4);
            b1 = gbits(55, 5); b3 |= gbits(60, 1) << 1; b2 |= gbits(61, 4);
            r2 = gbits(65, 5); b3 |= gbits(70, 1) << 2; r3 = gbits(71, 5); b3 |= gbits(76, 1) << 3;
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 6: // 8.6.5.5
            r0 = gbits(5, 8); g3 = gbits(13, 1) << 4; b2 = gbits(14, 1) << 4;
            g0 = gbits(15, 8); b3 = gbits(23, 1) << 2; g2 = gbits(24, 1) << 4;
            b0 = gbits(25, 8); b3 |= gbits(33, 1) << 3; b3 |= gbits(34, 1) << 4;
            r1 = gbits(35, 6); g2 |= gbits(41, 4);
            g1 = gbits(45, 5); b3 |= gbits(50, 1); g3 |= gbits(51, 4);
            b1 = gbits(55, 5); b3 |= gbits(60, 1) << 1; b2 |= gbits(61, 4);
            r2 = gbits(65, 6); r3 = gbits(71, 6);
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 7: // 8.5.6.5
            r0 = gbits(5, 8); b3 = gbits(13, 1); b2 = gbits(14, 1) << 4;
            g0 = gbits(15, 8); g2 = gbits(23, 1) << 5; g2 |= gbits(24, 1) << 4;
            b0 = gbits(25, 8); g3 = gbits(33, 1) << 5; b3 |= gbits(34, 1) << 4;
            r1 = gbits(35, 5); g3 |= gbits(40, 1) << 4; g2 |= gbits(41, 4);
            g1 = gbits(45, 6); g3 |= gbits(51, 4);
            b1 = gbits(55, 5); b3 |= gbits(60, 1) << 1; b2 |= gbits(61, 4);
            r2 = gbits(65, 5); b3 |= gbits(70, 1) << 2; r3 = gbits(71, 5); b3 |= gbits(76, 1) << 3;
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 8: // 8.5.5.6
            r0 = gbits(5, 8); b3 = gbits(13, 1) << 1; b2 = gbits(14, 1) << 4;
            g0 = gbits(15, 8); b2 |= gbits(23, 1) << 5; g2 = gbits(24, 1) << 4;
            b0 = gbits(25, 8); b3 |= gbits(33, 1) << 5; b3 |= gbits(34, 1) << 4;
            r1 = gbits(35, 5); g3 = gbits(40, 1) << 4; g2 |= gbits(41, 4);
            g1 = gbits(45, 5); b3 |= gbits(50, 1); g3 |= gbits(51, 4);
            b1 = gbits(55, 6); b2 |= gbits(61, 4);
            r2 = gbits(65, 5); b3 |= gbits(70, 1) << 2; r3 = gbits(71, 5); b3 |= gbits(76, 1) << 3;
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 9: // 6.6.6.6 (untransformed)
            r0 = gbits(5, 6); g3 = gbits(11, 1) << 4; b3 = gbits(12, 2); b2 = gbits(14, 1) << 4;
            g0 = gbits(15, 6); g2 = gbits(21, 1) << 5; b2 |= gbits(22, 1) << 5; b3 |= gbits(23, 1) << 2; g2 |= gbits(24, 1) << 4;
            b0 = gbits(25, 6); g3 |= gbits(31, 1) << 5; b3 |= gbits(32, 1) << 3; b3 |= gbits(33, 1) << 5; b3 |= gbits(34, 1) << 4;
            r1 = gbits(35, 6); g2 |= gbits(41, 4); g1 = gbits(45, 6); g3 |= gbits(51, 4);
            b1 = gbits(55, 6); b2 |= gbits(61, 4); r2 = gbits(65, 6); r3 = gbits(71, 6);
            partition = static_cast<uint32_t>(gbits(77, 5));
            break;
        case 10: // 10.10 (1 subset, untransformed)
            r0 = gbits(5, 10); g0 = gbits(15, 10); b0 = gbits(25, 10);
            r1 = gbits(35, 10); g1 = gbits(45, 10); b1 = gbits(55, 10);
            break;
        case 11: // 11.9 (1 subset)
            r0 = gbits(5, 10); g0 = gbits(15, 10); b0 = gbits(25, 10);
            r1 = gbits(35, 9); r0 |= gbits(44, 1) << 10;
            g1 = gbits(45, 9); g0 |= gbits(54, 1) << 10;
            b1 = gbits(55, 9); b0 |= gbits(64, 1) << 10;
            break;
        case 12: // 12.8 (1 subset)
            r0 = gbits(5, 10); g0 = gbits(15, 10); b0 = gbits(25, 10);
            r1 = gbits(35, 8); r0 |= static_cast<int32_t>(ReverseBits(static_cast<uint32_t>(gbits(43, 2)), 2)) << 10;
            g1 = gbits(45, 8); g0 |= static_cast<int32_t>(ReverseBits(static_cast<uint32_t>(gbits(53, 2)), 2)) << 10;
            b1 = gbits(55, 8); b0 |= static_cast<int32_t>(ReverseBits(static_cast<uint32_t>(gbits(63, 2)), 2)) << 10;
            break;
        case 13: // 16.4 (1 subset)
            r0 = gbits(5, 10); g0 = gbits(15, 10); b0 = gbits(25, 10);
            r1 = gbits(35, 4); r0 |= static_cast<int32_t>(ReverseBits(static_cast<uint32_t>(gbits(39, 6)), 6)) << 10;
            g1 = gbits(45, 4); g0 |= static_cast<int32_t>(ReverseBits(static_cast<uint32_t>(gbits(49, 6)), 6)) << 10;
            b1 = gbits(55, 4); b0 |= static_cast<int32_t>(ReverseBits(static_cast<uint32_t>(gbits(59, 6)), 6)) << 10;
            break;
    }

    int32_t ep[4][3] = { {r0, g0, b0}, {r1, g1, b1}, {r2, g2, b2}, {r3, g3, b3} };
    const uint32_t numEp = twoSubsets ? 4u : 2u;

    if (isSigned) {
        for (uint32_t c = 0; c < 3; ++c) {
            ep[0][c] = SignExtend(ep[0][c], epPrec);
        }
    }
    if (transformed) {
        const int32_t mask = (1 << epPrec) - 1;
        for (uint32_t i = 1; i < numEp; ++i) {
            for (uint32_t c = 0; c < 3; ++c) {
                const int32_t delta = SignExtend(ep[i][c], dPrec[c]);
                ep[i][c] = (ep[0][c] + delta) & mask;
                if (isSigned) {
                    ep[i][c] = SignExtend(ep[i][c], epPrec);
                }
            }
        }
    } else if (isSigned) {
        for (uint32_t i = 1; i < numEp; ++i) {
            for (uint32_t c = 0; c < 3; ++c) {
                ep[i][c] = SignExtend(ep[i][c], epPrec);
            }
        }
    }

    for (uint32_t i = 0; i < numEp; ++i) {
        for (uint32_t c = 0; c < 3; ++c) {
            ep[i][c] = BC6HUnquantize(ep[i][c], epPrec, isSigned);
        }
    }

    const uint32_t indexBits = twoSubsets ? 3u : 4u;
    br.pos = twoSubsets ? 82u : 65u;
    const uint16_t partMask = twoSubsets ? kBPTCPartition2[partition & 31u] : 0u;
    const uint8_t anchor1 = twoSubsets ? kBPTCAnchor2[partition & 31u] : 0xFFu;

    for (uint32_t i = 0; i < 16; ++i) {
        const uint32_t s = twoSubsets ? ((partMask >> i) & 1u) : 0u;
        const bool isAnchor = (i == 0 || i == anchor1);
        const uint32_t idx = br.Read(isAnchor ? (indexBits - 1u) : indexBits);
        const uint32_t w = (indexBits == 3u) ? kBPTCWeights3[idx & 7u] : kBPTCWeights4[idx & 15u];
        const uint32_t e0 = s * 2u;
        const uint32_t e1 = e0 + 1u;
        for (uint32_t c = 0; c < 3; ++c) {
            const int32_t interp = ((64 - static_cast<int32_t>(w)) * ep[e0][c] + static_cast<int32_t>(w) * ep[e1][c] + 32) >> 6;
            outRGBA16F[i * 4 + c] = BC6HFinishUnquantize(interp, isSigned);
        }
        outRGBA16F[i * 4 + 3] = 0x3C00u; // 1.0h
    }
}

} // namespace detail

// Decodes a 2D/3D BC-compressed image (including non-multiple-of-4 mipmaps such as 2x2 or 1x1)
// into a tightly-packed uncompressed Metal staging buffer (RGBA8, R8, RG8, or RGBA16Float).
static inline bool DecodeBCImage(
    BCFormat fmt,
    const uint8_t* srcData,
    uint32_t srcBytesPerRow,
    uint32_t srcBytesPerImage,
    uint8_t* dstData,
    uint32_t dstBytesPerRow,
    uint32_t dstBytesPerImage,
    uint32_t width,
    uint32_t height,
    uint32_t depth
) {
    if (fmt == BCFormat::None || !srcData || !dstData || width == 0 || height == 0 || depth == 0) {
        return false;
    }

    const uint32_t blockBytes = GetBCBlockBytes(fmt);
    const uint32_t bpp = GetBCDecodedBytesPerPixel(fmt);
    const uint32_t blocksX = (width + 3u) / 4u;
    const uint32_t blocksY = (height + 3u) / 4u;

    uint8_t blockRGBA[16 * 4];
    uint16_t blockRGBA16F[16 * 4];

    for (uint32_t z = 0; z < depth; ++z) {
        const uint8_t* srcSlice = srcData + static_cast<size_t>(z) * srcBytesPerImage;
        uint8_t* dstSlice = dstData + static_cast<size_t>(z) * dstBytesPerImage;

        for (uint32_t by = 0; by < blocksY; ++by) {
            const uint8_t* srcRow = srcSlice + static_cast<size_t>(by) * srcBytesPerRow;
            const uint32_t pyBase = by * 4u;
            const uint32_t validH = std::min(4u, height - pyBase);

            for (uint32_t bx = 0; bx < blocksX; ++bx) {
                const uint8_t* blockPtr = srcRow + static_cast<size_t>(bx) * blockBytes;
                const uint32_t pxBase = bx * 4u;
                const uint32_t validW = std::min(4u, width - pxBase);

                switch (fmt) {
                    case BCFormat::BC1_UNORM:
                    case BCFormat::BC1_SRGB:
                        detail::DecodeBC1Block(blockPtr, blockRGBA, false);
                        break;
                    case BCFormat::BC2_UNORM:
                    case BCFormat::BC2_SRGB:
                        detail::DecodeBC2Block(blockPtr, blockRGBA);
                        break;
                    case BCFormat::BC3_UNORM:
                    case BCFormat::BC3_SRGB:
                        detail::DecodeBC3Block(blockPtr, blockRGBA);
                        break;
                    case BCFormat::BC4_UNORM:
                        detail::DecodeBC4UnormBlock(blockPtr, blockRGBA);
                        break;
                    case BCFormat::BC4_SNORM:
                        detail::DecodeBC4SnormBlock(blockPtr, blockRGBA);
                        break;
                    case BCFormat::BC5_UNORM:
                        detail::DecodeBC5Block(blockPtr, blockRGBA, false);
                        break;
                    case BCFormat::BC5_SNORM:
                        detail::DecodeBC5Block(blockPtr, blockRGBA, true);
                        break;
                    case BCFormat::BC6H_UF16:
                        detail::DecodeBC6HBlock(blockPtr, blockRGBA16F, false);
                        break;
                    case BCFormat::BC6H_SF16:
                        detail::DecodeBC6HBlock(blockPtr, blockRGBA16F, true);
                        break;
                    case BCFormat::BC7_UNORM:
                    case BCFormat::BC7_SRGB:
                        detail::DecodeBC7Block(blockPtr, blockRGBA);
                        break;
                    default:
                        return false;
                }

                const uint8_t* decodedPixels =
                    (fmt == BCFormat::BC6H_UF16 || fmt == BCFormat::BC6H_SF16)
                        ? reinterpret_cast<const uint8_t*>(blockRGBA16F)
                        : blockRGBA;

                for (uint32_t y = 0; y < validH; ++y) {
                    uint8_t* dstPixelRow = dstSlice +
                        static_cast<size_t>(pyBase + y) * dstBytesPerRow +
                        static_cast<size_t>(pxBase) * bpp;
                    std::memcpy(dstPixelRow, decodedPixels + static_cast<size_t>(y * 4u) * bpp, static_cast<size_t>(validW) * bpp);
                }
            }
        }
    }

    return true;
}

} // namespace marathon_ios
