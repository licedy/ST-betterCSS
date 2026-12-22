import { getCoreConfig, updateCoreConfig } from './storage-hub.js';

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
    enableFontManager: true,
    enableCssTemplates: true,
    enableFloatingDock: true,
    enableAvatarStudio: true,
    moduleEnabled: {
        bgm: true,
        'css-editor': true,
        'font-manager': true,
        'css-templates': true,
        'floating-dock': true,
        'avatar-studio': true,
    },
    lastActiveTool: 'bgm',
    uiThemeMode: 'theme',
};

const LEGACY_FLAG_TO_MODULE_ID = {
    enableBgm: 'bgm',
    enableCssEditor: 'css-editor',
    enableFontManager: 'font-manager',
    enableCssTemplates: 'css-templates',
    enableFloatingDock: 'floating-dock',
    enableAvatarStudio: 'avatar-studio',
};

function normalizeUiThemeMode(val) {
    return val === 'day' || val === 'night' || val === 'theme' ? val : '';
}

export function loadModuleSettings() {
    try {
        const core = getCoreConfig();
        const enabledMap = Object.assign({}, DEFAULT_MODULE_SETTINGS.moduleEnabled, core.moduleEnabled || {});
        return {
            enableBgm: enabledMap.bgm !== false,
            enableCssEditor: enabledMap['css-editor'] !== false,
            enableFontManager: enabledMap['font-manager'] !== false,
            enableCssTemplates: enabledMap['css-templates'] !== false,
            enableFloatingDock: enabledMap['floating-dock'] !== false,
            enableAvatarStudio: enabledMap['avatar-studio'] !== false,
            moduleEnabled: enabledMap,
            lastActiveTool: typeof core.lastActiveTool === 'string' && core.lastActiveTool ? core.lastActiveTool : 'bgm',
            uiThemeMode: normalizeUiThemeMode(core.uiThemeMode) || 'theme',
        };
    } catch (e) {
        return {
            ...DEFAULT_MODULE_SETTINGS,
            moduleEnabled: { ...DEFAULT_MODULE_SETTINGS.moduleEnabled },
        };
    }
}

export function saveModuleSettings(nextSettings) {
    try {
        if (!nextSettings || typeof nextSettings !== 'object') return;
        updateCoreConfig((core) => {
            const nextMap = Object.assign({}, DEFAULT_MODULE_SETTINGS.moduleEnabled, core.moduleEnabled || {});

            if (nextSettings.moduleEnabled && typeof nextSettings.moduleEnabled === 'object') {
                Object.keys(nextSettings.moduleEnabled).forEach((id) => {
                    nextMap[id] = nextSettings.moduleEnabled[id] !== false;
                });
            }

            Object.keys(LEGACY_FLAG_TO_MODULE_ID).forEach((legacyKey) => {
                if (Object.prototype.hasOwnProperty.call(nextSettings, legacyKey)) {
                    const modId = LEGACY_FLAG_TO_MODULE_ID[legacyKey];
                    nextMap[modId] = nextSettings[legacyKey] !== false;
                }
            });

            core.moduleEnabled = nextMap;

            if (typeof nextSettings.lastActiveTool === 'string' && nextSettings.lastActiveTool) {
                core.lastActiveTool = nextSettings.lastActiveTool;
            }

            const mode = normalizeUiThemeMode(nextSettings.uiThemeMode);
            if (mode) {
                core.uiThemeMode = mode;
            }

            return core;
        });
    } catch (e) {}
}

export function getModuleEnabledFlag(moduleId, settings = null, defaultEnabled = true) {
    const s = settings || loadModuleSettings();
    if (s.moduleEnabled && Object.prototype.hasOwnProperty.call(s.moduleEnabled, moduleId)) {
        return s.moduleEnabled[moduleId] !== false;
    }
    switch (moduleId) {
        case 'bgm': return s.enableBgm !== false;
        case 'css-editor': return s.enableCssEditor !== false;
        case 'font-manager': return s.enableFontManager !== false;
        case 'css-templates': return s.enableCssTemplates !== false;
        case 'floating-dock': return s.enableFloatingDock !== false;
        case 'avatar-studio': return s.enableAvatarStudio !== false;
        default: return defaultEnabled !== false;
    }
}

export function setModuleEnabledFlag(moduleId, enabled) {
    if (!moduleId) return;
    updateCoreConfig((core) => {
        if (!core.moduleEnabled || typeof core.moduleEnabled !== 'object') {
            core.moduleEnabled = { ...DEFAULT_MODULE_SETTINGS.moduleEnabled };
        }
        core.moduleEnabled[moduleId] = Boolean(enabled);
        return core;
    });
}
