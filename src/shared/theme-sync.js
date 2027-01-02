import { getJq, getStContext, getStDoc, getStWin } from './env.js';
import { loadModuleSettings, saveModuleSettings } from './utils.js';

export const INJECT_COLOR_STYLE_ID = 'native-bgm-color-overrides';
export const QUICK_INVERT_STYLE_ID = 'stbc-quick-invert-style';

export const ST_COLOR_CONFIG = [
    { key: 'main_text_color', label: '主要文本', cssVar: '--SmartThemeBodyColor', pickerId: 'main-text-color-picker' },
    { key: 'italics_text_color', label: '斜体文本', cssVar: '--SmartThemeEmColor', pickerId: 'italics-color-picker' },
    { key: 'underline_text_color', label: '下划线文本', cssVar: '--SmartThemeUnderlineColor', pickerId: 'underline-color-picker' },
    { key: 'quote_text_color', label: '引用文本', cssVar: '--SmartThemeQuoteColor', pickerId: 'quote-color-picker' },
    { key: 'shadow_color', label: '阴影颜色', cssVar: '--SmartThemeShadowColor', pickerId: 'shadow-color-picker' },
    { key: 'chat_tint_color', label: '聊天背景', cssVar: '--SmartThemeChatTintColor', pickerId: 'chat-tint-color-picker' },
    { key: 'blur_tint_color', label: 'UI 背景', cssVar: '--SmartThemeBlurTintColor', pickerId: 'blur-tint-color-picker' },
    { key: 'border_color', label: 'UI 边框', cssVar: '--SmartThemeBorderColor', pickerId: 'border-color-picker' },
    { key: 'user_mes_blur_tint_color', label: '用户消息模糊色调', cssVar: '--SmartThemeUserMesBlurTintColor', pickerId: 'user-mes-blur-tint-color-picker' },
    { key: 'bot_mes_blur_tint_color', label: 'AI 消息模糊色调', cssVar: '--SmartThemeBotMesBlurTintColor', pickerId: 'bot-mes-blur-tint-color-picker' },
];

let lastAppliedColorOverrides = {};
let cachedNativeColors = null;
let cachedNativeColorsSig = '';
let lastAppliedUiVarsSig = '';

export function invalidateNativeStColorsCache() {
    cachedNativeColors = null;
    cachedNativeColorsSig = '';
}

function buildNativeStColorsSignature(stWin, stDoc, ctx) {
    try {
        const sel = stDoc.getElementById('themes') || stDoc.querySelector('#themes, select[name="theme"], #ui_preset_select');
        const themeVal = sel ? String(sel.value || '') : '';
        const customStyleEl = stDoc.getElementById('custom-style');
        const customTxt = customStyleEl ? (customStyleEl.textContent || '') : '';
        const customSig = customTxt ? `${customTxt.length}:${customTxt.slice(0, 32)}:${customTxt.slice(-32)}` : '0';
        const rootInline = stDoc.documentElement && stDoc.documentElement.style
            ? `${stDoc.documentElement.style.getPropertyValue('--SmartThemeBodyColor')}|${stDoc.documentElement.style.getPropertyValue('--SmartThemeBlurTintColor')}|${stDoc.documentElement.style.getPropertyValue('--SmartThemeChatTintColor')}`
            : '';
        const pu = (stWin && stWin.power_user) || (ctx && ctx.powerUserSettings) || null;
        const puSig = pu
            ? `${pu.main_text_color || ''}|${pu.blur_tint_color || ''}|${pu.chat_tint_color || ''}|${pu.quote_text_color || ''}`
            : '';
        return `${themeVal}@@${customSig}@@${rootInline}@@${puSig}`;
    } catch (e) {
        return '';
    }
}

export function hsvToRgb(h, s, v) {
    h = ((h % 360) + 360) % 360;
    s = Math.max(0, Math.min(1, s));
    v = Math.max(0, Math.min(1, v));
    const c = v * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = v - c;
    let r1 = 0, g1 = 0, b1 = 0;
    if (h < 60) { r1 = c; g1 = x; b1 = 0; }
    else if (h < 120) { r1 = x; g1 = c; b1 = 0; }
    else if (h < 180) { r1 = 0; g1 = c; b1 = x; }
    else if (h < 240) { r1 = 0; g1 = x; b1 = c; }
    else if (h < 300) { r1 = x; g1 = 0; b1 = c; }
    else { r1 = c; g1 = 0; b1 = x; }
    return {
        r: Math.round((r1 + m) * 255),
        g: Math.round((g1 + m) * 255),
        b: Math.round((b1 + m) * 255),
    };
}

export function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    const s = max === 0 ? 0 : d / max;
    const v = max;
    if (max !== min) {
        switch (max) {
            case r: h = (g - b) / d + (g < b ? 6 : 0); break;
            case g: h = (b - r) / d + 2; break;
            case b: h = (r - g) / d + 4; break;
        }
        h /= 6;
    }
    return {
        h: Math.round(h * 360),
        s: Math.round(s * 1000) / 1000,
        v: Math.round(v * 1000) / 1000,
    };
}

export function parseColorToRgbaHsv(colorStr, savedCoord) {
    let r = 136, g = 136, b = 136, a = 1;
    if (colorStr && typeof colorStr === 'string') {
        const str = colorStr.trim();
        if (str.startsWith('#')) {
            let h = str.slice(1);
            if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
            if (h.length === 4) {
                a = Math.round((parseInt(h[3] + h[3], 16) / 255) * 100) / 100;
                h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
            }
            if (h.length >= 6) {
                r = parseInt(h.slice(0, 2), 16) || 0;
                g = parseInt(h.slice(2, 4), 16) || 0;
                b = parseInt(h.slice(4, 6), 16) || 0;
            }
            if (h.length === 8) {
                a = Math.round((parseInt(h.slice(6, 8), 16) / 255) * 100) / 100;
            }
        } else {
            const rgbMatch = str.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*[,/]\s*([\d.]+))?\s*\)/i);
            if (rgbMatch) {
                r = Math.min(255, parseInt(rgbMatch[1], 10));
                g = Math.min(255, parseInt(rgbMatch[2], 10));
                b = Math.min(255, parseInt(rgbMatch[3], 10));
                a = rgbMatch[4] !== undefined ? Math.max(0, Math.min(1, parseFloat(rgbMatch[4]))) : 1;
                a = Math.round(a * 100) / 100;
            }
        }
    }
    if (savedCoord && typeof savedCoord.h === 'number' && typeof savedCoord.s === 'number' && typeof savedCoord.v === 'number') {
        const checkRgb = hsvToRgb(savedCoord.h, savedCoord.s, savedCoord.v);
        if (Math.abs(checkRgb.r - r) <= 2 && Math.abs(checkRgb.g - g) <= 2 && Math.abs(checkRgb.b - b) <= 2) {
            return {
                r, g, b,
                a: savedCoord.a !== undefined ? savedCoord.a : a,
                h: savedCoord.h,
                s: savedCoord.s,
                v: savedCoord.v,
            };
        }
    }
    const hsv = rgbToHsv(r, g, b);
    return { r, g, b, a, h: hsv.h, s: hsv.s, v: hsv.v };
}

export function hsvaToRgbaString(h, s, v, a) {
    const { r, g, b } = hsvToRgb(h, s, v);
    const cleanA = Math.round(Math.max(0, Math.min(1, Number(a))) * 100) / 100;
    return `rgba(${r}, ${g}, ${b}, ${cleanA})`;
}

// 同步只读酒馆原生默认颜色（零网络请求、零闪烁、按主题指纹缓存以避免高频切换 style.disabled 触发整页同步样式重排）
export function readAllNativeStColors(forceRefresh = false) {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const ctx = getStContext();
    const sig = buildNativeStColorsSignature(stWin, stDoc, ctx);
    if (!forceRefresh && cachedNativeColors && sig && sig === cachedNativeColorsSig) {
        return Object.assign({}, cachedNativeColors);
    }

    const result = {};
    const colorStyleTags = [
        stDoc.getElementById(INJECT_COLOR_STYLE_ID),
        stDoc.getElementById(QUICK_INVERT_STYLE_ID),
    ].filter(Boolean);
    const activeTags = colorStyleTags.filter((el) => !el.disabled && el.textContent && el.textContent.trim().length > 0);
    try {
        for (let i = 0; i < activeTags.length; i++) {
            activeTags[i].disabled = true;
        }
        const rootComputed = stWin.getComputedStyle(stDoc.documentElement);
        const bodyComputed = stDoc.body ? stWin.getComputedStyle(stDoc.body) : null;
        ST_COLOR_CONFIG.forEach((item) => {
            let raw = rootComputed.getPropertyValue(item.cssVar);
            if (!raw || !raw.trim()) {
                raw = bodyComputed ? bodyComputed.getPropertyValue(item.cssVar) : '';
            }
            if (!raw || !raw.trim()) {
                raw =
                    (stWin.power_user && stWin.power_user[item.key]) ||
                    (ctx && ctx.powerUserSettings && ctx.powerUserSettings[item.key]) ||
                    '';
            }
            result[item.key] = (raw && String(raw).trim()) ? String(raw).trim() : 'rgba(128, 128, 128, 1)';
        });
    } catch (e) {
        ST_COLOR_CONFIG.forEach((item) => {
            result[item.key] = 'rgba(128, 128, 128, 1)';
        });
    } finally {
        for (let i = 0; i < activeTags.length; i++) {
            try { activeTags[i].disabled = false; } catch (e) {}
        }
    }

    if (sig) {
        cachedNativeColors = Object.assign({}, result);
        cachedNativeColorsSig = sig;
    }
    return result;
}

// 唯一主动写入酒馆原生调色盘的入口：仅当用户手动点击「推送到默认」按钮时调用
export function pushColorsToNativeStPickers(colorOverrides = {}) {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();
    const nativeColors = readAllNativeStColors(true);
    const colors = colorOverrides || {};
    const ctx = getStContext();

    ST_COLOR_CONFIG.forEach((item) => {
        const effVal = String(colors[item.key] || nativeColors[item.key] || '').trim();
        if (!effVal) return;

        try {
            if (stWin.power_user && typeof stWin.power_user === 'object') {
                stWin.power_user[item.key] = effVal;
            }
            if (typeof globalThis.power_user !== 'undefined' && globalThis.power_user && typeof globalThis.power_user === 'object') {
                globalThis.power_user[item.key] = effVal;
            }
            if (ctx && ctx.powerUserSettings) {
                ctx.powerUserSettings[item.key] = effVal;
            }
        } catch (e) {}

        try {
            stDoc.documentElement.style.setProperty(item.cssVar, effVal);
        } catch (e) {}

        if ($) {
            const $picker = $(stDoc).find('#' + item.pickerId);
            if ($picker.length > 0 && $picker[0]) {
                try {
                    $picker.attr('color', effVal);
                    $picker[0].color = effVal;
                } catch (e) {}
            }
        }
    });
    invalidateNativeStColorsCache();
}

const GLOBAL_EYE_CARE_PALETTES = {
    day: {
        isLight: true,
        panelBg: '#F6F4EE',
        panelSolid: '#F6F4EE',
        cardBg: '#FAF8F3',
        cardOpenBg: '#FFFFFF',
        text: '#262B27',
        subtext: '#636B65',
        accent: '#4E7B64',
        accentFg: '#FFFFFF',
        border: '#DCD7C9',
        subtleBg: '#ECE8DE',
        inputBg: '#FFFFFF',
        hoverBg: 'rgba(78, 123, 100, 0.10)',
        accentSoft: 'rgba(78, 123, 100, 0.16)',
        accentSoftStrong: 'rgba(78, 123, 100, 0.28)',
        codeBg: '#FAF8F3',
        codeGutterBg: '#EFECE3',
        scrollThumb: 'rgba(38, 43, 39, 0.22)',
        scrollThumbHover: 'rgba(38, 43, 39, 0.38)',
    },
    night: {
        isLight: false,
        panelBg: '#1F2422',
        panelSolid: '#1F2422',
        cardBg: '#2B322F',
        cardOpenBg: '#323A36',
        text: '#DCE3DC',
        subtext: '#94A198',
        accent: '#6FA88A',
        accentFg: '#141A17',
        border: '#3B443F',
        subtleBg: '#272D2A',
        inputBg: '#1A1E1C',
        hoverBg: 'rgba(111, 168, 138, 0.14)',
        accentSoft: 'rgba(111, 168, 138, 0.20)',
        accentSoftStrong: 'rgba(111, 168, 138, 0.34)',
        codeBg: '#1A1F1D',
        codeGutterBg: '#151A18',
        scrollThumb: 'rgba(220, 227, 220, 0.22)',
        scrollThumbHover: 'rgba(220, 227, 220, 0.38)',
    },
};

export function getToolboxUiThemeMode() {
    const mode = loadModuleSettings().uiThemeMode;
    return mode === 'day' || mode === 'night' ? mode : 'theme';
}

export function getToolboxUiThemeLabel(mode = null) {
    const m = mode || getToolboxUiThemeMode();
    if (m === 'day') return '☀ 日间';
    if (m === 'night') return '🌙 夜间';
    return '🎨 跟随';
}

export function setToolboxUiThemeMode(mode) {
    const next = mode === 'day' || mode === 'night' ? mode : 'theme';
    saveModuleSettings({ uiThemeMode: next });
    syncPluginUiThemeVars();
    return next;
}

export function cycleToolboxUiThemeMode() {
    const order = ['theme', 'day', 'night'];
    const cur = getToolboxUiThemeMode();
    const next = order[(order.indexOf(cur) + 1) % order.length];
    return setToolboxUiThemeMode(next);
}

// 美化工具箱全局统一 UI 外观（支持全局「跟随美化 / 日间护眼 / 夜间护眼」三态切换 + 自动明暗代码区适配）
export function syncPluginUiThemeVars(colorOverrides) {
    const stDoc = getStDoc();
    try {
        if (colorOverrides && typeof colorOverrides === 'object') {
            lastAppliedColorOverrides = Object.assign({}, colorOverrides);
        }

        const uiMode = getToolboxUiThemeMode();
        const rootEl = stDoc.documentElement;
        const rootStyle = rootEl.style;
        rootEl.setAttribute('data-stbc-ui-mode', uiMode);

        let isLightPanel = false;

        if (uiMode === 'day' || uiMode === 'night') {
            const p = GLOBAL_EYE_CARE_PALETTES[uiMode];
            isLightPanel = p.isLight;
            rootEl.setAttribute('data-stbc-theme', isLightPanel ? 'light' : 'dark');

            rootStyle.setProperty('--bgm-panel-bg', p.panelBg);
            rootStyle.setProperty('--bgm-panel-solid', p.panelSolid);
            rootStyle.setProperty('--bgm-card-bg', p.cardBg);
            rootStyle.setProperty('--bgm-card-open-bg', p.cardOpenBg);
            rootStyle.setProperty('--bgm-text', p.text);
            rootStyle.setProperty('--bgm-subtext', p.subtext);
            rootStyle.setProperty('--bgm-accent', p.accent);
            rootStyle.setProperty('--bgm-accent-fg', p.accentFg);
            rootStyle.setProperty('--bgm-border', p.border);
            rootStyle.setProperty('--bgm-subtle-bg', p.subtleBg);
            rootStyle.setProperty('--bgm-input-bg', p.inputBg);

            rootStyle.setProperty('--stbc-hover-bg', p.hoverBg);
            rootStyle.setProperty('--stbc-accent-soft', p.accentSoft);
            rootStyle.setProperty('--stbc-accent-soft-strong', p.accentSoftStrong);
            rootStyle.setProperty('--stbc-code-bg', p.codeBg);
            rootStyle.setProperty('--stbc-code-gutter-bg', p.codeGutterBg);
            rootStyle.setProperty('--stbc-scrollbar-thumb', p.scrollThumb);
            rootStyle.setProperty('--stbc-scrollbar-thumb-hover', p.scrollThumbHover);
        } else {
            const colors = colorOverrides !== undefined ? (colorOverrides || {}) : lastAppliedColorOverrides;
            const isQuickInverted = rootEl.classList.contains('stbc-quick-invert');
            const nativeColors = readAllNativeStColors();
            let effComputed = null;
            if (isQuickInverted) {
                try {
                    const stWin = getStWin();
                    const rootCs = stWin.getComputedStyle(rootEl);
                    effComputed = {};
                    ST_COLOR_CONFIG.forEach((item) => {
                        const v = rootCs.getPropertyValue(item.cssVar);
                        if (v && v.trim()) effComputed[item.key] = v.trim();
                    });
                } catch (e) {
                    effComputed = null;
                }
            }
            const getEff = (key) => (effComputed && effComputed[key]) || colors[key] || nativeColors[key] || '';

            const bodyC = parseColorToRgbaHsv(getEff('main_text_color') || 'rgba(61, 61, 61, 1)');
            const emC = parseColorToRgbaHsv(getEff('italics_text_color') || 'rgba(130, 130, 138, 1)');
            const quoteC = parseColorToRgbaHsv(getEff('quote_text_color') || 'rgba(217, 145, 179, 1)');
            const blurC = parseColorToRgbaHsv(getEff('blur_tint_color') || 'rgba(235, 235, 238, 0.94)');
            const chatC = parseColorToRgbaHsv(getEff('chat_tint_color') || 'rgba(245, 245, 247, 0.94)');
            const userMesC = parseColorToRgbaHsv(getEff('user_mes_blur_tint_color') || 'rgba(255, 255, 255, 0.90)');
            const borderC = parseColorToRgbaHsv(getEff('border_color') || 'rgba(180, 180, 188, 0.5)');

            const bodyLum = 0.299 * bodyC.r + 0.587 * bodyC.g + 0.114 * bodyC.b;

            let bgBase = blurC;
            if (blurC.a < 0.04) {
                if (chatC.a >= 0.04) bgBase = chatC;
                else if (userMesC.a >= 0.04) bgBase = userMesC;
                else bgBase = bodyLum < 135 ? { r: 242, g: 242, b: 245, a: 0.95 } : { r: 34, g: 35, b: 42, a: 0.95 };
            }

            const panelA = Math.max(0.94, bgBase.a || 0.94);
            const panelLum = 0.299 * bgBase.r + 0.587 * bgBase.g + 0.114 * bgBase.b;
            isLightPanel = panelLum > 140;

            const panelBgStr = `rgba(${bgBase.r}, ${bgBase.g}, ${bgBase.b}, ${panelA})`;
            const panelSolidStr = `rgb(${bgBase.r}, ${bgBase.g}, ${bgBase.b})`;

            let cardR, cardG, cardB;
            if (isLightPanel) {
                cardR = Math.round(bgBase.r * 0.32 + 255 * 0.68);
                cardG = Math.round(bgBase.g * 0.32 + 255 * 0.68);
                cardB = Math.round(bgBase.b * 0.32 + 255 * 0.68);
            } else {
                cardR = Math.min(255, bgBase.r + 16);
                cardG = Math.min(255, bgBase.g + 16);
                cardB = Math.min(255, bgBase.b + 18);
            }
            const cardBgStr = `rgba(${cardR}, ${cardG}, ${cardB}, 0.92)`;
            const cardOpenBgStr = isLightPanel
                ? '#ffffff'
                : `rgb(${Math.min(255, cardR + 10)}, ${Math.min(255, cardG + 10)}, ${Math.min(255, cardB + 12)})`;

            let textR = bodyC.r, textG = bodyC.g, textB = bodyC.b;
            if (Math.abs(bodyLum - panelLum) < 55) {
                if (isLightPanel) { textR = 30; textG = 32; textB = 38; }
                else { textR = 242; textG = 244; textB = 248; }
            }
            const textStr = `rgba(${textR}, ${textG}, ${textB}, 0.98)`;

            const emLum = 0.299 * emC.r + 0.587 * emC.g + 0.114 * emC.b;
            let subR = emC.r, subG = emC.g, subB = emC.b;
            if (Math.abs(emLum - panelLum) < 40) {
                if (isLightPanel) { subR = 95; subG = 100; subB = 112; }
                else { subR = 175; subG = 180; subB = 192; }
            }
            const subtextStr = `rgba(${subR}, ${subG}, ${subB}, 0.90)`;

            let accR = quoteC.r, accG = quoteC.g, accB = quoteC.b;
            if (quoteC.a < 0.05) { accR = textR; accG = textG; accB = textB; }
            const accentStr = `rgba(${accR}, ${accG}, ${accB}, ${Math.max(0.92, quoteC.a || 0.92)})`;
            const accLum = 0.299 * accR + 0.587 * accG + 0.114 * accB;
            const accentFgStr = accLum > 170 ? '#18181b' : '#ffffff';
            const accentSoftStr = `rgba(${accR}, ${accG}, ${accB}, ${isLightPanel ? 0.22 : 0.30})`;
            const accentSoftStrongStr = `rgba(${accR}, ${accG}, ${accB}, ${isLightPanel ? 0.34 : 0.42})`;

            const borderStr = borderC.a >= 0.08
                ? `rgba(${borderC.r}, ${borderC.g}, ${borderC.b}, ${Math.max(0.32, borderC.a)})`
                : (isLightPanel ? 'rgba(0, 0, 0, 0.12)' : 'rgba(255, 255, 255, 0.14)');
            const subtleBgStr = isLightPanel ? 'rgba(0, 0, 0, 0.045)' : 'rgba(255, 255, 255, 0.075)';
            const hoverBgStr = isLightPanel ? 'rgba(0, 0, 0, 0.08)' : 'rgba(255, 255, 255, 0.12)';
            const inputBgStr = isLightPanel ? '#ffffff' : 'rgba(0, 0, 0, 0.28)';

            let codeR, codeG, codeB, gutterR, gutterG, gutterB;
            if (isLightPanel) {
                codeR = Math.round(bgBase.r * 0.18 + 255 * 0.82);
                codeG = Math.round(bgBase.g * 0.18 + 255 * 0.82);
                codeB = Math.round(bgBase.b * 0.18 + 255 * 0.82);
                gutterR = Math.round(bgBase.r * 0.42 + 255 * 0.58);
                gutterG = Math.round(bgBase.g * 0.42 + 255 * 0.58);
                gutterB = Math.round(bgBase.b * 0.42 + 255 * 0.58);
            } else {
                codeR = Math.max(12, bgBase.r - 8);
                codeG = Math.max(12, bgBase.g - 8);
                codeB = Math.max(14, bgBase.b - 6);
                gutterR = Math.max(10, bgBase.r - 12);
                gutterG = Math.max(10, bgBase.g - 12);
                gutterB = Math.max(12, bgBase.b - 10);
            }
            const codeBgStr = `rgb(${codeR}, ${codeG}, ${codeB})`;
            const codeGutterBgStr = `rgb(${gutterR}, ${gutterG}, ${gutterB})`;

            const nextSig = `${uiMode}|${isLightPanel ? '1' : '0'}|${panelBgStr}|${cardBgStr}|${textStr}|${subtextStr}|${accentStr}|${borderStr}|${codeBgStr}`;
            if (nextSig !== lastAppliedUiVarsSig) {
                lastAppliedUiVarsSig = nextSig;
                rootEl.setAttribute('data-stbc-theme', isLightPanel ? 'light' : 'dark');

                rootStyle.setProperty('--bgm-panel-bg', panelBgStr);
                rootStyle.setProperty('--bgm-panel-solid', panelSolidStr);
                rootStyle.setProperty('--bgm-card-bg', cardBgStr);
                rootStyle.setProperty('--bgm-card-open-bg', cardOpenBgStr);
                rootStyle.setProperty('--bgm-text', textStr);
                rootStyle.setProperty('--bgm-subtext', subtextStr);
                rootStyle.setProperty('--bgm-accent', accentStr);
                rootStyle.setProperty('--bgm-accent-fg', accentFgStr);
                rootStyle.setProperty('--bgm-border', borderStr);
                rootStyle.setProperty('--bgm-subtle-bg', subtleBgStr);
                rootStyle.setProperty('--bgm-input-bg', inputBgStr);

                rootStyle.setProperty('--stbc-hover-bg', hoverBgStr);
                rootStyle.setProperty('--stbc-accent-soft', accentSoftStr);
                rootStyle.setProperty('--stbc-accent-soft-strong', accentSoftStrongStr);
                rootStyle.setProperty('--stbc-code-bg', codeBgStr);
                rootStyle.setProperty('--stbc-code-gutter-bg', codeGutterBgStr);
                rootStyle.setProperty('--stbc-scrollbar-thumb', isLightPanel ? 'rgba(0, 0, 0, 0.22)' : 'rgba(255, 255, 255, 0.22)');
                rootStyle.setProperty('--stbc-scrollbar-thumb-hover', isLightPanel ? 'rgba(0, 0, 0, 0.38)' : 'rgba(255, 255, 255, 0.38)');

                try {
                    stDoc.dispatchEvent(new CustomEvent('stbc:theme-vars-updated', {
                        detail: { isLight: isLightPanel, uiMode },
                    }));
                } catch (e) {}
            }
        }

        if (uiMode === 'day' || uiMode === 'night') {
            const nextSig = `${uiMode}|${isLightPanel ? '1' : '0'}`;
            if (nextSig !== lastAppliedUiVarsSig) {
                lastAppliedUiVarsSig = nextSig;
                try {
                    stDoc.dispatchEvent(new CustomEvent('stbc:theme-vars-updated', {
                        detail: { isLight: isLightPanel, uiMode },
                    }));
                } catch (e) {}
            }
        }

        // 同步刷新所有已渲染的工具箱外观模式按钮文字
        try {
            const label = getToolboxUiThemeLabel(uiMode);
            const btns = stDoc.querySelectorAll('.stbc-ui-mode-btn');
            for (let i = 0; i < btns.length; i++) {
                if (btns[i].textContent !== label) btns[i].textContent = label;
            }
        } catch (e) {}
    } catch (e) {}
}

export function refreshPluginUiThemeFromCurrentSt(forceRefresh = false) {
    if (forceRefresh) {
        invalidateNativeStColorsCache();
    }
    syncPluginUiThemeVars();
}
