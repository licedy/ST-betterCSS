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
import { scheduleBraceCheck } from './codemirror.js';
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

function clearThemeSyncTimers() {
    themeSyncTimers.forEach((t) => clearTimeout(t));
    themeSyncTimers = [];
}

function syncEditorFromNativeTextarea(force = false, resetInitialBaseline = false) {
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$ || !editorState.isInitialized) return;

    const $native = getCustomCssTextarea();
    if (!$native.length) return;
    const currentVal = String($native.val() || '');

    if (resetInitialBaseline) {
        editorState.initialSessionCss = currentVal;
    }

    if (!editorState.codeEditorInstance) {
        if (force) editorState.lastSyncedCss = currentVal;
        return;
    }

    if (!force) {
        const overlayEl = stDoc.getElementById(OVERLAY_ID);
        if (!overlayEl || !overlayEl.classList.contains('vce-active')) return;
        if (editorState.isPointerSelecting || editorState.rangeSelect.active || hasActiveDomSelection()) return;
        if (Date.now() - editorState.lastScrollTime < 900) return;
        if (Date.now() - editorState.lastEditTime < 2000) return;
        if (editorState.codeEditorInstance.hasFocus() || editorState.codeEditorInstance.somethingSelected()) {
            return;
        }
    }

    const $panel = $(`#${PANEL_ID}`, stDoc);
    const normalize = (s) => s.replace(/\r\n/g, '\n');
    if (normalize(currentVal) === normalize(editorState.lastSyncedCss)) return;

    editorState.lastSyncedCss = currentVal;
    if (normalize(editorState.codeEditorInstance.getValue()) !== normalize(currentVal)) {
        const cursor = editorState.codeEditorInstance.getCursor();
        const scrollInfo = editorState.codeEditorInstance.getScrollInfo();

        editorState.codeEditorInstance.setValue(currentVal);
        editorState.codeEditorInstance.getDoc().setCursor(cursor, { scroll: false });
        editorState.codeEditorInstance.scrollTo(scrollInfo.left, scrollInfo.top);
        scheduleBraceCheck(editorState.codeEditorInstance, 260);

        if ($panel.is(':visible') && $('#page-visual', stDoc).hasClass('active')) {
            readAndRenderCSS();
        }
    }
}

export async function initCssEditorModule() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$ || editorState.isInitialized) return;

    // 接管并防重：阻止旧版酒馆助手脚本在同一页面重复初始化
    stWin.__quickCssEditorInited = true;
    resetEditorRuntimeState();
    editorState.isInitialized = true;

    refreshPluginUiThemeFromCurrentSt();

    const ok = await injectStylesAndLibraries();
    if (!ok) {
        editorState.isInitialized = false;
        stWin.__quickCssEditorInited = false;
        return;
    }

    loadSettings();
    loadMemoData();

    editorState.initialSessionCss = String(getCustomCssTextarea().val() || '');
    editorState.lastSyncedCss = editorState.initialSessionCss;

    createAndInjectUI();
    bindEvents();
    $(`#${OVERLAY_ID}`, stDoc).removeClass('vce-active');
    console.log('[ST-betterCSS] CSS编辑器已就绪');

    if (typeof unsubTemplatesChanged === 'function') unsubTemplatesChanged();
    unsubTemplatesChanged = onToolboxEvent('templates-changed', () => {
        syncEditorFromNativeTextarea(true);
    });

    // 订阅统一主题切换：立刻退出 AI 预览、取消挂起的旧缓存回写，并从新主题同步代码（防止旧主题 CSS 串入新主题）
    if (typeof unsubThemeHub === 'function') unsubThemeHub();
    unsubThemeHub = subscribeThemeChange('css-editor', () => {
        if (!editorState.isInitialized) return;
        clearTimeout(editorState.syncTimeout);
        editorState.syncTimeout = null;
        clearTimeout(editorState.visualCmSyncTimer);
        editorState.visualCmSyncTimer = null;
        editorState.codeMirrorDirtyFromVisual = false;
        clearAiLivePreview();

        clearThemeSyncTimers();
        [180, 520, 1150].forEach((delay) => {
            const tid = setTimeout(() => {
                if (!editorState.isInitialized) return;
                syncEditorFromNativeTextarea(true, true);
            }, delay);
            themeSyncTimers.push(tid);
        });
    });

    if (editorState.syncPollTimer) clearInterval(editorState.syncPollTimer);
    editorState.syncPollTimer = setInterval(() => {
        if (!editorState.isInitialized) return;
        syncEditorFromNativeTextarea(false);
    }, 1000);
}

export function teardownCssEditorModule() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();

    teardownAiAssistantRuntime();
    clearThemeSyncTimers();
    clearTimeout(editorState.initTimer);
    clearTimeout(editorState.syncTimeout);
    clearTimeout(editorState.braceCheckTimer);
    clearTimeout(editorState.acTimer);
    clearTimeout(editorState.visualCmSyncTimer);
    editorState.visualRenderTaskId++;
    if (editorState.syncPollTimer) {
        clearInterval(editorState.syncPollTimer);
        editorState.syncPollTimer = null;
    }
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
    if (!editorState.isInitialized) {
        await initCssEditorModule();
    }
    openCssEditorPanel(options);
}

export { cleanupCssEditorLegacy, exportCssEditorData, hideCssEditorPanel, importCssEditorData, migrateCssEditorLegacy };
