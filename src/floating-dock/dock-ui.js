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

// 动态生成柔顺余弦钟形贴边曲面：
// - 收起态（isBellOnly=true）：上下两段余弦 S 曲线在顶点直接衔接，零平直硬边，还原原版柔美贴边水滴弧
// - 展开态（isBellOnly=false）：保留同等长尾柔顺上下收口，中段平滑延展容纳多图标
function buildSlimeSvgHtml(width, height, capHeight, isBellOnly = false) {
    const w = Math.max(22, Math.round(width));
    const h = Math.max(68, Math.round(height));
    const edgeX = 1;

    if (isBellOnly) {
        const c = h / 2;
        const y1 = (c * 0.46).toFixed(1);
        const y2 = (c * 0.48).toFixed(1);
        const cStr = c.toFixed(1);
        const y3 = (h - c * 0.48).toFixed(1);
        const y4 = (h - c * 0.46).toFixed(1);

        const fillPath = `M ${w} 0 C ${w} ${y1}, ${edgeX} ${y2}, ${edgeX} ${cStr} C ${edgeX} ${y3}, ${w} ${y4}, ${w} ${h} Z`;
        const strokePath = `M ${w} 0.5 C ${w} ${y1}, ${edgeX} ${y2}, ${edgeX} ${cStr} C ${edgeX} ${y3}, ${w} ${y4}, ${w} ${(h - 0.5).toFixed(1)}`;
        return `
            <svg class="stbc-slime-bg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
                <path class="stbc-slime-fill" d="${fillPath}" />
                <path class="stbc-slime-stroke" d="${strokePath}" />
            </svg>
        `;
    }

    const c = Math.min(capHeight, h / 2);
    const y1 = (c * 0.46).toFixed(1);
    const y2 = (c * 0.48).toFixed(1);
    const cStr = c.toFixed(1);
    const midEnd = (h - c).toFixed(1);
    const y3 = (h - c * 0.48).toFixed(1);
    const y4 = (h - c * 0.46).toFixed(1);

    const fillPath = `M ${w} 0 C ${w} ${y1}, ${edgeX} ${y2}, ${edgeX} ${cStr} L ${edgeX} ${midEnd} C ${edgeX} ${y3}, ${w} ${y4}, ${w} ${h} Z`;
    const strokePath = `M ${w} 0.5 C ${w} ${y1}, ${edgeX} ${y2}, ${edgeX} ${cStr} L ${edgeX} ${midEnd} C ${edgeX} ${y3}, ${w} ${y4}, ${w} ${(h - 0.5).toFixed(1)}`;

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
    const edgePadding = clamp(profile.edgePadding ?? 5, 0, 14);
    const gap = clamp(profile.itemGap ?? 8, 2, 24);
    const bgOpacity = clamp(profile.bgOpacity ?? 0.24, 0, 1);
    const borderOpacity = clamp(profile.borderOpacity ?? 0.28, 0, 1);

    // 图标紧贴屏幕边缘（远离正文首尾字），外侧保留柔顺轻透余弦弧线缓冲
    const edgeInset = clamp(Math.round(edgePadding * 0.35), 0, 5);
    const outerCushion = clamp(Math.round(edgePadding * 0.85) + 5, 4, 16);
    const btnSize = clamp(iconSize + 4, iconSize + 2, 38);
    const w = clamp(edgeInset + btnSize + outerCushion, 22, 62);
    const capH = clamp(Math.round(w * 1.35), 34, 56);

    dock.style.setProperty('--stbc-dock-icon-size', `${iconSize}px`);
    dock.style.setProperty('--stbc-dock-bg-opacity', String(bgOpacity));
    dock.style.setProperty('--stbc-dock-border-opacity', String(borderOpacity));
    dock.style.setProperty('--stbc-dock-edge-inset', `${edgeInset}px`);
    dock.style.setProperty('--stbc-dock-btn-size', `${btnSize}px`);
    dock.style.opacity = String(clamp(profile.opacity ?? 0.94, 0.15, 1));
    dock.classList.remove('is-side-left', 'is-side-right', 'is-collapsed', 'is-expanded');
    dock.classList.add(profile.side === 'left' ? 'is-side-left' : 'is-side-right');
    dock.classList.add(isExpanded ? 'is-expanded' : 'is-collapsed');

    const winH = stWin.innerHeight || 800;
    const maxDockH = Math.max(120, winH - 28);

    let dockHeight = 0;
    let innerHtml = '';

    if (!isExpanded) {
        // 收起态：原版同款 3.5:1 修长纯余弦单钟形水滴弧（无平直段、无杂点），轻点展开一排
        dockHeight = clamp(Math.round(Math.max(w * 3.5, btnSize + 78)), 102, 164);
        const titleTxt = entries.length > 0
            ? `展开悬浮收纳栏（${entries.length} 个，长按进入管理）`
            : '展开悬浮收纳栏（点此或长按添加悬浮球）';
        innerHtml = `
            <div class="stbc-dock-inner">
                <button type="button" class="stbc-dock-btn stbc-dock-btn-expand" data-dock-action="expand"
                    title="${escapeHtml(titleTxt)}" aria-label="${escapeHtml(titleTxt)}"
                    style="width:${btnSize}px;height:${btnSize}px;">
                    <span class="stbc-dock-icon-wrap">${getVectorIconSvg(cfg.collapsedIconKey || 'palette')}</span>
                </button>
            </div>
        `;
    } else {
        // 展开态 / 常驻展开态：长尾柔顺上下弧口 + 贴边轻透排布，不侵入正文
        const showManageBtn = cfg.showManageBtnInDock !== false || entries.length === 0;
        const showCollapseBtn = isCollapsible;

        const footerButtons = [];
        if (showManageBtn) {
            footerButtons.push(`
                <button type="button" class="stbc-dock-btn stbc-dock-btn-manage" data-dock-action="manage"
                    title="管理悬浮窗收纳" aria-label="管理悬浮窗收纳"
                    style="width:${btnSize}px;height:${btnSize}px;">
                    <span class="stbc-dock-icon-wrap">${MANAGE_GEAR_SVG}</span>
                </button>
            `);
        }
        if (showCollapseBtn) {
            footerButtons.push(`
                <button type="button" class="stbc-dock-btn stbc-dock-btn-collapse" data-dock-action="collapse"
                    title="收起悬浮收纳栏" aria-label="收起悬浮收纳栏"
                    style="width:${btnSize}px;height:${btnSize}px;">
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
                    style="width:${btnSize}px;height:${btnSize}px;">
                    ${entry.iconHtml}
                </button>
            `;
        }).join('');

        const hasDivider = entries.length > 0 && footerButtons.length > 0;
        const footerGap = Math.max(4, Math.round(gap * 0.85));
        const dividerMarginY = Math.max(4, Math.round(gap * 0.55 + 2));
        const dividerHeight = hasDivider ? (dividerMarginY * 2 + 1) : 0;
        const itemsHeight = entries.length > 0
            ? entries.length * btnSize + Math.max(0, entries.length - 1) * gap
            : 0;
        const footerHeight = footerButtons.length > 0
            ? footerButtons.length * btnSize + Math.max(0, footerButtons.length - 1) * footerGap
            : 0;
        const padY = Math.max(16, Math.round(capH * 0.72));

        const rawHeight = padY * 2 + itemsHeight + dividerHeight + footerHeight;
        dockHeight = clamp(Math.max(Math.round(capH * 2.2), rawHeight), 84, maxDockH);
        const scrollMaxH = Math.max(btnSize, dockHeight - padY * 2 - dividerHeight - footerHeight);

        innerHtml = `
            <div class="stbc-dock-inner" style="padding-top:${padY}px;padding-bottom:${padY}px;">
                ${entries.length > 0 ? `
                    <div class="stbc-dock-scroll" style="gap:${gap}px;max-height:${scrollMaxH}px;">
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

    dock.innerHTML = buildSlimeSvgHtml(w, dockHeight, capH, !isExpanded) + innerHtml;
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
