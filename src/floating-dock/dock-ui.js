// 悬浮窗收纳边栏 - 单隆起动态增高史莱姆贴边 UI 与拖拽/折叠交互
import { getStDoc, getStWin, notify } from '../shared/env.js';
import { openLastOrDefaultToolboxModule } from '../shared/toolbox.js';
import { escapeHtml } from '../shared/utils.js';
import {
    COLLAPSE_CHEVRON_SVG,
    getVectorIconSvg,
    MANAGE_GEAR_SVG,
    renderItemIconHtml,
} from './icons.js';
import { findTargetElement, triggerDockedItem } from './scanner.js';
import {
    detectDockProfileKey,
    dockRuntime,
    getDockProfile,
    saveDockProfileConfig,
} from './storage.js';

export const FLOAT_DOCK_ID = 'stbc-float-dock';

let openManagerCallback = null;

export function setOpenManagerCallback(fn) {
    openManagerCallback = typeof fn === 'function' ? fn : null;
}

function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
}

// 使用 Hermite 三次贝塞尔样条拟合 G² 连续过渡弧（首尾曲率近零）：
// - 彻底消除从屏幕边缘出来时的陡峭折角，也消除外缘转角处“撅起来”的硬拐点
function appendSmoothCapSpline(w, edgeX, yStart, yEnd, invert, quinticWeight) {
    const dx = w - edgeX;
    const span = yEnd - yStart;
    const cosineWeight = 1 - quinticWeight;
    const ease = (u) => {
        const q = u * u * u * (10 + u * (-15 + 6 * u));
        const c = 0.5 * (1 - Math.cos(Math.PI * u));
        return quinticWeight * q + cosineWeight * c;
    };
    const dEase = (u) => {
        const dq = 30 * u * u * (1 - u) * (1 - u);
        const dc = 0.5 * Math.PI * Math.sin(Math.PI * u);
        return quinticWeight * dq + cosineWeight * dc;
    };

    const steps = 4;
    let seg = '';
    for (let i = 0; i < steps; i++) {
        const u0 = i / steps;
        const u1 = (i + 1) / steps;
        const du = u1 - u0;
        const s0 = invert ? 1 - ease(u0) : ease(u0);
        const s1 = invert ? 1 - ease(u1) : ease(u1);
        const ds0 = invert ? -dEase(u0) : dEase(u0);
        const ds1 = invert ? -dEase(u1) : dEase(u1);
        const x0 = w - dx * s0;
        const y0 = yStart + span * u0;
        const x1 = w - dx * s1;
        const y1 = yStart + span * u1;
        const cx1 = x0 - (dx * ds0 * du) / 3;
        const cy1 = y0 + (span * du) / 3;
        const cx2 = x1 + (dx * ds1 * du) / 3;
        const cy2 = y1 - (span * du) / 3;
        seg += ` C ${cx1.toFixed(2)} ${cy1.toFixed(2)}, ${cx2.toFixed(2)} ${cy2.toFixed(2)}, ${x1.toFixed(2)} ${y1.toFixed(2)}`;
    }
    return seg;
}

// 动态生成极致柔和的贴边水滴弧线：
// - 收起态（isBellOnly=true）：完整连续单钟形柔弧，零平直段，饱满圆润
// - 展开态（isBellOnly=false）：长尾 G² 柔和收口自然汇入极窄外边线，零陡坡零撅角
function buildSlimeSvgHtml(width, height, capHeight, isBellOnly = false) {
    const w = Math.max(20, Math.round(width));
    const h = Math.max(76, Math.round(height));
    const edgeX = 0.75;

    if (isBellOnly) {
        const midY = h / 2;
        const topSeg = appendSmoothCapSpline(w, edgeX, 0, midY, false, 0.28);
        const botSeg = appendSmoothCapSpline(w, edgeX, midY, h, true, 0.28);
        const fillPath = `M ${w} 0${topSeg}${botSeg} Z`;
        const strokeTop = appendSmoothCapSpline(w, edgeX, 0.5, midY, false, 0.28);
        const strokeBot = appendSmoothCapSpline(w, edgeX, midY, h - 0.5, true, 0.28);
        const strokePath = `M ${w} 0.5${strokeTop}${strokeBot}`;
        return `
            <svg class="stbc-slime-bg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
                <path class="stbc-slime-fill" d="${fillPath}" />
                <path class="stbc-slime-stroke" d="${strokePath}" />
            </svg>
        `;
    }

    const c = Math.min(capHeight, h / 2);
    const midEnd = h - c;
    const topSeg = appendSmoothCapSpline(w, edgeX, 0, c, false, 1);
    const botSeg = appendSmoothCapSpline(w, edgeX, midEnd, h, true, 1);
    const fillPath = `M ${w} 0${topSeg} L ${edgeX} ${midEnd.toFixed(2)}${botSeg} Z`;

    const strokeTop = appendSmoothCapSpline(w, edgeX, 0.5, c, false, 1);
    const strokeBot = appendSmoothCapSpline(w, edgeX, midEnd, h - 0.5, true, 1);
    const strokePath = `M ${w} 0.5${strokeTop} L ${edgeX} ${midEnd.toFixed(2)}${strokeBot}`;

    return `
        <svg class="stbc-slime-bg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
            <path class="stbc-slime-fill" d="${fillPath}" />
            <path class="stbc-slime-stroke" d="${strokePath}" />
        </svg>
    `;
}

function collectVisibleDockEntries(cfg) {
    const entries = [];
    if (cfg.includeToolboxEntry) {
        entries.push({
            kind: 'toolbox',
            uid: '__stbc_toolbox__',
            name: '美化工具箱',
            online: true,
            iconHtml: `<span class="stbc-dock-icon-wrap">${getVectorIconSvg('sparkles')}</span>`,
        });
    }

    const enabledItems = (cfg.items || []).filter((it) => it.enabled !== false);
    enabledItems.forEach((item) => {
        const liveEl = dockRuntime.capturedElements.get(item.uid) || findTargetElement(item);
        entries.push({
            kind: 'item',
            uid: item.uid,
            item,
            name: item.name || '悬浮插件',
            online: !!liveEl,
            iconHtml: renderItemIconHtml(item, liveEl),
        });
    });

    return entries;
}

export function renderFloatingDock() {
    const stDoc = getStDoc();
    const stWin = getStWin();
    if (!stDoc.body) return;

    const cfg = dockRuntime.config;
    const activeProfileKey = detectDockProfileKey();
    dockRuntime.lastProfileKey = activeProfileKey;
    const profile = getDockProfile(cfg, activeProfileKey);

    let dock = stDoc.getElementById(FLOAT_DOCK_ID);
    if (!dock) {
        dock = stDoc.createElement('div');
        dock.id = FLOAT_DOCK_ID;
        dock.setAttribute('role', 'region');
        dock.setAttribute('aria-label', '悬浮窗收纳边栏');
        stDoc.body.appendChild(dock);
        bindDockDragEvents(dock);
    }

    const isCollapsible = profile.mode === 'collapsible';
    const isExpanded = !isCollapsible || !!profile.expanded;
    const entries = collectVisibleDockEntries(cfg);

    const iconSize = clamp(profile.iconSize ?? 16, 12, 32);
    const edgePadding = clamp(profile.edgePadding ?? 3, 0, 14);
    const gap = clamp(profile.itemGap ?? 8, 2, 24);
    const bgOpacity = clamp(profile.bgOpacity ?? 0.06, 0, 1);
    const borderOpacity = clamp(profile.borderOpacity ?? 0.22, 0, 1);

    // 紧贴原版极窄占地：图标轻靠屏幕边缘，外边线紧抱图标仅留微距；同时按钮触控区占满 100% 宽度直抵外边线，绝不浪费一像素空间
    const edgeInset = clamp(Math.round(edgePadding * 0.25) + 1, 1, 4);
    const outerGap = clamp(Math.round(edgePadding * 0.55) + 2, 2, 10);
    const btnH = clamp(Math.max(iconSize + 10, 26), iconSize + 6, 40);
    const w = clamp(edgeInset + iconSize + outerGap, 19, 48);
    const capH = clamp(Math.round(w * 2.15), 44, 68);

    dock.style.setProperty('--stbc-dock-icon-size', `${iconSize}px`);
    dock.style.setProperty('--stbc-dock-bg-opacity', String(bgOpacity));
    dock.style.setProperty('--stbc-dock-border-opacity', String(borderOpacity));
    dock.style.setProperty('--stbc-dock-edge-inset', `${edgeInset}px`);
    dock.style.setProperty('--stbc-dock-btn-size', `${w}px`);
    dock.style.opacity = String(clamp(profile.opacity ?? 0.94, 0.15, 1));
    dock.classList.remove('is-side-left', 'is-side-right', 'is-collapsed', 'is-expanded');
    dock.classList.add(profile.side === 'left' ? 'is-side-left' : 'is-side-right');
    dock.classList.add(isExpanded ? 'is-expanded' : 'is-collapsed');

    const winH = stWin.innerHeight || 800;
    const maxDockH = Math.max(120, winH - 28);

    let dockHeight = 0;
    let innerHtml = '';

    if (!isExpanded) {
        // 收起态：原版同款修长柔顺单钟形水滴弧，触控区横向铺满直抵边线、纵向覆盖中部弧区，一触即开
        dockHeight = clamp(Math.round(Math.max(w * 3.8, btnH + 72)), 94, 148);
        const expandHitH = clamp(Math.round(dockHeight * 0.58), btnH + 10, dockHeight - 20);
        const titleTxt = entries.length > 0
            ? `展开悬浮收纳栏（${entries.length} 个，长按进入管理）`
            : '展开悬浮收纳栏（点此或长按添加悬浮球）';
        innerHtml = `
            <div class="stbc-dock-inner">
                <button type="button" class="stbc-dock-btn stbc-dock-btn-expand" data-dock-action="expand"
                    title="${escapeHtml(titleTxt)}" aria-label="${escapeHtml(titleTxt)}"
                    style="width:100%;height:${expandHitH}px;">
                    <span class="stbc-dock-icon-wrap">${getVectorIconSvg(cfg.collapsedIconKey || 'palette')}</span>
                </button>
            </div>
        `;
    } else {
        // 展开态 / 常驻展开态：长尾 G² 柔弧 + 极窄贴边排布，按钮触控区 100% 铺满直抵外边线
        const showManageBtn = cfg.showManageBtnInDock !== false || entries.length === 0;
        const showCollapseBtn = isCollapsible;

        const footerButtons = [];
        if (showManageBtn) {
            footerButtons.push(`
                <button type="button" class="stbc-dock-btn stbc-dock-btn-manage" data-dock-action="manage"
                    title="管理悬浮窗收纳" aria-label="管理悬浮窗收纳"
                    style="width:100%;height:${btnH}px;">
                    <span class="stbc-dock-icon-wrap">${MANAGE_GEAR_SVG}</span>
                </button>
            `);
        }
        if (showCollapseBtn) {
            footerButtons.push(`
                <button type="button" class="stbc-dock-btn stbc-dock-btn-collapse" data-dock-action="collapse"
                    title="收起悬浮收纳栏" aria-label="收起悬浮收纳栏"
                    style="width:100%;height:${btnH}px;">
                    <span class="stbc-dock-icon-wrap">${COLLAPSE_CHEVRON_SVG}</span>
                </button>
            `);
        }

        const itemButtonsHtml = entries.map((entry) => {
            const offlineCls = entry.online ? '' : ' is-offline';
            const tip = entry.online ? entry.name : `${entry.name}（未在当前页面检测到）`;
            return `
                <button type="button" class="stbc-dock-btn${offlineCls}" data-dock-kind="${entry.kind}" data-dock-uid="${escapeHtml(entry.uid)}"
                    title="${escapeHtml(tip)}" aria-label="${escapeHtml(tip)}"
                    style="width:100%;height:${btnH}px;">
                    ${entry.iconHtml}
                </button>
            `;
        }).join('');

        const hasDivider = entries.length > 0 && footerButtons.length > 0;
        const footerGap = Math.max(2, Math.round(gap * 0.75));
        const dividerMarginY = Math.max(3, Math.round(gap * 0.45 + 2));
        const dividerHeight = hasDivider ? (dividerMarginY * 2 + 1) : 0;
        const itemRowGap = Math.max(0, gap - 4);
        const itemsHeight = entries.length > 0
            ? entries.length * btnH + Math.max(0, entries.length - 1) * itemRowGap
            : 0;
        const footerHeight = footerButtons.length > 0
            ? footerButtons.length * btnH + Math.max(0, footerButtons.length - 1) * footerGap
            : 0;
        const padY = Math.max(20, Math.round(capH * 0.74));

        const rawHeight = padY * 2 + itemsHeight + dividerHeight + footerHeight;
        dockHeight = clamp(Math.max(Math.round(capH * 2.15), rawHeight), 96, maxDockH);
        const scrollMaxH = Math.max(btnH, dockHeight - padY * 2 - dividerHeight - footerHeight);

        innerHtml = `
            <div class="stbc-dock-inner" style="padding-top:${padY}px;padding-bottom:${padY}px;">
                ${entries.length > 0 ? `
                    <div class="stbc-dock-scroll" style="gap:${itemRowGap}px;max-height:${scrollMaxH}px;">
                        ${itemButtonsHtml}
                    </div>
                ` : ''}
                ${hasDivider ? `<div class="stbc-dock-divider" style="margin:${dividerMarginY}px 0;" aria-hidden="true"></div>` : ''}
                ${footerButtons.length > 0 ? `
                    <div class="stbc-dock-footer" style="gap:${footerGap}px;">
                        ${footerButtons.join('')}
                    </div>
                ` : ''}
            </div>
        `;
    }

    dock.style.width = `${w}px`;
    dock.style.height = `${dockHeight}px`;

    const maxBottom = Math.max(8, winH - dockHeight - 8);
    const clampedBottom = clamp(Number(profile.bottom ?? 120), 8, maxBottom);
    dock.style.bottom = `${clampedBottom}px`;
    if (profile.side === 'left') {
        dock.style.left = '0px';
        dock.style.right = 'auto';
    } else {
        dock.style.right = '0px';
        dock.style.left = 'auto';
    }

    const nextHtml = buildSlimeSvgHtml(w, dockHeight, capH, !isExpanded) + innerHtml;
    if (dock.__stbcLastHtml !== nextHtml) {
        dock.innerHTML = nextHtml;
        dock.__stbcLastHtml = nextHtml;
    }
    dock.__stbcLastMetrics = {
        dockHeight,
        maxDockH,
        rawBottom: Number(profile.bottom ?? 120),
    };
}

function bindDockDragEvents(dock) {
    const stWin = getStWin();

    let dragging = false;
    let moved = false;
    let capturedPointer = false;
    let activePointerId = null;
    let suppressNextClick = false;
    let longPressTimer = null;
    let longPressTriggered = false;
    let lastTapBtn = null;
    let lastTapBtnTimer = null;
    let startX = 0;
    let startY = 0;
    let startLeft = 0;
    let startBottom = 120;
    let dockW = 36;
    let dockH = 88;

    const clearLongPress = () => {
        if (longPressTimer) {
            clearTimeout(longPressTimer);
            longPressTimer = null;
        }
    };

    const detachWinDragListeners = () => {
        stWin.removeEventListener('pointermove', onPointerMove, true);
        stWin.removeEventListener('pointerup', finishDrag, true);
        stWin.removeEventListener('pointercancel', finishDrag, true);
    };

    const onPointerDown = (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        // 若展开后图标数量超出屏幕需要内部滑动，不劫持滑动区的纵向手势
        const scrollWrap = e.target && e.target.closest ? e.target.closest('.stbc-dock-scroll') : null;
        if (scrollWrap && scrollWrap.scrollHeight > scrollWrap.clientHeight + 2) return;

        dragging = true;
        moved = false;
        capturedPointer = false;
        activePointerId = e.pointerId;
        longPressTriggered = false;
        lastTapBtn = e.target && e.target.closest ? e.target.closest('.stbc-dock-btn') : null;
        clearTimeout(lastTapBtnTimer);

        startX = e.clientX;
        startY = e.clientY;
        const rect = dock.getBoundingClientRect();
        startLeft = rect.left;
        startBottom = (stWin.innerHeight || 800) - rect.bottom;
        dockW = rect.width || getDockProfile().dockWidth || 36;
        dockH = rect.height || 88;

        // 收起态单图标长按 560ms 快速打开收纳管理弹窗
        clearLongPress();
        if (dock.classList.contains('is-collapsed')) {
            longPressTimer = setTimeout(() => {
                if (dragging && !moved) {
                    longPressTriggered = true;
                    suppressNextClick = true;
                    dragging = false;
                    detachWinDragListeners();
                    setTimeout(() => { suppressNextClick = false; }, 350);
                    if (openManagerCallback) openManagerCallback();
                }
            }, 560);
        }

        // 绝不在 pointerdown 时提前 setPointerCapture（否则浏览器会把 click 的 e.target 重定向到外层 dock，导致内部按钮点击全部失效）
        stWin.addEventListener('pointermove', onPointerMove, true);
        stWin.addEventListener('pointerup', finishDrag, true);
        stWin.addEventListener('pointercancel', finishDrag, true);
    };

    const onPointerMove = (e) => {
        if (!dragging) return;
        if (activePointerId !== null && e.pointerId !== activePointerId) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (!moved && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
            moved = true;
            lastTapBtn = null;
            clearLongPress();
            dock.classList.add('is-dragging');
            if (!capturedPointer) {
                try {
                    dock.setPointerCapture?.(e.pointerId);
                    capturedPointer = true;
                } catch (err) {}
            }
        }
        if (!moved) return;

        e.stopPropagation();
        const winW = stWin.innerWidth || 1200;
        const winH = stWin.innerHeight || 800;
        const nextLeft = clamp(startLeft + dx, 4, Math.max(4, winW - dockW - 4));
        const nextBottom = clamp(startBottom - dy, 8, Math.max(8, winH - dockH - 8));
        dock.style.left = `${nextLeft}px`;
        dock.style.right = 'auto';
        dock.style.bottom = `${nextBottom}px`;
    };

    const finishDrag = (e) => {
        clearLongPress();
        if (!dragging) return;
        if (activePointerId !== null && e.pointerId !== activePointerId) return;
        dragging = false;
        activePointerId = null;
        detachWinDragListeners();
        dock.classList.remove('is-dragging');
        if (capturedPointer) {
            try { dock.releasePointerCapture?.(e.pointerId); } catch (err) {}
            capturedPointer = false;
        }

        if (moved) {
            suppressNextClick = true;
            lastTapBtn = null;
            setTimeout(() => { suppressNextClick = false; }, 320);

            const rect = dock.getBoundingClientRect();
            const winW = stWin.innerWidth || 1200;
            const winH = stWin.innerHeight || 800;
            const centerX = rect.left + rect.width / 2;
            const side = centerX < winW / 2 ? 'left' : 'right';
            const nextBottom = clamp(Math.round(winH - rect.bottom), 8, Math.max(8, winH - rect.height - 8));
            saveDockProfileConfig({ side, bottom: nextBottom });
            renderFloatingDock();
        } else if (lastTapBtn) {
            lastTapBtnTimer = setTimeout(() => { lastTapBtn = null; }, 400);
        }
    };

    dock.addEventListener('pointerdown', onPointerDown);
    dock.addEventListener('contextmenu', (e) => {
        if (dock.classList.contains('is-collapsed')) {
            e.preventDefault();
        }
    });

    dock.addEventListener('click', (e) => {
        if (suppressNextClick || longPressTriggered) {
            e.preventDefault();
            e.stopPropagation();
            suppressNextClick = false;
            longPressTriggered = false;
            lastTapBtn = null;
            return;
        }

        const btn = (e.target && e.target.closest ? e.target.closest('.stbc-dock-btn') : null) || lastTapBtn;
        lastTapBtn = null;
        if (!btn) return;
        e.preventDefault();
        e.stopPropagation();

        const action = btn.getAttribute('data-dock-action');
        if (action === 'expand') {
            saveDockProfileConfig({ expanded: true });
            renderFloatingDock();
            return;
        }
        if (action === 'collapse') {
            saveDockProfileConfig({ expanded: false });
            renderFloatingDock();
            return;
        }
        if (action === 'manage') {
            if (openManagerCallback) openManagerCallback();
            return;
        }

        const activeProfile = getDockProfile();
        const kind = btn.getAttribute('data-dock-kind');
        const uid = btn.getAttribute('data-dock-uid');
        if (kind === 'toolbox') {
            openLastOrDefaultToolboxModule();
            if (activeProfile.mode === 'collapsible' && activeProfile.autoCollapseAfterClick) {
                saveDockProfileConfig({ expanded: false });
                renderFloatingDock();
            }
            return;
        }

        if (kind === 'item' && uid) {
            const item = (dockRuntime.config.items || []).find((it) => it.uid === uid);
            if (!item) return;
            const ok = triggerDockedItem(item);
            if (!ok) {
                notify('warning', `未在当前页面找到「${item.name}」的原悬浮球，请确认对应插件已启用`);
            } else if (activeProfile.mode === 'collapsible' && activeProfile.autoCollapseAfterClick) {
                saveDockProfileConfig({ expanded: false });
                renderFloatingDock();
            }
        }
    });
}

export function removeFloatingDockElement() {
    const stDoc = getStDoc();
    try {
        const el = stDoc.getElementById(FLOAT_DOCK_ID);
        if (el && el.parentNode) el.parentNode.removeChild(el);
    } catch (e) {}
}
