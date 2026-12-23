// 悬浮窗收纳边栏 - 统一持久化存储（接入 storage-hub，随 TauriTavern 跨设备同步，兼容旧键去重合并）
import { getStWin } from '../shared/env.js';
import { getModuleData, hasModuleData, setModuleData } from '../shared/storage-hub.js';
import { guessVectorIconKey, VECTOR_ICONS } from './icons.js';

export const FLOATING_DOCK_STORAGE_KEY = 'stBetterCss_FloatingDock_v1';
const FLOATING_DOCK_UNIFIED_KEY = 'floatingDock';

export const DEFAULT_DOCK_CONFIG = {
    mode: 'collapsible', // 'collapsible' | 'always-open'
    expanded: false,
    autoCollapseAfterClick: false,
    side: 'right', // 'right' | 'left'
    bottom: 120,
    dockWidth: 26, // 兼容保留字段（实际由 iconSize + edgePadding 自动计算）
    edgePadding: 3, // 0 ~ 14 px（图标与悬浮边栏外边线的间距）
    iconSize: 16, // 12 ~ 26
    itemGap: 8, // 2 ~ 22
    borderOpacity: 0.25, // 0 ~ 1.0（外边线透明度）
    opacity: 0.92, // 0.15 ~ 1.0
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
        triggerSelector: String(raw.triggerSelector || '').trim().slice(0, 180),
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

    const iconSize = Math.round(clamp(src.iconSize ?? DEFAULT_DOCK_CONFIG.iconSize, 12, 26));
    const edgePadding = Math.round(clamp(src.edgePadding ?? DEFAULT_DOCK_CONFIG.edgePadding, 0, 14));
    const derivedWidth = Math.round(clamp(iconSize + edgePadding * 2 + 4, 18, 56));

    return {
        mode: src.mode === 'always-open' ? 'always-open' : 'collapsible',
        expanded: !!src.expanded,
        autoCollapseAfterClick: !!src.autoCollapseAfterClick,
        side: src.side === 'left' ? 'left' : 'right',
        bottom: Math.round(clamp(src.bottom ?? DEFAULT_DOCK_CONFIG.bottom, 8, 2400)),
        dockWidth: derivedWidth,
        edgePadding,
        iconSize,
        itemGap: Math.round(clamp(src.itemGap ?? DEFAULT_DOCK_CONFIG.itemGap, 2, 22)),
        borderOpacity: Math.round(clamp(src.borderOpacity ?? DEFAULT_DOCK_CONFIG.borderOpacity, 0, 1) * 100) / 100,
        opacity: Math.round(clamp(src.opacity ?? DEFAULT_DOCK_CONFIG.opacity, 0.15, 1) * 100) / 100,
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
        const stored = getModuleData(FLOATING_DOCK_UNIFIED_KEY, null);
        if (!stored) {
            dockRuntime.config = normalizeDockConfig(DEFAULT_DOCK_CONFIG);
        } else {
            dockRuntime.config = normalizeDockConfig(stored);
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
        setModuleData(FLOATING_DOCK_UNIFIED_KEY, dockRuntime.config);
    } catch (e) {}
    return dockRuntime.config;
}

export function migrateFloatingDockLegacy() {
    let storage = null;
    try { storage = getStWin().localStorage || window.localStorage; } catch (e) {}
    if (!storage) return { migrated: false };

    let legacyParsed = null;
    try {
        const raw = storage.getItem(FLOATING_DOCK_STORAGE_KEY);
        if (raw) legacyParsed = JSON.parse(raw);
    } catch (e) {}

    if (!legacyParsed || typeof legacyParsed !== 'object') {
        return { migrated: false };
    }

    const hadUnified = hasModuleData(FLOATING_DOCK_UNIFIED_KEY);
    const existing = normalizeDockConfig(getModuleData(FLOATING_DOCK_UNIFIED_KEY, DEFAULT_DOCK_CONFIG));
    const incoming = normalizeDockConfig(legacyParsed);

    if (!hadUnified) {
        setModuleData(FLOATING_DOCK_UNIFIED_KEY, incoming);
        return {
            migrated: true,
            summary: incoming.items.length > 0 ? `迁入 ${incoming.items.length} 个收纳项` : '配置已迁入统一同步库',
        };
    }

    const beforeCount = existing.items.length;
    const merged = normalizeDockConfig({
        ...existing,
        items: [...existing.items, ...incoming.items],
    });
    const added = Math.max(0, merged.items.length - beforeCount);
    if (added > 0) {
        setModuleData(FLOATING_DOCK_UNIFIED_KEY, merged);
    }
    return {
        migrated: added > 0,
        summary: added > 0 ? `合并 ${added} 个收纳项` : '',
    };
}

export function cleanupFloatingDockLegacy() {
    let count = 0;
    try {
        const storage = getStWin().localStorage || window.localStorage;
        if (storage && storage.getItem(FLOATING_DOCK_STORAGE_KEY) !== null) {
            storage.removeItem(FLOATING_DOCK_STORAGE_KEY);
            count++;
        }
    } catch (e) {}
    return { count };
}

export function exportFloatingDockData() {
    return normalizeDockConfig(loadDockConfig());
}

export function importFloatingDockData(parsed) {
    if (!parsed || typeof parsed !== 'object') return false;
    const existing = loadDockConfig();
    const incoming = normalizeDockConfig(parsed);
    saveDockConfig({
        ...incoming,
        items: [...existing.items, ...incoming.items],
    });
    return true;
}
