// 模块六：头像工坊主入口（双击对话头像裁剪、User/Char 公共图库、纯对话绑定与跨端同步主题锁自动解绑守护）
import { getStContext, getStDoc, getStWin } from '../shared/env.js';
import { AVATAR_POPOVER_ID, AVATAR_STUDIO_LEGACY_GLOBAL_KEY } from './constants.js';
import {
    avatarRuntime,
    cleanupAvatarStudioLegacy,
    exportAvatarStudioData,
    getAvatarStore,
    getCurrentChatScope,
    getSlotKey,
    importAvatarStudioData,
    loadAvatarStoreFromHub,
    migrateAvatarStudioLegacy,
    syncAvatarStoreWithServerFile,
} from './storage.js';
import {
    applyAvatarCss,
    buildFallbackTargetInfo,
    removeAvatarBindingsStyle,
    resolveAvatarTargetFromEvent,
} from './avatar-engine.js';
import {
    autoUnlockTauriThemeBindings,
    clearAutoUnlockTimers,
    onDocumentThemeBindClickCapture,
    scheduleAutoUnlockChecks,
} from './theme-unlock.js';
import { injectAvatarStudioStyles, removeAvatarStudioStyles } from './ui-styles.js';
import { closeActionPopover, closeStudioModal, openActionPopover, openCropperModal, openGalleryModal } from './ui-modals.js';

let lastTapTime = 0;
let lastTapX = -999;
let lastTapY = -999;
let lastTapSlot = '';

function cleanupLegacyDomPollution() {
    const stDoc = getStDoc();
    try {
        const oldBadge = stDoc.getElementById('tt-avatar-hover-badge');
        if (oldBadge) oldBadge.remove();
        const oldToggle = stDoc.getElementById('st-avatar-features-toggle-container');
        if (oldToggle) oldToggle.remove();
        const oldBtnStyle = stDoc.getElementById('st-avatar-btn-visibility');
        if (oldBtnStyle) oldBtnStyle.remove();
        const oldBtns = stDoc.querySelectorAll('.st-trigger-zoom-btn');
        for (let i = 0; i < oldBtns.length; i++) oldBtns[i].remove();
    } catch (e) {}
}

function onDocumentPointerDown(ev) {
    const stDoc = getStDoc();
    const rawTarget = ev.target;
    const el = rawTarget && rawTarget.nodeType === 1 ? rawTarget : rawTarget && rawTarget.parentElement ? rawTarget.parentElement : null;

    const pop = stDoc.getElementById(AVATAR_POPOVER_ID);
    if (pop && (!el || !pop.contains(el))) {
        closeActionPopover();
    }

    if (ev.button !== undefined && ev.button !== 0) return;
    if (getAvatarStore().enableDoubleClickAvatar === false) return;
    const targetInfo = resolveAvatarTargetFromEvent(ev);
    if (!targetInfo) {
        lastTapTime = 0;
        return;
    }

    const now = Date.now();
    const slotKey = getSlotKey(targetInfo);
    const dist = Math.hypot((ev.clientX || 0) - lastTapX, (ev.clientY || 0) - lastTapY);
    if (now - lastTapTime < 450 && lastTapSlot === slotKey && dist < 48) {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
        lastTapTime = 0;
        openActionPopover(targetInfo, ev.clientX, ev.clientY);
        return;
    }

    lastTapTime = now;
    lastTapX = ev.clientX || 0;
    lastTapY = ev.clientY || 0;
    lastTapSlot = slotKey;
}

function onDocumentClickCapture(ev) {
    onDocumentThemeBindClickCapture(ev);
    const store = getAvatarStore();
    if (store.enableDoubleClickAvatar === false || !store.disableSingleClickZoom) return;
    const targetInfo = resolveAvatarTargetFromEvent(ev);
    if (targetInfo) {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
    }
}

function onDocumentDblClick(ev) {
    if (getAvatarStore().enableDoubleClickAvatar === false) return;
    const targetInfo = resolveAvatarTargetFromEvent(ev);
    if (!targetInfo) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
    openActionPopover(targetInfo, ev.clientX || 180, ev.clientY || 180);
}

function onChatChangedEvent() {
    applyAvatarCss(false);
    scheduleAutoUnlockChecks();
}

function setupObservers() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const ctx = getStContext();

    if (ctx && ctx.eventSource && typeof ctx.eventSource.on === 'function') {
        const evTypes = ctx.event_types || {};
        const chatEventName = evTypes.CHAT_CHANGED || 'chat_id_changed';
        try {
            ctx.eventSource.on(chatEventName, onChatChangedEvent);
        } catch (e) {}
    }

    const chatEl = stDoc.getElementById('chat');
    if (chatEl && typeof stWin.MutationObserver !== 'undefined') {
        if (avatarRuntime.chatObserver) {
            try {
                avatarRuntime.chatObserver.disconnect();
            } catch (e) {}
        }
        avatarRuntime.chatObserver = new stWin.MutationObserver(() => {
            const curChat = getCurrentChatScope();
            if (curChat !== avatarRuntime.lastObservedChatScope) {
                applyAvatarCss(false);
                scheduleAutoUnlockChecks();
            }
        });
        avatarRuntime.chatObserver.observe(chatEl, { childList: true, subtree: false });
    }
}

export function initAvatarStudioModule() {
    const stWin = getStWin();
    const stDoc = getStDoc();

    if (avatarRuntime.initialized) {
        applyAvatarCss(true);
        scheduleAutoUnlockChecks();
        return;
    }

    // 若页面中仍残留旧版独立脚本运行实例，先平滑卸载防止重复监听
    if (
        stWin[AVATAR_STUDIO_LEGACY_GLOBAL_KEY] &&
        stWin[AVATAR_STUDIO_LEGACY_GLOBAL_KEY].__managedByStBetterCss !== true &&
        typeof stWin[AVATAR_STUDIO_LEGACY_GLOBAL_KEY].destroy === 'function'
    ) {
        try {
            stWin[AVATAR_STUDIO_LEGACY_GLOBAL_KEY].destroy();
        } catch (e) {}
    }

    avatarRuntime.initialized = true;
    cleanupLegacyDomPollution();
    injectAvatarStudioStyles();
    loadAvatarStoreFromHub();

    applyAvatarCss(true);
    scheduleAutoUnlockChecks();
    setupObservers();

    // 异步与 /user/files/tt_avatar_studio_db.json 合并校验，兼容 TauriTavern 文件跨端同步
    syncAvatarStoreWithServerFile().then(() => {
        if (!avatarRuntime.initialized) return;
        applyAvatarCss(true);
        scheduleAutoUnlockChecks();
    });

    stDoc.addEventListener('pointerdown', onDocumentPointerDown, true);
    stDoc.addEventListener('click', onDocumentClickCapture, true);
    stDoc.addEventListener('dblclick', onDocumentDblClick, true);

    stWin[AVATAR_STUDIO_LEGACY_GLOBAL_KEY] = {
        __managedByStBetterCss: true,
        init: initAvatarStudioModule,
        destroy: teardownAvatarStudioModule,
        openActionPopover,
        openCropperModal,
        openGalleryModal,
        applyAvatarCss,
        autoUnlockTauriThemeBindings,
    };
}

export function teardownAvatarStudioModule() {
    const stWin = getStWin();
    const stDoc = getStDoc();

    avatarRuntime.initialized = false;
    clearAutoUnlockTimers();

    if (avatarRuntime.fileSaveTimer) {
        stWin.clearTimeout(avatarRuntime.fileSaveTimer);
        avatarRuntime.fileSaveTimer = null;
    }

    if (avatarRuntime.chatObserver) {
        try {
            avatarRuntime.chatObserver.disconnect();
        } catch (e) {}
        avatarRuntime.chatObserver = null;
    }

    const ctx = getStContext();
    if (ctx && ctx.eventSource && typeof ctx.eventSource.removeListener === 'function') {
        const evTypes = ctx.event_types || {};
        const chatEventName = evTypes.CHAT_CHANGED || 'chat_id_changed';
        try {
            ctx.eventSource.removeListener(chatEventName, onChatChangedEvent);
        } catch (e) {}
    }

    stDoc.removeEventListener('pointerdown', onDocumentPointerDown, true);
    stDoc.removeEventListener('click', onDocumentClickCapture, true);
    stDoc.removeEventListener('dblclick', onDocumentDblClick, true);

    cleanupLegacyDomPollution();
    closeActionPopover();
    closeStudioModal();
    removeAvatarBindingsStyle();
    removeAvatarStudioStyles();
}

export function openAvatarStudioHub() {
    if (!avatarRuntime.initialized) {
        initAvatarStudioModule();
    }
    openGalleryModal(buildFallbackTargetInfo(false), { showHubControls: true });
}

export function hideAvatarStudioUi() {
    closeActionPopover();
    closeStudioModal();
}

export function importAvatarStudioAndRefresh(parsed) {
    const ok = importAvatarStudioData(parsed);
    if (ok && avatarRuntime.initialized) {
        applyAvatarCss(true);
        scheduleAutoUnlockChecks();
    }
    return ok;
}

export {
    cleanupAvatarStudioLegacy,
    exportAvatarStudioData,
    migrateAvatarStudioLegacy,
};
