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
    ensureAllLocalFontsMounted,
    loadAllSettingsFromStorage,
    loadLocalFontsFromIndexedDB,
    migrateFontManagerLegacy,
    mountOnlineImportUrls,
    processImportedBackupData,
    purgeObsoleteFontManagerCaches,
    reconcileServerSyncedLocalFontsIdle,
    revokeAllMountedBlobUrls,
    snapshotLocalDeviceFontState,
} from './storage.js';
import {
    applyAllTypographyAndFonts,
    getFontManagerStatusSummary,
    handleThemeChangeCheck,
} from './typography.js';

let fmUiMod = null;
let fmUiPromise = null;

async function ensureFmUiLoaded() {
    if (fmUiMod) return fmUiMod;
    if (!fmUiPromise) {
        fmUiPromise = import('./ui-modal.js')
            .then((mod) => {
                fmUiMod = mod;
                return mod;
            })
            .finally(() => {
                fmUiPromise = null;
            });
    }
    return fmUiPromise;
}

function scheduleIdleServerFontSync() {
    const stWin = getStWin();
    if (fmState.idleSyncTimer) {
        clearTimeout(fmState.idleSyncTimer);
        fmState.idleSyncTimer = null;
    }
    fmState.idleSyncTimer = setTimeout(() => {
        fmState.idleSyncTimer = null;
        if (!fmState.isInitialized) return;
        const run = async () => {
            if (!fmState.isInitialized) return;
            const changed = await reconcileServerSyncedLocalFontsIdle();
            if (changed && fmState.isInitialized) {
                applyAllTypographyAndFonts();
                if (fmUiMod && fmUiMod.isFontManagerModalOpen()) {
                    fmUiMod.renderFontManagerModalContent();
                }
            }
        };
        if (stWin && typeof stWin.requestIdleCallback === 'function') {
            stWin.requestIdleCallback(() => { run(); }, { timeout: 3000 });
        } else {
            run();
        }
    }, 2800);
}

export async function initFontManagerModule() {
    if (fmState.isInitialized) return;
    fmState.isInitialized = true;

    const stWin = getStWin();
    const stDoc = getStDoc();

    // 清理旧版独立字体脚本可能遗留的扩展菜单按钮，交由美化工具箱总入口统一管理
    removeAllElementsById(stDoc, FM_LEGACY_MENU_BTN_ID);

    loadAllSettingsFromStorage();
    mountOnlineImportUrls();
    await loadLocalFontsFromIndexedDB();
    handleThemeChangeCheck(true);

    registerStatusProvider('font-manager', getFontManagerStatusSummary);

    // 订阅统一主题总控（零重复轮询）
    if (typeof fmState.unsubThemeHub === 'function') fmState.unsubThemeHub();
    fmState.unsubThemeHub = subscribeThemeChange('font-manager', () => {
        handleThemeChangeCheck(false, () => {
            if (fmUiMod && fmUiMod.isFontManagerModalOpen()) {
                fmUiMod.renderFontManagerModalContent();
            }
        });
    });

    // 当 CSS 编辑器或模板管理器更新自定义 CSS 时，确保字体与段首缩进样式始终保持最高优先级
    if (typeof fmState.unsubCssUpdated === 'function') fmState.unsubCssUpdated();
    fmState.unsubCssUpdated = onToolboxEvent('css-updated', () => {
        applyAllTypographyAndFonts();
    });

    // 跨端本地字体补拉/补传延后至酒馆首屏空闲窗口执行，不阻塞首屏进入
    scheduleIdleServerFontSync();

    stWin.openFontManagerPro = openFontManager;
    window.openFontManagerPro = openFontManager;
}

export async function openFontManager() {
    if (!fmState.isInitialized) {
        await initFontManagerModule();
    }
    const ui = await ensureFmUiLoaded();
    ui.openFontManagerModal();

    // 打开面板后按需补齐剩余闲置本地字体的预览挂载，挂载完成后无感刷新一次列表预览
    if (!fmState.allLocalFontsMounted) {
        ensureAllLocalFontsMounted().then((mountedMore) => {
            if (mountedMore && fmUiMod && fmUiMod.isFontManagerModalOpen()) {
                fmUiMod.renderFontManagerModalContent();
            }
        });
    }
}

export function hideFontManager() {
    if (fmUiMod) {
        fmUiMod.closeFontManagerModal();
    }
}

export function teardownFontManagerModule() {
    if (!fmState.isInitialized) return;
    fmState.isInitialized = false;

    const stDoc = getStDoc();
    if (fmState.idleSyncTimer) {
        clearTimeout(fmState.idleSyncTimer);
        fmState.idleSyncTimer = null;
    }
    if (typeof fmState.unsubThemeHub === 'function') {
        fmState.unsubThemeHub();
        fmState.unsubThemeHub = null;
    }
    if (typeof fmState.unsubCssUpdated === 'function') {
        fmState.unsubCssUpdated();
        fmState.unsubCssUpdated = null;
    }

    if (fmUiMod) {
        fmUiMod.closeFontManagerModal();
    }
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
            if (fmUiMod && fmUiMod.isFontManagerModalOpen()) {
                fmUiMod.renderFontManagerModalContent();
            }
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
