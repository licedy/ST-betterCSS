// 统一插件库双层配置存储中心：
// 主存储：SillyTavern / TauriTavern 原生 extensionSettings["st_bettercss_suite"]（随酒馆 settings.json 跨设备同步）
// 镜像兜底：浏览器 localStorage（离线或无宿主环境下无缝读写）
// 跨端双机安全合并：通过本机专属 deviceId + 同步的 meta.mergedDevices 矩阵，确保电脑与手机的旧数据各自无损去重合并、互不覆盖

import { getStContext, getStWin } from './env.js';
import {
    DEVICE_ID_STORAGE_KEY,
    DEVICE_LEGACY_MERGED_KEY,
    MODULE_SETTINGS_KEY,
    SUITE_LS_MIRROR_KEY,
    SUITE_STORAGE_KEY,
} from './version.js';

export const SUITE_SCHEMA_VERSION = 1;
// 宿主已开启 extensionSettings 跨端同步时，localStorage 镜像仅作轻量离线兜底，超过 256 KB 则不再占用宝贵的 localStorage 配额
const MAX_HOST_SYNCED_MIRROR_BYTES = 256 * 1024;

const DEFAULT_CORE_CONFIG = {
    moduleEnabled: {
        bgm: true,
        'css-editor': true,
        'font-manager': true,
        'css-templates': true,
        'floating-dock': true,
        'avatar-studio': true,
    },
    lastActiveTool: 'bgm',
    uiThemeMode: 'theme',
};

function getSafeLocalStorage() {
    try {
        return getStWin().localStorage || window.localStorage;
    } catch (e) {
        return null;
    }
}

function deepClone(obj) {
    if (obj === null || obj === undefined) return obj;
    try {
        return JSON.parse(JSON.stringify(obj));
    } catch (e) {
        return obj;
    }
}

export function getStExtensionSettingsContext() {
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

let cachedDeviceId = '';
let cachedMirrorRoot = null;
let cachedMirrorLoaded = false;
let mirrorWriteTimer = null;
let pendingMirrorPayload = null;

export function getCurrentDeviceId() {
    if (cachedDeviceId) return cachedDeviceId;
    const storage = getSafeLocalStorage();
    if (!storage) return 'dev_ephemeral';
    try {
        let id = storage.getItem(DEVICE_ID_STORAGE_KEY);
        if (!id || typeof id !== 'string') {
            id = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
            storage.setItem(DEVICE_ID_STORAGE_KEY, id);
        }
        cachedDeviceId = id;
        return id;
    } catch (e) {
        return 'dev_ephemeral';
    }
}

function createEmptySuiteRoot() {
    return {
        schemaVersion: SUITE_SCHEMA_VERSION,
        updatedAt: 0,
        core: deepClone(DEFAULT_CORE_CONFIG),
        modules: {},
        meta: {
            mergedDevices: {}, // { [moduleId]: string[] (deviceIds) }
        },
    };
}

function normalizeCoreSlice(rawCore) {
    const core = {
        moduleEnabled: Object.assign({}, DEFAULT_CORE_CONFIG.moduleEnabled),
        lastActiveTool: DEFAULT_CORE_CONFIG.lastActiveTool,
        uiThemeMode: DEFAULT_CORE_CONFIG.uiThemeMode,
    };
    if (rawCore && typeof rawCore === 'object') {
        if (rawCore.moduleEnabled && typeof rawCore.moduleEnabled === 'object') {
            core.moduleEnabled = Object.assign(core.moduleEnabled, rawCore.moduleEnabled);
        }
        if (typeof rawCore.lastActiveTool === 'string' && rawCore.lastActiveTool) {
            core.lastActiveTool = rawCore.lastActiveTool;
        }
        if (rawCore.uiThemeMode === 'day' || rawCore.uiThemeMode === 'night' || rawCore.uiThemeMode === 'theme') {
            core.uiThemeMode = rawCore.uiThemeMode;
        }
    }
    return core;
}

function normalizeMetaSlice(rawMeta) {
    const meta = { mergedDevices: {} };
    if (rawMeta && typeof rawMeta === 'object' && rawMeta.mergedDevices && typeof rawMeta.mergedDevices === 'object') {
        const cleaned = {};
        Object.keys(rawMeta.mergedDevices).forEach((k) => {
            const arr = rawMeta.mergedDevices[k];
            if (Array.isArray(arr)) {
                cleaned[k] = Array.from(new Set(arr.filter((x) => typeof x === 'string' && x)));
            }
        });
        meta.mergedDevices = cleaned;
    }
    return meta;
}

function normalizeSuiteRoot(raw, { cloneModules = true } = {}) {
    if (!raw || typeof raw !== 'object') return createEmptySuiteRoot();
    return {
        schemaVersion: typeof raw.schemaVersion === 'number' ? raw.schemaVersion : SUITE_SCHEMA_VERSION,
        updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
        core: normalizeCoreSlice(raw.core),
        modules:
            raw.modules && typeof raw.modules === 'object'
                ? cloneModules
                    ? deepClone(raw.modules)
                    : Object.assign({}, raw.modules)
                : {},
        meta: normalizeMetaSlice(raw.meta),
    };
}

function readMirrorRoot() {
    if (cachedMirrorLoaded) return cachedMirrorRoot;
    cachedMirrorLoaded = true;
    const storage = getSafeLocalStorage();
    if (!storage) return null;
    try {
        const raw = storage.getItem(SUITE_LS_MIRROR_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
            cachedMirrorRoot = parsed;
            return parsed;
        }
    } catch (e) {}
    return null;
}

function commitMirrorRootNow(root, hostWriteSucceeded = false) {
    const storage = getSafeLocalStorage();
    if (!storage) return;
    try {
        const serialized = JSON.stringify(root);
        const approxBytes = (SUITE_LS_MIRROR_KEY.length + serialized.length) * 2;
        if (hostWriteSucceeded && approxBytes > MAX_HOST_SYNCED_MIRROR_BYTES) {
            if (storage.getItem(SUITE_LS_MIRROR_KEY) !== null) {
                storage.removeItem(SUITE_LS_MIRROR_KEY);
            }
            return;
        }
        storage.setItem(SUITE_LS_MIRROR_KEY, serialized);
    } catch (e) {
        // localStorage 空间受限时静默忽略，主存储仍在 extensionSettings
    }
}

function writeMirrorRoot(root, hostWriteSucceeded = false) {
    cachedMirrorLoaded = true;
    cachedMirrorRoot = root;

    // 离线/无宿主模式下同步立即落盘；已写入酒馆 extensionSettings 时防抖异步写镜像，避免高频操作重复序列化大 JSON 阻塞主线程
    if (!hostWriteSucceeded) {
        if (mirrorWriteTimer) {
            clearTimeout(mirrorWriteTimer);
            mirrorWriteTimer = null;
        }
        pendingMirrorPayload = null;
        commitMirrorRootNow(root, false);
        return;
    }

    pendingMirrorPayload = { root, hostWriteSucceeded: true };
    if (mirrorWriteTimer) return;
    mirrorWriteTimer = setTimeout(() => {
        mirrorWriteTimer = null;
        const payload = pendingMirrorPayload;
        pendingMirrorPayload = null;
        if (payload) {
            commitMirrorRootNow(payload.root, payload.hostWriteSucceeded);
        }
    }, 180);
}

export function flushPendingMirrorWrite() {
    if (mirrorWriteTimer) {
        clearTimeout(mirrorWriteTimer);
        mirrorWriteTimer = null;
    }
    if (pendingMirrorPayload) {
        const payload = pendingMirrorPayload;
        pendingMirrorPayload = null;
        commitMirrorRootNow(payload.root, payload.hostWriteSucceeded);
    }
}

export function hasHostSyncedSuiteRoot() {
    const hostCtx = getStExtensionSettingsContext();
    return Boolean(
        hostCtx &&
            hostCtx.settings &&
            hostCtx.settings[SUITE_STORAGE_KEY] &&
            typeof hostCtx.settings[SUITE_STORAGE_KEY] === 'object'
    );
}

export function estimateLocalStorageEntryBytes(key, value) {
    const kLen = typeof key === 'string' ? key.length : 0;
    const vLen = typeof value === 'string' ? value.length : 0;
    return (kLen + vLen) * 2;
}

export function removeLocalStorageKeysWithBytes(keys, storageOverride = null) {
    const storage = storageOverride || getSafeLocalStorage();
    if (!storage || !Array.isArray(keys) || keys.length === 0) {
        return { count: 0, bytes: 0, keys: [] };
    }
    const seen = new Set();
    let count = 0;
    let bytes = 0;
    const removed = [];
    keys.forEach((k) => {
        if (typeof k !== 'string' || !k || seen.has(k)) return;
        seen.add(k);
        try {
            const val = storage.getItem(k);
            if (val !== null) {
                bytes += estimateLocalStorageEntryBytes(k, val);
                storage.removeItem(k);
                count++;
                removed.push(k);
            }
        } catch (e) {}
    });
    return { count, bytes, keys: removed };
}

export function formatFreedBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n <= 0) return '0 B';
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
    if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${n} B`;
}

export function trimOversizedMirrorIfHostSynced() {
    if (!hasHostSyncedSuiteRoot()) return { count: 0, bytes: 0 };
    const storage = getSafeLocalStorage();
    if (!storage) return { count: 0, bytes: 0 };
    try {
        const val = storage.getItem(SUITE_LS_MIRROR_KEY);
        if (val === null) return { count: 0, bytes: 0 };
        const bytes = estimateLocalStorageEntryBytes(SUITE_LS_MIRROR_KEY, val);
        if (bytes > MAX_HOST_SYNCED_MIRROR_BYTES) {
            storage.removeItem(SUITE_LS_MIRROR_KEY);
            return { count: 1, bytes };
        }
    } catch (e) {}
    return { count: 0, bytes: 0 };
}

/**
 * 内部零拷贝读取当前活跃配置根引用（严禁调用方原地篡改其返回值内部嵌套对象）。
 * 仅在宿主尚未就绪且首次从镜像升迁至宿主时才触发一次深拷贝。
 */
function peekSuiteRootRef() {
    const hostCtx = getStExtensionSettingsContext();
    const hostRaw =
        hostCtx && hostCtx.settings && hostCtx.settings[SUITE_STORAGE_KEY] && typeof hostCtx.settings[SUITE_STORAGE_KEY] === 'object'
            ? hostCtx.settings[SUITE_STORAGE_KEY]
            : null;

    if (hostRaw) {
        return hostRaw;
    }

    const mirrorRaw = readMirrorRoot();
    if (mirrorRaw) {
        if (hostCtx && hostCtx.settings) {
            try {
                const normalized = normalizeSuiteRoot(mirrorRaw, { cloneModules: true });
                hostCtx.settings[SUITE_STORAGE_KEY] = normalized;
                if (typeof hostCtx.save === 'function') hostCtx.save();
                return normalized;
            } catch (e) {}
        }
        return mirrorRaw;
    }

    return null;
}

export function loadSuiteRoot() {
    const raw = peekSuiteRootRef();
    if (!raw) return createEmptySuiteRoot();
    return normalizeSuiteRoot(raw, { cloneModules: true });
}

function commitNormalizedSuiteRoot(normalized) {
    normalized.updatedAt = Date.now();
    let hostWriteSucceeded = false;
    const hostCtx = getStExtensionSettingsContext();
    if (hostCtx && hostCtx.settings) {
        try {
            hostCtx.settings[SUITE_STORAGE_KEY] = normalized;
            if (typeof hostCtx.save === 'function') {
                hostCtx.save();
            }
            hostWriteSucceeded = true;
        } catch (e) {
            console.warn('[ST-betterCSS][StorageHub] 写入酒馆 extensionSettings 失败，已回落至本地镜像:', e);
        }
    }
    writeMirrorRoot(normalized, hostWriteSucceeded);
    return normalized;
}

export function saveSuiteRoot(root) {
    const normalized = normalizeSuiteRoot(root, { cloneModules: true });
    return commitNormalizedSuiteRoot(normalized);
}

export function getCoreConfig() {
    const raw = peekSuiteRootRef();
    return normalizeCoreSlice(raw && raw.core);
}

export function updateCoreConfig(updater) {
    const raw = peekSuiteRootRef();
    const shallowRoot = normalizeSuiteRoot(raw, { cloneModules: false });
    const nextCore =
        typeof updater === 'function'
            ? updater(deepClone(shallowRoot.core))
            : Object.assign({}, shallowRoot.core, updater || {});
    shallowRoot.core = normalizeCoreSlice(nextCore);
    return deepClone(commitNormalizedSuiteRoot(shallowRoot).core);
}

export function getModuleData(storageKey, fallback = null) {
    if (!storageKey) return deepClone(fallback);
    const raw = peekSuiteRootRef();
    if (
        raw &&
        raw.modules &&
        typeof raw.modules === 'object' &&
        Object.prototype.hasOwnProperty.call(raw.modules, storageKey) &&
        raw.modules[storageKey] !== undefined
    ) {
        return deepClone(raw.modules[storageKey]);
    }
    return deepClone(fallback);
}

export function hasModuleData(storageKey) {
    if (!storageKey) return false;
    const raw = peekSuiteRootRef();
    return Boolean(
        raw &&
            raw.modules &&
            typeof raw.modules === 'object' &&
            Object.prototype.hasOwnProperty.call(raw.modules, storageKey) &&
            raw.modules[storageKey] !== null &&
            raw.modules[storageKey] !== undefined
    );
}

export function setModuleData(storageKey, value) {
    if (!storageKey) return null;
    const raw = peekSuiteRootRef();
    const shallowRoot = normalizeSuiteRoot(raw, { cloneModules: false });
    shallowRoot.modules[storageKey] = deepClone(value);
    commitNormalizedSuiteRoot(shallowRoot);
    return value;
}

export function updateModuleData(storageKey, updater, fallback = {}) {
    const current = getModuleData(storageKey, fallback);
    const next = typeof updater === 'function' ? updater(current) : Object.assign({}, current || {}, updater || {});
    setModuleData(storageKey, next);
    return next;
}

// ---------- 本机迁移状态管理（核心：确保电脑和手机都能独立合并各自的旧数据，互不覆盖） ----------

let cachedLocalDeviceMergedMap = null;

function readLocalDeviceMergedMap() {
    if (cachedLocalDeviceMergedMap) return cachedLocalDeviceMergedMap;
    const storage = getSafeLocalStorage();
    if (!storage) return {};
    try {
        const raw = storage.getItem(DEVICE_LEGACY_MERGED_KEY);
        if (!raw) {
            cachedLocalDeviceMergedMap = {};
            return cachedLocalDeviceMergedMap;
        }
        const parsed = JSON.parse(raw);
        cachedLocalDeviceMergedMap = parsed && typeof parsed === 'object' ? parsed : {};
        return cachedLocalDeviceMergedMap;
    } catch (e) {
        return {};
    }
}

function writeLocalDeviceMergedMap(map) {
    cachedLocalDeviceMergedMap = map && typeof map === 'object' ? Object.assign({}, map) : {};
    const storage = getSafeLocalStorage();
    if (!storage) return;
    try {
        storage.setItem(DEVICE_LEGACY_MERGED_KEY, JSON.stringify(cachedLocalDeviceMergedMap));
    } catch (e) {}
}

/**
 * 判断“当前这台设备”的旧脚本数据是否已经合并进了“当前加载的这套同步配置”中：
 * - 如果当前同步配置（可能刚从另一台设备拉取）的 meta.mergedDevices[moduleId] 里不含本机 deviceId，
 *   哪怕本机之前曾经跑过迁移，也会再次把本机尚存的旧数据做去重合并！
 */
export function isCurrentDeviceMergedInSuite(moduleId) {
    if (!moduleId) return true;
    const deviceId = getCurrentDeviceId();
    const raw = peekSuiteRootRef();
    const list =
        raw && raw.meta && raw.meta.mergedDevices && Array.isArray(raw.meta.mergedDevices[moduleId])
            ? raw.meta.mergedDevices[moduleId]
            : [];
    if (list.includes(deviceId)) return true;

    // 如果当前处于无宿主环境（纯 localStorage），回退看本机标记
    const hostCtx = getStExtensionSettingsContext();
    if (!hostCtx) {
        const localMap = readLocalDeviceMergedMap();
        return Boolean(localMap[moduleId]);
    }
    return false;
}

export function markCurrentDeviceMergedInSuite(moduleId) {
    if (!moduleId) return;
    const deviceId = getCurrentDeviceId();
    const raw = peekSuiteRootRef();
    const shallowRoot = normalizeSuiteRoot(raw, { cloneModules: false });
    const list = Array.isArray(shallowRoot.meta.mergedDevices[moduleId])
        ? shallowRoot.meta.mergedDevices[moduleId].slice()
        : [];
    if (!list.includes(deviceId)) {
        list.push(deviceId);
        // 最多保留最近 20 台设备 ID，防止无限增长
        shallowRoot.meta.mergedDevices[moduleId] = list.slice(-20);
        commitNormalizedSuiteRoot(shallowRoot);
    }
    const localMap = Object.assign({}, readLocalDeviceMergedMap());
    localMap[moduleId] = Date.now();
    writeLocalDeviceMergedMap(localMap);
}

export function clearCurrentDeviceMergedMarkers() {
    const deviceId = getCurrentDeviceId();
    const raw = peekSuiteRootRef();
    const shallowRoot = normalizeSuiteRoot(raw, { cloneModules: false });
    if (shallowRoot.meta && shallowRoot.meta.mergedDevices) {
        Object.keys(shallowRoot.meta.mergedDevices).forEach((k) => {
            if (Array.isArray(shallowRoot.meta.mergedDevices[k])) {
                shallowRoot.meta.mergedDevices[k] = shallowRoot.meta.mergedDevices[k].filter((id) => id !== deviceId);
            }
        });
        commitNormalizedSuiteRoot(shallowRoot);
    }
    cachedLocalDeviceMergedMap = {};
    const storage = getSafeLocalStorage();
    if (storage) {
        try {
            storage.removeItem(DEVICE_LEGACY_MERGED_KEY);
        } catch (e) {}
    }
}

// ---------- 总控核心配置（开关 / 外观模式 / 上次打开模块）的一次性无感迁移 ----------

function normalizeUiMode(val) {
    return val === 'day' || val === 'night' || val === 'theme' ? val : '';
}

export function migrateLegacyCoreSettings() {
    if (isCurrentDeviceMergedInSuite('core')) return { migrated: false };
    const storage = getSafeLocalStorage();
    let changed = false;

    try {
        const legacyRaw = storage ? storage.getItem(MODULE_SETTINGS_KEY) : null;
        const legacyFmTheme =
            normalizeUiMode(storage ? storage.getItem('fmPro_stbcUiThemeMode_v1') : '') ||
            normalizeUiMode(storage ? storage.getItem('fmPro_integratedUiTheme_v1') : '');

        if (legacyRaw || legacyFmTheme) {
            const root = loadSuiteRoot();
            const parsed = legacyRaw ? JSON.parse(legacyRaw) : {};
            const hasExistingCore = root.updatedAt > 0;

            if (!hasExistingCore) {
                if (parsed && typeof parsed === 'object') {
                    if (parsed.enableBgm !== undefined) root.core.moduleEnabled.bgm = parsed.enableBgm !== false;
                    if (parsed.enableCssEditor !== undefined) root.core.moduleEnabled['css-editor'] = parsed.enableCssEditor !== false;
                    if (parsed.enableFontManager !== undefined) root.core.moduleEnabled['font-manager'] = parsed.enableFontManager !== false;
                    if (parsed.enableCssTemplates !== undefined) root.core.moduleEnabled['css-templates'] = parsed.enableCssTemplates !== false;
                    if (parsed.enableFloatingDock !== undefined) root.core.moduleEnabled['floating-dock'] = parsed.enableFloatingDock !== false;
                    if (typeof parsed.lastActiveTool === 'string' && parsed.lastActiveTool) {
                        root.core.lastActiveTool = parsed.lastActiveTool;
                    }
                    const mode = normalizeUiMode(parsed.uiThemeMode) || legacyFmTheme;
                    if (mode) root.core.uiThemeMode = mode;
                } else if (legacyFmTheme) {
                    root.core.uiThemeMode = legacyFmTheme;
                }
                saveSuiteRoot(root);
                changed = true;
            }
        }
    } catch (e) {
        console.warn('[ST-betterCSS][StorageHub] 迁移旧版核心设置失败:', e);
    }

    markCurrentDeviceMergedInSuite('core');
    return { migrated: changed };
}

export function cleanupLegacyCoreKeys() {
    return removeLocalStorageKeysWithBytes([
        MODULE_SETTINGS_KEY,
        'fmPro_integratedUiTheme_v1',
        'fmPro_stbcUiThemeMode_v1',
    ]);
}

export function isUsingHostSyncedStorage() {
    return Boolean(getStExtensionSettingsContext());
}
