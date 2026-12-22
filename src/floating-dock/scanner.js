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
    'tt-avatar-action-popover',
    'tt-studio-modal-root',
]);

const EXCLUDED_SELECTOR = [
    '#stbc-float-dock',
    '#stbc-dock-manager-overlay',
    '#stbc-dock-picker-banner',
    '#stbc-dock-picker-highlight',
    '#tt-avatar-action-popover',
    '#tt-studio-modal-root',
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

const DECORATIVE_INNER_TAGS = new Set([
    'svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse',
    'g', 'defs', 'use', 'symbol', 'clippath', 'mask', 'style', 'script', 'i', 'img',
]);

function hasJqInteractiveEvents(node) {
    if (!node || node.nodeType !== 1) return false;
    try {
        const stWin = getStWin();
        const jq = stWin.jQuery || stWin.$;
        if (!jq || typeof jq._data !== 'function') return false;
        const events = jq._data(node, 'events');
        if (!events || typeof events !== 'object') return false;
        return Boolean(
            events.click ||
            events.pointerup ||
            events.pointerdown ||
            events.mouseup ||
            events.mousedown ||
            events.touchend ||
            events.touchstart
        );
    } catch (e) {
        return false;
    }
}

function resolveClickedTriggerInsideHost(clickedEl, host) {
    if (!clickedEl || !host || clickedEl === host || !host.contains(clickedEl)) return null;
    const stWin = getStWin();
    let cur = clickedEl;
    while (cur && cur.nodeType === 1 && cur !== host) {
        const tag = cur.tagName.toLowerCase();
        if (!DECORATIVE_INNER_TAGS.has(tag)) {
            let isPtr = false;
            try { isPtr = stWin.getComputedStyle(cur).cursor === 'pointer'; } catch (e) {}
            if (
                tag === 'button' ||
                tag === 'a' ||
                cur.getAttribute('role') === 'button' ||
                typeof cur.onclick === 'function' ||
                cur.hasAttribute('onclick') ||
                hasJqInteractiveEvents(cur) ||
                isPtr ||
                cur.id
            ) {
                return cur;
            }
        }
        cur = cur.parentElement;
    }
    return null;
}

export function createDockItemFromElement(el, clickedEl = null) {
    const host = resolveOutermostFloatingHost(el) || el;
    if (!host || isExcludedElement(host)) return null;
    const selector = buildStableSelector(host);
    const fallbackId = String(host.id || '').trim();
    if (!selector && !fallbackId) return null;

    const pickedTrigger = resolveClickedTriggerInsideHost(clickedEl, host) || resolveBestClickableTarget(host, null);
    const triggerSelector = pickedTrigger && pickedTrigger !== host ? buildStableSelector(pickedTrigger) : '';

    const name = deriveFriendlyName(host);
    const origIcon = extractSuitableIconFromElement(host);
    const vectorKey = guessVectorIconKey(`${name} ${fallbackId} ${host.className || ''}`);

    return normalizeDockItem({
        name,
        selector,
        triggerSelector,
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
    try {
        el.querySelectorAll(`.${DOCK_HIDDEN_CLASS}`).forEach((sub) => {
            sub.classList.remove(DOCK_HIDDEN_CLASS);
            sub.removeAttribute(DOCK_CAPTURED_ATTR);
        });
    } catch (e) {}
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

function scoreClickableNode(node, rootEl) {
    const stWin = getStWin();
    if (!node || node.nodeType !== 1) return -999;
    const tag = node.tagName.toLowerCase();
    if (node !== rootEl && DECORATIVE_INNER_TAGS.has(tag)) return -999;

    let cs = null;
    try { cs = stWin.getComputedStyle(node); } catch (e) {}
    if (cs && cs.display === 'none') return -999;

    const rect = node.getBoundingClientRect();
    const idAndCls = `${node.id || ''} ${typeof node.className === 'string' ? node.className : ''}`;
    let score = 0;

    if (hasJqInteractiveEvents(node)) score += 100;
    if (typeof node.onclick === 'function' || node.hasAttribute('onclick')) score += 90;
    if (tag === 'button' || tag === 'a' || node.getAttribute('role') === 'button') score += 45;
    if (/(btn|button|ball|fab|toggle|trigger|orb|handle|launcher|bubble|icon-btn|float-btn)/i.test(idAndCls)) score += 35;
    if (cs && cs.cursor === 'pointer') score += 20;

    if (rect.width >= 14 && rect.height >= 14 && rect.width <= 160 && rect.height <= 160) {
        score += 15;
    } else if (rect.width < 8 || rect.height < 8) {
        score -= 40;
    }

    const txt = String(node.textContent || '').replace(/\s+/g, ' ').trim();
    const hasVisual = Boolean(node.querySelector('svg, i, img')) || (txt.length > 0 && txt.length <= 24);
    if (hasVisual) score += 10;

    if (/(wrap|wrapper|container|holder|root|badge|dot|count|tip|tooltip|label|menu|panel|popup|drawer|close|dismiss)/i.test(idAndCls)) {
        score -= 30;
    }

    // 若外层节点本身明显是 -wrap / -container 容器且未直接绑点击，降低其权重以优先命中内部真实按钮
    if (node === rootEl && /(wrap|wrapper|container|holder|box|root)/i.test(idAndCls) && score < 80) {
        score -= 35;
    }

    return score;
}

function resolveBestClickableTarget(el, item = null) {
    const stDoc = getStDoc();
    if (!el || el.nodeType !== 1) return el;

    // 1. 优先使用点选拾取时记录的精确子按钮选择器
    if (item && item.triggerSelector) {
        try {
            const direct = el.querySelector(item.triggerSelector) || stDoc.querySelector(item.triggerSelector);
            if (direct && el.contains(direct)) return direct;
        } catch (e) {}
    }

    // 2. 叶子节点或仅含装饰图标时，直接返回自身
    let descendants = [];
    try {
        descendants = Array.from(el.querySelectorAll('*')).slice(0, 48);
    } catch (e) {}
    const nonDecorative = descendants.filter((n) => !DECORATIVE_INNER_TAGS.has(n.tagName.toLowerCase()));
    if (nonDecorative.length === 0) return el;

    // 3. 综合 jQuery 绑定、onclick、语义标签/ID、cursor 与几何尺寸选出最精准的内部触发节点
    //    （事件会从内部按钮向上冒泡至外层 wrap 与 document，因此同时兼容内部绑定与外层代理绑定）
    let bestNode = el;
    let bestScore = scoreClickableNode(el, el);

    for (let i = 0; i < nonDecorative.length; i++) {
        const cand = nonDecorative[i];
        const s = scoreClickableNode(cand, el);
        if (s > bestScore) {
            bestScore = s;
            bestNode = cand;
        }
    }

    return bestNode;
}

const innerPopoverWatchers = new WeakMap();

function findVisibleInnerPopovers(hostEl, triggerEl) {
    const stWin = getStWin();
    const found = [];
    if (!hostEl || hostEl === triggerEl) return found;
    try {
        const nodes = Array.from(hostEl.querySelectorAll('*')).slice(0, 48);
        for (let i = 0; i < nodes.length; i++) {
            const n = nodes[i];
            if (n === triggerEl || triggerEl.contains(n) || n.contains(triggerEl)) continue;
            if (DECORATIVE_INNER_TAGS.has(n.tagName.toLowerCase())) continue;
            const cs = stWin.getComputedStyle(n);
            if (!cs || cs.display === 'none') continue;
            const rect = n.getBoundingClientRect();
            if (rect.width >= 80 && rect.height >= 40) {
                found.push(n);
            }
        }
    } catch (e) {}
    return found;
}

// 若第三方插件把弹出菜单/面板直接挂在同一个 -wrap 悬浮容器内部，展开时临时放行容器可见并仅隐藏原按钮，菜单关闭后自动复原
function watchInnerPopoverReveal(hostEl, triggerEl, beforeVisibleSet) {
    if (!hostEl || !triggerEl || hostEl === triggerEl) return;

    const checkReveal = () => {
        if (!hostEl.isConnected) return;
        const afterVisible = findVisibleInnerPopovers(hostEl, triggerEl);
        const newlyOpened = afterVisible.filter((n) => !beforeVisibleSet.has(n));
        if (newlyOpened.length === 0) return;

        hostEl.classList.remove(DOCK_HIDDEN_CLASS);
        triggerEl.classList.add(DOCK_HIDDEN_CLASS);

        const prevTimer = innerPopoverWatchers.get(hostEl);
        if (prevTimer) clearInterval(prevTimer);

        const poll = setInterval(() => {
            if (!hostEl.isConnected) {
                clearInterval(poll);
                innerPopoverWatchers.delete(hostEl);
                return;
            }
            const stillOpen = findVisibleInnerPopovers(hostEl, triggerEl).some((n) => !beforeVisibleSet.has(n));
            if (!stillOpen) {
                clearInterval(poll);
                innerPopoverWatchers.delete(hostEl);
                triggerEl.classList.remove(DOCK_HIDDEN_CLASS);
                if (hostEl.getAttribute(DOCK_CAPTURED_ATTR) === '1') {
                    hostEl.classList.add(DOCK_HIDDEN_CLASS);
                }
            }
        }, 300);
        innerPopoverWatchers.set(hostEl, poll);
    };

    Promise.resolve().then(checkReveal);
    setTimeout(checkReveal, 90);
}

function dispatchSyntheticTouchTap(stWin, target, cx, cy) {
    try {
        if (typeof stWin.Touch === 'function' && typeof stWin.TouchEvent === 'function') {
            const touch = new stWin.Touch({
                identifier: Date.now() % 10000,
                target,
                clientX: cx,
                clientY: cy,
                screenX: cx,
                screenY: cy,
                pageX: cx + (stWin.scrollX || 0),
                pageY: cy + (stWin.scrollY || 0),
                radiusX: 4,
                radiusY: 4,
                force: 1,
            });
            target.dispatchEvent(new stWin.TouchEvent('touchstart', {
                bubbles: true,
                cancelable: true,
                view: stWin,
                touches: [touch],
                targetTouches: [touch],
                changedTouches: [touch],
            }));
            target.dispatchEvent(new stWin.TouchEvent('touchend', {
                bubbles: true,
                cancelable: true,
                view: stWin,
                touches: [],
                targetTouches: [],
                changedTouches: [touch],
            }));
        }
    } catch (e) {}
}

// 将边栏点击安全转发给原悬浮球（自动穿透 -wrap 包装层定位真实按钮 + 全程同坐标防止被误判为拖拽）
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

    const target = resolveBestClickableTarget(el, item);
    const beforeInnerPopovers = new Set(findVisibleInnerPopovers(el, target));
    const rect = target.getBoundingClientRect();
    const cx = Math.round(rect.left + rect.width / 2) || 24;
    const cy = Math.round(rect.top + rect.height / 2) || 24;

    try {
        const common = {
            bubbles: true,
            cancelable: true,
            composed: true,
            view: stWin,
            clientX: cx,
            clientY: cy,
            screenX: cx,
            screenY: cy,
            button: 0,
            buttons: 1,
            detail: 1,
        };

        const dispatchCoordinatedClick = () => {
            const tag = target.tagName.toLowerCase();
            if (tag === 'input' || tag === 'label' || (tag === 'a' && target.hasAttribute('href'))) {
                target.click();
                return;
            }
            // 使用带真实 (cx, cy) 坐标的 MouseEvent('click')，避免原生 .click() 的 (0, 0) 坐标与 pointerdown 坐标差值过大被插件误判为拖拽
            target.dispatchEvent(new stWin.MouseEvent('click', { ...common, buttons: 0 }));
        };

        if (item.triggerMode === 'click') {
            dispatchCoordinatedClick();
            watchInnerPopoverReveal(el, target, beforeInnerPopovers);
            return true;
        }

        if (item.triggerMode === 'pointer') {
            dispatchSyntheticTouchTap(stWin, target, cx, cy);
        }

        // auto 与 pointer 模式：按真实点击顺序派发同坐标 pointerdown -> mousedown -> pointerup -> mouseup -> click
        if (typeof stWin.PointerEvent === 'function') {
            target.dispatchEvent(new stWin.PointerEvent('pointerdown', {
                ...common,
                pointerId: 1,
                pointerType: 'mouse',
                isPrimary: true,
                width: 1,
                height: 1,
                pressure: 0.5,
            }));
        }
        target.dispatchEvent(new stWin.MouseEvent('mousedown', common));
        if (typeof stWin.PointerEvent === 'function') {
            target.dispatchEvent(new stWin.PointerEvent('pointerup', {
                ...common,
                buttons: 0,
                pointerId: 1,
                pointerType: 'mouse',
                isPrimary: true,
                width: 1,
                height: 1,
                pressure: 0,
            }));
        }
        target.dispatchEvent(new stWin.MouseEvent('mouseup', { ...common, buttons: 0 }));
        dispatchCoordinatedClick();

        watchInnerPopoverReveal(el, target, beforeInnerPopovers);
        return true;
    } catch (e) {
        console.warn('[ST-betterCSS FloatingDock] 触发原悬浮球失败:', e);
        return false;
    }
}
