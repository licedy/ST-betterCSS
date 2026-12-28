// 本机独立记忆当前整体美化（纯浏览器 localStorage，绝不写入 settings.json）
// 目的：保持全部插件数据自动跨端同步的同时，让电脑与手机各自记住“本机上次使用的整体美化（#themes）”
import { getJq, getStContext, getStDoc, getStWin } from './env.js';
import { normalizeThemeKey } from './utils.js';

export const LOCAL_THEME_STORAGE_KEY = 'stBetterCss_LocalDeviceTheme_v1';
export const LOCAL_THEME_ENABLED_KEY = 'stBetterCss_LocalDeviceThemeEnabled_v1';

const THEME_SELECT_SELECTOR = '#themes, select[name="theme"], #ui_preset_select';

let isInitialized = false;
let isProgrammaticRestore = false;
let userTouchedThemeThisSession = false;
let startupRestorePending = false;
let lastChatChangedAt = 0;
let startupPollTimer = null;
let startupSettleTimer = null;
let restoreFlagTimer = null;
let nativeChangeHandler = null;
let chatChangedHandler = null;
const startupSettledListeners = new Set();

function markStartupRestoreSettled() {
    if (!startupRestorePending) return;
    startupRestorePending = false;
    const listeners = Array.from(startupSettledListeners);
    startupSettledListeners.clear();
    listeners.forEach((cb) => {
        try {
            cb();
        } catch (e) {}
    });
}

export function isLocalThemeRestorePending() {
    return Boolean(isInitialized && startupRestorePending && !userTouchedThemeThisSession && isLocalThemeMemoryEnabled());
}

export function onLocalThemeRestoreSettled(cb) {
    if (typeof cb !== 'function') return () => {};
    if (!isLocalThemeRestorePending()) {
        setTimeout(() => {
            try { cb(); } catch (e) {}
        }, 0);
        return () => {};
    }
    startupSettledListeners.add(cb);
    return () => {
        startupSettledListeners.delete(cb);
    };
}

function getLocalStorageSafe() {
    try {
        return getStWin().localStorage || window.localStorage;
    } catch (e) {
        return null;
    }
}

export function isLocalThemeMemoryEnabled() {
    const storage = getLocalStorageSafe();
    if (!storage) return true;
    try {
        const raw = storage.getItem(LOCAL_THEME_ENABLED_KEY);
        if (raw === '0' || raw === 'false') return false;
        return true;
    } catch (e) {
        return true;
    }
}

export function setLocalThemeMemoryEnabled(enabled) {
    const storage = getLocalStorageSafe();
    const flag = Boolean(enabled);
    if (storage) {
        try {
            storage.setItem(LOCAL_THEME_ENABLED_KEY, flag ? '1' : '0');
        } catch (e) {}
    }
    if (flag) {
        const cur = readCurrentSelectThemeValue();
        if (cur) writeLocalSavedTheme(cur);
    } else {
        markStartupRestoreSettled();
    }
    return flag;
}

export function readLocalSavedTheme() {
    const storage = getLocalStorageSafe();
    if (!storage) return '';
    try {
        return String(storage.getItem(LOCAL_THEME_STORAGE_KEY) || '').trim();
    } catch (e) {
        return '';
    }
}

export function writeLocalSavedTheme(rawThemeValue) {
    const clean = String(rawThemeValue || '').trim();
    if (!clean) return '';
    const storage = getLocalStorageSafe();
    if (!storage) return clean;
    try {
        storage.setItem(LOCAL_THEME_STORAGE_KEY, clean);
    } catch (e) {}
    return clean;
}

function getThemeSelectEl() {
    const stDoc = getStDoc();
    if (!stDoc) return null;
    try {
        return stDoc.getElementById('themes') || stDoc.querySelector(THEME_SELECT_SELECTOR);
    } catch (e) {
        return null;
    }
}

function readCurrentSelectThemeValue(sel = null) {
    const target = sel || getThemeSelectEl();
    if (!target) return '';
    try {
        const val = String(target.value || '').trim();
        if (val) return val;
        const opt = target.options && target.selectedIndex >= 0 ? target.options[target.selectedIndex] : null;
        return opt ? String(opt.value || opt.textContent || opt.text || '').trim() : '';
    } catch (e) {
        return '';
    }
}

export function findMatchingThemeOption(options, savedThemeRaw) {
    if (!options || !savedThemeRaw) return null;
    const savedRaw = String(savedThemeRaw).trim();
    const savedKey = normalizeThemeKey(savedRaw).toLowerCase();
    if (!savedRaw && !savedKey) return null;

    const list = Array.from(options);
    // 1. 优先精确匹配 option.value
    for (let i = 0; i < list.length; i++) {
        const opt = list[i];
        if (String(opt.value || '').trim() === savedRaw) return opt;
    }
    // 2. 兼容 .json/.css 后缀或显示名称匹配
    for (let i = 0; i < list.length; i++) {
        const opt = list[i];
        const valKey = normalizeThemeKey(String(opt.value || '')).toLowerCase();
        const txtKey = normalizeThemeKey(String(opt.textContent || opt.text || '')).toLowerCase();
        if (savedKey && (valKey === savedKey || txtKey === savedKey)) {
            return opt;
        }
    }
    return null;
}

function restoreLocalThemeIfNeeded(sel) {
    if (!isInitialized || userTouchedThemeThisSession || !isLocalThemeMemoryEnabled()) {
        markStartupRestoreSettled();
        return;
    }
    const target = sel || getThemeSelectEl();
    if (!target || !target.options || target.options.length === 0) {
        markStartupRestoreSettled();
        return;
    }

    const currentVal = readCurrentSelectThemeValue(target);
    const saved = readLocalSavedTheme();

    // 首次启用且本机尚未记录过：以当前美化作为初始记忆，不主动切换
    if (!saved) {
        if (currentVal) writeLocalSavedTheme(currentVal);
        markStartupRestoreSettled();
        return;
    }

    const matchedOpt = findMatchingThemeOption(target.options, saved);
    if (!matchedOpt) {
        // 本机之前记的美化文件已被删除时，平滑更新为当前美化
        if (currentVal) writeLocalSavedTheme(currentVal);
        markStartupRestoreSettled();
        return;
    }

    const matchedVal = String(matchedOpt.value || '').trim();
    if (!matchedVal || matchedVal === currentVal) {
        markStartupRestoreSettled();
        return;
    }

    // 当前选中的美化与本机上次记录不同（跨端同步覆盖了 settings.json），恢复本机上次使用的整体美化
    isProgrammaticRestore = true;
    clearTimeout(restoreFlagTimer);
    try {
        const $ = getJq();
        target.value = matchedVal;
        if ($) {
            $(target).val(matchedVal).trigger('change');
        } else {
            target.dispatchEvent(new Event('change', { bubbles: true }));
        }
        console.log('[ST-betterCSS] 已恢复本机上次使用的整体美化:', matchedVal);
    } catch (e) {
        console.warn('[ST-betterCSS] 恢复本机整体美化失败:', e);
    } finally {
        markStartupRestoreSettled();
        restoreFlagTimer = setTimeout(() => {
            isProgrammaticRestore = false;
        }, 700);
    }
}

function scheduleStartupRestoreCheck() {
    clearInterval(startupPollTimer);
    clearTimeout(startupSettleTimer);
    startupPollTimer = null;
    startupSettleTimer = null;

    if (!isLocalThemeMemoryEnabled() || !readLocalSavedTheme()) {
        markStartupRestoreSettled();
        return;
    }

    startupRestorePending = true;
    const startedAt = Date.now();
    const MAX_WAIT_MS = 8000;

    const tryDetectSelectReady = () => {
        if (!isInitialized || userTouchedThemeThisSession) {
            clearInterval(startupPollTimer);
            startupPollTimer = null;
            markStartupRestoreSettled();
            return;
        }
        const sel = getThemeSelectEl();
        if (sel && sel.options && sel.options.length > 1) {
            clearInterval(startupPollTimer);
            startupPollTimer = null;
            // 留出 450ms 等待酒馆自身完成首屏主题加载后再判断是否需要恢复本机美化
            startupSettleTimer = setTimeout(() => {
                startupSettleTimer = null;
                restoreLocalThemeIfNeeded(sel);
            }, 450);
            return;
        }
        if (Date.now() - startedAt > MAX_WAIT_MS) {
            clearInterval(startupPollTimer);
            startupPollTimer = null;
            markStartupRestoreSettled();
        }
    };

    tryDetectSelectReady();
    if (isInitialized && startupRestorePending && !startupSettleTimer && !userTouchedThemeThisSession) {
        startupPollTimer = setInterval(tryDetectSelectReady, 250);
    }
}

export function initLocalThemeMemory() {
    if (isInitialized) return;
    isInitialized = true;
    isProgrammaticRestore = false;
    userTouchedThemeThisSession = false;
    startupRestorePending = false;
    lastChatChangedAt = 0;

    const stDoc = getStDoc();
    if (stDoc) {
        nativeChangeHandler = (e) => {
            const target = e && e.target;
            if (!target || typeof target.matches !== 'function') return;
            if (!target.matches(THEME_SELECT_SELECTOR)) return;

            const isTrusted = Boolean(e.isTrusted);
            if (isProgrammaticRestore && !isTrusted) return;

            if (isTrusted) {
                userTouchedThemeThisSession = true;
                isProgrammaticRestore = false;
                clearTimeout(restoreFlagTimer);
                restoreFlagTimer = null;
                markStartupRestoreSettled();
            } else if (Date.now() - lastChatChangedAt < 1500) {
                // 切对话时由角色/聊天绑定自动触发的主题切换，不覆盖本机默认记忆
                return;
            }

            if (!isLocalThemeMemoryEnabled()) return;
            const picked = readCurrentSelectThemeValue(target);
            if (picked) {
                writeLocalSavedTheme(picked);
            }
        };
        stDoc.addEventListener('change', nativeChangeHandler, true);
    }

    try {
        const ctx = getStContext();
        if (ctx && ctx.eventSource && ctx.event_types && ctx.event_types.CHAT_CHANGED) {
            chatChangedHandler = () => {
                lastChatChangedAt = Date.now();
            };
            ctx.eventSource.on(ctx.event_types.CHAT_CHANGED, chatChangedHandler);
        }
    } catch (e) {}

    scheduleStartupRestoreCheck();
}

export function teardownLocalThemeMemory() {
    if (!isInitialized) return;
    isInitialized = false;
    isProgrammaticRestore = false;
    startupRestorePending = false;
    startupSettledListeners.clear();
    clearInterval(startupPollTimer);
    clearTimeout(startupSettleTimer);
    clearTimeout(restoreFlagTimer);
    startupPollTimer = null;
    startupSettleTimer = null;
    restoreFlagTimer = null;

    const stDoc = getStDoc();
    if (stDoc && nativeChangeHandler) {
        try { stDoc.removeEventListener('change', nativeChangeHandler, true); } catch (e) {}
    }
    nativeChangeHandler = null;

    try {
        const ctx = getStContext();
        if (ctx && ctx.eventSource && ctx.event_types && ctx.event_types.CHAT_CHANGED && chatChangedHandler && typeof ctx.eventSource.removeListener === 'function') {
            ctx.eventSource.removeListener(ctx.event_types.CHAT_CHANGED, chatChangedHandler);
        }
    } catch (e) {}
    chatChangedHandler = null;
}
