// 模块六：头像工坊 - 智能防跨端同步锁死守护（仅解绑跨端同步带过来的非本机 🔒角色/🔒聊天 主题锁，100% 保留本机手动锁定）
import { getStContext, getStDoc, getStWin } from '../shared/env.js';
import { AVATAR_LEGACY_EXT_KEYS, AVATAR_STUDIO_LOG_PREFIX } from './constants.js';
import { avatarRuntime, getAvatarStore, getCurrentChatScope } from './storage.js';
import { resolveCurrentCharacterAvatarKey } from './avatar-engine.js';

function getDeviceFingerprint() {
    try {
        const stWin = getStWin();
        const nav = stWin.navigator || {};
        const scr = stWin.screen || {};
        const sw = Math.min(scr.width || 0, scr.height || 0);
        const sh = Math.max(scr.width || 0, scr.height || 0);
        const touch = nav.maxTouchPoints || 0;
        const plat = String(nav.platform || '').replace(/\s+/g, '');
        return `${plat}_${sw}x${sh}_t${touch}`;
    } catch (e) {
        return 'default_device';
    }
}

let cachedDeviceLockKey = '';
let cachedManualThemeLocks = null;

function getDeviceLockStorageKey() {
    if (!cachedDeviceLockKey) {
        cachedDeviceLockKey = `TT_AVATAR_MANUAL_THEME_LOCKS_${getDeviceFingerprint()}`;
    }
    return cachedDeviceLockKey;
}

function loadDeviceManualThemeLocks() {
    if (cachedManualThemeLocks) {
        return cachedManualThemeLocks;
    }
    try {
        const stWin = getStWin();
        const raw = stWin.localStorage.getItem(getDeviceLockStorageKey());
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
                cachedManualThemeLocks = {
                    char: parsed.char && typeof parsed.char === 'object' ? parsed.char : {},
                    chat: parsed.chat && typeof parsed.chat === 'object' ? parsed.chat : {},
                };
                return cachedManualThemeLocks;
            }
        }
    } catch (e) {}
    cachedManualThemeLocks = { char: {}, chat: {} };
    return cachedManualThemeLocks;
}

function saveDeviceManualThemeLocks(locks) {
    const normalized = {
        char: (locks && locks.char && typeof locks.char === 'object') ? locks.char : {},
        chat: (locks && locks.chat && typeof locks.chat === 'object') ? locks.chat : {},
    };
    cachedManualThemeLocks = normalized;
    try {
        const stWin = getStWin();
        stWin.localStorage.setItem(getDeviceLockStorageKey(), JSON.stringify(normalized));
    } catch (e) {}
}

function getCurrentActiveThemeName() {
    try {
        const stWin = getStWin();
        const stDoc = getStDoc();
        const ctx = getStContext();
        const pu = (ctx && ctx.powerUserSettings) || stWin.power_user || null;
        if (pu && typeof pu.theme === 'string' && pu.theme) {
            return pu.theme;
        }
        const themeSel = stDoc.getElementById('themes');
        if (themeSel && themeSel.value) {
            return String(themeSel.value);
        }
    } catch (e) {}
    return '';
}

function resolveCurrentCharacterOrGroupBindKey() {
    const stWin = getStWin();
    const ctx = getStContext();
    if (ctx && ctx.groupId) {
        return `group_${String(ctx.groupId)}`;
    }
    if (stWin.selected_group) {
        return `group_${String(stWin.selected_group)}`;
    }
    return resolveCurrentCharacterAvatarKey() || '';
}

function setManualLockOnThisDevice(bindType, targetKey, themeName) {
    if (!targetKey) return;
    const locks = loadDeviceManualThemeLocks();
    const map = bindType === 'chat' ? locks.chat : locks.char;
    map[targetKey] = themeName || '*';
    saveDeviceManualThemeLocks(locks);
}

function clearManualLockOnThisDevice(bindType, targetKey) {
    if (!targetKey) return;
    const locks = loadDeviceManualThemeLocks();
    const map = bindType === 'chat' ? locks.chat : locks.char;
    if (map && map[targetKey] !== undefined) {
        delete map[targetKey];
        saveDeviceManualThemeLocks(locks);
    }
}

function isManuallyLockedOnThisDevice(bindType, targetKey, currentThemeName) {
    if (!targetKey) return false;
    const locks = loadDeviceManualThemeLocks();
    const map = bindType === 'chat' ? locks.chat : locks.char;
    const savedTheme = map && map[targetKey];
    if (!savedTheme) return false;
    if (savedTheme === '*' || !currentThemeName) return true;
    return savedTheme === currentThemeName;
}

function classifyThemeBindButton(btn) {
    if (!btn || btn.nodeType !== 1) return '';
    const titleText =
        `${btn.getAttribute('title') || ''} ${btn.getAttribute('data-original-title') || ''} ${btn.getAttribute('aria-label') || ''}`;
    const btnText = (btn.textContent || '').replace(/\s+/g, '');
    const hasLockIcon = Boolean(
        btn.querySelector('i.fa-lock, i.fa-lock-open, i.fa-unlock, i[class*="fa-lock"], i[class*="fa-unlock"]')
    );
    if (titleText.includes('绑定到此聊天') || (hasLockIcon && btnText === '聊天')) {
        return 'chat';
    }
    if (
        titleText.includes('绑定到此角色') ||
        titleText.includes('绑定到此群组') ||
        (hasLockIcon && (btnText === '角色' || btnText === '群组'))
    ) {
        return 'char';
    }
    return '';
}

function isThemeBindButtonLocked(btn) {
    if (!btn) return false;
    const lockIcon = btn.querySelector('i');
    if (lockIcon) {
        const cls = lockIcon.className || '';
        if (/\bfa-lock-open\b|\bfa-unlock\b|\bfa-unlock-alt\b|\bfa-unlock-keyhole\b/.test(cls)) {
            return false;
        }
        if (/\bfa-lock\b/.test(cls)) {
            return true;
        }
    }
    if (
        btn.getAttribute('aria-pressed') === 'true' ||
        btn.getAttribute('data-bound') === 'true' ||
        btn.getAttribute('data-locked') === 'true'
    ) {
        return true;
    }
    return false;
}

export function onDocumentThemeBindClickCapture(ev) {
    if (avatarRuntime.isProgrammaticThemeUnlock) return;
    if (!ev || !ev.isTrusted) return;
    const stWin = getStWin();
    const rawTarget = ev.target;
    const el = rawTarget && rawTarget.nodeType === 1 ? rawTarget : rawTarget && rawTarget.parentElement ? rawTarget.parentElement : null;
    if (!el || !el.closest) return;
    const btn = el.closest('button, .menu_button, [role="button"], a');
    if (!btn) return;
    const bindType = classifyThemeBindButton(btn);
    if (!bindType) return;

    const wasLockedBeforeClick = isThemeBindButtonLocked(btn);
    const targetKey = bindType === 'chat' ? getCurrentChatScope() : resolveCurrentCharacterOrGroupBindKey();
    const activeTheme = getCurrentActiveThemeName();

    if (!wasLockedBeforeClick) {
        setManualLockOnThisDevice(bindType, targetKey, activeTheme || '*');
    } else {
        clearManualLockOnThisDevice(bindType, targetKey);
    }

    stWin.setTimeout(() => {
        const nowLocked = isThemeBindButtonLocked(btn);
        const keyNow = bindType === 'chat' ? getCurrentChatScope() : resolveCurrentCharacterOrGroupBindKey();
        const themeNow = getCurrentActiveThemeName();
        if (nowLocked) {
            setManualLockOnThisDevice(bindType, keyNow, themeNow || '*');
        } else {
            clearManualLockOnThisDevice(bindType, keyNow);
        }
    }, 120);
}

export function autoUnlockTauriThemeBindings() {
    if (!getAvatarStore().autoUnlockThemeBind) return;
    const stWin = getStWin();
    const stDoc = getStDoc();
    try {
        const ctx = getStContext();

        // A) 清理早期独立脚本遗留在 extension_settings 中的旧字段
        const extRoot = (ctx && ctx.extensionSettings) || stWin.extension_settings || null;
        if (extRoot && typeof extRoot === 'object') {
            let extDirty = false;
            for (let lk = 0; lk < AVATAR_LEGACY_EXT_KEYS.length; lk++) {
                if (extRoot[AVATAR_LEGACY_EXT_KEYS[lk]] !== undefined) {
                    delete extRoot[AVATAR_LEGACY_EXT_KEYS[lk]];
                    extDirty = true;
                }
            }
            if (extDirty) {
                if (ctx && typeof ctx.saveSettingsDebounced === 'function') ctx.saveSettingsDebounced();
                else if (typeof stWin.saveSettingsDebounced === 'function') stWin.saveSettingsDebounced();
            }
        }

        // B) 精准定位外观面板中的「绑定: 🔒 角色 / 🔒 聊天」锁按钮（避免每次切聊天扫描上百个普通设置按钮）：
        //    - 本机手动锁定过则 100% 保留；
        //    - 未在本机手动锁定（跨端同步带过来的非本机锁）则自动点击原生解绑。
        const candidateSet = new Set();
        const directMatches = stDoc.querySelectorAll(
            '[title*="将当前主题绑定到"], [title*="再次点击即可解绑"], [title*="绑定到此"], [data-original-title*="绑定到此"], [aria-label*="绑定到此"]'
        );
        for (let i = 0; i < directMatches.length; i++) {
            candidateSet.add(directMatches[i]);
        }
        const lockIcons = stDoc.querySelectorAll(
            '#appearance-FirstPage i[class*="fa-lock"], #user-settings-block i[class*="fa-lock"]'
        );
        for (let i = 0; i < lockIcons.length; i++) {
            const hostBtn = lockIcons[i].closest('button, .menu_button, [role="button"], a');
            if (hostBtn) candidateSet.add(hostBtn);
        }
        if (candidateSet.size === 0) return;

        const bindBtns = Array.from(candidateSet);
        const currentTheme = getCurrentActiveThemeName();

        for (let i = 0; i < bindBtns.length; i++) {
            const btn = bindBtns[i];
            const bindType = classifyThemeBindButton(btn);
            if (!bindType) continue;
            if (!isThemeBindButtonLocked(btn)) continue;

            const targetKey = bindType === 'chat' ? getCurrentChatScope() : resolveCurrentCharacterOrGroupBindKey();
            if (isManuallyLockedOnThisDevice(bindType, targetKey, currentTheme)) {
                continue;
            }

            avatarRuntime.isProgrammaticThemeUnlock = true;
            try {
                btn.click();
                console.log(AVATAR_STUDIO_LOG_PREFIX, '已自动解除跨端同步带来的非本机主题锁定:', bindType, targetKey, currentTheme);
            } finally {
                avatarRuntime.isProgrammaticThemeUnlock = false;
            }
        }
    } catch (e) {
        console.warn(AVATAR_STUDIO_LOG_PREFIX, '自动解除同步主题锁定异常:', e);
    }
}

export function clearAutoUnlockTimers() {
    const stWin = getStWin();
    for (let i = 0; i < avatarRuntime.unlockTimers.length; i++) {
        stWin.clearTimeout(avatarRuntime.unlockTimers[i]);
    }
    avatarRuntime.unlockTimers = [];
}

export function scheduleAutoUnlockChecks() {
    const stWin = getStWin();
    clearAutoUnlockTimers();
    autoUnlockTauriThemeBindings();
    avatarRuntime.unlockTimers.push(stWin.setTimeout(autoUnlockTauriThemeBindings, 160));
    avatarRuntime.unlockTimers.push(stWin.setTimeout(autoUnlockTauriThemeBindings, 600));
}
