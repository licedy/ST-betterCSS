// 悬浮窗收纳边栏模块主入口（独立工具模块，不耦合进美化四合一面板）
import { getStDoc, getStWin } from '../shared/env.js';
import { syncPluginUiThemeVars } from '../shared/theme-sync.js';
import {
    cleanupFloatingDockLegacy,
    detectDockProfileKey,
    dockRuntime,
    exportFloatingDockData,
    importFloatingDockData,
    loadDockConfig,
    migrateFloatingDockLegacy,
    saveDockConfig,
} from './storage.js';
import { injectFloatingDockStyles, removeFloatingDockStyles } from './styles.js';
import { reconcileCapturedElements, restoreAllCapturedElements } from './scanner.js';
import {
    removeFloatingDockElement,
    renderFloatingDock,
    setOpenManagerCallback,
} from './dock-ui.js';
import {
    DOCK_MANAGER_OVERLAY_ID,
    hideFloatingDockManager,
    openFloatingDockManager,
    renderManagerModal,
    syncManagerEditingProfileToCurrentDevice,
} from './manager-modal.js';
import { stopFloatingPicker } from './picker.js';

function scheduleReconcile(delayMs = 240) {
    if (!dockRuntime.initialized) return;
    if (dockRuntime.reconcileTimer) clearTimeout(dockRuntime.reconcileTimer);
    dockRuntime.reconcileTimer = setTimeout(() => {
        dockRuntime.reconcileTimer = null;
        if (!dockRuntime.initialized) return;
        const changed = reconcileCapturedElements();
        if (changed) {
            saveDockConfig();
            renderFloatingDock();
            const stDoc = getStDoc();
            if (stDoc.getElementById(DOCK_MANAGER_OVERLAY_ID)) {
                renderManagerModal();
            }
        }
    }, delayMs);
}

export function initFloatingDockModule() {
    if (dockRuntime.initialized) {
        reconcileCapturedElements();
        renderFloatingDock();
        return;
    }

    const stDoc = getStDoc();
    const stWin = getStWin();

    dockRuntime.initialized = true;
    loadDockConfig();
    syncPluginUiThemeVars();
    injectFloatingDockStyles();
    setOpenManagerCallback(() => openFloatingDockManager('items'));

    reconcileCapturedElements();
    renderFloatingDock();

    // 分阶段兜底扫描：兼容启动较慢的第三方悬浮球插件
    dockRuntime.syncTimers.forEach((t) => clearTimeout(t));
    dockRuntime.syncTimers = [450, 1600, 4000, 8000].map((ms) => setTimeout(() => {
        if (!dockRuntime.initialized) return;
        const changed = reconcileCapturedElements();
        if (changed) {
            saveDockConfig();
            renderFloatingDock();
        }
    }, ms));

    // 仅监听 body 直接子节点的增删（绝不使用 subtree: true），零性能开销
    if (stDoc.body && typeof MutationObserver !== 'undefined') {
        if (dockRuntime.bodyObserver) {
            try { dockRuntime.bodyObserver.disconnect(); } catch (e) {}
        }
        dockRuntime.bodyObserver = new MutationObserver(() => {
            if (!dockRuntime.initialized) return;
            if ((dockRuntime.config.items || []).length === 0) return;
            scheduleReconcile(280);
        });
        dockRuntime.bodyObserver.observe(stDoc.body, { childList: true });
    }

    dockRuntime.themeListener = () => {
        if (!dockRuntime.initialized) return;
        renderFloatingDock();
    };
    stDoc.addEventListener('stbc:theme-vars-updated', dockRuntime.themeListener);

    dockRuntime.resizeListener = () => {
        if (!dockRuntime.initialized) return;
        const prevProfile = dockRuntime.lastProfileKey;
        const nextProfile = detectDockProfileKey();
        renderFloatingDock();
        if (prevProfile !== nextProfile && stDoc.getElementById(DOCK_MANAGER_OVERLAY_ID)) {
            syncManagerEditingProfileToCurrentDevice();
            renderManagerModal();
        }
    };
    stWin.addEventListener('resize', dockRuntime.resizeListener, { passive: true });
}

export function teardownFloatingDockModule() {
    const stDoc = getStDoc();
    const stWin = getStWin();

    dockRuntime.initialized = false;
    stopFloatingPicker();
    hideFloatingDockManager();

    dockRuntime.syncTimers.forEach((t) => clearTimeout(t));
    dockRuntime.syncTimers = [];
    if (dockRuntime.reconcileTimer) {
        clearTimeout(dockRuntime.reconcileTimer);
        dockRuntime.reconcileTimer = null;
    }

    if (dockRuntime.bodyObserver) {
        try { dockRuntime.bodyObserver.disconnect(); } catch (e) {}
        dockRuntime.bodyObserver = null;
    }

    if (dockRuntime.themeListener) {
        try { stDoc.removeEventListener('stbc:theme-vars-updated', dockRuntime.themeListener); } catch (e) {}
        dockRuntime.themeListener = null;
    }

    if (dockRuntime.resizeListener) {
        try { stWin.removeEventListener('resize', dockRuntime.resizeListener); } catch (e) {}
        dockRuntime.resizeListener = null;
    }

    restoreAllCapturedElements();
    removeFloatingDockElement();
    removeFloatingDockStyles();
}

export function importFloatingDockAndRefresh(parsed) {
    const ok = importFloatingDockData(parsed);
    if (ok && dockRuntime.initialized) {
        reconcileCapturedElements();
        renderFloatingDock();
        const stDoc = getStDoc();
        if (stDoc.getElementById(DOCK_MANAGER_OVERLAY_ID)) {
            renderManagerModal();
        }
    }
    return ok;
}

export {
    cleanupFloatingDockLegacy,
    exportFloatingDockData,
    hideFloatingDockManager,
    migrateFloatingDockLegacy,
    openFloatingDockManager,
};
