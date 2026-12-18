import { getStDoc, getStWin, notify } from '../shared/env.js';
import {
    FM_DEFAULT_CONFIG,
    FM_FONT_STORE_NAME,
    FM_INDEXED_DB_NAME,
    FM_LS_KEYS,
    FM_PACK_VERSION,
} from './constants.js';
import { fmState } from './state.js';

function getStorage() {
    return getStWin().localStorage || window.localStorage;
}

export function initializeIndexedDB() {
    return new Promise((resolve, reject) => {
        if (fmState.idbInstance) {
            resolve(fmState.idbInstance);
            return;
        }
        const stWin = getStWin();
        const idbFactory = stWin.indexedDB || window.indexedDB;
        if (!idbFactory) {
            reject(new Error('当前环境不支持 IndexedDB'));
            return;
        }
        const req = idbFactory.open(FM_INDEXED_DB_NAME, 1);
        req.onerror = (event) => {
            reject(event.target.error || new Error('IndexedDB 打开失败'));
        };
        req.onsuccess = (event) => {
            fmState.idbInstance = event.target.result;
            fmState.idbInstance.onerror = (errEv) => {
                console.error('[ST-betterCSS][FontManager] IDB error:', errEv.target && errEv.target.error);
            };
            resolve(fmState.idbInstance);
        };
        req.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(FM_FONT_STORE_NAME)) {
                const store = db.createObjectStore(FM_FONT_STORE_NAME, { keyPath: 'fontName' });
                store.createIndex('timestamp', 'timestamp', { unique: false });
            }
        };
    });
}

function createOptimalFontUrl(fontDataUrlOrBlob) {
    const stWin = getStWin();
    const URLCtor = stWin.URL || window.URL;
    const BlobCtor = stWin.Blob || window.Blob;
    if (fontDataUrlOrBlob instanceof Blob || (BlobCtor && fontDataUrlOrBlob instanceof BlobCtor)) {
        return { url: URLCtor.createObjectURL(fontDataUrlOrBlob), isBlobUrl: true };
    }
    if (typeof fontDataUrlOrBlob === 'string' && fontDataUrlOrBlob.startsWith('data:')) {
        try {
            const commaIdx = fontDataUrlOrBlob.indexOf(',');
            if (commaIdx !== -1) {
                const header = fontDataUrlOrBlob.slice(0, commaIdx);
                const mimeMatch = header.match(/data:([^;]+)/);
                const mime = mimeMatch ? mimeMatch[1] : 'font/ttf';
                const b64 = fontDataUrlOrBlob.slice(commaIdx + 1);
                const binStr = atob(b64);
                const len = binStr.length;
                const bytes = new Uint8Array(len);
                for (let i = 0; i < len; i++) bytes[i] = binStr.charCodeAt(i);
                const blob = new BlobCtor([bytes], { type: mime });
                return { url: URLCtor.createObjectURL(blob), isBlobUrl: true };
            }
        } catch (e) {}
    }
    return { url: fontDataUrlOrBlob, isBlobUrl: false };
}

export async function saveLocalFontToIndexedDB(fontName, fontDataUrl, fileName, fileSize) {
    const db = await initializeIndexedDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction([FM_FONT_STORE_NAME], 'readwrite');
        const store = tx.objectStore(FM_FONT_STORE_NAME);
        const req = store.put({
            fontName,
            fontDataUrl,
            fileName: fileName || fontName + '.ttf',
            fileSize: fileSize || 0,
            timestamp: Date.now(),
        });
        req.onsuccess = () => resolve(true);
        req.onerror = (ev) => reject(ev.target.error || new Error('保存本地字体失败'));
    });
}

export function mountSingleLocalFontToPage(fontName, rawSource, fileName, fileSize) {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const URLCtor = stWin.URL || window.URL;

    if (fmState.mountedBlobUrls.has(fontName)) {
        try { URLCtor.revokeObjectURL(fmState.mountedBlobUrls.get(fontName)); } catch (e) {}
        fmState.mountedBlobUrls.delete(fontName);
    }

    const res = createOptimalFontUrl(rawSource);
    if (res.isBlobUrl) {
        fmState.mountedBlobUrls.set(fontName, res.url);
    }

    const styleId = 'fm-local-font-style-' + fontName.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_');
    let styleEl = stDoc.getElementById(styleId);
    if (!styleEl) {
        styleEl = stDoc.createElement('style');
        styleEl.id = styleId;
        styleEl.setAttribute('data-fm-local-font', fontName);
        (stDoc.head || stDoc.documentElement).appendChild(styleEl);
    }
    styleEl.textContent = `@font-face { font-family: "${fontName}"; src: url("${res.url}"); font-display: swap; }`;

    if (!fmState.importedFonts.includes(fontName)) {
        fmState.importedFonts.unshift(fontName);
    }
    const existIdx = fmState.localFonts.findIndex((f) => f.fontName === fontName);
    const meta = {
        fontName,
        fileName: fileName || fontName,
        fileSize: fileSize || 0,
        isLocal: true,
    };
    if (existIdx >= 0) fmState.localFonts[existIdx] = meta;
    else fmState.localFonts.unshift(meta);
}

export async function loadLocalFontsFromIndexedDB() {
    try {
        const db = await initializeIndexedDB();
        const records = await new Promise((resolve, reject) => {
            const tx = db.transaction([FM_FONT_STORE_NAME], 'readonly');
            const store = tx.objectStore(FM_FONT_STORE_NAME);
            const req = store.getAll();
            req.onsuccess = (ev) => resolve(ev.target.result || []);
            req.onerror = (ev) => reject(ev.target.error);
        });
        fmState.localFonts = [];
        records.forEach((rec) => {
            if (rec && rec.fontName && rec.fontDataUrl) {
                mountSingleLocalFontToPage(rec.fontName, rec.fontDataUrl, rec.fileName, rec.fileSize);
            }
        });
        saveBaseListsToStorage();
    } catch (e) {
        console.warn('[ST-betterCSS][FontManager] loadLocalFontsFromIndexedDB failed:', e);
    }
}

export async function getAllFullLocalFontsFromIDB() {
    try {
        const db = await initializeIndexedDB();
        const records = await new Promise((resolve, reject) => {
            const tx = db.transaction([FM_FONT_STORE_NAME], 'readonly');
            const store = tx.objectStore(FM_FONT_STORE_NAME);
            const req = store.getAll();
            req.onsuccess = (ev) => resolve(ev.target.result || []);
            req.onerror = (ev) => reject(ev.target.error);
        });
        const out = [];
        for (let i = 0; i < records.length; i++) {
            const rec = records[i];
            if (!rec || !rec.fontName) continue;
            let dataUrl = rec.fontDataUrl;
            if (dataUrl instanceof Blob) {
                dataUrl = await new Promise((res) => {
                    const reader = new FileReader();
                    reader.onload = () => res(reader.result);
                    reader.onerror = () => res('');
                    reader.readAsDataURL(dataUrl);
                });
            }
            if (dataUrl) {
                out.push({
                    fontName: rec.fontName,
                    fontDataUrl: dataUrl,
                    fileName: rec.fileName || rec.fontName + '.ttf',
                    fileSize: rec.fileSize || 0,
                });
            }
        }
        return out;
    } catch (e) {
        console.error('[ST-betterCSS][FontManager] getAllFullLocalFontsFromIDB error:', e);
        return [];
    }
}

export async function deleteLocalFontFromIndexedDB(fontName) {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const URLCtor = stWin.URL || window.URL;

    if (fmState.mountedBlobUrls.has(fontName)) {
        try { URLCtor.revokeObjectURL(fmState.mountedBlobUrls.get(fontName)); } catch (e) {}
        fmState.mountedBlobUrls.delete(fontName);
    }
    const styleId = 'fm-local-font-style-' + fontName.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_');
    const styleEl = stDoc.getElementById(styleId);
    if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);

    fmState.localFonts = fmState.localFonts.filter((f) => f.fontName !== fontName);

    try {
        const db = await initializeIndexedDB();
        await new Promise((resolve, reject) => {
            const tx = db.transaction([FM_FONT_STORE_NAME], 'readwrite');
            const store = tx.objectStore(FM_FONT_STORE_NAME);
            const req = store.delete(fontName);
            req.onsuccess = () => resolve(true);
            req.onerror = (ev) => reject(ev.target.error);
        });
    } catch (e) {}
}

export function mountOnlineImportUrls() {
    const stDoc = getStDoc();
    const styleId = 'fm-pro-online-imports-style';
    let styleEl = stDoc.getElementById(styleId);
    const urls = (fmState.fontImportUrls || []).filter(Boolean);
    if (urls.length === 0) {
        if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
        return;
    }
    if (!styleEl) {
        styleEl = stDoc.createElement('style');
        styleEl.id = styleId;
        (stDoc.head || stDoc.documentElement).appendChild(styleEl);
    }
    const css = urls.map((u) => `@import url("${u}");`).join('\n');
    if (styleEl.textContent !== css) {
        styleEl.textContent = css;
    }
}

export function saveBaseListsToStorage() {
    try {
        const storage = getStorage();
        storage.setItem(FM_LS_KEYS.IMPORTED_FONTS, JSON.stringify(fmState.importedFonts));
        storage.setItem(FM_LS_KEYS.IMPORT_URLS, JSON.stringify(fmState.fontImportUrls));
    } catch (e) {
        console.error('[ST-betterCSS][FontManager] saveBaseListsToStorage error:', e);
    }
}

export function saveCurrentSettingsToStorage() {
    try {
        const storage = getStorage();
        storage.setItem(FM_LS_KEYS.CURRENT_CONFIG, JSON.stringify(fmState.config));
        storage.setItem(FM_LS_KEYS.GLOBAL_CONFIG, JSON.stringify(fmState.globalConfig));
        storage.setItem(FM_LS_KEYS.ACTIVE_SCHEME_ID, fmState.activeSchemeId || '');
        storage.setItem(FM_LS_KEYS.WAS_AUTO_LINKED, JSON.stringify(Boolean(fmState.wasAutoLinkedScheme)));
        storage.setItem(FM_LS_KEYS.GLOBAL_FALLBACK_ENABLED, JSON.stringify(fmState.globalFallbackEnabled));
        storage.setItem(FM_LS_KEYS.GLOBAL_FALLBACK_FONT, fmState.globalFallbackFont || '');
        storage.setItem(FM_LS_KEYS.SCHEME_FONT_ONLY, JSON.stringify(fmState.schemeFontOnly));
        storage.setItem(FM_LS_KEYS.SCHEMES, JSON.stringify(fmState.schemes));
    } catch (e) {
        console.error('[ST-betterCSS][FontManager] saveCurrentSettingsToStorage error:', e);
    }
}

export function saveUiThemeMode(mode) {
    fmState.uiTheme = mode;
    try {
        const storage = getStorage();
        storage.setItem(FM_LS_KEYS.UI_THEME_INTEGRATED, mode);
        if (mode === 'day' || mode === 'night') {
            storage.setItem(FM_LS_KEYS.UI_THEME, mode);
        }
    } catch (e) {}
}

export function loadAllSettingsFromStorage() {
    try {
        const storage = getStorage();

        const integratedMode = storage.getItem(FM_LS_KEYS.UI_THEME_INTEGRATED);
        if (integratedMode === 'theme' || integratedMode === 'day' || integratedMode === 'night') {
            fmState.uiTheme = integratedMode;
        } else {
            fmState.uiTheme = 'theme';
        }

        const fonts = JSON.parse(storage.getItem(FM_LS_KEYS.IMPORTED_FONTS) || '[]');
        if (Array.isArray(fonts)) fmState.importedFonts = fonts;

        const urls = JSON.parse(storage.getItem(FM_LS_KEYS.IMPORT_URLS) || '[]');
        if (Array.isArray(urls)) fmState.fontImportUrls = urls;

        const fbEnabled = storage.getItem(FM_LS_KEYS.GLOBAL_FALLBACK_ENABLED);
        if (fbEnabled !== null) fmState.globalFallbackEnabled = JSON.parse(fbEnabled);
        fmState.globalFallbackFont = storage.getItem(FM_LS_KEYS.GLOBAL_FALLBACK_FONT) || '';

        const fontOnly = storage.getItem(FM_LS_KEYS.SCHEME_FONT_ONLY);
        if (fontOnly !== null) fmState.schemeFontOnly = JSON.parse(fontOnly);

        fmState.activeSchemeId = storage.getItem(FM_LS_KEYS.ACTIVE_SCHEME_ID) || null;
        const wasAuto = storage.getItem(FM_LS_KEYS.WAS_AUTO_LINKED);
        if (wasAuto !== null) fmState.wasAutoLinkedScheme = JSON.parse(wasAuto);

        const savedCfg =
            storage.getItem(FM_LS_KEYS.CURRENT_CONFIG) ||
            storage.getItem('fmPro_currentConfig_v23') ||
            storage.getItem('fmPro_currentConfig_v21');
        if (savedCfg) {
            fmState.config = Object.assign({}, FM_DEFAULT_CONFIG, JSON.parse(savedCfg));
        } else {
            const legacyActive = storage.getItem('fontManagerActiveFont') || '';
            const legacyWeight = parseInt(storage.getItem('fontManagerGlobalFontWeight') || '', 10);
            fmState.config = Object.assign({}, FM_DEFAULT_CONFIG, {
                activeFont: legacyActive,
                uiFontWeight: !isNaN(legacyWeight) ? legacyWeight : null,
            });
        }

        const savedGlobalCfg = storage.getItem(FM_LS_KEYS.GLOBAL_CONFIG);
        if (savedGlobalCfg) {
            fmState.globalConfig = Object.assign({}, FM_DEFAULT_CONFIG, JSON.parse(savedGlobalCfg));
        } else {
            fmState.globalConfig = Object.assign({}, fmState.config);
        }

        const savedSchemes = storage.getItem(FM_LS_KEYS.SCHEMES);
        if (savedSchemes) {
            const parsed = JSON.parse(savedSchemes);
            if (Array.isArray(parsed)) {
                fmState.schemes = parsed.map((sc) => ({
                    id: sc.id || 'scheme-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
                    name: sc.name || '未命名方案',
                    config: Object.assign({}, FM_DEFAULT_CONFIG, sc.config || {}),
                    linkedThemes: Array.isArray(sc.linkedThemes) ? sc.linkedThemes : [],
                }));
            }
        } else {
            const legacyV20 = JSON.parse(storage.getItem(FM_LS_KEYS.LEGACY_SCHEMES) || '[]');
            const legacyV13 = JSON.parse(storage.getItem(FM_LS_KEYS.LEGACY_PRESETS) || '[]');
            const legacyRules = JSON.parse(storage.getItem(FM_LS_KEYS.LEGACY_RULES) || '[]');
            if (Array.isArray(legacyV20) && legacyV20.length > 0) {
                fmState.schemes = legacyV20.map((sc) => ({
                    id: sc.id || 'scheme-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
                    name: sc.name || '未命名方案',
                    config: Object.assign({}, FM_DEFAULT_CONFIG, {
                        activeFont: (sc.config && (sc.config.activeFont || sc.config.chineseFont)) || '',
                        bodyFontSize: sc.config ? sc.config.bodyFontSize : null,
                        letterSpacing: sc.config ? sc.config.letterSpacing : null,
                        lineHeight: sc.config ? sc.config.lineHeight : null,
                        bodyFontWeight: sc.config ? sc.config.bodyFontWeight : null,
                        bodyTextIndent: sc.config ? sc.config.bodyTextIndent : null,
                        uiFontWeight: sc.config ? sc.config.uiFontWeight : null,
                    }),
                    linkedThemes: Array.isArray(sc.linkedThemes) ? sc.linkedThemes : [],
                }));
            } else if (Array.isArray(legacyV13) && legacyV13.length > 0) {
                fmState.schemes = legacyV13.map((p, idx) => {
                    const s = p.settings || {};
                    const linked = [];
                    if (Array.isArray(legacyRules)) {
                        legacyRules.forEach((r) => {
                            if (r && r.presetName === p.name && r.conditionValue) {
                                linked.push(r.conditionValue.trim());
                            }
                        });
                    }
                    return {
                        id: 'scheme-mig-' + idx + '-' + Date.now(),
                        name: p.name || '方案 ' + (idx + 1),
                        config: Object.assign({}, FM_DEFAULT_CONFIG, { activeFont: s.activeFont || '' }),
                        linkedThemes: linked,
                    };
                });
            }
        }
        saveCurrentSettingsToStorage();
    } catch (e) {
        console.error('[ST-betterCSS][FontManager] loadAllSettingsFromStorage error:', e);
    }
}

export async function buildFontManagerBackupPayload(includeLocalFonts = true) {
    const fullLocalFonts = includeLocalFonts ? await getAllFullLocalFontsFromIDB() : [];
    return {
        version: FM_PACK_VERSION,
        timestamp: new Date().toISOString(),
        settings: {
            uiTheme: fmState.uiTheme,
            importedFontFamilies: fmState.importedFonts.slice(),
            fontImportUrls: fmState.fontImportUrls.slice(),
            activeFont: fmState.config.activeFont || null,
            globalFallbackEnabled: fmState.globalFallbackEnabled,
            globalFallbackFont: fmState.globalFallbackFont,
            schemeFontOnly: fmState.schemeFontOnly,
            config: Object.assign({}, fmState.config),
            globalConfig: Object.assign({}, fmState.globalConfig),
            schemes: JSON.parse(JSON.stringify(fmState.schemes || [])),
            localFonts: fullLocalFonts,
        },
    };
}

export async function handleExportFontPack() {
    try {
        notify('info', '正在整理字体包数据...');
        const packData = await buildFontManagerBackupPayload(true);
        const jsonString = JSON.stringify(packData, null, 2);
        const fileName = 'font-manager-pack-' + new Date().toISOString().slice(0, 10) + '.json';
        const stWin = getStWin();
        const stDoc = getStDoc();
        const BlobCtor = stWin.Blob || window.Blob;
        const URLCtor = stWin.URL || window.URL;
        const blob = new BlobCtor([jsonString], { type: 'application/json;charset=utf-8' });
        const nav = stWin.navigator || window.navigator;
        const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent || '');

        if (isMobile && typeof nav.canShare === 'function' && typeof stWin.File === 'function') {
            try {
                const shareFile = new stWin.File([blob], fileName, { type: 'application/json' });
                if (nav.canShare({ files: [shareFile] })) {
                    await nav.share({ files: [shareFile], title: '导出字体备份包' });
                    notify('success', '已唤起系统保存面板！');
                    return;
                }
            } catch (e) {}
        }

        const url = URLCtor.createObjectURL(blob);
        const a = stDoc.createElement('a');
        a.href = url;
        a.download = fileName;
        a.style.display = 'none';
        stDoc.body.appendChild(a);
        a.click();
        setTimeout(() => {
            if (a.parentNode) a.parentNode.removeChild(a);
            URLCtor.revokeObjectURL(url);
        }, 1500);
        notify('success', '已触发备份包下载：' + fileName);
    } catch (e) {
        console.error('[ST-betterCSS][FontManager] Export error:', e);
        notify('error', '导出失败: ' + (e.message || e));
    }
}

export async function processImportedBackupData(data, onAfterApply = null, silent = false) {
    if (!data || typeof data !== 'object') {
        if (!silent) notify('error', '导入失败：备份文件格式无效。');
        return false;
    }
    const s = data.settings || {};

    if (Array.isArray(s.importedFontFamilies)) {
        s.importedFontFamilies.forEach((fn) => {
            if (fn && !fmState.importedFonts.includes(fn)) {
                fmState.importedFonts.push(fn);
            }
        });
    }
    if (Array.isArray(s.fontImportUrls)) {
        s.fontImportUrls.forEach((u) => {
            if (u && !fmState.fontImportUrls.includes(u)) {
                fmState.fontImportUrls.push(u);
            }
        });
    }
    if (Array.isArray(s.localFonts) && s.localFonts.length > 0) {
        for (let i = 0; i < s.localFonts.length; i++) {
            const lf = s.localFonts[i];
            if (lf && lf.fontName && lf.fontDataUrl) {
                try {
                    mountSingleLocalFontToPage(lf.fontName, lf.fontDataUrl, lf.fileName, lf.fileSize);
                    await saveLocalFontToIndexedDB(lf.fontName, lf.fontDataUrl, lf.fileName, lf.fileSize);
                } catch (err) {
                    console.error('[ST-betterCSS][FontManager] 持久化导入字体失败:', lf.fontName, err);
                }
            }
        }
    }

    if (s.globalFallbackEnabled !== undefined) fmState.globalFallbackEnabled = Boolean(s.globalFallbackEnabled);
    if (s.globalFallbackFont !== undefined) fmState.globalFallbackFont = s.globalFallbackFont || '';
    if (s.schemeFontOnly !== undefined) fmState.schemeFontOnly = Boolean(s.schemeFontOnly);

    if (s.config && typeof s.config === 'object') {
        fmState.config = Object.assign({}, FM_DEFAULT_CONFIG, s.config);
    } else {
        fmState.config = Object.assign({}, FM_DEFAULT_CONFIG, {
            activeFont: s.activeFont || '',
            uiFontWeight: s.globalFontWeight ? parseInt(s.globalFontWeight, 10) : null,
        });
    }

    if (s.globalConfig && typeof s.globalConfig === 'object') {
        fmState.globalConfig = Object.assign({}, FM_DEFAULT_CONFIG, s.globalConfig);
    } else {
        fmState.globalConfig = Object.assign({}, fmState.config);
    }

    if (Array.isArray(s.schemes)) {
        fmState.schemes = s.schemes.map((sc) => ({
            id: sc.id || 'scheme-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
            name: sc.name || '未命名方案',
            config: Object.assign({}, FM_DEFAULT_CONFIG, sc.config || {}),
            linkedThemes: Array.isArray(sc.linkedThemes) ? sc.linkedThemes : [],
        }));
    } else if (Array.isArray(s.fontPresets)) {
        const legacyRules = Array.isArray(s.autoPresetRules) ? s.autoPresetRules : [];
        fmState.schemes = s.fontPresets.map((p, idx) => {
            const ps = p.settings || {};
            const linked = [];
            legacyRules.forEach((r) => {
                if (r && r.presetName === p.name && r.conditionValue) {
                    linked.push(r.conditionValue.trim());
                }
            });
            return {
                id: 'scheme-imp-' + idx + '-' + Date.now(),
                name: p.name || '预设 ' + (idx + 1),
                config: Object.assign({}, FM_DEFAULT_CONFIG, { activeFont: ps.activeFont || '' }),
                linkedThemes: linked,
            };
        });
    }

    saveBaseListsToStorage();
    saveCurrentSettingsToStorage();
    mountOnlineImportUrls();
    if (typeof onAfterApply === 'function') onAfterApply();
    if (!silent) notify('success', '字体包导入成功！所有字体与配置已生效。');
    return true;
}

export function revokeAllMountedBlobUrls() {
    const stWin = getStWin();
    const URLCtor = stWin.URL || window.URL;
    fmState.mountedBlobUrls.forEach((url) => {
        try { URLCtor.revokeObjectURL(url); } catch (e) {}
    });
    fmState.mountedBlobUrls.clear();
}
