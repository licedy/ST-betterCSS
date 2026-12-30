// 模块一：美化配方分层存储层
// 1. 本地缓存位于统一资产库 ST_BetterCSS_Assets_DB（bgm_overrides / bgm_presets / bgm_blobs）
// 2. 跨端同步清单 user/files/ST_BGM_Sync_Manifest_v8.json 与图片目录 user/images/bgm_theme_assets/ 仅同步「美化配方库（presets）」
// 3. 每个主题“当前激活套用哪套配方”（bgm_overrides 指针）仅保留在本机浏览器缓存中，绝不随跨端同步互相覆盖
// 4. 首次升级自动无感合并旧库 ST_BGM_Theme_DB 中的全部预设、指针与离线图片 Blob

import {
    deleteLegacyIndexedDB,
    openUnifiedAssetsDB,
    readLegacyIndexedDBStores,
    STORE_BGM_BLOBS,
    STORE_BGM_OVERRIDES,
    STORE_BGM_PRESETS,
} from '../shared/asset-store.js';
import { getStRequestHeaders, getStWin } from '../shared/env.js';
import { normalizeThemeKey } from '../shared/utils.js';
import {
    DB_NAME as LEGACY_BGM_DB_NAME,
    LEGACY_MANIFEST_FILENAME,
    STORE_OVERRIDES as LEGACY_STORE_OVERRIDES,
    STORE_PRESETS as LEGACY_STORE_PRESETS,
    STORE_PRESET_BLOBS as LEGACY_STORE_PRESET_BLOBS,
    SYNC_IMAGE_FOLDER,
    SYNC_MANIFEST_FILENAME,
} from './constants.js';

let isNukingDB = false;
let syncTimer = null;

export function getIsNukingDB() {
    return isNukingDB;
}

export function setIsNukingDB(val) {
    isNukingDB = !!val;
}

export async function uploadImageToStServer(file) {
    try {
        const base64Data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const res = String(reader.result || '');
                const commaIdx = res.indexOf(',');
                resolve(commaIdx !== -1 ? res.slice(commaIdx + 1) : res);
            };
            reader.onerror = reject;
            reader.readAsDataURL(file);
        });
        const extMatch = (file.name || '').match(/\.([a-zA-Z0-9]+)$/);
        const format = extMatch ? extMatch[1].toLowerCase() : 'png';
        const resp = await fetch('/api/images/upload', {
            method: 'POST',
            headers: getStRequestHeaders(),
            body: JSON.stringify({
                image: base64Data,
                format: format,
                ch_name: SYNC_IMAGE_FOLDER,
            }),
        });
        if (resp.ok) {
            const resJson = await resp.json();
            if (resJson && resJson.path) return resJson.path;
        }
    } catch (e) {}
    return file;
}

export function normalizePointerData(raw, expectedThemeName = '') {
    const cleanExpected = normalizeThemeKey(expectedThemeName);
    if (!raw || typeof raw !== 'object') {
        return {
            themeName: cleanExpected,
            activePresetId: '',
            activePresetName: '',
            manualBgOverride: '',
            isReset: false,
            updatedAt: 0,
        };
    }
    if (raw.themeName && cleanExpected && normalizeThemeKey(raw.themeName) !== cleanExpected) {
        return {
            themeName: cleanExpected,
            activePresetId: '',
            activePresetName: '',
            manualBgOverride: '',
            isReset: false,
            updatedAt: 0,
        };
    }
    return {
        themeName: cleanExpected || normalizeThemeKey(raw.themeName || ''),
        activePresetId: typeof raw.activePresetId === 'string' ? raw.activePresetId : '',
        activePresetName: typeof raw.activePresetName === 'string' ? raw.activePresetName : '',
        manualBgOverride: typeof raw.manualBgOverride === 'string' ? raw.manualBgOverride.trim() : '',
        isReset: !!raw.isReset,
        updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
    };
}

export const ServerFileSync = {
    pullManifestFromServer: async function () {
        for (const fname of [SYNC_MANIFEST_FILENAME, LEGACY_MANIFEST_FILENAME]) {
            try {
                const resp = await fetch(`/user/files/${fname}?t=${Date.now()}`, {
                    method: 'GET',
                    headers: getStRequestHeaders(),
                    cache: 'no-store',
                });
                if (!resp.ok) continue;
                const data = await resp.json();
                if (data && (data.magic === 'ST_BGM_TAURI_SYNC_V8' || data.magic === 'ST_BGM_TAURI_SYNC_V7')) {
                    return data;
                }
            } catch (e) {}
        }
        return null;
    },
    pushManifestToServerNow: async function () {
        clearTimeout(syncTimer);
        try {
            const manifest = await BGMData.buildLightweightSyncManifest();
            const jsonStr = JSON.stringify(manifest);
            const base64Content = btoa(unescape(encodeURIComponent(jsonStr)));
            await fetch('/api/files/upload', {
                method: 'POST',
                headers: getStRequestHeaders(),
                body: JSON.stringify({
                    name: SYNC_MANIFEST_FILENAME,
                    data: base64Content,
                }),
            });
        } catch (e) {}
    },
    pushManifestToServerDebounced: function () {
        clearTimeout(syncTimer);
        syncTimer = setTimeout(() => {
            this.pushManifestToServerNow();
        }, 400);
    },
};

export const BGMData = {
    _init: function () {
        if (isNukingDB) return Promise.reject('Nuking');
        return openUnifiedAssetsDB();
    },
    loadPointerForTheme: async function (rawThemeName) {
        const themeName = normalizeThemeKey(rawThemeName);
        if (isNukingDB || !themeName) return normalizePointerData(null, themeName);
        try {
            const db = await this._init();
            return new Promise((resolve) => {
                const tx = db.transaction(STORE_BGM_OVERRIDES, 'readonly');
                const store = tx.objectStore(STORE_BGM_OVERRIDES);
                const req = store.get(themeName);
                req.onsuccess = () => {
                    if (req.result) {
                        resolve(normalizePointerData(req.result, themeName));
                    } else {
                        const fallbackReq = store.get(themeName + '.css');
                        fallbackReq.onsuccess = () => resolve(normalizePointerData(fallbackReq.result, themeName));
                        fallbackReq.onerror = () => resolve(normalizePointerData(null, themeName));
                    }
                };
                req.onerror = () => resolve(normalizePointerData(null, themeName));
            });
        } catch (e) {
            return normalizePointerData(null, themeName);
        }
    },
    savePointerForTheme: async function (rawThemeName, pointerData, skipServerSync = false) {
        const themeName = normalizeThemeKey(rawThemeName);
        if (isNukingDB || !themeName) return;
        const normalized = normalizePointerData(pointerData, themeName);
        normalized.themeName = themeName;
        normalized.updatedAt = typeof pointerData.updatedAt === 'number' && pointerData.updatedAt > 0
            ? pointerData.updatedAt
            : Date.now();

        const db = await this._init();
        await new Promise((resolve) => {
            const tx = db.transaction(STORE_BGM_OVERRIDES, 'readwrite');
            const store = tx.objectStore(STORE_BGM_OVERRIDES);
            store.put(normalized, themeName);
            try {
                if (themeName + '.css' !== themeName) store.delete(themeName + '.css');
                if (rawThemeName && rawThemeName !== themeName) store.delete(rawThemeName);
            } catch (e) {}
            tx.oncomplete = () => resolve();
        });
        // 当前主题激活的美化配方指针仅保存在本机浏览器缓存，不推送覆盖跨端同步清单
        void skipServerSync;
    },
    loadPresetsMeta: async function (rawThemeName) {
        const themeName = normalizeThemeKey(rawThemeName);
        if (isNukingDB || !themeName) return [];
        try {
            const db = await this._init();
            const rawList = await new Promise((resolve) => {
                const tx = db.transaction(STORE_BGM_PRESETS, 'readonly');
                const req = tx.objectStore(STORE_BGM_PRESETS).get(themeName);
                req.onsuccess = () => resolve(req.result || []);
                req.onerror = () => resolve([]);
            });

            let needsMigration = false;
            const migratedMetaList = [];
            for (let i = 0; i < rawList.length; i++) {
                const item = rawList[i];
                if (item && item.data !== undefined && !item.id) {
                    needsMigration = true;
                    const legacyData = item.data || {};
                    const presetId = 'p_' + Date.now() + '_' + i + '_' + Math.random().toString(36).slice(2, 7);
                    const legacyImgs = (legacyData.images && typeof legacyData.images === 'object') ? legacyData.images : {};
                    await this.savePresetImagesById(presetId, legacyImgs);
                    migratedMetaList.push({
                        id: presetId,
                        themeName: themeName,
                        name: item.name || ('预设 ' + (i + 1)),
                        colors: legacyData.colors || {},
                        colorCoords: legacyData.colorCoords || {},
                        linkedBg: legacyData.linkedBg || '',
                        avatarOverride: legacyData.avatarOverride === 'hide' || legacyData.avatarOverride === 'show' ? legacyData.avatarOverride : '',
                        imagePaths: this._extractStringPaths(legacyImgs),
                        imageCount: Object.keys(legacyImgs).length,
                    });
                } else if (item) {
                    migratedMetaList.push({
                        id: item.id || ('p_' + Date.now() + '_' + i),
                        themeName: themeName,
                        name: item.name || ('预设 ' + (i + 1)),
                        colors: item.colors || {},
                        colorCoords: item.colorCoords || {},
                        linkedBg: item.linkedBg || '',
                        avatarOverride: item.avatarOverride === 'hide' || item.avatarOverride === 'show' ? item.avatarOverride : '',
                        imagePaths: item.imagePaths || {},
                        imageCount: typeof item.imageCount === 'number' ? item.imageCount : Object.keys(item.imagePaths || {}).length,
                    });
                }
            }
            if (needsMigration) {
                await this.savePresetsMeta(themeName, migratedMetaList, true);
            }
            return migratedMetaList;
        } catch (e) {
            return [];
        }
    },
    _extractStringPaths: function (imagesObj) {
        const out = {};
        if (!imagesObj || typeof imagesObj !== 'object') return out;
        Object.keys(imagesObj).forEach((k) => {
            if (typeof imagesObj[k] === 'string') out[k] = imagesObj[k];
        });
        return out;
    },
    savePresetsMeta: async function (rawThemeName, metaArray, skipServerSync = false) {
        const themeName = normalizeThemeKey(rawThemeName);
        if (isNukingDB || !themeName) return;
        const db = await this._init();
        await new Promise((resolve) => {
            const tx = db.transaction(STORE_BGM_PRESETS, 'readwrite');
            tx.objectStore(STORE_BGM_PRESETS).put(metaArray, themeName);
            tx.oncomplete = () => resolve();
        });
        if (!skipServerSync) {
            ServerFileSync.pushManifestToServerDebounced();
        }
    },
    loadPresetImagesById: async function (presetId, fallbackPaths) {
        if (isNukingDB || !presetId) return Object.assign({}, fallbackPaths || {});
        try {
            const db = await this._init();
            const stored = await new Promise((resolve) => {
                const tx = db.transaction(STORE_BGM_BLOBS, 'readonly');
                const req = tx.objectStore(STORE_BGM_BLOBS).get(presetId);
                req.onsuccess = () => resolve(req.result || null);
                req.onerror = () => resolve(null);
            });
            if (stored && typeof stored === 'object') {
                return Object.assign({}, fallbackPaths || {}, stored);
            }
            return Object.assign({}, fallbackPaths || {});
        } catch (e) {
            return Object.assign({}, fallbackPaths || {});
        }
    },
    savePresetImagesById: async function (presetId, imagesMap) {
        if (isNukingDB || !presetId) return;
        const db = await this._init();
        return new Promise((resolve) => {
            const tx = db.transaction(STORE_BGM_BLOBS, 'readwrite');
            tx.objectStore(STORE_BGM_BLOBS).put(Object.assign({}, imagesMap || {}), presetId);
            tx.oncomplete = () => resolve();
        });
    },
    deletePresetImagesById: async function (presetId) {
        if (isNukingDB || !presetId) return;
        const db = await this._init();
        return new Promise((resolve) => {
            const tx = db.transaction(STORE_BGM_BLOBS, 'readwrite');
            tx.objectStore(STORE_BGM_BLOBS).delete(presetId);
            tx.oncomplete = () => resolve();
        });
    },
    listStoredThemeSummary: async function () {
        if (isNukingDB) return {};
        try {
            const db = await this._init();
            const summary = {};
            await new Promise((resolve) => {
                const tx = db.transaction([STORE_BGM_OVERRIDES, STORE_BGM_PRESETS], 'readonly');
                const ovStore = tx.objectStore(STORE_BGM_OVERRIDES);
                const prStore = tx.objectStore(STORE_BGM_PRESETS);

                const prKeysReq = prStore.getAllKeys();
                prKeysReq.onsuccess = () => {
                    (prKeysReq.result || []).forEach((k) => {
                        const r = prStore.get(k);
                        r.onsuccess = () => {
                            const tKey = normalizeThemeKey(String(k));
                            if (!tKey) return;
                            const list = Array.isArray(r.result) ? r.result : [];
                            if (!summary[tKey]) summary[tKey] = { presetCount: 0, activePresetName: '' };
                            summary[tKey].presetCount = Math.max(summary[tKey].presetCount, list.length);
                        };
                    });
                };

                const ovKeysReq = ovStore.getAllKeys();
                ovKeysReq.onsuccess = () => {
                    (ovKeysReq.result || []).forEach((k) => {
                        const r = ovStore.get(k);
                        r.onsuccess = () => {
                            const tKey = normalizeThemeKey(String(k));
                            if (!tKey) return;
                            const norm = normalizePointerData(r.result, tKey);
                            if (norm.activePresetId || norm.activePresetName) {
                                if (!summary[tKey]) summary[tKey] = { presetCount: 0, activePresetName: '' };
                                summary[tKey].activePresetName = norm.activePresetName || '';
                            }
                        };
                    });
                };

                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
            });
            return summary;
        } catch (e) {
            return {};
        }
    },
    migrateThemeRecords: async function (rawOldTheme, rawNewTheme) {
        const oldKey = normalizeThemeKey(rawOldTheme);
        const newKey = normalizeThemeKey(rawNewTheme);
        if (isNukingDB || !oldKey || !newKey || oldKey === newKey) {
            return { movedPresets: 0, movedPointer: false };
        }

        const oldPresets = await this.loadPresetsMeta(oldKey);
        const newPresets = await this.loadPresetsMeta(newKey);
        const oldPtr = await this.loadPointerForTheme(oldKey);
        const newPtr = await this.loadPointerForTheme(newKey);

        const mergedById = new Map();
        newPresets.forEach((p) => {
            if (p && p.id) mergedById.set(p.id, Object.assign({}, p, { themeName: newKey }));
        });
        let movedPresets = 0;
        oldPresets.forEach((p) => {
            if (!p || !p.id) return;
            if (!mergedById.has(p.id)) movedPresets++;
            mergedById.set(p.id, Object.assign({}, p, { themeName: newKey }));
        });
        const finalPresets = Array.from(mergedById.values());

        const newHasPtr = Boolean(newPtr && (newPtr.activePresetId || newPtr.updatedAt));
        const oldHasPtr = Boolean(oldPtr && (oldPtr.activePresetId || oldPtr.isReset || oldPtr.updatedAt));
        let finalPtr = null;
        let movedPointer = false;
        if (!newHasPtr && oldHasPtr) {
            finalPtr = {
                themeName: newKey,
                activePresetId: oldPtr.activePresetId || '',
                activePresetName: oldPtr.activePresetName || '',
                manualBgOverride: oldPtr.manualBgOverride || '',
                isReset: !!oldPtr.isReset,
                updatedAt: Date.now(),
            };
            movedPointer = Boolean(oldPtr.activePresetId);
        } else if (newHasPtr) {
            finalPtr = Object.assign({}, newPtr, { themeName: newKey, updatedAt: Date.now() });
        }

        const db = await this._init();
        await new Promise((resolve) => {
            const tx = db.transaction([STORE_BGM_OVERRIDES, STORE_BGM_PRESETS], 'readwrite');
            const ovStore = tx.objectStore(STORE_BGM_OVERRIDES);
            const prStore = tx.objectStore(STORE_BGM_PRESETS);

            if (finalPresets.length > 0) {
                prStore.put(finalPresets, newKey);
            }
            if (finalPtr) {
                ovStore.put(finalPtr, newKey);
            }

            [oldKey, `${oldKey}.css`, String(rawOldTheme || '').trim()].forEach((k) => {
                if (k && k !== newKey) {
                    try { prStore.delete(k); } catch (e) {}
                    try { ovStore.delete(k); } catch (e) {}
                }
            });

            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
        });

        await ServerFileSync.pushManifestToServerNow();
        return { movedPresets, movedPointer };
    },
    _readAllLocalOverrides: async function () {
        const db = await this._init();
        const allOverrides = {};
        await new Promise((resolve) => {
            const tx = db.transaction(STORE_BGM_OVERRIDES, 'readonly');
            const ovStore = tx.objectStore(STORE_BGM_OVERRIDES);
            const ovKeysReq = ovStore.getAllKeys();
            ovKeysReq.onsuccess = () => {
                const keys = ovKeysReq.result || [];
                keys.forEach((k) => {
                    const r = ovStore.get(k);
                    r.onsuccess = () => {
                        const tKey = normalizeThemeKey(String(k));
                        const norm = normalizePointerData(r.result, tKey);
                        const existing = allOverrides[tKey];
                        if (!existing || (norm.updatedAt || 0) >= (existing.updatedAt || 0)) {
                            allOverrides[tKey] = {
                                themeName: tKey,
                                activePresetId: norm.activePresetId,
                                activePresetName: norm.activePresetName,
                                manualBgOverride: norm.manualBgOverride || '',
                                isReset: !!norm.isReset,
                                updatedAt: norm.updatedAt,
                            };
                        }
                    };
                });
            };
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
        });
        return allOverrides;
    },
    // 跨端同步清单仅包含配方库 presets；当前激活指针 overrides 留空，保证电脑/手机各自独立应用美化配方
    buildLightweightSyncManifest: async function () {
        const db = await this._init();
        const allPresets = {};

        await new Promise((resolve) => {
            const tx = db.transaction(STORE_BGM_PRESETS, 'readonly');
            const prStore = tx.objectStore(STORE_BGM_PRESETS);

            const prKeysReq = prStore.getAllKeys();
            prKeysReq.onsuccess = () => {
                const keys = prKeysReq.result || [];
                keys.forEach((k) => {
                    const r = prStore.get(k);
                    r.onsuccess = () => {
                        allPresets[normalizeThemeKey(String(k))] = r.result || [];
                    };
                });
            };

            tx.oncomplete = () => resolve();
        });

        return {
            magic: 'ST_BGM_TAURI_SYNC_V8',
            updatedAt: Date.now(),
            overrides: {},
            presets: allPresets,
        };
    },
    // 跨端拉取仅合并配方库（presets），绝不覆盖本机当前应用的配方指针（overrides）
    mergeFromServerManifest: async function () {
        const remote = await ServerFileSync.pullManifestFromServer();
        if (!remote) return false;
        let mergedAny = false;

        if (remote.presets && typeof remote.presets === 'object') {
            for (const rawKey of Object.keys(remote.presets)) {
                const themeKey = normalizeThemeKey(rawKey);
                const localPresets = await this.loadPresetsMeta(themeKey);
                const remotePresets = remote.presets[rawKey] || [];
                const localIds = new Set(localPresets.map((p) => p.id));
                let added = false;
                for (const rp of remotePresets) {
                    if (rp && rp.id && !localIds.has(rp.id)) {
                        localPresets.push(Object.assign({}, rp, { themeName: themeKey }));
                        if (rp.imagePaths && Object.keys(rp.imagePaths).length > 0) {
                            await this.savePresetImagesById(rp.id, rp.imagePaths);
                        }
                        added = true;
                        mergedAny = true;
                    }
                }
                if (added) {
                    await this.savePresetsMeta(themeKey, localPresets, true);
                }
            }
        }

        return mergedAny;
    },
    exportFullBackup: async function (includeBlobs = true) {
        const manifest = await this.buildLightweightSyncManifest();
        const localOverrides = await this._readAllLocalOverrides();
        manifest.overrides = localOverrides;
        const blobs = {};
        if (includeBlobs) {
            try {
                const db = await this._init();
                const entries = await new Promise((resolve) => {
                    const out = [];
                    const tx = db.transaction(STORE_BGM_BLOBS, 'readonly');
                    const store = tx.objectStore(STORE_BGM_BLOBS);
                    const keysReq = store.getAllKeys();
                    keysReq.onsuccess = () => {
                        const keys = keysReq.result || [];
                        keys.forEach((k) => {
                            const r = store.get(k);
                            r.onsuccess = () => out.push([String(k), r.result]);
                        });
                    };
                    tx.oncomplete = () => resolve(out);
                    tx.onerror = () => resolve(out);
                });
                for (const [presetId, imgMap] of entries) {
                    if (!imgMap || typeof imgMap !== 'object') continue;
                    const serializedMap = {};
                    for (const origUrl of Object.keys(imgMap)) {
                        const val = imgMap[origUrl];
                        if (typeof val === 'string') {
                            serializedMap[origUrl] = val;
                        } else if (val instanceof Blob) {
                            const dataUrl = await new Promise((res) => {
                                const reader = new FileReader();
                                reader.onload = () => res(String(reader.result || ''));
                                reader.onerror = () => res('');
                                reader.readAsDataURL(val);
                            });
                            if (dataUrl) {
                                serializedMap[origUrl] = {
                                    __stbcBlob: true,
                                    type: val.type || 'image/png',
                                    dataUrl,
                                };
                            }
                        }
                    }
                    blobs[presetId] = serializedMap;
                }
            } catch (e) {
                console.warn('[ST-betterCSS][BGM] exportFullBackup blobs warning:', e);
            }
        }
        return {
            magic: manifest.magic,
            updatedAt: Date.now(),
            overrides: manifest.overrides,
            presets: manifest.presets,
            blobs,
        };
    },
    importFullBackup: async function (backupData) {
        if (!backupData || typeof backupData !== 'object') return false;
        const stWin = getStWin();
        const BlobCtor = stWin.Blob || window.Blob;

        if (backupData.presets && typeof backupData.presets === 'object') {
            for (const rawKey of Object.keys(backupData.presets)) {
                const themeKey = normalizeThemeKey(rawKey);
                const remotePresets = Array.isArray(backupData.presets[rawKey]) ? backupData.presets[rawKey] : [];
                const localPresets = await this.loadPresetsMeta(themeKey);
                const byId = new Map(localPresets.map((p) => [p.id, p]));
                for (const rp of remotePresets) {
                    if (rp && rp.id) {
                        byId.set(rp.id, Object.assign({}, rp, { themeName: themeKey }));
                    }
                }
                await this.savePresetsMeta(themeKey, Array.from(byId.values()), true);
            }
        }

        if (backupData.blobs && typeof backupData.blobs === 'object') {
            for (const presetId of Object.keys(backupData.blobs)) {
                const rawMap = backupData.blobs[presetId];
                if (!rawMap || typeof rawMap !== 'object') continue;
                const restoredMap = {};
                for (const origUrl of Object.keys(rawMap)) {
                    const v = rawMap[origUrl];
                    if (typeof v === 'string') {
                        restoredMap[origUrl] = v;
                    } else if (v && v.__stbcBlob && typeof v.dataUrl === 'string') {
                        try {
                            const commaIdx = v.dataUrl.indexOf(',');
                            const b64 = commaIdx !== -1 ? v.dataUrl.slice(commaIdx + 1) : v.dataUrl;
                            const bin = atob(b64);
                            const bytes = new Uint8Array(bin.length);
                            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                            restoredMap[origUrl] = new BlobCtor([bytes], { type: v.type || 'image/png' });
                        } catch (e) {}
                    }
                }
                if (Object.keys(restoredMap).length > 0) {
                    await this.savePresetImagesById(presetId, restoredMap);
                }
            }
        }

        if (backupData.overrides && typeof backupData.overrides === 'object') {
            for (const rawKey of Object.keys(backupData.overrides)) {
                const themeKey = normalizeThemeKey(rawKey);
                const ptr = normalizePointerData(backupData.overrides[rawKey], themeKey);
                await this.savePointerForTheme(themeKey, ptr, true);
            }
        }
        return true;
    },
    clearAllDatabase: async function () {
        isNukingDB = true;
        try {
            const db = await openUnifiedAssetsDB();
            await new Promise((resolve, reject) => {
                const tx = db.transaction([STORE_BGM_OVERRIDES, STORE_BGM_PRESETS, STORE_BGM_BLOBS], 'readwrite');
                tx.objectStore(STORE_BGM_OVERRIDES).clear();
                tx.objectStore(STORE_BGM_PRESETS).clear();
                tx.objectStore(STORE_BGM_BLOBS).clear();
                tx.oncomplete = () => resolve();
                tx.onerror = (e) => reject(e);
            });
        } finally {
            isNukingDB = false;
        }
    },
};

// ---------- 一次性按设备旧库（ST_BGM_Theme_DB）无感去重合并 ----------

export async function migrateBgmLegacy() {
    const legacy = await readLegacyIndexedDBStores(LEGACY_BGM_DB_NAME, [
        LEGACY_STORE_OVERRIDES,
        LEGACY_STORE_PRESETS,
        LEGACY_STORE_PRESET_BLOBS,
    ]);
    if (!legacy) return { migrated: false };

    const overridesList = Array.isArray(legacy[LEGACY_STORE_OVERRIDES]) ? legacy[LEGACY_STORE_OVERRIDES] : [];
    const presetsList = Array.isArray(legacy[LEGACY_STORE_PRESETS]) ? legacy[LEGACY_STORE_PRESETS] : [];
    const blobsList = Array.isArray(legacy[LEGACY_STORE_PRESET_BLOBS]) ? legacy[LEGACY_STORE_PRESET_BLOBS] : [];

    if (overridesList.length === 0 && presetsList.length === 0 && blobsList.length === 0) {
        return { migrated: false };
    }

    let addedPresets = 0;
    let addedBlobs = 0;

    // 1. 合并预设元数据（按 preset.id 去重保留两端所有方案）
    for (const entry of presetsList) {
        if (!entry || !entry.key || !Array.isArray(entry.value)) continue;
        const themeKey = normalizeThemeKey(String(entry.key));
        if (!themeKey) continue;
        const current = await BGMData.loadPresetsMeta(themeKey);
        const byId = new Map(current.map((p) => [p.id, p]));
        let changed = false;
        for (let i = 0; i < entry.value.length; i++) {
            const item = entry.value[i];
            if (!item) continue;
            if (item.data !== undefined && !item.id) {
                const legacyData = item.data || {};
                const presetId = 'p_mig_' + Date.now() + '_' + i + '_' + Math.random().toString(36).slice(2, 6);
                const legacyImgs = (legacyData.images && typeof legacyData.images === 'object') ? legacyData.images : {};
                await BGMData.savePresetImagesById(presetId, legacyImgs);
                byId.set(presetId, {
                    id: presetId,
                    themeName: themeKey,
                    name: item.name || ('预设 ' + (i + 1)),
                    colors: legacyData.colors || {},
                    colorCoords: legacyData.colorCoords || {},
                    linkedBg: legacyData.linkedBg || '',
                    avatarOverride: legacyData.avatarOverride === 'hide' || legacyData.avatarOverride === 'show' ? legacyData.avatarOverride : '',
                    imagePaths: BGMData._extractStringPaths(legacyImgs),
                    imageCount: Object.keys(legacyImgs).length,
                });
                addedPresets++;
                changed = true;
            } else if (item.id && !byId.has(item.id)) {
                byId.set(item.id, Object.assign({}, item, { themeName: themeKey }));
                addedPresets++;
                changed = true;
            }
        }
        if (changed) {
            await BGMData.savePresetsMeta(themeKey, Array.from(byId.values()), true);
        }
    }

    // 2. 合并离线图片 Blob（仅补充统一库中尚未存在的 presetId）
    for (const entry of blobsList) {
        if (!entry || !entry.key || !entry.value || typeof entry.value !== 'object') continue;
        const presetId = String(entry.key);
        const existingMap = await BGMData.loadPresetImagesById(presetId, {});
        const mergedMap = Object.assign({}, entry.value, existingMap);
        if (Object.keys(mergedMap).length > Object.keys(existingMap).length) {
            await BGMData.savePresetImagesById(presetId, mergedMap);
            addedBlobs++;
        }
    }

    // 3. 合并主题当前激活指针（按 updatedAt 较新者优先）
    for (const entry of overridesList) {
        if (!entry || !entry.key || !entry.value) continue;
        const themeKey = normalizeThemeKey(String(entry.key));
        if (!themeKey) continue;
        const localPtr = await BGMData.loadPointerForTheme(themeKey);
        const legacyPtr = normalizePointerData(entry.value, themeKey);
        const localEmpty = !localPtr.updatedAt && !localPtr.isReset && !localPtr.activePresetId;
        if (localEmpty || (legacyPtr.updatedAt || 0) > (localPtr.updatedAt || 0)) {
            await BGMData.savePointerForTheme(themeKey, legacyPtr, true);
        }
    }

    if (addedPresets > 0) {
        ServerFileSync.pushManifestToServerDebounced();
    }

    return {
        migrated: addedPresets > 0 || addedBlobs > 0,
        summary: addedPresets > 0 ? `合并 ${addedPresets} 套预设` : (addedBlobs > 0 ? `迁入 ${addedBlobs} 组图片缓存` : ''),
    };
}

export async function cleanupBgmLegacy(options = {}) {
    if (options && options.localStorageOnly) {
        return { count: 0, bytes: 0 };
    }
    const deleted = await deleteLegacyIndexedDB(LEGACY_BGM_DB_NAME);
    return { count: deleted ? 1 : 0, bytes: 0 };
}
