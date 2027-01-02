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
    FLOAT_DOCK_ID,
    removeFloatingDockElement,
    renderFloatingDock,
    setOpenManagerCallback,
} from './dock-ui.js';

const DOCK_MANAGER_OVERLAY_ID = 'stbc-dock-manager-overlay';

let dockManagerMod = null;
let dockManagerPromise = null;

async function ensureDockManagerLoaded() {
    if (dockManagerMod) return dockManagerMod;
    if (!dockManagerPromise) {
        dockManagerPromise = import('./manager-modal.js')
            .then((mod) => {
                dockManagerMod = mod;
                return mod;
            })
            .finally(() => {
                dockManagerPromise = null;
            });
    }
    return dockManagerPromise;
}

export async function openFloatingDockManager(initialTab = '') {
    const mod = await ensureDockManagerLoaded();
    return mod.openFloatingDockManager(initialTab);
}

export function hideFloatingDockManager() {
    if (dockManagerMod) {
        dockManagerMod.hideFloatingDockManager();
    }
}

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
            if (dockManagerMod && stDoc.getElementById(DOCK_MANAGER_OVERLAY_ID)) {
                dockManagerMod.renderManagerModal();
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

    // 边栏颜色全部走 CSS 变量自动响应，无需在主题变量更新时重建 SVG DOM
    dockRuntime.themeListener = null;

    let lastWinW = stWin.innerWidth || 0;
    let lastWinH = stWin.innerHeight || 0;

    dockRuntime.resizeListener = () => {
        if (!dockRuntime.initialized) return;
        if (dockRuntime.resizeRafId) return;
        const raf = stWin.requestAnimationFrame || window.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
        dockRuntime.resizeRafId = raf(() => {
            dockRuntime.resizeRafId = null;
            if (!dockRuntime.initialized) return;
            const winW = stWin.innerWidth || 0;
            const winH = stWin.innerHeight || 0;
            const prevProfile = dockRuntime.lastProfileKey;
            const nextProfile = detectDockProfileKey();

            // 移动端上下滑动地址栏伸缩仅轻微改变 innerHeight：若边栏未顶到屏幕上沿，CSS bottom 已原生固定，无需重绘
            if (prevProfile === nextProfile && winW === lastWinW) {
                const dockEl = stDoc.getElementById(FLOAT_DOCK_ID);
                const metrics = dockEl && dockEl.__stbcLastMetrics;
                if (
                    metrics &&
                    metrics.dockHeight < metrics.maxDockH &&
                    metrics.rawBottom + metrics.dockHeight + 12 <= Math.min(lastWinH, winH)
                ) {
                    lastWinH = winH;
                    return;
                }
            }

            lastWinW = winW;
            lastWinH = winH;
            renderFloatingDock();
            if (prevProfile !== nextProfile && dockManagerMod && stDoc.getElementById(DOCK_MANAGER_OVERLAY_ID)) {
                dockManagerMod.syncManagerEditingProfileToCurrentDevice();
                dockManagerMod.renderManagerModal();
            }
        });
    };
    stWin.addEventListener('resize', dockRuntime.resizeListener, { passive: true });
}

export function teardownFloatingDockModule() {
    const stDoc = getStDoc();
    const stWin = getStWin();

    dockRuntime.initialized = false;
    if (dockManagerMod) {
        dockManagerMod.stopFloatingPicker();
        dockManagerMod.hideFloatingDockManager();
    }

    if (dockRuntime.resizeRafId) {
        const caf = stWin.cancelAnimationFrame || window.cancelAnimationFrame || clearTimeout;
        try { caf(dockRuntime.resizeRafId); } catch (e) {}
        dockRuntime.resizeRafId = null;
    }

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
        if (dockManagerMod && stDoc.getElementById(DOCK_MANAGER_OVERLAY_ID)) {
            dockManagerMod.renderManagerModal();
        }
    }
    return ok;
}

export {
    cleanupFloatingDockLegacy,
    exportFloatingDockData,
    migrateFloatingDockLegacy,
};
