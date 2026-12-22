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

export function getCurrentDeviceId() {
    const storage = getSafeLocalStorage();
    if (!storage) return 'dev_ephemeral';
    try {
        let id = storage.getItem(DEVICE_ID_STORAGE_KEY);
        if (!id || typeof id !== 'string') {
            id = 'dev_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
            storage.setItem(DEVICE_ID_STORAGE_KEY, id);
        }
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

function normalizeSuiteRoot(raw) {
    const base = createEmptySuiteRoot();
    if (!raw || typeof raw !== 'object') return base;

    base.schemaVersion = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : SUITE_SCHEMA_VERSION;
    base.updatedAt = typeof raw.updatedAt === 'number' ? raw.updatedAt : 0;

    if (raw.core && typeof raw.core === 'object') {
        if (raw.core.moduleEnabled && typeof raw.core.moduleEnabled === 'object') {
            base.core.moduleEnabled = Object.assign({}, base.core.moduleEnabled, raw.core.moduleEnabled);
        }
        if (typeof raw.core.lastActiveTool === 'string' && raw.core.lastActiveTool) {
            base.core.lastActiveTool = raw.core.lastActiveTool;
        }
        if (raw.core.uiThemeMode === 'day' || raw.core.uiThemeMode === 'night' || raw.core.uiThemeMode === 'theme') {
            base.core.uiThemeMode = raw.core.uiThemeMode;
        }
    }

    if (raw.modules && typeof raw.modules === 'object') {
        base.modules = deepClone(raw.modules);
    }

    if (raw.meta && typeof raw.meta === 'object' && raw.meta.mergedDevices && typeof raw.meta.mergedDevices === 'object') {
        const cleaned = {};
        Object.keys(raw.meta.mergedDevices).forEach((k) => {
            const arr = raw.meta.mergedDevices[k];
            if (Array.isArray(arr)) {
                cleaned[k] = Array.from(new Set(arr.filter((x) => typeof x === 'string' && x)));
            }
        });
        base.meta.mergedDevices = cleaned;
    }

    return base;
}

function readMirrorRoot() {
    const storage = getSafeLocalStorage();
    if (!storage) return null;
    try {
        const raw = storage.getItem(SUITE_LS_MIRROR_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
    } catch (e) {}
    return null;
}

function writeMirrorRoot(root) {
    const storage = getSafeLocalStorage();
    if (!storage) return;
    try {
        storage.setItem(SUITE_LS_MIRROR_KEY, JSON.stringify(root));
    } catch (e) {
        // localStorage 空间受限时静默忽略，主存储仍在 extensionSettings
    }
}

export function loadSuiteRoot() {
    const hostCtx = getStExtensionSettingsContext();
    const hostRaw =
        hostCtx && hostCtx.settings && hostCtx.settings[SUITE_STORAGE_KEY] && typeof hostCtx.settings[SUITE_STORAGE_KEY] === 'object'
            ? hostCtx.settings[SUITE_STORAGE_KEY]
            : null;

    if (hostRaw) {
        const normalized = normalizeSuiteRoot(hostRaw);
        return normalized;
    }

    const mirrorRaw = readMirrorRoot();
    if (mirrorRaw) {
        const normalized = normalizeSuiteRoot(mirrorRaw);
        // 如果宿主环境已就绪但尚未写入统一键，把本地镜像同步到宿主 extensionSettings
        if (hostCtx && hostCtx.settings) {
            try {
                hostCtx.settings[SUITE_STORAGE_KEY] = deepClone(normalized);
                if (typeof hostCtx.save === 'function') hostCtx.save();
            } catch (e) {}
        }
        return normalized;
    }

    return createEmptySuiteRoot();
}

export function saveSuiteRoot(root) {
    const normalized = normalizeSuiteRoot(root);
    normalized.updatedAt = Date.now();

    const hostCtx = getStExtensionSettingsContext();
    if (hostCtx && hostCtx.settings) {
        try {
            hostCtx.settings[SUITE_STORAGE_KEY] = deepClone(normalized);
            if (typeof hostCtx.save === 'function') {
                hostCtx.save();
            }
        } catch (e) {
            console.warn('[ST-betterCSS][StorageHub] 写入酒馆 extensionSettings 失败，已回落至本地镜像:', e);
        }
    }

    writeMirrorRoot(normalized);
    return normalized;
}

export function getCoreConfig() {
    return loadSuiteRoot().core;
}

export function updateCoreConfig(updater) {
    const root = loadSuiteRoot();
    const nextCore = typeof updater === 'function' ? updater(deepClone(root.core)) : Object.assign({}, root.core, updater || {});
    root.core = nextCore;
    return saveSuiteRoot(root).core;
}

export function getModuleData(storageKey, fallback = null) {
    if (!storageKey) return deepClone(fallback);
    const root = loadSuiteRoot();
    if (Object.prototype.hasOwnProperty.call(root.modules, storageKey) && root.modules[storageKey] !== undefined) {
        return deepClone(root.modules[storageKey]);
    }
    return deepClone(fallback);
}

export function hasModuleData(storageKey) {
    if (!storageKey) return false;
    const root = loadSuiteRoot();
    return Object.prototype.hasOwnProperty.call(root.modules, storageKey) && root.modules[storageKey] !== null && root.modules[storageKey] !== undefined;
}

export function setModuleData(storageKey, value) {
    if (!storageKey) return null;
    const root = loadSuiteRoot();
    root.modules[storageKey] = deepClone(value);
    saveSuiteRoot(root);
    return value;
}

export function updateModuleData(storageKey, updater, fallback = {}) {
    const current = getModuleData(storageKey, fallback);
    const next = typeof updater === 'function' ? updater(current) : Object.assign({}, current || {}, updater || {});
    setModuleData(storageKey, next);
    return next;
}

// ---------- 本机迁移状态管理（核心：确保电脑和手机都能独立合并各自的旧数据，互不覆盖） ----------

function readLocalDeviceMergedMap() {
    const storage = getSafeLocalStorage();
    if (!storage) return {};
    try {
        const raw = storage.getItem(DEVICE_LEGACY_MERGED_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
        return {};
    }
}

function writeLocalDeviceMergedMap(map) {
    const storage = getSafeLocalStorage();
    if (!storage) return;
    try {
        storage.setItem(DEVICE_LEGACY_MERGED_KEY, JSON.stringify(map || {}));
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
    const root = loadSuiteRoot();
    const list = root.meta && root.meta.mergedDevices && Array.isArray(root.meta.mergedDevices[moduleId])
        ? root.meta.mergedDevices[moduleId]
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
    const root = loadSuiteRoot();
    if (!root.meta) root.meta = { mergedDevices: {} };
    if (!root.meta.mergedDevices) root.meta.mergedDevices = {};
    const list = Array.isArray(root.meta.mergedDevices[moduleId]) ? root.meta.mergedDevices[moduleId] : [];
    if (!list.includes(deviceId)) {
        list.push(deviceId);
        // 最多保留最近 20 台设备 ID，防止无限增长
        root.meta.mergedDevices[moduleId] = list.slice(-20);
        saveSuiteRoot(root);
    }
    const localMap = readLocalDeviceMergedMap();
    localMap[moduleId] = Date.now();
    writeLocalDeviceMergedMap(localMap);
}

export function clearCurrentDeviceMergedMarkers() {
    const deviceId = getCurrentDeviceId();
    const root = loadSuiteRoot();
    if (root.meta && root.meta.mergedDevices) {
        Object.keys(root.meta.mergedDevices).forEach((k) => {
            if (Array.isArray(root.meta.mergedDevices[k])) {
                root.meta.mergedDevices[k] = root.meta.mergedDevices[k].filter((id) => id !== deviceId);
            }
        });
        saveSuiteRoot(root);
    }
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
    const storage = getSafeLocalStorage();
    if (!storage) return 0;
    const keys = [MODULE_SETTINGS_KEY, 'fmPro_integratedUiTheme_v1'];
    let count = 0;
    keys.forEach((k) => {
        try {
            if (storage.getItem(k) !== null) {
                storage.removeItem(k);
                count++;
            }
        } catch (e) {}
    });
    return count;
}

export function isUsingHostSyncedStorage() {
    return Boolean(getStExtensionSettingsContext());
}
