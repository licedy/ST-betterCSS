import { getStDoc } from '../shared/env.js';
import { subscribeThemeChange } from '../shared/theme-hub.js';
import { registerStatusProvider } from '../shared/toolbox.js';
import { removeAllElementsById } from '../shared/utils.js';
import {
    CTM_BLOCK_ID,
    CTM_MODAL_OVERLAY_ID,
    CTM_STYLE_ID,
} from './constants.js';
import {
    forceResetSaveAsGuard,
    getCssTemplatesStatusSummary,
    getCustomCssEl,
    invalidateBakedCache,
    reapplyEnabled,
    refreshAllEnabled,
    setupSaveAsGuard,
    setupSaveGuard,
    teardownSaveGuards,
} from './engine.js';
import {
    cleanupCssTemplatesLegacy,
    exportCssTemplatesData,
    importCssTemplatesData,
    migrateCssTemplatesLegacy,
} from './storage.js';
import {
    addTemplateFromMemo,
    closeCtmModal,
    initCtmUiCallbacks,
    isCtmEditing,
    openCtmModal,
    renderCtmUi,
    resetCtmUiState,
} from './ui-manager.js';

let isInitialized = false;
let unsubThemeHub = null;
let customCssInputHandler = null;
let hookedTextarea = null;
let themeSwitchTimers = [];
let themeSwitchSeq = 0;

function clearThemeSwitchTimers() {
    themeSwitchTimers.forEach((t) => clearTimeout(t));
    themeSwitchTimers = [];
}

export function initCssTemplatesModule() {
    if (isInitialized) return;
    isInitialized = true;

    // 统一在美化工具箱浮窗内管理，清理酒馆原生设置面板下方的旧抽屉残留
    removeAllElementsById(getStDoc(), CTM_BLOCK_ID);
    initCtmUiCallbacks();

    const ta = getCustomCssEl();
    if (ta && !customCssInputHandler) {
        customCssInputHandler = () => {
            invalidateBakedCache();
        };
        ta.addEventListener('input', customCssInputHandler);
        hookedTextarea = ta;
    }

    reapplyEnabled();
    setupSaveGuard();
    setupSaveAsGuard();

    registerStatusProvider('css-templates', getCssTemplatesStatusSummary);

    // 订阅统一主题总控：绝不在 0ms 同步改写尚存旧主题代码的 #customCSS，等待酒馆换入新主题后再精准刷新模板
    if (typeof unsubThemeHub === 'function') unsubThemeHub();
    unsubThemeHub = subscribeThemeChange('css-templates', () => {
        clearThemeSwitchTimers();
        const mySeq = ++themeSwitchSeq;
        const taAtSwitch = getCustomCssEl();
        const cssBeforeSwitch = taAtSwitch ? String(taAtSwitch.value || '') : '';
        let sawThemeCssSwap = false;

        const run = (isEarlyCheck) => {
            if (!isInitialized || mySeq !== themeSwitchSeq) return;
            const curTa = getCustomCssEl();
            const curCss = curTa ? String(curTa.value || '') : '';
            if (curCss !== cssBeforeSwitch) {
                sawThemeCssSwap = true;
            }
            // 首次检查时若酒馆尚未把新主题 CSS 写入 #customCSS，跳过改写以防把旧主题 CSS 误写回新主题
            if (isEarlyCheck && !sawThemeCssSwap && cssBeforeSwitch.trim() !== '') {
                return;
            }
            invalidateBakedCache();
            refreshAllEnabled();
            if (!isCtmEditing()) renderCtmUi();
        };

        [220, 560, 1150].forEach((delay, idx) => {
            const tid = setTimeout(() => run(idx === 0), delay);
            themeSwitchTimers.push(tid);
        });
    });
}

export function openCssTemplatesModal() {
    if (!isInitialized) {
        initCssTemplatesModule();
    }
    openCtmModal();
}

export function hideCssTemplatesModal() {
    closeCtmModal();
}

export function teardownCssTemplatesModule() {
    if (!isInitialized) return;
    isInitialized = false;
    themeSwitchSeq++;
    clearThemeSwitchTimers();

    if (typeof unsubThemeHub === 'function') {
        unsubThemeHub();
        unsubThemeHub = null;
    }
    if (hookedTextarea && customCssInputHandler) {
        try { hookedTextarea.removeEventListener('input', customCssInputHandler); } catch (e) {}
    }
    hookedTextarea = null;
    customCssInputHandler = null;

    teardownSaveGuards();
    closeCtmModal();

    const stDoc = getStDoc();
    removeAllElementsById(stDoc, CTM_MODAL_OVERLAY_ID);
    removeAllElementsById(stDoc, CTM_BLOCK_ID);
    removeAllElementsById(stDoc, CTM_STYLE_ID);
    resetCtmUiState();
}

export function importCssTemplatesAndRefresh(storeData) {
    const ok = importCssTemplatesData(storeData);
    if (ok && isInitialized) {
        invalidateBakedCache();
        refreshAllEnabled();
        if (!isCtmEditing()) renderCtmUi();
    }
    return ok;
}

export {
    addTemplateFromMemo,
    cleanupCssTemplatesLegacy,
    exportCssTemplatesData,
    forceResetSaveAsGuard,
    getCssTemplatesStatusSummary,
    migrateCssTemplatesLegacy,
    setupSaveAsGuard,
};
