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

    // 订阅统一主题总控（取代独立的主题监听）
    if (typeof unsubThemeHub === 'function') unsubThemeHub();
    unsubThemeHub = subscribeThemeChange('css-templates', () => {
        const run = () => {
            if (!isInitialized) return;
            invalidateBakedCache();
            refreshAllEnabled();
            if (!isCtmEditing()) renderCtmUi();
        };
        run();
        setTimeout(run, 300);
        setTimeout(run, 1000);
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
