import { getJq, getStContext, getStDoc, getStWin } from '../shared/env.js';
import { normalizeThemeKey, removeAllElementsById } from '../shared/utils.js';
import {
    BGM_MENU_BTN_ID,
    BGM_SCRIPT_NAME,
    BGM_STYLE_ID,
    BGM_VER,
    ST_COLOR_CONFIG,
    SYNC_IMAGE_FOLDER,
} from './constants.js';
import { getCurrentStBackground, getCurrentThemeName } from './css-engine.js';
import { BGMData, getIsNukingDB } from './storage.js';
import {
    applyWorkingImageStyleOnly,
    bgmRuntime,
    clearPendingThemeSwitchTimers,
    createEmptyWorkingState,
    handleNativeBackgroundPicked,
    handleThemeSwitchLifecycle,
    isCurrentInstanceActive,
    removeAllScriptOverlayStyles,
} from './state.js';
import { ensureUiStylesInjected } from './ui-styles.js';
import { hideBgmPopup, showBgmPopup } from './ui-popup.js';

function cleanLegacyV9InlineResidueOnce() {
    const stDoc = getStDoc();
    try {
        ST_COLOR_CONFIG.forEach((item) => {
            if (stDoc.body && stDoc.body.style) {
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
            showBgmPopup('images');
        }
    };
    stDoc.addEventListener('click', stWin.__bgmCaptureMenuClickHandler, true);

    if (stWin.__bgmLegacyPopupObserver) {
        try { stWin.__bgmLegacyPopupObserver.disconnect(); } catch (e) {}
    }
    if (stDoc.body && typeof MutationObserver !== 'undefined') {
        stWin.__bgmLegacyPopupObserver = new MutationObserver(() => {
            if (!isCurrentInstanceActive()) return;
            const legacyOverlays = stDoc.querySelectorAll(`.bgm-overlay:not([data-bgm-ver="${BGM_VER}"])`);
            if (legacyOverlays.length > 0) {
                legacyOverlays.forEach((el) => {
                    if (el && el.parentNode) el.parentNode.removeChild(el);
                });
                showBgmPopup('images');
            }
        });
        stWin.__bgmLegacyPopupObserver.observe(stDoc.body, { childList: true });
    }
}

export function injectBgmMenuButton() {
    if (!isCurrentInstanceActive()) return;
    const stDoc = getStDoc();
    try {
        const menuEl =
            stDoc.getElementById('extensionsMenu') ||
            stDoc.querySelector('#extensionsMenu') ||
            stDoc.querySelector('#extensions_menu');
        if (!menuEl) return;

        const existingBtn = menuEl.querySelector('#' + BGM_MENU_BTN_ID);
        if (existingBtn && existingBtn.getAttribute('data-bgm-ver') === BGM_VER) {
            return;
        }
        removeAllElementsById(stDoc, BGM_MENU_BTN_ID);

        const menuItem = stDoc.createElement('div');
        menuItem.id = BGM_MENU_BTN_ID;
        menuItem.setAttribute('data-bgm-ver', BGM_VER);
        menuItem.className = 'list-group-item flex-container flexGap5 interactable';
        menuItem.title = BGM_SCRIPT_NAME;
        menuItem.innerHTML = `<i class="fa-solid fa-paw"></i><span>${BGM_SCRIPT_NAME}</span>`;
        menuItem.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            showBgmPopup('images');
        });
        menuEl.appendChild(menuItem);
    } catch (e) {}
}

function bindEventListenersOnce() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return;

    $(stDoc).off('change.bgmThemeWatch', '#themes').on('change.bgmThemeWatch', '#themes', function () {
        if (!isCurrentInstanceActive()) return;
        const selectedVal = $(this).val() || $(this).find('option:selected').text();
        const nextTheme = normalizeThemeKey(String(selectedVal || '')) || getCurrentThemeName();
        handleThemeSwitchLifecycle(nextTheme);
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
                return;
            }
            const pickedBg = String($(this).attr('bgfile') || '').trim();
            handleNativeBackgroundPicked(pickedBg);
            if (!pickedBg) {
                setTimeout(() => {
                    if (!isCurrentInstanceActive() || getIsNukingDB() || !bgmRuntime.workingState?.bgYieldedToNative) return;
                    const domBg = getCurrentStBackground();
                    if (domBg && domBg !== bgmRuntime.workingState.linkedBg) {
                        bgmRuntime.workingState.linkedBg = domBg;
                        if (typeof bgmRuntime.activePopupBgSyncCallback === 'function') {
                            bgmRuntime.activePopupBgSyncCallback(domBg);
                        }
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
                    handleNativeBackgroundPicked(domBg);
                }
            }, 650);
        });

    $(stDoc)
        .off('pointerdown.bgmWandGuard click.bgmWandGuard', '#extensionsMenuButton, .extensions_button')
        .on('pointerdown.bgmWandGuard click.bgmWandGuard', '#extensionsMenuButton, .extensions_button', function () {
            if (!isCurrentInstanceActive()) return;
            injectBgmMenuButton();
        });

    try {
        const ctx = getStContext();
        if (ctx && ctx.eventSource && ctx.event_types && ctx.event_types.CHAT_CHANGED) {
            if (stWin.__bgmChatChangedHandler && typeof ctx.eventSource.removeListener === 'function') {
                try { ctx.eventSource.removeListener(ctx.event_types.CHAT_CHANGED, stWin.__bgmChatChangedHandler); } catch (e) {}
            }
            stWin.__bgmChatChangedHandler = () => {
                [80, 320].forEach((delay) => {
                    setTimeout(() => {
                        if (getIsNukingDB() || !isCurrentInstanceActive()) return;
                        const cur = getCurrentThemeName();
                        if (cur && cur !== bgmRuntime.lastActiveThemeName) {
                            handleThemeSwitchLifecycle(cur);
                        }
                    }, delay);
                });
            };
            ctx.eventSource.on(ctx.event_types.CHAT_CHANGED, stWin.__bgmChatChangedHandler);
        }
    } catch (e) {}

    if (stWin.__bgmThemePollTimer) clearInterval(stWin.__bgmThemePollTimer);
    stWin.__bgmThemePollTimer = setInterval(() => {
        if (getIsNukingDB() || !isCurrentInstanceActive()) return;
        const cur = getCurrentThemeName();
        if (cur && cur !== bgmRuntime.lastActiveThemeName) {
            handleThemeSwitchLifecycle(cur);
        }
        if (!stDoc.getElementById(BGM_MENU_BTN_ID)) {
            injectBgmMenuButton();
        }
    }, 900);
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
        try {
            const ctx = getStContext();
            if (
                ctx &&
                ctx.eventSource &&
                ctx.event_types &&
                ctx.event_types.CHAT_CHANGED &&
                stWin.__bgmChatChangedHandler &&
                typeof ctx.eventSource.removeListener === 'function'
            ) {
                ctx.eventSource.removeListener(ctx.event_types.CHAT_CHANGED, stWin.__bgmChatChangedHandler);
                stWin.__bgmChatChangedHandler = null;
            }
        } catch (e) {}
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
    ensureUiStylesInjected();
    injectBgmMenuButton();

    if (stDoc.querySelectorAll(`.bgm-overlay:not([data-bgm-ver="${BGM_VER}"])`).length > 0) {
        showBgmPopup('images');
    }

    bgmRuntime.initTimers.forEach((t) => clearTimeout(t));
    bgmRuntime.initTimers = [];

    const t1 = setTimeout(async () => {
        if (!isCurrentInstanceActive() || bgmRuntime.isTornDown) return;
        installGlobalLegacyInterceptor();
        injectBgmMenuButton();
        bindEventListenersOnce();
        await BGMData.mergeFromServerManifest();
        await handleThemeSwitchLifecycle(getCurrentThemeName());
        injectBgmMenuButton();
    }, 350);
    const t2 = setTimeout(injectBgmMenuButton, 1500);
    const t3 = setTimeout(injectBgmMenuButton, 3000);
    const t4 = setTimeout(injectBgmMenuButton, 6000);
    bgmRuntime.initTimers.push(t1, t2, t3, t4);
}

export async function openBgmPopup(initialTab = 'images') {
    if (!isCurrentInstanceActive()) {
        initBgmModule();
    }
    await showBgmPopup(initialTab);
}

export { hideBgmPopup };
