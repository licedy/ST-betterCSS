import { getStDoc, notify } from '../shared/env.js';
import { getAvailableStThemes, getCurrentStThemeName } from '../shared/theme-hub.js';
import { emitToolboxEvent } from '../shared/toolbox.js';
import { FM_DEFAULT_CONFIG, FM_MODAL_ID, FM_TYPO_STYLE_ID } from './constants.js';
import { fmState } from './state.js';
import { saveCurrentSettingsToStorage } from './storage.js';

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

    // 排版默认绝不改动酒馆 UI 字号；同时清除旧版可能残留在 html 上的 --mainFontWeight，避免污染聊天正文 .mes_text
    try {
        htmlEl.style.removeProperty('--mainFontSize');
        htmlEl.style.removeProperty('--mainFontWeight');
    } catch (e) {}

    let cssRules = '';

    // 1. 全局字体（仅 font-family，与 UI/正文字重完全解耦）
    if (eff.fontName) {
        const safeFont = eff.fontName.replace(/"/g, '\\"');
        const fontRule = `font-family: "${safeFont}", sans-serif !important;`;
        cssRules += `
html body,
html body *:not([class*="fa-"]):not([class*="icon"]):not([class*="material"]):not(.fa):not(.fas):not(.far):not(.fab):not(#${FM_MODAL_ID} *),
html body code,
html body pre,
html body .hljs,
html body input:not(#${FM_MODAL_ID} *),
html body textarea:not(#${FM_MODAL_ID} *) {
  ${fontRule}
}
`;
    }

    // 2. 独立「UI 字体粗细」（显式避开 #sheld / #chat / .mes / .mes_block / .mes_text 及其内部所有元素，绝不继承或污染正文）
    if (cfg.uiFontWeight !== null && cfg.uiFontWeight !== undefined && !isNaN(Number(cfg.uiFontWeight))) {
        const uiWeight = Number(cfg.uiFontWeight);
        cssRules += `
html body *:not(#sheld):not(#chat):not(.mes):not(.mes_block):not(.mes_text):not(.mes_text *):not([class*="fa-"]):not([class*="icon"]):not([class*="material"]):not(.fa):not(.fas):not(.far):not(.fab):not(#${FM_MODAL_ID}):not(#${FM_MODAL_ID} *),
html body input:not(.mes_text *):not(#${FM_MODAL_ID} *),
html body textarea:not(.mes_text *):not(#${FM_MODAL_ID} *) {
  font-weight: ${uiWeight} !important;
}
`;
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
        cssRules += `
html body #chat .mes .mes_block .mes_text,
html body #chat .mes .mes_block .mes_text p,
html body #chat .mes .mes_block .mes_text div:not(.code-block):not(.hljs),
html body #chat .mes .mes_block .mes_text span:not([class*="fa-"]):not([class*="hljs-"]),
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

    // 4. 独立「正文段首缩进」（仅给纯文本段落 p 添加首行缩进，严格保护生图/容器/视频/代码块/表格/列表/引用）
    if (
        cfg.bodyTextIndent !== null &&
        cfg.bodyTextIndent !== undefined &&
        !isNaN(Number(cfg.bodyTextIndent)) &&
        Number(cfg.bodyTextIndent) > 0
    ) {
        const indentVal = Number(cfg.bodyTextIndent);
        cssRules += `
html body #chat .mes .mes_block .mes_text p,
html body .mes_text p {
  text-indent: ${indentVal}em !important;
}
html body #chat .mes .mes_block .mes_text p:has(img),
html body #chat .mes .mes_block .mes_text p:has(div),
html body #chat .mes .mes_block .mes_text p:has(iframe),
html body #chat .mes .mes_block .mes_text p:has(video),
html body #chat .mes .mes_block .mes_text p:has(audio),
html body #chat .mes .mes_block .mes_text p:has(pre),
html body #chat .mes .mes_block .mes_text p:has(code),
html body #chat .mes .mes_block .mes_text p:has(table),
html body #chat .mes .mes_block .mes_text p:has(svg),
html body #chat .mes .mes_block .mes_text p:has(canvas),
html body #chat .mes .mes_block .mes_text p:has(figure),
html body #chat .mes .mes_block .mes_text p:has(details),
html body .mes_text p:has(img),
html body .mes_text p:has(div),
html body .mes_text p:has(iframe),
html body .mes_text p:has(video),
html body .mes_text p:has(audio),
html body .mes_text p:has(pre),
html body .mes_text p:has(code),
html body .mes_text p:has(table),
html body .mes_text p:has(svg),
html body .mes_text p:has(canvas),
html body .mes_text p:has(figure),
html body .mes_text p:has(details),
html body .mes_text img,
html body .mes_text pre,
html body .mes_text pre *,
html body .mes_text code,
html body .mes_text code *,
html body .mes_text table,
html body .mes_text table *,
html body .mes_text ul,
html body .mes_text ul *,
html body .mes_text ol,
html body .mes_text ol *,
html body .mes_text blockquote,
html body .mes_text blockquote p,
html body .mes_text details p {
  text-indent: 0 !important;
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
        if (fmState.globalFallbackEnabled && fmState.globalFallbackFont) {
            fmState.config.activeFont = fmState.globalFallbackFont;
            notify('info', `已切至无方案主题，启用兜底字体：「${fmState.globalFallbackFont}」`);
        } else {
            fmState.config.activeFont = '';
        }
        saveCurrentSettingsToStorage();
        applyAllTypographyAndFonts();
        if (typeof onRenderIfOpen === 'function') onRenderIfOpen();
    } else {
        applyAllTypographyAndFonts();
        if (typeof onRenderIfOpen === 'function') onRenderIfOpen();
    }
}

export function resetLayoutToDefault(silent = false, onRenderCallback = null) {
    const resetKeys = ['bodyFontSize', 'letterSpacing', 'lineHeight', 'bodyFontWeight', 'bodyTextIndent', 'uiFontWeight'];
    resetKeys.forEach((k) => {
        fmState.config[k] = null;
        fmState.globalConfig[k] = null;
    });
    saveCurrentSettingsToStorage();
    applyAllTypographyAndFonts();
    if (!silent) {
        notify('info', '已恢复默认排版布局');
        if (typeof onRenderCallback === 'function') onRenderCallback();
    }
}

export function getFontManagerStatusSummary() {
    const eff = getEffectiveFontName();
    if (!eff.fontName) return '字体:原生';
    return `字体:${eff.fontName}`;
}
