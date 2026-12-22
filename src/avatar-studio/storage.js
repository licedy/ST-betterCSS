// 模块六：头像工坊统一存储层（接入 storage-hub 随 TauriTavern 跨端同步 + 兼容 /user/files/tt_avatar_studio_db.json 双向同步 + 双端旧数据去重合并）
import { getStContext, getStRequestHeaders, getStWin } from '../shared/env.js';
import { getModuleData, hasModuleData, setModuleData } from '../shared/storage-hub.js';
import {
    AVATAR_DB_FILENAME,
    AVATAR_DB_FILE_URL,
    AVATAR_LEGACY_LS_KEYS,
    AVATAR_STUDIO_LOG_PREFIX,
    AVATAR_STUDIO_UNIFIED_KEY,
    createEmptyAvatarStore,
} from './constants.js';

export function cleanPath(url) {
    if (!url || typeof url !== 'string') return '';
    if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('http')) {
        return url;
    }
    const noQuery = url.split('?')[0].split('#')[0];
    return '/' + noQuery.replace(/^\/+/, '');
}

export function isCroppedImagePath(p) {
    if (!p || typeof p !== 'string') return false;
    return /(?:^|\/|\\)(?:tt_crop_|crop_\d+)/i.test(p);
}

export function isPluginGeneratedPath(p) {
    if (!p || typeof p !== 'string') return false;
    return /(?:^|\/|\\)(?:tt_crop_|crop_\d+|tt_user_orig_|tt_char_orig_)/i.test(p);
}

export function sanitizeGalleryArray(arr) {
    if (!Array.isArray(arr)) return [];
    const result = [];
    for (let i = 0; i < arr.length; i++) {
        const item = arr[i];
        if (item && typeof item === 'string' && !isCroppedImagePath(item)) {
            const cp = cleanPath(item);
            if (cp && !result.includes(cp)) {
                result.push(cp);
            }
        }
    }
    return result;
}

export const avatarRuntime = {
    initialized: false,
    store: createEmptyAvatarStore(),
    verifiedUrlCache: {},
    lastCssSignature: '',
    lastObservedChatScope: '',
    fileSaveTimer: null,
    unlockTimers: [],
    chatObserver: null,
    isProgrammaticThemeUnlock: false,
    lastPopoverOpenTime: 0,
};

/**
 * 将 incoming 数据以并集去重方式合并进 targetStore（绝不覆盖对方独有图库、对话绑定或裁剪记录）
 * 返回是否产生了实质新增/变化。
 */
export function mergeAvatarStoreData(targetStore, raw, options = {}) {
    const preferIncomingFlags = Boolean(options.preferIncomingFlags);
    if (!targetStore || !raw || typeof raw !== 'object') return false;
    let changed = false;

    const appendUnique = (destArr, incomingList) => {
        sanitizeGalleryArray(incomingList).forEach((p) => {
            if (!destArr.includes(p)) {
                destArr.push(p);
                changed = true;
            }
        });
    };

    if (Array.isArray(raw.userSharedGallery)) {
        appendUnique(targetStore.userSharedGallery, raw.userSharedGallery);
    }
    if (Array.isArray(raw.userGallery)) {
        appendUnique(targetStore.userSharedGallery, raw.userGallery);
    }
    if (Array.isArray(raw.charSharedGallery)) {
        appendUnique(targetStore.charSharedGallery, raw.charSharedGallery);
    }
    if (raw.charGallery && typeof raw.charGallery === 'object') {
        Object.keys(raw.charGallery).forEach((ck) => {
            if (Array.isArray(raw.charGallery[ck])) {
                appendUnique(targetStore.charSharedGallery, raw.charGallery[ck]);
            }
        });
    }

    if (raw.chatBindings && typeof raw.chatBindings === 'object') {
        Object.keys(raw.chatBindings).forEach((cId) => {
            const srcMap = raw.chatBindings[cId];
            if (!srcMap || typeof srcMap !== 'object') return;
            if (!targetStore.chatBindings[cId]) targetStore.chatBindings[cId] = {};
            Object.keys(srcMap).forEach((slot) => {
                const val = srcMap[slot];
                if (typeof val === 'string' && val.trim()) {
                    const cp = cleanPath(val);
                    if (preferIncomingFlags || !targetStore.chatBindings[cId][slot]) {
                        if (targetStore.chatBindings[cId][slot] !== cp) {
                            targetStore.chatBindings[cId][slot] = cp;
                            changed = true;
                        }
                    }
                }
            });
        });
    }

    if (raw.chatCrops && typeof raw.chatCrops === 'object') {
        Object.keys(raw.chatCrops).forEach((ccId) => {
            const ccMap = raw.chatCrops[ccId];
            if (!ccMap || typeof ccMap !== 'object') return;
            if (!targetStore.chatCrops[ccId]) targetStore.chatCrops[ccId] = {};
            Object.keys(ccMap).forEach((ccSlot) => {
                const srcSlotMap = ccMap[ccSlot];
                if (!srcSlotMap || typeof srcSlotMap !== 'object') return;
                if (!targetStore.chatCrops[ccId][ccSlot]) targetStore.chatCrops[ccId][ccSlot] = {};
                Object.keys(srcSlotMap).forEach((baseKey) => {
                    const cropPath = srcSlotMap[baseKey];
                    if (typeof cropPath === 'string' && cropPath.trim()) {
                        const cp = cleanPath(cropPath);
                        if (preferIncomingFlags || !targetStore.chatCrops[ccId][ccSlot][baseKey]) {
                            if (targetStore.chatCrops[ccId][ccSlot][baseKey] !== cp) {
                                targetStore.chatCrops[ccId][ccSlot][baseKey] = cp;
                                changed = true;
                            }
                        }
                    }
                });
            });
        });
    }

    if (raw.chatCropBoxes && typeof raw.chatCropBoxes === 'object') {
        Object.keys(raw.chatCropBoxes).forEach((cbId) => {
            const cbMap = raw.chatCropBoxes[cbId];
            if (!cbMap || typeof cbMap !== 'object') return;
            if (!targetStore.chatCropBoxes[cbId]) targetStore.chatCropBoxes[cbId] = {};
            Object.keys(cbMap).forEach((slot) => {
                const slotBoxes = cbMap[slot];
                if (!slotBoxes || typeof slotBoxes !== 'object') return;
                if (!targetStore.chatCropBoxes[cbId][slot] || typeof targetStore.chatCropBoxes[cbId][slot] !== 'object') {
                    targetStore.chatCropBoxes[cbId][slot] = {};
                }
                Object.keys(slotBoxes).forEach((baseKey) => {
                    const boxVal = slotBoxes[baseKey];
                    if (boxVal && typeof boxVal === 'object') {
                        if (preferIncomingFlags || !targetStore.chatCropBoxes[cbId][slot][baseKey]) {
                            targetStore.chatCropBoxes[cbId][slot][baseKey] = Object.assign({}, boxVal);
                            changed = true;
                        }
                    }
                });
            });
        });
    }

    if (preferIncomingFlags) {
        if (raw.enableDoubleClickAvatar !== undefined) {
            const nextVal = Boolean(raw.enableDoubleClickAvatar);
            if (targetStore.enableDoubleClickAvatar !== nextVal) {
                targetStore.enableDoubleClickAvatar = nextVal;
                changed = true;
            }
        }
        if (raw.disableSingleClickZoom !== undefined) {
            const nextVal = Boolean(raw.disableSingleClickZoom);
            if (targetStore.disableSingleClickZoom !== nextVal) {
                targetStore.disableSingleClickZoom = nextVal;
                changed = true;
            }
        }
        if (raw.autoUnlockThemeBind !== undefined) {
            const nextVal = Boolean(raw.autoUnlockThemeBind);
            if (targetStore.autoUnlockThemeBind !== nextVal) {
                targetStore.autoUnlockThemeBind = nextVal;
                changed = true;
            }
        }
    }

    return changed;
}

export function normalizeAvatarStore(raw) {
    const clean = createEmptyAvatarStore();
    if (raw && typeof raw === 'object') {
        mergeAvatarStoreData(clean, raw, { preferIncomingFlags: true });
    }
    return clean;
}

export function getAvatarStore() {
    return avatarRuntime.store;
}

export function loadAvatarStoreFromHub() {
    const stored = getModuleData(AVATAR_STUDIO_UNIFIED_KEY, null);
    avatarRuntime.store = stored ? normalizeAvatarStore(stored) : createEmptyAvatarStore();
    return avatarRuntime.store;
}

export async function persistAvatarDbToServerFile() {
    const stWin = getStWin();
    try {
        const jsonStr = JSON.stringify(avatarRuntime.store);
        const base64Data = stWin.btoa(unescape(encodeURIComponent(jsonStr)));
        await stWin.fetch('/api/files/upload', {
            method: 'POST',
            headers: getStRequestHeaders(),
            body: JSON.stringify({
                name: AVATAR_DB_FILENAME,
                data: base64Data,
            }),
        });
    } catch (e) {
        console.warn(AVATAR_STUDIO_LOG_PREFIX, '同步写入独立数据文件异常（已安全保存在统一配置库）:', e);
    }
}

export function saveAvatarStore(options = {}) {
    const skipFileSync = Boolean(options.skipFileSync);
    try {
        setModuleData(AVATAR_STUDIO_UNIFIED_KEY, avatarRuntime.store);
    } catch (e) {
        console.warn(AVATAR_STUDIO_LOG_PREFIX, '写入统一存储中心异常:', e);
    }

    if (skipFileSync) return;

    const stWin = getStWin();
    if (avatarRuntime.fileSaveTimer) {
        stWin.clearTimeout(avatarRuntime.fileSaveTimer);
    }
    avatarRuntime.fileSaveTimer = stWin.setTimeout(() => {
        avatarRuntime.fileSaveTimer = null;
        persistAvatarDbToServerFile();
    }, 350);
}

export async function fetchServerAvatarDbJson() {
    const stWin = getStWin();
    try {
        const resp = await stWin.fetch(`${AVATAR_DB_FILE_URL}?t=${Date.now()}`, { cache: 'no-store' });
        if (resp && resp.ok) {
            const parsed = await resp.json();
            if (parsed && typeof parsed === 'object') return parsed;
        }
    } catch (e) {}
    return null;
}

/**
 * 与酒馆 /user/files/tt_avatar_studio_db.json 进行双向去重合并同步，
 * 确保换设备拉取 TauriTavern 文件后立即可用，且旧文件残留的 themeBindings 也会被自动清洗。
 */
export async function syncAvatarStoreWithServerFile() {
    const fileJson = await fetchServerAvatarDbJson();
    if (!fileJson) return false;

    const hadLegacyThemeFields = Boolean(fileJson.themeBindings || fileJson.themeCrops || fileJson.themeCropBoxes);
    const merged = mergeAvatarStoreData(avatarRuntime.store, fileJson, {
        preferIncomingFlags: !hasModuleData(AVATAR_STUDIO_UNIFIED_KEY),
    });

    if (merged) {
        setModuleData(AVATAR_STUDIO_UNIFIED_KEY, avatarRuntime.store);
    }
    if (merged || hadLegacyThemeFields) {
        saveAvatarStore();
    }
    return merged;
}

/**
 * 一次性按设备无感迁移并合并旧版独立脚本数据（localStorage 历史键 + /user/files/tt_avatar_studio_db.json）
 */
export async function migrateAvatarStudioLegacy() {
    const stWin = getStWin();
    let storage = null;
    try {
        storage = stWin.localStorage || window.localStorage;
    } catch (e) {}

    const hadUnified = hasModuleData(AVATAR_STUDIO_UNIFIED_KEY);
    const working = loadAvatarStoreFromHub();
    const beforeUserCount = working.userSharedGallery.length;
    const beforeCharCount = working.charSharedGallery.length;
    const beforeChatCount = Object.keys(working.chatBindings).length + Object.keys(working.chatCrops).length;

    let anyMerged = false;

    // 1. 合并本机旧版 localStorage 缓存（按新到旧顺序，绝不丢失任一版本数据）
    if (storage) {
        for (let i = 0; i < AVATAR_LEGACY_LS_KEYS.length; i++) {
            const key = AVATAR_LEGACY_LS_KEYS[i];
            try {
                const raw = storage.getItem(key);
                if (!raw) continue;
                const parsed = JSON.parse(raw);
                if (parsed && typeof parsed === 'object') {
                    const changed = mergeAvatarStoreData(working, parsed, {
                        preferIncomingFlags: !hadUnified && i === 0,
                    });
                    if (changed) anyMerged = true;
                }
            } catch (e) {}
        }
    }

    // 2. 合并酒馆文件目录中的 /user/files/tt_avatar_studio_db.json
    const fileJson = await fetchServerAvatarDbJson();
    let hadLegacyThemeFields = false;
    if (fileJson) {
        hadLegacyThemeFields = Boolean(fileJson.themeBindings || fileJson.themeCrops || fileJson.themeCropBoxes);
        const changed = mergeAvatarStoreData(working, fileJson, {
            preferIncomingFlags: !hadUnified && !anyMerged,
        });
        if (changed) anyMerged = true;
    }

    if (anyMerged || (!hadUnified && fileJson)) {
        avatarRuntime.store = working;
        saveAvatarStore({ skipFileSync: !hadLegacyThemeFields && !anyMerged });
        if (anyMerged || hadLegacyThemeFields) {
            await persistAvatarDbToServerFile();
        }
    }

    if (!anyMerged) {
        return { migrated: false };
    }

    const addedUser = Math.max(0, working.userSharedGallery.length - beforeUserCount);
    const addedChar = Math.max(0, working.charSharedGallery.length - beforeCharCount);
    const addedChats = Math.max(
        0,
        Object.keys(working.chatBindings).length + Object.keys(working.chatCrops).length - beforeChatCount
    );
    const parts = [];
    if (addedUser > 0) parts.push(`User图库 +${addedUser}`);
    if (addedChar > 0) parts.push(`Char图库 +${addedChar}`);
    if (addedChats > 0) parts.push(`对话绑定 +${addedChats}`);

    return {
        migrated: true,
        summary: parts.length > 0 ? parts.join(' / ') : '已迁入统一同步库',
    };
}

/**
 * 仅在用户主动点「清理已迁移旧缓存」时移除旧版独立脚本的 localStorage 散落缓存；
 * 绝不删除 /user/files/tt_avatar_studio_db.json 同步文件与本机手动主题锁白名单。
 */
export function cleanupAvatarStudioLegacy() {
    let storage = null;
    try {
        storage = getStWin().localStorage || window.localStorage;
    } catch (e) {}
    if (!storage) return { count: 0 };

    let count = 0;
    AVATAR_LEGACY_LS_KEYS.forEach((key) => {
        try {
            if (storage.getItem(key) !== null) {
                storage.removeItem(key);
                count++;
            }
        } catch (e) {}
    });
    return { count };
}

export function exportAvatarStudioData() {
    return normalizeAvatarStore(loadAvatarStoreFromHub());
}

export function importAvatarStudioData(parsed) {
    if (!parsed || typeof parsed !== 'object') return false;
    const working = loadAvatarStoreFromHub();
    mergeAvatarStoreData(working, parsed, { preferIncomingFlags: true });
    avatarRuntime.store = working;
    saveAvatarStore();
    return true;
}

// ============================================================================
// 当前对话作用域 & 图库/绑定/裁剪存取
// ============================================================================
export function getCurrentChatScope() {
    const stWin = getStWin();
    const ctx = getStContext();
    if (ctx) {
        if (ctx.chatId && typeof ctx.chatId === 'string') return ctx.chatId;
        if (typeof ctx.getCurrentChatId === 'function') {
            try {
                const cid = ctx.getCurrentChatId();
                if (cid) return String(cid);
            } catch (e) {}
        }
        const chid = ctx.characterId !== undefined ? ctx.characterId : stWin.this_chid;
        const chars = ctx.characters || stWin.characters;
        if (chid !== undefined && chid !== null && chars && chars[chid] && chars[chid].chat) {
            return String(chars[chid].chat);
        }
        if (ctx.groupId) return `group_${String(ctx.groupId)}`;
    }
    return 'default_chat';
}

export function getSlotKey(targetInfo) {
    if (!targetInfo) return '';
    return (targetInfo.isUser ? 'user::' : 'char::') + targetInfo.avatarKey;
}

export function getCurrentChatBuckets(createIfMissing = false) {
    const store = getAvatarStore();
    const chatId = getCurrentChatScope();
    if (createIfMissing) {
        if (!store.chatBindings[chatId]) store.chatBindings[chatId] = {};
        if (!store.chatCrops[chatId]) store.chatCrops[chatId] = {};
        if (!store.chatCropBoxes[chatId]) store.chatCropBoxes[chatId] = {};
    }
    return {
        chatId,
        bindings: store.chatBindings[chatId] || {},
        crops: store.chatCrops[chatId] || {},
        cropBoxes: store.chatCropBoxes[chatId] || {},
    };
}

export function getPublicGalleryList(isUser) {
    const store = getAvatarStore();
    return isUser ? store.userSharedGallery : store.charSharedGallery;
}

export function addOriginalToPublicGallery(isUser, serverPath) {
    const cp = cleanPath(serverPath);
    if (!cp || isCroppedImagePath(cp)) return;
    const store = getAvatarStore();
    const list = isUser ? store.userSharedGallery : store.charSharedGallery;
    if (!list.includes(cp)) {
        list.unshift(cp);
    }
}

export function removeOriginalFromPublicGallery(isUser, imgPath) {
    const cp = cleanPath(imgPath);
    const store = getAvatarStore();
    if (isUser) {
        store.userSharedGallery = store.userSharedGallery.filter((item) => cleanPath(item) !== cp);
    } else {
        store.charSharedGallery = store.charSharedGallery.filter((item) => cleanPath(item) !== cp);
    }
    Object.keys(store.chatBindings).forEach((cId) => {
        const b = store.chatBindings[cId];
        if (b && typeof b === 'object') {
            Object.keys(b).forEach((sk) => {
                if (cleanPath(b[sk]) === cp) delete b[sk];
            });
        }
    });
    Object.keys(store.chatCrops).forEach((cId2) => {
        const cm = store.chatCrops[cId2];
        if (cm && typeof cm === 'object') {
            Object.keys(cm).forEach((sk2) => {
                if (cm[sk2] && typeof cm[sk2] === 'object') {
                    delete cm[sk2][cp];
                    delete cm[sk2][imgPath];
                }
            });
        }
    });
}

export function resolveOverrideInChat(chatBuckets, slotKey, rawAvatarId) {
    if (!chatBuckets || !slotKey) return '';
    const boundPath = chatBuckets.bindings[slotKey] || '';
    const baseKey = boundPath ? cleanPath(boundPath) : rawAvatarId;
    const cropMap = chatBuckets.crops[slotKey];
    let cropPath = '';
    if (cropMap && typeof cropMap === 'object') {
        cropPath = cropMap[baseKey] || cropMap[boundPath] || cropMap[rawAvatarId] || '';
    }
    const finalPath = cropPath || boundPath;
    return finalPath ? cleanPath(finalPath) : '';
}

export function getActiveOverrideUrlForTarget(targetInfo) {
    if (!targetInfo) return '';
    const slotKey = getSlotKey(targetInfo);
    return resolveOverrideInChat(getCurrentChatBuckets(false), slotKey, targetInfo.avatarKey);
}

export function getActiveCropUrlForBase(slotKey, baseKey) {
    if (!slotKey || !baseKey) return '';
    const buckets = getCurrentChatBuckets(false);
    const cropMap = buckets.crops[slotKey];
    if (cropMap && typeof cropMap === 'object') {
        const c = cropMap[cleanPath(baseKey)] || cropMap[baseKey] || '';
        return c ? cleanPath(c) : '';
    }
    return '';
}

export function getSavedCropBox(slotKey, baseKey) {
    if (!slotKey || !baseKey) return null;
    const buckets = getCurrentChatBuckets(false);
    const boxMap = buckets.cropBoxes[slotKey];
    if (boxMap && typeof boxMap === 'object') {
        return boxMap[cleanPath(baseKey)] || boxMap[baseKey] || null;
    }
    return null;
}

export function setSavedCropBox(slotKey, baseKey, boxData) {
    if (!slotKey || !baseKey) return;
    const buckets = getCurrentChatBuckets(true);
    if (!buckets.cropBoxes[slotKey] || typeof buckets.cropBoxes[slotKey] !== 'object') {
        buckets.cropBoxes[slotKey] = {};
    }
    if (!boxData) {
        delete buckets.cropBoxes[slotKey][cleanPath(baseKey)];
        delete buckets.cropBoxes[slotKey][baseKey];
    } else {
        buckets.cropBoxes[slotKey][cleanPath(baseKey)] = boxData;
    }
}
