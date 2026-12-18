import { getStRequestHeaders, getStWin } from '../shared/env.js';
import { normalizeThemeKey } from '../shared/utils.js';
import {
    DB_NAME,
    DB_VERSION,
    LEGACY_MANIFEST_FILENAME,
    STORE_OVERRIDES,
    STORE_PRESETS,
    STORE_PRESET_BLOBS,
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
            isReset: false,
            updatedAt: 0,
        };
    }
    if (raw.themeName && cleanExpected && normalizeThemeKey(raw.themeName) !== cleanExpected) {
        return {
            themeName: cleanExpected,
            activePresetId: '',
            activePresetName: '',
            isReset: false,
            updatedAt: 0,
        };
    }
    return {
        themeName: cleanExpected || normalizeThemeKey(raw.themeName || ''),
        activePresetId: typeof raw.activePresetId === 'string' ? raw.activePresetId : '',
        activePresetName: typeof raw.activePresetName === 'string' ? raw.activePresetName : '',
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
    _db: null,
    _init: function () {
        return new Promise((resolve, reject) => {
            if (isNukingDB) return reject('Nuking');
            if (this._db) return resolve(this._db);
            const idb = getStWin().indexedDB || window.indexedDB;
            const req = idb.open(DB_NAME, DB_VERSION);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(STORE_OVERRIDES)) db.createObjectStore(STORE_OVERRIDES);
                if (!db.objectStoreNames.contains(STORE_PRESETS)) db.createObjectStore(STORE_PRESETS);
                if (!db.objectStoreNames.contains(STORE_PRESET_BLOBS)) db.createObjectStore(STORE_PRESET_BLOBS);
            };
            req.onsuccess = (e) => {
                this._db = e.target.result;
                resolve(this._db);
            };
            req.onerror = () => reject('DB Init Fail');
        });
    },
    loadPointerForTheme: async function (rawThemeName) {
        const themeName = normalizeThemeKey(rawThemeName);
        if (isNukingDB || !themeName) return normalizePointerData(null, themeName);
        try {
            const db = await this._init();
            return new Promise((resolve) => {
                const tx = db.transaction(STORE_OVERRIDES, 'readonly');
                const store = tx.objectStore(STORE_OVERRIDES);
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
            const tx = db.transaction(STORE_OVERRIDES, 'readwrite');
            const store = tx.objectStore(STORE_OVERRIDES);
            store.put(normalized, themeName);
            try {
                if (themeName + '.css' !== themeName) store.delete(themeName + '.css');
                if (rawThemeName && rawThemeName !== themeName) store.delete(rawThemeName);
            } catch (e) {}
            tx.oncomplete = () => resolve();
        });
        if (!skipServerSync) {
            ServerFileSync.pushManifestToServerDebounced();
        }
    },
    loadPresetsMeta: async function (rawThemeName) {
        const themeName = normalizeThemeKey(rawThemeName);
        if (isNukingDB || !themeName) return [];
        try {
            const db = await this._init();
            const rawList = await new Promise((resolve) => {
                const tx = db.transaction(STORE_PRESETS, 'readonly');
                const req = tx.objectStore(STORE_PRESETS).get(themeName);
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
            const tx = db.transaction(STORE_PRESETS, 'readwrite');
            tx.objectStore(STORE_PRESETS).put(metaArray, themeName);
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
                const tx = db.transaction(STORE_PRESET_BLOBS, 'readonly');
                const req = tx.objectStore(STORE_PRESET_BLOBS).get(presetId);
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
            const tx = db.transaction(STORE_PRESET_BLOBS, 'readwrite');
            tx.objectStore(STORE_PRESET_BLOBS).put(Object.assign({}, imagesMap || {}), presetId);
            tx.oncomplete = () => resolve();
        });
    },
    deletePresetImagesById: async function (presetId) {
        if (isNukingDB || !presetId) return;
        const db = await this._init();
        return new Promise((resolve) => {
            const tx = db.transaction(STORE_PRESET_BLOBS, 'readwrite');
            tx.objectStore(STORE_PRESET_BLOBS).delete(presetId);
            tx.oncomplete = () => resolve();
        });
    },
    buildLightweightSyncManifest: async function () {
        const db = await this._init();
        const allOverrides = {};
        const allPresets = {};

        await new Promise((resolve) => {
            const tx = db.transaction([STORE_OVERRIDES, STORE_PRESETS], 'readonly');
            const ovStore = tx.objectStore(STORE_OVERRIDES);
            const prStore = tx.objectStore(STORE_PRESETS);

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
                                isReset: !!norm.isReset,
                                updatedAt: norm.updatedAt,
                            };
                        }
                    };
                });
            };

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
            overrides: allOverrides,
            presets: allPresets,
        };
    },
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

        if (remote.overrides && typeof remote.overrides === 'object') {
            for (const rawKey of Object.keys(remote.overrides)) {
                const themeKey = normalizeThemeKey(rawKey);
                const localPtr = await this.loadPointerForTheme(themeKey);
                const remotePtr = normalizePointerData(remote.overrides[rawKey], themeKey);
                const localNeverInit = !localPtr.updatedAt && !localPtr.isReset && !localPtr.activePresetId;
                const remoteNewer = (remotePtr.updatedAt || 0) > (localPtr.updatedAt || 0);
                if (localNeverInit || remoteNewer) {
                    await this.savePointerForTheme(themeKey, remotePtr, true);
                    mergedAny = true;
                }
            }
        }
        return mergedAny;
    },
    exportFullBackup: async function (includeBlobs = true) {
        const manifest = await this.buildLightweightSyncManifest();
        const blobs = {};
        if (includeBlobs) {
            try {
                const db = await this._init();
                const entries = await new Promise((resolve) => {
                    const out = [];
                    const tx = db.transaction(STORE_PRESET_BLOBS, 'readonly');
                    const store = tx.objectStore(STORE_PRESET_BLOBS);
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
        if (this._db) {
            this._db.close();
            this._db = null;
        }
        const idb = getStWin().indexedDB || window.indexedDB;
        return new Promise((resolve, reject) => {
            const req = idb.deleteDatabase(DB_NAME);
            req.onsuccess = () => resolve();
            req.onerror = () => reject();
            req.onblocked = () => resolve();
        });
    },
};
