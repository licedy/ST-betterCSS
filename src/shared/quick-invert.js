// 全局「快捷反色」独立覆盖开关（不保存为任何美化配方或主题预设，切换任意美化时持续跟随开关态）
import { getStDoc, getStWin, notify } from './env.js';

const QUICK_INVERT_STORAGE_KEY = 'stBetterCss_QuickInvert_v1';
const QUICK_INVERT_STYLE_ID = 'stbc-quick-invert-style';
const QUICK_INVERT_CLASS = 'stbc-quick-invert';

let quickInvertEnabled = false;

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

function buildQuickInvertStyleText() {
    return `
html.${QUICK_INVERT_CLASS} {
  filter: invert(1) hue-rotate(180deg) !important;
}
html.${QUICK_INVERT_CLASS} img,
html.${QUICK_INVERT_CLASS} video,
html.${QUICK_INVERT_CLASS} canvas,
html.${QUICK_INVERT_CLASS} iframe,
html.${QUICK_INVERT_CLASS} .bgm-sv-board,
html.${QUICK_INVERT_CLASS} .bgm-track-hue,
html.${QUICK_INVERT_CLASS} .bgm-swatch-fill,
html.${QUICK_INVERT_CLASS} .bgm-sp-swatch,
html.${QUICK_INVERT_CLASS} .bgm-sp-extracted-dot,
html.${QUICK_INVERT_CLASS} .bgm-preset-dot {
  filter: invert(1) hue-rotate(180deg) !important;
}
`;
}

function ensureQuickInvertStyleEl(stDoc) {
    let el = stDoc.getElementById(QUICK_INVERT_STYLE_ID);
    if (!el) {
        el = stDoc.createElement('style');
        el.id = QUICK_INVERT_STYLE_ID;
        (stDoc.head || stDoc.documentElement).appendChild(el);
    }
    const css = buildQuickInvertStyleText();
    if (el.textContent !== css) {
        el.textContent = css;
    }
    return el;
}

export function isQuickInvertEnabled() {
    return quickInvertEnabled;
}

export function syncQuickInvertIcons() {
    const stDoc = getStDoc();
    if (!stDoc) return;
    try {
        const active = quickInvertEnabled;
        const tip = active
            ? '快捷反色已开启（点击关闭，不改动美化配方）'
            : '点击开启全局快捷反色（日间/夜间速切，不保存为配方）';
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
    if (!stDoc || !stDoc.documentElement) return quickInvertEnabled;

    if (quickInvertEnabled) {
        ensureQuickInvertStyleEl(stDoc);
        stDoc.documentElement.classList.add(QUICK_INVERT_CLASS);
    } else {
        stDoc.documentElement.classList.remove(QUICK_INVERT_CLASS);
        const el = stDoc.getElementById(QUICK_INVERT_STYLE_ID);
        if (el && el.parentNode) el.parentNode.removeChild(el);
    }

    syncQuickInvertIcons();
    return quickInvertEnabled;
}

export function toggleQuickInvert(silent = false) {
    const next = !quickInvertEnabled;
    writeSavedQuickInvert(next);
    applyQuickInvertState(next);
    if (!silent) {
        notify('info', next ? '已开启全局快捷反色（切美化自动保持）' : '已关闭全局快捷反色');
    }
    return next;
}

export function initQuickInvert() {
    const saved = readSavedQuickInvert();
    applyQuickInvertState(saved);
}

export function teardownQuickInvert() {
    const stDoc = getStDoc();
    if (stDoc && stDoc.documentElement) {
        stDoc.documentElement.classList.remove(QUICK_INVERT_CLASS);
        const el = stDoc.getElementById(QUICK_INVERT_STYLE_ID);
        if (el && el.parentNode) el.parentNode.removeChild(el);
    }
    quickInvertEnabled = false;
}
