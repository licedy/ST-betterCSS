import { getStDoc, getStWin } from '../shared/env.js';
import { subscribeThemeChange } from '../shared/theme-hub.js';
import { onToolboxEvent, registerStatusProvider } from '../shared/toolbox.js';
import { removeAllElementsById } from '../shared/utils.js';
import {
    FM_LEGACY_MENU_BTN_ID,
    FM_MODAL_ID,
    FM_STYLE_ID,
    FM_TYPO_STYLE_ID,
} from './constants.js';
import { fmState, resetFmRuntimeFlags } from './state.js';
import {
    buildFontManagerBackupPayload,
    cleanupFontManagerLegacy,
    loadAllSettingsFromStorage,
    loadLocalFontsFromIndexedDB,
    migrateFontManagerLegacy,
    mountOnlineImportUrls,
    processImportedBackupData,
    purgeObsoleteFontManagerCaches,
    revokeAllMountedBlobUrls,
    snapshotLocalDeviceFontState,
} from './storage.js';
import {
    applyAllTypographyAndFonts,
    getFontManagerStatusSummary,
    handleThemeChangeCheck,
} from './typography.js';
import {
    closeFontManagerModal,
    isFontManagerModalOpen,
    openFontManagerModal,
    renderFontManagerModalContent,
} from './ui-modal.js';
import { injectFontManagerUiStyles } from './ui-styles.js';

export async function initFontManagerModule() {
    if (fmState.isInitialized) return;
    fmState.isInitialized = true;

    const stWin = getStWin();
    const stDoc = getStDoc();

    // 清理旧版独立字体脚本可能遗留的扩展菜单按钮，交由美化工具箱总入口统一管理
    removeAllElementsById(stDoc, FM_LEGACY_MENU_BTN_ID);

    loadAllSettingsFromStorage();
    injectFontManagerUiStyles();
    mountOnlineImportUrls();
    await loadLocalFontsFromIndexedDB();
    handleThemeChangeCheck(true);

    registerStatusProvider('font-manager', getFontManagerStatusSummary);

    // 订阅统一主题总控（零重复轮询）
    if (typeof fmState.unsubThemeHub === 'function') fmState.unsubThemeHub();
    fmState.unsubThemeHub = subscribeThemeChange('font-manager', () => {
        handleThemeChangeCheck(false, () => {
            if (isFontManagerModalOpen()) renderFontManagerModalContent();
        });
    });

    // 当 CSS 编辑器或模板管理器更新自定义 CSS 时，确保字体与段首缩进样式始终保持最高优先级
    if (typeof fmState.unsubCssUpdated === 'function') fmState.unsubCssUpdated();
    fmState.unsubCssUpdated = onToolboxEvent('css-updated', () => {
        applyAllTypographyAndFonts();
    });

    stWin.openFontManagerPro = openFontManagerModal;
    window.openFontManagerPro = openFontManagerModal;
}

export async function openFontManager() {
    if (!fmState.isInitialized) {
        await initFontManagerModule();
    }
    openFontManagerModal();
}

export function hideFontManager() {
    closeFontManagerModal();
}

export function teardownFontManagerModule() {
    if (!fmState.isInitialized) return;
    fmState.isInitialized = false;

    const stDoc = getStDoc();
    if (typeof fmState.unsubThemeHub === 'function') {
        fmState.unsubThemeHub();
        fmState.unsubThemeHub = null;
    }
    if (typeof fmState.unsubCssUpdated === 'function') {
        fmState.unsubCssUpdated();
        fmState.unsubCssUpdated = null;
    }

    closeFontManagerModal();
    removeAllElementsById(stDoc, FM_MODAL_ID);
    removeAllElementsById(stDoc, FM_STYLE_ID);
    removeAllElementsById(stDoc, FM_TYPO_STYLE_ID);
    removeAllElementsById(stDoc, 'fm-pro-online-imports-style');

    try {
        stDoc.querySelectorAll('style[data-fm-local-font]').forEach((el) => {
            if (el && el.parentNode) el.parentNode.removeChild(el);
        });
    } catch (e) {}

    revokeAllMountedBlobUrls();
    resetFmRuntimeFlags();
}

export async function exportFontManagerData(includeLocalFonts = true) {
    if (!fmState.isInitialized) {
        loadAllSettingsFromStorage();
    }
    return buildFontManagerBackupPayload(includeLocalFonts);
}

export async function importFontManagerData(data) {
    if (!data) return false;
    if (!fmState.isInitialized) {
        loadAllSettingsFromStorage();
    }
    return processImportedBackupData(
        data,
        () => {
            applyAllTypographyAndFonts();
            if (isFontManagerModalOpen()) renderFontManagerModalContent();
        },
        true
    );
}

export {
    cleanupFontManagerLegacy,
    getFontManagerStatusSummary,
    migrateFontManagerLegacy,
    purgeObsoleteFontManagerCaches,
    snapshotLocalDeviceFontState,
};
