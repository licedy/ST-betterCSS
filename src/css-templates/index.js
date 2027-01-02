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
    genTemplateId,
    importCssTemplatesData,
    loadTemplates,
    migrateCssTemplatesLegacy,
    notifyCtm,
    saveTemplates,
} from './storage.js';

let isInitialized = false;
let unsubThemeHub = null;
let customCssInputHandler = null;
let hookedTextarea = null;
let themeSwitchTimers = [];
let themeSwitchSeq = 0;
let ctmUiMod = null;
let ctmUiPromise = null;

async function ensureCtmUiLoaded() {
    if (ctmUiMod) return ctmUiMod;
    if (!ctmUiPromise) {
        ctmUiPromise = import('./ui-manager.js')
            .then((mod) => {
                ctmUiMod = mod;
                mod.initCtmUiCallbacks();
                return mod;
            })
            .finally(() => {
                ctmUiPromise = null;
            });
    }
    return ctmUiPromise;
}

function clearThemeSwitchTimers() {
    themeSwitchTimers.forEach((t) => clearTimeout(t));
    themeSwitchTimers = [];
}

export function initCssTemplatesModule() {
    if (isInitialized) return;
    isInitialized = true;

    // 统一在美化工具箱浮窗内管理，清理酒馆原生设置面板下方的旧抽屉残留
    removeAllElementsById(getStDoc(), CTM_BLOCK_ID);
    if (ctmUiMod) {
        ctmUiMod.initCtmUiCallbacks();
    }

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
            if (ctmUiMod && !ctmUiMod.isCtmEditing()) {
                ctmUiMod.renderCtmUi();
            }
        };

        [220, 560, 1150].forEach((delay, idx) => {
            const tid = setTimeout(() => run(idx === 0), delay);
            themeSwitchTimers.push(tid);
        });
    });
}

export async function openCssTemplatesModal() {
    if (!isInitialized) {
        initCssTemplatesModule();
    }
    const ui = await ensureCtmUiLoaded();
    ui.openCtmModal();
}

export function hideCssTemplatesModal() {
    if (ctmUiMod) {
        ctmUiMod.closeCtmModal();
    }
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
    if (ctmUiMod) {
        ctmUiMod.closeCtmModal();
    }

    const stDoc = getStDoc();
    removeAllElementsById(stDoc, CTM_MODAL_OVERLAY_ID);
    removeAllElementsById(stDoc, CTM_BLOCK_ID);
    removeAllElementsById(stDoc, CTM_STYLE_ID);
    if (ctmUiMod) {
        ctmUiMod.resetCtmUiState();
    }
}

export function addTemplateFromMemo({ name, css, group = '来自笔记' }) {
    const cleanCss = String(css || '').trim();
    if (!cleanCss) {
        notifyCtm('warning', '该笔记内容为空，无法存为 CSS 模板');
        return null;
    }
    const cleanName = String(name || '').trim() || '未命名笔记模板';
    const list = loadTemplates();
    const newTpl = {
        id: genTemplateId(),
        name: cleanName,
        css: cleanCss,
        enabled: false,
        themeBindings: [],
    };
    if (group && String(group).trim()) {
        newTpl.group = String(group).trim();
    }
    list.push(newTpl);
    saveTemplates(list);
    if (ctmUiMod && !ctmUiMod.isCtmEditing()) {
        ctmUiMod.renderCtmUi();
    }
    notifyCtm('success', `已将「${cleanName}」存为 CSS 模板（分组：${newTpl.group || '未分组'}）`);
    return newTpl;
}

export function importCssTemplatesAndRefresh(storeData) {
    const ok = importCssTemplatesData(storeData);
    if (ok && isInitialized) {
        invalidateBakedCache();
        refreshAllEnabled();
        if (ctmUiMod && !ctmUiMod.isCtmEditing()) {
            ctmUiMod.renderCtmUi();
        }
    }
    return ok;
}

export {
    cleanupCssTemplatesLegacy,
    exportCssTemplatesData,
    forceResetSaveAsGuard,
    getCssTemplatesStatusSummary,
    migrateCssTemplatesLegacy,
    setupSaveAsGuard,
};
