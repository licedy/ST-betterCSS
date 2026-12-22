// 美化配方 - 一键智能配色发散引擎（基于主色生成和谐且对比度安全的 10 项酒馆主题配色）
import { ST_COLOR_CONFIG } from './constants.js';
import { hsvaToRgbaString, hsvToRgb, parseColorToRgbaHsv, rgbToHsv } from './color-utils.js';

export const SMART_PALETTE_PRESETS = [
    { id: 'sakura', name: '樱粉', hex: '#e68ab5', h: 332, vivid: 0.62 },
    { id: 'mist', name: '雾蓝', hex: '#6f9bd1', h: 213, vivid: 0.58 },
    { id: 'matcha', name: '森绿', hex: '#6fa882', h: 140, vivid: 0.55 },
    { id: 'taro', name: '香芋', hex: '#9a82d4', h: 258, vivid: 0.58 },
    { id: 'apricot', name: '杏茶', hex: '#d69b6c', h: 27, vivid: 0.60 },
    { id: 'celadon', name: '青瓷', hex: '#5ca9a8', h: 179, vivid: 0.56 },
    { id: 'berry', name: '莓红', hex: '#c8637a', h: 346, vivid: 0.66 },
    { id: 'caramel', name: '焦糖', hex: '#a9795c', h: 23, vivid: 0.52 },
];

export const SMART_PALETTE_MOODS = [
    { id: 'monochrome', label: '同色' },
    { id: 'analogous', label: '邻近' },
    { id: 'accent', label: '撞色' },
    { id: 'morandi', label: '莫兰迪' },
];

function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
}

function wrapHue(h) {
    const mod = ((Number(h) || 0) % 360 + 360) % 360;
    return Math.round(mod);
}

function rgbLuminance(r, g, b) {
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

// 根据色相计算视觉亮度补偿：浅底压暗高亮黄绿青，深底提亮深蓝靛紫
function perceptualAccentAdjust(h, s, v, polarity) {
    const hue = wrapHue(h);
    let nextS = s;
    let nextV = v;

    if (polarity === 'light') {
        // 黄/绿/青区间（42°~190°）在浅色底上容易发飘，适当压低明度并略提饱和度保证阅读清晰
        const distYellow = Math.min(Math.abs(hue - 62), 360 - Math.abs(hue - 62));
        if (distYellow < 55) {
            const factor = 1 - distYellow / 55;
            nextV -= factor * 0.17;
            nextS += factor * 0.08;
        } else if (hue >= 115 && hue <= 195) {
            const factor = 1 - Math.abs(hue - 155) / 45;
            nextV -= Math.max(0, factor) * 0.12;
        }
    } else {
        // 深底上蓝紫区间（215°~285°）视觉偏暗，提亮明度并略柔化饱和度防止糊成一团
        if (hue >= 210 && hue <= 290) {
            const factor = 1 - Math.abs(hue - 248) / 42;
            const k = Math.max(0, factor);
            nextV += k * 0.08;
            nextS -= k * 0.16;
        }
    }

    return {
        h: hue,
        s: clamp(nextS, 0.02, 0.96),
        v: clamp(nextV, 0.04, 0.98),
    };
}

export function hexToHsv(hexStr) {
    const clean = String(hexStr || '').trim().replace(/^#/, '');
    if (!/^[0-9a-f]{6}$/i.test(clean)) return { h: 332, s: 0.4, v: 0.9 };
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return rgbToHsv(r, g, b);
}

export function hsvToHex(h, s, v) {
    const rgb = hsvToRgb(wrapHue(h), clamp(s, 0, 1), clamp(v, 0, 1));
    const to2 = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, '0');
    return `#${to2(rgb.r)}${to2(rgb.g)}${to2(rgb.b)}`;
}

// 自动根据当前激活的酒馆配色判断底色偏浅还是偏深
export function detectSurfacePolarity(activeColors = {}) {
    const surfaceKeys = ['blur_tint_color', 'chat_tint_color', 'bot_mes_blur_tint_color'];
    let lumSum = 0;
    let weightSum = 0;

    surfaceKeys.forEach((key) => {
        const raw = activeColors[key];
        if (!raw) return;
        const p = parseColorToRgbaHsv(raw);
        if (p.a < 0.12) return;
        lumSum += rgbLuminance(p.r, p.g, p.b) * p.a;
        weightSum += p.a;
    });

    if (weightSum > 0.05) {
        return lumSum / weightSum >= 0.52 ? 'light' : 'dark';
    }

    if (activeColors.main_text_color) {
        const txt = parseColorToRgbaHsv(activeColors.main_text_color);
        return rgbLuminance(txt.r, txt.g, txt.b) < 0.5 ? 'light' : 'dark';
    }

    return 'light';
}

// 从当前配色提取初始主色种子（优先 quote_text_color）
export function extractSeedFromActiveColors(activeColors = {}) {
    const candidates = [activeColors.quote_text_color, activeColors.underline_text_color, activeColors.border_color];
    for (const raw of candidates) {
        if (!raw) continue;
        const p = parseColorToRgbaHsv(raw);
        if (p.s >= 0.12) {
            return {
                h: wrapHue(p.h),
                vivid: clamp(Number(p.s.toFixed(2)), 0.25, 0.95),
            };
        }
    }
    return { h: 332, vivid: 0.6 };
}

/**
 * 基于单一主色与风格参数，发散生成完整 10 项 SillyTavern 和谐主题配色
 * @param {object} opts
 * @param {number} opts.primaryH 主色相 (0-360)
 * @param {number} [opts.vividness=0.6] 浓淡/饱和度强度 (0.2-1.0)
 * @param {'light'|'dark'} [opts.polarity='light'] 浅色系 / 深色系
 * @param {'monochrome'|'analogous'|'accent'|'morandi'} [opts.mood='monochrome'] 配色发散风格
 * @param {boolean} [opts.preserveAlpha=true] 是否保留当前方案/酒馆各项原有透明度
 * @param {Record<string, string>} [opts.referenceColors={}] 参考配色（用于保留透明度）
 */
export function generateAdaptiveThemePalette({
    primaryH = 332,
    vividness = 0.6,
    polarity = 'light',
    mood = 'monochrome',
    preserveAlpha = true,
    referenceColors = {},
} = {}) {
    const H = wrapHue(primaryH);
    const Vd = clamp(Number(vividness) || 0.6, 0.2, 1.0);
    const isLight = polarity !== 'dark';

    // 不同发散风格的色相偏移与饱和倍率
    let hQuote = H;
    let hUnder = wrapHue(H + 10);
    let hEm = wrapHue(H - 8);
    let hUser = wrapHue(H + 6);
    let hBot = H;
    let hBorder = H;
    let satScale = 1.0;

    if (mood === 'analogous') {
        hUnder = wrapHue(H + 26);
        hEm = wrapHue(H - 22);
        hUser = wrapHue(H + 18);
        hBot = wrapHue(H - 10);
        hBorder = wrapHue(H + 8);
        satScale = 1.04;
    } else if (mood === 'accent') {
        hUnder = wrapHue(H + 150);
        hEm = wrapHue(H - 28);
        hUser = wrapHue(H + 26);
        hBot = wrapHue(H - 8);
        hBorder = H;
        satScale = 1.06;
    } else if (mood === 'morandi') {
        hUnder = wrapHue(H + 18);
        hEm = wrapHue(H - 16);
        hUser = wrapHue(H + 10);
        hBot = wrapHue(H - 6);
        hBorder = H;
        satScale = 0.56;
    }

    const eff = clamp(Vd * satScale, 0.16, 1.0);
    const surfEff = mood === 'morandi' ? eff * 0.88 : eff;

    // 默认推荐透明度（关闭「保留透明度」时启用）
    const defaultAlphas = isLight
        ? {
              main_text_color: 1,
              italics_text_color: 1,
              underline_text_color: 1,
              quote_text_color: 1,
              shadow_color: 0.22,
              chat_tint_color: 0.78,
              blur_tint_color: 0.90,
              border_color: 0.48,
              user_mes_blur_tint_color: 0.34,
              bot_mes_blur_tint_color: 0.24,
          }
        : {
              main_text_color: 1,
              italics_text_color: 1,
              underline_text_color: 1,
              quote_text_color: 1,
              shadow_color: 0.52,
              chat_tint_color: 0.80,
              blur_tint_color: 0.90,
              border_color: 0.45,
              user_mes_blur_tint_color: 0.36,
              bot_mes_blur_tint_color: 0.28,
          };

    const resolveAlpha = (key) => {
        if (
            key === 'main_text_color' ||
            key === 'italics_text_color' ||
            key === 'underline_text_color' ||
            key === 'quote_text_color'
        ) {
            if (preserveAlpha && referenceColors[key]) {
                const ref = parseColorToRgbaHsv(referenceColors[key]);
                if (ref.a >= 0.4) return Number(ref.a.toFixed(2));
            }
            return 1;
        }
        if (preserveAlpha && referenceColors[key]) {
            const ref = parseColorToRgbaHsv(referenceColors[key]);
            return Number(clamp(ref.a, 0, 1).toFixed(2));
        }
        return defaultAlphas[key] ?? 1;
    };

    const rawSpecs = isLight
        ? {
              main_text_color: {
                  h: H,
                  s: clamp(0.10 + surfEff * 0.14, 0.06, 0.24),
                  v: mood === 'morandi' ? 0.26 : 0.21,
              },
              italics_text_color: perceptualAccentAdjust(
                  hEm,
                  clamp(0.18 + eff * 0.28, 0.12, 0.48),
                  mood === 'morandi' ? 0.48 : 0.44,
                  'light',
              ),
              underline_text_color: perceptualAccentAdjust(
                  hUnder,
                  clamp(0.32 + eff * 0.42, 0.22, 0.76),
                  mood === 'morandi' ? 0.58 : 0.56,
                  'light',
              ),
              quote_text_color: perceptualAccentAdjust(
                  hQuote,
                  clamp(0.38 + eff * 0.42, 0.26, 0.82),
                  mood === 'morandi' ? 0.60 : 0.62,
                  'light',
              ),
              shadow_color: {
                  h: H,
                  s: clamp(0.16 + surfEff * 0.22, 0.10, 0.38),
                  v: 0.24,
              },
              chat_tint_color: {
                  h: H,
                  s: clamp(0.03 + surfEff * 0.07, 0.02, 0.12),
                  v: mood === 'morandi' ? 0.955 : 0.975,
              },
              blur_tint_color: {
                  h: H,
                  s: clamp(0.05 + surfEff * 0.09, 0.04, 0.16),
                  v: mood === 'morandi' ? 0.93 : 0.955,
              },
              border_color: {
                  h: hBorder,
                  s: clamp(0.16 + surfEff * 0.26, 0.12, 0.46),
                  v: mood === 'morandi' ? 0.74 : 0.77,
              },
              user_mes_blur_tint_color: {
                  h: hUser,
                  s: clamp(0.08 + surfEff * 0.14, 0.06, 0.24),
                  v: mood === 'morandi' ? 0.935 : 0.955,
              },
              bot_mes_blur_tint_color: {
                  h: hBot,
                  s: clamp(0.03 + surfEff * 0.06, 0.02, 0.11),
                  v: mood === 'morandi' ? 0.965 : 0.985,
              },
          }
        : {
              main_text_color: {
                  h: H,
                  s: clamp(0.04 + surfEff * 0.07, 0.03, 0.12),
                  v: mood === 'morandi' ? 0.90 : 0.935,
              },
              italics_text_color: perceptualAccentAdjust(
                  hEm,
                  clamp(0.14 + eff * 0.22, 0.10, 0.36),
                  mood === 'morandi' ? 0.73 : 0.77,
                  'dark',
              ),
              underline_text_color: perceptualAccentAdjust(
                  hUnder,
                  clamp(0.28 + eff * 0.36, 0.20, 0.66),
                  mood === 'morandi' ? 0.82 : 0.89,
                  'dark',
              ),
              quote_text_color: perceptualAccentAdjust(
                  hQuote,
                  clamp(0.32 + eff * 0.38, 0.22, 0.70),
                  mood === 'morandi' ? 0.84 : 0.92,
                  'dark',
              ),
              shadow_color: {
                  h: H,
                  s: clamp(0.22 + surfEff * 0.24, 0.14, 0.45),
                  v: 0.05,
              },
              chat_tint_color: {
                  h: H,
                  s: clamp(0.12 + surfEff * 0.18, 0.08, 0.30),
                  v: mood === 'morandi' ? 0.125 : 0.105,
              },
              blur_tint_color: {
                  h: H,
                  s: clamp(0.14 + surfEff * 0.20, 0.10, 0.34),
                  v: mood === 'morandi' ? 0.165 : 0.15,
              },
              border_color: {
                  h: hBorder,
                  s: clamp(0.18 + surfEff * 0.26, 0.14, 0.44),
                  v: mood === 'morandi' ? 0.42 : 0.46,
              },
              user_mes_blur_tint_color: {
                  h: hUser,
                  s: clamp(0.18 + surfEff * 0.22, 0.12, 0.40),
                  v: mood === 'morandi' ? 0.22 : 0.23,
              },
              bot_mes_blur_tint_color: {
                  h: hBot,
                  s: clamp(0.12 + surfEff * 0.16, 0.08, 0.28),
                  v: mood === 'morandi' ? 0.16 : 0.155,
              },
          };

    const colors = {};
    const colorCoords = {};

    ST_COLOR_CONFIG.forEach((item) => {
        const spec = rawSpecs[item.key];
        const h = wrapHue(spec.h);
        const s = Math.round(clamp(spec.s, 0, 1) * 1000) / 1000;
        const v = Math.round(clamp(spec.v, 0, 1) * 1000) / 1000;
        const a = resolveAlpha(item.key);
        colors[item.key] = hsvaToRgbaString(h, s, v, a);
        colorCoords[item.key] = { h, s, v, a };
    });

    return { colors, colorCoords };
}
