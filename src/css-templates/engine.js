import { getStContext, getStDoc, getStWin } from '../shared/env.js';
import { getCapturedMainWindowFetch, isCurrentFetchHijackedByLegacyIframe } from '../shared/fetch-rescue.js';
import { emitToolboxEvent } from '../shared/toolbox.js';
import { escapeRegExp } from '../shared/utils.js';
import {
    genTemplateId,
    getCurrentThemeRaw,
    loadTemplates,
    notifyCtm,
    saveTemplates,
} from './storage.js';

let bakedIdsCache = null;
let saveGuardHandler = null;
let rawOrigFetch = null;
let saveAsGuardFetch = null;
let saveAsGuardActive = false;
let onEngineMutatedCallback = null;

export function setEngineMutatedCallback(fn) {
    onEngineMutatedCallback = typeof fn === 'function' ? fn : null;
}

export function invalidateBakedCache() {
    bakedIdsCache = null;
}

export function getCustomCssEl() {
    const stDoc = getStDoc();
    return stDoc.getElementById('customCSS');
}

export function applyCustomCssValue(val, action = 'update', templateId = '') {
    const ta = getCustomCssEl();
    if (!ta) return;
    ta.value = val;
    bakedIdsCache = null;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    emitToolboxEvent('templates-changed', { action, templateId });
    emitToolboxEvent('css-updated', { source: 'css-templates', action, templateId });
}

export function triggerNativeSaveTheme() {
    const stDoc = getStDoc();
    const btn = stDoc.getElementById('ui-preset-update-button');
    if (btn) {
        btn.click();
        return true;
    }
    notifyCtm('warning', '没找到主题保存按钮，填充未能写入主题文件');
    return false;
}

export function markName(tpl) {
    return (
        String(tpl.name || '')
            .replace(/[\r\n]/g, ' ')
            .replace(/\/\*|\*\//g, '')
            .trim() || tpl.id
    );
}

export function bStart(tpl) {
    return '/* === ' + markName(tpl) + ' [' + tpl.id + '] === */';
}

export function bEnd(tpl) {
    return '/* === /' + markName(tpl) + ' [' + tpl.id + '] === */';
}

export function buildBlock(tpl) {
    return (
        '\n\n' +
        bStart(tpl) +
        '\n' +
        String(tpl.css || '').replace(/^\s*\n+|\s+$/g, '') +
        '\n' +
        bEnd(tpl)
    );
}

export function appendBlock(css, tpl) {
    return String(css).replace(/\s+$/, '') + buildBlock(tpl);
}

export function stripById(css, id) {
    const e = escapeRegExp(id);
    const s = '/\\* === [^\\n]*\\[' + e + '\\] === \\*/';
    const en = '/\\* === /[^\\n]*\\[' + e + '\\] === \\*/';
    return String(css).replace(new RegExp('\\s*' + s + '[\\s\\S]*?' + en, 'g'), '');
}

export function hasBlock(tpl) {
    const ta = getCustomCssEl();
    if (!ta) return false;
    return new RegExp('/\\* === [^\\n]*\\[' + escapeRegExp(tpl.id) + '\\] === \\*/').test(ta.value);
}

function ctmNormCss(s) {
    return String(s || '')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function ctmParseRules(css) {
    const rules = {};
    let cleaned = String(css || '').replace(/\/\*[\s\S]*?\*\//g, '');
    let prev;
    do {
        prev = cleaned;
        cleaned = cleaned.replace(/@[a-z-]+[^{;]*\{(?:[^{}]|\{[^{}]*\})*\}/gi, '');
    } while (cleaned !== prev);
    cleaned.replace(/([^{}]+)\{([^{}]*)\}/g, (_, sel, body) => {
        const s = sel.replace(/\s+/g, ' ').trim();
        if (!s) return '';
        if (!rules[s]) rules[s] = new Set();
        body.split(';').forEach((d) => {
            const t = d.replace(/\s+/g, ' ').trim().replace(/\s*:\s*/, ':');
            if (t) rules[s].add(t);
        });
        return '';
    });
    return rules;
}

function ctmThemeCoversTpl(themeRules, tplCss) {
    const tplRules = ctmParseRules(tplCss);
    const sels = Object.keys(tplRules);
    if (!sels.length) return false;
    for (const sel of sels) {
        const themeDecls = themeRules[sel];
        if (!themeDecls) return false;
        for (const d of tplRules[sel]) {
            if (!themeDecls.has(d)) return false;
        }
    }
    return true;
}

export function getBakedTemplateIds() {
    if (bakedIdsCache) return bakedIdsCache;
    const baked = new Set();
    const ta = getCustomCssEl();
    if (!ta) return baked;
    const list = loadTemplates();
    let raw = ta.value;
    list.forEach((t) => {
        raw = stripById(raw, t.id);
    });
    const normRaw = ctmNormCss(raw);
    if (!normRaw) {
        bakedIdsCache = baked;
        return baked;
    }
    const themeRules = ctmParseRules(raw);
    list.forEach((t) => {
        const normTpl = ctmNormCss(t.css);
        if (normTpl.length >= 12 && normRaw.includes(normTpl)) {
            baked.add(t.id);
            return;
        }
        if (/@[a-z-]+\s*[^{;]*\{/i.test(t.css || '')) return;
        if (ctmThemeCoversTpl(themeRules, t.css)) baked.add(t.id);
    });
    bakedIdsCache = baked;
    return baked;
}

function ctmBlockRanges(css) {
    const ranges = [];
    const re = /\/\* === [^\n]*\[([^\]\n]+)\] === \*\/[\s\S]*?\/\* === \/[^\n]*\[\1\] === \*\//g;
    let m;
    while ((m = re.exec(css))) ranges.push([m.index, m.index + m[0].length]);
    return ranges;
}

function ctmLooseRegex(css) {
    const tokens = String(css).trim().split(/\s+/);
    if (!tokens.length || tokens.length > 600) return null;
    return new RegExp(tokens.map(escapeRegExp).join('\\s+'), 'g');
}

export function syncBakedCss(oldCss, newCss) {
    const ta = getCustomCssEl();
    if (!ta) return false;
    const oldTrim = String(oldCss || '').trim();
    const newTrim = String(newCss || '').trim();
    if (!oldTrim || oldTrim === newTrim) return false;
    const full = ta.value;
    let raw = full;
    loadTemplates().forEach((t) => {
        raw = stripById(raw, t.id);
    });
    let re = null;
    const probe = ctmLooseRegex(oldTrim);
    if (probe && probe.test(raw)) re = ctmLooseRegex(oldTrim);
    if (!re && raw.indexOf(oldTrim) >= 0) re = new RegExp(escapeRegExp(oldTrim), 'g');
    if (!re) return false;
    const ranges = ctmBlockRanges(full);
    const inBlock = (i) => ranges.some(([s, e]) => i >= s && i < e);
    let out = '';
    let last = 0;
    let hit = false;
    let m;
    re.lastIndex = 0;
    while ((m = re.exec(full))) {
        if (m[0].length === 0) {
            re.lastIndex++;
            continue;
        }
        if (!inBlock(m.index)) {
            out += full.slice(last, m.index) + newTrim;
            last = m.index + m[0].length;
            hit = true;
        }
    }
    if (!hit) return false;
    out += full.slice(last);
    applyCustomCssValue(out, 'sync-baked');
    return true;
}

export function shouldApply(tpl) {
    if (!tpl.enabled) return false;
    const b = tpl.themeBindings;
    if (!b || b.length === 0) return true;
    return b.includes(getCurrentThemeRaw());
}

export function isDormant(tpl) {
    const b = tpl.themeBindings;
    return !!(
        tpl.enabled &&
        b &&
        b.length > 0 &&
        !b.includes(getCurrentThemeRaw()) &&
        !getBakedTemplateIds().has(tpl.id)
    );
}

export function disableTpl(tpl) {
    const ta = getCustomCssEl();
    if (ta) applyCustomCssValue(stripById(ta.value, tpl.id), 'disable', tpl.id);
}

export function applyTplState(tpl) {
    const ta = getCustomCssEl();
    if (!ta) return;
    let css = stripById(ta.value, tpl.id);
    bakedIdsCache = null;
    if (shouldApply(tpl) && !getBakedTemplateIds().has(tpl.id)) {
        css = appendBlock(css, tpl);
    }
    applyCustomCssValue(css, tpl.enabled ? 'enable' : 'disable', tpl.id);
}

export function setTemplateEnabled(id, on) {
    const list = loadTemplates();
    const t = list.find((x) => x.id === id);
    if (!t) return;
    t.enabled = on;
    saveTemplates(list);
    applyTplState(t);
}

export function setGroupEnabled(gName, on) {
    const list = loadTemplates();
    list.forEach((t) => {
        if (t.group === gName) t.enabled = on;
    });
    saveTemplates(list);
    refreshAllEnabled();
    if (onEngineMutatedCallback) onEngineMutatedCallback();
}

export function fillTpl(id) {
    const list = loadTemplates();
    const tpl = list.find((x) => x.id === id);
    if (!tpl) return false;
    const ta = getCustomCssEl();
    if (!ta) return false;
    bakedIdsCache = null;
    if (getBakedTemplateIds().has(tpl.id)) {
        notifyCtm('info', `「${tpl.name}」的内容已经在当前主题里了`);
        if (tpl.enabled) {
            tpl.enabled = false;
            saveTemplates(list);
            applyTplState(tpl);
        }
        if (onEngineMutatedCallback) onEngineMutatedCallback();
        return false;
    }
    const origCss = ta.value;
    let clean = ta.value;
    list.forEach((t) => {
        clean = stripById(clean, t.id);
    });
    const baked = (clean.trim() ? clean.replace(/\s*$/, '') + '\n\n' : '') + String(tpl.css || '').trim();
    applyCustomCssValue(baked, 'fill', tpl.id);
    if (!triggerNativeSaveTheme()) {
        applyCustomCssValue(origCss, 'fill-rollback', tpl.id);
        return false;
    }
    tpl.enabled = false;
    saveTemplates(list);
    let restored = baked;
    list.forEach((t) => {
        if (t.id !== tpl.id && shouldApply(t) && !restored.includes('[' + t.id + '] ===')) {
            restored = appendBlock(restored, t);
        }
    });
    if (restored !== baked) applyCustomCssValue(restored, 'fill-restore', tpl.id);
    if (onEngineMutatedCallback) onEngineMutatedCallback();
    return true;
}

export function fillGroup(gName) {
    const list = loadTemplates();
    const gtpls = list.filter((t) => t.group === gName);
    if (!gtpls.length) return false;
    const ta = getCustomCssEl();
    if (!ta) return false;
    bakedIdsCache = null;
    const bakedIds = getBakedTemplateIds();
    const pending = gtpls.filter((t) => !bakedIds.has(t.id));
    if (!pending.length) {
        notifyCtm('info', `分组「${gName}」的内容已经在当前主题里了`);
        let anyOn = false;
        gtpls.forEach((t) => {
            if (t.enabled) {
                t.enabled = false;
                anyOn = true;
            }
        });
        if (anyOn) {
            saveTemplates(list);
            refreshAllEnabled();
        }
        if (onEngineMutatedCallback) onEngineMutatedCallback();
        return false;
    }
    const origCss = ta.value;
    let clean = ta.value;
    list.forEach((t) => {
        clean = stripById(clean, t.id);
    });
    const combined = pending
        .map((t) => String(t.css || '').trim())
        .filter(Boolean)
        .join('\n\n');
    const baked = (clean.trim() ? clean.replace(/\s*$/, '') + '\n\n' : '') + combined;
    applyCustomCssValue(baked, 'fill-group');
    if (!triggerNativeSaveTheme()) {
        applyCustomCssValue(origCss, 'fill-group-rollback');
        return false;
    }
    const groupIds = gtpls.map((t) => t.id);
    gtpls.forEach((t) => {
        t.enabled = false;
    });
    saveTemplates(list);
    let restored = baked;
    list.forEach((t) => {
        if (!groupIds.includes(t.id) && shouldApply(t) && !restored.includes('[' + t.id + '] ===')) {
            restored = appendBlock(restored, t);
        }
    });
    if (restored !== baked) applyCustomCssValue(restored, 'fill-group-restore');
    if (onEngineMutatedCallback) onEngineMutatedCallback();
    return true;
}

export function duplicateTpl(id) {
    const list = loadTemplates();
    const idx = list.findIndex((x) => x.id === id);
    if (idx < 0) return;
    const src = list[idx];
    const copy = JSON.parse(JSON.stringify(src));
    copy.id = genTemplateId();
    copy.name = (src.name || '未命名') + ' 副本';
    copy.enabled = false;
    list.splice(idx + 1, 0, copy);
    saveTemplates(list);
    if (onEngineMutatedCallback) onEngineMutatedCallback();
}

export function reapplyEnabled() {
    const list = loadTemplates();
    const ta = getCustomCssEl();
    if (!ta) return;
    const baked = getBakedTemplateIds();
    let css = ta.value;
    let changed = false;
    list.forEach((tpl) => {
        if (shouldApply(tpl) && !baked.has(tpl.id) && !css.includes('[' + tpl.id + '] ===')) {
            css = appendBlock(css, tpl);
            changed = true;
        }
    });
    if (changed) applyCustomCssValue(css, 'reapply');
    else emitToolboxEvent('status-changed', { source: 'css-templates' });
}

export function refreshAllEnabled() {
    const list = loadTemplates();
    const ta = getCustomCssEl();
    if (!ta) return;
    const baked = getBakedTemplateIds();
    let css = ta.value;
    let changed = false;
    list.forEach((tpl) => {
        const want = shouldApply(tpl) && !baked.has(tpl.id);
        const has = css.includes('[' + tpl.id + '] ===');
        if (want && !has) {
            css = appendBlock(css, tpl);
            changed = true;
        } else if (!want && has) {
            css = stripById(css, tpl.id);
            changed = true;
        }
    });
    if (changed) applyCustomCssValue(css, 'refresh');
    else emitToolboxEvent('status-changed', { source: 'css-templates' });
}

export function clearAllBlocks(alsoDisable) {
    const ta = getCustomCssEl();
    if (!ta) return;
    const list = loadTemplates();
    let css = ta.value;
    list.forEach((t) => {
        css = stripById(css, t.id);
    });
    if (alsoDisable) {
        list.forEach((t) => {
            t.enabled = false;
        });
        saveTemplates(list);
    }
    if (css !== ta.value) applyCustomCssValue(css, 'clear-all');
}

export function setupSaveGuard() {
    const stDoc = getStDoc();
    if (saveGuardHandler) return;
    saveGuardHandler = (e) => {
        const target = e.target;
        const btn = target && target.closest ? target.closest('#ui_preset_export_button, #ui-preset-update-button') : null;
        if (!btn) return;
        const ta = getCustomCssEl();
        if (!ta) return;

        const list = loadTemplates();
        const withBlocks = ta.value;
        let clean = withBlocks;
        list.forEach((t) => {
            clean = stripById(clean, t.id);
        });
        if (clean === withBlocks) return;

        let powerUser = null;
        try {
            const ctx = getStContext();
            if (ctx && ctx.powerUserSettings) powerUser = ctx.powerUserSettings;
        } catch (err) {}

        const setValue = (val) => {
            ta.value = val;
            bakedIdsCache = null;
            if (powerUser) powerUser.custom_css = val;
            ta.dispatchEvent(new Event('input', { bubbles: true }));
        };

        setValue(clean);

        const restore = () => setValue(withBlocks);
        const isExportBtn = btn.id === 'ui_preset_export_button';

        if (isExportBtn) {
            let restored = false;
            const origCreateElement = stDoc.createElement.bind(stDoc);
            let fallbackTimer = null;
            const doRestore = () => {
                if (restored) return;
                restored = true;
                if (fallbackTimer) clearTimeout(fallbackTimer);
                stDoc.createElement = origCreateElement;
                restore();
            };
            let hooked = true;
            stDoc.createElement = function (tag) {
                const el = origCreateElement(tag);
                if (hooked && String(tag).toLowerCase() === 'a') {
                    hooked = false;
                    stDoc.createElement = origCreateElement;
                    const origClick = el.click.bind(el);
                    el.click = function () {
                        const r = origClick();
                        Promise.resolve().then(doRestore);
                        return r;
                    };
                }
                return el;
            };
            fallbackTimer = setTimeout(doRestore, 5000);
        } else {
            Promise.resolve().then(restore);
        }
    };
    stDoc.addEventListener('click', saveGuardHandler, true);
}

export function setupSaveAsGuard() {
    saveAsGuardActive = true;
    if (saveAsGuardFetch) return;
    const stWin = getStWin();
    if (!stWin || typeof stWin.fetch !== 'function') return;

    // 仅当确认当前 window.fetch 被外部 iframe 脚本劫持且已捕获主窗口原始 fetch 时才绕过
    let targetBase = stWin.fetch;
    if (isCurrentFetchHijackedByLegacyIframe()) {
        const mainClean = getCapturedMainWindowFetch();
        if (typeof mainClean === 'function') {
            targetBase = mainClean;
        }
    }

    rawOrigFetch = targetBase;
    const baseFetch = rawOrigFetch;
    saveAsGuardFetch = function (input, init) {
        const ctx = this != null ? this : stWin;
        if (!saveAsGuardActive) {
            return baseFetch.apply(ctx, arguments);
        }
        try {
            const urlStr = typeof input === 'string' ? input : (input && input.url) || '';
            if (urlStr.indexOf('/api/themes/save') !== -1 && init && typeof init.body === 'string') {
                const body = JSON.parse(init.body);
                if (typeof body.custom_css === 'string') {
                    let clean = body.custom_css;
                    loadTemplates().forEach((t) => {
                        clean = stripById(clean, t.id);
                    });
                    if (clean !== body.custom_css) {
                        body.custom_css = clean;
                        const nextInit = Object.assign({}, init, { body: JSON.stringify(body) });
                        return baseFetch.call(ctx, input, nextInit);
                    }
                }
            }
        } catch (e) {}
        return baseFetch.apply(ctx, arguments);
    };
    saveAsGuardFetch.__stbcSaveAsGuard = true;
    stWin.fetch = saveAsGuardFetch;
}

export function forceResetSaveAsGuard() {
    saveAsGuardActive = false;
    saveAsGuardFetch = null;
    rawOrigFetch = null;
}

export function teardownSaveGuards() {
    const stDoc = getStDoc();
    const stWin = getStWin();
    saveAsGuardActive = false;
    if (saveGuardHandler) {
        try { stDoc.removeEventListener('click', saveGuardHandler, true); } catch (e) {}
        saveGuardHandler = null;
    }
    if (saveAsGuardFetch && rawOrigFetch) {
        try {
            if (stWin && stWin.fetch === saveAsGuardFetch) {
                stWin.fetch = rawOrigFetch;
                saveAsGuardFetch = null;
                rawOrigFetch = null;
            }
        } catch (e) {}
    }
}

export function getCssTemplatesStatusSummary() {
    const list = loadTemplates();
    const bakedSet = getBakedTemplateIds();
    const applied = list.filter((t) => hasBlock(t)).length;
    const bakedCount = list.filter((t) => bakedSet.has(t.id)).length;
    const totalActive = applied + bakedCount;
    if (totalActive === 0) return '模板:0';
    if (bakedCount > 0 && applied > 0) return `模板:${applied}启/${bakedCount}填`;
    if (bakedCount > 0) return `模板:${bakedCount}填`;
    return `模板:${applied}启`;
}
