// 全局「快捷日夜切换」独立语义配色引擎（基于当前生效 CSS 与配方做感知明暗转换，绝不反色图片/壁纸/头像，不保存为配方，切美化自动保持）
import { getStDoc, getStWin, notify } from './env.js';
import { subscribeThemeChange } from './theme-hub.js';
import {
    QUICK_INVERT_STYLE_ID,
    ST_COLOR_CONFIG,
    refreshPluginUiThemeFromCurrentSt,
} from './theme-sync.js';
import { onToolboxEvent } from './toolbox.js';

const QUICK_INVERT_STORAGE_KEY = 'stBetterCss_QuickInvert_v1';
const QUICK_INVERT_CLASS = 'stbc-quick-invert';
const INLINE_ORIG_ATTR = 'data-stbc-qi-orig-style';
const INLINE_APPLIED_ATTR = 'data-stbc-qi-applied';

let quickInvertEnabled = false;
let lastTargetPolarity = '';
let initialized = false;
let unsubThemeHub = null;
let unsubCssUpdated = null;
let unsubTplChanged = null;
let unsubBgmColors = null;
let chatObserver = null;
let customStyleObserver = null;
let refreshTimers = [];
let inlineDebounceTimer = null;
let isPatchingDom = false;

// 常见 CSS 命名色表（仅用于将文本/背景中的命名色做明度反转，绝不改动图片或 url()）
const NAMED_COLORS = Object.freeze({
    black: [0, 0, 0],
    white: [255, 255, 255],
    snow: [255, 250, 250],
    ivory: [255, 255, 240],
    linen: [250, 240, 230],
    beige: [245, 245, 220],
    wheat: [245, 222, 179],
    cornsilk: [255, 248, 220],
    seashell: [255, 245, 238],
    oldlace: [253, 245, 230],
    floralwhite: [255, 250, 240],
    ghostwhite: [248, 248, 255],
    whitesmoke: [245, 245, 245],
    gainsboro: [220, 220, 220],
    lightgray: [211, 211, 211],
    lightgrey: [211, 211, 211],
    silver: [192, 192, 192],
    darkgray: [169, 169, 169],
    darkgrey: [169, 169, 169],
    gray: [128, 128, 128],
    grey: [128, 128, 128],
    dimgray: [105, 105, 105],
    dimgrey: [105, 105, 105],
    lightslategray: [119, 136, 153],
    lightslategrey: [119, 136, 153],
    slategray: [112, 128, 144],
    slategrey: [112, 128, 144],
    darkslategray: [47, 79, 79],
    darkslategrey: [47, 79, 79],
    aliceblue: [240, 248, 255],
    azure: [240, 255, 255],
    mintcream: [245, 255, 250],
    honeydew: [240, 255, 240],
    lavender: [230, 230, 250],
    lavenderblush: [255, 240, 245],
    mistyrose: [255, 228, 225],
    papayawhip: [255, 239, 213],
    antiquewhite: [250, 235, 215],
    bisque: [255, 228, 196],
    blanchedalmond: [255, 235, 205],
    lemonchiffon: [255, 250, 205],
    lightyellow: [255, 255, 224],
    lightcyan: [224, 255, 255],
    paleturquoise: [175, 238, 238],
    peachpuff: [255, 218, 185],
    moccasin: [255, 228, 181],
    navajowhite: [255, 222, 173],
    red: [255, 0, 0],
    crimson: [220, 20, 60],
    darkred: [139, 0, 0],
    firebrick: [178, 34, 34],
    indianred: [205, 92, 92],
    salmon: [250, 128, 114],
    coral: [255, 127, 80],
    tomato: [255, 99, 71],
    pink: [255, 192, 203],
    lightpink: [255, 182, 193],
    hotpink: [255, 105, 180],
    deeppink: [255, 20, 147],
    palevioletred: [219, 112, 147],
    orange: [255, 165, 0],
    darkorange: [255, 140, 0],
    gold: [255, 215, 0],
    yellow: [255, 255, 0],
    khaki: [240, 230, 140],
    olive: [128, 128, 0],
    green: [0, 128, 0],
    darkgreen: [0, 100, 0],
    forestgreen: [34, 139, 34],
    seagreen: [46, 139, 87],
    mediumseagreen: [60, 179, 113],
    lightgreen: [144, 238, 144],
    palegreen: [152, 251, 152],
    teal: [0, 128, 128],
    darkcyan: [0, 139, 139],
    cyan: [0, 255, 255],
    aqua: [0, 255, 255],
    cadetblue: [95, 158, 160],
    steelblue: [70, 130, 180],
    royalblue: [65, 105, 225],
    cornflowerblue: [100, 149, 237],
    dodgerblue: [30, 144, 255],
    deepskyblue: [0, 191, 255],
    skyblue: [135, 206, 235],
    lightblue: [173, 216, 230],
    powderblue: [176, 224, 230],
    blue: [0, 0, 255],
    mediumblue: [0, 0, 205],
    darkblue: [0, 0, 139],
    navy: [0, 0, 128],
    midnightblue: [25, 25, 112],
    indigo: [75, 0, 130],
    slateblue: [106, 90, 205],
    darkslateblue: [72, 61, 139],
    mediumpurple: [147, 112, 219],
    purple: [128, 0, 128],
    darkmagenta: [139, 0, 139],
    violet: [238, 130, 238],
    plum: [221, 160, 221],
    orchid: [218, 112, 214],
    magenta: [255, 0, 255],
    fuchsia: [255, 0, 255],
    brown: [165, 42, 42],
    maroon: [128, 0, 0],
    sienna: [160, 82, 45],
    saddlebrown: [139, 69, 19],
    chocolate: [210, 105, 30],
    peru: [205, 133, 63],
    tan: [210, 180, 140],
    burlywood: [222, 184, 135],
    rosybrown: [188, 143, 143],
});

// 不允许改写的插件自身/通知选择器特征
const SKIP_SELECTOR_RE =
    /(?:#toast-container|\.toast\b|\.bgm-|#bgm-|\.fm-|#fm-|\.ctm-|#ctm-|\.stbc-|#stbc-|\.css-ed-|#css-ed-|\.stfd-|#stfd-|\.avw-|#avw-)/i;

// 第三方库样式表特征（无需遍历）
const VENDOR_SHEET_HREF_RE =
    /(?:font-?awesome|codemirror|toastr|jquery-ui|highlight\.js|hljs|katex|animate\.css|select2|cropper|sweetalert|tippy)/i;

// 工具箱自身内部 CSS 变量前缀（由工具箱主题同步模块独立管理）
const SKIP_VAR_PREFIX_RE = /^--(?:bgm-|stbc-|fm-|ctm-|css-ed-|stfd-|avw-|cm-)/i;

// 颜色相关 CSS 属性（仅处理纯色/渐变/阴影/单色图标，绝不改写 url() 图片）
const COLOR_PROPS_MAP = [
    ['color', 'text'],
    ['background-color', 'surface'],
    ['border-top-color', 'border'],
    ['border-right-color', 'border'],
    ['border-bottom-color', 'border'],
    ['border-left-color', 'border'],
    ['outline-color', 'border'],
    ['text-decoration-color', 'text'],
    ['caret-color', 'text'],
    ['column-rule-color', 'border'],
    ['box-shadow', 'shadow'],
    ['text-shadow', 'text-shadow'],
    ['fill', 'icon'],
    ['stroke', 'icon'],
];

const KEYWORD_PASSTHROUGH_RE = /^(?:transparent|currentcolor|inherit|initial|unset|revert|none)$/i;

function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
}

function wrapHue(h) {
    return ((Number(h) || 0) % 360 + 360) % 360;
}

function rgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const l = (max + min) / 2;
    let h = 0;
    let s = 0;
    if (max !== min) {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
            case r:
                h = (g - b) / d + (g < b ? 6 : 0);
                break;
            case g:
                h = (b - r) / d + 2;
                break;
            case b:
                h = (r - g) / d + 4;
                break;
        }
        h /= 6;
    }
    return { h: h * 360, s, l };
}

function hslToRgb(h, s, l) {
    h = wrapHue(h) / 360;
    s = clamp(s, 0, 1);
    l = clamp(l, 0, 1);
    if (s === 0) {
        const v = Math.round(l * 255);
        return { r: v, g: v, b: v };
    }
    const hue2rgb = (p, q, t) => {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return {
        r: Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
        g: Math.round(hue2rgb(p, q, h) * 255),
        b: Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
    };
}

function srgbChannelToLinear(c) {
    const x = clamp(c, 0, 255) / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

function relativeLuminance(r, g, b) {
    return 0.2126 * srgbChannelToLinear(r) + 0.7152 * srgbChannelToLinear(g) + 0.0722 * srgbChannelToLinear(b);
}

function contrastRatio(rgbA, rgbB) {
    const l1 = relativeLuminance(rgbA.r, rgbA.g, rgbA.b);
    const l2 = relativeLuminance(rgbB.r, rgbB.g, rgbB.b);
    const bright = Math.max(l1, l2);
    const dark = Math.min(l1, l2);
    return (bright + 0.05) / (dark + 0.05);
}

function formatRgba(r, g, b, a) {
    const cr = clamp(Math.round(r), 0, 255);
    const cg = clamp(Math.round(g), 0, 255);
    const cb = clamp(Math.round(b), 0, 255);
    const ca = clamp(Math.round(a * 1000) / 1000, 0, 1);
    if (ca >= 0.999) return `rgb(${cr}, ${cg}, ${cb})`;
    return `rgba(${cr}, ${cg}, ${cb}, ${ca})`;
}

function parseAlphaToken(raw) {
    if (raw === undefined || raw === null || raw === '') return 1;
    const s = String(raw).trim();
    if (s.endsWith('%')) {
        const n = parseFloat(s.slice(0, -1));
        return Number.isFinite(n) ? clamp(n / 100, 0, 1) : 1;
    }
    const n = parseFloat(s);
    return Number.isFinite(n) ? clamp(n, 0, 1) : 1;
}

function parseRgbChannel(raw) {
    const s = String(raw || '').trim();
    if (s.endsWith('%')) {
        const n = parseFloat(s.slice(0, -1));
        return Number.isFinite(n) ? clamp((n / 100) * 255, 0, 255) : NaN;
    }
    const n = parseFloat(s);
    return Number.isFinite(n) ? clamp(n, 0, 255) : NaN;
}

function parseSingleColor(raw) {
    if (!raw || typeof raw !== 'string') return null;
    const str = raw.trim();
    if (!str) return null;

    if (str[0] === '#') {
        const hex = str.slice(1);
        if (/^[0-9a-f]{3}$/i.test(hex)) {
            return {
                r: parseInt(hex[0] + hex[0], 16),
                g: parseInt(hex[1] + hex[1], 16),
                b: parseInt(hex[2] + hex[2], 16),
                a: 1,
            };
        }
        if (/^[0-9a-f]{4}$/i.test(hex)) {
            return {
                r: parseInt(hex[0] + hex[0], 16),
                g: parseInt(hex[1] + hex[1], 16),
                b: parseInt(hex[2] + hex[2], 16),
                a: parseInt(hex[3] + hex[3], 16) / 255,
            };
        }
        if (/^[0-9a-f]{6}$/i.test(hex)) {
            return {
                r: parseInt(hex.slice(0, 2), 16),
                g: parseInt(hex.slice(2, 4), 16),
                b: parseInt(hex.slice(4, 6), 16),
                a: 1,
            };
        }
        if (/^[0-9a-f]{8}$/i.test(hex)) {
            return {
                r: parseInt(hex.slice(0, 2), 16),
                g: parseInt(hex.slice(2, 4), 16),
                b: parseInt(hex.slice(4, 6), 16),
                a: parseInt(hex.slice(6, 8), 16) / 255,
            };
        }
        return null;
    }

    const lower = str.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(NAMED_COLORS, lower)) {
        const [r, g, b] = NAMED_COLORS[lower];
        return { r, g, b, a: 1 };
    }

    const rgbFn = str.match(/^rgba?\(\s*([^)]+)\s*\)$/i);
    if (rgbFn) {
        const inner = rgbFn[1].trim();
        if (inner.includes('var(') || inner.includes('calc(')) return null;
        const slashParts = inner.split('/');
        const colorParts = slashParts[0]
            .trim()
            .split(/[\s,]+/)
            .filter(Boolean);
        if (colorParts.length < 3) return null;
        const r = parseRgbChannel(colorParts[0]);
        const g = parseRgbChannel(colorParts[1]);
        const b = parseRgbChannel(colorParts[2]);
        if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
        const alphaRaw = slashParts.length > 1 ? slashParts[1] : colorParts[3];
        return { r, g, b, a: parseAlphaToken(alphaRaw) };
    }

    const hslFn = str.match(/^hsla?\(\s*([^)]+)\s*\)$/i);
    if (hslFn) {
        const inner = hslFn[1].trim();
        if (inner.includes('var(') || inner.includes('calc(')) return null;
        const slashParts = inner.split('/');
        const colorParts = slashParts[0]
            .trim()
            .split(/[\s,]+/)
            .filter(Boolean);
        if (colorParts.length < 3) return null;
        let hVal = parseFloat(colorParts[0]);
        if (colorParts[0].toLowerCase().endsWith('turn')) hVal *= 360;
        else if (colorParts[0].toLowerCase().endsWith('rad')) hVal *= 180 / Math.PI;
        else if (colorParts[0].toLowerCase().endsWith('grad')) hVal *= 0.9;
        const sVal = parseFloat(colorParts[1]) / 100;
        const lVal = parseFloat(colorParts[2]) / 100;
        if (!Number.isFinite(hVal) || !Number.isFinite(sVal) || !Number.isFinite(lVal)) return null;
        const rgb = hslToRgb(hVal, sVal, lVal);
        const alphaRaw = slashParts.length > 1 ? slashParts[1] : colorParts[3];
        return { r: rgb.r, g: rgb.g, b: rgb.b, a: parseAlphaToken(alphaRaw) };
    }

    return null;
}

// 对齐美化配方「浅色/深色」引擎的感知色相亮度补偿：
// 浅底压稳容易发飘的黄/绿/青色；深底提亮并柔化容易发闷的蓝/靛/紫色
function perceptualHueAdjustHsl(h, s, l, targetPolarity) {
    const hue = wrapHue(h);
    const chromaWeight = clamp((s - 0.12) / 0.26, 0, 1);
    if (chromaWeight <= 0) return { h: hue, s, l };

    let nextS = s;
    let nextL = l;

    if (targetPolarity === 'light') {
        const distYellow = Math.min(Math.abs(hue - 62), 360 - Math.abs(hue - 62));
        if (distYellow < 55) {
            const factor = (1 - distYellow / 55) * chromaWeight;
            nextL -= factor * 0.13;
            nextS += factor * 0.06;
        } else if (hue >= 115 && hue <= 195) {
            const factor = Math.max(0, 1 - Math.abs(hue - 155) / 45) * chromaWeight;
            nextL -= factor * 0.09;
            nextS += factor * 0.03;
        }
    } else {
        if (hue >= 210 && hue <= 290) {
            const factor = Math.max(0, 1 - Math.abs(hue - 248) / 42) * chromaWeight;
            nextL += factor * 0.1;
            nextS -= factor * 0.12;
        }
    }

    return {
        h: hue,
        s: clamp(nextS, 0, 0.94),
        l: clamp(nextL, 0.06, 0.96),
    };
}

// 感知平滑明度映射曲线（对齐配方的舒适炭黑/柔纸白区间，保留层级反差，避免死黑/刺白）
function mapInvertedLightness(l, targetPolarity) {
    const x = clamp(l, 0, 1);
    const lerp = (a, b, t) => a + (b - a) * clamp(t, 0, 1);

    if (targetPolarity === 'dark') {
        // 原日间 → 夜间：白纸(1.0)→柔和深炭(0.095)，浅灰卡(0.92)→层次深卡(0.15)，墨字(0.15)→柔白(0.84)，纯黑(0.0)→亮白(0.93)
        if (x >= 0.8) return lerp(0.23, 0.095, (x - 0.8) / 0.2);
        if (x >= 0.5) return lerp(0.51, 0.23, (x - 0.5) / 0.3);
        if (x >= 0.2) return lerp(0.81, 0.51, (x - 0.2) / 0.3);
        return lerp(0.93, 0.81, x / 0.2);
    }

    // 原夜间 → 日间：深夜(0.08)→温润纸白(0.94)，深卡(0.16)→浅卡(0.88)，柔白字(0.88)→墨字(0.17)，纯白(1.0)→深墨(0.10)
    if (x <= 0.2) return lerp(0.97, 0.85, x / 0.2);
    if (x <= 0.5) return lerp(0.85, 0.5, (x - 0.2) / 0.3);
    if (x <= 0.8) return lerp(0.5, 0.22, (x - 0.5) / 0.3);
    return lerp(0.22, 0.1, (x - 0.8) / 0.2);
}

// 角色感知的日夜明暗色彩转换：对齐配方「浅色/深色」的色相补偿、底色净度、阴影保护与单色图标规则
function invertRgbaSmart(rgba, role = 'general', targetPolarity = 'dark') {
    if (!rgba) return null;
    const { r, g, b, a } = rgba;
    if (a <= 0.001) return formatRgba(r, g, b, a);

    const { h, s, l } = rgbToHsl(r, g, b);

    // 1. 阴影保护：深色投影绝不反成刺眼白色荧光边
    if (role === 'shadow' || role === 'text-shadow') {
        if (l <= 0.38) {
            const nextA = targetPolarity === 'dark'
                ? clamp(a * 1.25, 0.14, 0.85)
                : clamp(a * 0.45, 0.06, 0.32);
            const nextL = targetPolarity === 'dark' ? Math.min(l, 0.08) : clamp(l, 0.06, 0.22);
            const rgb = hslToRgb(h, Math.min(s, 0.2), nextL);
            return formatRgba(rgb.r, rgb.g, rgb.b, nextA);
        }
        if (l >= 0.65) {
            if (targetPolarity === 'dark') {
                return role === 'text-shadow'
                    ? formatRgba(0, 0, 0, clamp(a * 0.45, 0.12, 0.5))
                    : formatRgba(255, 255, 255, clamp(a * 0.12, 0.04, 0.16));
            }
            const nextL = mapInvertedLightness(l, targetPolarity);
            const rgb = hslToRgb(h, s * 0.5, nextL);
            return formatRgba(rgb.r, rgb.g, rgb.b, clamp(a * 0.4, 0.08, 0.35));
        }
    }

    // 2. 内联 SVG 矢量图标（fill/stroke）：只翻转黑/白/灰单色线条与极端深浅色，彩色图标原样保留
    if (role === 'icon') {
        if (s > 0.26 && l > 0.24 && l < 0.8) {
            return null;
        }
    }

    let nextL = mapInvertedLightness(l, targetPolarity);
    let nextS = s;

    // 极低饱和的中性灰保持纯净中性（对齐配方 neutralFactor），避免出现脏色偏
    const neutralFactor = clamp(s / 0.12, 0, 1);

    // 3. 底色/表面：大面积浅底转深底或深底转浅底时柔化底色饱和度，得到高级炭色/纸白色而非脏褐或荧光粉
    if (role === 'surface' || role === 'general') {
        if (nextL < 0.28) {
            nextS = clamp((0.06 + s * 0.36) * neutralFactor, 0, 0.28);
        } else if (nextL > 0.82) {
            nextS = clamp((0.04 + s * 0.42) * neutralFactor, 0, 0.24);
        } else if (s > 0.22) {
            // 中等明度彩色按钮/标签：应用感知色相亮度补偿，保色且不刺眼
            const adj = perceptualHueAdjustHsl(h, s * 0.92, nextL, targetPolarity);
            nextS = adj.s;
            nextL = adj.l;
        }
    }

    // 4. 文字色：彩色点缀文字套用配方同款感知色相补偿，确保浅底不发飘、深底不发闷
    if (role === 'text') {
        if (s > 0.24) {
            const adj = perceptualHueAdjustHsl(h, clamp(s * 0.9, 0.22, 0.86), nextL, targetPolarity);
            nextS = adj.s;
            nextL = adj.l;
            if (nextL > 0.5) nextL = clamp(nextL, 0.58, 0.87);
            else nextL = clamp(nextL, 0.2, 0.48);
        } else {
            nextS = s * neutralFactor * 0.85;
        }
    }

    // 5. 边框色：克制饱和度与层次
    if (role === 'border') {
        if (nextL < 0.3 && s > 0.2) {
            nextS = clamp((0.08 + s * 0.42) * neutralFactor, 0, 0.38);
        } else if (s > 0.25) {
            const adj = perceptualHueAdjustHsl(h, s * 0.85, nextL, targetPolarity);
            nextS = adj.s;
            nextL = adj.l;
        }
    }

    const outRgb = hslToRgb(h, nextS, nextL);
    return formatRgba(outRgb.r, outRgb.g, outRgb.b, a);
}

// 同规则/同元素「背景色 + 文字色」对比度联动保护：
// 防止彩色按钮/标签/徽章（如蓝底白字、粉底白字）在日夜转换后因底色与字色各自独立翻转而看不清字
function ensurePairedTextContrast(bgRgba, fgRgba, origFgRgba) {
    if (!bgRgba || !fgRgba || bgRgba.a < 0.42 || fgRgba.a < 0.4) return null;

    const curRatio = contrastRatio(bgRgba, fgRgba);
    if (curRatio >= 4.5) return null;

    const origHsl = origFgRgba ? rgbToHsl(origFgRgba.r, origFgRgba.g, origFgRgba.b) : rgbToHsl(fgRgba.r, fgRgba.g, fgRgba.b);
    const keepSat = origHsl.s < 0.18 ? origHsl.s * 0.5 : Math.min(origHsl.s, 0.25);

    const lightRgb = hslToRgb(origHsl.h, keepSat, 0.94);
    const darkRgb = hslToRgb(origHsl.h, keepSat, 0.13);

    const candidates = [
        { rgb: lightRgb, ratio: contrastRatio(bgRgba, lightRgb) },
        { rgb: darkRgb, ratio: contrastRatio(bgRgba, darkRgb) },
    ];
    if (origFgRgba) {
        candidates.push({ rgb: origFgRgba, ratio: contrastRatio(bgRgba, origFgRgba) });
    }

    // 若原字色本身在转换后的底色上已足够清晰（例如彩色按钮上的白色文字），优先保留原字色
    if (origFgRgba && contrastRatio(bgRgba, origFgRgba) >= 4.5) {
        const clampedL = clamp(origHsl.l, 0.1, 0.95);
        const softOrig = hslToRgb(origHsl.h, origHsl.s, clampedL);
        return formatRgba(softOrig.r, softOrig.g, softOrig.b, fgRgba.a);
    }

    candidates.sort((a, b) => b.ratio - a.ratio);
    const best = candidates[0];
    if (best && best.ratio > curRatio + 0.6) {
        return formatRgba(best.rgb.r, best.rgb.g, best.rgb.b, fgRgba.a);
    }
    return null;
}

// 跳过括号配对（尊重引号与转义），返回右括号索引
function findMatchingParen(str, openIdx) {
    let depth = 0;
    let quote = '';
    for (let i = openIdx; i < str.length; i++) {
        const ch = str[i];
        if (quote) {
            if (ch === '\\') {
                i++;
                continue;
            }
            if (ch === quote) quote = '';
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            continue;
        }
        if (ch === '(') depth++;
        else if (ch === ')') {
            depth--;
            if (depth === 0) return i;
        }
    }
    return str.length - 1;
}

// 安全扫描并仅转换 CSS 属性值中的颜色字面量（100% 跳过 url(...)、引号字符串、--变量名）
function invertColorsInCssValue(value, role, targetPolarity) {
    if (!value || typeof value !== 'string') return { changed: false, value };
    const src = value;
    let out = '';
    let changed = false;
    let i = 0;
    const len = src.length;

    while (i < len) {
        const ch = src[i];

        // 1. 跳过引号字符串
        if (ch === '"' || ch === "'") {
            const q = ch;
            let j = i + 1;
            while (j < len) {
                if (src[j] === '\\') {
                    j += 2;
                    continue;
                }
                if (src[j] === q) {
                    j++;
                    break;
                }
                j++;
            }
            out += src.slice(i, j);
            i = j;
            continue;
        }

        // 2. 匹配函数调用：url(...) / var(...) / rgb(...) / rgba(...) / hsl(...) / hsla(...)
        if (/[a-zA-Z]/.test(ch)) {
            const prevCh = i > 0 ? src[i - 1] : '';
            let j = i;
            while (j < len && /[a-zA-Z0-9_-]/.test(src[j])) j++;
            const ident = src.slice(i, j);
            const identLower = ident.toLowerCase();

            if (j < len && src[j] === '(') {
                const closeIdx = findMatchingParen(src, j);

                // url(...) 绝对原样保留（绝不碰任何图片/背景图/Base64）
                if (identLower === 'url') {
                    out += src.slice(i, closeIdx + 1);
                    i = closeIdx + 1;
                    continue;
                }

                // var(--name, fallback)：保留变量名，只递归处理逗号后的颜色兜底字面量
                if (identLower === 'var') {
                    const inner = src.slice(j + 1, closeIdx);
                    const commaIdx = inner.indexOf(',');
                    if (commaIdx >= 0) {
                        const varNamePart = inner.slice(0, commaIdx + 1);
                        const fallbackPart = inner.slice(commaIdx + 1);
                        const res = invertColorsInCssValue(fallbackPart, role, targetPolarity);
                        if (res.changed) changed = true;
                        out += `${ident}(${varNamePart}${res.value})`;
                    } else {
                        out += src.slice(i, closeIdx + 1);
                    }
                    i = closeIdx + 1;
                    continue;
                }

                if (
                    identLower === 'rgb' ||
                    identLower === 'rgba' ||
                    identLower === 'hsl' ||
                    identLower === 'hsla'
                ) {
                    const token = src.slice(i, closeIdx + 1);
                    const parsed = parseSingleColor(token);
                    if (parsed) {
                        const inverted = invertRgbaSmart(parsed, role, targetPolarity);
                        if (inverted) {
                            out += inverted;
                            changed = true;
                            i = closeIdx + 1;
                            continue;
                        }
                    }
                    out += token;
                    i = closeIdx + 1;
                    continue;
                }

                // 其它函数（如 linear-gradient / radial-gradient / conic-gradient / color-mix）：继续进入参数内转换颜色
                out += ident + '(';
                i = j + 1;
                continue;
            }

            // 独立命名色词（不能是 --var 或连字符标识的一部分）
            const nextCh = j < len ? src[j] : '';
            const isStandalone = prevCh !== '-' && nextCh !== '-';
            if (isStandalone && Object.prototype.hasOwnProperty.call(NAMED_COLORS, identLower)) {
                const [r, g, b] = NAMED_COLORS[identLower];
                const inverted = invertRgbaSmart({ r, g, b, a: 1 }, role, targetPolarity);
                if (inverted) {
                    out += inverted;
                    changed = true;
                    i = j;
                    continue;
                }
            }

            out += ident;
            i = j;
            continue;
        }

        // 3. Hex 颜色（#RGB / #RGBA / #RRGGBB / #RRGGBBAA）
        if (ch === '#') {
            let j = i + 1;
            while (j < len && /[0-9a-fA-F]/.test(src[j])) j++;
            const hexLen = j - i - 1;
            const nextCh = j < len ? src[j] : '';
            if ((hexLen === 3 || hexLen === 4 || hexLen === 6 || hexLen === 8) && !/[a-zA-Z0-9_-]/.test(nextCh)) {
                const token = src.slice(i, j);
                const parsed = parseSingleColor(token);
                if (parsed) {
                    const inverted = invertRgbaSmart(parsed, role, targetPolarity);
                    if (inverted) {
                        out += inverted;
                        changed = true;
                        i = j;
                        continue;
                    }
                }
            }
            out += src.slice(i, j);
            i = j;
            continue;
        }

        out += ch;
        i++;
    }

    return { changed, value: out };
}

function guessVarRole(varName) {
    const lower = String(varName || '').toLowerCase();
    if (lower.includes('shadow')) return 'shadow';
    if (
        lower.includes('text') ||
        lower.includes('ink') ||
        lower.includes('font') ||
        lower.includes('fg') ||
        lower.includes('bodycolor') ||
        lower.includes('emcolor') ||
        lower.includes('quotecolor') ||
        lower.includes('underlinecolor')
    ) {
        return 'text';
    }
    if (lower.includes('border') || lower.includes('divider') || lower.includes('line') || lower.includes('stroke')) {
        return 'border';
    }
    if (
        lower.includes('bg') ||
        lower.includes('tint') ||
        lower.includes('surface') ||
        lower.includes('card') ||
        lower.includes('panel') ||
        lower.includes('paper') ||
        lower.includes('fill')
    ) {
        return 'surface';
    }
    return 'general';
}

function isColorNamedTripletVar(varName) {
    return /(?:rgb|color|bg|text|ink|accent|border|surface|card|paper|theme|white|black|grey|gray|tint|fg)/i.test(
        String(varName || '')
    );
}

// 检测当前未切换时的页面底色极性（light 还是 dark）
function detectCurrentBasePolarity(stWin, stDoc, currentSmartColors) {
    const surfaceKeys = ['chat_tint_color', 'blur_tint_color', 'bot_mes_blur_tint_color', 'user_mes_blur_tint_color'];
    let lumSum = 0;
    let weightSum = 0;

    surfaceKeys.forEach((key) => {
        const parsed = parseSingleColor(currentSmartColors[key]);
        if (!parsed || parsed.a < 0.08) return;
        const lum = (0.299 * parsed.r + 0.587 * parsed.g + 0.114 * parsed.b) / 255;
        lumSum += lum * parsed.a;
        weightSum += parsed.a;
    });

    try {
        const chatEl = stDoc.getElementById('chat');
        const checkEls = [chatEl, stDoc.body].filter(Boolean);
        checkEls.forEach((el) => {
            const bg = stWin.getComputedStyle(el).backgroundColor;
            const p = parseSingleColor(bg);
            if (p && p.a >= 0.25) {
                const lum = (0.299 * p.r + 0.587 * p.g + 0.114 * p.b) / 255;
                lumSum += lum * p.a * 1.5;
                weightSum += p.a * 1.5;
            }
        });
    } catch (e) {}

    if (weightSum > 0.1) {
        return lumSum / weightSum >= 0.5 ? 'light' : 'dark';
    }

    const bodyColor = parseSingleColor(currentSmartColors.main_text_color);
    if (bodyColor) {
        const lum = (0.299 * bodyColor.r + 0.587 * bodyColor.g + 0.114 * bodyColor.b) / 255;
        return lum < 0.5 ? 'light' : 'dark';
    }

    return 'dark';
}

function classifyStyleSheet(sheet, stDoc) {
    const owner = sheet && sheet.ownerNode;
    if (!owner) return 'skip';
    const id = String(owner.id || '');
    const idLower = id.toLowerCase();

    if (
        id === QUICK_INVERT_STYLE_ID ||
        idLower.startsWith('stbc-') ||
        idLower.startsWith('native-bgm-style-') ||
        idLower === 'native-bgm-injected-overrides' ||
        idLower === 'native-bgm-color-overrides' ||
        idLower.startsWith('fm-') ||
        idLower.startsWith('css-ed-') ||
        idLower.startsWith('stfd-') ||
        idLower.startsWith('avw-') ||
        idLower === 'ctm-styles'
    ) {
        return 'skip';
    }

    if (sheet.href && VENDOR_SHEET_HREF_RE.test(sheet.href)) {
        return 'skip';
    }

    if (
        idLower === 'custom-style' ||
        idLower === 'custom-css' ||
        idLower === 'user-css' ||
        idLower.startsWith('ctm-style') ||
        idLower.startsWith('css-tpl-') ||
        owner.hasAttribute('data-ctm') ||
        (stDoc.getElementById('chat') && stDoc.getElementById('chat').contains(owner))
    ) {
        return 'theme-full';
    }

    if (owner.tagName === 'LINK') {
        return 'vars-only';
    }

    const cls = String(owner.className || '').toLowerCase();
    if (cls.includes('stbc') || cls.includes('bgm')) return 'skip';
    return 'vars-only';
}

function scopeSelectorList(selectorText) {
    if (!selectorText) return '';
    const parts = splitSelectorListSafe(selectorText);
    const scoped = [];
    for (let i = 0; i < parts.length; i++) {
        const sel = parts[i].trim();
        if (!sel || SKIP_SELECTOR_RE.test(sel)) continue;
        if (/^:root\b/i.test(sel)) {
            scoped.push(sel.replace(/^:root\b/i, `:root.${QUICK_INVERT_CLASS}`));
        } else if (/^html\b/i.test(sel)) {
            scoped.push(sel.replace(/^html\b/i, `html.${QUICK_INVERT_CLASS}`));
        } else if (/^body\b/i.test(sel)) {
            scoped.push(`:where(html.${QUICK_INVERT_CLASS}) ${sel}`);
        } else {
            scoped.push(`:where(html.${QUICK_INVERT_CLASS}) ${sel}`);
        }
    }
    return scoped.join(', ');
}

function splitSelectorListSafe(selectorText) {
    const out = [];
    let cur = '';
    let depthParen = 0;
    let depthBracket = 0;
    let quote = '';
    for (let i = 0; i < selectorText.length; i++) {
        const ch = selectorText[i];
        if (quote) {
            cur += ch;
            if (ch === '\\' && i + 1 < selectorText.length) {
                cur += selectorText[++i];
                continue;
            }
            if (ch === quote) quote = '';
            continue;
        }
        if (ch === '"' || ch === "'") {
            quote = ch;
            cur += ch;
            continue;
        }
        if (ch === '(') depthParen++;
        else if (ch === ')') depthParen = Math.max(0, depthParen - 1);
        else if (ch === '[') depthBracket++;
        else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1);
        else if (ch === ',' && depthParen === 0 && depthBracket === 0) {
            out.push(cur);
            cur = '';
            continue;
        }
        cur += ch;
    }
    if (cur) out.push(cur);
    return out;
}

function isRootLikeSelector(selectorText) {
    const parts = splitSelectorListSafe(selectorText || '');
    return parts.some((p) => {
        const s = p.trim().toLowerCase();
        return s === ':root' || s === 'html' || s === 'body' || s === 'html, body' || s === ':root, body';
    });
}

function invertCssCustomVarValue(varName, rawVal, targetPolarity) {
    if (!rawVal || typeof rawVal !== 'string') return null;
    const trimmed = rawVal.trim();
    if (!trimmed || /url\s*\(/i.test(trimmed)) return null;
    if (KEYWORD_PASSTHROUGH_RE.test(trimmed)) return null;

    const role = guessVarRole(varName);

    const triplet = trimmed.match(/^(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})$/);
    if (triplet && isColorNamedTripletVar(varName)) {
        const r = Number(triplet[1]);
        const g = Number(triplet[2]);
        const b = Number(triplet[3]);
        if (r <= 255 && g <= 255 && b <= 255) {
            const inv = invertRgbaSmart({ r, g, b, a: 1 }, role, targetPolarity);
            const parsedInv = parseSingleColor(inv);
            if (parsedInv) {
                return `${Math.round(parsedInv.r)}, ${Math.round(parsedInv.g)}, ${Math.round(parsedInv.b)}`;
            }
        }
    }

    const res = invertColorsInCssValue(trimmed, role, targetPolarity);
    if (res.changed) return res.value;
    return null;
}

// 提取一条 CSSStyleRule 中所有需要日夜转换的颜色声明，并自动校验同规则「背景色 + 文字色」对比度
function buildInvertedDeclarationsForStyle(style, targetPolarity, includeCustomVars = true) {
    const declEntries = [];
    let hasActualInverted = false;
    const seenProps = new Set();

    let invBgParsed = null;
    let colorEntryIdx = -1;
    let origColorParsed = null;
    let invColorParsed = null;

    // A. 局部自定义变量（如 .mes { --card-bg: #fff; }）
    if (includeCustomVars) {
        for (let i = 0; i < style.length; i++) {
            const prop = style[i];
            if (!prop || !prop.startsWith('--')) continue;
            if (SKIP_VAR_PREFIX_RE.test(prop)) continue;
            const rawVal = style.getPropertyValue(prop);
            const invVal = invertCssCustomVarValue(prop, rawVal, targetPolarity);
            if (invVal) {
                const prio = style.getPropertyPriority(prop) ? ' !important' : '';
                declEntries.push({ prop, value: invVal, prio });
                hasActualInverted = true;
            }
        }
    }

    // B. 标准颜色属性
    for (let i = 0; i < COLOR_PROPS_MAP.length; i++) {
        const [prop, role] = COLOR_PROPS_MAP[i];
        const rawVal = style.getPropertyValue(prop);
        if (!rawVal) continue;
        const trimmed = rawVal.trim();
        if (!trimmed) continue;
        const prio = style.getPropertyPriority(prop) ? ' !important' : '';

        if (KEYWORD_PASSTHROUGH_RE.test(trimmed)) {
            declEntries.push({ prop, value: trimmed, prio });
            seenProps.add(prop);
            continue;
        }
        if (/url\s*\(/i.test(trimmed)) continue;

        if (trimmed.includes('var(')) {
            const res = invertColorsInCssValue(trimmed, role, targetPolarity);
            declEntries.push({ prop, value: res.value, prio });
            if (res.changed) hasActualInverted = true;
            seenProps.add(prop);
            continue;
        }

        const res = invertColorsInCssValue(trimmed, role, targetPolarity);
        if (res.changed) {
            const entryIdx = declEntries.length;
            declEntries.push({ prop, value: res.value, prio });
            hasActualInverted = true;
            seenProps.add(prop);

            if (prop === 'background-color') {
                invBgParsed = parseSingleColor(res.value);
            } else if (prop === 'color') {
                colorEntryIdx = entryIdx;
                origColorParsed = parseSingleColor(trimmed);
                invColorParsed = parseSingleColor(res.value);
            }
        }
    }

    // B2. 同规则「彩色底 + 文字」对比度联动保护（如粉底白字、蓝底白字标签不糊成黑字）
    if (invBgParsed && colorEntryIdx >= 0 && invColorParsed) {
        const fixedColor = ensurePairedTextContrast(invBgParsed, invColorParsed, origColorParsed);
        if (fixedColor) {
            declEntries[colorEntryIdx].value = fixedColor;
        }
    }

    // C. background-image：仅当包含 gradient(...) 时转换其中颜色，url(...) 片段 100% 原样保留
    const bgImg = style.getPropertyValue('background-image');
    if (bgImg && /gradient\s*\(/i.test(bgImg)) {
        const prio = style.getPropertyPriority('background-image') ? ' !important' : '';
        const res = invertColorsInCssValue(bgImg, 'surface', targetPolarity);
        if (res.changed) {
            declEntries.push({ prop: 'background-image', value: res.value, prio });
            hasActualInverted = true;
            seenProps.add('background-image');
        }
    }

    // D. 未展开的 background 简写（当原规则包含 var(...) 时 CSSOM 不会拆出 background-color）
    if (!seenProps.has('background-color') && !seenProps.has('background-image')) {
        const bgShort = style.getPropertyValue('background');
        if (bgShort && bgShort.trim()) {
            const trimmedBg = bgShort.trim();
            const prio = style.getPropertyPriority('background') ? ' !important' : '';
            if (KEYWORD_PASSTHROUGH_RE.test(trimmedBg)) {
                declEntries.push({ prop: 'background', value: trimmedBg, prio });
            } else if (/gradient\s*\(/i.test(trimmedBg) || !/url\s*\(/i.test(trimmedBg)) {
                const res = invertColorsInCssValue(trimmedBg, 'surface', targetPolarity);
                if (res.changed) {
                    declEntries.push({ prop: 'background', value: res.value, prio });
                    hasActualInverted = true;
                }
            }
        }
    }

    const decls = declEntries.map((d) => `${d.prop}: ${d.value}${d.prio};`);
    return { decls, hasActualInverted };
}

function walkCssRulesForInvert(rules, mode, targetPolarity, rootVarMap, outChunks) {
    if (!rules) return;
    for (let i = 0; i < rules.length; i++) {
        const rule = rules[i];
        if (!rule) continue;

        if (rule.type === 7 || rule.type === 5 || rule.type === 3) continue;

        if (rule.cssRules && rule.cssRules.length > 0 && !rule.selectorText) {
            const nestedChunks = [];
            walkCssRulesForInvert(rule.cssRules, mode, targetPolarity, rootVarMap, nestedChunks);
            if (nestedChunks.length > 0) {
                let header = '';
                if (rule.type === 4 && rule.conditionText) {
                    header = `@media ${rule.conditionText}`;
                } else if (rule.type === 12 && rule.conditionText) {
                    header = `@supports ${rule.conditionText}`;
                } else if (typeof rule.name === 'string') {
                    header = rule.name ? `@layer ${rule.name}` : '@layer';
                }
                if (header) {
                    outChunks.push(`${header} {\n${nestedChunks.join('\n')}\n}`);
                } else {
                    outChunks.push(nestedChunks.join('\n'));
                }
            }
            continue;
        }

        if (!rule.selectorText || !rule.style) continue;

        const selector = rule.selectorText;
        if (SKIP_SELECTOR_RE.test(selector)) continue;

        if (isRootLikeSelector(selector)) {
            const st = rule.style;
            for (let k = 0; k < st.length; k++) {
                const prop = st[k];
                if (!prop || !prop.startsWith('--')) continue;
                if (SKIP_VAR_PREFIX_RE.test(prop)) continue;
                if (prop.startsWith('--SmartTheme')) continue;
                const rawVal = st.getPropertyValue(prop);
                const invVal = invertCssCustomVarValue(prop, rawVal, targetPolarity);
                if (invVal) {
                    rootVarMap.set(prop, invVal);
                }
            }
        }

        if (mode !== 'theme-full') continue;

        const { decls, hasActualInverted } = buildInvertedDeclarationsForStyle(
            rule.style,
            targetPolarity,
            !isRootLikeSelector(selector)
        );
        if (decls.length > 0 && (hasActualInverted || mode === 'theme-full')) {
            const scopedSel = scopeSelectorList(selector);
            if (scopedSel) {
                outChunks.push(`${scopedSel} { ${decls.join(' ')} }`);
            }
        }
    }
}

function readCurrentEffectiveSmartThemeColors(stWin, stDoc) {
    const result = {};
    const rootComputed = stWin.getComputedStyle(stDoc.documentElement);
    const bodyComputed = stDoc.body ? stWin.getComputedStyle(stDoc.body) : null;
    ST_COLOR_CONFIG.forEach((item) => {
        let raw = rootComputed.getPropertyValue(item.cssVar);
        if (!raw || !raw.trim()) {
            raw = bodyComputed ? bodyComputed.getPropertyValue(item.cssVar) : '';
        }
        result[item.key] = raw && raw.trim() ? raw.trim() : '';
    });
    return result;
}

// 对 #chat 内消息状态栏/卡片的内联 style="..." 做无损可逆配色转换（支持增量节点范围扫描，绝不碰 <img> 或 url()）
function patchChatInlineStyles(stDoc, targetPolarity, scopeRoots = null) {
    const chatEl = stDoc.getElementById('chat');
    if (!chatEl) return;

    isPatchingDom = true;
    try {
        let nodes = [];
        if (Array.isArray(scopeRoots) && scopeRoots.length > 0) {
            const seen = new Set();
            for (let r = 0; r < scopeRoots.length; r++) {
                const root = scopeRoots[r];
                if (!root || root.nodeType !== 1 || !root.isConnected || !chatEl.contains(root)) continue;
                if (root.hasAttribute && root.hasAttribute('style') && !seen.has(root)) {
                    seen.add(root);
                    nodes.push(root);
                }
                if (root.querySelectorAll) {
                    const sub = root.querySelectorAll('[style]');
                    for (let j = 0; j < sub.length; j++) {
                        if (!seen.has(sub[j])) {
                            seen.add(sub[j]);
                            nodes.push(sub[j]);
                        }
                    }
                }
            }
        } else {
            nodes = chatEl.querySelectorAll('[style]');
        }

        if (!nodes || nodes.length === 0) return;
        const hasOverlayInChat = Boolean(chatEl.querySelector('.bgm-overlay, .fm-overlay, .ctm-modal-overlay, #stfd-root'));

        for (let i = 0; i < nodes.length; i++) {
            const el = nodes[i];
            if (!el || !el.style) continue;
            const tag = el.tagName;
            if (tag === 'IMG' || tag === 'VIDEO' || tag === 'CANVAS' || tag === 'IFRAME' || tag === 'PICTURE') {
                continue;
            }
            if (hasOverlayInChat && el.closest('.bgm-overlay, .fm-overlay, .ctm-modal-overlay, #stfd-root')) continue;

            let origStyleText = el.getAttribute(INLINE_ORIG_ATTR);
            const curStyleText = el.getAttribute('style') || '';
            if (origStyleText === null) {
                origStyleText = curStyleText;
            } else if (el.getAttribute(INLINE_APPLIED_ATTR) === targetPolarity) {
                continue;
            } else {
                el.setAttribute('style', origStyleText);
            }

            if (!origStyleText.trim()) continue;

            const style = el.style;
            const updates = [];
            let invBgParsed = null;
            let colorUpdateIdx = -1;
            let origColorParsed = null;
            let invColorParsed = null;

            for (let p = 0; p < COLOR_PROPS_MAP.length; p++) {
                const [prop, role] = COLOR_PROPS_MAP[p];
                const rawVal = style.getPropertyValue(prop);
                if (!rawVal || KEYWORD_PASSTHROUGH_RE.test(rawVal.trim()) || /url\s*\(/i.test(rawVal)) continue;
                const res = invertColorsInCssValue(rawVal, role, targetPolarity);
                if (res.changed) {
                    const idx = updates.length;
                    updates.push([prop, res.value, style.getPropertyPriority(prop)]);
                    if (prop === 'background-color') {
                        invBgParsed = parseSingleColor(res.value);
                    } else if (prop === 'color') {
                        colorUpdateIdx = idx;
                        origColorParsed = parseSingleColor(rawVal);
                        invColorParsed = parseSingleColor(res.value);
                    }
                }
            }

            if (invBgParsed && colorUpdateIdx >= 0 && invColorParsed) {
                const fixedColor = ensurePairedTextContrast(invBgParsed, invColorParsed, origColorParsed);
                if (fixedColor) {
                    updates[colorUpdateIdx][1] = fixedColor;
                }
            }

            const bgImg = style.getPropertyValue('background-image');
            if (bgImg && /gradient\s*\(/i.test(bgImg)) {
                const res = invertColorsInCssValue(bgImg, 'surface', targetPolarity);
                if (res.changed) {
                    updates.push(['background-image', res.value, style.getPropertyPriority('background-image')]);
                }
            }

            for (let k = 0; k < style.length; k++) {
                const prop = style[k];
                if (!prop || !prop.startsWith('--') || SKIP_VAR_PREFIX_RE.test(prop)) continue;
                const invVal = invertCssCustomVarValue(prop, style.getPropertyValue(prop), targetPolarity);
                if (invVal) {
                    updates.push([prop, invVal, style.getPropertyPriority(prop)]);
                }
            }

            if (updates.length > 0) {
                if (el.getAttribute(INLINE_ORIG_ATTR) === null) {
                    el.setAttribute(INLINE_ORIG_ATTR, origStyleText);
                }
                for (let u = 0; u < updates.length; u++) {
                    style.setProperty(updates[u][0], updates[u][1], updates[u][2] || '');
                }
                el.setAttribute(INLINE_APPLIED_ATTR, targetPolarity);
            }
        }
    } catch (e) {
        console.warn('[ST-betterCSS] quick-invert inline patch error:', e);
    } finally {
        isPatchingDom = false;
    }
}

function restoreChatInlineStyles(stDoc) {
    if (!stDoc) return;
    isPatchingDom = true;
    try {
        const patched = stDoc.querySelectorAll(`[${INLINE_ORIG_ATTR}]`);
        patched.forEach((el) => {
            const orig = el.getAttribute(INLINE_ORIG_ATTR);
            if (orig === null || orig === '') {
                el.removeAttribute('style');
            } else {
                el.setAttribute('style', orig);
            }
            el.removeAttribute(INLINE_ORIG_ATTR);
            el.removeAttribute(INLINE_APPLIED_ATTR);
        });
    } catch (e) {
    } finally {
        isPatchingDom = false;
    }
}

// 10 项核心 --SmartTheme* 变量日夜转换（保留各项原有色相与透明度，套用配方同款感知色相补偿与可读性兜底）
function buildSmartThemeVarsCss(currentSmartColors, targetPolarity) {
    const lines = [];
    const roleByKey = {
        main_text_color: 'text',
        italics_text_color: 'text',
        underline_text_color: 'text',
        quote_text_color: 'text',
        shadow_color: 'shadow',
        chat_tint_color: 'surface',
        blur_tint_color: 'surface',
        border_color: 'border',
        user_mes_blur_tint_color: 'surface',
        bot_mes_blur_tint_color: 'surface',
    };

    ST_COLOR_CONFIG.forEach((item) => {
        const raw = currentSmartColors[item.key];
        const parsed = parseSingleColor(raw);
        if (!parsed) return;
        const role = roleByKey[item.key] || 'general';
        let inverted = invertRgbaSmart(parsed, role, targetPolarity);
        if (!inverted) return;

        const pInv = parseSingleColor(inverted);
        if (pInv) {
            const hsl = rgbToHsl(pInv.r, pInv.g, pInv.b);
            if (item.key === 'main_text_color') {
                // 主正文保证高舒适阅读对比度，同时保留轻微中性色倾向
                const cleanS = Math.min(hsl.s, 0.22);
                const cleanL = targetPolarity === 'dark' ? clamp(hsl.l, 0.82, 0.94) : clamp(hsl.l, 0.12, 0.24);
                const rgb = hslToRgb(hsl.h, cleanS, cleanL);
                inverted = formatRgba(rgb.r, rgb.g, rgb.b, pInv.a);
            } else if (item.key === 'italics_text_color') {
                const adj = perceptualHueAdjustHsl(
                    hsl.h,
                    Math.min(hsl.s, 0.45),
                    targetPolarity === 'dark' ? clamp(hsl.l, 0.62, 0.82) : clamp(hsl.l, 0.28, 0.48),
                    targetPolarity
                );
                const rgb = hslToRgb(adj.h, adj.s, adj.l);
                inverted = formatRgba(rgb.r, rgb.g, rgb.b, pInv.a);
            } else if (item.key === 'quote_text_color' || item.key === 'underline_text_color') {
                const adj = perceptualHueAdjustHsl(
                    hsl.h,
                    clamp(hsl.s, 0, 0.84),
                    targetPolarity === 'dark' ? clamp(hsl.l, 0.6, 0.86) : clamp(hsl.l, 0.24, 0.52),
                    targetPolarity
                );
                const rgb = hslToRgb(adj.h, adj.s, adj.l);
                inverted = formatRgba(rgb.r, rgb.g, rgb.b, pInv.a);
            }
        }

        lines.push(`  ${item.cssVar}: ${inverted} !important;`);
    });

    return lines;
}

function buildQuickInvertStyleSheetText(stWin, stDoc) {
    const existingEl = stDoc.getElementById(QUICK_INVERT_STYLE_ID);
    const prevDisabled = existingEl ? existingEl.disabled : false;

    let currentSmartColors = {};
    let basePolarity = 'dark';
    let targetPolarity = 'light';
    const rootVarMap = new Map();
    const ruleChunks = [];

    try {
        if (existingEl) existingEl.disabled = true;

        currentSmartColors = readCurrentEffectiveSmartThemeColors(stWin, stDoc);
        basePolarity = detectCurrentBasePolarity(stWin, stDoc, currentSmartColors);
        targetPolarity = basePolarity === 'light' ? 'dark' : 'light';

        const sheets = stDoc.styleSheets || [];
        for (let s = 0; s < sheets.length; s++) {
            const sheet = sheets[s];
            const mode = classifyStyleSheet(sheet, stDoc);
            if (mode === 'skip') continue;
            let cssRules = null;
            try {
                cssRules = sheet.cssRules;
            } catch (e) {
                continue;
            }
            walkCssRulesForInvert(cssRules, mode, targetPolarity, rootVarMap, ruleChunks);
        }
    } finally {
        if (existingEl) existingEl.disabled = prevDisabled;
    }

    const smartLines = buildSmartThemeVarsCss(currentSmartColors, targetPolarity);
    const rootVarLines = [];
    rootVarMap.forEach((val, key) => {
        rootVarLines.push(`  ${key}: ${val} !important;`);
    });

    // 酒馆原生壁纸图层（#bg1 / #bg_custom）：绝不反色！日→夜时仅做克制自然降亮
    const wallpaperCss =
        targetPolarity === 'dark'
            ? `
html.${QUICK_INVERT_CLASS} #bg1,
html.${QUICK_INVERT_CLASS} #bg_custom {
  filter: brightness(0.46) contrast(1.04) !important;
}`
            : '';

    const fullCss = `/* ST-betterCSS Global Semantic Day/Night Switch (${basePolarity} -> ${targetPolarity}) */
:root.${QUICK_INVERT_CLASS},
html.${QUICK_INVERT_CLASS},
html.${QUICK_INVERT_CLASS} body {
  color-scheme: ${targetPolarity};
${smartLines.join('\n')}
${rootVarLines.join('\n')}
}
${wallpaperCss}
${ruleChunks.join('\n')}
`;

    return { fullCss, targetPolarity };
}

function clearRefreshTimers() {
    refreshTimers.forEach((t) => clearTimeout(t));
    refreshTimers = [];
    if (inlineDebounceTimer) {
        clearTimeout(inlineDebounceTimer);
        inlineDebounceTimer = null;
    }
}

let observedChatEl = null;
let observedCustomStyleEl = null;
const pendingInlineRoots = new Set();
let pendingFullChatInlineScan = false;

function disconnectObservers() {
    if (chatObserver) {
        try { chatObserver.disconnect(); } catch (e) {}
        chatObserver = null;
    }
    if (customStyleObserver) {
        try { customStyleObserver.disconnect(); } catch (e) {}
        customStyleObserver = null;
    }
    observedChatEl = null;
    observedCustomStyleEl = null;
    pendingInlineRoots.clear();
    pendingFullChatInlineScan = false;
}

function attachActiveObservers(stDoc) {
    if (!quickInvertEnabled || !stDoc) {
        disconnectObservers();
        return;
    }

    const chatEl = stDoc.getElementById('chat');
    const customStyleEl = stDoc.getElementById('custom-style') || stDoc.getElementById('custom-css');
    if (
        chatObserver &&
        observedChatEl === chatEl &&
        ((!customStyleEl && !observedCustomStyleEl) || (customStyleObserver && observedCustomStyleEl === customStyleEl))
    ) {
        return;
    }

    disconnectObservers();

    if (chatEl && typeof MutationObserver !== 'undefined') {
        observedChatEl = chatEl;
        chatObserver = new MutationObserver((mutations) => {
            if (!quickInvertEnabled || isPatchingDom) return;
            let hasNewStyleTag = false;
            let hasElementAdded = false;
            for (let i = 0; i < mutations.length; i++) {
                const m = mutations[i];
                if (m.type === 'childList' && m.addedNodes && m.addedNodes.length > 0) {
                    for (let n = 0; n < m.addedNodes.length; n++) {
                        const node = m.addedNodes[n];
                        if (node && node.nodeType === 1) {
                            hasElementAdded = true;
                            if (node.tagName === 'STYLE' || (node.querySelector && node.querySelector('style'))) {
                                hasNewStyleTag = true;
                                break;
                            }
                            if (!pendingFullChatInlineScan) {
                                if (pendingInlineRoots.size >= 80) {
                                    pendingInlineRoots.clear();
                                    pendingFullChatInlineScan = true;
                                } else {
                                    pendingInlineRoots.add(node);
                                }
                            }
                        }
                    }
                }
                if (hasNewStyleTag) break;
            }
            if (hasNewStyleTag) {
                pendingInlineRoots.clear();
                pendingFullChatInlineScan = false;
                scheduleQuickInvertRefresh(90);
            } else if (hasElementAdded) {
                if (inlineDebounceTimer) clearTimeout(inlineDebounceTimer);
                inlineDebounceTimer = setTimeout(() => {
                    inlineDebounceTimer = null;
                    if (!quickInvertEnabled) {
                        pendingInlineRoots.clear();
                        pendingFullChatInlineScan = false;
                        return;
                    }
                    const runFull = pendingFullChatInlineScan;
                    const roots = runFull ? null : Array.from(pendingInlineRoots);
                    pendingInlineRoots.clear();
                    pendingFullChatInlineScan = false;
                    const doc = getStDoc();
                    const polarity = doc && doc.documentElement && doc.documentElement.getAttribute('data-stbc-qi-polarity');
                    if (polarity === 'dark' || polarity === 'light') {
                        patchChatInlineStyles(doc, polarity, roots);
                    }
                }, 90);
            }
        });
        chatObserver.observe(chatEl, { childList: true, subtree: true });
    }

    if (customStyleEl && typeof MutationObserver !== 'undefined') {
        observedCustomStyleEl = customStyleEl;
        customStyleObserver = new MutationObserver(() => {
            if (!quickInvertEnabled) return;
            scheduleQuickInvertRefresh(100);
        });
        customStyleObserver.observe(customStyleEl, { childList: true, characterData: true, subtree: true });
    }
}

export function refreshQuickInvertNow() {
    if (!quickInvertEnabled) return '';
    const stWin = getStWin();
    const stDoc = getStDoc();
    if (!stWin || !stDoc || !stDoc.documentElement) return '';

    const { fullCss, targetPolarity } = buildQuickInvertStyleSheetText(stWin, stDoc);
    lastTargetPolarity = targetPolarity;

    let el = stDoc.getElementById(QUICK_INVERT_STYLE_ID);
    if (!el) {
        el = stDoc.createElement('style');
        el.id = QUICK_INVERT_STYLE_ID;
    }
    el.disabled = false;
    if (el.textContent !== fullCss) {
        el.textContent = fullCss;
    }
    const head = stDoc.head || stDoc.documentElement;
    if (el.parentNode !== head || head.lastElementChild !== el) {
        head.appendChild(el);
    }

    stDoc.documentElement.classList.add(QUICK_INVERT_CLASS);
    stDoc.documentElement.setAttribute('data-stbc-qi-polarity', targetPolarity);

    pendingInlineRoots.clear();
    pendingFullChatInlineScan = false;
    patchChatInlineStyles(stDoc, targetPolarity, null);
    attachActiveObservers(stDoc);
    syncQuickInvertIcons();
    refreshPluginUiThemeFromCurrentSt();
    return targetPolarity;
}

function scheduleQuickInvertRefresh(delay = 80) {
    if (!quickInvertEnabled) return;
    const t = setTimeout(() => {
        refreshTimers = refreshTimers.filter((id) => id !== t);
        if (quickInvertEnabled) {
            refreshQuickInvertNow();
        }
    }, delay);
    refreshTimers.push(t);
}

function readSavedQuickInvert() {
    try {
        const storage = getStWin().localStorage || window.localStorage;
        if (!storage) return false;
        return storage.getItem(QUICK_INVERT_STORAGE_KEY) === '1';
    } catch (e) {
        return false;
    }
}

function writeSavedQuickInvert(enabled) {
    try {
        const storage = getStWin().localStorage || window.localStorage;
        if (!storage) return;
        if (enabled) {
            storage.setItem(QUICK_INVERT_STORAGE_KEY, '1');
        } else {
            storage.removeItem(QUICK_INVERT_STORAGE_KEY);
        }
    } catch (e) {}
}

export function isQuickInvertEnabled() {
    return quickInvertEnabled;
}

export function getQuickInvertTooltip() {
    if (!quickInvertEnabled) {
        return '点击快捷切换当前 CSS 的日间 / 夜间模式（不保存为配方、不反色图片）';
    }
    const modeLabel = lastTargetPolarity === 'light' ? '日间' : '夜间';
    return `当前已快捷切换为${modeLabel}模式（切美化自动保持，点击恢复原色）`;
}

export function syncQuickInvertIcons() {
    const stDoc = getStDoc();
    if (!stDoc) return;
    try {
        const active = quickInvertEnabled;
        const tip = getQuickInvertTooltip();
        stDoc.querySelectorAll('.stbc-quick-invert-icon').forEach((btn) => {
            btn.classList.toggle('is-inverted', active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
            btn.title = tip;
        });
    } catch (e) {}
}

export function applyQuickInvertState(enabled) {
    const stDoc = getStDoc();
    quickInvertEnabled = Boolean(enabled);
    clearRefreshTimers();

    if (!stDoc || !stDoc.documentElement) return quickInvertEnabled;

    if (quickInvertEnabled) {
        refreshQuickInvertNow();
    } else {
        lastTargetPolarity = '';
        disconnectObservers();
        stDoc.documentElement.classList.remove(QUICK_INVERT_CLASS);
        stDoc.documentElement.removeAttribute('data-stbc-qi-polarity');
        const el = stDoc.getElementById(QUICK_INVERT_STYLE_ID);
        if (el && el.parentNode) el.parentNode.removeChild(el);
        restoreChatInlineStyles(stDoc);
        syncQuickInvertIcons();
        refreshPluginUiThemeFromCurrentSt();
    }

    return quickInvertEnabled;
}

export function toggleQuickInvert(silent = false) {
    const next = !quickInvertEnabled;
    writeSavedQuickInvert(next);
    applyQuickInvertState(next);
    if (!silent) {
        if (next) {
            const modeLabel = lastTargetPolarity === 'light' ? '日间' : '夜间';
            notify('info', `已将当前美化快捷切换为${modeLabel}模式（图片保留原色，切美化自动保持）`);
        } else {
            notify('info', '已恢复美化原始日/夜配色');
        }
    }
    return next;
}

export function initQuickInvert() {
    if (!initialized) {
        initialized = true;
        unsubThemeHub = subscribeThemeChange('stbc-quick-invert', () => {
            if (!quickInvertEnabled) return;
            clearRefreshTimers();
            [60, 260, 680].forEach((delay) => scheduleQuickInvertRefresh(delay));
        });
        unsubCssUpdated = onToolboxEvent('css-updated', () => {
            if (quickInvertEnabled) scheduleQuickInvertRefresh(80);
        });
        unsubTplChanged = onToolboxEvent('templates-changed', () => {
            if (quickInvertEnabled) scheduleQuickInvertRefresh(80);
        });
        unsubBgmColors = onToolboxEvent('bgm-colors-changed', () => {
            if (quickInvertEnabled) scheduleQuickInvertRefresh(40);
        });
    }

    const saved = readSavedQuickInvert();
    applyQuickInvertState(saved);
    if (saved) {
        [300, 1100].forEach((delay) => scheduleQuickInvertRefresh(delay));
    }
}

export function teardownQuickInvert() {
    clearRefreshTimers();
    disconnectObservers();
    if (unsubThemeHub) {
        try { unsubThemeHub(); } catch (e) {}
        unsubThemeHub = null;
    }
    if (unsubCssUpdated) {
        try { unsubCssUpdated(); } catch (e) {}
        unsubCssUpdated = null;
    }
    if (unsubTplChanged) {
        try { unsubTplChanged(); } catch (e) {}
        unsubTplChanged = null;
    }
    if (unsubBgmColors) {
        try { unsubBgmColors(); } catch (e) {}
        unsubBgmColors = null;
    }
    initialized = false;
    lastTargetPolarity = '';

    const stDoc = getStDoc();
    if (stDoc && stDoc.documentElement) {
        stDoc.documentElement.classList.remove(QUICK_INVERT_CLASS);
        stDoc.documentElement.removeAttribute('data-stbc-qi-polarity');
        const el = stDoc.getElementById(QUICK_INVERT_STYLE_ID);
        if (el && el.parentNode) el.parentNode.removeChild(el);
        restoreChatInlineStyles(stDoc);
    }
    quickInvertEnabled = false;
}
