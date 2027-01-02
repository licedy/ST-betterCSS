// 统一插件库大文件资产中心：
// 1. 单一 IndexedDB 数据库 ST_BetterCSS_Assets_DB，替代各脚本分散的多个独立数据库
//    - bgm_overrides / bgm_presets / bgm_blobs：美化配方专属表
//    - module_assets：通用模块资产表（字体文件、未来音视频/大文件等，按 moduleId 索引，无需频繁升 DB 版本）
// 2. 统一酒馆 user/files/ 服务端文件同步工具（沿用 TauriTavern 已验证可用的 /api/files/upload 与 /user/files/* 通道）
// 3. 只读安全读取旧版 IndexedDB（绝不创建空僵尸旧库）

import { getStRequestHeaders, getStWin } from './env.js';
import { SUITE_ASSETS_DB_NAME, SUITE_ASSETS_DB_VERSION } from './version.js';

export const STORE_BGM_OVERRIDES = 'bgm_overrides';
export const STORE_BGM_PRESETS = 'bgm_presets';
export const STORE_BGM_BLOBS = 'bgm_blobs';
export const STORE_MODULE_ASSETS = 'module_assets';

let sharedDbInstance = null;
let sharedDbOpeningPromise = null;

function getIdbFactory() {
    const stWin = getStWin();
    return (stWin && stWin.indexedDB) || window.indexedDB || null;
}

export function openUnifiedAssetsDB() {
    if (sharedDbInstance) return Promise.resolve(sharedDbInstance);
    if (sharedDbOpeningPromise) return sharedDbOpeningPromise;

    sharedDbOpeningPromise = new Promise((resolve, reject) => {
        const idb = getIdbFactory();
        if (!idb) {
            sharedDbOpeningPromise = null;
            reject(new Error('当前环境不支持 IndexedDB'));
            return;
        }
        const req = idb.open(SUITE_ASSETS_DB_NAME, SUITE_ASSETS_DB_VERSION);
        req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE_BGM_OVERRIDES)) {
                db.createObjectStore(STORE_BGM_OVERRIDES);
            }
            if (!db.objectStoreNames.contains(STORE_BGM_PRESETS)) {
                db.createObjectStore(STORE_BGM_PRESETS);
            }
            if (!db.objectStoreNames.contains(STORE_BGM_BLOBS)) {
                db.createObjectStore(STORE_BGM_BLOBS);
            }
            if (!db.objectStoreNames.contains(STORE_MODULE_ASSETS)) {
                const store = db.createObjectStore(STORE_MODULE_ASSETS, { keyPath: 'assetKey' });
                store.createIndex('moduleId', 'moduleId', { unique: false });
                store.createIndex('updatedAt', 'updatedAt', { unique: false });
            }
        };
        req.onsuccess = (e) => {
            sharedDbInstance = e.target.result;
            sharedDbOpeningPromise = null;
            sharedDbInstance.onversionchange = () => {
                try { sharedDbInstance.close(); } catch (err) {}
                sharedDbInstance = null;
            };
            resolve(sharedDbInstance);
        };
        req.onerror = (e) => {
            sharedDbOpeningPromise = null;
            reject((e && e.target && e.target.error) || new Error('统一资产数据库打开失败'));
        };
    });

    return sharedDbOpeningPromise;
}

// ---------- 通用模块资产表（module_assets）CRUD ----------

export function makeModuleAssetKey(moduleId, itemKey) {
    return `${String(moduleId)}:${String(itemKey)}`;
}

export async function putModuleAsset(moduleId, itemKey, record) {
    const db = await openUnifiedAssetsDB();
    const assetKey = makeModuleAssetKey(moduleId, itemKey);
    const payload = Object.assign({}, record || {}, {
        assetKey,
        moduleId: String(moduleId),
        itemKey: String(itemKey),
        updatedAt: (record && typeof record.updatedAt === 'number' && record.updatedAt > 0) ? record.updatedAt : Date.now(),
    });
    return new Promise((resolve, reject) => {
        const tx = db.transaction([STORE_MODULE_ASSETS], 'readwrite');
        const store = tx.objectStore(STORE_MODULE_ASSETS);
        const req = store.put(payload);
        req.onsuccess = () => resolve(payload);
        req.onerror = (ev) => reject((ev && ev.target && ev.target.error) || new Error('写入模块资产失败'));
    });
}

export async function getModuleAsset(moduleId, itemKey) {
    try {
        const db = await openUnifiedAssetsDB();
        const assetKey = makeModuleAssetKey(moduleId, itemKey);
        return await new Promise((resolve) => {
            const tx = db.transaction([STORE_MODULE_ASSETS], 'readonly');
            const req = tx.objectStore(STORE_MODULE_ASSETS).get(assetKey);
            req.onsuccess = () => resolve(req.result || null);
            req.onerror = () => resolve(null);
        });
    } catch (e) {
        return null;
    }
}

export async function getAllModuleAssets(moduleId) {
    try {
        const db = await openUnifiedAssetsDB();
        return await new Promise((resolve) => {
            const tx = db.transaction([STORE_MODULE_ASSETS], 'readonly');
            const store = tx.objectStore(STORE_MODULE_ASSETS);
            const idx = store.index('moduleId');
            const req = idx.getAll(String(moduleId));
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => resolve([]);
        });
    } catch (e) {
        return [];
    }
}

export async function listModuleAssetItemKeys(moduleId) {
    try {
        const db = await openUnifiedAssetsDB();
        const prefix = `${String(moduleId)}:`;
        return await new Promise((resolve) => {
            const tx = db.transaction([STORE_MODULE_ASSETS], 'readonly');
            const store = tx.objectStore(STORE_MODULE_ASSETS);
            const idx = store.index('moduleId');
            const req = idx.getAllKeys(String(moduleId));
            req.onsuccess = () => {
                const rawKeys = Array.isArray(req.result) ? req.result : [];
                const out = [];
                for (let i = 0; i < rawKeys.length; i++) {
                    const k = String(rawKeys[i] || '');
                    if (k.startsWith(prefix)) out.push(k.slice(prefix.length));
                    else if (k) out.push(k);
                }
                resolve(out);
            };
            req.onerror = () => resolve([]);
        });
    } catch (e) {
        return [];
    }
}

export async function deleteModuleAsset(moduleId, itemKey) {
    try {
        const db = await openUnifiedAssetsDB();
        const assetKey = makeModuleAssetKey(moduleId, itemKey);
        await new Promise((resolve) => {
            const tx = db.transaction([STORE_MODULE_ASSETS], 'readwrite');
            tx.objectStore(STORE_MODULE_ASSETS).delete(assetKey);
            tx.oncomplete = () => resolve(true);
            tx.onerror = () => resolve(false);
        });
        return true;
    } catch (e) {
        return false;
    }
}

export async function clearModuleAssets(moduleId) {
    try {
        const db = await openUnifiedAssetsDB();
        const keys = await new Promise((resolve) => {
            const tx = db.transaction([STORE_MODULE_ASSETS], 'readonly');
            const req = tx.objectStore(STORE_MODULE_ASSETS).index('moduleId').getAllKeys(String(moduleId));
            req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
            req.onerror = () => resolve([]);
        });
        if (!keys.length) return 0;
        await new Promise((resolve) => {
            const tx = db.transaction([STORE_MODULE_ASSETS], 'readwrite');
            const store = tx.objectStore(STORE_MODULE_ASSETS);
            keys.forEach((assetKey) => {
                if (assetKey) store.delete(assetKey);
            });
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
        });
        return keys.length;
    } catch (e) {
        return 0;
    }
}

// ---------- DataURL <-> Blob 转换（存储改用原生 Blob，减少 33% 体积膨胀） ----------

export function dataUrlToBlob(dataUrl, fallbackMime = 'application/octet-stream') {
    const stWin = getStWin();
    const BlobCtor = (stWin && stWin.Blob) || window.Blob;
    if (dataUrl instanceof Blob || (BlobCtor && dataUrl instanceof BlobCtor)) {
        return dataUrl;
    }
    if (typeof dataUrl !== 'string' || !dataUrl) return null;
    try {
        const commaIdx = dataUrl.indexOf(',');
        let mime = fallbackMime;
        let b64 = dataUrl;
        if (commaIdx !== -1 && dataUrl.startsWith('data:')) {
            const header = dataUrl.slice(0, commaIdx);
            const mimeMatch = header.match(/data:([^;]+)/);
            if (mimeMatch && mimeMatch[1]) mime = mimeMatch[1];
            b64 = dataUrl.slice(commaIdx + 1);
        }
        const binStr = atob(b64);
        const len = binStr.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) bytes[i] = binStr.charCodeAt(i);
        return new BlobCtor([bytes], { type: mime });
    } catch (e) {
        return null;
    }
}

export function blobToDataUrl(blob) {
    if (typeof blob === 'string') return Promise.resolve(blob);
    if (!blob) return Promise.resolve('');
    return new Promise((resolve) => {
        try {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => resolve('');
            reader.readAsDataURL(blob);
        } catch (e) {
            resolve('');
        }
    });
}

// ---------- 酒馆服务端 user/files/ 同步通道（与 TauriTavern 100% 兼容） ----------

function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(String(str));
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
}

export async function uploadJsonFileToStServer(filename, jsonObject) {
    if (!filename) return false;
    try {
        const jsonStr = typeof jsonObject === 'string' ? jsonObject : JSON.stringify(jsonObject);
        const base64Content = utf8ToBase64(jsonStr);
        const resp = await fetch('/api/files/upload', {
            method: 'POST',
            headers: getStRequestHeaders(),
            body: JSON.stringify({
                name: filename,
                data: base64Content,
            }),
        });
        return Boolean(resp && resp.ok);
    } catch (e) {
        return false;
    }
}

export async function fetchJsonFileFromStServer(filename) {
    if (!filename) return null;
    try {
        const resp = await fetch(`/user/files/${encodeURIComponent(filename)}?t=${Date.now()}`, {
            method: 'GET',
            headers: getStRequestHeaders(),
            cache: 'no-store',
        });
        if (!resp || !resp.ok) return null;
        return await resp.json();
    } catch (e) {
        return null;
    }
}

// ---------- 安全只读检测与读取旧版 IndexedDB（绝不新建空旧库） ----------

export async function doesLegacyIndexedDBExist(dbName) {
    const idb = getIdbFactory();
    if (!idb || !dbName) return false;
    if (typeof idb.databases === 'function') {
        try {
            const list = await idb.databases();
            return Array.isArray(list) && list.some((info) => info && info.name === dbName);
        } catch (e) {}
    }
    // 若当前 WebView 不支持 indexedDB.databases()，用“打开并在 onupgradeneeded 中止”的方式无副作用探测
    return new Promise((resolve) => {
        let createdNew = false;
        try {
            const req = idb.open(dbName);
            req.onupgradeneeded = (e) => {
                createdNew = true;
                try { e.target.transaction.abort(); } catch (err) {}
            };
            req.onsuccess = (e) => {
                try { e.target.result.close(); } catch (err) {}
                resolve(!createdNew);
            };
            req.onerror = () => resolve(false);
            req.onblocked = () => resolve(true);
        } catch (e) {
            resolve(false);
        }
    });
}

export async function readLegacyIndexedDBStores(dbName, storeNames = []) {
    const exists = await doesLegacyIndexedDBExist(dbName);
    if (!exists) return null;

    const idb = getIdbFactory();
    if (!idb) return null;

    return new Promise((resolve) => {
        try {
            const req = idb.open(dbName);
            let abortedNew = false;
            req.onupgradeneeded = (e) => {
                abortedNew = true;
                try { e.target.transaction.abort(); } catch (err) {}
            };
            req.onerror = () => resolve(null);
            req.onsuccess = (e) => {
                const db = e.target.result;
                if (abortedNew) {
                    try { db.close(); } catch (err) {}
                    resolve(null);
                    return;
                }
                const available = storeNames.filter((name) => db.objectStoreNames.contains(name));
                if (available.length === 0) {
                    try { db.close(); } catch (err) {}
                    resolve({});
                    return;
                }
                const result = {};
                const tx = db.transaction(available, 'readonly');
                available.forEach((storeName) => {
                    result[storeName] = [];
                    const store = tx.objectStore(storeName);
                    const keysReq = store.getAllKeys();
                    keysReq.onsuccess = () => {
                        const keys = keysReq.result || [];
                        keys.forEach((key) => {
                            const valReq = store.get(key);
                            valReq.onsuccess = () => {
                                result[storeName].push({ key, value: valReq.result });
                            };
                        });
                    };
                });
                tx.oncomplete = () => {
                    try { db.close(); } catch (err) {}
                    resolve(result);
                };
                tx.onerror = () => {
                    try { db.close(); } catch (err) {}
                    resolve(result);
                };
            };
        } catch (e) {
            resolve(null);
        }
    });
}

export async function deleteLegacyIndexedDB(dbName) {
    const exists = await doesLegacyIndexedDBExist(dbName);
    if (!exists) return false;
    const idb = getIdbFactory();
    if (!idb) return false;
    return new Promise((resolve) => {
        try {
            const req = idb.deleteDatabase(dbName);
            req.onsuccess = () => resolve(true);
            req.onerror = () => resolve(false);
            req.onblocked = () => resolve(false);
        } catch (e) {
            resolve(false);
        }
    });
}
