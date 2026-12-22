// 悬浮窗收纳边栏 - 独立状态与本地持久化存储
import { getStWin } from '../shared/env.js';
import { guessVectorIconKey, VECTOR_ICONS } from './icons.js';

export const FLOATING_DOCK_STORAGE_KEY = 'stBetterCss_FloatingDock_v1';

export const DEFAULT_DOCK_CONFIG = {
    mode: 'collapsible', // 'collapsible'（单图标 ⇄ 展开一排） | 'always-open'（常驻展开）
    expanded: false,
    autoCollapseAfterClick: false,
    side: 'right', // 'right' | 'left'
    bottom: 120,
    dockWidth: 36, // 28 ~ 52
    iconSize: 18, // 14 ~ 26
    itemGap: 10, // 4 ~ 22
    opacity: 0.92, // 0.2 ~ 1.0
    collapsedIconKey: 'dock',
    showManageBtnInDock: true,
    includeToolboxEntry: false,
    items: [],
};

function clamp(v, min, max) {
    const n = Number(v);
    if (!Number.isFinite(n)) return min;
    return Math.max(min, Math.min(max, n));
}

export function normalizeDockItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const selector = String(raw.selector || '').trim();
    const fallbackId = String(raw.fallbackId || '').trim();
    if (!selector && !fallbackId) return null;

    const name = String(raw.name || fallbackId || '悬浮插件').trim().slice(0, 32);
    const vectorKey = raw.vectorKey && VECTOR_ICONS[raw.vectorKey]
        ? raw.vectorKey
        : guessVectorIconKey(`${name} ${fallbackId} ${selector}`);

    let cachedOrigIcon = null;
    if (raw.cachedOrigIcon && typeof raw.cachedOrigIcon === 'object') {
        const kind = raw.cachedOrigIcon.kind === 'svg' || raw.cachedOrigIcon.kind === 'fa' ? raw.cachedOrigIcon.kind : '';
        const value = typeof raw.cachedOrigIcon.value === 'string' ? raw.cachedOrigIcon.value : '';
        if (kind && value && value.length <= 6500) {
            cachedOrigIcon = { kind, value };
        }
    }

    return {
        uid: String(raw.uid || `dock_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`),
        name,
        selector,
        fallbackId,
        fallbackClasses: Array.isArray(raw.fallbackClasses)
            ? raw.fallbackClasses.filter((c) => typeof c === 'string' && c.trim()).slice(0, 6)
            : [],
        textHint: String(raw.textHint || '').trim().slice(0, 24),
        iconMode: raw.iconMode === 'vector' ? 'vector' : 'auto',
        vectorKey,
        cachedOrigIcon,
        triggerMode: raw.triggerMode === 'pointer' || raw.triggerMode === 'click' ? raw.triggerMode : 'auto',
        enabled: raw.enabled !== false,
    };
}

export function normalizeDockConfig(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const items = Array.isArray(src.items)
        ? src.items.map(normalizeDockItem).filter(Boolean)
        : [];

    // 去重（按 selector + fallbackId）
    const seen = new Set();
    const deduped = [];
    items.forEach((it) => {
        const key = `${it.fallbackId || ''}|${it.selector || ''}`;
        if (seen.has(key)) return;
        seen.add(key);
        deduped.push(it);
    });

    return {
        mode: src.mode === 'always-open' ? 'always-open' : 'collapsible',
        expanded: !!src.expanded,
        autoCollapseAfterClick: !!src.autoCollapseAfterClick,
        side: src.side === 'left' ? 'left' : 'right',
        bottom: Math.round(clamp(src.bottom ?? DEFAULT_DOCK_CONFIG.bottom, 8, 2400)),
        dockWidth: Math.round(clamp(src.dockWidth ?? DEFAULT_DOCK_CONFIG.dockWidth, 28, 52)),
        iconSize: Math.round(clamp(src.iconSize ?? DEFAULT_DOCK_CONFIG.iconSize, 14, 26)),
        itemGap: Math.round(clamp(src.itemGap ?? DEFAULT_DOCK_CONFIG.itemGap, 4, 22)),
        opacity: Math.round(clamp(src.opacity ?? DEFAULT_DOCK_CONFIG.opacity, 0.2, 1) * 100) / 100,
        collapsedIconKey: src.collapsedIconKey && VECTOR_ICONS[src.collapsedIconKey] ? src.collapsedIconKey : 'dock',
        showManageBtnInDock: src.showManageBtnInDock !== false,
        includeToolboxEntry: !!src.includeToolboxEntry,
        items: deduped,
    };
}

export const dockRuntime = {
    initialized: false,
    config: normalizeDockConfig(DEFAULT_DOCK_CONFIG),
    capturedElements: new Map(), // uid -> HTMLElement
    bodyObserver: null,
    syncTimers: [],
    reconcileTimer: null,
    pickerActive: false,
    pickerCleanup: null,
    themeListener: null,
    resizeListener: null,
};

export function loadDockConfig() {
    try {
        const storage = getStWin().localStorage || window.localStorage;
        const raw = storage.getItem(FLOATING_DOCK_STORAGE_KEY);
        if (!raw) {
            dockRuntime.config = normalizeDockConfig(DEFAULT_DOCK_CONFIG);
        } else {
            dockRuntime.config = normalizeDockConfig(JSON.parse(raw));
        }
    } catch (e) {
        dockRuntime.config = normalizeDockConfig(DEFAULT_DOCK_CONFIG);
    }
    return dockRuntime.config;
}

export function saveDockConfig(nextPartial = null) {
    if (nextPartial && typeof nextPartial === 'object') {
        dockRuntime.config = normalizeDockConfig(Object.assign({}, dockRuntime.config, nextPartial));
    } else {
        dockRuntime.config = normalizeDockConfig(dockRuntime.config);
    }
    try {
        const storage = getStWin().localStorage || window.localStorage;
        storage.setItem(FLOATING_DOCK_STORAGE_KEY, JSON.stringify(dockRuntime.config));
    } catch (e) {}
    return dockRuntime.config;
}

export function exportFloatingDockData() {
    return normalizeDockConfig(loadDockConfig());
}

export function importFloatingDockData(parsed) {
    if (!parsed || typeof parsed !== 'object') return false;
    saveDockConfig(parsed);
    return true;
}
