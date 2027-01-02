import { getCustomCssTextarea, getJq, getStDoc, getStWin } from '../shared/env.js';
import { subscribeThemeChange } from '../shared/theme-hub.js';
import { refreshPluginUiThemeFromCurrentSt } from '../shared/theme-sync.js';
import { onToolboxEvent } from '../shared/toolbox.js';
import { removeAllElementsById } from '../shared/utils.js';
import {
    BUTTON_ID,
    FLOATING_BALL_ID,
    OVERLAY_ID,
    PANEL_ID,
    PLAIN_EDITOR_BOX_ID,
    PLAIN_EDITOR_STYLE_ID,
    STYLE_ID,
} from './constants.js';
import { clearAiLivePreview, teardownAiAssistantRuntime } from './ai-ui.js';
import { scheduleBraceCheck, setCodeMirrorValueFast } from './codemirror.js';
import { editorState, hasActiveDomSelection, resetEditorRuntimeState } from './state.js';
import { cleanupCssEditorLegacy, exportCssEditorData, importCssEditorData, loadMemoData, loadSettings, migrateCssEditorLegacy } from './storage.js';
import { injectStylesAndLibraries } from './ui-styles.js';
import {
    bindEvents,
    createAndInjectUI,
    hideCssEditorPanel,
    openCssEditorPanel,
} from './ui-shell.js';
import { readAndRenderCSS } from './visual-colors.js';

let unsubTemplatesChanged = null;
let unsubThemeHub = null;
let themeSyncTimers = [];
let bootstrapPromise = null;

function clearThemeSyncTimers() {
    themeSyncTimers.forEach((t) => clearTimeout(t));
    themeSyncTimers = [];
}

function setEditorLiveWatchersActive(active) {
    const stDoc = getStDoc();
    if (!active) {
        if (editorState.syncPollTimer) {
            clearInterval(editorState.syncPollTimer);
            editorState.syncPollTimer = null;
        }
        if (editorState.hintsObserver) {
            try { editorState.hintsObserver.disconnect(); } catch (e) {}
        }
        return;
    }

    if (!editorState.isDomBootstrapped) return;

    if (!editorState.syncPollTimer) {
        editorState.syncPollTimer = setInterval(() => {
            if (!editorState.isInitialized || !editorState.isDomBootstrapped) return;
            syncEditorFromNativeTextarea(false);
        }, 2500);
    }

    if (editorState.hintsObserver && stDoc && stDoc.body) {
        try {
            editorState.hintsObserver.disconnect();
            editorState.hintsObserver.observe(stDoc.body, { childList: true });
        } catch (e) {}
    }
}

function syncEditorFromNativeTextarea(force = false, resetInitialBaseline = false) {
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$ || !editorState.isInitialized || !editorState.isDomBootstrapped) return;

    const $native = getCustomCssTextarea();
    if (!$native.length) return;
    const currentVal = String($native.val() || '');

    if (resetInitialBaseline) {
        editorState.initialSessionCss = currentVal;
    }

    const overlayEl = stDoc.getElementById(OVERLAY_ID);
    const isPanelActive = Boolean(overlayEl && overlayEl.classList.contains('vce-active'));

    if (!editorState.codeEditorInstance) {
        if (force) editorState.lastSyncedCss = currentVal;
        return;
    }

    // 面板关闭时切主题/改模板不立即重排隐藏的 CodeMirror，仅标记待同步，等真正打开时一次性载入
    if (!isPanelActive) {
        if (force && currentVal !== editorState.lastSyncedCss) {
            editorState.codeMirrorPendingSync = true;
            editorState.lastSyncedCss = currentVal;
        }
        return;
    }

    if (!force) {
        if (editorState.isPointerSelecting || editorState.rangeSelect.active || hasActiveDomSelection()) return;
        if (Date.now() - editorState.lastScrollTime < 900) return;
        if (Date.now() - editorState.lastEditTime < 2000) return;
        if (editorState.codeEditorInstance.hasFocus() || editorState.codeEditorInstance.somethingSelected()) {
            return;
        }
    }

    // O(1) 零拷贝快路径：绝大多数轮询周期内容完全相同，直接返回
    if (currentVal === editorState.lastSyncedCss && !editorState.codeMirrorPendingSync) return;

    const normalize = (s) => s.replace(/\r\n/g, '\n');
    if (!editorState.codeMirrorPendingSync && normalize(currentVal) === normalize(editorState.lastSyncedCss)) return;

    editorState.lastSyncedCss = currentVal;
    editorState.codeMirrorPendingSync = false;

    const cmVal = editorState.codeEditorInstance.getValue();
    if (cmVal !== currentVal && normalize(cmVal) !== normalize(currentVal)) {
        const cursor = editorState.codeEditorInstance.getCursor();
        setCodeMirrorValueFast(editorState.codeEditorInstance, currentVal, { preserveScroll: true });
        editorState.codeEditorInstance.getDoc().setCursor(cursor, { scroll: false });
        scheduleBraceCheck(editorState.codeEditorInstance, 450);

        if ($('#page-visual', stDoc).hasClass('active')) {
            readAndRenderCSS();
        }
    }
}

export async function initCssEditorModule() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    if (editorState.isInitialized) return;

    // 启动阶段仅做毫秒级接管标记与旧按钮清理，不联网下载 CodeMirror、不构建 DOM、不开后台轮询
    stWin.__quickCssEditorInited = true;
    removeAllElementsById(stDoc, BUTTON_ID);
    resetEditorRuntimeState();
    editorState.isInitialized = true;
    editorState.onPanelActiveChange = setEditorLiveWatchersActive;
}

async function ensureCssEditorDomBootstrapped() {
    if (editorState.isDomBootstrapped) return true;
    if (bootstrapPromise) return bootstrapPromise;

    bootstrapPromise = (async () => {
        const stWin = getStWin();
        const stDoc = getStDoc();
        const $ = getJq();
        if (!$) return false;

        if (!editorState.isInitialized) {
            await initCssEditorModule();
        }

        refreshPluginUiThemeFromCurrentSt();

        const ok = await injectStylesAndLibraries();
        if (!ok) {
            return false;
        }

        loadSettings();
        loadMemoData();

        editorState.initialSessionCss = String(getCustomCssTextarea().val() || '');
        editorState.lastSyncedCss = editorState.initialSessionCss;
        editorState.onPanelActiveChange = setEditorLiveWatchersActive;

        createAndInjectUI();
        bindEvents();
        $(`#${OVERLAY_ID}`, stDoc).removeClass('vce-active');
        editorState.isDomBootstrapped = true;

        if (typeof unsubTemplatesChanged === 'function') unsubTemplatesChanged();
        unsubTemplatesChanged = onToolboxEvent('templates-changed', () => {
            syncEditorFromNativeTextarea(true);
        });

        // 订阅统一主题切换：立刻退出 AI 预览、取消挂起的旧缓存回写，并从新主题同步代码（防止旧主题 CSS 串入新主题）
        if (typeof unsubThemeHub === 'function') unsubThemeHub();
        unsubThemeHub = subscribeThemeChange('css-editor', () => {
            if (!editorState.isInitialized || !editorState.isDomBootstrapped) return;
            clearTimeout(editorState.syncTimeout);
            editorState.syncTimeout = null;
            clearTimeout(editorState.visualCmSyncTimer);
            editorState.visualCmSyncTimer = null;
            editorState.codeMirrorDirtyFromVisual = false;
            clearAiLivePreview();

            clearThemeSyncTimers();
            [180, 520, 1150].forEach((delay) => {
                const tid = setTimeout(() => {
                    if (!editorState.isInitialized || !editorState.isDomBootstrapped) return;
                    syncEditorFromNativeTextarea(true, true);
                }, delay);
                themeSyncTimers.push(tid);
            });
        });

        stWin.__quickCssEditorInited = true;
        return true;
    })().finally(() => {
        bootstrapPromise = null;
    });

    return bootstrapPromise;
}

export function teardownCssEditorModule() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();

    bootstrapPromise = null;
    setEditorLiveWatchersActive(false);
    teardownAiAssistantRuntime();
    clearThemeSyncTimers();
    clearTimeout(editorState.initTimer);
    clearTimeout(editorState.syncTimeout);
    clearTimeout(editorState.braceCheckTimer);
    clearTimeout(editorState.acTimer);
    clearTimeout(editorState.visualCmSyncTimer);
    editorState.visualRenderTaskId++;
    if (typeof unsubTemplatesChanged === 'function') {
        unsubTemplatesChanged();
        unsubTemplatesChanged = null;
    }
    if (typeof unsubThemeHub === 'function') {
        unsubThemeHub();
        unsubThemeHub = null;
    }
    if (editorState.hintsObserver) {
        try { editorState.hintsObserver.disconnect(); } catch (e) {}
        editorState.hintsObserver = null;
    }

    editorState.cleanupFns.forEach((fn) => {
        try { fn(); } catch (e) {}
    });
    editorState.cleanupFns = [];

    if ($) {
        $('body', stDoc).off('.quickcss');
        $(stDoc).off('.quickcss .quickcssHints .quickcssSearchDismiss .quickcssWand');
        $(stWin).off('.quickcss');
    }

    removeAllElementsById(stDoc, BUTTON_ID);
    removeAllElementsById(stDoc, OVERLAY_ID);
    removeAllElementsById(stDoc, FLOATING_BALL_ID);
    removeAllElementsById(stDoc, PLAIN_EDITOR_BOX_ID);
    removeAllElementsById(stDoc, PLAIN_EDITOR_STYLE_ID);
    removeAllElementsById(stDoc, STYLE_ID);

    resetEditorRuntimeState();
    stWin.__quickCssEditorInited = false;
}

export async function openCssEditor(options = {}) {
    const ready = await ensureCssEditorDomBootstrapped();
    if (!ready) return;
    openCssEditorPanel(options);
}

export { cleanupCssEditorLegacy, exportCssEditorData, hideCssEditorPanel, importCssEditorData, migrateCssEditorLegacy };
