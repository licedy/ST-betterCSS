import { getCustomCssTextarea, getJq, getStContext, getStDoc, getStWin } from '../shared/env.js';
import { escapeRegExp, normalizeThemeKey } from '../shared/utils.js';

export function getCurrentThemeName() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();

    if ($) {
        const $select = $(stDoc).find('#themes').first();
        if ($select.length > 0) {
            const domVal = $select.val();
            if (domVal && typeof domVal === 'string') {
                const k = normalizeThemeKey(domVal);
                if (k) return k;
            }
            const selectedText = $select.find('option:selected').text();
            if (selectedText && typeof selectedText === 'string') {
                const k = normalizeThemeKey(selectedText);
                if (k) return k;
            }
        }
    }
    if (stWin.power_user && stWin.power_user.theme) {
        const k = normalizeThemeKey(String(stWin.power_user.theme));
        if (k) return k;
    }
    if (typeof globalThis.power_user !== 'undefined' && globalThis.power_user && globalThis.power_user.theme) {
        const k = normalizeThemeKey(String(globalThis.power_user.theme));
        if (k) return k;
    }
    const ctx = getStContext();
    if (ctx && ctx.powerUserSettings && ctx.powerUserSettings.theme) {
        const k = normalizeThemeKey(String(ctx.powerUserSettings.theme));
        if (k) return k;
    }
    if ($) {
        const $themeLink = $(stDoc).find('link[href*="/themes/"]');
        if ($themeLink.length > 0) {
            const match = ($themeLink.attr('href') || '').match(/\/themes\/([^.?#]+)/);
            if (match && match[1]) {
                const k = normalizeThemeKey(decodeURIComponent(match[1]));
                if (k) return k;
            }
        }
    }
    return 'Default_Theme';
}

export function getAvailableStBackgrounds() {
    const stDoc = getStDoc();
    const $ = getJq();
    const bgList = [];
    const seen = new Set();
    if (!$) return bgList;

    $(stDoc)
        .find('#bg_menu_content .bg_example, #bg_custom_content .bg_example, .bg_list .bg_example, [bgfile]')
        .each(function () {
            const bgfile = $(this).attr('bgfile');
            if (bgfile && !seen.has(bgfile)) {
                seen.add(bgfile);
                const title = $(this).attr('title') || $(this).find('.BGSampleTitle').text().trim() || bgfile;
                bgList.push({ file: bgfile, label: title || bgfile });
            }
        });
    return bgList;
}

export function getCurrentStBackground() {
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return '';

    const $bg1 = $(stDoc).find('#bg1');
    const inlineStyle = $bg1.attr('style') || '';
    const inlineMatch = inlineStyle.match(/backgrounds\/([^"')?#]+)/i);
    if (inlineMatch && inlineMatch[1]) {
        return decodeURIComponent(inlineMatch[1]);
    }
    const $selected = $(stDoc).find('#bg_menu_content .bg_example.selected, #bg_custom_content .bg_example.selected').first();
    if ($selected.length > 0 && $selected.attr('bgfile')) {
        return $selected.attr('bgfile');
    }
    const bg1Computed = $bg1.css('background-image') || '';
    const compMatch = bg1Computed.match(/backgrounds\/([^"')?#]+)/i);
    if (compMatch && compMatch[1]) {
        return decodeURIComponent(compMatch[1]);
    }
    return '';
}

export function stripCssCommentsPreservingStrings(cssText) {
    let out = '';
    let i = 0;
    const len = cssText.length;
    let inSingle = false;
    let inDouble = false;
    while (i < len) {
        const ch = cssText[i];
        const next = i + 1 < len ? cssText[i + 1] : '';
        if (!inSingle && !inDouble && ch === '/' && next === '*') {
            i += 2;
            while (i < len && !(cssText[i] === '*' && cssText[i + 1] === '/')) i++;
            i += 2;
            continue;
        }
        if (ch === '\\' && (inSingle || inDouble) && i + 1 < len) {
            out += ch + next;
            i += 2;
            continue;
        }
        if (ch === "'" && !inDouble) inSingle = !inSingle;
        else if (ch === '"' && !inSingle) inDouble = !inDouble;
        out += ch;
        i++;
    }
    return out;
}

export function splitCssDeclarations(declBlock) {
    const decls = [];
    let cur = '';
    let inSingle = false;
    let inDouble = false;
    let parenDepth = 0;
    for (let i = 0; i < declBlock.length; i++) {
        const ch = declBlock[i];
        if (ch === '\\' && (inSingle || inDouble) && i + 1 < declBlock.length) {
            cur += ch + declBlock[i + 1];
            i++;
            continue;
        }
        if (ch === "'" && !inDouble) inSingle = !inSingle;
        else if (ch === '"' && !inSingle) inDouble = !inDouble;
        else if (!inSingle && !inDouble) {
            if (ch === '(') parenDepth++;
            else if (ch === ')' && parenDepth > 0) parenDepth--;
            else if (ch === ';' && parenDepth === 0) {
                if (cur.trim()) decls.push(cur.trim());
                cur = '';
                continue;
            }
        }
        cur += ch;
    }
    if (cur.trim()) decls.push(cur.trim());
    return decls;
}

export function replaceUrlsInCssValue(rawVal, urlReplacementMap) {
    let val = rawVal;
    let touched = false;
    urlReplacementMap.forEach((injectUrl, oldUrl) => {
        if (!val.includes(oldUrl)) return;
        touched = true;
        const escapedUrl = escapeRegExp(oldUrl);
        const uRegex = new RegExp(`url\\(\\s*['"]?${escapedUrl}['"]?\\s*\\)`, 'g');
        if (uRegex.test(val)) {
            val = val.replace(uRegex, `url("${injectUrl}")`);
        } else {
            val = val.split(oldUrl).join(injectUrl);
        }
    });
    return { touched, val };
}

export function buildTargetedImageOverrideCss(originalCss, urlReplacementMap) {
    if (!originalCss || !urlReplacementMap || urlReplacementMap.size === 0) return '';
    const cleanCss = stripCssCommentsPreservingStrings(originalCss);
    const rootVarDecls = [];

    function walkCss(text) {
        let output = '';
        let i = 0;
        const len = text.length;
        let inSingle = false;
        let inDouble = false;

        while (i < len) {
            while (i < len && (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r' || text[i] === ';')) i++;
            if (i >= len) break;

            const headerStart = i;
            let parenDepth = 0;
            inSingle = false;
            inDouble = false;
            while (i < len) {
                const ch = text[i];
                if (ch === '\\' && (inSingle || inDouble) && i + 1 < len) { i += 2; continue; }
                if (ch === "'" && !inDouble) inSingle = !inSingle;
                else if (ch === '"' && !inSingle) inDouble = !inDouble;
                else if (!inSingle && !inDouble) {
                    if (ch === '(') parenDepth++;
                    else if (ch === ')' && parenDepth > 0) parenDepth--;
                    else if (parenDepth === 0 && (ch === '{' || ch === ';')) break;
                }
                i++;
            }

            const header = text.slice(headerStart, i).trim();
            if (i >= len) break;

            if (text[i] === ';') {
                i++;
                continue;
            }

            i++;
            const bodyStart = i;
            let braceDepth = 1;
            inSingle = false;
            inDouble = false;
            while (i < len && braceDepth > 0) {
                const ch = text[i];
                if (ch === '\\' && (inSingle || inDouble) && i + 1 < len) { i += 2; continue; }
                if (ch === "'" && !inDouble) inSingle = !inSingle;
                else if (ch === '"' && !inSingle) inDouble = !inDouble;
                else if (!inSingle && !inDouble) {
                    if (ch === '{') braceDepth++;
                    else if (ch === '}') braceDepth--;
                }
                i++;
            }
            const bodyEnd = braceDepth === 0 ? i - 1 : i;
            const body = text.slice(bodyStart, bodyEnd);
            if (!header) continue;

            const lowerHeader = header.toLowerCase();
            if (lowerHeader.startsWith('@media') || lowerHeader.startsWith('@supports') || lowerHeader.startsWith('@container') || lowerHeader.startsWith('@layer')) {
                const nested = walkCss(body);
                if (nested.trim()) {
                    output += `${header} {\n${nested}}\n`;
                }
                continue;
            }
            if (lowerHeader.startsWith('@')) {
                continue;
            }

            const decls = splitCssDeclarations(body);
            const matchedDecls = [];
            for (let dIdx = 0; dIdx < decls.length; dIdx++) {
                const decl = decls[dIdx];
                const colonIdx = decl.indexOf(':');
                if (colonIdx === -1) continue;
                const propName = decl.slice(0, colonIdx).trim();
                const rawPropVal = decl.slice(colonIdx + 1).trim();
                if (!propName || !rawPropVal) continue;

                const replaced = replaceUrlsInCssValue(rawPropVal, urlReplacementMap);
                if (!replaced.touched) continue;

                const cleanVal = replaced.val.replace(/\s*!important\s*$/i, '').trim();
                const finalDecl = `    ${propName}: ${cleanVal} !important;`;

                const isRootSelector = /^(:root|html|body)(\s*,\s*(:root|html|body))*$/i.test(header);
                if (propName.startsWith('--') && isRootSelector) {
                    rootVarDecls.push(finalDecl);
                } else {
                    matchedDecls.push(finalDecl);
                }
            }

            if (matchedDecls.length > 0) {
                output += `${header} {\n${matchedDecls.join('\n')}\n}\n`;
            }
        }
        return output;
    }

    const ruleCss = walkCss(cleanCss);
    let finalCss = '';
    if (rootVarDecls.length > 0) {
        finalCss += `html:root, html, body {\n${rootVarDecls.join('\n')}\n}\n`;
    }
    finalCss += ruleCss;
    return finalCss.trim();
}

export function extractCSSUrls() {
    const $ta = getCustomCssTextarea();
    if ($ta.length === 0) return [];

    const cssText = String($ta.val() || '');
    const cleanCssText = stripCssCommentsPreservingStrings(cssText);
    const resultsMap = new Map();

    const urlRegex = /url\(\s*['"]?(.*?)['"]?\s*\)/gi;
    let match;
    const fontExtensions = /\.(woff|woff2|ttf|otf|eot|css)(\?|$)/i;
    const fontKeywords = ['font', 'googleapis', 'gstatic'];

    while ((match = urlRegex.exec(cleanCssText)) !== null) {
        const urlMatch = match[1];
        if (!urlMatch || urlMatch.trim() === '') continue;
        if (fontExtensions.test(urlMatch)) continue;
        if (fontKeywords.some((kw) => urlMatch.includes(kw))) continue;

        const textBefore = cleanCssText.substring(0, match.index);
        if (textBefore.trim().endsWith('@import')) continue;

        const lastOpenBrace = textBefore.lastIndexOf('{');
        let selector = '未知区域';
        if (lastOpenBrace !== -1) {
            const selectorSearchArea = textBefore.substring(0, lastOpenBrace);
            const prevCloseBrace = selectorSearchArea.lastIndexOf('}');
            const prevOpenBrace = selectorSearchArea.lastIndexOf('{');
            const boundary = Math.max(prevCloseBrace, prevOpenBrace);
            const selectorText = selectorSearchArea.substring(boundary + 1).trim();
            if (selectorText) selector = selectorText;
        }

        if (!resultsMap.has(urlMatch)) {
            resultsMap.set(urlMatch, { originalUrl: urlMatch, selectors: [] });
        }
        resultsMap.get(urlMatch).selectors.push(selector);
    }
    return Array.from(resultsMap.values());
}
