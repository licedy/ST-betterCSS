// 悬浮窗收纳边栏 - 统一持久化存储（物品清单双端共享，尺寸/位置/折叠形态按电脑与手机双轨独立记忆并随酒馆同步）
import { getStWin } from '../shared/env.js';
import {
    getModuleData,
    hasModuleData,
    removeLocalStorageKeysWithBytes,
    setModuleData,
} from '../shared/storage-hub.js';
import { guessVectorIconKey, VECTOR_ICONS } from './icons.js';

export const FLOATING_DOCK_STORAGE_KEY = 'stBetterCss_FloatingDock_v1';
const FLOATING_DOCK_UNIFIED_KEY = 'floatingDock';

export const DOCK_PROFILE_DESKTOP = 'desktop';
export const DOCK_PROFILE_MOBILE = 'mobile';

const PROFILE_KEYS = [
    'mode',
    'expanded',
    'autoCollapseAfterClick',
    'side',
    'bottom',
    'dockWidth',
    'edgePadding',
    'iconSize',
    'itemGap',
    'bgOpacity',
    'borderOpacity',
    'opacity',
];

export const DEFAULT_DOCK_PROFILE_DESKTOP = {
    mode: 'collapsible', // 'collapsible' | 'always-open'
    expanded: false,
    autoCollapseAfterClick: false,
    side: 'right', // 'right' | 'left'
    bottom: 140,
    dockWidth: 38, // 兼容保留字段（实际由 iconSize + edgePadding 自动计算）
    edgePadding: 6, // 0 ~ 14 px（图标内侧到弧线的呼吸留白）
    iconSize: 18, // 12 ~ 32 px
    itemGap: 10, // 2 ~ 24 px
    bgOpacity: 0.12, // 0 ~ 1.0（轻透磨砂底色不透明度，与图标清晰度解耦）
    borderOpacity: 0.28, // 0 ~ 1.0
    opacity: 0.96, // 0.15 ~ 1.0
};

export const DEFAULT_DOCK_PROFILE_MOBILE = {
    mode: 'collapsible',
    expanded: false,
    autoCollapseAfterClick: false,
    side: 'right',
    bottom: 120,
    dockWidth: 30,
    edgePadding: 4,
    iconSize: 15,
    itemGap: 7,
    bgOpacity: 0.10,
    borderOpacity: 0.26,
    opacity: 0.94,
};

export const DEFAULT_DOCK_CONFIG = {
    collapsedIconKey: 'palette',
    showManageBtnInDock: true,
    includeToolboxEntry: false,
    items: [],
    profiles: {
        desktop: { ...DEFAULT_DOCK_PROFILE_DESKTOP },
        mobile: { ...DEFAULT_DOCK_PROFILE_MOBILE },
    },
};

function clamp(v, min, max) {
    const n = Number(v);
    if (!Number.isFinite(n)) return min;
    return Math.max(min, Math.min(max, n));
}

export function detectDockProfileKey() {
    try {
        const stWin = getStWin();
        const w = stWin.innerWidth || window.innerWidth || 1200;
        if (w <= 768) return DOCK_PROFILE_MOBILE;
    } catch (e) {}
    return DOCK_PROFILE_DESKTOP;
}

export function normalizeDockProfile(raw, fallback = DEFAULT_DOCK_PROFILE_DESKTOP) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const base = fallback || DEFAULT_DOCK_PROFILE_DESKTOP;
    const iconSize = Math.round(clamp(src.iconSize ?? base.iconSize, 12, 32));
    const edgePadding = Math.round(clamp(src.edgePadding ?? base.edgePadding, 0, 14));
    const edgeInset = Math.round(clamp(Math.round(edgePadding * 0.35), 0, 5));
    const outerCushion = Math.round(clamp(Math.round(edgePadding * 0.85) + 5, 4, 16));
    const derivedWidth = Math.round(clamp(edgeInset + iconSize + 4 + outerCushion, 22, 62));

    return {
        mode: src.mode === 'always-open' ? 'always-open' : (src.mode === 'collapsible' ? 'collapsible' : base.mode),
        expanded: typeof src.expanded === 'boolean' ? src.expanded : !!base.expanded,
        autoCollapseAfterClick: typeof src.autoCollapseAfterClick === 'boolean'
            ? src.autoCollapseAfterClick
            : !!base.autoCollapseAfterClick,
        side: src.side === 'left' ? 'left' : (src.side === 'right' ? 'right' : base.side),
        bottom: Math.round(clamp(src.bottom ?? base.bottom, 8, 2400)),
        dockWidth: derivedWidth,
        edgePadding,
        iconSize,
        itemGap: Math.round(clamp(src.itemGap ?? base.itemGap, 2, 24)),
        bgOpacity: Math.round(clamp(src.bgOpacity ?? base.bgOpacity, 0, 1) * 100) / 100,
        borderOpacity: Math.round(clamp(src.borderOpacity ?? base.borderOpacity, 0, 1) * 100) / 100,
        opacity: Math.round(clamp(src.opacity ?? base.opacity, 0.15, 1) * 100) / 100,
    };
}

function hasAnyLegacyProfileField(src) {
    if (!src || typeof src !== 'object') return false;
    return PROFILE_KEYS.some((k) => src[k] !== undefined);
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

    const rawProfiles = src.profiles && typeof src.profiles === 'object' ? src.profiles : null;
    const legacySeed = hasAnyLegacyProfileField(src) ? src : null;

    const desktopProfile = rawProfiles && rawProfiles.desktop
        ? normalizeDockProfile(rawProfiles.desktop, DEFAULT_DOCK_PROFILE_DESKTOP)
        : (legacySeed
            ? normalizeDockProfile(legacySeed, DEFAULT_DOCK_PROFILE_DESKTOP)
            : normalizeDockProfile(DEFAULT_DOCK_PROFILE_DESKTOP, DEFAULT_DOCK_PROFILE_DESKTOP));

    const mobileProfile = rawProfiles && rawProfiles.mobile
        ? normalizeDockProfile(rawProfiles.mobile, DEFAULT_DOCK_PROFILE_MOBILE)
        : (legacySeed
            ? normalizeDockProfile(legacySeed, DEFAULT_DOCK_PROFILE_MOBILE)
            : normalizeDockProfile(DEFAULT_DOCK_PROFILE_MOBILE, DEFAULT_DOCK_PROFILE_MOBILE));

    return {
        collapsedIconKey: src.collapsedIconKey && VECTOR_ICONS[src.collapsedIconKey] ? src.collapsedIconKey : 'dock',
        showManageBtnInDock: src.showManageBtnInDock !== false,
        includeToolboxEntry: !!src.includeToolboxEntry,
        items: deduped,
        profiles: {
            desktop: desktopProfile,
            mobile: mobileProfile,
        },
    };
}

export function getDockProfile(cfg = dockRuntime.config, profileKey = detectDockProfileKey()) {
    const key = profileKey === DOCK_PROFILE_MOBILE ? DOCK_PROFILE_MOBILE : DOCK_PROFILE_DESKTOP;
    const fallback = key === DOCK_PROFILE_MOBILE ? DEFAULT_DOCK_PROFILE_MOBILE : DEFAULT_DOCK_PROFILE_DESKTOP;
    const profiles = cfg && cfg.profiles && typeof cfg.profiles === 'object' ? cfg.profiles : null;
    return normalizeDockProfile(profiles ? profiles[key] : cfg, fallback);
}

export const dockRuntime = {
    initialized: false,
    config: normalizeDockConfig(DEFAULT_DOCK_CONFIG),
    lastProfileKey: DOCK_PROFILE_DESKTOP,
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
    dockRuntime.lastProfileKey = detectDockProfileKey();
    return dockRuntime.config;
}

export function saveDockConfig(nextPartial = null, targetProfileKey = null) {
    const activeKey = targetProfileKey === DOCK_PROFILE_MOBILE || targetProfileKey === DOCK_PROFILE_DESKTOP
        ? targetProfileKey
        : detectDockProfileKey();

    if (nextPartial && typeof nextPartial === 'object') {
        const sharedPatch = {};
        const profilePatch = {};

        Object.keys(nextPartial).forEach((k) => {
            if (k === 'profiles') {
                sharedPatch.profiles = nextPartial.profiles;
            } else if (PROFILE_KEYS.includes(k)) {
                profilePatch[k] = nextPartial[k];
            } else {
                sharedPatch[k] = nextPartial[k];
            }
        });

        const baseProfiles = dockRuntime.config.profiles || {
            desktop: { ...DEFAULT_DOCK_PROFILE_DESKTOP },
            mobile: { ...DEFAULT_DOCK_PROFILE_MOBILE },
        };
        const mergedProfiles = {
            desktop: { ...(sharedPatch.profiles?.desktop || baseProfiles.desktop) },
            mobile: { ...(sharedPatch.profiles?.mobile || baseProfiles.mobile) },
        };
        if (Object.keys(profilePatch).length > 0) {
            mergedProfiles[activeKey] = Object.assign({}, mergedProfiles[activeKey], profilePatch);
        }

        dockRuntime.config = normalizeDockConfig(
            Object.assign({}, dockRuntime.config, sharedPatch, { profiles: mergedProfiles })
        );
    } else {
        dockRuntime.config = normalizeDockConfig(dockRuntime.config);
    }

    try {
        setModuleData(FLOATING_DOCK_UNIFIED_KEY, dockRuntime.config);
    } catch (e) {}
    return dockRuntime.config;
}

export function saveDockProfileConfig(profilePatch, targetProfileKey = detectDockProfileKey()) {
    return saveDockConfig(profilePatch, targetProfileKey);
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
    let storage = null;
    try {
        storage = getStWin().localStorage || window.localStorage;
    } catch (e) {}
    if (!storage) return { count: 0, bytes: 0 };
    return removeLocalStorageKeysWithBytes([FLOATING_DOCK_STORAGE_KEY], storage);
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
