// 模块二：CSS 编辑器统一存储层（设置 + 三级树状备忘录 -> 统一写入 storage-hub，随 TauriTavern 跨设备同步）
import { getCustomCssTextarea, getStDoc, getStWin, notify } from '../shared/env.js';
import {
    getModuleData,
    hasModuleData,
    removeLocalStorageKeysWithBytes,
    setModuleData,
} from '../shared/storage-hub.js';
import { emitToolboxEvent } from '../shared/toolbox.js';
import { DEFAULT_SETTINGS, PANEL_ID, PLAIN_EDITOR_BOX_ID, STORAGE_MEMO_KEY, STORAGE_SETTINGS_KEY } from './constants.js';
import { editorState, isCompactMobileViewport } from './state.js';

const CSS_EDITOR_STORAGE_KEY = 'cssEditor';

function getLegacyStorage() {
    try {
        return getStWin().localStorage || window.localStorage;
    } catch (e) {
        return null;
    }
}

function normalizeSettings(raw) {
    const base = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
    const merged = raw && typeof raw === 'object' ? { ...base, ...raw } : base;
    if (merged.uiFontSize === undefined) merged.uiFontSize = DEFAULT_SETTINGS.uiFontSize;
    if (merged.iconSize === undefined) merged.iconSize = DEFAULT_SETTINGS.iconSize;
    if (merged.symSize === undefined) merged.symSize = DEFAULT_SETTINGS.symSize;
    if (merged.mobileFontSize === undefined) merged.mobileFontSize = DEFAULT_SETTINGS.mobileFontSize;
    if (merged.mobileUiFontSize === undefined) merged.mobileUiFontSize = DEFAULT_SETTINGS.mobileUiFontSize;
    if (merged.mobileIconSize === undefined) merged.mobileIconSize = DEFAULT_SETTINGS.mobileIconSize;
    if (merged.mobileSymSize === undefined) merged.mobileSymSize = DEFAULT_SETTINGS.mobileSymSize;
    if (merged.mobileCompactMode === undefined) merged.mobileCompactMode = DEFAULT_SETTINGS.mobileCompactMode;
    if (merged.autoFoldLongData === undefined) merged.autoFoldLongData = DEFAULT_SETTINGS.autoFoldLongData;
    if (!merged.aiConfig || typeof merged.aiConfig !== 'object') {
        merged.aiConfig = JSON.parse(JSON.stringify(DEFAULT_SETTINGS.aiConfig));
    } else {
        merged.aiConfig = {
            ...DEFAULT_SETTINGS.aiConfig,
            ...merged.aiConfig,
            includeCurrentCss: merged.aiConfig.includeCurrentCss !== false,
        };
    }
    if (!Array.isArray(merged.symbols)) {
        merged.symbols = JSON.parse(JSON.stringify(DEFAULT_SETTINGS.symbols));
    }
    return merged;
}

function mergeDelimitedWords(a, b) {
    const splitTokens = (str) =>
        String(str || '')
            .split(/[\n,，]+/)
            .map((s) => s.trim())
            .filter(Boolean);
    const out = [];
    const seen = new Set();
    [...splitTokens(a), ...splitTokens(b)].forEach((tok) => {
        if (!seen.has(tok)) {
            seen.add(tok);
            out.push(tok);
        }
    });
    return out.join('\n');
}

function mergeSymbolsList(listA = [], listB = []) {
    const out = [];
    const seen = new Set();
    [...(Array.isArray(listA) ? listA : []), ...(Array.isArray(listB) ? listB : [])].forEach((s) => {
        if (!s || typeof s !== 'object') return;
        const key = `${String(s.display || '')}|${String(s.insert || '')}`;
        if (!key || key === '|' || seen.has(key)) return;
        seen.add(key);
        out.push({
            display: String(s.display || s.insert || ''),
            insert: String(s.insert || s.display || ''),
            loc: s.loc === 'more' ? 'more' : 'main',
        });
    });
    return out.length > 0 ? out : JSON.parse(JSON.stringify(DEFAULT_SETTINGS.symbols));
}

function mergeMemoTrees(existingMemo = [], incomingMemo = []) {
    const result = Array.isArray(existingMemo) ? JSON.parse(JSON.stringify(existingMemo)) : [];
    let addedItems = 0;

    const dedupeItemsInto = (targetList, srcItems = []) => {
        if (!Array.isArray(srcItems)) return;
        const seen = new Set(
            targetList.map((it) => `${String(it.title || '').trim()}|${String(it.code || it.content || '').trim()}`)
        );
        srcItems.forEach((it) => {
            if (!it || typeof it !== 'object') return;
            const sig = `${String(it.title || '').trim()}|${String(it.code || it.content || '').trim()}`;
            if (seen.has(sig)) return;
            seen.add(sig);
            targetList.push(JSON.parse(JSON.stringify(it)));
            addedItems++;
        });
    };

    (Array.isArray(incomingMemo) ? incomingMemo : []).forEach((incCat) => {
        if (!incCat || typeof incCat !== 'object') return;
        const catName = String(incCat.name || '').trim();
        let targetCat = result.find((c) => (incCat.id && c.id === incCat.id) || (catName && String(c.name || '').trim() === catName));
        if (!targetCat) {
            result.push(JSON.parse(JSON.stringify(incCat)));
            const subItems = Array.isArray(incCat.subcategories)
                ? incCat.subcategories.reduce((acc, sub) => acc + (Array.isArray(sub.items) ? sub.items.length : 0), 0)
                : 0;
            const directItems = Array.isArray(incCat.items) ? incCat.items.length : 0;
            addedItems += Math.max(1, subItems + directItems);
            return;
        }

        if (Array.isArray(incCat.items)) {
            if (!Array.isArray(targetCat.items)) targetCat.items = [];
            dedupeItemsInto(targetCat.items, incCat.items);
        }

        if (Array.isArray(incCat.subcategories)) {
            if (!Array.isArray(targetCat.subcategories)) targetCat.subcategories = [];
            incCat.subcategories.forEach((incSub) => {
                if (!incSub || typeof incSub !== 'object') return;
                const subName = String(incSub.name || '').trim();
                let targetSub = targetCat.subcategories.find(
                    (s) => (incSub.id && s.id === incSub.id) || (subName && String(s.name || '').trim() === subName)
                );
                if (!targetSub) {
                    targetCat.subcategories.push(JSON.parse(JSON.stringify(incSub)));
                    addedItems += Math.max(1, Array.isArray(incSub.items) ? incSub.items.length : 0);
                } else {
                    if (!Array.isArray(targetSub.items)) targetSub.items = [];
                    dedupeItemsInto(targetSub.items, incSub.items);
                }
            });
        }
    });

    return { memoData: result, addedItems };
}

function readUnifiedBlock() {
    const raw = getModuleData(CSS_EDITOR_STORAGE_KEY, null);
    if (!raw || typeof raw !== 'object') {
        return {
            settings: normalizeSettings(null),
            memoData: [],
        };
    }
    return {
        settings: normalizeSettings(raw.settings),
        memoData: Array.isArray(raw.memoData) ? raw.memoData : [],
    };
}

function writeUnifiedBlock(settings, memoData) {
    setModuleData(CSS_EDITOR_STORAGE_KEY, {
        settings: normalizeSettings(settings),
        memoData: Array.isArray(memoData) ? memoData : [],
    });
}

export function loadSettings() {
    const block = readUnifiedBlock();
    editorState.appSettings = block.settings;
    editorState.acCache = null;
}

export function saveSettings() {
    editorState.acCache = null;
    const block = readUnifiedBlock();
    writeUnifiedBlock(editorState.appSettings, Array.isArray(editorState.memoData) && editorState.memoData.length > 0 ? editorState.memoData : block.memoData);
}

export function loadMemoData() {
    const block = readUnifiedBlock();
    editorState.memoData = block.memoData;
}

export function saveMemoData() {
    const block = readUnifiedBlock();
    writeUnifiedBlock(editorState.appSettings || block.settings, editorState.memoData);
}

export function migrateCssEditorLegacy() {
    const storage = getLegacyStorage();
    if (!storage) return { migrated: false };

    let legacySettings = null;
    let legacyMemo = null;
    try {
        const rawS = storage.getItem(STORAGE_SETTINGS_KEY);
        if (rawS) legacySettings = JSON.parse(rawS);
    } catch (e) {}
    try {
        const rawM = storage.getItem(STORAGE_MEMO_KEY);
        if (rawM) legacyMemo = JSON.parse(rawM);
    } catch (e) {}

    if (!legacySettings && !Array.isArray(legacyMemo)) {
        return { migrated: false };
    }

    const hadUnified = hasModuleData(CSS_EDITOR_STORAGE_KEY);
    const existing = readUnifiedBlock();

    let nextSettings = existing.settings;
    if (legacySettings && typeof legacySettings === 'object') {
        if (!hadUnified) {
            nextSettings = normalizeSettings(legacySettings);
        } else {
            nextSettings = normalizeSettings({
                ...existing.settings,
                acVariables: mergeDelimitedWords(existing.settings.acVariables, legacySettings.acVariables),
                acProperties: mergeDelimitedWords(existing.settings.acProperties, legacySettings.acProperties),
                acValues: mergeDelimitedWords(existing.settings.acValues, legacySettings.acValues),
                acFunctions: mergeDelimitedWords(existing.settings.acFunctions, legacySettings.acFunctions),
                symbols: mergeSymbolsList(existing.settings.symbols, legacySettings.symbols),
            });
        }
    }

    const mergedMemo = mergeMemoTrees(existing.memoData, Array.isArray(legacyMemo) ? legacyMemo : []);
    writeUnifiedBlock(nextSettings, mergedMemo.memoData);

    const changed = !hadUnified || mergedMemo.addedItems > 0;
    return {
        migrated: changed,
        summary: mergedMemo.addedItems > 0 ? `合并 ${mergedMemo.addedItems} 条笔记` : (!hadUnified ? '设置已迁入统一同步库' : ''),
    };
}

export function cleanupCssEditorLegacy() {
    const storage = getLegacyStorage();
    if (!storage) return { count: 0, bytes: 0 };
    return removeLocalStorageKeysWithBytes([STORAGE_SETTINGS_KEY, STORAGE_MEMO_KEY], storage);
}

export function applySizes({ skipCmRefresh = false, force = false } = {}) {
    const stDoc = getStDoc();
    const s = editorState.appSettings || DEFAULT_SETTINGS;
    const useMobile = isCompactMobileViewport();

    const codeFs = useMobile ? (Number(s.mobileFontSize) || 12) : (Number(s.fontSize) || 14);
    const uiFs = useMobile ? (Number(s.mobileUiFontSize) || 12.5) : (Number(s.uiFontSize) || 14);
    const icFs = useMobile ? (Number(s.mobileIconSize) || 13) : (Number(s.iconSize) || 14);
    const symFs = useMobile ? (Number(s.mobileSymSize) || 12) : (Number(s.symSize) || 13);
    const isCompact = Boolean(useMobile && s.mobileCompactMode !== false);
    const sig = `${codeFs}|${uiFs}|${icFs}|${symFs}|${isCompact ? 1 : 0}|${useMobile ? 1 : 0}`;
    const changed = force || editorState.lastAppliedSizesSig !== sig;

    const container = stDoc.querySelector(`#${PANEL_ID} .CodeMirror`);
    if (container && container.style.fontSize !== codeFs + 'px') {
        container.style.fontSize = codeFs + 'px';
        if (!skipCmRefresh && editorState.codeEditorInstance) {
            const pageCode = stDoc.getElementById('page-code');
            if (pageCode && pageCode.classList.contains('active')) {
                editorState.codeEditorInstance.refresh();
            }
        }
    }

    if (!changed) return;
    editorState.lastAppliedSizesSig = sig;

    const plainTa = stDoc.querySelector(`#${PLAIN_EDITOR_BOX_ID} textarea`);
    if (plainTa) {
        plainTa.style.setProperty('font-size', codeFs + 'px', 'important');
    }

    const panel = stDoc.getElementById(PANEL_ID);
    if (panel) {
        panel.style.setProperty('--code-font-size', codeFs + 'px');
        panel.style.setProperty('--ui-font-size', uiFs + 'px');
        panel.style.setProperty('--icon-size', icFs + 'px');
        panel.style.setProperty('--sym-size', symFs + 'px');
        panel.classList.toggle('vce-mobile-compact', isCompact);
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
    const safeSettings = JSON.parse(JSON.stringify(editorState.appSettings));
    // 导出备份时自动脱敏 API Key，避免分享或存档备份泄露密钥
    if (safeSettings && safeSettings.aiConfig) {
        safeSettings.aiConfig.apiKey = '';
    }
    return {
        settings: safeSettings,
        memoData: JSON.parse(JSON.stringify(editorState.memoData)),
    };
}

export function importCssEditorData(data) {
    if (!data || typeof data !== 'object') return false;
    loadSettings();
    loadMemoData();
    const prevApiKey = editorState.appSettings?.aiConfig?.apiKey || '';
    if (data.settings && typeof data.settings === 'object') {
        editorState.appSettings = normalizeSettings(data.settings);
        if (!editorState.appSettings.aiConfig.apiKey && prevApiKey) {
            editorState.appSettings.aiConfig.apiKey = prevApiKey;
        }
    }
    if (Array.isArray(data.memoData)) {
        editorState.memoData = mergeMemoTrees(editorState.memoData, data.memoData).memoData;
    }
    writeUnifiedBlock(editorState.appSettings, editorState.memoData);
    applySizes();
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
