import { MODULE_SETTINGS_KEY } from './version.js';
import { getStWin } from './env.js';

export function escapeRegExp(string) {
    return String(string).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function escapeHtml(unsafe) {
    if (typeof unsafe !== 'string') return unsafe;
    return unsafe
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

export function normalizeThemeKey(rawName) {
    if (!rawName || typeof rawName !== 'string') return '';
    return rawName.trim().replace(/\.(css|less|json)$/i, '').trim();
}

export function removeAllElementsById(doc, elementId) {
    if (!doc || !elementId) return;
    try {
        const list = doc.querySelectorAll(`[id="${elementId}"]`);
        list.forEach((el) => {
            if (el && el.parentNode) el.parentNode.removeChild(el);
        });
    } catch (e) {}
}

export function upsertSingleStyleTag(doc, styleId, cssText, themeAttr = '') {
    if (!doc || !styleId) return null;
    try {
        const existing = Array.from(doc.querySelectorAll(`[id="${styleId}"]`));
        while (existing.length > 1) {
            const dup = existing.pop();
            if (dup && dup.parentNode) dup.parentNode.removeChild(dup);
        }
        let styleEl = existing[0] || null;
        if (!styleEl) {
            styleEl = doc.createElement('style');
            styleEl.id = styleId;
        }
        if (themeAttr) {
            styleEl.setAttribute('data-bgm-theme', themeAttr);
        }
        if (styleEl.textContent !== cssText) {
            styleEl.textContent = cssText;
        }
        const targetParent = doc.body || doc.head || doc.documentElement;
        if (targetParent && (styleEl.parentNode !== targetParent || targetParent.lastElementChild !== styleEl)) {
            targetParent.appendChild(styleEl);
        }
        return styleEl;
    } catch (e) {
        return null;
    }
}

export const DEFAULT_MODULE_SETTINGS = {
    enableBgm: true,
    enableCssEditor: true,
};

export function loadModuleSettings() {
    try {
        const storage = getStWin().localStorage || window.localStorage;
        const raw = storage.getItem(MODULE_SETTINGS_KEY);
        if (!raw) return { ...DEFAULT_MODULE_SETTINGS };
        const parsed = JSON.parse(raw);
        return {
            enableBgm: parsed.enableBgm !== false,
            enableCssEditor: parsed.enableCssEditor !== false,
        };
    } catch (e) {
        return { ...DEFAULT_MODULE_SETTINGS };
    }
}

export function saveModuleSettings(nextSettings) {
    try {
        const storage = getStWin().localStorage || window.localStorage;
        storage.setItem(MODULE_SETTINGS_KEY, JSON.stringify({
            enableBgm: nextSettings.enableBgm !== false,
            enableCssEditor: nextSettings.enableCssEditor !== false,
        }));
    } catch (e) {}
}
