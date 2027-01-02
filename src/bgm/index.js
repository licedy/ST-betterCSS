import { getJq, getStContext, getStDoc, getStWin } from '../shared/env.js';
import { isLocalThemeRestorePending, onLocalThemeRestoreSettled } from '../shared/local-theme-memory.js';
import { subscribeThemeChange } from '../shared/theme-hub.js';
import { onToolboxEvent, registerStatusProvider } from '../shared/toolbox.js';
import { removeAllElementsById } from '../shared/utils.js';
import {
    BGM_MENU_BTN_ID,
    BGM_STYLE_ID,
    BGM_VER,
    ST_COLOR_CONFIG,
    SYNC_IMAGE_FOLDER,
} from './constants.js';
import { getCurrentStBackground, getCurrentThemeName } from './css-engine.js';
import { BGMData, cleanupBgmLegacy, getIsNukingDB, migrateBgmLegacy } from './storage.js';
import {
    applyWorkingImageStyleOnly,
    applyWorkingStateStylesSync,
    bgmRuntime,
    clearPendingThemeSwitchTimers,
    createEmptyWorkingState,
    getBgmStatusSummary,
    handleNativeBackgroundPicked,
    handleThemeSwitchLifecycle,
    isCurrentInstanceActive,
    loadSavedActiveStateForTheme,
    removeAllScriptOverlayStyles,
    scheduleChatChangedBgRefresh,
} from './state.js';

let bgmUiMod = null;
let bgmUiPromise = null;

async function ensureBgmUiLoaded() {
    if (bgmUiMod) return bgmUiMod;
    if (!bgmUiPromise) {
        bgmUiPromise = Promise.all([
            import('./ui-styles.js'),
            import('./ui-popup.js'),
        ])
            .then(([stylesMod, popupMod]) => {
                stylesMod.ensureUiStylesInjected();
                bgmUiMod = popupMod;
                return popupMod;
            })
            .finally(() => {
                bgmUiPromise = null;
            });
    }
    return bgmUiPromise;
}

async function showBgmPopupLazy(initialTab = 'images') {
    const ui = await ensureBgmUiLoaded();
    return ui.showBgmPopup(initialTab);
}

export function hideBgmPopup() {
    if (bgmUiMod) {
        bgmUiMod.hideBgmPopup();
    }
}

function cleanLegacyV9InlineResidueOnce() {
    const stDoc = getStDoc();
    try {
        ST_COLOR_CONFIG.forEach((item) => {
            if (
                stDoc.body &&
                stDoc.body.style &&
                stDoc.body.style.getPropertyPriority(item.cssVar) === 'important'
            ) {
                stDoc.body.style.removeProperty(item.cssVar);
            }
            if (
                stDoc.documentElement &&
                stDoc.documentElement.style &&
                stDoc.documentElement.style.getPropertyPriority(item.cssVar) === 'important'
            ) {
                stDoc.documentElement.style.removeProperty(item.cssVar);
            }
        });
        [stDoc.documentElement, stDoc.body].forEach((el) => {
            if (!el || !el.style) return;
            const toRemove = [];
            for (let i = 0; i < el.style.length; i++) {
                const prop = el.style[i];
                if (!prop || !prop.startsWith('--')) continue;
                if (prop.startsWith('--bgm-v11-img-')) {
                    toRemove.push(prop);
                } else if (el.style.getPropertyPriority(prop) === 'important') {
                    const val = el.style.getPropertyValue(prop) || '';
                    if (val.includes(SYNC_IMAGE_FOLDER) || val.includes('blob:')) {
                        toRemove.push(prop);
                    }
                }
            }
            toRemove.forEach((p) => el.style.removeProperty(p));
        });
    } catch (e) {}
}

function unbindLegacyV8BackgroundListeners() {
    const stDoc = getStDoc();
    const $ = getJq();
    try {
        if (!$ || typeof $._data !== 'function') return;
        const docEvents = $._data(stDoc, 'events');
        if (!docEvents) return;
        const toRemove = [];
        ['change', 'input', 'click', 'pointerdown'].forEach((evType) => {
            const list = docEvents[evType];
            if (!Array.isArray(list)) return;

            if (typeof list.delegateCount === 'number') {
                let validDelegateCount = 0;
                while (validDelegateCount < list.length && list[validDelegateCount] && list[validDelegateCount].selector) {
                    validDelegateCount++;
                }
                if (list.delegateCount !== validDelegateCount) {
                    list.delegateCount = validDelegateCount;
                }
            }

            for (let i = 0; i < list.length; i++) {
                const hObj = list[i];
                if (!hObj || !hObj.handler) continue;
                const ns = hObj.namespace || '';
                if (ns.includes('bgmThemeWatch') || ns.includes('bgmCssWatch') || ns.includes('bgmWandGuard') || ns.includes('bgmBgWatch')) continue;
                const fnStr = String(hObj.handler.toString ? hObj.handler.toString() : '');
                if (
                    fnStr.includes('applyInjectedOverrides') ||
                    fnStr.includes('syncToNativePickers') ||
                    fnStr.includes('healNativePickersAndPowerUserToSystemTheme')
                ) {
                    toRemove.push({
                        evType,
                        selector: hObj.selector,
                        handler: hObj.handler,
                    });
                }
            }
        });

        toRemove.forEach((item) => {
            try {
                if (item.selector) {
                    $(stDoc).off(item.evType, item.selector, item.handler);
                } else {
                    $(stDoc).off(item.evType, item.handler);
                }
            } catch (e) {}
        });
    } catch (e) {}
}

function installGlobalLegacyInterceptor() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    unbindLegacyV8BackgroundListeners();
    removeAllElementsById(stDoc, BGM_MENU_BTN_ID);

    if (stWin.__bgmCaptureMenuClickHandler) {
        try { stDoc.removeEventListener('click', stWin.__bgmCaptureMenuClickHandler, true); } catch (e) {}
    }
    stWin.__bgmCaptureMenuClickHandler = function (e) {
        if (!isCurrentInstanceActive()) return;
        const target = e.target;
        if (!target || typeof target.closest !== 'function') return;
        const menuBtn = target.closest('#' + BGM_MENU_BTN_ID);
        if (menuBtn) {
            e.stopImmediatePropagation();
            e.stopPropagation();
            e.preventDefault();
            showBgmPopupLazy('images');
        }
    };
    stDoc.addEventListener('click', stWin.__bgmCaptureMenuClickHandler, true);

    if (stWin.__bgmLegacyPopupObserver) {
        try { stWin.__bgmLegacyPopupObserver.disconnect(); } catch (e) {}
    }
    if (stDoc.body && typeof MutationObserver !== 'undefined') {
        stWin.__bgmLegacyPopupObserver = new MutationObserver((mutations) => {
            if (!isCurrentInstanceActive()) return;
            let foundLegacy = false;
            for (let m = 0; m < mutations.length; m++) {
                const added = mutations[m].addedNodes;
                if (!added || added.length === 0) continue;
                for (let n = 0; n < added.length; n++) {
                    const node = added[n];
                    if (!node || node.nodeType !== 1) continue;
                    if (
                        node.classList &&
                        node.classList.contains('bgm-overlay') &&
                        node.getAttribute('data-bgm-ver') !== BGM_VER
                    ) {
                        if (node.parentNode) node.parentNode.removeChild(node);
                        foundLegacy = true;
                    }
                }
            }
            if (foundLegacy) {
                showBgmPopupLazy('images');
            }
        });
        stWin.__bgmLegacyPopupObserver.observe(stDoc.body, { childList: true });
    }
}

function bindEventListenersOnce() {
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return;

    // 订阅统一主题总控（零重复轮询与重复监听）
    if (typeof bgmRuntime.unsubThemeHub === 'function') bgmRuntime.unsubThemeHub();
    bgmRuntime.unsubThemeHub = subscribeThemeChange('bgm', ({ themeName }) => {
        if (!isCurrentInstanceActive() || getIsNukingDB()) return;
        handleThemeSwitchLifecycle(themeName || getCurrentThemeName());
    });

    // 联动：当 CSS 模板或 CSS 编辑器更新自定义 CSS 时，同步刷新换图规则与当前弹窗提取列表
    if (typeof bgmRuntime.unsubCssUpdated === 'function') bgmRuntime.unsubCssUpdated();
    bgmRuntime.unsubCssUpdated = onToolboxEvent('css-updated', () => {
        if (!isCurrentInstanceActive() || getIsNukingDB()) return;
        clearTimeout(bgmRuntime.cssWatchDebounceTimer);
        bgmRuntime.cssWatchDebounceTimer = setTimeout(() => {
            if (!isCurrentInstanceActive() || getIsNukingDB()) return;
            if (bgmRuntime.workingState && Object.keys(bgmRuntime.workingState.images || {}).length > 0) {
                applyWorkingImageStyleOnly();
            }
            if (typeof bgmRuntime.activePopupRefreshCallback === 'function') {
                bgmRuntime.activePopupRefreshCallback(getCurrentThemeName());
            }
        }, 160);
    });

    $(stDoc)
        .off('input.bgmCssWatch change.bgmCssWatch', '#customCSS, #CustomCSS, #CustomCSS-textAreaBlock textarea')
        .on('input.bgmCssWatch change.bgmCssWatch', '#customCSS, #CustomCSS, #CustomCSS-textAreaBlock textarea', () => {
            if (!isCurrentInstanceActive()) return;
            clearTimeout(bgmRuntime.cssWatchDebounceTimer);
            bgmRuntime.cssWatchDebounceTimer = setTimeout(() => {
                const curTheme = getCurrentThemeName();
                if (curTheme !== bgmRuntime.lastActiveThemeName) {
                    handleThemeSwitchLifecycle(curTheme);
                } else if (bgmRuntime.workingState && Object.keys(bgmRuntime.workingState.images || {}).length > 0) {
                    applyWorkingImageStyleOnly();
                }
            }, 150);
        });

    $(stDoc)
        .off('click.bgmBgWatch', '#bg_menu_content .bg_example, #bg_custom_content .bg_example, .bg_list .bg_example, [bgfile]')
        .on('click.bgmBgWatch', '#bg_menu_content .bg_example, #bg_custom_content .bg_example, .bg_list .bg_example, [bgfile]', function (e) {
            if (!isCurrentInstanceActive() || getIsNukingDB()) return;
            if (
                $(e.target).closest(
                    '.bg_example_del, .bg_example_rename, .bg_example_lock, .bg_example_menu, .fa-trash, .fa-trash-can, .fa-pencil, .fa-lock, .fa-unlock'
                ).length > 0
            ) {
                if (
                    $(e.target).closest('.bg_example_lock, .fa-lock, .fa-unlock').length > 0 ||
                    $(this).closest('#bg_custom_content').length > 0
                ) {
                    bgmRuntime.bgBypassChatLockedForKey = '';
                    scheduleChatChangedBgRefresh();
                }
                return;
            }
            const isPerChatCustom = $(this).closest('#bg_custom_content').length > 0;
            const pickedBg = String($(this).attr('bgfile') || '').trim();
            handleNativeBackgroundPicked(pickedBg, { isPerChatCustom });
            if (!pickedBg && !isPerChatCustom) {
                setTimeout(() => {
                    if (!isCurrentInstanceActive() || getIsNukingDB() || !bgmRuntime.workingState?.bgYieldedToNative) return;
                    const domBg = getCurrentStBackground();
                    if (domBg && domBg !== bgmRuntime.workingState.manualBgOverride) {
                        handleNativeBackgroundPicked(domBg, { isPerChatCustom: false });
                    }
                }, 90);
            }
        });

    $(stDoc)
        .off('change.bgmBgWatch', '#bg_form input[type="file"], #add_bg_button')
        .on('change.bgmBgWatch', '#bg_form input[type="file"], #add_bg_button', function () {
            if (!isCurrentInstanceActive() || getIsNukingDB()) return;
            setTimeout(() => {
                if (!isCurrentInstanceActive() || getIsNukingDB()) return;
                const domBg = getCurrentStBackground();
                if (domBg) {
                    handleNativeBackgroundPicked(domBg, { isPerChatCustom: false });
                }
            }, 650);
        });

    // 监听切角色/切聊天事件：确保配方关联背景或手动选定的全局背景不会在切到未绑背景的角色时被酒馆默认背景冲掉
    try {
        const ctx = getStContext();
        if (ctx && ctx.eventSource && ctx.event_types && ctx.event_types.CHAT_CHANGED) {
            if (bgmRuntime.chatChangedHandler && typeof ctx.eventSource.removeListener === 'function') {
                ctx.eventSource.removeListener(ctx.event_types.CHAT_CHANGED, bgmRuntime.chatChangedHandler);
            }
            bgmRuntime.chatChangedHandler = () => {
                if (!isCurrentInstanceActive() || getIsNukingDB()) return;
                scheduleChatChangedBgRefresh();
            };
            ctx.eventSource.on(ctx.event_types.CHAT_CHANGED, bgmRuntime.chatChangedHandler);
        }
    } catch (e) {}
}

export function teardownBgmModule() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();
    if (bgmRuntime.isTornDown && !bgmRuntime.instanceToken) return;
    bgmRuntime.isTornDown = true;

    try {
        bgmRuntime.initTimers.forEach((t) => clearTimeout(t));
        bgmRuntime.initTimers = [];
        clearPendingThemeSwitchTimers();
        clearTimeout(bgmRuntime.cssWatchDebounceTimer);
        if (typeof bgmRuntime.unsubThemeHub === 'function') {
            bgmRuntime.unsubThemeHub();
            bgmRuntime.unsubThemeHub = null;
        }
        if (typeof bgmRuntime.unsubCssUpdated === 'function') {
            bgmRuntime.unsubCssUpdated();
            bgmRuntime.unsubCssUpdated = null;
        }
        try {
            const ctx = getStContext();
            if (ctx && ctx.eventSource && ctx.event_types && ctx.event_types.CHAT_CHANGED && bgmRuntime.chatChangedHandler && typeof ctx.eventSource.removeListener === 'function') {
                ctx.eventSource.removeListener(ctx.event_types.CHAT_CHANGED, bgmRuntime.chatChangedHandler);
            }
        } catch (e) {}
        bgmRuntime.chatChangedHandler = null;
        if (stWin.__bgmThemePollTimer) {
            clearInterval(stWin.__bgmThemePollTimer);
            stWin.__bgmThemePollTimer = null;
        }
        if ($) {
            $(stDoc).off('.bgmThemeWatch .bgmCssWatch .bgmWandGuard .bgmBgWatch');
        }
        if (stWin.__bgmCaptureMenuClickHandler) {
            stDoc.removeEventListener('click', stWin.__bgmCaptureMenuClickHandler, true);
            stWin.__bgmCaptureMenuClickHandler = null;
        }
        if (stWin.__bgmLegacyPopupObserver) {
            stWin.__bgmLegacyPopupObserver.disconnect();
            stWin.__bgmLegacyPopupObserver = null;
        }
        removeAllScriptOverlayStyles();
        removeAllElementsById(stDoc, BGM_STYLE_ID);
        removeAllElementsById(stDoc, BGM_MENU_BTN_ID);
        stDoc.querySelectorAll('.bgm-overlay').forEach((el) => {
            if (el && el.parentNode) el.parentNode.removeChild(el);
        });
        if (stWin.__BGM_ACTIVE_INSTANCE_TOKEN === bgmRuntime.instanceToken) {
            stWin.__BGM_ACTIVE_INSTANCE_TOKEN = '';
            stWin.__bgmActiveInstanceToken = '';
        }
        bgmRuntime.instanceToken = '';
        bgmRuntime.activePopupRefreshCallback = null;
        bgmRuntime.activePopupBgSyncCallback = null;
        bgmRuntime.activePopupCloseCallback = null;
    } catch (e) {}
}

export function initBgmModule() {
    const stWin = getStWin();
    const stDoc = getStDoc();

    const token = 'bgm_stbc_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    bgmRuntime.instanceToken = token;
    bgmRuntime.isTornDown = false;
    bgmRuntime.workingState = createEmptyWorkingState(getCurrentThemeName());
    bgmRuntime.lastActiveThemeName = getCurrentThemeName();

    stWin.__BGM_ACTIVE_INSTANCE_TOKEN = token;
    stWin.__bgmActiveInstanceToken = token;
    if (stWin.__bgmThemePollTimer) {
        clearInterval(stWin.__bgmThemePollTimer);
        stWin.__bgmThemePollTimer = null;
    }

    cleanLegacyV9InlineResidueOnce();
    installGlobalLegacyInterceptor();
    registerStatusProvider('bgm', getBgmStatusSummary);

    if (stDoc.querySelectorAll(`.bgm-overlay:not([data-bgm-ver="${BGM_VER}"])`).length > 0) {
        showBgmPopupLazy('images');
    }

    bgmRuntime.initTimers.forEach((t) => clearTimeout(t));
    bgmRuntime.initTimers = [];

    // 首屏快速生效本地缓存配方，不等待 /user/files/* 网络拉取
    const t1 = setTimeout(async () => {
        if (!isCurrentInstanceActive() || bgmRuntime.isTornDown) return;
        installGlobalLegacyInterceptor();
        bindEventListenersOnce();
        if (isLocalThemeRestorePending()) {
            onLocalThemeRestoreSettled(() => {
                if (!isCurrentInstanceActive() || bgmRuntime.isTornDown) return;
                handleThemeSwitchLifecycle(getCurrentThemeName());
            });
            return;
        }
        await handleThemeSwitchLifecycle(getCurrentThemeName());
    }, 200);
    bgmRuntime.initTimers.push(t1);

    // 跨端服务端清单对账延后至首屏空闲窗口执行
    const t2 = setTimeout(() => {
        if (!isCurrentInstanceActive() || bgmRuntime.isTornDown) return;
        const runSync = async () => {
            if (!isCurrentInstanceActive() || bgmRuntime.isTornDown) return;
            const merged = await BGMData.mergeFromServerManifest();
            if (!merged || !isCurrentInstanceActive() || bgmRuntime.isTornDown) return;
            const cur = getCurrentThemeName();
            if (bgmRuntime.workingState && !bgmRuntime.workingState.basePresetId) {
                await handleThemeSwitchLifecycle(cur);
            } else if (typeof bgmRuntime.activePopupRefreshCallback === 'function') {
                bgmRuntime.activePopupRefreshCallback(cur);
            }
        };
        if (stWin && typeof stWin.requestIdleCallback === 'function') {
            stWin.requestIdleCallback(() => { runSync(); }, { timeout: 3000 });
        } else {
            runSync();
        }
    }, 2200);
    bgmRuntime.initTimers.push(t2);
}

export async function openBgmPopup(initialTab = 'images') {
    if (!isCurrentInstanceActive()) {
        initBgmModule();
    }
    await showBgmPopupLazy(initialTab);
}

export async function exportBgmData(includeBlobs = true) {
    return BGMData.exportFullBackup(includeBlobs);
}

export async function importBgmData(backupData) {
    const ok = await BGMData.importFullBackup(backupData);
    if (ok && isCurrentInstanceActive()) {
        const cur = getCurrentThemeName();
        bgmRuntime.workingState = await loadSavedActiveStateForTheme(cur);
        applyWorkingStateStylesSync();
        if (typeof bgmRuntime.activePopupRefreshCallback === 'function') {
            await bgmRuntime.activePopupRefreshCallback(cur);
        }
    }
    return ok;
}

export { cleanupBgmLegacy, getBgmStatusSummary, migrateBgmLegacy };
