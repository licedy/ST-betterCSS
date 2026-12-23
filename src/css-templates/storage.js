// 模块四：自定义 CSS 模板管理统一存储层（收归 storage-hub 统一命名空间，随 TauriTavern 跨设备同步）
import { getStContext, getStDoc, getStWin, notify } from '../shared/env.js';
import {
    getModuleData,
    getStExtensionSettingsContext,
    hasModuleData,
    removeLocalStorageKeysWithBytes,
    setModuleData,
} from '../shared/storage-hub.js';
import { CTM_STORAGE_KEY } from './constants.js';

const CTM_UNIFIED_KEY = 'cssTemplates';

function getLegacyStorage() {
    try {
        return getStWin().localStorage || window.localStorage;
    } catch (e) {
        return null;
    }
}

export function getCtmStSettingsContext() {
    return getStExtensionSettingsContext();
}

export function loadStore() {
    const data = getModuleData(CTM_UNIFIED_KEY, null);
    if (data && typeof data === 'object') {
        return {
            templates: Array.isArray(data.templates) ? data.templates : [],
            groupOrder: Array.isArray(data.groupOrder) ? data.groupOrder : [],
            collapsedGroups: Array.isArray(data.collapsedGroups) ? data.collapsedGroups : [],
        };
    }
    return { templates: [], groupOrder: [], collapsedGroups: [] };
}

export function saveStore(store) {
    const next = {
        templates: Array.isArray(store && store.templates) ? store.templates : [],
        groupOrder: Array.isArray(store && store.groupOrder) ? store.groupOrder : [],
        collapsedGroups: Array.isArray(store && store.collapsedGroups) ? store.collapsedGroups : [],
    };
    setModuleData(CTM_UNIFIED_KEY, next);
}

export function loadTemplates() {
    const store = loadStore();
    return Array.isArray(store.templates) ? store.templates : [];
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
    return Array.isArray(s.groupOrder) ? s.groupOrder.slice() : [];
}

export function saveGroupOrder(order) {
    const s = loadStore();
    s.groupOrder = Array.isArray(order) ? order : [];
    saveStore(s);
}

export function loadCollapsedGroups() {
    const s = loadStore();
    return new Set(Array.isArray(s.collapsedGroups) ? s.collapsedGroups : []);
}

export function saveCollapsedGroups(set) {
    const s = loadStore();
    s.collapsedGroups = [...set];
    saveStore(s);
}

// ---------- 一次性按设备旧数据无感去重合并（兼容 extensionSettings["cssTemplateBox"] 与 localStorage 残留） ----------

function dedupeTemplates(existingList = [], incomingList = []) {
    const out = Array.isArray(existingList) ? JSON.parse(JSON.stringify(existingList)) : [];
    const seenIds = new Set(out.map((t) => t && t.id).filter(Boolean));
    const seenSigs = new Set(
        out.map((t) => `${String(t.name || '').trim()}|${String(t.group || '').trim()}|${String(t.css || '').trim()}`)
    );
    let added = 0;

    (Array.isArray(incomingList) ? incomingList : []).forEach((tpl) => {
        if (!tpl || typeof tpl !== 'object') return;
        const sig = `${String(tpl.name || '').trim()}|${String(tpl.group || '').trim()}|${String(tpl.css || '').trim()}`;
        if ((tpl.id && seenIds.has(tpl.id)) || seenSigs.has(sig)) return;
        const copy = JSON.parse(JSON.stringify(tpl));
        if (!copy.id) copy.id = genTemplateId();
        out.push(copy);
        seenIds.add(copy.id);
        seenSigs.add(sig);
        added++;
    });

    return { templates: out, added };
}

function dedupeStrings(a = [], b = []) {
    const out = [];
    const seen = new Set();
    [...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])].forEach((s) => {
        if (typeof s !== 'string' || !s || seen.has(s)) return;
        seen.add(s);
        out.push(s);
    });
    return out;
}

export function migrateCssTemplatesLegacy() {
    const hostCtx = getStExtensionSettingsContext();
    const storage = getLegacyStorage();

    const legacyHost =
        hostCtx && hostCtx.settings && hostCtx.settings[CTM_STORAGE_KEY] && typeof hostCtx.settings[CTM_STORAGE_KEY] === 'object'
            ? hostCtx.settings[CTM_STORAGE_KEY]
            : null;

    let legacyLocal = null;
    let legacyGroupOrder = [];
    let legacyCollapsed = [];
    if (storage) {
        try {
            const raw = storage.getItem(CTM_STORAGE_KEY);
            if (raw) legacyLocal = JSON.parse(raw);
        } catch (e) {}
        try {
            const go = JSON.parse(storage.getItem('ctm:groupOrder') || '[]');
            if (Array.isArray(go)) legacyGroupOrder = go;
        } catch (e) {}
        try {
            const cg = JSON.parse(storage.getItem('ctm:collapsedGroups') || '[]');
            if (Array.isArray(cg)) legacyCollapsed = cg;
        } catch (e) {}
    }

    if (!legacyHost && !legacyLocal && legacyGroupOrder.length === 0 && legacyCollapsed.length === 0) {
        return { migrated: false };
    }

    const hadUnified = hasModuleData(CTM_UNIFIED_KEY);
    const existing = loadStore();

    let nextTemplates = existing.templates;
    let totalAdded = 0;

    if (legacyHost && Array.isArray(legacyHost.templates)) {
        const m1 = dedupeTemplates(nextTemplates, legacyHost.templates);
        nextTemplates = m1.templates;
        totalAdded += m1.added;
    }
    if (legacyLocal && Array.isArray(legacyLocal.templates)) {
        const m2 = dedupeTemplates(nextTemplates, legacyLocal.templates);
        nextTemplates = m2.templates;
        totalAdded += m2.added;
    }

    const nextGroupOrder = dedupeStrings(
        dedupeStrings(existing.groupOrder, legacyHost && legacyHost.groupOrder),
        dedupeStrings(legacyLocal && legacyLocal.groupOrder, legacyGroupOrder)
    );
    const nextCollapsed = dedupeStrings(
        dedupeStrings(existing.collapsedGroups, legacyHost && legacyHost.collapsedGroups),
        dedupeStrings(legacyLocal && legacyLocal.collapsedGroups, legacyCollapsed)
    );

    saveStore({
        templates: nextTemplates,
        groupOrder: nextGroupOrder,
        collapsedGroups: nextCollapsed,
    });

    const changed = !hadUnified || totalAdded > 0;
    return {
        migrated: changed,
        summary: totalAdded > 0 ? `合并 ${totalAdded} 条 CSS 模板` : (!hadUnified ? '模板库已迁入统一命名空间' : ''),
    };
}

export function cleanupCssTemplatesLegacy(options = {}) {
    const localStorageOnly = Boolean(options && options.localStorageOnly);
    let count = 0;
    let bytes = 0;
    const storage = getLegacyStorage();
    if (storage) {
        const res = removeLocalStorageKeysWithBytes([CTM_STORAGE_KEY, 'ctm:groupOrder', 'ctm:collapsedGroups'], storage);
        count += res.count;
        bytes += res.bytes;
    }
    if (!localStorageOnly) {
        const hostCtx = getStExtensionSettingsContext();
        if (hostCtx && hostCtx.settings && Object.prototype.hasOwnProperty.call(hostCtx.settings, CTM_STORAGE_KEY)) {
            try {
                delete hostCtx.settings[CTM_STORAGE_KEY];
                if (typeof hostCtx.save === 'function') hostCtx.save();
                count++;
            } catch (e) {}
        }
    }
    return { count, bytes };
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
    const existing = loadStore();
    const incomingList = Array.isArray(storeData.templates) ? storeData.templates : (Array.isArray(storeData) ? storeData : []);
    const merged = dedupeTemplates(existing.templates, incomingList);
    const next = {
        templates: merged.templates,
        groupOrder: Array.isArray(storeData.groupOrder) ? dedupeStrings(existing.groupOrder, storeData.groupOrder) : existing.groupOrder,
        collapsedGroups: Array.isArray(storeData.collapsedGroups)
            ? dedupeStrings(existing.collapsedGroups, storeData.collapsedGroups)
            : existing.collapsedGroups,
    };
    saveStore(next);
    return true;
}
