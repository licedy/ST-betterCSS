import { getStContext, getStDoc, getStWin, notify } from '../shared/env.js';
import { CTM_STORAGE_KEY } from './constants.js';

function getStorage() {
    return getStWin().localStorage || window.localStorage;
}

export function getCtmStSettingsContext() {
    const stWin = getStWin();
    try {
        if (stWin.SillyTavern && stWin.SillyTavern.extensionSettings) {
            return {
                settings: stWin.SillyTavern.extensionSettings,
                save: stWin.SillyTavern.saveSettingsDebounced,
            };
        }
        const ctx = getStContext();
        if (ctx && ctx.extensionSettings) {
            return {
                settings: ctx.extensionSettings,
                save: ctx.saveSettingsDebounced,
            };
        }
        if (stWin.extension_settings && typeof stWin.saveSettingsDebounced === 'function') {
            return {
                settings: stWin.extension_settings,
                save: stWin.saveSettingsDebounced,
            };
        }
    } catch (e) {}
    return null;
}

export function loadStore() {
    const ctx = getCtmStSettingsContext();
    if (ctx && ctx.settings[CTM_STORAGE_KEY] && typeof ctx.settings[CTM_STORAGE_KEY] === 'object') {
        return JSON.parse(JSON.stringify(ctx.settings[CTM_STORAGE_KEY]));
    }
    try {
        return JSON.parse(getStorage().getItem(CTM_STORAGE_KEY) || '{}');
    } catch (e) {
        return {};
    }
}

export function saveStore(store) {
    const ctx = getCtmStSettingsContext();
    if (ctx && typeof ctx.save === 'function') {
        ctx.settings[CTM_STORAGE_KEY] = store;
        ctx.save();
    } else {
        try {
            getStorage().setItem(CTM_STORAGE_KEY, JSON.stringify(store));
        } catch (e) {}
    }
}

export function loadTemplates() {
    const store = loadStore();
    if (Array.isArray(store.templates)) return store.templates;
    store.templates = [];
    saveStore(store);
    return [];
}

export function saveTemplates(list) {
    const s = loadStore();
    s.templates = Array.isArray(list) ? list : [];
    saveStore(s);
}

export function genTemplateId() {
    return 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
}

export function loadGroupOrder() {
    const s = loadStore();
    if (Array.isArray(s.groupOrder)) return s.groupOrder.slice();
    try {
        const storage = getStorage();
        const old = JSON.parse(storage.getItem('ctm:groupOrder') || '[]');
        storage.removeItem('ctm:groupOrder');
        if (Array.isArray(old) && old.length) {
            saveGroupOrder(old);
            return old.slice();
        }
    } catch (e) {}
    return [];
}

export function saveGroupOrder(order) {
    const s = loadStore();
    s.groupOrder = Array.isArray(order) ? order : [];
    saveStore(s);
}

export function loadCollapsedGroups() {
    const s = loadStore();
    if (Array.isArray(s.collapsedGroups)) return new Set(s.collapsedGroups);
    try {
        const storage = getStorage();
        const old = JSON.parse(storage.getItem('ctm:collapsedGroups') || '[]');
        storage.removeItem('ctm:collapsedGroups');
        if (Array.isArray(old) && old.length) {
            const set = new Set(old);
            saveCollapsedGroups(set);
            return set;
        }
    } catch (e) {}
    return new Set();
}

export function saveCollapsedGroups(set) {
    const s = loadStore();
    s.collapsedGroups = [...set];
    saveStore(s);
}

export function getStPopupHost() {
    const stWin = getStWin();
    try {
        if (stWin.SillyTavern && typeof stWin.SillyTavern.callGenericPopup === 'function') {
            return stWin.SillyTavern;
        }
        const ctx = getStContext();
        if (ctx && typeof ctx.callGenericPopup === 'function') return ctx;
    } catch (e) {}
    return null;
}

export function confirmPopup(message) {
    const ST = getStPopupHost();
    if (!ST || typeof ST.callGenericPopup !== 'function') {
        return Promise.resolve(getStWin().confirm(message));
    }
    return ST.callGenericPopup(
        String(message || '').replace(/\n/g, '<br>'),
        ST.POPUP_TYPE.CONFIRM,
        '',
        { okButton: '确定', cancelButton: '取消' }
    ).then((r) => r === ST.POPUP_RESULT.AFFIRMATIVE);
}

export function notifyCtm(type, message) {
    notify(type, message);
}

export function getCurrentThemeRaw() {
    const stDoc = getStDoc();
    return stDoc.getElementById('themes')?.value || '';
}

export function getAllThemeOptions() {
    const stDoc = getStDoc();
    const sel = stDoc.getElementById('themes');
    if (!sel) return [];
    return Array.from(sel.options)
        .map((o) => ({ value: o.value, label: o.text }))
        .filter((o) => o.value);
}

let cachedJSZip = null;
async function getJSZip() {
    if (cachedJSZip) return cachedJSZip;
    const stWin = getStWin();
    if (stWin.JSZip) {
        cachedJSZip = stWin.JSZip;
        return cachedJSZip;
    }
    const resp = await fetch('/lib/jszip.min.js');
    if (!resp.ok) throw new Error('无法加载 JSZip 库，请改用 .txt 或 .json 格式导入');
    const code = await resp.text();
    const fn = new Function(code + '; return typeof JSZip !== "undefined" ? JSZip : null;');
    cachedJSZip = fn();
    if (!cachedJSZip) throw new Error('JSZip 初始化失败');
    return cachedJSZip;
}

export async function extractDocxText(arrayBuffer) {
    const JSZip = await getJSZip();
    const zip = await JSZip.loadAsync(arrayBuffer);
    const docFile = zip.file('word/document.xml');
    if (!docFile) throw new Error('无效的 docx 文件');
    const xmlStr = await docFile.async('string');
    const xmlDoc = new DOMParser().parseFromString(xmlStr, 'application/xml');
    const paragraphs = xmlDoc.getElementsByTagNameNS('*', 'p');
    const lines = [];
    for (let i = 0; i < paragraphs.length; i++) {
        const p = paragraphs[i];
        const parts = [];
        const walk = (node) => {
            for (let j = 0; j < node.childNodes.length; j++) {
                const c = node.childNodes[j];
                if (c.nodeType !== 1) continue;
                const ln = c.localName;
                if (ln === 't') parts.push(c.textContent || '');
                else if (ln === 'br') parts.push('\n');
                else if (ln === 'tab') parts.push('\t');
                else walk(c);
            }
        };
        walk(p);
        lines.push(parts.join(''));
    }
    return lines.join('\n');
}

export function triggerExportJson(customList = null) {
    const stDoc = getStDoc();
    const list = customList || loadTemplates();
    const blob = new Blob([JSON.stringify(list, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = stDoc.createElement('a');
    a.href = url;
    a.download = 'ctm_backup_' + Date.now() + '.json';
    stDoc.body.appendChild(a);
    a.click();
    stDoc.body.removeChild(a);
    URL.revokeObjectURL(url);
}

export function exportCssTemplatesData() {
    return loadStore();
}

export function importCssTemplatesData(storeData) {
    if (!storeData || typeof storeData !== 'object') return false;
    const next = {
        templates: Array.isArray(storeData.templates) ? storeData.templates : (Array.isArray(storeData) ? storeData : []),
        groupOrder: Array.isArray(storeData.groupOrder) ? storeData.groupOrder : loadGroupOrder(),
        collapsedGroups: Array.isArray(storeData.collapsedGroups) ? storeData.collapsedGroups : [...loadCollapsedGroups()],
    };
    saveStore(next);
    return true;
}
