// 悬浮窗收纳边栏 - 第三方悬浮球智能识别、无损原位隐身与点击事件转发
import { getStDoc, getStWin } from '../shared/env.js';
import { extractSuitableIconFromElement, guessVectorIconKey } from './icons.js';
import { dockRuntime, normalizeDockItem } from './storage.js';

export const DOCK_HIDDEN_CLASS = 'stbc-dock-hidden-origin';
export const DOCK_CAPTURED_ATTR = 'data-stbc-dock-captured';

// 严格排除酒馆原生核心 UI 与本收纳模块自身元素，防止误抓
const EXCLUDED_EXACT_IDS = new Set([
    'stbc-float-dock',
    'stbc-dock-manager-overlay',
    'stbc-dock-picker-banner',
    'stbc-dock-picker-highlight',
    'top-bar',
    'top-settings-holder',
    'sheld',
    'chat',
    'form_sheld',
    'send_form',
    'nonQRFormItems',
    'left-nav-panel',
    'right-nav-panel',
    'extensionsMenu',
    'options',
    'toast-container',
    'bg1',
    'bg_custom',
    'shadow_popup',
    'dialogue_popup',
    'movingDivs',
    'world_popup',
    'character_popup',
    'Gallery',
    'vce-panel',
    'bgm-popup-overlay',
    'fm-pro-modal-overlay',
    'ctm-modal-overlay',
]);

const EXCLUDED_SELECTOR = [
    '#stbc-float-dock',
    '#stbc-dock-manager-overlay',
    '#stbc-dock-picker-banner',
    '#stbc-dock-picker-highlight',
    '#top-bar',
    '#top-settings-holder',
    '#form_sheld',
    '#send_form',
    '#extensionsMenu',
    '#options',
    '#toast-container',
    '#shadow_popup',
    '#dialogue_popup',
    '.popup',
    '.drawer-content',
    '.select2-container',
    '.tippy-box',
].join(', ');

const DYNAMIC_CLASS_RE = /^(is-|active|open|opened|closed|show|shown|hide|hidden|visible|hover|focus|focused|dragging|docked|collapsed|expanded|selected|disabled|animating|stbc-dock-)/i;

export function isExcludedElement(el) {
    if (!el || el.nodeType !== 1) return true;
    const tag = el.tagName.toLowerCase();
    if (tag === 'html' || tag === 'body' || tag === 'head' || tag === 'script' || tag === 'style' || tag === 'link') {
        return true;
    }
    if (el.id && EXCLUDED_EXACT_IDS.has(el.id)) return true;
    try {
        if (el.closest(EXCLUDED_SELECTOR)) return true;
    } catch (e) {}
    return false;
}

function escapeCssIdent(str) {
    const stWin = getStWin();
    if (stWin.CSS && typeof stWin.CSS.escape === 'function') {
        return stWin.CSS.escape(str);
    }
    return String(str).replace(/([^\w-])/g, '\\$1');
}

export function getStableClasses(el) {
    if (!el || !el.classList) return [];
    return Array.from(el.classList)
        .filter((c) => c && c.length <= 48 && !DYNAMIC_CLASS_RE.test(c))
        .slice(0, 6);
}

export function buildStableSelector(el) {
    const stDoc = getStDoc();
    if (!el || el.nodeType !== 1) return '';

    if (el.id && !EXCLUDED_EXACT_IDS.has(el.id)) {
        const idSel = `#${escapeCssIdent(el.id)}`;
        try {
            if (stDoc.querySelectorAll(idSel).length === 1) return idSel;
        } catch (e) {}
    }

    const tag = el.tagName.toLowerCase();
    const stableClasses = getStableClasses(el);
    if (stableClasses.length > 0) {
        const clsSel = `${tag}.${stableClasses.slice(0, 3).map(escapeCssIdent).join('.')}`;
        try {
            if (stDoc.querySelectorAll(clsSel).length === 1) return clsSel;
        } catch (e) {}
    }

    // 尝试特征 data-* 属性
    try {
        const attrs = Array.from(el.attributes || []);
        for (let i = 0; i < attrs.length; i++) {
            const a = attrs[i];
            if (!a || !a.name || !a.value) continue;
            if (/^data-(?!stbc-dock)/.test(a.name) && a.value.length <= 40) {
                const attrSel = `${tag}[${a.name}="${a.value.replace(/"/g, '\\"')}"]`;
                if (stDoc.querySelectorAll(attrSel).length === 1) return attrSel;
            }
        }
    } catch (e) {}

    // 兜底：结合父级与 nth-of-type
    const parts = [];
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && cur !== stDoc.body && depth < 4) {
        if (cur.id && !EXCLUDED_EXACT_IDS.has(cur.id)) {
            parts.unshift(`#${escapeCssIdent(cur.id)}`);
            break;
        }
        const curTag = cur.tagName.toLowerCase();
        const curCls = getStableClasses(cur).slice(0, 2);
        let seg = curCls.length > 0 ? `${curTag}.${curCls.map(escapeCssIdent).join('.')}` : curTag;
        if (cur.parentElement) {
            const sameSibs = Array.from(cur.parentElement.children).filter((s) => s.tagName === cur.tagName);
            if (sameSibs.length > 1) {
                const idx = sameSibs.indexOf(cur) + 1;
                seg += `:nth-of-type(${idx})`;
            }
        }
        parts.unshift(seg);
        cur = cur.parentElement;
        depth++;
    }
    return parts.join(' > ');
}

export function deriveFriendlyName(el) {
    if (!el || el.nodeType !== 1) return '悬浮插件';
    const rawCandidates = [
        el.getAttribute('aria-label'),
        el.getAttribute('title'),
        el.getAttribute('data-tooltip'),
        el.getAttribute('data-title'),
        el.getAttribute('data-name'),
    ];
    for (let i = 0; i < rawCandidates.length; i++) {
        const val = String(rawCandidates[i] || '').trim();
        if (val && val.length <= 28) {
            return val.replace(/^(打开|显示|展开|切换|隐藏)\s*/, '').trim() || val;
        }
    }

    const txt = String(el.textContent || '').replace(/\s+/g, ' ').trim();
    if (txt && txt.length >= 1 && txt.length <= 16) {
        return txt;
    }

    const rawId = String(el.id || '').trim();
    if (rawId) {
        const cleanId = rawId
            .replace(/[-_]*(fab|btn|button|ball|float|floating|toggle|trigger|dock|min)[-_]*/gi, ' ')
            .replace(/[-_]+/g, ' ')
            .trim();
        if (cleanId) return cleanId.slice(0, 20);
        return rawId.slice(0, 20);
    }

    const cls = getStableClasses(el)[0];
    if (cls) return cls.slice(0, 20);
    return '悬浮插件';
}

// 向上提升到最外层的 position: fixed 悬浮按钮容器（避免拾取到按钮内部的 svg/span）
export function resolveOutermostFloatingHost(el) {
    const stWin = getStWin();
    const stDoc = getStDoc();
    if (!el || el.nodeType !== 1) return null;

    let cur = el;
    let best = null;
    const winW = stWin.innerWidth || 1200;
    const winH = stWin.innerHeight || 800;

    while (cur && cur.nodeType === 1 && cur !== stDoc.body && cur !== stDoc.documentElement) {
        if (isExcludedElement(cur)) return null;
        try {
            const cs = stWin.getComputedStyle(cur);
            if (cs.position === 'fixed') {
                const rect = cur.getBoundingClientRect();
                if (rect.width >= 14 && rect.height >= 14 && rect.width <= Math.min(260, winW * 0.45) && rect.height <= Math.min(260, winH * 0.45)) {
                    best = cur;
                }
            }
        } catch (e) {}
        cur = cur.parentElement;
    }

    if (best) return best;

    // 若用户点击的并非 fixed 容器本身，则尝试找最近的交互按钮祖先
    let btnCur = el;
    let hops = 0;
    while (btnCur && btnCur.nodeType === 1 && btnCur !== stDoc.body && hops < 4) {
        if (isExcludedElement(btnCur)) return null;
        const tag = btnCur.tagName.toLowerCase();
        const role = btnCur.getAttribute('role') || '';
        if (tag === 'button' || tag === 'a' || role === 'button' || btnCur.id) {
            return btnCur;
        }
        btnCur = btnCur.parentElement;
        hops++;
    }
    return isExcludedElement(el) ? null : el;
}

export function isCandidateFloatingBall(el) {
    const stWin = getStWin();
    if (!el || el.nodeType !== 1 || isExcludedElement(el)) return false;

    const alreadyCaptured = el.classList.contains(DOCK_HIDDEN_CLASS);
    let cs;
    try {
        cs = stWin.getComputedStyle(el);
    } catch (e) {
        return false;
    }
    if (!cs) return false;
    if (cs.position !== 'fixed') return false;
    if (cs.display === 'none') return false;
    if (!alreadyCaptured && (cs.visibility === 'hidden' || parseFloat(cs.opacity || '1') <= 0.02)) {
        return false;
    }
    if (!alreadyCaptured && cs.pointerEvents === 'none') return false;

    const rect = el.getBoundingClientRect();
    const winW = stWin.innerWidth || 1200;
    const winH = stWin.innerHeight || 800;

    if (rect.width < 16 || rect.height < 16) return false;
    if (rect.width > Math.min(190, winW * 0.42)) return false;
    if (rect.height > Math.min(190, winH * 0.42)) return false;

    // 排除明显是长条形栏而非悬浮球/悬浮贴边耳的元素
    if (rect.width > 130 && rect.height < 28) return false;

    const zIdx = parseInt(cs.zIndex, 10);
    const hasInteractiveHint =
        el.tagName.toLowerCase() === 'button' ||
        el.getAttribute('role') === 'button' ||
        cs.cursor === 'pointer' ||
        /(fab|ball|float|dock|toggle|trigger|btn|button|menu|minimized|pill)/i.test(`${el.id || ''} ${el.className || ''}`);

    if (!hasInteractiveHint && (!Number.isFinite(zIdx) || zIdx < 10)) return false;
    return true;
}

export function scanFloatingCandidates() {
    const stDoc = getStDoc();
    if (!stDoc.body) return [];

    const rawMatches = [];
    const seenEls = new Set();

    // 遍历 body 直接子元素及浅层挂载容器中的固定定位元素
    const bodyChildren = Array.from(stDoc.body.children);
    bodyChildren.forEach((child) => {
        if (isExcludedElement(child)) return;
        if (isCandidateFloatingBall(child)) {
            if (!seenEls.has(child)) {
                seenEls.add(child);
                rawMatches.push(child);
            }
            return;
        }
        // 部分第三方插件会先套一个容器 div，再在里面放 fixed 悬浮球
        try {
            const subNodes = child.querySelectorAll('button, [role="button"], [id*="fab" i], [id*="ball" i], [id*="float" i], [class*="fab" i], [class*="float" i], [class*="ball" i]');
            for (let i = 0; i < subNodes.length && i < 24; i++) {
                const sub = subNodes[i];
                if (isCandidateFloatingBall(sub) && !seenEls.has(sub)) {
                    seenEls.add(sub);
                    rawMatches.push(sub);
                }
            }
        } catch (e) {}
    });

    // 去重嵌套关系：只保留最外层的候选元素
    const filtered = rawMatches.filter((el) => {
        return !rawMatches.some((other) => other !== el && other.contains(el));
    });

    return filtered.map((el) => {
        const selector = buildStableSelector(el);
        const name = deriveFriendlyName(el);
        const origIcon = extractSuitableIconFromElement(el);
        const matchedItem = findMatchingDockItemForElement(el, selector);
        return {
            el,
            selector,
            fallbackId: String(el.id || '').trim(),
            fallbackClasses: getStableClasses(el),
            textHint: String(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 24),
            name,
            origIcon,
            vectorKey: guessVectorIconKey(`${name} ${el.id || ''} ${el.className || ''}`),
            isDocked: !!matchedItem,
            dockedUid: matchedItem ? matchedItem.uid : null,
        };
    });
}

export function findMatchingDockItemForElement(el, precomputedSelector = '') {
    const items = dockRuntime.config.items || [];
    const id = String(el?.id || '').trim();
    const sel = precomputedSelector || buildStableSelector(el);
    return items.find((it) => {
        if (it.fallbackId && id && it.fallbackId === id) return true;
        if (it.selector && sel && it.selector === sel) return true;
        const boundEl = dockRuntime.capturedElements.get(it.uid);
        return boundEl === el;
    }) || null;
}

export function createDockItemFromElement(el) {
    const host = resolveOutermostFloatingHost(el) || el;
    if (!host || isExcludedElement(host)) return null;
    const selector = buildStableSelector(host);
    const fallbackId = String(host.id || '').trim();
    if (!selector && !fallbackId) return null;

    const name = deriveFriendlyName(host);
    const origIcon = extractSuitableIconFromElement(host);
    const vectorKey = guessVectorIconKey(`${name} ${fallbackId} ${host.className || ''}`);

    return normalizeDockItem({
        name,
        selector,
        fallbackId,
        fallbackClasses: getStableClasses(host),
        textHint: String(host.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 24),
        iconMode: 'auto',
        vectorKey,
        cachedOrigIcon: origIcon,
        triggerMode: 'auto',
        enabled: true,
    });
}

export function findTargetElement(item) {
    const stDoc = getStDoc();
    if (!item) return null;

    if (item.fallbackId) {
        const byId = stDoc.getElementById(item.fallbackId);
        if (byId && !isExcludedElement(byId)) return byId;
    }

    if (item.selector) {
        try {
            const bySel = stDoc.querySelector(item.selector);
            if (bySel && !isExcludedElement(bySel)) return bySel;
        } catch (e) {}
    }

    if (Array.isArray(item.fallbackClasses) && item.fallbackClasses.length > 0) {
        try {
            const clsSel = '.' + item.fallbackClasses.slice(0, 3).map(escapeCssIdent).join('.');
            const list = Array.from(stDoc.querySelectorAll(clsSel)).filter((n) => !isExcludedElement(n));
            if (list.length === 1) return list[0];
            if (list.length > 1 && item.textHint) {
                const byTxt = list.find((n) => String(n.textContent || '').includes(item.textHint));
                if (byTxt) return byTxt;
            }
        } catch (e) {}
    }

    return null;
}

export function hideOriginalElement(el) {
    if (!el || el.nodeType !== 1 || isExcludedElement(el)) return;
    el.classList.add(DOCK_HIDDEN_CLASS);
    el.setAttribute(DOCK_CAPTURED_ATTR, '1');
}

export function restoreOriginalElement(el) {
    if (!el || el.nodeType !== 1) return;
    el.classList.remove(DOCK_HIDDEN_CLASS);
    el.removeAttribute(DOCK_CAPTURED_ATTR);
}

export function restoreAllCapturedElements() {
    const stDoc = getStDoc();
    dockRuntime.capturedElements.forEach((el) => restoreOriginalElement(el));
    dockRuntime.capturedElements.clear();
    try {
        stDoc.querySelectorAll(`.${DOCK_HIDDEN_CLASS}, [${DOCK_CAPTURED_ATTR}]`).forEach((el) => {
            restoreOriginalElement(el);
        });
    } catch (e) {}
}

// 同步当前配置与页面真实 DOM：隐藏已启用收纳项，恢复已移除/禁用项
export function reconcileCapturedElements() {
    const activeItems = (dockRuntime.config.items || []).filter((it) => it.enabled !== false);
    const activeUids = new Set(activeItems.map((it) => it.uid));
    const activeTargetEls = new Set();
    let changed = false;

    // 释放不再收纳的旧元素
    Array.from(dockRuntime.capturedElements.entries()).forEach(([uid, prevEl]) => {
        if (!activeUids.has(uid) || !prevEl || !prevEl.isConnected) {
            if (prevEl) restoreOriginalElement(prevEl);
            dockRuntime.capturedElements.delete(uid);
            changed = true;
        }
    });

    activeItems.forEach((item) => {
        const prevEl = dockRuntime.capturedElements.get(item.uid);
        let el = prevEl && prevEl.isConnected ? prevEl : findTargetElement(item);

        if (prevEl && prevEl !== el) {
            restoreOriginalElement(prevEl);
            dockRuntime.capturedElements.delete(item.uid);
            changed = true;
        }

        if (el) {
            activeTargetEls.add(el);
            if (!el.classList.contains(DOCK_HIDDEN_CLASS)) {
                hideOriginalElement(el);
                changed = true;
            }
            if (dockRuntime.capturedElements.get(item.uid) !== el) {
                dockRuntime.capturedElements.set(item.uid, el);
                changed = true;
            }
            // 首次捕获时补充缓存原图标，以便图标离线时也能保持展示
            if (!item.cachedOrigIcon) {
                const extracted = extractSuitableIconFromElement(el);
                if (extracted) {
                    item.cachedOrigIcon = extracted;
                    changed = true;
                }
            }
        }
    });

    // 兜底清理任何孤立残留的隐身标记
    const stDoc = getStDoc();
    try {
        stDoc.querySelectorAll(`.${DOCK_HIDDEN_CLASS}`).forEach((el) => {
            if (!activeTargetEls.has(el)) {
                restoreOriginalElement(el);
                changed = true;
            }
        });
    } catch (e) {}

    return changed;
}

function resolveBestClickableTarget(el) {
    if (!el || el.nodeType !== 1) return el;
    const tag = el.tagName.toLowerCase();
    if (tag === 'button' || tag === 'a' || el.getAttribute('role') === 'button' || typeof el.onclick === 'function') {
        return el;
    }
    try {
        const innerBtns = el.querySelectorAll('button, a, [role="button"]');
        if (innerBtns.length === 1) {
            return innerBtns[0];
        }
    } catch (e) {}
    return el;
}

// 将边栏点击安全转发给原悬浮球（兼容 click 型与 pointerup/mouseup 拖拽防误触型第三方悬浮球）
export function triggerDockedItem(item) {
    const stWin = getStWin();
    if (!item) return false;
    let el = dockRuntime.capturedElements.get(item.uid);
    if (!el || !el.isConnected) {
        el = findTargetElement(item);
        if (el) {
            dockRuntime.capturedElements.set(item.uid, el);
            hideOriginalElement(el);
        }
    }
    if (!el) return false;

    const target = resolveBestClickableTarget(el);
    const rect = target.getBoundingClientRect();
    const cx = Math.round(rect.left + rect.width / 2) || 10;
    const cy = Math.round(rect.top + rect.height / 2) || 10;

    try {
        const common = {
            bubbles: true,
            cancelable: true,
            view: stWin,
            clientX: cx,
            clientY: cy,
            button: 0,
            buttons: 1,
        };

        if (item.triggerMode === 'click') {
            if (typeof target.click === 'function') {
                target.click();
            } else {
                target.dispatchEvent(new stWin.MouseEvent('click', { ...common, buttons: 0 }));
            }
            return true;
        }

        // auto 与 pointer 模式：按真实点击顺序派发 pointerdown -> mousedown -> pointerup -> mouseup -> click
        // （同坐标零位移，确保既能唤醒依赖 pointerup/mouseup 的可拖拽悬浮球，又能正常触发 click 监听，且 click 仅触发一次）
        if (typeof stWin.PointerEvent === 'function') {
            target.dispatchEvent(new stWin.PointerEvent('pointerdown', { ...common, pointerId: 1, isPrimary: true }));
        }
        target.dispatchEvent(new stWin.MouseEvent('mousedown', common));
        if (typeof stWin.PointerEvent === 'function') {
            target.dispatchEvent(new stWin.PointerEvent('pointerup', { ...common, buttons: 0, pointerId: 1, isPrimary: true }));
        }
        target.dispatchEvent(new stWin.MouseEvent('mouseup', { ...common, buttons: 0 }));

        if (typeof target.click === 'function') {
            target.click();
        } else {
            target.dispatchEvent(new stWin.MouseEvent('click', { ...common, buttons: 0 }));
        }
        return true;
    } catch (e) {
        console.warn('[ST-betterCSS FloatingDock] 触发原悬浮球失败:', e);
        return false;
    }
}
