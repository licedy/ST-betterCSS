// 统一主题/美化监听总控：合并多个子模块的重复监听与轮询，一次切换联动全插件
import { getJq, getStContext, getStDoc, getStWin } from './env.js';
import { refreshPluginUiThemeFromCurrentSt } from './theme-sync.js';
import { emitToolboxEvent } from './toolbox.js';
import { normalizeThemeKey } from './utils.js';

const subscribers = new Map();
let hubInitialized = false;
let lastKnownThemeKey = '';
let pollTimer = null;
let chatChangedHandler = null;
let settleTimers = [];

export function getCurrentStThemeName() {
    const stDoc = getStDoc();
    try {
        const sel = stDoc.getElementById('themes') || stDoc.querySelector('#themes, select[name="theme"], #ui_preset_select');
        if (sel) {
            const rawVal = sel.value || '';
            const optText = sel.options && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex].text : '';
            const cleaned = normalizeThemeKey(String(rawVal || optText || ''));
            if (cleaned) return cleaned;
        }
    } catch (e) {}
    return 'Default';
}

export function getAvailableStThemes() {
    const stDoc = getStDoc();
    const seen = new Set();
    const list = [];
    try {
        const sel = stDoc.getElementById('themes') || stDoc.querySelector('#themes, select[name="theme"], #ui_preset_select');
        if (sel && sel.options) {
            Array.from(sel.options).forEach((opt) => {
                const rawValue = String(opt.value || '').trim();
                const rawLabel = String(opt.textContent || opt.text || rawValue).trim();
                const cleanKey = normalizeThemeKey(rawValue || rawLabel);
                if (!cleanKey || seen.has(cleanKey)) return;
                seen.add(cleanKey);
                list.push({
                    value: rawValue || rawLabel,
                    label: rawLabel || rawValue,
                    key: cleanKey,
                });
            });
        }
    } catch (e) {}
    return list;
}

export function subscribeThemeChange(id, handler) {
    if (!id || typeof handler !== 'function') return () => {};
    subscribers.set(id, handler);
    return () => {
        subscribers.delete(id);
    };
}

export function unsubscribeThemeChange(id) {
    subscribers.delete(id);
}

function clearSettleTimers() {
    settleTimers.forEach((t) => clearTimeout(t));
    settleTimers = [];
}

function dispatchThemeChange(nextThemeKey, reason = 'change', force = false) {
    const clean = normalizeThemeKey(nextThemeKey) || getCurrentStThemeName();
    if (!force && clean === lastKnownThemeKey) return;

    const prevThemeKey = lastKnownThemeKey;
    lastKnownThemeKey = clean;

    clearSettleTimers();
    refreshPluginUiThemeFromCurrentSt(true);

    subscribers.forEach((handler, id) => {
        try {
            handler({ themeName: clean, prevThemeName: prevThemeKey, reason });
        } catch (e) {
            console.warn('[ST-betterCSS] theme-hub subscriber error:', id, e);
        }
    });

    emitToolboxEvent('theme-changed', { themeName: clean, prevThemeName: prevThemeKey, reason });

    // 等酒馆异步加载完新主题外部 CSS 文件后，二次刷新原生颜色采样缓存
    const t1 = setTimeout(() => {
        refreshPluginUiThemeFromCurrentSt(true);
    }, 180);
    const t2 = setTimeout(() => {
        refreshPluginUiThemeFromCurrentSt(true);
        emitToolboxEvent('status-changed', { source: 'theme-hub' });
    }, 520);
    settleTimers.push(t1, t2);
}

export function notifyThemeChangeNow(reason = 'manual', force = false) {
    const cur = getCurrentStThemeName();
    dispatchThemeChange(cur, reason, force);
}

export function initThemeHub() {
    if (hubInitialized) return;
    hubInitialized = true;

    const stDoc = getStDoc();
    const $ = getJq();
    lastKnownThemeKey = getCurrentStThemeName();
    refreshPluginUiThemeFromCurrentSt();

    if ($) {
        $(stDoc)
            .off('change.stbcThemeHub', '#themes, select[name="theme"], #ui_preset_select')
            .on('change.stbcThemeHub', '#themes, select[name="theme"], #ui_preset_select', function () {
                const raw = $(this).val() || $(this).find('option:selected').text();
                dispatchThemeChange(String(raw || ''), 'select-change', false);
            });
    }

    try {
        const ctx = getStContext();
        if (ctx && ctx.eventSource && ctx.event_types && ctx.event_types.CHAT_CHANGED) {
            chatChangedHandler = () => {
                [90, 360].forEach((delay) => {
                    setTimeout(() => {
                        const cur = getCurrentStThemeName();
                        if (cur && cur !== lastKnownThemeKey) {
                            dispatchThemeChange(cur, 'chat-changed', false);
                        }
                    }, delay);
                });
            };
            ctx.eventSource.on(ctx.event_types.CHAT_CHANGED, chatChangedHandler);
        }
    } catch (e) {}

    // 全局唯一轻量轮询兜底（仅读取一个 select.value 字符串，零性能压力）
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
        const cur = getCurrentStThemeName();
        if (cur && cur !== lastKnownThemeKey) {
            dispatchThemeChange(cur, 'poll', false);
        }
    }, 1200);
}

export function teardownThemeHub() {
    if (!hubInitialized) return;
    hubInitialized = false;
    clearSettleTimers();

    if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
    }

    const $ = getJq();
    const stDoc = getStDoc();
    if ($) {
        $(stDoc).off('.stbcThemeHub');
    }

    try {
        const ctx = getStContext();
        if (ctx && ctx.eventSource && ctx.event_types && ctx.event_types.CHAT_CHANGED && chatChangedHandler && typeof ctx.eventSource.removeListener === 'function') {
            ctx.eventSource.removeListener(ctx.event_types.CHAT_CHANGED, chatChangedHandler);
        }
    } catch (e) {}
    chatChangedHandler = null;
    subscribers.clear();
}
