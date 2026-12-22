import { getCustomCssTextarea, getStDoc, getStWin, notify } from '../shared/env.js';
import { emitToolboxEvent } from '../shared/toolbox.js';
import { DEFAULT_SETTINGS, PANEL_ID, PLAIN_EDITOR_BOX_ID, STORAGE_MEMO_KEY, STORAGE_SETTINGS_KEY } from './constants.js';
import { editorState, isCompactMobileViewport } from './state.js';

function getStorage() {
    return getStWin().localStorage || window.localStorage;
}

export function loadSettings() {
    const localSettings = getStorage().getItem(STORAGE_SETTINGS_KEY);
    if (localSettings) {
        try {
            editorState.appSettings = { ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), ...JSON.parse(localSettings) };
        } catch (e) {
            editorState.appSettings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
        }
    } else {
        editorState.appSettings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    }
    if (editorState.appSettings.uiFontSize === undefined) editorState.appSettings.uiFontSize = DEFAULT_SETTINGS.uiFontSize;
    if (editorState.appSettings.iconSize === undefined) editorState.appSettings.iconSize = DEFAULT_SETTINGS.iconSize;
    if (editorState.appSettings.symSize === undefined) editorState.appSettings.symSize = DEFAULT_SETTINGS.symSize;
    if (editorState.appSettings.mobileFontSize === undefined) editorState.appSettings.mobileFontSize = DEFAULT_SETTINGS.mobileFontSize;
    if (editorState.appSettings.mobileUiFontSize === undefined) editorState.appSettings.mobileUiFontSize = DEFAULT_SETTINGS.mobileUiFontSize;
    if (editorState.appSettings.mobileIconSize === undefined) editorState.appSettings.mobileIconSize = DEFAULT_SETTINGS.mobileIconSize;
    if (editorState.appSettings.mobileSymSize === undefined) editorState.appSettings.mobileSymSize = DEFAULT_SETTINGS.mobileSymSize;
    if (editorState.appSettings.mobileCompactMode === undefined) editorState.appSettings.mobileCompactMode = DEFAULT_SETTINGS.mobileCompactMode;
    if (editorState.appSettings.autoFoldLongData === undefined) editorState.appSettings.autoFoldLongData = DEFAULT_SETTINGS.autoFoldLongData;
    if (!Array.isArray(editorState.appSettings.symbols)) {
        editorState.appSettings.symbols = JSON.parse(JSON.stringify(DEFAULT_SETTINGS.symbols));
    }
    editorState.acCache = null;
}

export function saveSettings() {
    editorState.acCache = null;
    getStorage().setItem(STORAGE_SETTINGS_KEY, JSON.stringify(editorState.appSettings));
}

export function loadMemoData() {
    const localMemo = getStorage().getItem(STORAGE_MEMO_KEY);
    if (localMemo) {
        try {
            editorState.memoData = JSON.parse(localMemo);
        } catch (e) {
            editorState.memoData = [];
        }
    } else {
        editorState.memoData = [];
    }
}

export function saveMemoData() {
    getStorage().setItem(STORAGE_MEMO_KEY, JSON.stringify(editorState.memoData));
}

export function applySizes() {
    const stDoc = getStDoc();
    const s = editorState.appSettings || DEFAULT_SETTINGS;
    const useMobile = isCompactMobileViewport();

    const codeFs = useMobile ? (Number(s.mobileFontSize) || 12) : (Number(s.fontSize) || 14);
    const uiFs = useMobile ? (Number(s.mobileUiFontSize) || 12.5) : (Number(s.uiFontSize) || 14);
    const icFs = useMobile ? (Number(s.mobileIconSize) || 13) : (Number(s.iconSize) || 14);
    const symFs = useMobile ? (Number(s.mobileSymSize) || 12) : (Number(s.symSize) || 13);

    const container = stDoc.querySelector(`#${PANEL_ID} .CodeMirror`);
    if (container) {
        container.style.fontSize = codeFs + 'px';
        if (editorState.codeEditorInstance) editorState.codeEditorInstance.refresh();
    }
    const plainTa = stDoc.querySelector(`#${PLAIN_EDITOR_BOX_ID} textarea`);
    if (plainTa) {
        plainTa.style.setProperty('font-size', codeFs + 'px', 'important');
    }
    const blockTa = stDoc.getElementById('vce-block-editor-textarea');
    if (blockTa) {
        blockTa.style.setProperty('font-size', codeFs + 'px', 'important');
    }

    const panel = stDoc.getElementById(PANEL_ID);
    if (panel) {
        panel.style.setProperty('--code-font-size', codeFs + 'px');
        panel.style.setProperty('--ui-font-size', uiFs + 'px');
        panel.style.setProperty('--icon-size', icFs + 'px');
        panel.style.setProperty('--sym-size', symFs + 'px');
        panel.classList.toggle('vce-mobile-compact', Boolean(useMobile && s.mobileCompactMode !== false));
    }

    const badgePc = stDoc.getElementById('vce-device-badge-pc');
    const badgeMob = stDoc.getElementById('vce-device-badge-mobile');
    if (badgePc) badgePc.style.display = useMobile ? 'none' : 'inline-flex';
    if (badgeMob) badgeMob.style.display = useMobile ? 'inline-flex' : 'none';
}

export function triggerSave() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $native = getCustomCssTextarea();
    if ($native.length) {
        $native[0].dispatchEvent(new Event('input', { bubbles: true }));
        $native[0].dispatchEvent(new Event('change', { bubbles: true }));
    }
    const btn = stDoc.querySelector('#ui-preset-update-button');
    if (btn && stWin.getComputedStyle(btn).display !== 'none') {
        btn.click();
    } else if (typeof stWin.saveSettingsDebounced === 'function') {
        stWin.saveSettingsDebounced();
        notify('info', '已暂存至本地缓存', 'CSS编辑器');
    }
    emitToolboxEvent('css-updated', { source: 'css-editor' });
}

export function exportCssEditorData() {
    loadSettings();
    loadMemoData();
    return {
        settings: JSON.parse(JSON.stringify(editorState.appSettings)),
        memoData: JSON.parse(JSON.stringify(editorState.memoData)),
    };
}

export function importCssEditorData(data) {
    if (!data || typeof data !== 'object') return false;
    if (data.settings && typeof data.settings === 'object') {
        editorState.appSettings = {
            ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
            ...data.settings,
        };
        saveSettings();
        applySizes();
    }
    if (Array.isArray(data.memoData)) {
        editorState.memoData = data.memoData;
        saveMemoData();
    }
    return true;
}

export function generateId() {
    return 'id_' + Math.random().toString(36).substr(2, 9);
}

export function copyText(text) {
    if (!text) return;
    const stDoc = getStDoc();
    const textArea = stDoc.createElement('textarea');
    textArea.value = text;
    textArea.style.position = 'fixed';
    textArea.style.left = '-9999px';
    textArea.style.top = '0';
    stDoc.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
        const successful = stDoc.execCommand('copy');
        if (successful) notify('success', '复制成功');
        else notify('error', '复制失败');
    } catch (err) {
        notify('error', '无法复制: ' + err);
    }
    stDoc.body.removeChild(textArea);
}
