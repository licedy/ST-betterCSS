// 美化工具箱轻量级统一注册表、事件总线、顶部互切导航与状态摘要条
import { getStDoc, getStWin, notify } from './env.js';
import { getPluginModule } from './module-registry.js';
import { isQuickInvertEnabled, toggleQuickInvert } from './quick-invert.js';
import { cycleToolboxUiThemeMode, getToolboxUiThemeLabel } from './theme-sync.js';
import { escapeHtml, getModuleEnabledFlag, loadModuleSettings, saveModuleSettings } from './utils.js';

const TOOLBOX_NAV_STYLE_ID = 'stbc-toolbox-nav-styles';
const toolsMap = new Map();
const statusProviders = new Map();
const eventListeners = new Map();

export const TOOLBOX_ORDER = ['bgm', 'font-manager', 'css-templates'];

export function registerToolboxModule(toolDef) {
    if (!toolDef || !toolDef.id) return;
    toolsMap.set(toolDef.id, toolDef);
}

export function getToolboxModules() {
    const ordered = [];
    const seen = new Set();
    TOOLBOX_ORDER.forEach((id) => {
        if (toolsMap.has(id)) {
            ordered.push(toolsMap.get(id));
            seen.add(id);
        }
    });
    for (const [id, def] of toolsMap.entries()) {
        if (!seen.has(id)) ordered.push(def);
    }
    return ordered;
}

export function getToolboxModule(id) {
    return toolsMap.get(id) || null;
}

export function registerStatusProvider(moduleId, fn) {
    if (!moduleId || typeof fn !== 'function') return;
    statusProviders.set(moduleId, fn);
}

export function onToolboxEvent(eventName, handler) {
    if (!eventName || typeof handler !== 'function') return () => {};
    if (!eventListeners.has(eventName)) {
        eventListeners.set(eventName, new Set());
    }
    const set = eventListeners.get(eventName);
    set.add(handler);
    return () => {
        set.delete(handler);
    };
}

export function emitToolboxEvent(eventName, payload = {}) {
    const set = eventListeners.get(eventName);
    if (set && set.size > 0) {
        set.forEach((fn) => {
            try {
                fn(payload);
            } catch (e) {
                console.warn('[ST-betterCSS] Event listener error:', eventName, e);
            }
        });
    }
    if (eventName === 'theme-changed' || eventName === 'font-changed' || eventName === 'templates-changed' || eventName === 'status-changed') {
        refreshVisibleStatusStrips();
    }
}

export async function switchToToolboxModule(targetId, options = {}) {
    const target = toolsMap.get(targetId);
    const standalone = !target ? getPluginModule(targetId) : null;
    const resolved = target || standalone;
    if (!resolved || typeof resolved.open !== 'function') return;

    const settings = loadModuleSettings();
    if (!getModuleEnabledFlag(targetId, settings, resolved.defaultEnabled !== false)) {
        notify('info', `模块「${resolved.shortLabel || resolved.label || resolved.name || targetId}」当前未启用，可在扩展设置中开启`);
        return;
    }

    if (target) {
        saveModuleSettings({ lastActiveTool: targetId });
    }

    // 切换工具时，温和收起/关闭其它已打开的工具窗口，保持桌面与移动端视野清爽
    for (const [id, tool] of toolsMap.entries()) {
        if (id !== targetId && typeof tool.hide === 'function') {
            try {
                tool.hide();
            } catch (e) {}
        }
    }

    if (standalone && typeof standalone.init === 'function') {
        await standalone.init();
    }
    await resolved.open(options);
    refreshVisibleStatusStrips();
}

export async function openLastOrDefaultToolboxModule() {
    const settings = loadModuleSettings();
    const candidates = [settings.lastActiveTool, ...TOOLBOX_ORDER];
    for (const id of candidates) {
        if (id && toolsMap.has(id) && getModuleEnabledFlag(id, settings)) {
            await switchToToolboxModule(id);
            return;
        }
    }
    notify('warning', '美化工具箱所有子模块均已关闭，请在扩展设置中至少启用一个模块');
}

export function buildToolboxStatusSummaryText() {
    const parts = [];
    const themeName = (() => {
        try {
            const stDoc = getStDoc();
            const sel = stDoc.getElementById('themes');
            if (sel) {
                const opt = sel.options && sel.options[sel.selectedIndex];
                const raw = (sel.value || (opt && opt.text) || '').trim();
                if (raw) return raw.replace(/\.(css|less|json)$/i, '');
            }
        } catch (e) {}
        return '默认主题';
    })();

    parts.push(`美化:${themeName}`);

    const order = ['bgm', 'font-manager', 'css-templates'];
    order.forEach((id) => {
        const fn = statusProviders.get(id);
        if (!fn) return;
        try {
            const text = fn();
            if (text) parts.push(text);
        } catch (e) {}
    });

    return parts.join(' · ');
}

export function refreshVisibleStatusStrips() {
    try {
        const stDoc = getStDoc();
        const strips = stDoc.querySelectorAll('.stbc-toolbox-status-text');
        if (!strips || strips.length === 0) return;

        let anyVisible = false;
        strips.forEach((el) => {
            if (el.offsetParent !== null) anyVisible = true;
        });
        if (!anyVisible) return;

        const text = buildToolboxStatusSummaryText();
        strips.forEach((el) => {
            if (el.offsetParent !== null && el.textContent !== text) {
                el.textContent = text;
                el.title = text;
            }
        });
    } catch (e) {}
}

export function ensureToolboxNavStyles() {
    const stDoc = getStDoc();
    if (!stDoc) return;
    if (stDoc.getElementById(TOOLBOX_NAV_STYLE_ID)) return;

    const style = stDoc.createElement('style');
    style.id = TOOLBOX_NAV_STYLE_ID;
    style.textContent = `
        .stbc-toolbox-nav-wrap {
            display: flex !important;
            flex-direction: column !important;
            padding: 6px 10px !important;
            background: var(--bgm-subtle-bg, rgba(128,128,128,0.08)) !important;
            border-bottom: 1px solid var(--bgm-border, rgba(128,128,128,0.22)) !important;
            flex-shrink: 0 !important;
            box-sizing: border-box !important;
        }
        .stbc-toolbox-tabs {
            display: flex !important;
            align-items: center !important;
            gap: 5px !important;
            width: 100% !important;
            overflow-x: auto !important;
            scrollbar-width: none !important;
            box-sizing: border-box !important;
        }
        .stbc-toolbox-tabs::-webkit-scrollbar {
            display: none !important;
        }
        .stbc-toolbox-tab {
            flex: 1 1 0 !important;
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            gap: 4px !important;
            min-width: 64px !important;
            height: 28px !important;
            padding: 0 6px !important;
            margin: 0 !important;
            border-radius: 8px !important;
            border: 1px solid var(--bgm-border, rgba(128,128,128,0.25)) !important;
            background: var(--bgm-card-bg, rgba(255,255,255,0.06)) !important;
            color: var(--bgm-subtext, inherit) !important;
            font-size: 11.5px !important;
            font-weight: 600 !important;
            line-height: 1 !important;
            cursor: pointer !important;
            white-space: nowrap !important;
            overflow: hidden !important;
            text-overflow: ellipsis !important;
            box-sizing: border-box !important;
            transition: border-color 0.12s, background 0.12s, color 0.12s !important;
        }
        .stbc-toolbox-tab:hover {
            border-color: var(--bgm-accent, #667eea) !important;
            color: var(--bgm-text, inherit) !important;
        }
        .stbc-toolbox-tab.is-active {
            background: var(--bgm-accent, #667eea) !important;
            color: var(--bgm-accent-fg, #ffffff) !important;
            border-color: transparent !important;
            font-weight: 700 !important;
        }
        .stbc-toolbox-tab.is-disabled {
            opacity: 0.42 !important;
        }
        .stbc-toolbox-tab i {
            font-size: 11px !important;
            flex-shrink: 0 !important;
        }
        .stbc-toolbox-tab span {
            overflow: hidden !important;
            text-overflow: ellipsis !important;
        }
        .stbc-ui-mode-btn {
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            height: 28px !important;
            min-height: 28px !important;
            width: auto !important;
            padding: 0 10px !important;
            margin: 0 !important;
            border-radius: 999px !important;
            border: 1px solid var(--bgm-border, rgba(128,128,128,0.28)) !important;
            background: var(--bgm-card-bg, rgba(255,255,255,0.08)) !important;
            color: var(--bgm-text, inherit) !important;
            font-size: 11.5px !important;
            font-weight: 600 !important;
            line-height: 1 !important;
            cursor: pointer !important;
            white-space: nowrap !important;
            flex-shrink: 0 !important;
            box-sizing: border-box !important;
            transition: border-color 0.15s, background 0.15s, color 0.15s !important;
        }
        .stbc-ui-mode-btn:hover {
            border-color: var(--bgm-accent, #667eea) !important;
            color: var(--bgm-accent, inherit) !important;
        }
        .stbc-quick-invert-icon {
            display: inline-flex !important;
            align-items: center !important;
            justify-content: center !important;
            width: 24px !important;
            height: 24px !important;
            min-width: 24px !important;
            min-height: 24px !important;
            padding: 0 !important;
            margin: 0 !important;
            border-radius: 7px !important;
            border: 1px solid transparent !important;
            background: transparent !important;
            color: var(--bgm-accent, var(--SmartThemeQuoteColor, #667eea)) !important;
            cursor: pointer !important;
            pointer-events: auto !important;
            flex-shrink: 0 !important;
            box-sizing: border-box !important;
            transition: border-color 0.16s, background-color 0.16s, box-shadow 0.16s, transform 0.12s !important;
        }
        .stbc-quick-invert-icon i {
            font-size: 13.5px !important;
            line-height: 1 !important;
            color: inherit !important;
            pointer-events: none !important;
        }
        .stbc-quick-invert-icon:hover {
            background: var(--stbc-hover-bg, rgba(128,128,128,0.10)) !important;
        }
        .stbc-quick-invert-icon:active {
            transform: scale(0.93) !important;
        }
        .stbc-quick-invert-icon.is-inverted {
            border-color: var(--bgm-accent, var(--SmartThemeQuoteColor, #667eea)) !important;
            background: var(--stbc-accent-soft, rgba(102, 126, 234, 0.16)) !important;
            box-shadow: 0 0 0 1.5px var(--stbc-accent-soft, rgba(102, 126, 234, 0.22)), 0 2px 8px var(--stbc-accent-soft-strong, rgba(102, 126, 234, 0.34)) !important;
        }
        .stbc-quick-invert-icon.is-inverted i {
            filter: drop-shadow(0 0 3px var(--stbc-accent-soft-strong, rgba(102, 126, 234, 0.48))) !important;
        }
        .stbc-minimized-pill {
            display: none !important;
            position: fixed !important;
            bottom: 20px;
            right: 16px;
            z-index: 2147483100 !important;
            pointer-events: auto !important;
            cursor: pointer !important;
            user-select: none !important;
            touch-action: none !important;
            background-color: var(--bgm-panel-solid, #2a2a30) !important;
            background-image: linear-gradient(var(--bgm-panel-bg, rgba(42, 42, 48, 0.95)), var(--bgm-panel-bg, rgba(42, 42, 48, 0.95))) !important;
            color: var(--bgm-text, #f1f5f9) !important;
            border: 1.5px solid var(--bgm-accent, var(--SmartThemeQuoteColor, #667eea)) !important;
            border-radius: 999px !important;
            padding: 8px 14px !important;
            box-shadow: 0 8px 25px rgba(0, 0, 0, 0.35) !important;
            align-items: center !important;
            gap: 7px !important;
            font-weight: 700 !important;
            font-size: 12px !important;
            line-height: 1 !important;
            box-sizing: border-box !important;
        }
        .stbc-minimized-pill i {
            color: var(--bgm-accent, var(--SmartThemeQuoteColor, #667eea)) !important;
            font-size: 12.5px !important;
        }
        .stbc-minimized-pill-badge {
            background: var(--bgm-accent, var(--SmartThemeQuoteColor, #667eea)) !important;
            color: var(--bgm-accent-fg, #ffffff) !important;
            font-size: 11px !important;
            padding: 2px 7px !important;
            border-radius: 999px !important;
            font-weight: 600 !important;
        }
        @media (max-width: 480px) {
            .stbc-toolbox-nav-wrap {
                padding: 5px 8px !important;
            }
            .stbc-toolbox-tab {
                height: 26px !important;
                font-size: 11px !important;
                padding: 0 3px !important;
                gap: 3px !important;
            }
            .stbc-toolbox-tab i {
                font-size: 10.5px !important;
            }
            .stbc-ui-mode-btn {
                height: 26px !important;
                min-height: 26px !important;
                padding: 0 8px !important;
                font-size: 11px !important;
            }
        }
    `;
    (stDoc.head || stDoc.documentElement).appendChild(style);
}

export function buildToolboxThemeModeButtonHtml() {
    ensureToolboxNavStyles();
    const modeLabel = escapeHtml(getToolboxUiThemeLabel());
    return `<button type="button" class="stbc-ui-mode-btn" title="切换工具箱全局外观：跟随美化 / 日间护眼 / 夜间护眼">${modeLabel}</button>`;
}

export function createToolboxThemeModeButtonEl() {
    ensureToolboxNavStyles();
    const stDoc = getStDoc();
    const btn = stDoc.createElement('button');
    btn.type = 'button';
    btn.className = 'stbc-ui-mode-btn';
    btn.title = '切换工具箱全局外观：跟随美化 / 日间护眼 / 夜间护眼';
    btn.textContent = getToolboxUiThemeLabel();
    btn.dataset.stbcModeBound = '1';
    btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        cycleToolboxUiThemeMode();
    });
    return btn;
}

export function buildToolboxNavBarHtml(activeId) {
    ensureToolboxNavStyles();
    const settings = loadModuleSettings();
    const modules = getToolboxModules();
    const tabsHtml = modules
        .map((m) => {
            const isActive = m.id === activeId;
            const isEnabled = getModuleEnabledFlag(m.id, settings);
            const label = escapeHtml(m.shortLabel || m.label || m.id);
            const icon = escapeHtml(m.icon || 'fa-solid fa-wand-magic-sparkles');
            const title = escapeHtml(isEnabled ? `切换到 ${m.label || label}` : `${m.label || label}（未启用）`);
            return `<button type="button" class="stbc-toolbox-tab ${isActive ? 'is-active' : ''} ${isEnabled ? '' : 'is-disabled'}" data-stbc-tool="${escapeHtml(m.id)}" title="${title}"><i class="${icon}"></i><span>${label}</span></button>`;
        })
        .join('');

    return `<div class="stbc-toolbox-nav-wrap" data-stbc-active="${escapeHtml(activeId)}"><div class="stbc-toolbox-tabs">${tabsHtml}</div></div>`;
}

export function createToolboxNavBarEl(activeId, options = {}) {
    const stDoc = getStDoc();
    const temp = stDoc.createElement('div');
    temp.innerHTML = buildToolboxNavBarHtml(activeId, options);
    const navEl = temp.firstElementChild;
    if (navEl) {
        bindToolboxNavBarEvents(navEl, activeId);
    }
    return navEl;
}

export function bindToolboxNavBarEvents(containerEl, currentId) {
    if (!containerEl) return;
    const buttons = containerEl.querySelectorAll('.stbc-toolbox-tab[data-stbc-tool]');
    buttons.forEach((btn) => {
        if (btn.dataset.stbcTabBound === '1') return;
        btn.dataset.stbcTabBound = '1';
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const targetId = btn.getAttribute('data-stbc-tool');
            if (!targetId || targetId === currentId) return;
            switchToToolboxModule(targetId);
        });
    });
    const modeBtns = containerEl.querySelectorAll('.stbc-ui-mode-btn');
    modeBtns.forEach((btn) => {
        if (btn.dataset.stbcModeBound === '1') return;
        btn.dataset.stbcModeBound = '1';
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            cycleToolboxUiThemeMode();
        });
    });
    const invertBtns = containerEl.querySelectorAll('.stbc-quick-invert-icon');
    invertBtns.forEach((btn) => {
        if (btn.dataset.stbcInvertBound === '1') return;
        btn.dataset.stbcInvertBound = '1';
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            toggleQuickInvert(false);
        });
    });
}

export function buildQuickInvertIconBtnHtml(iconClass) {
    ensureToolboxNavStyles();
    const active = isQuickInvertEnabled();
    const tip = active
        ? '快捷反色已开启（点击关闭，不改动美化配方）'
        : '点击开启全局快捷反色（日间/夜间速切，不保存为配方）';
    return `<button type="button" class="stbc-quick-invert-icon${active ? ' is-inverted' : ''}" aria-pressed="${active ? 'true' : 'false'}" title="${escapeHtml(tip)}"><i class="${escapeHtml(iconClass)}"></i></button>`;
}

export function createQuickInvertIconBtnEl(iconClass) {
    ensureToolboxNavStyles();
    const stDoc = getStDoc();
    const active = isQuickInvertEnabled();
    const btn = stDoc.createElement('button');
    btn.type = 'button';
    btn.className = 'stbc-quick-invert-icon' + (active ? ' is-inverted' : '');
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.title = active
        ? '快捷反色已开启（点击关闭，不改动美化配方）'
        : '点击开启全局快捷反色（日间/夜间速切，不保存为配方）';
    btn.innerHTML = `<i class="${escapeHtml(iconClass)}"></i>`;
    btn.dataset.stbcInvertBound = '1';
    btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleQuickInvert(false);
    });
    return btn;
}

export function createMinimizedPillEl({ id, iconClass, label, onRestore }) {
    ensureToolboxNavStyles();
    const stDoc = getStDoc();
    const stWin = getStWin();
    const pill = stDoc.createElement('div');
    if (id) pill.id = id;
    pill.className = 'stbc-minimized-pill';
    pill.title = '点击展开恢复窗口（也可按住拖动位置）';
    pill.innerHTML = `<i class="${escapeHtml(iconClass)}"></i><span>${escapeHtml(label)}</span><span class="stbc-minimized-pill-badge">展开</span>`;

    let dragMoved = false;
    let suppressClickUntil = 0;

    pill.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        const pointerId = e.pointerId;
        dragMoved = false;
        let captured = false;
        const startX = e.clientX || 0;
        const startY = e.clientY || 0;
        const rect = pill.getBoundingClientRect();
        const offsetX = startX - rect.left;
        const offsetY = startY - rect.top;

        const cleanup = (ev) => {
            stWin.removeEventListener('pointermove', onMove, true);
            stWin.removeEventListener('pointerup', onUp, true);
            stWin.removeEventListener('pointercancel', onCancel, true);
            if (captured && pill.releasePointerCapture && ev && ev.pointerId !== undefined) {
                try { pill.releasePointerCapture(ev.pointerId); } catch (err) {}
            }
            captured = false;
        };

        const onMove = (ev) => {
            if (pointerId !== undefined && ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
            const cx = ev.clientX || 0;
            const cy = ev.clientY || 0;
            if (!dragMoved && (Math.abs(cx - startX) > 6 || Math.abs(cy - startY) > 6)) {
                dragMoved = true;
                if (pill.setPointerCapture && ev.pointerId !== undefined) {
                    try {
                        pill.setPointerCapture(ev.pointerId);
                        captured = true;
                    } catch (err) {}
                }
            }
            if (dragMoved) {
                pill.style.right = 'auto';
                pill.style.bottom = 'auto';
                const vw = stWin.innerWidth || window.innerWidth;
                const vh = stWin.innerHeight || window.innerHeight;
                pill.style.left = Math.max(8, Math.min(vw - rect.width - 8, cx - offsetX)) + 'px';
                pill.style.top = Math.max(8, Math.min(vh - rect.height - 8, cy - offsetY)) + 'px';
            }
        };

        const onUp = (ev) => {
            if (pointerId !== undefined && ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
            cleanup(ev);
            if (!dragMoved) {
                suppressClickUntil = Date.now() + 350;
                if (typeof onRestore === 'function') onRestore(ev);
            }
        };

        const onCancel = (ev) => {
            if (pointerId !== undefined && ev.pointerId !== undefined && ev.pointerId !== pointerId) return;
            cleanup(ev);
        };

        stWin.addEventListener('pointermove', onMove, true);
        stWin.addEventListener('pointerup', onUp, true);
        stWin.addEventListener('pointercancel', onCancel, true);
    });

    pill.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (Date.now() < suppressClickUntil || dragMoved) return;
        if (typeof onRestore === 'function') onRestore(e);
    });

    return pill;
}
