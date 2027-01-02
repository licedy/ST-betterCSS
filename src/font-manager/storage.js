// 模块三：字体管理器 Pro 分层存储层
// 1. 公共资料库（字体列表、在线 @import、字体改名、主题绑定方案、已同步本地字体清单）-> 写入 storage-hub（随 TauriTavern 跨端同步）
// 2. 当前应用的字体与排版状态（当前启用字体、字号/行距/缩进/字重、锁定项、兜底设置）-> 纯浏览器缓存（localStorage），各设备完全独立、绝不随数据同步互相覆盖
// 3. 上传的本地字体文件 -> 统一写入 ST_BetterCSS_Assets_DB（原生 Blob，省 33% 体积）+ 自动同步一份到酒馆 user/files/ 实现双端本地字体自动恢复
// 4. 首次升级按设备执行去重合并（电脑与手机各自旧字体/旧方案自动合并，绝不互相覆盖）

import {
    blobToDataUrl,
    dataUrlToBlob,
    deleteLegacyIndexedDB,
    deleteModuleAsset,
    fetchJsonFileFromStServer,
    getAllModuleAssets,
    getModuleAsset,
    listModuleAssetItemKeys,
    openUnifiedAssetsDB,
    putModuleAsset,
    readLegacyIndexedDBStores,
    uploadJsonFileToStServer,
} from '../shared/asset-store.js';
import { getStDoc, getStWin, notify } from '../shared/env.js';
import {
    getModuleData,
    hasModuleData,
    removeLocalStorageKeysWithBytes,
    setModuleData,
} from '../shared/storage-hub.js';
import { getToolboxUiThemeMode, setToolboxUiThemeMode } from '../shared/theme-sync.js';
import {
    FM_DEFAULT_CONFIG,
    FM_FONT_STORE_NAME,
    FM_INDEXED_DB_NAME,
    FM_LS_KEYS,
    FM_PACK_VERSION,
} from './constants.js';
import { fmState } from './state.js';

const FM_STORAGE_KEY = 'fontManager';
const FM_ASSET_MODULE_ID = 'font-manager';
const FM_SERVER_FONT_MAGIC = 'STBC_LOCAL_FONT_V1';
export const LOCAL_FONT_STATE_KEY = 'stBetterCss_LocalDeviceFontState_v1';

function getLegacyLocalStorage() {
    try {
        return getStWin().localStorage || window.localStorage;
    } catch (e) {
        return null;
    }
}

function stableHashHex(str) {
    let h1 = 0xdeadbeef ^ str.length;
    let h2 = 0x41c6ce57 ^ str.length;
    for (let i = 0; i < str.length; i++) {
        const ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
    const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
    return p1 + p2;
}

function buildServerFontFilename(fontName) {
    return `stbc_font_${stableHashHex(String(fontName || ''))}.json`;
}

function normalizeConfigObj(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
        activeFont: typeof src.activeFont === 'string' ? src.activeFont : '',
        bodyFontSize: src.bodyFontSize ?? null,
        letterSpacing: src.letterSpacing ?? null,
        lineHeight: src.lineHeight ?? null,
        bodyFontWeight: src.bodyFontWeight ?? null,
        bodyTextIndent: src.bodyTextIndent ?? null,
        uiFontWeight: src.uiFontWeight ?? null,
    };
}

function normalizeSchemeObj(sc, idx = 0) {
    const cfg = sc && sc.config && typeof sc.config === 'object' ? sc.config : {};
    return {
        id: (sc && sc.id) || `scheme-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        name: String((sc && sc.name) || `未命名方案 ${idx + 1}`).trim() || `未命名方案 ${idx + 1}`,
        config: normalizeConfigObj({
            activeFont: cfg.activeFont || cfg.chineseFont || '',
            bodyFontSize: cfg.bodyFontSize,
            letterSpacing: cfg.letterSpacing,
            lineHeight: cfg.lineHeight,
            bodyFontWeight: cfg.bodyFontWeight,
            bodyTextIndent: cfg.bodyTextIndent,
            uiFontWeight: cfg.uiFontWeight,
        }),
        linkedThemes: Array.isArray(sc && sc.linkedThemes)
            ? Array.from(new Set(sc.linkedThemes.map((t) => String(t || '').trim()).filter(Boolean)))
            : [],
    };
}

function configSignature(cfg) {
    const n = normalizeConfigObj(cfg);
    return JSON.stringify([
        n.activeFont,
        n.bodyFontSize,
        n.letterSpacing,
        n.lineHeight,
        n.bodyFontWeight,
        n.bodyTextIndent,
        n.uiFontWeight,
    ]);
}

function dedupeStringArray(listA = [], listB = []) {
    const out = [];
    const seen = new Set();
    [...(Array.isArray(listA) ? listA : []), ...(Array.isArray(listB) ? listB : [])].forEach((item) => {
        const s = typeof item === 'string' ? item.trim() : '';
        if (!s || seen.has(s)) return;
        seen.add(s);
        out.push(s);
    });
    return out;
}

function normalizeSyncedFontMeta(raw) {
    if (!raw || typeof raw !== 'object' || !raw.fontName) return null;
    const fontName = String(raw.fontName).trim();
    if (!fontName) return null;
    return {
        fontName,
        fileName: String(raw.fileName || `${fontName}.ttf`),
        fileSize: Number(raw.fileSize) || 0,
        mimeType: String(raw.mimeType || 'font/ttf'),
        serverFileName: String(raw.serverFileName || buildServerFontFilename(fontName)),
        updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    };
}

function mergeSyncedFontMetaList(existingList = [], incomingList = []) {
    const map = new Map();
    [...(Array.isArray(existingList) ? existingList : []), ...(Array.isArray(incomingList) ? incomingList : [])].forEach((item) => {
        const norm = normalizeSyncedFontMeta(item);
        if (!norm) return;
        const prev = map.get(norm.fontName);
        if (!prev || (norm.updatedAt || 0) >= (prev.updatedAt || 0)) {
            map.set(norm.fontName, norm);
        }
    });
    return Array.from(map.values());
}

/**
 * 智能去重合并字体方案列表：
 * - 不同名且不同 ID 的方案 -> 全部保留
 * - 同 ID 或同名且排版配置完全一致 -> 合并 linkedThemes 并集
 * - 同名但排版配置确实不同（例如电脑和手机各有同名方案但参数不同）-> 两条都保留，本机合并项自动标注「(本机合并)」
 */
function mergeSchemesUnion(existingSchemes = [], incomingSchemes = []) {
    const result = (Array.isArray(existingSchemes) ? existingSchemes : []).map((s, i) => normalizeSchemeObj(s, i));
    let addedCount = 0;

    (Array.isArray(incomingSchemes) ? incomingSchemes : []).forEach((rawSc, idx) => {
        const inc = normalizeSchemeObj(rawSc, idx);
        const incSig = configSignature(inc.config);

        const matchById = result.find((r) => r.id === inc.id);
        const matchByName = result.find((r) => r.name === inc.name);
        const target = matchById || matchByName;

        if (!target) {
            result.push(inc);
            addedCount++;
            return;
        }

        if (configSignature(target.config) === incSig) {
            const beforeLen = target.linkedThemes.length;
            target.linkedThemes = dedupeStringArray(target.linkedThemes, inc.linkedThemes);
            if (target.linkedThemes.length > beforeLen) addedCount++;
            return;
        }

        // 同名但配置不同：检查是否已存在配置完全相同的“本机合并”副本，避免重复生成
        const exactSameConfig = result.find((r) => configSignature(r.config) === incSig);
        if (exactSameConfig) {
            exactSameConfig.linkedThemes = dedupeStringArray(exactSameConfig.linkedThemes, inc.linkedThemes);
            return;
        }

        let uniqueName = inc.name.endsWith('(本机合并)') ? inc.name : `${inc.name} (本机合并)`;
        let suffix = 2;
        while (result.some((r) => r.name === uniqueName)) {
            uniqueName = `${inc.name} (本机合并 ${suffix++})`;
        }
        result.push({
            id: `scheme-merge-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            name: uniqueName,
            config: inc.config,
            linkedThemes: inc.linkedThemes,
        });
        addedCount++;
    });

    return { schemes: result, addedCount };
}

function normalizeStringMap(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.entries(raw).forEach(([k, v]) => {
        const key = String(k || '').trim();
        const val = String(v || '').trim();
        if (key && val && val !== key) out[key] = val;
    });
    return out;
}

function normalizeBoolMap(raw) {
    const out = {};
    if (!raw || typeof raw !== 'object') return out;
    Object.entries(raw).forEach(([k, v]) => {
        if (k && v === true) out[String(k)] = true;
    });
    return out;
}

export function getFontDisplayName(fontName) {
    const key = String(fontName || '').trim();
    if (!key) return '';
    const map = fmState.fontDisplayNames;
    if (map && typeof map === 'object' && typeof map[key] === 'string' && map[key].trim()) {
        return map[key].trim();
    }
    return key;
}

// 跨端同步层：仅包含公共资料库（字体库、在线链接、字体别名、方案库、已同步本地字体清单）
function buildSharedLibraryPayloadFromState() {
    return {
        importedFonts: Array.isArray(fmState.importedFonts) ? fmState.importedFonts.slice() : [],
        fontImportUrls: Array.isArray(fmState.fontImportUrls) ? fmState.fontImportUrls.slice() : [],
        fontDisplayNames: normalizeStringMap(fmState.fontDisplayNames),
        schemes: (Array.isArray(fmState.schemes) ? fmState.schemes : []).map((s, i) => normalizeSchemeObj(s, i)),
        syncedLocalFonts: mergeSyncedFontMetaList(fmState.syncedLocalFonts, []),
    };
}

// 本机浏览器缓存层：仅包含本机当前正在应用的字体、排版、锁定项与兜底开关，绝不写入 settings.json
function buildLocalFontStateFromState() {
    return {
        config: normalizeConfigObj(fmState.config),
        globalConfig: normalizeConfigObj(fmState.globalConfig),
        activeSchemeId: fmState.activeSchemeId || null,
        wasAutoLinkedScheme: Boolean(fmState.wasAutoLinkedScheme),
        globalFallbackEnabled: Boolean(fmState.globalFallbackEnabled),
        globalFallbackFont: fmState.globalFallbackFont || '',
        lightweightPerfMode: Boolean(fmState.lightweightPerfMode),
        schemeFontOnly: Boolean(fmState.schemeFontOnly),
        layoutSectionCollapsed: Boolean(fmState.layoutSectionCollapsed),
        schemeSectionCollapsed: Boolean(fmState.schemeSectionCollapsed),
        lockedTypoFields: normalizeBoolMap(fmState.lockedTypoFields),
        updatedAt: Date.now(),
    };
}

function readLocalDeviceFontState() {
    const storage = getLegacyLocalStorage();
    if (!storage) return null;
    try {
        const raw = storage.getItem(LOCAL_FONT_STATE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (e) {
        return null;
    }
}

function persistLocalDeviceFontState(explicitPayload = null) {
    const storage = getLegacyLocalStorage();
    if (!storage) return;
    try {
        const payload = explicitPayload && typeof explicitPayload === 'object'
            ? explicitPayload
            : buildLocalFontStateFromState();
        storage.setItem(LOCAL_FONT_STATE_KEY, JSON.stringify(payload));
    } catch (e) {
        console.error('[ST-betterCSS][FontManager] persistLocalDeviceFontState error:', e);
    }
}

export function snapshotLocalDeviceFontState() {
    persistLocalDeviceFontState();
}

function persistSharedFmLibrary() {
    try {
        setModuleData(FM_STORAGE_KEY, buildSharedLibraryPayloadFromState());
    } catch (e) {
        console.error('[ST-betterCSS][FontManager] persistSharedFmLibrary error:', e);
    }
}

export function initializeIndexedDB() {
    return openUnifiedAssetsDB();
}

function createOptimalFontUrl(fontDataUrlOrBlob) {
    const stWin = getStWin();
    const URLCtor = stWin.URL || window.URL;
    const BlobCtor = stWin.Blob || window.Blob;
    if (fontDataUrlOrBlob instanceof Blob || (BlobCtor && fontDataUrlOrBlob instanceof BlobCtor)) {
        return { url: URLCtor.createObjectURL(fontDataUrlOrBlob), isBlobUrl: true };
    }
    const blob = dataUrlToBlob(fontDataUrlOrBlob, 'font/ttf');
    if (blob) {
        return { url: URLCtor.createObjectURL(blob), isBlobUrl: true };
    }
    return { url: fontDataUrlOrBlob, isBlobUrl: false };
}

async function uploadFontRecordToServer(fontName, blobOrDataUrl, fileName, fileSize) {
    try {
        const dataUrl = typeof blobOrDataUrl === 'string' && blobOrDataUrl.startsWith('data:')
            ? blobOrDataUrl
            : await blobToDataUrl(blobOrDataUrl);
        if (!dataUrl) return null;

        const serverFileName = buildServerFontFilename(fontName);
        const mimeType = (blobOrDataUrl && typeof blobOrDataUrl === 'object' && blobOrDataUrl.type) || 'font/ttf';
        const ok = await uploadJsonFileToStServer(serverFileName, {
            magic: FM_SERVER_FONT_MAGIC,
            fontName,
            fileName: fileName || `${fontName}.ttf`,
            fileSize: fileSize || 0,
            mimeType,
            dataUrl,
            updatedAt: Date.now(),
        });
        if (!ok) return null;
        return {
            fontName,
            fileName: fileName || `${fontName}.ttf`,
            fileSize: fileSize || 0,
            mimeType,
            serverFileName,
            updatedAt: Date.now(),
        };
    } catch (e) {
        return null;
    }
}

export async function saveLocalFontToIndexedDB(fontName, fontDataUrlOrBlob, fileName, fileSize, options = {}) {
    const skipServerUpload = Boolean(options.skipServerUpload);
    const blob = dataUrlToBlob(fontDataUrlOrBlob, 'font/ttf');
    const mimeType = (blob && blob.type) || 'font/ttf';
    const serverFileName = options.serverFileName || buildServerFontFilename(fontName);

    await putModuleAsset(FM_ASSET_MODULE_ID, fontName, {
        fontName,
        blob: blob || null,
        fontDataUrl: blob ? null : fontDataUrlOrBlob,
        fileName: fileName || `${fontName}.ttf`,
        fileSize: fileSize || (blob ? blob.size : 0),
        mimeType,
        serverFileName,
        timestamp: Date.now(),
    });

    if (!skipServerUpload) {
        const uploadedMeta = await uploadFontRecordToServer(fontName, blob || fontDataUrlOrBlob, fileName, fileSize || (blob ? blob.size : 0));
        if (uploadedMeta) {
            fmState.syncedLocalFonts = mergeSyncedFontMetaList(fmState.syncedLocalFonts, [uploadedMeta]);
            persistSharedFmLibrary();
        }
    }

    return true;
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

const mountingFontPromises = new Map();

function upgradeLegacyRecordToBlobIfNeeded(fontName, rec) {
    if (!rec || rec.blob || typeof rec.fontDataUrl !== 'string' || !rec.fontDataUrl.startsWith('data:')) {
        return null;
    }
    const blob = dataUrlToBlob(rec.fontDataUrl, rec.mimeType || 'font/ttf');
    if (!blob) return null;
    putModuleAsset(FM_ASSET_MODULE_ID, fontName, {
        fontName,
        blob,
        fontDataUrl: null,
        fileName: rec.fileName || `${fontName}.ttf`,
        fileSize: rec.fileSize || blob.size,
        mimeType: rec.mimeType || blob.type || 'font/ttf',
        serverFileName: rec.serverFileName || buildServerFontFilename(fontName),
        timestamp: rec.timestamp || Date.now(),
    }).catch(() => {});
    return blob;
}

export function collectEssentialFontNames() {
    const names = new Set();
    const addName = (raw) => {
        const s = typeof raw === 'string' ? raw.trim() : '';
        if (s) names.add(s);
    };
    addName(fmState.config && fmState.config.activeFont);
    addName(fmState.globalConfig && fmState.globalConfig.activeFont);
    addName(fmState.globalFallbackFont);
    (Array.isArray(fmState.schemes) ? fmState.schemes : []).forEach((sc) => {
        if (sc && sc.config) addName(sc.config.activeFont);
    });
    return names;
}

export function ensureLocalFontMounted(fontName) {
    const clean = typeof fontName === 'string' ? fontName.trim() : '';
    if (!clean || fmState.mountedBlobUrls.has(clean)) {
        return Promise.resolve(false);
    }
    if (mountingFontPromises.has(clean)) {
        return mountingFontPromises.get(clean);
    }
    const task = (async () => {
        try {
            const rec = await getModuleAsset(FM_ASSET_MODULE_ID, clean);
            if (!rec) return false;
            const upgradedBlob = upgradeLegacyRecordToBlobIfNeeded(clean, rec);
            const rawSource = rec.blob || upgradedBlob || rec.fontDataUrl;
            if (!rawSource) return false;
            mountSingleLocalFontToPage(clean, rawSource, rec.fileName, rec.fileSize);
            return true;
        } catch (e) {
            return false;
        } finally {
            mountingFontPromises.delete(clean);
        }
    })();
    mountingFontPromises.set(clean, task);
    return task;
}

export async function ensureAllLocalFontsMounted() {
    if (fmState.allLocalFontsMounted) return false;
    try {
        const itemKeys = await listModuleAssetItemKeys(FM_ASSET_MODULE_ID);
        const unmounted = itemKeys.filter((k) => k && !fmState.mountedBlobUrls.has(k));
        if (unmounted.length > 0) {
            await Promise.all(unmounted.map((k) => ensureLocalFontMounted(k)));
        }
        fmState.allLocalFontsMounted = true;
        return unmounted.length > 0;
    } catch (e) {
        return false;
    }
}

export async function loadLocalFontsFromIndexedDB() {
    try {
        const itemKeys = await listModuleAssetItemKeys(FM_ASSET_MODULE_ID);
        const syncedList = Array.isArray(fmState.syncedLocalFonts) ? fmState.syncedLocalFonts : [];
        const syncedMap = new Map();
        syncedList.forEach((m) => {
            if (m && m.fontName) syncedMap.set(m.fontName, m);
        });

        fmState.localFonts = [];
        itemKeys.forEach((fontName) => {
            if (!fontName) return;
            const syncedMeta = syncedMap.get(fontName);
            if (!fmState.importedFonts.includes(fontName)) {
                fmState.importedFonts.unshift(fontName);
            }
            fmState.localFonts.push({
                fontName,
                fileName: (syncedMeta && syncedMeta.fileName) || fontName,
                fileSize: (syncedMeta && syncedMeta.fileSize) || 0,
                isLocal: true,
            });
        });

        // 按需挂载：首屏仅从 IndexedDB 读取当前启用字体、兜底字体与各方案绑定字体，避免一次反序列化全部大体积闲置字体
        const essentialSet = collectEssentialFontNames();
        const keysToMountNow = itemKeys.filter((k) => essentialSet.has(k));
        if (keysToMountNow.length > 0) {
            await Promise.all(keysToMountNow.map((k) => ensureLocalFontMounted(k)));
        }
        fmState.allLocalFontsMounted = keysToMountNow.length >= itemKeys.length;
    } catch (e) {
        console.warn('[ST-betterCSS][FontManager] loadLocalFontsFromIndexedDB failed:', e);
    }
}

export async function reconcileServerSyncedLocalFontsIdle() {
    if (!fmState.isInitialized) return false;
    try {
        const itemKeys = await listModuleAssetItemKeys(FM_ASSET_MODULE_ID);
        const localNameSet = new Set(itemKeys);
        const syncedList = Array.isArray(fmState.syncedLocalFonts) ? fmState.syncedLocalFonts : [];
        const essentialSet = collectEssentialFontNames();

        let pulledAny = false;
        for (const meta of syncedList) {
            if (!fmState.isInitialized) return false;
            if (!meta || !meta.fontName || localNameSet.has(meta.fontName)) continue;
            const remote = await fetchJsonFileFromStServer(meta.serverFileName || buildServerFontFilename(meta.fontName));
            if (remote && remote.magic === FM_SERVER_FONT_MAGIC && remote.dataUrl) {
                const blob = dataUrlToBlob(remote.dataUrl, remote.mimeType || meta.mimeType || 'font/ttf');
                if (blob) {
                    const resolvedFileName = remote.fileName || meta.fileName || `${meta.fontName}.ttf`;
                    const resolvedFileSize = remote.fileSize || meta.fileSize || blob.size;
                    await saveLocalFontToIndexedDB(
                        meta.fontName,
                        blob,
                        resolvedFileName,
                        resolvedFileSize,
                        { skipServerUpload: true, serverFileName: meta.serverFileName }
                    );
                    if (!fmState.importedFonts.includes(meta.fontName)) {
                        fmState.importedFonts.unshift(meta.fontName);
                    }
                    const existIdx = fmState.localFonts.findIndex((f) => f.fontName === meta.fontName);
                    const localMeta = {
                        fontName: meta.fontName,
                        fileName: resolvedFileName,
                        fileSize: resolvedFileSize,
                        isLocal: true,
                    };
                    if (existIdx >= 0) fmState.localFonts[existIdx] = localMeta;
                    else fmState.localFonts.unshift(localMeta);

                    if (fmState.allLocalFontsMounted || essentialSet.has(meta.fontName)) {
                        mountSingleLocalFontToPage(meta.fontName, blob, resolvedFileName, resolvedFileSize);
                    } else {
                        fmState.allLocalFontsMounted = false;
                    }
                    localNameSet.add(meta.fontName);
                    pulledAny = true;
                }
            }
        }

        const syncedNameSet = new Set(syncedList.map((m) => m && m.fontName).filter(Boolean));
        let uploadedAny = false;
        for (const fontName of itemKeys) {
            if (!fmState.isInitialized) return false;
            if (!fontName || syncedNameSet.has(fontName)) continue;
            const rec = await getModuleAsset(FM_ASSET_MODULE_ID, fontName);
            const rawSource = rec && (rec.blob || rec.fontDataUrl);
            if (!rawSource) continue;
            upgradeLegacyRecordToBlobIfNeeded(fontName, rec);
            const uploaded = await uploadFontRecordToServer(fontName, rawSource, rec.fileName, rec.fileSize);
            if (uploaded) {
                fmState.syncedLocalFonts = mergeSyncedFontMetaList(fmState.syncedLocalFonts, [uploaded]);
                syncedNameSet.add(fontName);
                uploadedAny = true;
            }
        }

        // 仅在确实发生跨端字体拉取或补传时才写回 settings.json，彻底消除每次启动的无意义写盘
        if (pulledAny || uploadedAny) {
            persistSharedFmLibrary();
        }
        return pulledAny || uploadedAny;
    } catch (e) {
        return false;
    }
}

export async function getAllFullLocalFontsFromIDB() {
    try {
        const records = await getAllModuleAssets(FM_ASSET_MODULE_ID);
        const out = [];
        for (let i = 0; i < records.length; i++) {
            const rec = records[i];
            const fontName = rec && (rec.fontName || rec.itemKey);
            if (!fontName) continue;
            const source = rec.blob || rec.fontDataUrl;
            const dataUrl = await blobToDataUrl(source);
            if (dataUrl) {
                out.push({
                    fontName,
                    fontDataUrl: dataUrl,
                    fileName: rec.fileName || `${fontName}.ttf`,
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
    fmState.syncedLocalFonts = (fmState.syncedLocalFonts || []).filter((f) => f && f.fontName !== fontName);

    await deleteModuleAsset(FM_ASSET_MODULE_ID, fontName);
    persistSharedFmLibrary();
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

// 保存公共字体库与方案库（跨端同步）
export function saveBaseListsToStorage() {
    persistSharedFmLibrary();
}

// 保存本机当前启用的字体、排版与锁定项（仅存本机浏览器缓存，绝不参与跨端同步覆盖）
export function saveCurrentSettingsToStorage() {
    persistLocalDeviceFontState();
}

export function saveUiThemeMode(mode) {
    fmState.uiTheme = setToolboxUiThemeMode(mode);
}

function applyActiveFontStateFromSource(src) {
    if (!src || typeof src !== 'object') return;
    fmState.layoutSectionCollapsed = Boolean(src.layoutSectionCollapsed);
    fmState.schemeSectionCollapsed = Boolean(src.schemeSectionCollapsed);
    fmState.lockedTypoFields = normalizeBoolMap(src.lockedTypoFields);
    if (src.globalFallbackEnabled !== undefined) fmState.globalFallbackEnabled = Boolean(src.globalFallbackEnabled);
    fmState.globalFallbackFont = typeof src.globalFallbackFont === 'string' ? src.globalFallbackFont : '';
    if (src.lightweightPerfMode !== undefined) fmState.lightweightPerfMode = Boolean(src.lightweightPerfMode);
    if (src.schemeFontOnly !== undefined) fmState.schemeFontOnly = Boolean(src.schemeFontOnly);
    fmState.activeSchemeId = src.activeSchemeId || null;
    if (src.wasAutoLinkedScheme !== undefined) fmState.wasAutoLinkedScheme = Boolean(src.wasAutoLinkedScheme);

    fmState.config = normalizeConfigObj(src.config);
    fmState.globalConfig = src.globalConfig ? normalizeConfigObj(src.globalConfig) : Object.assign({}, fmState.config);
}

export function loadAllSettingsFromStorage() {
    try {
        fmState.uiTheme = getToolboxUiThemeMode();
        const stored = getModuleData(FM_STORAGE_KEY, null);

        // 1. 公共字体库与方案库从跨端同步库读取
        if (stored && typeof stored === 'object') {
            if (Array.isArray(stored.importedFonts)) fmState.importedFonts = stored.importedFonts.slice();
            if (Array.isArray(stored.fontImportUrls)) fmState.fontImportUrls = stored.fontImportUrls.slice();
            fmState.fontDisplayNames = normalizeStringMap(stored.fontDisplayNames);
            if (Array.isArray(stored.schemes)) {
                fmState.schemes = stored.schemes.map((sc, i) => normalizeSchemeObj(sc, i));
            } else {
                fmState.schemes = [];
            }
            fmState.syncedLocalFonts = mergeSyncedFontMetaList(stored.syncedLocalFonts, []);
        }

        // 2. 当前应用的字体与排版状态严格从本机浏览器缓存读取（不受跨端同步覆盖）
        const localState = readLocalDeviceFontState();
        if (localState) {
            applyActiveFontStateFromSource(localState);
        } else if (stored && typeof stored === 'object' && (stored.config || stored.globalConfig || stored.globalFallbackFont || stored.activeSchemeId)) {
            // 首次从旧版升级或新设备首启：平滑承接一次初始值，随后立刻锁定在本机浏览器缓存中
            applyActiveFontStateFromSource(stored);
            persistLocalDeviceFontState();
        }
    } catch (e) {
        console.error('[ST-betterCSS][FontManager] loadAllSettingsFromStorage error:', e);
    }
}

// ---------- 一次性按设备旧数据无感去重合并（支持电脑 + 手机两份旧数据完整合二为一） ----------

function readLegacyFontManagerLocalStorage() {
    const storage = getLegacyLocalStorage();
    if (!storage) return null;

    const allKnownKeys = [
        FM_LS_KEYS.IMPORTED_FONTS,
        FM_LS_KEYS.IMPORT_URLS,
        FM_LS_KEYS.CURRENT_CONFIG,
        FM_LS_KEYS.GLOBAL_CONFIG,
        FM_LS_KEYS.ACTIVE_SCHEME_ID,
        FM_LS_KEYS.WAS_AUTO_LINKED,
        FM_LS_KEYS.GLOBAL_FALLBACK_ENABLED,
        FM_LS_KEYS.GLOBAL_FALLBACK_FONT,
        FM_LS_KEYS.SCHEME_FONT_ONLY,
        FM_LS_KEYS.SCHEMES,
        FM_LS_KEYS.LEGACY_SCHEMES,
        FM_LS_KEYS.LEGACY_PRESETS,
        FM_LS_KEYS.LEGACY_RULES,
        'fmPro_currentConfig_v23',
        'fmPro_currentConfig_v21',
        'fontManagerActiveFont',
        'fontManagerGlobalFontWeight',
    ];

    const hasAny = allKnownKeys.some((k) => {
        try { return storage.getItem(k) !== null; } catch (e) { return false; }
    });
    if (!hasAny) return null;

    const safeJson = (key, fallback) => {
        try {
            const raw = storage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (e) {
            return fallback;
        }
    };

    const importedFonts = Array.isArray(safeJson(FM_LS_KEYS.IMPORTED_FONTS, [])) ? safeJson(FM_LS_KEYS.IMPORTED_FONTS, []) : [];
    const fontImportUrls = Array.isArray(safeJson(FM_LS_KEYS.IMPORT_URLS, [])) ? safeJson(FM_LS_KEYS.IMPORT_URLS, []) : [];

    const savedCfgRaw =
        storage.getItem(FM_LS_KEYS.CURRENT_CONFIG) ||
        storage.getItem('fmPro_currentConfig_v23') ||
        storage.getItem('fmPro_currentConfig_v21');
    let config = normalizeConfigObj(FM_DEFAULT_CONFIG);
    if (savedCfgRaw) {
        try { config = normalizeConfigObj(JSON.parse(savedCfgRaw)); } catch (e) {}
    } else {
        const legacyActive = storage.getItem('fontManagerActiveFont') || '';
        const legacyWeight = parseInt(storage.getItem('fontManagerGlobalFontWeight') || '', 10);
        config = normalizeConfigObj({
            activeFont: legacyActive,
            uiFontWeight: !isNaN(legacyWeight) ? legacyWeight : null,
        });
    }

    const savedGlobalRaw = storage.getItem(FM_LS_KEYS.GLOBAL_CONFIG);
    let globalConfig = Object.assign({}, config);
    if (savedGlobalRaw) {
        try { globalConfig = normalizeConfigObj(JSON.parse(savedGlobalRaw)); } catch (e) {}
    }

    let schemes = [];
    const savedSchemes = safeJson(FM_LS_KEYS.SCHEMES, null);
    if (Array.isArray(savedSchemes)) {
        schemes = savedSchemes.map((sc, i) => normalizeSchemeObj(sc, i));
    } else {
        const legacyV20 = safeJson(FM_LS_KEYS.LEGACY_SCHEMES, []);
        const legacyV13 = safeJson(FM_LS_KEYS.LEGACY_PRESETS, []);
        const legacyRules = safeJson(FM_LS_KEYS.LEGACY_RULES, []);
        if (Array.isArray(legacyV20) && legacyV20.length > 0) {
            schemes = legacyV20.map((sc, i) => normalizeSchemeObj(sc, i));
        } else if (Array.isArray(legacyV13) && legacyV13.length > 0) {
            schemes = legacyV13.map((p, idx) => {
                const s = p.settings || {};
                const linked = [];
                if (Array.isArray(legacyRules)) {
                    legacyRules.forEach((r) => {
                        if (r && r.presetName === p.name && r.conditionValue) {
                            linked.push(r.conditionValue.trim());
                        }
                    });
                }
                return normalizeSchemeObj({
                    id: `scheme-mig-${idx}-${Date.now()}`,
                    name: p.name || `方案 ${idx + 1}`,
                    config: { activeFont: s.activeFont || '' },
                    linkedThemes: linked,
                }, idx);
            });
        }
    }

    return {
        importedFonts,
        fontImportUrls,
        config,
        globalConfig,
        activeSchemeId: storage.getItem(FM_LS_KEYS.ACTIVE_SCHEME_ID) || null,
        wasAutoLinkedScheme: safeJson(FM_LS_KEYS.WAS_AUTO_LINKED, false),
        globalFallbackEnabled: safeJson(FM_LS_KEYS.GLOBAL_FALLBACK_ENABLED, false),
        globalFallbackFont: storage.getItem(FM_LS_KEYS.GLOBAL_FALLBACK_FONT) || '',
        schemeFontOnly: safeJson(FM_LS_KEYS.SCHEME_FONT_ONLY, false),
        schemes,
    };
}

function mergeConfigKeepNonEmpty(existingCfg, incomingCfg) {
    const a = normalizeConfigObj(existingCfg);
    const b = normalizeConfigObj(incomingCfg);
    return {
        activeFont: a.activeFont || b.activeFont || '',
        bodyFontSize: a.bodyFontSize !== null ? a.bodyFontSize : b.bodyFontSize,
        letterSpacing: a.letterSpacing !== null ? a.letterSpacing : b.letterSpacing,
        lineHeight: a.lineHeight !== null ? a.lineHeight : b.lineHeight,
        bodyFontWeight: a.bodyFontWeight !== null ? a.bodyFontWeight : b.bodyFontWeight,
        bodyTextIndent: a.bodyTextIndent !== null ? a.bodyTextIndent : b.bodyTextIndent,
        uiFontWeight: a.uiFontWeight !== null ? a.uiFontWeight : b.uiFontWeight,
    };
}

export async function migrateFontManagerLegacy() {
    const legacyLs = readLegacyFontManagerLocalStorage();
    const legacyDbData = await readLegacyIndexedDBStores(FM_INDEXED_DB_NAME, [FM_FONT_STORE_NAME]);
    const legacyFontRecords =
        legacyDbData && Array.isArray(legacyDbData[FM_FONT_STORE_NAME])
            ? legacyDbData[FM_FONT_STORE_NAME].map((entry) => entry && entry.value).filter((r) => r && r.fontName && r.fontDataUrl)
            : [];

    if (!legacyLs && legacyFontRecords.length === 0) {
        return { migrated: false };
    }

    const hadExistingUnified = hasModuleData(FM_STORAGE_KEY);
    const existing = getModuleData(FM_STORAGE_KEY, null) || {};
    const existingImported = Array.isArray(existing.importedFonts) ? existing.importedFonts : [];
    const existingUrls = Array.isArray(existing.fontImportUrls) ? existing.fontImportUrls : [];
    const existingSchemes = Array.isArray(existing.schemes) ? existing.schemes : [];
    const existingSyncedFonts = Array.isArray(existing.syncedLocalFonts) ? existing.syncedLocalFonts : [];

    // 1. 合并本地字体文件（从旧 fontManagerDB -> 统一 ST_BetterCSS_Assets_DB + 同步上传至 user/files/）
    let migratedLocalFontsCount = 0;
    const newlyUploadedMetas = [];
    const legacyFontNames = [];

    for (const rec of legacyFontRecords) {
        const fontName = String(rec.fontName).trim();
        if (!fontName) continue;
        legacyFontNames.push(fontName);

        const existingAsset = await getModuleAsset(FM_ASSET_MODULE_ID, fontName);
        const alreadyInSynced = existingSyncedFonts.some((m) => m && m.fontName === fontName);

        if (!existingAsset) {
            const blob = dataUrlToBlob(rec.fontDataUrl, 'font/ttf');
            await putModuleAsset(FM_ASSET_MODULE_ID, fontName, {
                fontName,
                blob: blob || null,
                fontDataUrl: blob ? null : rec.fontDataUrl,
                fileName: rec.fileName || `${fontName}.ttf`,
                fileSize: rec.fileSize || (blob ? blob.size : 0),
                mimeType: (blob && blob.type) || 'font/ttf',
                serverFileName: buildServerFontFilename(fontName),
                timestamp: rec.timestamp || Date.now(),
            });
            migratedLocalFontsCount++;
        }

        if (!alreadyInSynced) {
            const uploadedMeta = await uploadFontRecordToServer(
                fontName,
                rec.fontDataUrl,
                rec.fileName || `${fontName}.ttf`,
                rec.fileSize || 0
            );
            if (uploadedMeta) {
                newlyUploadedMetas.push(uploadedMeta);
            }
        }
    }

    // 2. 去重合并结构化配置、在线链接与字体方案
    const nextImportedFonts = dedupeStringArray(
        dedupeStringArray(existingImported, legacyLs ? legacyLs.importedFonts : []),
        legacyFontNames
    );
    const nextImportUrls = dedupeStringArray(existingUrls, legacyLs ? legacyLs.fontImportUrls : []);
    const schemeMerge = mergeSchemesUnion(existingSchemes, legacyLs ? legacyLs.schemes : []);
    const nextSyncedLocalFonts = mergeSyncedFontMetaList(existingSyncedFonts, newlyUploadedMetas);

    const nextPayload = {
        importedFonts: nextImportedFonts,
        fontImportUrls: nextImportUrls,
        fontDisplayNames: normalizeStringMap(existing.fontDisplayNames),
        schemes: schemeMerge.schemes,
        syncedLocalFonts: nextSyncedLocalFonts,
    };

    setModuleData(FM_STORAGE_KEY, nextPayload);

    // 若本机尚未建立浏览器本地字体缓存，用本机旧记录初始化本地缓存（绝不覆盖已有本机记忆）
    if (!readLocalDeviceFontState() && legacyLs) {
        persistLocalDeviceFontState({
            config: normalizeConfigObj(legacyLs.config),
            globalConfig: normalizeConfigObj(legacyLs.globalConfig),
            activeSchemeId: legacyLs.activeSchemeId || null,
            wasAutoLinkedScheme: Boolean(legacyLs.wasAutoLinkedScheme),
            globalFallbackEnabled: Boolean(legacyLs.globalFallbackEnabled),
            globalFallbackFont: legacyLs.globalFallbackFont || '',
            schemeFontOnly: Boolean(legacyLs.schemeFontOnly),
            layoutSectionCollapsed: false,
            schemeSectionCollapsed: false,
            lockedTypoFields: {},
            updatedAt: Date.now(),
        });
    }

    const addedFonts = Math.max(0, nextImportedFonts.length - existingImported.length);
    const addedUrls = Math.max(0, nextImportUrls.length - existingUrls.length);
    const parts = [];
    if (migratedLocalFontsCount > 0) parts.push(`${migratedLocalFontsCount} 个本地字体`);
    if (schemeMerge.addedCount > 0) parts.push(`${schemeMerge.addedCount} 个方案`);
    if (addedUrls > 0) parts.push(`${addedUrls} 条在线链接`);
    if (parts.length === 0 && addedFonts > 0) parts.push(`${addedFonts} 个字体项`);

    const changed =
        !hadExistingUnified ||
        migratedLocalFontsCount > 0 ||
        schemeMerge.addedCount > 0 ||
        addedFonts > 0 ||
        addedUrls > 0 ||
        newlyUploadedMetas.length > 0;

    return {
        migrated: changed,
        summary: parts.length > 0 ? `合并 ${parts.join('、')}` : (hadExistingUnified ? '' : '配置已迁入统一同步库'),
    };
}

/**
 * 清理旧版独立字体管理脚本遗留的纯临时网络 CSS 缓存（如 fmPro_importCssCache，可达数 MB）：
 * 这些键仅用于旧脚本缓存远程 @import CSS 文本，不含任何用户字体或排版配置，本插件从不读写，可随时安全清除。
 */
export function purgeObsoleteFontManagerCaches() {
    const storage = getLegacyLocalStorage();
    if (!storage) return { count: 0, bytes: 0 };

    const targets = ['fmPro_importCssCache'];
    try {
        for (let i = 0; i < storage.length; i++) {
            const k = storage.key(i);
            if (!k) continue;
            if (/^(?:fmPro_|fontManager).*cache/i.test(k)) {
                targets.push(k);
            }
        }
    } catch (e) {}

    return removeLocalStorageKeysWithBytes(targets, storage);
}

export async function cleanupFontManagerLegacy(options = {}) {
    const localStorageOnly = Boolean(options && options.localStorageOnly);
    let count = 0;
    let bytes = 0;
    const storage = getLegacyLocalStorage();
    if (storage) {
        const legacyKeys = [
            ...Object.values(FM_LS_KEYS),
            'fmPro_importCssCache',
            'fmPro_currentConfig_v23',
            'fmPro_currentConfig_v21',
            'fontManagerActiveFont',
            'fontManagerGlobalFontWeight',
        ];
        // 本插件所有配置已完全迁入 storage-hub，绝不写入 fmPro_* 或 fontManager*，扫描一并清干净旧脚本残留
        try {
            for (let i = 0; i < storage.length; i++) {
                const k = storage.key(i);
                if (!k) continue;
                if (k.startsWith('fmPro_') || k.startsWith('fontManager')) {
                    legacyKeys.push(k);
                }
            }
        } catch (e) {}
        const res = removeLocalStorageKeysWithBytes(legacyKeys, storage);
        count += res.count;
        bytes += res.bytes;
    }
    if (!localStorageOnly) {
        const deletedDb = await deleteLegacyIndexedDB(FM_INDEXED_DB_NAME);
        if (deletedDb) count++;
    }
    return { count, bytes };
}

// ---------- 单模块导出/导入（100% 保留 v2.5.0 字体包格式兼容） ----------

export async function buildFontManagerBackupPayload(includeLocalFonts = true) {
    const fullLocalFonts = includeLocalFonts ? await getAllFullLocalFontsFromIDB() : [];
    return {
        version: FM_PACK_VERSION,
        timestamp: new Date().toISOString(),
        settings: {
            uiTheme: getToolboxUiThemeMode(),
            importedFontFamilies: fmState.importedFonts.slice(),
            fontImportUrls: fmState.fontImportUrls.slice(),
            fontDisplayNames: normalizeStringMap(fmState.fontDisplayNames),
            layoutSectionCollapsed: Boolean(fmState.layoutSectionCollapsed),
            schemeSectionCollapsed: Boolean(fmState.schemeSectionCollapsed),
            lockedTypoFields: normalizeBoolMap(fmState.lockedTypoFields),
            activeFont: fmState.config.activeFont || null,
            globalFallbackEnabled: fmState.globalFallbackEnabled,
            globalFallbackFont: fmState.globalFallbackFont,
            lightweightPerfMode: Boolean(fmState.lightweightPerfMode),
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
        fmState.importedFonts = dedupeStringArray(fmState.importedFonts, s.importedFontFamilies);
    }
    if (Array.isArray(s.fontImportUrls)) {
        fmState.fontImportUrls = dedupeStringArray(fmState.fontImportUrls, s.fontImportUrls);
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

    if (s.fontDisplayNames && typeof s.fontDisplayNames === 'object') {
        fmState.fontDisplayNames = Object.assign({}, normalizeStringMap(fmState.fontDisplayNames), normalizeStringMap(s.fontDisplayNames));
    }
    if (s.layoutSectionCollapsed !== undefined) fmState.layoutSectionCollapsed = Boolean(s.layoutSectionCollapsed);
    if (s.schemeSectionCollapsed !== undefined) fmState.schemeSectionCollapsed = Boolean(s.schemeSectionCollapsed);
    if (s.lockedTypoFields && typeof s.lockedTypoFields === 'object') {
        fmState.lockedTypoFields = normalizeBoolMap(s.lockedTypoFields);
    }
    if (s.globalFallbackEnabled !== undefined) fmState.globalFallbackEnabled = Boolean(s.globalFallbackEnabled);
    if (s.globalFallbackFont !== undefined) fmState.globalFallbackFont = s.globalFallbackFont || '';
    if (s.lightweightPerfMode !== undefined) fmState.lightweightPerfMode = Boolean(s.lightweightPerfMode);
    if (s.schemeFontOnly !== undefined) fmState.schemeFontOnly = Boolean(s.schemeFontOnly);

    if (s.config && typeof s.config === 'object') {
        fmState.config = normalizeConfigObj(s.config);
    } else if (s.activeFont || s.globalFontWeight) {
        fmState.config = normalizeConfigObj({
            activeFont: s.activeFont || '',
            uiFontWeight: s.globalFontWeight ? parseInt(s.globalFontWeight, 10) : null,
        });
    }

    if (s.globalConfig && typeof s.globalConfig === 'object') {
        fmState.globalConfig = normalizeConfigObj(s.globalConfig);
    } else {
        fmState.globalConfig = Object.assign({}, fmState.config);
    }

    if (Array.isArray(s.schemes)) {
        const merged = mergeSchemesUnion(fmState.schemes, s.schemes);
        fmState.schemes = merged.schemes;
    } else if (Array.isArray(s.fontPresets)) {
        const legacyRules = Array.isArray(s.autoPresetRules) ? s.autoPresetRules : [];
        const converted = s.fontPresets.map((p, idx) => {
            const ps = p.settings || {};
            const linked = [];
            legacyRules.forEach((r) => {
                if (r && r.presetName === p.name && r.conditionValue) {
                    linked.push(r.conditionValue.trim());
                }
            });
            return normalizeSchemeObj({
                id: `scheme-imp-${idx}-${Date.now()}`,
                name: p.name || `预设 ${idx + 1}`,
                config: { activeFont: ps.activeFont || '' },
                linkedThemes: linked,
            }, idx);
        });
        const merged = mergeSchemesUnion(fmState.schemes, converted);
        fmState.schemes = merged.schemes;
    }

    persistSharedFmLibrary();
    persistLocalDeviceFontState();
    mountOnlineImportUrls();
    if (typeof onAfterApply === 'function') onAfterApply();
    if (!silent) notify('success', '字体包导入成功！字体库与方案已同步，当前启用字体已保存到本机缓存。');
    return true;
}

export function revokeAllMountedBlobUrls() {
    const stWin = getStWin();
    const URLCtor = stWin.URL || window.URL;
    fmState.mountedBlobUrls.forEach((url) => {
        try { URLCtor.revokeObjectURL(url); } catch (e) {}
    });
    fmState.mountedBlobUrls.clear();
    fmState.allLocalFontsMounted = false;
}
