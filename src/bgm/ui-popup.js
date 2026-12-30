import { getJq, getStDoc, getStWin, notify } from '../shared/env.js';
import { syncQuickInvertIcons } from '../shared/quick-invert.js';
import { notifyThemeChangeNow } from '../shared/theme-hub.js';
import {
    listPluginAssociatedThemes,
    migratePluginThemeAssociations,
    renameNativeStThemeAndMigrate,
} from '../shared/theme-rename.js';
import {
    bindToolboxNavBarEvents,
    buildQuickInvertIconBtnHtml,
    buildToolboxNavBarHtml,
    buildToolboxThemeModeButtonHtml,
    createToolboxNavBarEl,
} from '../shared/toolbox.js';
import { escapeHtml } from '../shared/utils.js';
import {
    BGM_SCRIPT_NAME,
    BGM_VER,
    ST_COLOR_CONFIG,
    SYNC_IMAGE_FOLDER,
    SYNC_MANIFEST_FILENAME,
} from './constants.js';
import {
    hsvaToRgbaString,
    hsvToRgb,
    parseColorToRgbaHsv,
    pushColorsToNativeStPickers,
    readAllNativeStColors,
    syncPluginUiThemeVars,
} from './color-utils.js';
import {
    detectSurfacePolarity,
    extractSeedFromActiveColors,
    generateAdaptiveThemePalette,
    hsvToHex,
    SMART_PALETTE_MOODS,
} from './palette-generator.js';
import { openBgmImageCropper } from './image-cropper.js';
import {
    extractDominantColorsFromImageSource,
    findCurrentStAvatarUrl,
} from './image-palette.js';
import {
    extractCSSUrls,
    getAvailableStBackgrounds,
    getCurrentStBackground,
    getCurrentThemeName,
} from './css-engine.js';
import { BGMData, ServerFileSync, setIsNukingDB, uploadImageToStServer } from './storage.js';
import {
    applyWorkingColorStyleOnly,
    applyWorkingImageStyleOnly,
    applyWorkingStateStylesSync,
    bgmRuntime,
    createEmptyWorkingState,
    loadSavedActiveStateForTheme,
    markCurrentChatBypassLockedBg,
    removeAllScriptOverlayStyles,
} from './state.js';
import { ensureUiStylesInjected } from './ui-styles.js';

export function hideBgmPopup() {
    if (typeof bgmRuntime.activePopupCloseCallback === 'function') {
        bgmRuntime.activePopupCloseCallback();
        return;
    }
    const stDoc = getStDoc();
    try {
        stDoc.querySelectorAll('.bgm-overlay').forEach((el) => {
            if (el && el.parentNode) el.parentNode.removeChild(el);
        });
    } catch (e) {}
}

export async function showBgmPopup(initialTab = 'images') {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return;

    ensureUiStylesInjected();
    try {
        stDoc.querySelectorAll(`.bgm-overlay:not([data-bgm-ver="${BGM_VER}"])`).forEach((el) => {
            if (el && el.parentNode) el.parentNode.removeChild(el);
        });
    } catch (e) {}

    const $existing = $(stDoc).find(`.bgm-overlay[data-bgm-ver="${BGM_VER}"]`);
    if ($existing.length > 0) {
        $existing.removeClass('is-minimized').css({
            width: '100vw',
            height: '100vh',
            background: 'rgba(0, 0, 0, 0.32)',
            pointerEvents: 'auto',
        });
        const existingPill = $existing.find('#bgm-restore-pill')[0];
        if (existingPill) existingPill.style.setProperty('display', 'none', 'important');
        const existingBox = $existing.find('.bgm-box')[0];
        if (existingBox) existingBox.style.setProperty('display', 'flex', 'important');
        const existingNav = $existing[0] && $existing[0].querySelector('.stbc-toolbox-nav-wrap');
        if (existingNav) {
            const freshNav = createToolboxNavBarEl('bgm');
            if (freshNav) existingNav.replaceWith(freshNav);
        }
        syncQuickInvertIcons();
        if (typeof bgmRuntime.activePopupRefreshCallback === 'function') {
            await bgmRuntime.activePopupRefreshCallback(getCurrentThemeName());
        }
        return;
    }

    let currentTheme = getCurrentThemeName();
    if (!bgmRuntime.workingState || bgmRuntime.workingState.themeName !== currentTheme) {
        bgmRuntime.workingState = await loadSavedActiveStateForTheme(currentTheme);
        applyWorkingStateStylesSync();
    } else {
        syncPluginUiThemeVars(bgmRuntime.workingState.colors || {});
    }

    let popupTempUrls = [];
    const cleanupPopupTempUrls = () => {
        popupTempUrls.forEach((u) => {
            try { URL.revokeObjectURL(u); } catch (e) {}
        });
        popupTempUrls = [];
    };

    const isSameColorValue = (aStr, bStr) => {
        if (!aStr || !bStr) return false;
        const a = parseColorToRgbaHsv(aStr);
        const b = parseColorToRgbaHsv(bStr);
        return (
            Math.abs(a.r - b.r) <= 1 &&
            Math.abs(a.g - b.g) <= 1 &&
            Math.abs(a.b - b.b) <= 1 &&
            Math.abs(a.a - b.a) <= 0.01
        );
    };

    // 读取当前完整配色快照（已调色的项采用当前覆盖值，未改动的项直接读取酒馆当前生效配色）
    const captureCurrentFullColorSnapshot = (ws) => {
        const nativeColors = readAllNativeStColors();
        const curColors = (ws && ws.colors) || {};
        const curCoords = (ws && ws.colorCoords) || {};
        const snapColors = {};
        const snapCoords = {};

        ST_COLOR_CONFIG.forEach((item) => {
            const overrideVal = curColors[item.key];
            const hasOverride = typeof overrideVal === 'string' && overrideVal.trim() !== '';
            const finalVal = hasOverride
                ? overrideVal.trim()
                : String(nativeColors[item.key] || 'rgba(128, 128, 128, 1)').trim();
            snapColors[item.key] = finalVal;
            const parsed = parseColorToRgbaHsv(finalVal, hasOverride ? curCoords[item.key] : undefined);
            snapCoords[item.key] = {
                h: parsed.h,
                s: parsed.s,
                v: parsed.v,
                a: parsed.a,
            };
        });

        return { colors: snapColors, colorCoords: snapCoords };
    };

    const buildSubtitleHtml = () => {
        const ws = bgmRuntime.workingState || createEmptyWorkingState(currentTheme);
        const mColor = Object.keys(ws.colors || {}).length;
        const mImg = Object.keys(ws.images || {}).length;
        const avBadge = ws.avatarOverride === 'hide' ? ' · 隐头像' : (ws.avatarOverride === 'show' ? ' · 显头像' : '');
        const dirtyBadge = ws.isDirty ? `<span class="bgm-dirty-tag">未保存</span>` : '';
        const pBadge = ws.basePresetName
            ? ` · <strong>${escapeHtml(ws.basePresetName)}</strong>${dirtyBadge}`
            : (mColor > 0 || mImg > 0 || ws.avatarOverride ? ` · 临时${dirtyBadge}` : '');
        const renameBtn = `<button type="button" class="bgm-theme-rename-btn" title="重命名当前美化 / 迁移旧美化关联"><i class="fa-solid fa-pen"></i></button>`;
        return `<strong>${escapeHtml(currentTheme)}</strong>${renameBtn}${pBadge} · 图${mImg} 色${mColor}${avBadge}`;
    };

    const popupHTML = `
        <div class="bgm-overlay" data-bgm-ver="${BGM_VER}">
            <div class="bgm-minimized-pill" id="bgm-restore-pill" style="display:none !important;" title="点击展开恢复窗口（也可按住拖动位置）">
                <i class="fa-solid fa-paw" style="color:var(--bgm-accent);"></i>
                <span>美化配方</span>
                <span class="bgm-pill-badge">展开</span>
            </div>
            <div class="bgm-box">
                <div class="bgm-header" title="按住或长按标题栏可拖动整个插件窗口位置">
                    <div class="bgm-title-block">
                        <div class="bgm-title">${buildQuickInvertIconBtnHtml('fa-solid fa-paw')}<span>${BGM_SCRIPT_NAME}</span></div>
                        <div class="bgm-subtitle">${buildSubtitleHtml()}</div>
                    </div>
                    <div class="bgm-header-actions" style="display:flex; flex-direction:row; align-items:center; gap:6px;">
                        ${buildToolboxThemeModeButtonHtml()}
                        <button type="button" class="bgm-minimize" id="bgm-btn-minimize" title="最小化窗口"><i class="fa-solid fa-minus"></i></button>
                        <button type="button" class="bgm-close" id="bgm-btn-close" title="关闭窗口"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                </div>
                ${buildToolboxNavBarHtml('bgm')}

                <div class="bgm-toolbar" style="display:grid; grid-template-columns:repeat(5, minmax(0, 1fr)); gap:4px;">
                    <div class="bgm-tool-btn active" id="btn-tab-images"><i class="fa-regular fa-image"></i><span>换图</span></div>
                    <div class="bgm-tool-btn" id="btn-tab-colors"><i class="fa-solid fa-palette"></i><span>配色</span></div>
                    <div class="bgm-tool-btn" id="btn-tab-presets"><i class="fa-regular fa-folder-open"></i><span>预设</span></div>
                    <div class="bgm-tool-btn" id="btn-tab-storage"><i class="fa-solid fa-rotate"></i><span>同步</span></div>
                    <div class="bgm-tool-btn danger-lite" id="btn-clear-current" title="清除当前美化的启用方案，恢复酒馆原生默认状态"><i class="fa-solid fa-rotate-left"></i><span>重置</span></div>
                </div>

                <div class="bgm-content">
                    <div class="bgm-sub-panel bgm-list active" id="panel-main"></div>
                    <div class="bgm-sub-panel" id="panel-colors" style="display:none !important;"></div>
                    <div class="bgm-sub-panel" id="panel-presets" style="display:none !important;"></div>
                    <div class="bgm-sub-panel" id="panel-storage" style="display:none !important;"></div>
                </div>

                <input type="file" id="bgm-file-input" accept="image/*" style="display:none;">
            </div>
        </div>
    `;

    const $popup = $(popupHTML);
    $(stDoc.body || stDoc.documentElement).append($popup);

    const $box = $popup.find('.bgm-box');
    const $pill = $popup.find('#bgm-restore-pill');

    const refreshSubtitle = () => {
        $popup.find('.bgm-subtitle').html(buildSubtitleHtml());
    };

    // 1. 渲染换图列表（顶部固定展示“方案级隐藏头像”独立覆盖开关）
    const renderImages = async () => {
        cleanupPopupTempUrls();
        const ws = bgmRuntime.workingState || createEmptyWorkingState(currentTheme);
        const overrides = ws.images || {};
        const avMode = ws.avatarOverride === 'hide' || ws.avatarOverride === 'show' ? ws.avatarOverride : '';
        const parsedUrls = extractCSSUrls();

        parsedUrls.sort((a, b) => {
            const hasA = overrides[a.originalUrl] !== undefined;
            const hasB = overrides[b.originalUrl] !== undefined;
            if (hasA && !hasB) return -1;
            if (!hasA && hasB) return 1;
            return 0;
        });

        const avatarCardHTML = `
            <div class="bgm-avatar-override-card ${avMode ? 'is-overridden' : ''}">
                <div class="bgm-avatar-override-title">
                    <i class="fa-solid fa-user-slash"></i>
                    <span>头像</span>
                </div>
                <div class="bgm-avatar-seg-group">
                    <button type="button" class="bgm-avatar-seg-btn ${avMode === '' ? 'is-active' : ''}" data-avatar-mode="">跟随</button>
                    <button type="button" class="bgm-avatar-seg-btn ${avMode === 'hide' ? 'is-active' : ''}" data-avatar-mode="hide">隐藏</button>
                    <button type="button" class="bgm-avatar-seg-btn ${avMode === 'show' ? 'is-active' : ''}" data-avatar-mode="show">显示</button>
                </div>
            </div>
        `;

        let listHTML = avatarCardHTML;
        if (parsedUrls.length === 0) {
            listHTML += `<div class="bgm-empty"><i class="fa-solid fa-code"></i><span>未检测到 CSS 图片</span></div>`;
        } else {
            parsedUrls.forEach((item) => {
                const originalUrl = item.originalUrl;
                const isOverridden = overrides[originalUrl] !== undefined;
                const activeDisplayUrl = isOverridden ? overrides[originalUrl] : originalUrl;

                let previewSrc = activeDisplayUrl;
                if (activeDisplayUrl instanceof Blob) {
                    previewSrc = URL.createObjectURL(activeDisplayUrl);
                    popupTempUrls.push(previewSrc);
                }

                const isLikelyImage = activeDisplayUrl instanceof Blob || /^(http|data:|\/|user\/)/i.test(String(previewSrc));
                const imgStyle = isLikelyImage ? '' : 'display:none;';
                const iconStyle = isLikelyImage ? 'display:none;' : 'display:block;';
                const badgeHTML = isOverridden ? `<span class="bgm-badge">已换</span>` : '';

                let textUrl = originalUrl;
                if (typeof activeDisplayUrl === 'string' && activeDisplayUrl.includes(SYNC_IMAGE_FOLDER)) {
                    textUrl = activeDisplayUrl.split('/').pop();
                } else if (activeDisplayUrl instanceof Blob) {
                    textUrl = `[本地图片]`;
                } else if (textUrl.length > 30 && textUrl.startsWith('data:image')) {
                    textUrl = 'Base64内联图片';
                }

                const displaySelector = [...new Set(item.selectors)].join(', ');
                const safeUrl = escapeHtml(originalUrl);

                const actionsHTML = isOverridden ? `
                    <button class="bgm-btn bgm-btn-reset" data-target="${safeUrl}"><i class="fa-solid fa-rotate-left"></i> 还原</button>
                    <button class="bgm-btn-icon-crop" data-target="${safeUrl}" title="重新裁剪"><i class="fa-solid fa-crop-simple"></i></button>
                    <button class="bgm-btn bgm-btn-replace" data-target="${safeUrl}"><i class="fa-solid fa-image"></i> 换图</button>
                ` : `
                    <button class="bgm-btn bgm-btn-replace" data-target="${safeUrl}"><i class="fa-solid fa-image"></i> 选择图片</button>
                `;

                listHTML += `
                    <div class="bgm-item ${isOverridden ? 'is-overridden' : ''}">
                        <div class="bgm-item-preview">
                            <img src="${escapeHtml(String(previewSrc))}" style="${imgStyle}" onerror="jQuery(this).hide().siblings('.bgm-fallback-icon').show()">
                            <i class="fa-solid fa-image bgm-fallback-icon" style="${iconStyle}"></i>
                        </div>
                        <div class="bgm-item-info">
                            <div class="bgm-item-selector">${escapeHtml(displaySelector)}</div>
                            <div class="bgm-meta-row">${badgeHTML}<div class="bgm-item-url" title="${safeUrl}">${escapeHtml(textUrl)}</div></div>
                            <div class="bgm-item-actions">${actionsHTML}</div>
                        </div>
                    </div>
                `;
            });
        }
        $popup.find('#panel-main').html(listHTML);
        refreshSubtitle();
    };

    const closePopup = () => {
        bgmRuntime.activePopupRefreshCallback = null;
        bgmRuntime.activePopupBgSyncCallback = null;
        bgmRuntime.activePopupCloseCallback = null;
        cleanupPopupTempUrls();
        $popup.remove();
    };
    bgmRuntime.activePopupCloseCallback = closePopup;

    let suppressOverlayCloseUntil = 0;
    let overlayBackdropDown = false;

    const minimizePopup = (e) => {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }
        overlayBackdropDown = false;
        $popup.addClass('is-minimized');
        $popup.css({
            width: '0px',
            height: '0px',
            background: 'transparent',
            pointerEvents: 'none',
            overflow: 'visible',
        });
        if ($box[0]) $box[0].style.setProperty('display', 'none', 'important');
        if ($pill[0]) $pill[0].style.setProperty('display', 'inline-flex', 'important');
    };

    const restorePopup = (e) => {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }
        // 防止在 pointerup 展开瞬间，浏览器紧随其后派发的 click 落到刚恢复的 .bgm-overlay 上触发误关闭
        suppressOverlayCloseUntil = Date.now() + 450;
        overlayBackdropDown = false;
        $popup.removeClass('is-minimized');
        $popup.css({
            width: '100vw',
            height: '100vh',
            background: 'rgba(0, 0, 0, 0.32)',
            pointerEvents: 'auto',
        });
        if ($pill[0]) $pill[0].style.setProperty('display', 'none', 'important');
        if ($box[0]) $box[0].style.setProperty('display', 'flex', 'important');
        activateTab(activeTabName);
    };

    bindToolboxNavBarEvents($popup[0], 'bgm');
    $popup.find('.bgm-close, #bgm-btn-close').on('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        closePopup();
    });
    $popup.find('.bgm-minimize, #bgm-btn-minimize').on('click', minimizePopup);
    $popup.on('pointerdown', (e) => {
        overlayBackdropDown = $(e.target).hasClass('bgm-overlay') && !$popup.hasClass('is-minimized');
    });
    $popup.on('click', (e) => {
        const shouldClose =
            overlayBackdropDown &&
            Date.now() >= suppressOverlayCloseUntil &&
            $(e.target).hasClass('bgm-overlay') &&
            !$popup.hasClass('is-minimized');
        overlayBackdropDown = false;
        if (shouldClose) {
            closePopup();
        }
    });

    // 标题栏按住/长按拖动窗口位置
    const $header = $popup.find('.bgm-header');
    const startHeaderWindowDrag = (rawEvent) => {
        const targetEl = rawEvent.target;
        if ($(targetEl).closest('.bgm-header-actions, .bgm-minimize, .bgm-close, button').length > 0) return;
        const boxEl = $box[0];
        if (!boxEl) return;

        const getCoord = (ev) => {
            const orig = ev.originalEvent || ev;
            if (orig.touches && orig.touches.length > 0) return { x: orig.touches[0].clientX, y: orig.touches[0].clientY };
            if (orig.changedTouches && orig.changedTouches.length > 0) return { x: orig.changedTouches[0].clientX, y: orig.changedTouches[0].clientY };
            return { x: orig.clientX || 0, y: orig.clientY || 0 };
        };

        const startPt = getCoord(rawEvent);
        const rect = boxEl.getBoundingClientRect();
        const offsetX = startPt.x - rect.left;
        const offsetY = startPt.y - rect.top;

        boxEl.style.setProperty('left', rect.left + 'px', 'important');
        boxEl.style.setProperty('top', rect.top + 'px', 'important');
        boxEl.style.setProperty('transform', 'none', 'important');

        let dragActive = false;
        const longPressTimer = setTimeout(() => {
            dragActive = true;
            $box.addClass('is-dragging-window');
        }, 120);

        const onDocMove = (ev) => {
            const pt = getCoord(ev);
            if (!dragActive && (Math.abs(pt.x - startPt.x) > 3 || Math.abs(pt.y - startPt.y) > 3)) {
                clearTimeout(longPressTimer);
                dragActive = true;
                $box.addClass('is-dragging-window');
            }
            if (dragActive) {
                if (ev.cancelable) ev.preventDefault();
                const maxLeft = Math.max(8, stWin.innerWidth - Math.min(rect.width, 100));
                const minLeft = Math.min(0, -(rect.width - 100));
                const nextLeft = Math.max(minLeft, Math.min(maxLeft, pt.x - offsetX));
                const nextTop = Math.max(4, Math.min(stWin.innerHeight - 48, pt.y - offsetY));
                boxEl.style.setProperty('left', nextLeft + 'px', 'important');
                boxEl.style.setProperty('top', nextTop + 'px', 'important');
                boxEl.style.setProperty('transform', 'none', 'important');
            }
        };

        const onDocUp = () => {
            clearTimeout(longPressTimer);
            $box.removeClass('is-dragging-window');
            stDoc.removeEventListener('pointermove', onDocMove);
            stDoc.removeEventListener('pointerup', onDocUp);
            stDoc.removeEventListener('pointercancel', onDocUp);
            stDoc.removeEventListener('touchmove', onDocMove);
            stDoc.removeEventListener('touchend', onDocUp);
            stDoc.removeEventListener('touchcancel', onDocUp);
        };

        stDoc.addEventListener('pointermove', onDocMove, { passive: false });
        stDoc.addEventListener('pointerup', onDocUp);
        stDoc.addEventListener('pointercancel', onDocUp);
        stDoc.addEventListener('touchmove', onDocMove, { passive: false });
        stDoc.addEventListener('touchend', onDocUp);
        stDoc.addEventListener('touchcancel', onDocUp);
    };

    $header.on('pointerdown', function (e) {
        if ($(e.target).closest('.bgm-header-actions, .bgm-minimize, .bgm-close, button').length > 0) return;
        e.preventDefault();
        startHeaderWindowDrag(e);
    });
    $header.on('touchstart', function (e) {
        if (stWin.PointerEvent) return;
        startHeaderWindowDrag(e);
    });

    let pillDragMoved = false;
    $pill.on('pointerdown', function (e) {
        if (e.button !== undefined && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        overlayBackdropDown = false;
        const el = this;
        const pointerId = e.originalEvent ? e.originalEvent.pointerId : e.pointerId;
        pillDragMoved = false;
        let pillCaptured = false;
        const startX = e.clientX !== undefined ? e.clientX : (e.originalEvent ? e.originalEvent.clientX : 0);
        const startY = e.clientY !== undefined ? e.clientY : (e.originalEvent ? e.originalEvent.clientY : 0);
        const rect = el.getBoundingClientRect();
        const offsetX = startX - rect.left;
        const offsetY = startY - rect.top;

        const cleanupPillDrag = (ev) => {
            stWin.removeEventListener('pointermove', onMove, true);
            stWin.removeEventListener('pointerup', onUp, true);
            stWin.removeEventListener('pointercancel', onCancel, true);
            if (pillCaptured && el.releasePointerCapture && ev && ev.pointerId !== undefined) {
                try { el.releasePointerCapture(ev.pointerId); } catch (err) {}
            }
            pillCaptured = false;
        };

        const onMove = (ev) => {
            if (pointerId !== undefined && ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
            const cx = ev.clientX || 0;
            const cy = ev.clientY || 0;
            if (!pillDragMoved && (Math.abs(cx - startX) > 6 || Math.abs(cy - startY) > 6)) {
                pillDragMoved = true;
                if (el.setPointerCapture && ev.pointerId !== undefined) {
                    try {
                        el.setPointerCapture(ev.pointerId);
                        pillCaptured = true;
                    } catch (err) {}
                }
            }
            if (pillDragMoved) {
                el.style.right = 'auto';
                el.style.bottom = 'auto';
                el.style.left = Math.max(8, Math.min(stWin.innerWidth - rect.width - 8, cx - offsetX)) + 'px';
                el.style.top = Math.max(8, Math.min(stWin.innerHeight - rect.height - 8, cy - offsetY)) + 'px';
            }
        };

        const onUp = (ev) => {
            if (pointerId !== undefined && ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
            cleanupPillDrag(ev);
            if (!pillDragMoved) {
                restorePopup(ev);
            }
        };

        const onCancel = (ev) => {
            if (pointerId !== undefined && ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
            cleanupPillDrag(ev);
        };

        stWin.addEventListener('pointermove', onMove, true);
        stWin.addEventListener('pointerup', onUp, true);
        stWin.addEventListener('pointercancel', onCancel, true);
    });
    $pill.on('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if ($popup.hasClass('is-minimized') && !pillDragMoved) {
            restorePopup(e);
        }
    });

    let activeTabName = initialTab;
    const activateTab = async (tabName) => {
        activeTabName = tabName;
        $popup.find('.bgm-sub-panel, .bgm-list').removeClass('active').attr('style', 'display: none !important;');
        $popup.find('.bgm-tool-btn').removeClass('active');

        if (tabName === 'colors') {
            await renderColors();
            $popup.find('#panel-colors').addClass('active').attr('style', 'display: flex !important;');
            $popup.find('#btn-tab-colors').addClass('active');
        } else if (tabName === 'presets') {
            await renderPresets();
            $popup.find('#panel-presets').addClass('active').attr('style', 'display: flex !important;');
            $popup.find('#btn-tab-presets').addClass('active');
        } else if (tabName === 'storage') {
            await renderStorage();
            $popup.find('#panel-storage').addClass('active').attr('style', 'display: flex !important;');
            $popup.find('#btn-tab-storage').addClass('active');
        } else {
            await renderImages();
            $popup.find('#panel-main').addClass('active').attr('style', 'display: flex !important;');
            $popup.find('#btn-tab-images').addClass('active');
        }
    };

    $popup.find('#btn-tab-images').on('click', () => activateTab('images'));
    $popup.find('#btn-tab-colors').on('click', () => activateTab('colors'));
    $popup.find('#btn-tab-presets').on('click', () => activateTab('presets'));
    $popup.find('#btn-tab-storage').on('click', () => activateTab('storage'));

    // 2. 渲染配色列表（含一键智能调色面板）
    const renderColors = async () => {
        const nativeColors = readAllNativeStColors();
        const currentColors = bgmRuntime.workingState.colors || {};
        const currentCoords = bgmRuntime.workingState.colorCoords || {};

        const activeColorsMap = {};
        ST_COLOR_CONFIG.forEach((item) => {
            activeColorsMap[item.key] = currentColors[item.key] !== undefined
                ? currentColors[item.key]
                : (nativeColors[item.key] || 'rgba(128, 128, 128, 1)');
        });

        // 初始化或复用一键调色状态
        if (!bgmRuntime.smartPaletteState || bgmRuntime.smartPaletteState.themeName !== currentTheme) {
            const initSeed = extractSeedFromActiveColors(activeColorsMap);
            bgmRuntime.smartPaletteState = {
                themeName: currentTheme,
                isOpen: false,
                primaryH: initSeed.h,
                primaryS: initSeed.s,
                primaryV: initSeed.v,
                polarity: detectSurfacePolarity(activeColorsMap),
                mood: 'monochrome',
                preserveAlpha: true,
                referenceColors: Object.assign({}, activeColorsMap),
                undoSnapshot: null,
            };
        }
        const sp = bgmRuntime.smartPaletteState;
        if (typeof sp.primaryS !== 'number') sp.primaryS = typeof sp.vividness === 'number' ? sp.vividness : 0.58;
        if (typeof sp.primaryV !== 'number') sp.primaryV = sp.polarity === 'dark' ? 0.85 : 0.72;

        const seedPureRgb = hsvToRgb(sp.primaryH, 1, 1);
        const seedPureCss = `rgb(${seedPureRgb.r}, ${seedPureRgb.g}, ${seedPureRgb.b})`;
        const seedRgb = hsvToRgb(sp.primaryH, sp.primaryS, sp.primaryV);
        const seedSolidCss = `rgb(${seedRgb.r}, ${seedRgb.g}, ${seedRgb.b})`;
        const seedHex = hsvToHex(sp.primaryH, sp.primaryS, sp.primaryV);
        const spCursorLeft = (sp.primaryS * 100).toFixed(1) + '%';
        const spCursorTop = ((1 - sp.primaryV) * 100).toFixed(1) + '%';
        const spHueLeft = ((sp.primaryH / 360) * 100).toFixed(1) + '%';
        const spHsvText = `H:${Math.round(sp.primaryH)}° S:${Math.round(sp.primaryS * 100)}% V:${Math.round(sp.primaryV * 100)}%`;

        const moodBtnsHtml = SMART_PALETTE_MOODS.map((m) => `
            <button type="button" class="bgm-sp-seg-btn ${sp.mood === m.id ? 'is-active' : ''}" data-sp-mood="${m.id}">${m.label}</button>
        `).join('');

        let html = `
            <div class="bgm-color-header-bar">
                <button type="button" class="bgm-color-mini-btn accent-soft ${sp.isOpen ? 'is-open' : ''}" id="bgm-toggle-smart-palette">
                    <i class="fa-solid fa-wand-magic-sparkles"></i> 一键调色
                </button>
                <div class="bgm-color-header-actions">
                    <button type="button" class="bgm-color-mini-btn" id="bgm-reset-all-colors">还原方案</button>
                    <button type="button" class="bgm-color-mini-btn primary-lite" id="bgm-push-to-native-colors">推送默认</button>
                </div>
            </div>

            <div class="bgm-smart-palette-card" id="bgm-smart-palette-card" style="${sp.isOpen ? '' : 'display:none !important;'}">
                <div class="bgm-sv-board bgm-sp-sv-board" id="bgm-sp-sv-board" style="background-color: ${seedPureCss};">
                    <div class="bgm-sv-cursor" id="bgm-sp-sv-cursor" style="left: ${spCursorLeft}; top: ${spCursorTop}; background-color: ${seedSolidCss};"></div>
                </div>
                <div class="bgm-sp-slider-row">
                    <span class="bgm-sp-slider-label">色相 H</span>
                    <div class="bgm-track-hue" id="bgm-sp-hue-track">
                        <div class="bgm-slider-thumb" id="bgm-sp-hue-thumb" style="left: ${spHueLeft};"></div>
                    </div>
                </div>
                <div class="bgm-sp-preview-row">
                    <div class="bgm-sp-swatch" id="bgm-sp-swatch" style="background-color: ${seedSolidCss};"></div>
                    <input type="text" id="bgm-sp-hex-text" class="bgm-sp-hex-text" value="${escapeHtml(seedHex)}">
                    <span class="bgm-sp-hsv-readout" id="bgm-sp-hsv-readout">${spHsvText}</span>
                </div>
                <div class="bgm-sp-source-row">
                    <button type="button" class="bgm-sp-source-btn" id="bgm-sp-pick-avatar"><i class="fa-regular fa-user"></i> 头像取色</button>
                    <button type="button" class="bgm-sp-source-btn" id="bgm-sp-pick-replaced"><i class="fa-regular fa-images"></i> 换图取色</button>
                    <button type="button" class="bgm-sp-source-btn" id="bgm-sp-pick-file"><i class="fa-solid fa-eye-dropper"></i> 选图取色</button>
                    <input type="file" id="bgm-sp-color-file" accept="image/*" style="display:none;">
                </div>
                <div class="bgm-sp-thumb-strip" id="bgm-sp-thumb-strip" style="display:none !important;"></div>
                <div class="bgm-sp-extracted-row" id="bgm-sp-extracted-row" style="${sp.extractedColors && sp.extractedColors.length ? '' : 'display:none !important;'}">
                    ${sp.extractedThumb ? `<img class="bgm-sp-extracted-thumb" id="bgm-sp-extracted-thumb" src="${escapeHtml(sp.extractedThumb)}" alt="">` : `<img class="bgm-sp-extracted-thumb" id="bgm-sp-extracted-thumb" style="display:none !important;" alt="">`}
                    <div class="bgm-sp-extracted-dots" id="bgm-sp-extracted-dots">
                        ${(sp.extractedColors || []).map((c, idx) => `<button type="button" class="bgm-sp-extracted-dot ${sp.extractedActiveIdx === idx ? 'is-active' : ''}" data-ext-idx="${idx}" style="background:${escapeHtml(c.hex)};" title="${escapeHtml(c.hex)}"></button>`).join('')}
                    </div>
                </div>
                <div class="bgm-sp-seg-grid">${moodBtnsHtml}</div>
                <div class="bgm-sp-bottom-row">
                    <div class="bgm-sp-polarity-group">
                        <button type="button" class="bgm-sp-seg-btn ${sp.polarity === 'light' ? 'is-active' : ''}" data-sp-polarity="light">浅色</button>
                        <button type="button" class="bgm-sp-seg-btn ${sp.polarity === 'dark' ? 'is-active' : ''}" data-sp-polarity="dark">深色</button>
                    </div>
                    <div class="bgm-sp-right-ops">
                        <label class="bgm-sp-check">
                            <input type="checkbox" id="bgm-sp-preserve-alpha" ${sp.preserveAlpha ? 'checked' : ''}>
                            <span>留透明</span>
                        </label>
                        <button type="button" class="bgm-sp-undo-btn" id="bgm-sp-undo" ${sp.undoSnapshot ? '' : 'disabled'}>
                            <i class="fa-solid fa-rotate-left"></i> 撤销
                        </button>
                    </div>
                </div>
            </div>

            <div class="bgm-color-list">
        `;

        ST_COLOR_CONFIG.forEach((item) => {
            const hasSavedColor = currentColors[item.key] !== undefined;
            const nativeVal = nativeColors[item.key] || 'rgba(128, 128, 128, 1)';
            const activeColorStr = hasSavedColor ? currentColors[item.key] : nativeVal;
            const isDiffFromNative = hasSavedColor && !isSameColorValue(activeColorStr, nativeVal);
            const savedCoord = currentCoords[item.key];
            const parsed = parseColorToRgbaHsv(activeColorStr, savedCoord);
            const isOpen = bgmRuntime.lastOpenedColorKey === item.key;

            const pureHueRgb = hsvToRgb(parsed.h, 1, 1);
            const pureHueCss = `rgb(${pureHueRgb.r}, ${pureHueRgb.g}, ${pureHueRgb.b})`;
            const solidRgbCss = `rgb(${parsed.r}, ${parsed.g}, ${parsed.b})`;
            const cursorLeft = (parsed.s * 100).toFixed(1) + '%';
            const cursorTop = ((1 - parsed.v) * 100).toFixed(1) + '%';
            const hueThumbLeft = ((parsed.h / 360) * 100).toFixed(1) + '%';
            const alphaThumbLeft = (parsed.a * 100).toFixed(1) + '%';
            const coordReadout = `H:${Math.round(parsed.h)}° S:${Math.round(parsed.s * 100)}% V:${Math.round(parsed.v * 100)}%`;

            html += `
                <div class="bgm-color-card ${isDiffFromNative ? 'is-modified' : ''} ${isOpen ? 'is-open' : ''}" data-key="${item.key}"
                     data-h="${parsed.h}" data-s="${parsed.s}" data-v="${parsed.v}" data-a="${parsed.a}">
                    <div class="bgm-color-row" data-key="${item.key}" style="display:flex; flex-direction:row; align-items:center; justify-content:space-between; gap:8px;">
                        <div class="bgm-color-left" style="display:flex; flex-direction:row; align-items:center; gap:10px; flex:1; min-width:0;">
                            <div class="bgm-swatch-box" style="flex-shrink:0;">
                                <div class="bgm-swatch-fill" style="background: ${escapeHtml(activeColorStr)};"></div>
                            </div>
                            <div class="bgm-color-label-block" style="display:flex; flex-direction:column; flex:1; min-width:0;">
                                <div class="bgm-color-label" style="display:flex; flex-direction:row; align-items:center; gap:6px;">
                                    <span class="bgm-color-title">${item.label}</span>
                                    <span class="bgm-badge-mini" style="${hasSavedColor ? '' : 'display:none !important;'}">${isDiffFromNative ? '已改' : '已存'}</span>
                                </div>
                                <div class="bgm-color-subval">${escapeHtml(activeColorStr)}</div>
                            </div>
                        </div>
                        <div class="bgm-color-right" style="display:flex; flex-direction:row; align-items:center; flex-shrink:0;">
                            <button type="button" class="bgm-color-reset-btn" data-key="${item.key}" style="${isDiffFromNative ? '' : 'display:none !important;'}" title="恢复默认"><i class="fa-solid fa-rotate-left"></i></button>
                        </div>
                    </div>

                    <div class="bgm-picker-drawer" style="${isOpen ? '' : 'display:none !important;'}">
                        <div class="bgm-sv-board" style="background-color: ${pureHueCss};">
                            <div class="bgm-sv-cursor" style="left: ${cursorLeft}; top: ${cursorTop}; background-color: ${solidRgbCss};"></div>
                        </div>
                        <div class="bgm-slider-row">
                            <span class="bgm-slider-label">色相 H</span>
                            <div class="bgm-track-hue">
                                <div class="bgm-slider-thumb bgm-hue-thumb" style="left: ${hueThumbLeft};"></div>
                            </div>
                        </div>
                        <div class="bgm-slider-row">
                            <span class="bgm-slider-label">透明 A</span>
                            <div class="bgm-track-alpha">
                                <div class="bgm-track-alpha-grad" style="background: linear-gradient(to right, rgba(${parsed.r},${parsed.g},${parsed.b},0), ${solidRgbCss});"></div>
                                <div class="bgm-slider-thumb bgm-alpha-thumb" style="left: ${alphaThumbLeft};"></div>
                            </div>
                        </div>
                        <div class="bgm-picker-footer">
                            <input type="text" class="bgm-rgba-direct-input" data-key="${item.key}" value="${escapeHtml(activeColorStr)}">
                            <span class="bgm-hsv-coord-text">${coordReadout}</span>
                        </div>
                    </div>
                </div>
            `;
        });

        html += `</div>`;
        $popup.find('#panel-colors').html(html);
        refreshSubtitle();

        const syncCardVisualsInPlace = ($card, h, s, v, a, rgbaStr, markModified = true) => {
            const pureRgb = hsvToRgb(h, 1, 1);
            const curRgb = hsvToRgb(h, s, v);
            const solidCss = `rgb(${curRgb.r}, ${curRgb.g}, ${curRgb.b})`;

            $card.attr({ 'data-h': h, 'data-s': s, 'data-v': v, 'data-a': a });
            $card.data({ h, s, v, a });

            if (markModified) {
                $card.addClass('is-modified');
                $card.find('.bgm-badge-mini').text('已改').attr('style', 'display: inline-block !important;');
                $card.find('.bgm-color-reset-btn').attr('style', 'display: flex !important;');
            }
            $card.find('.bgm-swatch-fill').css('background', rgbaStr);
            $card.find('.bgm-color-subval').text(rgbaStr);
            $card.find('.bgm-rgba-direct-input').val(rgbaStr);
            $card.find('.bgm-hsv-coord-text').text(`H:${Math.round(h)}° S:${Math.round(s * 100)}% V:${Math.round(v * 100)}%`);

            $card.find('.bgm-sv-board').css('background-color', `rgb(${pureRgb.r}, ${pureRgb.g}, ${pureRgb.b})`);
            $card.find('.bgm-sv-cursor').css({
                left: (s * 100).toFixed(1) + '%',
                top: ((1 - v) * 100).toFixed(1) + '%',
                backgroundColor: solidCss,
            });
            $card.find('.bgm-hue-thumb').css('left', ((h / 360) * 100).toFixed(1) + '%');
            $card.find('.bgm-track-alpha-grad').css('background', `linear-gradient(to right, rgba(${curRgb.r},${curRgb.g},${curRgb.b},0), ${solidCss})`);
            $card.find('.bgm-alpha-thumb').css('left', (a * 100).toFixed(1) + '%');
        };

        const syncSmartPaletteControlsUi = () => {
            const pureRgb = hsvToRgb(sp.primaryH, 1, 1);
            const pureCss = `rgb(${pureRgb.r}, ${pureRgb.g}, ${pureRgb.b})`;
            const curRgb = hsvToRgb(sp.primaryH, sp.primaryS, sp.primaryV);
            const curCss = `rgb(${curRgb.r}, ${curRgb.g}, ${curRgb.b})`;

            $popup.find('#bgm-sp-sv-board').css('background-color', pureCss);
            $popup.find('#bgm-sp-sv-cursor').css({
                left: (sp.primaryS * 100).toFixed(1) + '%',
                top: ((1 - sp.primaryV) * 100).toFixed(1) + '%',
                backgroundColor: curCss,
            });
            $popup.find('#bgm-sp-hue-thumb').css('left', ((sp.primaryH / 360) * 100).toFixed(1) + '%');
            $popup.find('#bgm-sp-swatch').css('background-color', curCss);
            $popup.find('#bgm-sp-hex-text').val(hsvToHex(sp.primaryH, sp.primaryS, sp.primaryV));
            $popup.find('#bgm-sp-hsv-readout').text(
                `H:${Math.round(sp.primaryH)}° S:${Math.round(sp.primaryS * 100)}% V:${Math.round(sp.primaryV * 100)}%`,
            );
            $popup.find('[data-sp-mood]').each(function () {
                $(this).toggleClass('is-active', $(this).attr('data-sp-mood') === sp.mood);
            });
            $popup.find('[data-sp-polarity]').each(function () {
                $(this).toggleClass('is-active', $(this).attr('data-sp-polarity') === sp.polarity);
            });
            $popup.find('#bgm-sp-undo').prop('disabled', !sp.undoSnapshot);
        };

        const applySmartPaletteNow = () => {
            if (!sp.undoSnapshot) {
                sp.undoSnapshot = {
                    colors: Object.assign({}, bgmRuntime.workingState.colors || {}),
                    colorCoords: JSON.parse(JSON.stringify(bgmRuntime.workingState.colorCoords || {})),
                    isDirty: Boolean(bgmRuntime.workingState.isDirty),
                };
                const snapRef = {};
                ST_COLOR_CONFIG.forEach((item) => {
                    snapRef[item.key] =
                        bgmRuntime.workingState.colors[item.key] !== undefined
                            ? bgmRuntime.workingState.colors[item.key]
                            : (nativeColors[item.key] || 'rgba(128, 128, 128, 1)');
                });
                sp.referenceColors = snapRef;
            }

            const generated = generateAdaptiveThemePalette({
                primaryH: sp.primaryH,
                primaryS: sp.primaryS,
                primaryV: sp.primaryV,
                polarity: sp.polarity,
                mood: sp.mood,
                preserveAlpha: sp.preserveAlpha,
                referenceColors: sp.referenceColors || activeColorsMap,
            });

            ST_COLOR_CONFIG.forEach((item) => {
                const nextColor = generated.colors[item.key];
                const nextCoord = generated.colorCoords[item.key];
                bgmRuntime.workingState.colors[item.key] = nextColor;
                bgmRuntime.workingState.colorCoords[item.key] = nextCoord;
                const $card = $popup.find(`.bgm-color-card[data-key="${item.key}"]`);
                if ($card.length > 0) {
                    const isDiff = !isSameColorValue(nextColor, nativeColors[item.key] || '');
                    syncCardVisualsInPlace($card, nextCoord.h, nextCoord.s, nextCoord.v, nextCoord.a, nextColor, isDiff);
                }
            });

            bgmRuntime.workingState.isDirty = true;
            syncSmartPaletteControlsUi();
            applyWorkingColorStyleOnly();
            refreshSubtitle();
        };

        $popup.find('#bgm-toggle-smart-palette').on('click', function () {
            sp.isOpen = !sp.isOpen;
            $(this).toggleClass('is-open', sp.isOpen);
            const $panel = $popup.find('#bgm-smart-palette-card');
            if (sp.isOpen) {
                $panel.attr('style', 'display: flex !important;');
            } else {
                $panel.attr('style', 'display: none !important;');
            }
        });

        $popup.find('#bgm-sp-hex-text').on('change', function () {
            const rawVal = String($(this).val() || '').trim();
            if (!rawVal) return;
            const parsed = parseColorToRgbaHsv(rawVal);
            sp.primaryH = Math.round(parsed.h);
            sp.primaryS = Math.round(parsed.s * 1000) / 1000;
            sp.primaryV = Math.round(parsed.v * 1000) / 1000;
            applySmartPaletteNow();
        });

        $popup.find('[data-sp-mood]').on('click', function () {
            sp.mood = String($(this).attr('data-sp-mood') || 'monochrome');
            applySmartPaletteNow();
        });

        $popup.find('[data-sp-polarity]').on('click', function () {
            sp.polarity = $(this).attr('data-sp-polarity') === 'dark' ? 'dark' : 'light';
            applySmartPaletteNow();
        });

        $popup.find('#bgm-sp-preserve-alpha').on('change', function () {
            sp.preserveAlpha = Boolean($(this).prop('checked'));
            applySmartPaletteNow();
        });

        $popup.find('#bgm-sp-undo').on('click', async function () {
            if (!sp.undoSnapshot) return;
            bgmRuntime.workingState.colors = Object.assign({}, sp.undoSnapshot.colors || {});
            bgmRuntime.workingState.colorCoords = JSON.parse(JSON.stringify(sp.undoSnapshot.colorCoords || {}));
            bgmRuntime.workingState.isDirty = Boolean(sp.undoSnapshot.isDirty);
            sp.undoSnapshot = null;
            applyWorkingColorStyleOnly();
            await renderColors();
            notify('info', '已撤销一键调色');
        });

        const bindSmartPaletteDrag = ($el, onCoord) => {
            $el.on('pointerdown', function (e) {
                e.preventDefault();
                const el = this;
                if (el.setPointerCapture && e.originalEvent && e.originalEvent.pointerId !== undefined) {
                    try { el.setPointerCapture(e.originalEvent.pointerId); } catch (err) {}
                }
                const update = (ev) => {
                    const rect = el.getBoundingClientRect();
                    const cx = ev.clientX !== undefined ? ev.clientX : (ev.originalEvent ? ev.originalEvent.clientX : 0);
                    const cy = ev.clientY !== undefined ? ev.clientY : (ev.originalEvent ? ev.originalEvent.clientY : 0);
                    const rx = Math.max(0, Math.min(1, (cx - rect.left) / Math.max(1, rect.width)));
                    const ry = Math.max(0, Math.min(1, (cy - rect.top) / Math.max(1, rect.height)));
                    onCoord(rx, ry);
                };
                update(e);
                $(el).on('pointermove.bgmSpDrag', update);
                $(el).on('pointerup.bgmSpDrag pointercancel.bgmSpDrag', function (ev) {
                    $(el).off('.bgmSpDrag');
                    if (el.releasePointerCapture && ev.originalEvent && ev.originalEvent.pointerId !== undefined) {
                        try { el.releasePointerCapture(ev.originalEvent.pointerId); } catch (err) {}
                    }
                });
            });
        };

        bindSmartPaletteDrag($popup.find('#bgm-sp-sv-board'), (rx, ry) => {
            sp.primaryS = Math.round(rx * 1000) / 1000;
            sp.primaryV = Math.round((1 - ry) * 1000) / 1000;
            applySmartPaletteNow();
        });

        bindSmartPaletteDrag($popup.find('#bgm-sp-hue-track'), (rx) => {
            sp.primaryH = Math.round(rx * 360);
            applySmartPaletteNow();
        });

        const renderExtractedSwatches = () => {
            const $row = $popup.find('#bgm-sp-extracted-row');
            const list = Array.isArray(sp.extractedColors) ? sp.extractedColors : [];
            if (!list.length) {
                $row.attr('style', 'display:none !important;');
                return;
            }
            $row.attr('style', 'display:flex !important;');
            const $thumb = $popup.find('#bgm-sp-extracted-thumb');
            if (sp.extractedThumb) {
                $thumb.attr('src', sp.extractedThumb).attr('style', 'display:block !important;');
            } else {
                $thumb.attr('style', 'display:none !important;');
            }
            const dotsHtml = list
                .map(
                    (c, idx) =>
                        `<button type="button" class="bgm-sp-extracted-dot ${sp.extractedActiveIdx === idx ? 'is-active' : ''}" data-ext-idx="${idx}" style="background:${escapeHtml(c.hex)};" title="${escapeHtml(c.hex)}"></button>`,
                )
                .join('');
            $popup.find('#bgm-sp-extracted-dots').html(dotsHtml);
        };

        const sampleColorsFromSource = async (src, label = '图片') => {
            try {
                const res = await extractDominantColorsFromImageSource(src, 5);
                if (!res.colors || !res.colors.length) {
                    notify('warning', `未从${label}中提取到有效颜色`);
                    return;
                }
                sp.extractedColors = res.colors;
                sp.extractedThumb = res.thumbUrl || '';
                sp.extractedActiveIdx = 0;
                const lead = res.colors[0];
                sp.primaryH = lead.h;
                sp.primaryS = lead.s;
                sp.primaryV = lead.v;
                renderExtractedSwatches();
                applySmartPaletteNow();
                notify('success', `已按${label}配色生成方案`);
            } catch (err) {
                notify('warning', err?.message || `无法读取${label}颜色`);
            }
        };

        $popup.find('#bgm-sp-extracted-dots').on('click', '.bgm-sp-extracted-dot', function () {
            const idx = Number($(this).attr('data-ext-idx'));
            const item = sp.extractedColors && sp.extractedColors[idx];
            if (!item) return;
            sp.extractedActiveIdx = idx;
            sp.primaryH = item.h;
            sp.primaryS = item.s;
            sp.primaryV = item.v;
            renderExtractedSwatches();
            applySmartPaletteNow();
        });

        $popup.find('#bgm-sp-pick-avatar').on('click', async function () {
            $popup.find('#bgm-sp-thumb-strip').attr('style', 'display:none !important;');
            const avatarUrl = findCurrentStAvatarUrl();
            if (!avatarUrl) {
                notify('warning', '未检测到当前对话头像，可改用「换图取色」或「选图取色」');
                return;
            }
            await sampleColorsFromSource(avatarUrl, '角色头像');
        });

        $popup.find('#bgm-sp-pick-replaced').on('click', async function () {
            const wsImages = bgmRuntime.workingState.images || {};
            const replacedList = Object.values(wsImages).filter(Boolean);
            const fallbackUrls = replacedList.length
                ? replacedList
                : extractCSSUrls().map((u) => u.originalUrl).filter(Boolean);

            if (!fallbackUrls.length) {
                notify('warning', '当前暂无已换图或可用 CSS 图片');
                return;
            }

            const $strip = $popup.find('#bgm-sp-thumb-strip');
            if (fallbackUrls.length > 1) {
                const thumbUrls = fallbackUrls.map((item) => {
                    if (item instanceof Blob) {
                        const objUrl = URL.createObjectURL(item);
                        popupTempUrls.push(objUrl);
                        return objUrl;
                    }
                    return String(item);
                });
                $strip
                    .html(
                        thumbUrls
                            .map(
                                (u, idx) =>
                                    `<button type="button" class="bgm-sp-thumb-pick ${idx === 0 ? 'is-active' : ''}" data-pick-idx="${idx}"><img src="${escapeHtml(u)}" alt=""></button>`,
                            )
                            .join(''),
                    )
                    .data('sources', fallbackUrls)
                    .attr('style', 'display:flex !important;');
            } else {
                $strip.attr('style', 'display:none !important;');
            }

            await sampleColorsFromSource(fallbackUrls[0], replacedList.length ? '换图' : '美化贴图');
        });

        $popup.find('#bgm-sp-thumb-strip').on('click', '.bgm-sp-thumb-pick', async function () {
            const idx = Number($(this).attr('data-pick-idx'));
            const sources = $popup.find('#bgm-sp-thumb-strip').data('sources') || [];
            if (!sources[idx]) return;
            $popup.find('.bgm-sp-thumb-pick').removeClass('is-active');
            $(this).addClass('is-active');
            await sampleColorsFromSource(sources[idx], '换图');
        });

        $popup.find('#bgm-sp-pick-file').on('click', function () {
            $popup.find('#bgm-sp-thumb-strip').attr('style', 'display:none !important;');
            $popup.find('#bgm-sp-color-file').click();
        });

        $popup.find('#bgm-sp-color-file').on('change', async function (e) {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            await sampleColorsFromSource(file, '自选图片');
            $(this).val('');
        });

        $popup.find('.bgm-color-row').on('click', function (e) {
            if ($(e.target).closest('.bgm-color-reset-btn').length > 0) return;
            const key = $(this).data('key');
            const $card = $(this).closest('.bgm-color-card');
            const $drawer = $card.find('.bgm-picker-drawer');
            const currentlyOpen = $card.hasClass('is-open');

            $popup.find('.bgm-picker-drawer').attr('style', 'display: none !important;');
            $popup.find('.bgm-color-card').removeClass('is-open');

            if (!currentlyOpen) {
                bgmRuntime.lastOpenedColorKey = key;
                $card.addClass('is-open');
                $drawer.attr('style', 'display: flex !important;');
            } else {
                bgmRuntime.lastOpenedColorKey = null;
            }
        });

        const applyCardHsvaChange = ($card, h, s, v, a) => {
            const key = $card.data('key');
            h = Math.max(0, Math.min(360, Math.round(h)));
            s = Math.max(0, Math.min(1, Math.round(s * 1000) / 1000));
            v = Math.max(0, Math.min(1, Math.round(v * 1000) / 1000));
            a = Math.max(0, Math.min(1, Math.round(a * 100) / 100));

            const rgbaStr = hsvaToRgbaString(h, s, v, a);
            syncCardVisualsInPlace($card, h, s, v, a, rgbaStr, true);

            bgmRuntime.workingState.colors[key] = rgbaStr;
            bgmRuntime.workingState.colorCoords[key] = { h, s, v, a };
            bgmRuntime.workingState.isDirty = true;

            applyWorkingColorStyleOnly();
            refreshSubtitle();
        };

        const bindPointerDrag = ($el, onMoveCoord) => {
            $el.on('pointerdown', function (e) {
                e.preventDefault();
                const el = this;
                if (el.setPointerCapture && e.originalEvent && e.originalEvent.pointerId !== undefined) {
                    try { el.setPointerCapture(e.originalEvent.pointerId); } catch (err) {}
                }
                const updateFromEvent = (ev) => {
                    const rect = el.getBoundingClientRect();
                    const clientX = ev.clientX !== undefined ? ev.clientX : (ev.originalEvent ? ev.originalEvent.clientX : 0);
                    const clientY = ev.clientY !== undefined ? ev.clientY : (ev.originalEvent ? ev.originalEvent.clientY : 0);
                    const ratioX = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
                    const ratioY = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
                    onMoveCoord($(el).closest('.bgm-color-card'), ratioX, ratioY);
                };
                updateFromEvent(e);
                $(el).on('pointermove.bgmDrag', updateFromEvent);
                $(el).on('pointerup.bgmDrag pointercancel.bgmDrag', function (ev) {
                    $(el).off('.bgmDrag');
                    if (el.releasePointerCapture && ev.originalEvent && ev.originalEvent.pointerId !== undefined) {
                        try { el.releasePointerCapture(ev.originalEvent.pointerId); } catch (err) {}
                    }
                });
            });
        };

        bindPointerDrag($popup.find('.bgm-sv-board:not(#bgm-sp-sv-board)'), ($card, rx, ry) => {
            const h = Number($card.attr('data-h') || 0);
            const a = Number($card.attr('data-a') || 1);
            applyCardHsvaChange($card, h, rx, 1 - ry, a);
        });

        bindPointerDrag($popup.find('.bgm-track-hue:not(#bgm-sp-hue-track)'), ($card, rx) => {
            const s = Number($card.attr('data-s') || 0);
            const v = Number($card.attr('data-v') || 1);
            const a = Number($card.attr('data-a') || 1);
            applyCardHsvaChange($card, rx * 360, s, v, a);
        });

        // 透明度 0/5 尾数轻磁吸：接近 .00/.05/.10/.../.95/1.00 时形成稳定停靠区（不易松手偏滑），
        // 刻意继续拨动仍可完整到达每一个 .01 刻度，且不影响直接输入框的精确数值
        const applyAlphaMagneticSnap = (rawRatio) => {
            const clamped = Math.max(0, Math.min(1, Number(rawRatio) || 0));
            const step = 0.05;
            const idx = Math.min(19, Math.floor(clamped / step));
            const base = idx * step;
            const u = (clamped - base) / step;
            const plateau = 0.24;
            if (u <= plateau) return Number(base.toFixed(2));
            if (u >= 1 - plateau) return Number((base + step).toFixed(2));
            const t = (u - plateau) / (1 - 2 * plateau);
            const subStep = Math.min(4, Math.max(1, Math.floor(t * 4) + 1));
            return Number((base + subStep * 0.01).toFixed(2));
        };

        bindPointerDrag($popup.find('.bgm-track-alpha'), ($card, rx) => {
            const h = Number($card.attr('data-h') || 0);
            const s = Number($card.attr('data-s') || 0);
            const v = Number($card.attr('data-v') || 1);
            applyCardHsvaChange($card, h, s, v, applyAlphaMagneticSnap(rx));
        });

        $popup.find('.bgm-rgba-direct-input').on('change', function () {
            const $card = $(this).closest('.bgm-color-card');
            const rawVal = $(this).val().trim();
            if (!rawVal) return;
            const parsed = parseColorToRgbaHsv(rawVal);
            applyCardHsvaChange($card, parsed.h, parsed.s, parsed.v, parsed.a);
        });

        $popup.find('.bgm-color-reset-btn').on('click', async function (e) {
            e.stopPropagation();
            const key = $(this).data('key');
            delete bgmRuntime.workingState.colors[key];
            delete bgmRuntime.workingState.colorCoords[key];
            bgmRuntime.workingState.isDirty = !!(
                bgmRuntime.workingState.basePresetId ||
                Object.keys(bgmRuntime.workingState.colors).length > 0 ||
                Object.keys(bgmRuntime.workingState.images).length > 0 ||
                bgmRuntime.workingState.avatarOverride
            );
            applyWorkingColorStyleOnly();
            await renderColors();
        });

        $popup.find('#bgm-reset-all-colors').on('click', async function () {
            sp.undoSnapshot = null;
            if (bgmRuntime.workingState.basePresetId) {
                const presetsMeta = await BGMData.loadPresetsMeta(currentTheme);
                const matched = presetsMeta.find((p) => p.id === bgmRuntime.workingState.basePresetId);
                if (matched) {
                    const lazyImages = await BGMData.loadPresetImagesById(matched.id, matched.imagePaths);
                    bgmRuntime.workingState = {
                        themeName: currentTheme,
                        basePresetId: matched.id,
                        basePresetName: matched.name,
                        isDirty: false,
                        colors: Object.assign({}, matched.colors || {}),
                        colorCoords: Object.assign({}, matched.colorCoords || {}),
                        images: Object.assign({}, lazyImages || {}),
                        linkedBg: matched.linkedBg || '',
                        manualBgOverride: '',
                        avatarOverride: matched.avatarOverride === 'hide' || matched.avatarOverride === 'show' ? matched.avatarOverride : '',
                        bgYieldedToNative: false,
                    };
                    await BGMData.savePointerForTheme(currentTheme, {
                        themeName: currentTheme,
                        activePresetId: matched.id,
                        activePresetName: matched.name,
                        manualBgOverride: '',
                        isReset: false,
                        updatedAt: Date.now(),
                    });
                    markCurrentChatBypassLockedBg();
                    applyWorkingStateStylesSync();
                    await renderColors();
                    notify('success', `已还原方案 "${matched.name}"`);
                    return;
                }
            }
            const hadManualBg = Boolean(bgmRuntime.workingState && bgmRuntime.workingState.manualBgOverride);
            bgmRuntime.workingState = createEmptyWorkingState(currentTheme);
            bgmRuntime.bgBypassChatLockedForKey = '';
            if (hadManualBg) {
                await BGMData.savePointerForTheme(currentTheme, {
                    themeName: currentTheme,
                    activePresetId: '',
                    activePresetName: '',
                    manualBgOverride: '',
                    isReset: true,
                    updatedAt: Date.now(),
                });
            }
            applyWorkingStateStylesSync();
            await renderColors();
            notify('success', '已恢复默认配色');
        });

        $popup.find('#bgm-push-to-native-colors').on('click', function () {
            pushColorsToNativeStPickers(bgmRuntime.workingState.colors || {});
            notify('success', '已推送至酒馆调色盘');
        });
    };

    // 3. 渲染预设方案管理
    const renderPresets = async () => {
        const presetsMeta = await BGMData.loadPresetsMeta(currentTheme);
        const stBackgrounds = getAvailableStBackgrounds();
        const currentStBg = getCurrentStBackground();

        const buildBgOptionsHtml = (selectedBg) => {
            let opts = `<option value="">-- 不绑定酒馆背景图 --</option>`;
            if (currentStBg) {
                opts += `<option value="${escapeHtml(currentStBg)}" ${selectedBg === currentStBg ? 'selected' : ''}>📌 当前: ${escapeHtml(currentStBg)}</option>`;
            }
            stBackgrounds.forEach((bg) => {
                if (bg.file === currentStBg) return;
                const isSel = selectedBg === bg.file ? 'selected' : '';
                opts += `<option value="${escapeHtml(bg.file)}" ${isSel}>🏞️ ${escapeHtml(bg.label)}</option>`;
            });
            if (selectedBg && selectedBg !== currentStBg && !stBackgrounds.some((b) => b.file === selectedBg)) {
                opts += `<option value="${escapeHtml(selectedBg)}" selected>🏞️ ${escapeHtml(selectedBg)}</option>`;
            }
            return opts;
        };

        const ws = bgmRuntime.workingState;
        let html = `
            <div class="bgm-preset-create-box">
                <div style="font-weight:bold; font-size:12.5px; color:var(--bgm-accent);">
                    <i class="fa-solid fa-plus-circle"></i> 新建「${escapeHtml(currentTheme)}」搭配预设
                </div>
                <div class="bgm-preset-create-row">
                    <input type="text" id="bgm-new-preset-name" class="bgm-preset-input" placeholder="输入预设名称...">
                    <button class="bgm-preset-save-btn" id="bgm-btn-create-preset"><i class="fa-solid fa-floppy-disk"></i> 保存</button>
                </div>
                <div class="bgm-preset-create-row">
                    <span style="font-size:11.5px; color:var(--bgm-subtext); white-space:nowrap;">关联背景:</span>
                    <select id="bgm-new-preset-bg" class="bgm-bg-select">
                        ${buildBgOptionsHtml(ws.manualBgOverride || (ws.bgYieldedToNative ? (ws.linkedBg || '') : (ws.linkedBg || currentStBg)))}
                    </select>
                </div>
            </div>
        `;

        if (presetsMeta.length > 0) {
            presetsMeta.forEach((p, index) => {
                const isCurrentActive = ws.basePresetId === p.id;
                const imgCount = p.imageCount || Object.keys(p.imagePaths || {}).length || 0;
                const colorMap = p.colors || {};
                const orderedColorKeys = ST_COLOR_CONFIG.map((item) => item.key).filter((k) => colorMap[k] !== undefined);
                const colorCount = orderedColorKeys.length;
                let swatchesHtml = '';
                if (colorCount > 0) {
                    swatchesHtml = '<span class="bgm-preset-swatches">';
                    orderedColorKeys.slice(0, 10).forEach((k) => {
                        swatchesHtml += `<span class="bgm-preset-dot" style="background:${escapeHtml(colorMap[k])}"></span>`;
                    });
                    swatchesHtml += '</span>';
                }

                html += `
                    <div class="bgm-preset-item ${isCurrentActive ? 'is-active-preset' : ''}" data-index="${index}">
                        <div class="bgm-preset-top">
                            <div class="bgm-preset-name" data-index="${index}" title="点击立即应用此已保存方案（丢弃未保存的临时修改）">
                                <div style="display:flex; align-items:center; gap:5px; flex-wrap:wrap;">
                                    <i class="fa-solid fa-box-archive" style="color:var(--bgm-accent);"></i>
                                    <span>${escapeHtml(p.name)}</span>
                                    ${isCurrentActive ? (ws.isDirty ? '<span class="bgm-dirty-tag">已改未存</span>' : '<span class="bgm-badge">生效中</span>') : ''}
                                </div>
                                <div class="bgm-preset-meta">
                                    <span>图 ${imgCount}</span>
                                    <span>·</span>
                                    <span>色 ${colorCount}</span>
                                    ${p.avatarOverride === 'hide' ? '<span>·</span><span style="color:var(--bgm-accent); font-weight:600;">隐藏头像</span>' : (p.avatarOverride === 'show' ? '<span>·</span><span style="color:var(--bgm-accent); font-weight:600;">显示头像</span>' : '')}
                                    ${p.linkedBg ? `<span>·</span><span style="color:var(--bgm-accent); font-weight:600;">🏞️ ${escapeHtml(p.linkedBg)}</span>` : ''}
                                    ${swatchesHtml}
                                </div>
                            </div>
                            <div class="bgm-preset-actions">
                                <div class="bgm-icon-btn update-preset" data-index="${index}" title="用当前临时换图与配色覆盖保存此预设"><i class="fa-solid fa-floppy-disk"></i></div>
                                <div class="bgm-icon-btn rename" data-index="${index}" title="重命名"><i class="fa-solid fa-pencil"></i></div>
                                <div class="bgm-icon-btn del" data-index="${index}" title="删除预设"><i class="fa-solid fa-trash"></i></div>
                            </div>
                        </div>
                        <div class="bgm-preset-bg-bar">
                            <span style="white-space:nowrap;">关联背景:</span>
                            <select class="bgm-preset-bg-change" data-index="${index}">
                                ${buildBgOptionsHtml(p.linkedBg || '')}
                            </select>
                        </div>
                    </div>`;
            });
        } else {
            html += `<div style="text-align:center; color:var(--bgm-subtext); padding:24px; font-size:12px;">当前美化「${escapeHtml(currentTheme)}」暂无预设方案</div>`;
        }
        $popup.find('#panel-presets').html(html);
        refreshSubtitle();
    };

    $popup.on('click', '#bgm-btn-create-preset', async function () {
        const name = ($popup.find('#bgm-new-preset-name').val() || '').trim();
        const linkedBg = $popup.find('#bgm-new-preset-bg').val() || '';
        if (!name) {
            notify('warning', '请输入预设名称');
            return;
        }
        const presetsMeta = await BGMData.loadPresetsMeta(currentTheme);
        const newId = 'p_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
        const snapImages = Object.assign({}, bgmRuntime.workingState.images || {});
        const fullColorSnap = captureCurrentFullColorSnapshot(bgmRuntime.workingState);
        const snapColors = fullColorSnap.colors;
        const snapCoords = fullColorSnap.colorCoords;
        const snapAvatar = bgmRuntime.workingState.avatarOverride === 'hide' || bgmRuntime.workingState.avatarOverride === 'show'
            ? bgmRuntime.workingState.avatarOverride
            : '';

        await BGMData.savePresetImagesById(newId, snapImages);
        presetsMeta.push({
            id: newId,
            themeName: currentTheme,
            name,
            colors: snapColors,
            colorCoords: snapCoords,
            linkedBg,
            avatarOverride: snapAvatar,
            imagePaths: BGMData._extractStringPaths(snapImages),
            imageCount: Object.keys(snapImages).length,
        });

        bgmRuntime.workingState = {
            themeName: currentTheme,
            basePresetId: newId,
            basePresetName: name,
            isDirty: false,
            colors: snapColors,
            colorCoords: snapCoords,
            images: snapImages,
            linkedBg,
            manualBgOverride: '',
            avatarOverride: snapAvatar,
            bgYieldedToNative: false,
        };

        await BGMData.savePresetsMeta(currentTheme, presetsMeta, false);
        await BGMData.savePointerForTheme(currentTheme, {
            themeName: currentTheme,
            activePresetId: newId,
            activePresetName: name,
            manualBgOverride: '',
            isReset: false,
            updatedAt: Date.now(),
        });
        if (linkedBg) {
            markCurrentChatBypassLockedBg();
        } else {
            bgmRuntime.bgBypassChatLockedForKey = '';
        }
        applyWorkingStateStylesSync();
        await renderPresets();
        notify('success', `已新建并启用预设 "${name}"（已保存当前完整 ${Object.keys(snapColors).length} 项配色）`);
    });

    $popup.on('change', '.bgm-preset-bg-change', async function () {
        const index = $(this).data('index');
        const newBg = $(this).val() || '';
        const presetsMeta = await BGMData.loadPresetsMeta(currentTheme);
        if (presetsMeta[index]) {
            presetsMeta[index].linkedBg = newBg;
            await BGMData.savePresetsMeta(currentTheme, presetsMeta);
            if (bgmRuntime.workingState.basePresetId === presetsMeta[index].id) {
                bgmRuntime.workingState.linkedBg = newBg;
                bgmRuntime.workingState.manualBgOverride = '';
                bgmRuntime.workingState.bgYieldedToNative = false;
                await BGMData.savePointerForTheme(currentTheme, {
                    themeName: currentTheme,
                    activePresetId: presetsMeta[index].id,
                    activePresetName: presetsMeta[index].name,
                    manualBgOverride: '',
                    isReset: false,
                    updatedAt: Date.now(),
                });
                if (newBg) {
                    markCurrentChatBypassLockedBg();
                } else {
                    bgmRuntime.bgBypassChatLockedForKey = '';
                }
                applyWorkingColorStyleOnly();
            }
            await renderPresets();
        }
    });

    $popup.on('click', '.bgm-preset-name', async function () {
        const index = $(this).data('index');
        const presetsMeta = await BGMData.loadPresetsMeta(currentTheme);
        const targetMeta = presetsMeta[index];
        if (targetMeta) {
            const lazyImages = await BGMData.loadPresetImagesById(targetMeta.id, targetMeta.imagePaths);
            bgmRuntime.workingState = {
                themeName: currentTheme,
                basePresetId: targetMeta.id,
                basePresetName: targetMeta.name,
                isDirty: false,
                colors: Object.assign({}, targetMeta.colors || {}),
                colorCoords: Object.assign({}, targetMeta.colorCoords || {}),
                images: Object.assign({}, lazyImages || {}),
                linkedBg: targetMeta.linkedBg || '',
                manualBgOverride: '',
                avatarOverride: targetMeta.avatarOverride === 'hide' || targetMeta.avatarOverride === 'show' ? targetMeta.avatarOverride : '',
                bgYieldedToNative: false,
            };
            await BGMData.savePointerForTheme(currentTheme, {
                themeName: currentTheme,
                activePresetId: targetMeta.id,
                activePresetName: targetMeta.name,
                manualBgOverride: '',
                isReset: false,
                updatedAt: Date.now(),
            });
            if (targetMeta.linkedBg) {
                markCurrentChatBypassLockedBg();
            } else {
                bgmRuntime.bgBypassChatLockedForKey = '';
            }
            applyWorkingStateStylesSync();
            await renderPresets();
            notify('success', `已切换至预设 "${targetMeta.name}"`);
        }
    });

    $popup.on('click', '.bgm-icon-btn.update-preset', async function () {
        const index = $(this).data('index');
        const presetsMeta = await BGMData.loadPresetsMeta(currentTheme);
        const targetMeta = presetsMeta[index];
        if (!targetMeta) return;
        const ws = bgmRuntime.workingState;
        const nextLinkedBg = ws.manualBgOverride
            ? ws.manualBgOverride
            : (ws.bgYieldedToNative
                ? (ws.linkedBg || '')
                : (ws.linkedBg || targetMeta.linkedBg || ''));
        const nextAvatar = ws.avatarOverride === 'hide' || ws.avatarOverride === 'show' ? ws.avatarOverride : '';
        const bgHint = nextLinkedBg !== (targetMeta.linkedBg || '')
            ? `\n（关联背景将同步更新为：${nextLinkedBg || '不绑定'}）`
            : '';
        if (stWin.confirm(`确定将当前完整配色、换图、背景与头像设置覆盖保存到预设 "${targetMeta.name}" 吗？${bgHint}`)) {
            const snapImages = Object.assign({}, ws.images || {});
            const fullColorSnap = captureCurrentFullColorSnapshot(ws);
            const snapColors = fullColorSnap.colors;
            const snapCoords = fullColorSnap.colorCoords;

            await BGMData.savePresetImagesById(targetMeta.id, snapImages);
            targetMeta.colors = snapColors;
            targetMeta.colorCoords = snapCoords;
            targetMeta.linkedBg = nextLinkedBg;
            targetMeta.avatarOverride = nextAvatar;
            targetMeta.imagePaths = BGMData._extractStringPaths(snapImages);
            targetMeta.imageCount = Object.keys(snapImages).length;

            bgmRuntime.workingState = {
                themeName: currentTheme,
                basePresetId: targetMeta.id,
                basePresetName: targetMeta.name,
                isDirty: false,
                colors: snapColors,
                colorCoords: snapCoords,
                images: snapImages,
                linkedBg: nextLinkedBg,
                manualBgOverride: '',
                avatarOverride: nextAvatar,
                bgYieldedToNative: false,
            };

            await BGMData.savePresetsMeta(currentTheme, presetsMeta, false);
            await BGMData.savePointerForTheme(currentTheme, {
                themeName: currentTheme,
                activePresetId: targetMeta.id,
                activePresetName: targetMeta.name,
                manualBgOverride: '',
                isReset: false,
                updatedAt: Date.now(),
            });
            if (nextLinkedBg) {
                markCurrentChatBypassLockedBg();
            } else {
                bgmRuntime.bgBypassChatLockedForKey = '';
            }
            applyWorkingStateStylesSync();
            await renderPresets();
            notify('success', `已覆盖更新预设 "${targetMeta.name}"（已保存当前完整 ${Object.keys(snapColors).length} 项配色）`);
        }
    });

    $popup.on('click', '.bgm-icon-btn.del', async function () {
        const index = $(this).data('index');
        const presetsMeta = await BGMData.loadPresetsMeta(currentTheme);
        const targetMeta = presetsMeta[index];
        if (targetMeta && stWin.confirm(`确定删除预设 "${targetMeta.name}" 吗？`)) {
            await BGMData.deletePresetImagesById(targetMeta.id);
            presetsMeta.splice(index, 1);
            await BGMData.savePresetsMeta(currentTheme, presetsMeta, false);

            const ptr = await BGMData.loadPointerForTheme(currentTheme);
            if (ptr.activePresetId === targetMeta.id || bgmRuntime.workingState.basePresetId === targetMeta.id) {
                await BGMData.savePointerForTheme(currentTheme, {
                    themeName: currentTheme,
                    activePresetId: '',
                    activePresetName: '',
                    manualBgOverride: '',
                    isReset: true,
                    updatedAt: Date.now(),
                });
                bgmRuntime.workingState = createEmptyWorkingState(currentTheme);
                removeAllScriptOverlayStyles();
            }
            await renderPresets();
        }
    });

    $popup.on('click', '.bgm-icon-btn.rename', async function () {
        const index = $(this).data('index');
        const presetsMeta = await BGMData.loadPresetsMeta(currentTheme);
        const targetMeta = presetsMeta[index];
        if (!targetMeta) return;
        const newName = stWin.prompt('重命名预设:', targetMeta.name);
        if (newName && newName.trim()) {
            const cleanName = newName.trim();
            targetMeta.name = cleanName;
            await BGMData.savePresetsMeta(currentTheme, presetsMeta, false);
            const ptr = await BGMData.loadPointerForTheme(currentTheme);
            if (ptr.activePresetId === targetMeta.id) {
                ptr.activePresetName = cleanName;
                ptr.updatedAt = Date.now();
                await BGMData.savePointerForTheme(currentTheme, ptr);
            }
            if (bgmRuntime.workingState.basePresetId === targetMeta.id) {
                bgmRuntime.workingState.basePresetName = cleanName;
            }
            await renderPresets();
        }
    });

    // 4. 渲染同步面板
    const renderStorage = async () => {
        const presetsMeta = await BGMData.loadPresetsMeta(currentTheme);
        const html = `
            <div class="bgm-storage-card">
                <div class="bgm-storage-title"><i class="fa-solid fa-rotate"></i> 跨端同步</div>
                <div class="bgm-storage-stats">
                    <div>方案数: <strong>${presetsMeta.length}</strong> · <code>${SYNC_IMAGE_FOLDER}/</code> · <code>${SYNC_MANIFEST_FILENAME}</code></div>
                </div>
                <div style="display:flex; gap:6px;">
                    <button class="bgm-btn-action safe" id="action-force-pull-sync" style="flex:1;">读取同步</button>
                    <button class="bgm-btn-action outline" id="action-force-push-sync" style="flex:1;">写入同步</button>
                </div>
            </div>

            <div class="bgm-storage-card">
                <button class="bgm-btn-action nuke" id="action-nuke-db"><i class="fa-solid fa-triangle-exclamation"></i> 清空换图与配色数据库</button>
            </div>
        `;
        $popup.find('#panel-storage').html(html);

        $popup.find('#action-force-pull-sync').on('click', async function () {
            await BGMData.mergeFromServerManifest();
            bgmRuntime.workingState = await loadSavedActiveStateForTheme(currentTheme);
            applyWorkingStateStylesSync();
            await renderStorage();
            refreshSubtitle();
            notify('success', '已从同步目录刷新配置');
        });

        $popup.find('#action-force-push-sync').on('click', async function () {
            await ServerFileSync.pushManifestToServerNow();
            notify('success', '已写入 user/files 同步清单');
        });

        $popup.find('#action-nuke-db').on('click', async function () {
            if (stWin.confirm('确定要清空整个插件数据库吗？')) {
                if (stWin.prompt('请输入大写 YES 确认:') === 'YES') {
                    removeAllScriptOverlayStyles();
                    bgmRuntime.workingState = createEmptyWorkingState(currentTheme);
                    await BGMData.clearAllDatabase();
                    setIsNukingDB(false);
                    await activateTab('images');
                }
            }
        });
    };

    // 顶部重置按钮
    $popup.find('#btn-clear-current').on('click', async function () {
        if (stWin.confirm(`确定要重置当前美化 (${currentTheme}) 吗？\n\n重置后将关闭插件对该美化的所有覆盖，恢复酒馆原生默认状态（不会删除您已保存的预设方案）。`)) {
            await BGMData.savePointerForTheme(currentTheme, {
                themeName: currentTheme,
                activePresetId: '',
                activePresetName: '',
                manualBgOverride: '',
                isReset: true,
                updatedAt: Date.now(),
            }, true);
            await ServerFileSync.pushManifestToServerNow();
            bgmRuntime.workingState = createEmptyWorkingState(currentTheme);
            removeAllScriptOverlayStyles();
            await activateTab(activeTabName);
            notify('success', `已恢复 "${currentTheme}" 的酒馆原生默认状态`);
        }
    });

    // 换图上传（导入后按原图比例自动弹出可视化裁剪框）
    let currentTargetUrl = '';
    let currentOriginalDims = { width: 0, height: 0 };

    const commitReplacedImageFile = async (targetUrl, fileOrBlob) => {
        const storedPathOrBlob = await uploadImageToStServer(fileOrBlob);
        bgmRuntime.workingState.images[targetUrl] = storedPathOrBlob;
        bgmRuntime.workingState.isDirty = true;
        applyWorkingImageStyleOnly();
        await renderImages();
        notify('success', '已替换图片');
    };

    $popup.on('click', '.bgm-btn-replace', function () {
        currentTargetUrl = $(this).attr('data-target');
        const $item = $(this).closest('.bgm-item');
        const previewImg = $item.find('.bgm-item-preview img')[0];
        const isOverridden = $item.hasClass('is-overridden');
        if (!isOverridden && previewImg && previewImg.naturalWidth > 0 && previewImg.naturalHeight > 0) {
            currentOriginalDims = { width: previewImg.naturalWidth, height: previewImg.naturalHeight };
        } else {
            currentOriginalDims = { width: 0, height: 0 };
        }
        $popup.find('#bgm-file-input').click();
    });

    $popup.on('click', '.bgm-btn-icon-crop', async function () {
        const targetUrl = $(this).attr('data-target');
        const activeOverride = bgmRuntime.workingState.images && bgmRuntime.workingState.images[targetUrl];
        if (!activeOverride) return;
        const result = await openBgmImageCropper({
            file: activeOverride instanceof Blob ? activeOverride : null,
            sourceUrl: typeof activeOverride === 'string' ? activeOverride : '',
            originalUrl: targetUrl,
        });
        if (result && result.action === 'cropped' && result.file) {
            await commitReplacedImageFile(targetUrl, result.file);
        }
    });

    $popup.find('#bgm-file-input').on('change', async function (e) {
        const file = e.target.files[0];
        $(this).val('');
        if (!file || !currentTargetUrl) return;

        const targetUrl = currentTargetUrl;
        const result = await openBgmImageCropper({
            file,
            originalUrl: targetUrl,
            originalWidth: currentOriginalDims.width,
            originalHeight: currentOriginalDims.height,
        });
        if (!result || result.action === 'cancel' || !result.file) return;
        await commitReplacedImageFile(targetUrl, result.file);
    });

    // 方案级头像覆盖切换
    $popup.on('click', '.bgm-avatar-seg-btn', async function () {
        const rawMode = String($(this).attr('data-avatar-mode') || '');
        const nextMode = rawMode === 'hide' || rawMode === 'show' ? rawMode : '';
        if (!bgmRuntime.workingState) {
            bgmRuntime.workingState = createEmptyWorkingState(currentTheme);
        }
        if (bgmRuntime.workingState.avatarOverride === nextMode) return;
        bgmRuntime.workingState.avatarOverride = nextMode;
        bgmRuntime.workingState.isDirty = !!(
            bgmRuntime.workingState.basePresetId ||
            Object.keys(bgmRuntime.workingState.colors || {}).length > 0 ||
            Object.keys(bgmRuntime.workingState.images || {}).length > 0 ||
            nextMode
        );
        applyWorkingColorStyleOnly();
        await renderImages();
        if (nextMode === 'hide') {
            notify('success', '已隐藏头像');
        } else if (nextMode === 'show') {
            notify('success', '已显示头像');
        } else {
            notify('info', '已跟随美化');
        }
    });

    // 单张图片还原
    $popup.on('click', '.bgm-btn-reset', async function () {
        const targetUrl = $(this).attr('data-target');
        if (bgmRuntime.workingState.images && bgmRuntime.workingState.images[targetUrl] !== undefined) {
            delete bgmRuntime.workingState.images[targetUrl];
            bgmRuntime.workingState.isDirty = !!(
                bgmRuntime.workingState.basePresetId ||
                Object.keys(bgmRuntime.workingState.colors).length > 0 ||
                Object.keys(bgmRuntime.workingState.images).length > 0 ||
                bgmRuntime.workingState.avatarOverride
            );
            applyWorkingImageStyleOnly();
            await renderImages();
            notify('success', '已临时还原该项默认原图');
        }
    });

    // 轻量美化重命名 & 旧名关联一键迁移弹窗
    $popup.on('click', '.bgm-theme-rename-btn', async function (e) {
        e.preventDefault();
        e.stopPropagation();

        $popup.find('.bgm-rename-modal-mask').remove();
        const associatedList = await listPluginAssociatedThemes(currentTheme);

        const formatSummaryTag = (item) => {
            const tags = [];
            if (!item.existsInSt) tags.push('已改名/不在列表');
            if (item.presetCount > 0) tags.push(`${item.presetCount}预设`);
            else if (item.hasActiveOverride) tags.push('含配方');
            if (item.fontCount > 0) tags.push(`${item.fontCount}字体`);
            if (item.templateCount > 0) tags.push(`${item.templateCount}模板`);
            return tags.length > 0 ? `（${tags.join(' · ')}）` : '';
        };

        const inheritSectionHtml = associatedList.length > 0 ? `
            <div class="bgm-rename-divider">
                <div class="bgm-rename-desc">已先在外部改完名？可把旧名下的配方与绑定直接迁入「${escapeHtml(currentTheme)}」：</div>
                <div class="bgm-rename-inherit-row">
                    <select class="bgm-rename-select" id="bgm-inherit-old-theme">
                        ${associatedList.map((it) => `<option value="${escapeHtml(it.themeName)}">${escapeHtml(it.themeName)}${escapeHtml(formatSummaryTag(it))}</option>`).join('')}
                    </select>
                    <button type="button" class="bgm-cropper-btn outline" id="bgm-btn-do-inherit">迁入</button>
                </div>
            </div>
        ` : '';

        const $modalMask = $(`
            <div class="bgm-rename-modal-mask">
                <div class="bgm-rename-modal" role="dialog" aria-label="重命名当前美化">
                    <div class="bgm-rename-head">
                        <span><i class="fa-solid fa-pen" style="color:var(--bgm-accent);margin-right:6px;"></i>美化重命名与关联迁移</span>
                        <button type="button" class="bgm-cropper-close" id="bgm-rename-close" title="关闭"><i class="fa-solid fa-xmark"></i></button>
                    </div>
                    <div class="bgm-rename-desc">直接修改酒馆当前美化名称，并自动把配方预设、字体方案绑定、CSS 模板绑定与本机记忆一并迁移过去（原地改键，不占额外空间）：</div>
                    <input type="text" class="bgm-rename-input" id="bgm-rename-new-input" value="${escapeHtml(currentTheme)}" placeholder="输入新的美化名称" autocomplete="off" />
                    <div class="bgm-rename-actions">
                        <button type="button" class="bgm-cropper-btn outline" id="bgm-rename-cancel">取消</button>
                        <button type="button" class="bgm-cropper-btn primary" id="bgm-rename-confirm">确认改名</button>
                    </div>
                    ${inheritSectionHtml}
                </div>
            </div>
        `);

        $popup.append($modalMask);
        const $inp = $modalMask.find('#bgm-rename-new-input');
        setTimeout(() => {
            const el = $inp[0];
            if (el) {
                el.focus();
                try { el.select(); } catch (err) {}
            }
        }, 20);

        const closeDialog = () => {
            $modalMask.remove();
        };

        $modalMask.on('click', function (ev) {
            if (ev.target === $modalMask[0]) closeDialog();
        });
        $modalMask.find('#bgm-rename-close, #bgm-rename-cancel').on('click', closeDialog);

        let busy = false;
        const submitRename = async () => {
            if (busy) return;
            const nextVal = String($inp.val() || '').trim();
            if (!nextVal || nextVal === currentTheme) {
                closeDialog();
                return;
            }
            busy = true;
            const $btn = $modalMask.find('#bgm-rename-confirm');
            $btn.prop('disabled', true).text('改名中...');
            try {
                const res = await renameNativeStThemeAndMigrate(currentTheme, nextVal);
                currentTheme = res.newName;
                closeDialog();
                await activateTab(activeTabName);
                const extras = [];
                if (res.movedPresets > 0) extras.push(`${res.movedPresets}个预设`);
                if (res.movedFonts > 0) extras.push(`${res.movedFonts}项字体绑定`);
                if (res.movedTemplates > 0) extras.push(`${res.movedTemplates}条模板绑定`);
                const suffix = extras.length > 0 ? `（已同步迁移 ${extras.join('、')}）` : '';
                const roNote = res.deletedOldFile ? '' : '（原内置只读美化已保留副本）';
                notify('success', `已重命名为「${res.newName}」${suffix}${roNote}`);
            } catch (err) {
                busy = false;
                $btn.prop('disabled', false).text('确认改名');
                notify('error', (err && err.message) || '美化重命名失败');
            }
        };

        $modalMask.find('#bgm-rename-confirm').on('click', submitRename);
        $inp.on('keydown', function (ev) {
            if (ev.key === 'Enter') {
                ev.preventDefault();
                submitRename();
            } else if (ev.key === 'Escape') {
                ev.preventDefault();
                closeDialog();
            }
        });

        $modalMask.find('#bgm-btn-do-inherit').on('click', async function () {
            if (busy) return;
            const oldSelName = String($modalMask.find('#bgm-inherit-old-theme').val() || '').trim();
            if (!oldSelName || oldSelName === currentTheme) return;
            busy = true;
            const $btn = $(this);
            $btn.prop('disabled', true).text('迁入中...');
            try {
                const res = await migratePluginThemeAssociations(oldSelName, currentTheme);
                bgmRuntime.workingState = await loadSavedActiveStateForTheme(currentTheme);
                applyWorkingStateStylesSync();
                notifyThemeChangeNow('theme-migrated', true);
                closeDialog();
                await activateTab(activeTabName);
                const parts = [];
                if (res.movedPresets > 0) parts.push(`${res.movedPresets}个预设`);
                if (res.movedFonts > 0) parts.push(`${res.movedFonts}项字体绑定`);
                if (res.movedTemplates > 0) parts.push(`${res.movedTemplates}条模板绑定`);
                notify('success', `已将「${oldSelName}」的关联迁入「${currentTheme}」${parts.length ? `（${parts.join('、')}）` : ''}`);
            } catch (err) {
                busy = false;
                $btn.prop('disabled', false).text('迁入');
                notify('error', (err && err.message) || '关联迁入失败');
            }
        });
    });

    bgmRuntime.activePopupRefreshCallback = async (nextThemeName) => {
        currentTheme = nextThemeName;
        await activateTab(activeTabName);
    };
    bgmRuntime.activePopupBgSyncCallback = async () => {
        refreshSubtitle();
        if (activeTabName === 'presets') {
            await renderPresets();
        }
    };

    await activateTab(initialTab);
}
