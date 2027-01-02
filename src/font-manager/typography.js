import { getStDoc, getStWin, notify } from '../shared/env.js';
import { isLocalThemeRestorePending, onLocalThemeRestoreSettled } from '../shared/local-theme-memory.js';
import { getAvailableStThemes, getCurrentStThemeName } from '../shared/theme-hub.js';
import { emitToolboxEvent } from '../shared/toolbox.js';
import { FM_DEFAULT_CONFIG, FM_TYPO_STYLE_ID } from './constants.js';
import { fmState } from './state.js';
import { ensureLocalFontMounted, getFontDisplayName, saveCurrentSettingsToStorage } from './storage.js';

export function getAvailableTavernThemes() {
    return getAvailableStThemes().map((item) => item.label || item.key);
}

export function getCurrentTavernThemeName() {
    return getCurrentStThemeName() || '默认主题';
}

export function findMatchedSchemeForTheme(themeName) {
    const cleanTheme = (themeName || '').trim().toLowerCase();
    if (!cleanTheme) return null;
    for (let i = 0; i < fmState.schemes.length; i++) {
        const sc = fmState.schemes[i];
        if (!Array.isArray(sc.linkedThemes) || sc.linkedThemes.length === 0) continue;
        for (let j = 0; j < sc.linkedThemes.length; j++) {
            const linked = (sc.linkedThemes[j] || '').trim().toLowerCase();
            if (!linked) continue;
            if (cleanTheme === linked || cleanTheme.indexOf(linked) !== -1 || linked.indexOf(cleanTheme) !== -1) {
                return sc;
            }
        }
    }
    return null;
}

export function getEffectiveFontName() {
    if (fmState.config.activeFont && fmState.config.activeFont.trim()) {
        return {
            fontName: fmState.config.activeFont.trim(),
            sourceLabel: '当前启用',
        };
    }
    if (fmState.globalFallbackEnabled && fmState.globalFallbackFont && fmState.globalFallbackFont.trim()) {
        return {
            fontName: fmState.globalFallbackFont.trim(),
            sourceLabel: '兜底字体',
        };
    }
    return {
        fontName: '',
        sourceLabel: '美化原生',
    };
}

export function applyAllTypographyAndFonts() {
    const stDoc = getStDoc();
    if (!stDoc) return;

    const cfg = fmState.config;
    const htmlEl = stDoc.documentElement;
    const eff = getEffectiveFontName();
    const isLightweight = Boolean(fmState.lightweightPerfMode);

    // 若切换到了尚未挂载的本地字体，立即从 IndexedDB 单键按需挂载
    if (
        eff.fontName &&
        !fmState.mountedBlobUrls.has(eff.fontName) &&
        Array.isArray(fmState.localFonts) &&
        fmState.localFonts.some((f) => f && f.fontName === eff.fontName)
    ) {
        ensureLocalFontMounted(eff.fontName);
    }

    // 排版默认绝不改动酒馆 UI 字号；同时清除旧版可能残留在 html 上的 --mainFontWeight，避免污染聊天正文 .mes_text
    try {
        htmlEl.style.removeProperty('--mainFontSize');
        htmlEl.style.removeProperty('--mainFontWeight');
    } catch (e) {}

    let cssRules = '';

    // 1. 全局字体（仅 font-family，与 UI/正文字重完全解耦；工具箱四个界面统一生效，仅保留字体库每行预览项各自字体）
    if (eff.fontName) {
        const safeFont = eff.fontName.replace(/"/g, '\\"');
        const fontRule = `font-family: "${safeFont}", sans-serif !important;`;
        if (isLightweight) {
            cssRules += `
html body,
html body :where(#sheld, #chat, .mes_text, #top-settings-holder, #left-nav-panel, #right-nav-panel, #send_form, #extensionsMenu, .drawer-content, .popup, dialog, input, textarea, select, code, pre, .hljs, #bgm-modal-overlay, #fm-pro-modal-overlay, #ctm-modal-overlay, #quick-css-panel-overlay, #stbc-avatar-hub-overlay, #stbc-dock-manager-overlay),
html body button:not(.fa, .fas, .far, .fab, [class*="fa-"], [class*="icon"], [class*="material"]) {
  ${fontRule}
}
`;
        } else {
            cssRules += `
html body,
html body *:not(.fa, .fas, .far, .fab, .fm-font-preview, .fm-font-preview *, [class*="fa-"], [class*="icon"], [class*="material"]),
html body code,
html body pre,
html body .hljs,
html body input,
html body textarea {
  ${fontRule}
}
`;
        }
    }

    // 2. 独立「UI 字体粗细」（显式避开 #sheld / #chat / .mes / .mes_block / .mes_text 及其内部所有元素，工具箱四个界面统一生效）
    if (cfg.uiFontWeight !== null && cfg.uiFontWeight !== undefined && !isNaN(Number(cfg.uiFontWeight))) {
        const uiWeight = Number(cfg.uiFontWeight);
        if (isLightweight) {
            cssRules += `
html body :where(#top-settings-holder, #left-nav-panel, #right-nav-panel, #extensionsMenu, .drawer-content, .popup, #bgm-modal-overlay, #fm-pro-modal-overlay, #ctm-modal-overlay, #quick-css-panel-overlay, #stbc-avatar-hub-overlay, #stbc-dock-manager-overlay),
html body :where(#top-settings-holder, #left-nav-panel, #right-nav-panel, #send_form, #extensionsMenu, .drawer-content) :where(input, textarea, select, label, span, a, button:not(.fa, .fas, .far, .fab, [class*="fa-"], [class*="icon"], [class*="material"])) {
  font-weight: ${uiWeight} !important;
}
`;
        } else {
            cssRules += `
html body *:not(#sheld, #chat, .mes, .mes_block, .mes_text, .mes_text *, .fa, .fas, .far, .fab, [class*="fa-"], [class*="icon"], [class*="material"]),
html body input:not(.mes_text *),
html body textarea:not(.mes_text *) {
  font-weight: ${uiWeight} !important;
}
`;
        }
    }

    // 3. 独立「正文排版布局」（仅精准作用于聊天正文 .mes_text，绝不污染酒馆 UI 布局）
    const bodyTypoProps = [];
    if (cfg.bodyFontSize !== null && cfg.bodyFontSize !== undefined && !isNaN(Number(cfg.bodyFontSize))) {
        bodyTypoProps.push(`font-size: ${Number(cfg.bodyFontSize)}px !important;`);
    }
    if (cfg.letterSpacing !== null && cfg.letterSpacing !== undefined && !isNaN(Number(cfg.letterSpacing))) {
        bodyTypoProps.push(`letter-spacing: ${Number(cfg.letterSpacing)}em !important;`);
    }
    if (cfg.lineHeight !== null && cfg.lineHeight !== undefined && !isNaN(Number(cfg.lineHeight))) {
        bodyTypoProps.push(`line-height: ${Number(cfg.lineHeight)} !important;`);
    }
    if (cfg.bodyFontWeight !== null && cfg.bodyFontWeight !== undefined && !isNaN(Number(cfg.bodyFontWeight))) {
        bodyTypoProps.push(`font-weight: ${Number(cfg.bodyFontWeight)} !important;`);
    }

    if (bodyTypoProps.length > 0) {
        const propsStr = bodyTypoProps.join('\n  ');
        if (isLightweight) {
            cssRules += `
html body #chat .mes .mes_block .mes_text,
html body #chat .mes .mes_block .mes_text > p,
html body .mes_text {
  ${propsStr}
}
`;
        } else {
            cssRules += `
html body #chat .mes .mes_block .mes_text,
html body #chat .mes .mes_block .mes_text p,
html body #chat .mes .mes_block .mes_text div:not(.code-block, .hljs),
html body #chat .mes .mes_block .mes_text span:not([class*="fa-"], [class*="hljs-"]),
html body #chat .mes .mes_block .mes_text li,
html body #chat .mes .mes_block .mes_text blockquote,
html body #chat .mes .mes_block .mes_text q,
html body #chat .mes .mes_block .mes_text em,
html body #chat .mes .mes_block .mes_text strong,
html body .mes_text,
html body .mes_text p {
  ${propsStr}
}
`;
        }
    }

    // 4. 独立「正文段首缩进」（严格仅作用于 .mes_text 直属纯文本段落 > p，绝不触碰任何美化容器、卡片、状态栏、居中段落、生图/媒体/代码块或非纯文本布局，也绝不对其他元素强写 text-indent: 0）
    if (
        cfg.bodyTextIndent !== null &&
        cfg.bodyTextIndent !== undefined &&
        !isNaN(Number(cfg.bodyTextIndent)) &&
        Number(cfg.bodyTextIndent) >= 0
    ) {
        const indentVal = Number(cfg.bodyTextIndent);
        cssRules += `
html body #chat .mes .mes_block .mes_text > p:not([id], [class], [style], [align]):not(:has(img, picture, div, iframe, video, audio, pre, code, table, svg, canvas, figure, details, summary, hr, center, button, input, select, textarea, section, article, header, footer, nav, aside, main, form, fieldset, blockquote, ul, ol, dl, h1, h2, h3, h4, h5, h6, object, embed, style, script)) {
  text-indent: ${indentVal}em !important;
}
`;
    }

    let typoStyleEl = stDoc.getElementById(FM_TYPO_STYLE_ID);
    const trimmed = cssRules.trim();
    if (trimmed) {
        if (!typoStyleEl) {
            typoStyleEl = stDoc.createElement('style');
            typoStyleEl.id = FM_TYPO_STYLE_ID;
            (stDoc.head || stDoc.documentElement).appendChild(typoStyleEl);
        }
        if (typoStyleEl.textContent !== trimmed) {
            typoStyleEl.textContent = trimmed;
        }
        // 确保位于 head 末尾以维持最高优先级，避免被主题或模板覆盖失效
        const parent = stDoc.head || stDoc.documentElement;
        if (parent && parent.lastElementChild !== typoStyleEl) {
            parent.appendChild(typoStyleEl);
        }
    } else if (typoStyleEl && typoStyleEl.parentNode) {
        typoStyleEl.parentNode.removeChild(typoStyleEl);
    }

    emitToolboxEvent('font-changed', {
        activeFont: eff.fontName,
        sourceLabel: eff.sourceLabel,
    });
}

export function applySchemeObject(sc, isAutoThemeSwitch = false, onRenderCallback = null) {
    if (!sc || !sc.config) return;
    fmState.activeSchemeId = sc.id;
    fmState.wasAutoLinkedScheme = isAutoThemeSwitch;

    if (fmState.schemeFontOnly) {
        fmState.config.activeFont = sc.config.activeFont || '';
    } else {
        fmState.config = Object.assign({}, FM_DEFAULT_CONFIG, sc.config);
    }

    if (!isAutoThemeSwitch) {
        fmState.globalConfig = Object.assign({}, fmState.config);
    }

    saveCurrentSettingsToStorage();
    applyAllTypographyAndFonts();

    if (!isAutoThemeSwitch) {
        notify('success', `已启用方案「${sc.name}」${fmState.schemeFontOnly ? ' (仅字体)' : ''}`);
        if (typeof onRenderCallback === 'function') onRenderCallback();
    }
}

export function handleThemeChangeCheck(isInitialLoad = false, onRenderIfOpen = null) {
    const currentThemeName = getCurrentTavernThemeName();
    const matchedScheme = findMatchedSchemeForTheme(currentThemeName);

    if (isInitialLoad) {
        // 若本机独立记忆正在等待恢复本机上次整体美化，先直接应用本机缓存的字体与排版，
        // 绝不让同步过来的临时主题误触发方案联动或覆盖本机字体状态
        if (isLocalThemeRestorePending()) {
            fmState.lastDetectedThemeName = currentThemeName;
            applyAllTypographyAndFonts();
            onLocalThemeRestoreSettled(() => {
                if (!fmState.isInitialized) return;
                const settledTheme = getCurrentTavernThemeName();
                fmState.lastDetectedThemeName = settledTheme;
                const settledScheme = findMatchedSchemeForTheme(settledTheme);
                if (settledScheme && settledScheme.config) {
                    applySchemeObject(settledScheme, true);
                } else {
                    applyAllTypographyAndFonts();
                }
                if (typeof onRenderIfOpen === 'function') onRenderIfOpen();
            });
            return;
        }

        fmState.lastDetectedThemeName = currentThemeName;
        if (matchedScheme && matchedScheme.config) {
            applySchemeObject(matchedScheme, true);
        } else {
            applyAllTypographyAndFonts();
        }
        return;
    }

    const themeActuallyChanged = fmState.lastDetectedThemeName !== currentThemeName;
    if (!themeActuallyChanged) {
        applyAllTypographyAndFonts();
        return;
    }

    fmState.lastDetectedThemeName = currentThemeName;

    if (matchedScheme && matchedScheme.config) {
        applySchemeObject(matchedScheme, true);
        notify('info', `主题「${currentThemeName}」已联动方案：「${matchedScheme.name}」${fmState.schemeFontOnly ? ' (仅字体)' : ''}`);
        if (typeof onRenderIfOpen === 'function') onRenderIfOpen();
    } else if (fmState.wasAutoLinkedScheme) {
        fmState.wasAutoLinkedScheme = false;
        fmState.activeSchemeId = null;
        fmState.config = Object.assign({}, FM_DEFAULT_CONFIG, fmState.globalConfig);
        if (!fmState.config.activeFont && fmState.globalFallbackEnabled && fmState.globalFallbackFont) {
            notify('info', `已切至无方案主题，启用兜底字体：「${getFontDisplayName(fmState.globalFallbackFont)}」`);
        }
        saveCurrentSettingsToStorage();
        applyAllTypographyAndFonts();
        if (typeof onRenderIfOpen === 'function') onRenderIfOpen();
    } else {
        applyAllTypographyAndFonts();
        if (typeof onRenderIfOpen === 'function') onRenderIfOpen();
    }
}

function roundToStep(val, step, decimals = 2) {
    if (!Number.isFinite(val)) return val;
    const snapped = Math.round(val / step) * step;
    const factor = Math.pow(10, decimals);
    return Math.round(snapped * factor) / factor;
}

function parseComputedWeight(raw, fallback = 400) {
    if (!raw) return fallback;
    const str = String(raw).trim().toLowerCase();
    if (str === 'normal') return 400;
    if (str === 'bold') return 700;
    const n = parseInt(str, 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(100, Math.min(900, Math.round(n / 100) * 100));
}

// 同步读取当前美化未受本插件覆盖时的真实原生排版计算值（零闪烁）
export function detectEffectiveNativeTypography() {
    const fallback = {
        bodyFontSize: 15,
        lineHeight: 1.5,
        letterSpacing: 0,
        bodyTextIndent: 0,
        bodyFontWeight: 400,
        uiFontWeight: 400,
    };
    const stDoc = getStDoc();
    const stWin = getStWin();
    if (!stDoc || !stWin || typeof stWin.getComputedStyle !== 'function') return fallback;

    const typoStyleEl = stDoc.getElementById(FM_TYPO_STYLE_ID);
    const prevDisabled = typoStyleEl ? Boolean(typoStyleEl.disabled) : false;

    try {
        if (typoStyleEl) typoStyleEl.disabled = true;

        const bodyTarget =
            stDoc.querySelector('#chat .mes .mes_block .mes_text p') ||
            stDoc.querySelector('#chat .mes .mes_block .mes_text') ||
            stDoc.querySelector('.mes_text p') ||
            stDoc.querySelector('.mes_text') ||
            stDoc.body;

        const indentTarget =
            stDoc.querySelector('#chat .mes .mes_block .mes_text > p:not([id]):not([class]):not([style])') ||
            bodyTarget;

        const uiTarget =
            stDoc.querySelector('#top-settings-holder') ||
            stDoc.querySelector('#send_textarea') ||
            stDoc.querySelector('#sheld') ||
            stDoc.body;

        if (bodyTarget) {
            const cs = stWin.getComputedStyle(bodyTarget);
            const rawFs = parseFloat(cs.fontSize);
            const fontSizePx = Number.isFinite(rawFs) && rawFs > 4 ? rawFs : fallback.bodyFontSize;
            fallback.bodyFontSize = Math.max(8, Math.min(36, roundToStep(fontSizePx, 0.5, 1)));

            if (cs.lineHeight && cs.lineHeight !== 'normal') {
                const rawLh = parseFloat(cs.lineHeight);
                if (Number.isFinite(rawLh) && rawLh > 0) {
                    const ratio = cs.lineHeight.endsWith('px') ? rawLh / fontSizePx : rawLh;
                    if (Number.isFinite(ratio) && ratio >= 0.8 && ratio <= 4) {
                        fallback.lineHeight = Math.max(1.0, Math.min(2.8, roundToStep(ratio, 0.05, 2)));
                    }
                }
            }

            if (cs.letterSpacing && cs.letterSpacing !== 'normal') {
                const rawLs = parseFloat(cs.letterSpacing);
                if (Number.isFinite(rawLs)) {
                    const emVal = cs.letterSpacing.endsWith('px') ? rawLs / fontSizePx : rawLs;
                    if (Number.isFinite(emVal)) {
                        fallback.letterSpacing = Math.max(-0.1, Math.min(0.3, roundToStep(emVal, 0.01, 2)));
                    }
                }
            }

            fallback.bodyFontWeight = parseComputedWeight(cs.fontWeight, 400);

            if (indentTarget) {
                const ics = indentTarget === bodyTarget ? cs : stWin.getComputedStyle(indentTarget);
                const rawInd = parseFloat(ics.textIndent);
                if (Number.isFinite(rawInd) && rawInd > 0) {
                    const emInd = ics.textIndent.endsWith('px') ? rawInd / fontSizePx : rawInd;
                    if (Number.isFinite(emInd)) {
                        fallback.bodyTextIndent = Math.max(0, Math.min(4, roundToStep(emInd, 0.1, 1)));
                    }
                }
            }
        }

        if (uiTarget) {
            const uiCs = stWin.getComputedStyle(uiTarget);
            fallback.uiFontWeight = parseComputedWeight(uiCs.fontWeight, 400);
        }
    } catch (e) {
        // 保持安全兜底值
    } finally {
        if (typoStyleEl) {
            try { typoStyleEl.disabled = prevDisabled; } catch (e) {}
        }
    }

    return fallback;
}

export function resetLayoutToDefault(silent = false, onRenderCallback = null) {
    const resetKeys = ['bodyFontSize', 'letterSpacing', 'lineHeight', 'bodyFontWeight', 'bodyTextIndent', 'uiFontWeight'];
    const locked = fmState.lockedTypoFields || {};
    let resetCount = 0;
    let skippedLocked = 0;
    resetKeys.forEach((k) => {
        if (locked[k]) {
            skippedLocked++;
            return;
        }
        fmState.config[k] = null;
        fmState.globalConfig[k] = null;
        resetCount++;
    });
    if (resetCount === 0 && skippedLocked > 0) {
        if (!silent) notify('info', '全部排版项均已锁定，请先解锁后再重置');
        return;
    }
    saveCurrentSettingsToStorage();
    applyAllTypographyAndFonts();
    if (!silent) {
        notify('info', skippedLocked > 0 ? `已恢复未锁定的默认排版（保留 ${skippedLocked} 项锁定）` : '已恢复默认排版布局');
        if (typeof onRenderCallback === 'function') onRenderCallback();
    }
}

export function getFontManagerStatusSummary() {
    const eff = getEffectiveFontName();
    if (!eff.fontName) return '字体:原生';
    return `字体:${getFontDisplayName(eff.fontName)}`;
}
