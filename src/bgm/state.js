import { getCustomCssTextarea, getStDoc, getStWin } from '../shared/env.js';
import { emitToolboxEvent } from '../shared/toolbox.js';
import { normalizeThemeKey, removeAllElementsById, upsertSingleStyleTag } from '../shared/utils.js';
import { INJECT_COLOR_STYLE_ID, INJECT_IMAGE_STYLE_ID, ST_COLOR_CONFIG } from './constants.js';
import { syncPluginUiThemeVars } from './color-utils.js';
import { buildTargetedImageOverrideCss, getCurrentThemeName } from './css-engine.js';
import { BGMData, getIsNukingDB } from './storage.js';

export const bgmRuntime = {
    instanceToken: '',
    isTornDown: false,
    workingState: null,
    activeObjectUrls: [],
    activePopupRefreshCallback: null,
    activePopupBgSyncCallback: null,
    activePopupCloseCallback: null,
    lastOpenedColorKey: null,
    lastActiveThemeName: '',
    currentSwitchSeq: 0,
    activeThemeSwitchTimers: [],
    cssWatchDebounceTimer: null,
    initTimers: [],
    unsubThemeHub: null,
    unsubCssUpdated: null,
};

export function getBgmStatusSummary() {
    const ws = bgmRuntime.workingState;
    if (!ws) return '方案:默认';
    if (ws.basePresetName) return `方案:${ws.basePresetName}`;
    const cCount = Object.keys(ws.colors || {}).length;
    const iCount = Object.keys(ws.images || {}).length;
    if (cCount > 0 || iCount > 0 || ws.avatarOverride) {
        const avTag = ws.avatarOverride === 'hide' ? '·藏头' : (ws.avatarOverride === 'show' ? '·显头' : '');
        return `临时(图${iCount}·色${cCount}${avTag})`;
    }
    return '方案:默认';
}

export function isCurrentInstanceActive() {
    const stWin = getStWin();
    return !!bgmRuntime.instanceToken && stWin.__BGM_ACTIVE_INSTANCE_TOKEN === bgmRuntime.instanceToken;
}

export function revokeListUrls(urlList) {
    (urlList || []).forEach((url) => {
        try { URL.revokeObjectURL(url); } catch (e) {}
    });
}

export function createEmptyWorkingState(themeNameRaw) {
    return {
        themeName: normalizeThemeKey(themeNameRaw || getCurrentThemeName()),
        basePresetId: '',
        basePresetName: '',
        isDirty: false,
        colors: {},
        colorCoords: {},
        images: {},
        linkedBg: '',
        avatarOverride: '',
        bgYieldedToNative: false,
    };
}

export function clearPendingThemeSwitchTimers() {
    bgmRuntime.activeThemeSwitchTimers.forEach((t) => clearTimeout(t));
    bgmRuntime.activeThemeSwitchTimers = [];
}

export async function loadSavedActiveStateForTheme(themeNameRaw) {
    const themeKey = normalizeThemeKey(themeNameRaw || getCurrentThemeName());
    if (!themeKey || getIsNukingDB()) return createEmptyWorkingState(themeKey);

    const pointer = await BGMData.loadPointerForTheme(themeKey);
    if (pointer.isReset || !pointer.activePresetId) {
        return createEmptyWorkingState(themeKey);
    }

    const presetsMeta = await BGMData.loadPresetsMeta(themeKey);
    const matched = presetsMeta.find((p) => p.id === pointer.activePresetId);
    if (!matched) {
        return createEmptyWorkingState(themeKey);
    }

    const lazyImages = await BGMData.loadPresetImagesById(matched.id, matched.imagePaths);
    return {
        themeName: themeKey,
        basePresetId: matched.id,
        basePresetName: matched.name,
        isDirty: false,
        colors: Object.assign({}, matched.colors || {}),
        colorCoords: Object.assign({}, matched.colorCoords || {}),
        images: Object.assign({}, lazyImages || {}),
        linkedBg: matched.linkedBg || '',
        avatarOverride: matched.avatarOverride === 'hide' || matched.avatarOverride === 'show' ? matched.avatarOverride : '',
        bgYieldedToNative: false,
    };
}

export function removeAllScriptOverlayStyles() {
    const stDoc = getStDoc();
    removeAllElementsById(stDoc, INJECT_IMAGE_STYLE_ID);
    removeAllElementsById(stDoc, INJECT_COLOR_STYLE_ID);
    revokeListUrls(bgmRuntime.activeObjectUrls);
    bgmRuntime.activeObjectUrls = [];
    syncPluginUiThemeVars({});
}

// 轨道 1：纯 <style id="native-bgm-color-overrides">（颜色变量 + 关联背景 #bg1 + 方案级隐藏/显示头像覆盖）
export function applyWorkingColorStyleOnly() {
    if (getIsNukingDB() || !isCurrentInstanceActive()) return;
    const stDoc = getStDoc();
    const ws = bgmRuntime.workingState || createEmptyWorkingState(getCurrentThemeName());
    const colors = ws.colors || {};
    const linkedBg = ws.linkedBg || '';
    const avatarOverride = ws.avatarOverride === 'hide' || ws.avatarOverride === 'show' ? ws.avatarOverride : '';
    const themeKey = ws.themeName || getCurrentThemeName();

    let cssRules = '';
    let hasColorChanges = false;
    ST_COLOR_CONFIG.forEach((item) => {
        if (colors[item.key]) {
            hasColorChanges = true;
            const val = String(colors[item.key]).trim();
            cssRules += `    ${item.cssVar}: ${val} !important;\n`;
        }
    });

    let bgCssBlock = '';
    if (linkedBg && !ws.bgYieldedToNative) {
        const encodedBg = encodeURIComponent(linkedBg).replace(/%2F/g, '/');
        bgCssBlock = `\n#bg1 {\n    background-image: url("backgrounds/${encodedBg}") !important;\n}\n`;
    }

    // 仅作用于当前配色/换图方案的聊天头像覆盖，绝不修改酒馆原生 power_user.avatar_style 或美化主题文件
    let avatarCssBlock = '';
    if (avatarOverride === 'hide') {
        avatarCssBlock = `\n/* Preset-Only Avatar Override: hide */\n#chat .mes .mesAvatarWrapper,\n#chat .mes > .avatar,\n#chat .mes .mes_avatar {\n    display: none !important;\n}\n`;
    } else if (avatarOverride === 'show') {
        avatarCssBlock = `\n/* Preset-Only Avatar Override: show */\n#chat .mes .mesAvatarWrapper {\n    display: flex !important;\n}\n#chat .mes .mesAvatarWrapper .avatar {\n    display: block !important;\n}\n`;
    }

    if (hasColorChanges || bgCssBlock || avatarCssBlock) {
        const fullColorCss = (hasColorChanges ? `html:root, html, body {\n${cssRules}}` : '') + bgCssBlock + avatarCssBlock;
        upsertSingleStyleTag(stDoc, INJECT_COLOR_STYLE_ID, fullColorCss, themeKey);
    } else {
        removeAllElementsById(stDoc, INJECT_COLOR_STYLE_ID);
    }

    syncPluginUiThemeVars(colors);
    emitToolboxEvent('status-changed', { source: 'bgm' });
}

// 用户在酒馆原生背景面板点击切换背景图时：立即让出 #bg1 实时预览，仅记入内存临时态
export function handleNativeBackgroundPicked(pickedBgRaw) {
    if (!isCurrentInstanceActive() || getIsNukingDB()) return;
    if (!bgmRuntime.workingState) {
        bgmRuntime.workingState = createEmptyWorkingState(getCurrentThemeName());
    }
    const cleanBg = String(pickedBgRaw || '').trim();
    bgmRuntime.workingState.bgYieldedToNative = true;
    bgmRuntime.workingState.linkedBg = cleanBg;
    bgmRuntime.workingState.isDirty = !!(
        bgmRuntime.workingState.basePresetId ||
        Object.keys(bgmRuntime.workingState.colors || {}).length > 0 ||
        Object.keys(bgmRuntime.workingState.images || {}).length > 0 ||
        bgmRuntime.workingState.avatarOverride
    );
    applyWorkingColorStyleOnly();
    if (typeof bgmRuntime.activePopupBgSyncCallback === 'function') {
        bgmRuntime.activePopupBgSyncCallback(cleanBg);
    }
}

// 轨道 2：纯 <style id="native-bgm-injected-overrides">（精准属性级换图抽取）
export function applyWorkingImageStyleOnly() {
    if (getIsNukingDB() || !isCurrentInstanceActive()) return;
    const stDoc = getStDoc();
    const ws = bgmRuntime.workingState || createEmptyWorkingState(getCurrentThemeName());
    const imageOverrides = ws.images || {};
    const themeKey = ws.themeName || getCurrentThemeName();
    const overrideKeys = Object.keys(imageOverrides);

    const prevUrlsToRevoke = bgmRuntime.activeObjectUrls;
    const nextObjectUrls = [];

    if (overrideKeys.length === 0) {
        bgmRuntime.activeObjectUrls = [];
        removeAllElementsById(stDoc, INJECT_IMAGE_STYLE_ID);
        setTimeout(() => revokeListUrls(prevUrlsToRevoke), 80);
        return;
    }

    const $ta = getCustomCssTextarea();
    const originalCss = $ta.length > 0 ? String($ta.val() || '') : '';
    if (!originalCss) {
        bgmRuntime.activeObjectUrls = [];
        removeAllElementsById(stDoc, INJECT_IMAGE_STYLE_ID);
        setTimeout(() => revokeListUrls(prevUrlsToRevoke), 80);
        return;
    }

    const urlReplacementMap = new Map();
    overrideKeys.forEach((oldUrl) => {
        if (!originalCss.includes(oldUrl)) return;
        const fileData = imageOverrides[oldUrl];
        let injectUrl = '';
        if (fileData instanceof Blob) {
            injectUrl = URL.createObjectURL(fileData);
            nextObjectUrls.push(injectUrl);
        } else if (typeof fileData === 'string' && fileData.trim()) {
            injectUrl = fileData.trim();
        }
        if (injectUrl) {
            urlReplacementMap.set(oldUrl, injectUrl);
        }
    });

    bgmRuntime.activeObjectUrls = nextObjectUrls;

    if (urlReplacementMap.size > 0) {
        const targetedCss = buildTargetedImageOverrideCss(originalCss, urlReplacementMap);
        if (targetedCss) {
            const finalImgCss = `/* ST-betterCSS BGM - Targeted Image Overrides [${themeKey}] */\n${targetedCss}`;
            upsertSingleStyleTag(stDoc, INJECT_IMAGE_STYLE_ID, finalImgCss, themeKey);
            const colorStyleEl = stDoc.getElementById(INJECT_COLOR_STYLE_ID);
            const mountTarget = stDoc.body || stDoc.head || stDoc.documentElement;
            if (colorStyleEl && mountTarget) {
                mountTarget.appendChild(colorStyleEl);
            }
        } else {
            removeAllElementsById(stDoc, INJECT_IMAGE_STYLE_ID);
        }
    } else {
        removeAllElementsById(stDoc, INJECT_IMAGE_STYLE_ID);
    }

    setTimeout(() => revokeListUrls(prevUrlsToRevoke), 80);
}

export function applyWorkingStateStylesSync() {
    applyWorkingColorStyleOnly();
    applyWorkingImageStyleOnly();
}

export async function handleThemeSwitchLifecycle(newThemeRaw) {
    if (getIsNukingDB() || !isCurrentInstanceActive()) return;
    const nextTheme = normalizeThemeKey(newThemeRaw || getCurrentThemeName());
    if (!nextTheme) return;

    clearPendingThemeSwitchTimers();
    const mySeq = ++bgmRuntime.currentSwitchSeq;
    bgmRuntime.lastActiveThemeName = nextTheme;

    removeAllScriptOverlayStyles();

    const loadedState = await loadSavedActiveStateForTheme(nextTheme);
    if (mySeq !== bgmRuntime.currentSwitchSeq || !isCurrentInstanceActive()) return;

    bgmRuntime.workingState = loadedState;
    applyWorkingStateStylesSync();

    [120, 380, 750].forEach((delay) => {
        const tid = setTimeout(() => {
            if (mySeq !== bgmRuntime.currentSwitchSeq || !isCurrentInstanceActive()) return;
            if (!bgmRuntime.workingState || bgmRuntime.workingState.themeName !== nextTheme) return;
            if (Object.keys(bgmRuntime.workingState.images || {}).length > 0) {
                applyWorkingImageStyleOnly();
            }
            syncPluginUiThemeVars(bgmRuntime.workingState.colors || {});
        }, delay);
        bgmRuntime.activeThemeSwitchTimers.push(tid);
    });

    if (typeof bgmRuntime.activePopupRefreshCallback === 'function') {
        bgmRuntime.activePopupRefreshCallback(nextTheme);
    }
}
