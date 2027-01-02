import { getCustomCssTextarea, getStContext, getStDoc, getStWin } from '../shared/env.js';
import { emitToolboxEvent } from '../shared/toolbox.js';
import { normalizeThemeKey, removeAllElementsById, upsertSingleStyleTag } from '../shared/utils.js';
import { INJECT_COLOR_STYLE_ID, INJECT_IMAGE_STYLE_ID, ST_COLOR_CONFIG } from './constants.js';
import { syncPluginUiThemeVars } from './color-utils.js';
import { buildTargetedImageOverrideCss, getCurrentThemeName } from './css-engine.js';
import { BGMData, getIsNukingDB } from './storage.js';

export const bgmRuntime = {
    instanceToken: '',
    isTornDown: false,
    workingState: null,
    activeObjectUrls: [],
    activePopupRefreshCallback: null,
    activePopupBgSyncCallback: null,
    activePopupCloseCallback: null,
    lastOpenedColorKey: null,
    smartPaletteState: null,
    lastActiveThemeName: '',
    currentSwitchSeq: 0,
    activeThemeSwitchTimers: [],
    chatBgRefreshTimers: [],
    cssWatchDebounceTimer: null,
    initTimers: [],
    unsubThemeHub: null,
    unsubCssUpdated: null,
    chatChangedHandler: null,
    bgBypassChatLockedForKey: '',
    lastColorCssSig: null,
    nativeAvatarRuleCache: undefined,
    avatarNativeClassModified: false,
    initialNativeAvatarHidden: null,
};

const HIDE_AVATAR_CLASS_RE = /(?:(?:hide|no|hidden|off|none|disable)[a-z0-9_-]*avatar|avatar[a-z0-9_-]*(?:hide|hidden|none|off|disable))/i;
const EXCLUDE_AVATAR_CLASS_RE = /(?:documentstyle|bubblechat|waifu|moving|big[-_]?avatar|square[-_]?avatar|round|rect|mobile|compact|zoom)/i;
const NATIVE_AVATAR_CHECKBOX_IDS = [
    'hideChatAvatars',
    'hide-chat-avatars',
    'hide_chat_avatars',
    'no_avatars',
    'no-avatars',
    'noAvatars',
    'no_chat_avatars',
    'no-chat-avatars',
    'noChatAvatars',
    'hide_avatars',
    'hide-avatars',
    'hideAvatars',
    'chat_hide_avatars',
];
const NATIVE_AVATAR_SETTING_KEYS = [
    'hideChatAvatars',
    'hide_chat_avatars',
    'no_avatars',
    'noAvatars',
    'no_chat_avatars',
    'noChatAvatars',
    'hide_avatars',
    'hideAvatars',
];

function isPluginOrUserCustomStyleSheet(sheet) {
    try {
        const owner = sheet && sheet.ownerNode;
        if (!owner) return false;
        const id = String(owner.id || '').toLowerCase();
        if (
            id.startsWith('native-bgm-') ||
            id.startsWith('stbc-') ||
            id.startsWith('fm-') ||
            id.startsWith('css-tpl-') ||
            id.startsWith('css-ed-') ||
            id === 'custom-style' ||
            id === 'custom-css' ||
            id === 'user-css'
        ) {
            return true;
        }
    } catch (e) {}
    return false;
}

function getTargetElementForAvatarRule(stDoc, targetType) {
    if (!stDoc) return null;
    if (targetType === 'html') return stDoc.documentElement;
    if (targetType === 'chat') return stDoc.getElementById('chat');
    return stDoc.body;
}

// 动态探测酒馆原生“隐藏聊天头像”所对应的 class（绝不写入或改动 power_user / 原生复选框）
function detectNativeAvatarHideRule(stDoc) {
    if (bgmRuntime.nativeAvatarRuleCache !== undefined) {
        return bgmRuntime.nativeAvatarRuleCache;
    }
    if (!stDoc) return null;

    let bestMatch = null;
    let bestScore = -1;

    const inspectRulesList = (rules) => {
        if (!rules) return;
        for (let i = 0; i < rules.length; i++) {
            const rule = rules[i];
            if (!rule) continue;
            if (rule.cssRules && rule.cssRules.length > 0) {
                inspectRulesList(rule.cssRules);
                continue;
            }
            if (!rule.selectorText || !rule.style) continue;
            const isHiding =
                rule.style.display === 'none' ||
                rule.style.visibility === 'hidden' ||
                rule.style.opacity === '0';
            if (!isHiding) continue;

            const selectors = String(rule.selectorText).split(',');
            for (let j = 0; j < selectors.length; j++) {
                const sel = selectors[j].trim();
                if (!sel) continue;
                // 目标末端必须是 .avatar / .avatar img / .mes_avatar，绝不能把整个 .mesAvatarWrapper 当作隐藏目标
                if (!/(?:\.avatar|\.mes_avatar)(?:\[[^\]]*\])*(?:\s*>?\s*img)?\s*$/i.test(sel)) continue;

                let targetType = 'body';
                let className = '';
                const explicitMatch = sel.match(/^(body|html|#chat)\.([a-zA-Z_-][a-zA-Z0-9_-]*)(?=[\s>+~:.#\[])/i);
                if (explicitMatch) {
                    const rawTarget = explicitMatch[1].toLowerCase();
                    targetType = rawTarget === '#chat' ? 'chat' : rawTarget;
                    className = explicitMatch[2];
                } else {
                    const bareMatch = sel.match(/^\.([a-zA-Z_-][a-zA-Z0-9_-]*)\s+/);
                    if (bareMatch) {
                        targetType = 'body';
                        className = bareMatch[1];
                    }
                }

                if (!className) continue;
                if (!HIDE_AVATAR_CLASS_RE.test(className)) continue;
                if (EXCLUDE_AVATAR_CLASS_RE.test(className)) continue;

                let score = 0;
                if (/\.mes(?:\b|[\s>+~.#\[])|#chat\b|\.mesAvatarWrapper\b/i.test(sel)) score += 3;
                if (targetType === 'body') score += 1;
                if (/\.avatar\s*$/i.test(sel) || /\.avatar\s*>?\s*img\s*$/i.test(sel)) score += 1;
                if (score > bestScore) {
                    bestScore = score;
                    bestMatch = { targetType, className };
                }
            }
        }
    };

    try {
        const sheets = stDoc.styleSheets || [];
        for (let s = 0; s < sheets.length; s++) {
            const sheet = sheets[s];
            if (!sheet || isPluginOrUserCustomStyleSheet(sheet)) continue;
            let rules = null;
            try {
                rules = sheet.cssRules;
            } catch (e) {
                continue;
            }
            inspectRulesList(rules);
        }
    } catch (e) {}

    // 兜底：若样式表受限，检查 body / #chat 上是否已存在酒馆原生隐藏头像 class
    if (!bestMatch) {
        const checkElClasses = (el, targetType) => {
            if (!el || !el.classList) return null;
            for (let i = 0; i < el.classList.length; i++) {
                const cls = el.classList[i];
                if (HIDE_AVATAR_CLASS_RE.test(cls) && !EXCLUDE_AVATAR_CLASS_RE.test(cls)) {
                    return { targetType, className: cls };
                }
            }
            return null;
        };
        bestMatch = checkElClasses(stDoc.body, 'body') || checkElClasses(stDoc.getElementById('chat'), 'chat');
    }

    if (bestMatch) {
        bgmRuntime.nativeAvatarRuleCache = bestMatch;
    }
    return bestMatch;
}

function findNativeAvatarHideCheckbox(stDoc) {
    if (!stDoc) return null;
    for (let i = 0; i < NATIVE_AVATAR_CHECKBOX_IDS.length; i++) {
        const el = stDoc.getElementById(NATIVE_AVATAR_CHECKBOX_IDS[i]);
        if (el && el.tagName === 'INPUT' && el.type === 'checkbox') {
            return el;
        }
    }
    try {
        const settingsRoot = stDoc.getElementById('user-settings-block') || stDoc;
        const boxes = settingsRoot.querySelectorAll('input[type="checkbox"]');
        for (let i = 0; i < boxes.length; i++) {
            const box = boxes[i];
            const idOrName = `${box.id || ''} ${box.name || ''}`;
            if (HIDE_AVATAR_CLASS_RE.test(idOrName)) return box;
            let labelText = '';
            if (box.id) {
                const lbl = settingsRoot.querySelector(`label[for="${box.id}"]`);
                if (lbl) labelText += ` ${lbl.textContent || ''}`;
            }
            const wrapLabel = box.closest('label');
            if (wrapLabel) labelText += ` ${wrapLabel.textContent || ''}`;
            if (/隐藏.*头像|hide\s*(?:chat\s*)?avatars?/i.test(labelText)) {
                return box;
            }
        }
    } catch (e) {}
    return null;
}

function readNativeAvatarHiddenState(stDoc, stWin) {
    const checkbox = findNativeAvatarHideCheckbox(stDoc);
    if (checkbox) return Boolean(checkbox.checked);

    try {
        const ctx = stWin && stWin.SillyTavern && typeof stWin.SillyTavern.getContext === 'function'
            ? stWin.SillyTavern.getContext()
            : null;
        const pu = (ctx && ctx.powerUserSettings) || (stWin && stWin.power_user) || null;
        if (pu && typeof pu === 'object') {
            for (let i = 0; i < NATIVE_AVATAR_SETTING_KEYS.length; i++) {
                const key = NATIVE_AVATAR_SETTING_KEYS[i];
                if (typeof pu[key] === 'boolean') return pu[key];
            }
        }
    } catch (e) {}

    return Boolean(bgmRuntime.initialNativeAvatarHidden);
}

// 仅在兜底 CSS 模式下判断 .avatar 自身是否承载了装饰背景图（避免把装饰图层一并藏掉）
function hasDecorativeLayerOnAvatarBox(stDoc, stWin) {
    try {
        const avatars = stDoc.querySelectorAll('#chat .mes .mesAvatarWrapper .avatar, #chat .mes > .avatar');
        const checkLimit = Math.min(avatars.length, 6);
        for (let i = 0; i < checkLimit; i++) {
            const el = avatars[i];
            const cs = stWin.getComputedStyle(el);
            if (cs && cs.backgroundImage && cs.backgroundImage !== 'none' && /url\s*\(/i.test(cs.backgroundImage)) {
                return true;
            }
            const csBefore = stWin.getComputedStyle(el, '::before');
            if (csBefore && csBefore.backgroundImage && csBefore.backgroundImage !== 'none' && /url\s*\(/i.test(csBefore.backgroundImage)) {
                return true;
            }
            const csAfter = stWin.getComputedStyle(el, '::after');
            if (csAfter && csAfter.backgroundImage && csAfter.backgroundImage !== 'none' && /url\s*\(/i.test(csAfter.backgroundImage)) {
                return true;
            }
        }
    } catch (e) {}

    try {
        const $ta = getCustomCssTextarea();
        const rawCss = $ta.length > 0 ? String($ta.val() || '') : '';
        if (rawCss && /\.avatar(?:\s*::?(?:before|after))?\s*\{[^}]*url\s*\(/i.test(rawCss)) {
            return true;
        }
    } catch (e) {}

    return false;
}

function restoreNativeAvatarClassIfModified(stDoc, stWin) {
    if (!bgmRuntime.avatarNativeClassModified) return;
    const rule = detectNativeAvatarHideRule(stDoc);
    if (rule) {
        const targetEl = getTargetElementForAvatarRule(stDoc, rule.targetType);
        if (targetEl && targetEl.classList) {
            const shouldBeHidden = readNativeAvatarHiddenState(stDoc, stWin);
            targetEl.classList.toggle(rule.className, shouldBeHidden);
        }
    }
    bgmRuntime.avatarNativeClassModified = false;
    bgmRuntime.initialNativeAvatarHidden = null;
}

function applyPresetAvatarOverride(stDoc, stWin, avatarOverride) {
    const nativeRule = detectNativeAvatarHideRule(stDoc);
    const nativeTargetEl = nativeRule ? getTargetElementForAvatarRule(stDoc, nativeRule.targetType) : null;

    if (!avatarOverride) {
        restoreNativeAvatarClassIfModified(stDoc, stWin);
        return '';
    }

    // 轨道 A（优先）：直接镜像酒馆原生隐藏头像 class，绝不修改 power_user、不勾选原生复选框、不触发保存
    if (nativeRule && nativeTargetEl && nativeTargetEl.classList) {
        if (!bgmRuntime.avatarNativeClassModified) {
            bgmRuntime.initialNativeAvatarHidden = nativeTargetEl.classList.contains(nativeRule.className);
            bgmRuntime.avatarNativeClassModified = true;
        }
        nativeTargetEl.classList.toggle(nativeRule.className, avatarOverride === 'hide');
        return '';
    }

    // 轨道 B（兜底）：未检测到酒馆原生 class 时，绝不隐藏 .mesAvatarWrapper（保留外层装饰图与楼层信息）
    if (avatarOverride === 'hide') {
        if (hasDecorativeLayerOnAvatarBox(stDoc, stWin)) {
            return `\n/* Preset-Only Avatar Override: hide (preserve decorative layer on .avatar) */\n#chat .mes .mesAvatarWrapper .avatar img,\n#chat .mes > .avatar img {\n    display: none !important;\n    opacity: 0 !important;\n    visibility: hidden !important;\n}\n`;
        }
        return `\n/* Preset-Only Avatar Override: hide (preserve .mesAvatarWrapper decorative layer) */\n#chat .mes .mesAvatarWrapper .avatar,\n#chat .mes > .avatar {\n    display: none !important;\n}\n`;
    }

    if (avatarOverride === 'show') {
        return `\n/* Preset-Only Avatar Override: show (restore .avatar without touching .mesAvatarWrapper layout) */\n#chat .mes .mesAvatarWrapper .avatar,\n#chat .mes > .avatar {\n    display: block !important;\n}\n#chat .mes .mesAvatarWrapper .avatar img,\n#chat .mes > .avatar img {\n    display: block !important;\n    opacity: 1 !important;\n    visibility: visible !important;\n}\n`;
    }

    return '';
}

export function getBgmStatusSummary() {
    const ws = bgmRuntime.workingState;
    if (!ws) return '方案:默认';
    if (ws.basePresetName) return `方案:${ws.basePresetName}`;
    const cCount = Object.keys(ws.colors || {}).length;
    const iCount = Object.keys(ws.images || {}).length;
    if (cCount > 0 || iCount > 0 || ws.avatarOverride) {
        const avTag = ws.avatarOverride === 'hide' ? '·藏头' : (ws.avatarOverride === 'show' ? '·显头' : '');
        return `临时(图${iCount}·色${cCount}${avTag})`;
    }
    return '方案:默认';
}

export function isCurrentInstanceActive() {
    const stWin = getStWin();
    return !!bgmRuntime.instanceToken && stWin.__BGM_ACTIVE_INSTANCE_TOKEN === bgmRuntime.instanceToken;
}

export function revokeListUrls(urlList) {
    (urlList || []).forEach((url) => {
        try { URL.revokeObjectURL(url); } catch (e) {}
    });
}

// 检测当前聊天是否在酒馆中显式锁定了专属聊天背景（仅查 chatMetadata，绝不误把全局默认背景当成角色锁定背景）
export function getChatLockedBackground() {
    try {
        const ctx = getStContext();
        const stWin = getStWin();
        const meta = (ctx && ctx.chatMetadata) || (stWin && stWin.chat_metadata) || null;
        if (meta && typeof meta === 'object') {
            const raw = meta.custom_background || meta.bg_custom || '';
            if (typeof raw === 'string') {
                const clean = raw.trim();
                if (clean && !/^(none|null|undefined)$/i.test(clean)) {
                    return clean;
                }
            }
        }
    } catch (e) {}
    return '';
}

export function getCurrentChatBgScopeKey() {
    try {
        const ctx = getStContext();
        const stWin = getStWin();
        const chatId = (ctx && (ctx.chatId || ctx.chat_id)) || (stWin && stWin.this_chid !== undefined ? `ch_${stWin.this_chid}` : '') || '';
        const groupId = (ctx && ctx.groupId) || (stWin && stWin.selected_group) || '';
        const lockedBg = getChatLockedBackground();
        return `${String(groupId || chatId || 'default')}::${lockedBg}`;
    } catch (e) {
        return '';
    }
}

// 用户在当前聊天内主动切换/应用带关联背景的配方时，允许该配方背景立即生效，
// 同时绝不越权覆盖切换到其他聊天后其他角色自己绑定的专属聊天背景。
export function markCurrentChatBypassLockedBg() {
    bgmRuntime.bgBypassChatLockedForKey = getCurrentChatBgScopeKey();
}

export function createEmptyWorkingState(themeNameRaw) {
    return {
        themeName: normalizeThemeKey(themeNameRaw || getCurrentThemeName()),
        basePresetId: '',
        basePresetName: '',
        isDirty: false,
        colors: {},
        colorCoords: {},
        images: {},
        linkedBg: '',
        manualBgOverride: '',
        avatarOverride: '',
        bgYieldedToNative: false,
    };
}

export function clearPendingThemeSwitchTimers() {
    bgmRuntime.activeThemeSwitchTimers.forEach((t) => clearTimeout(t));
    bgmRuntime.activeThemeSwitchTimers = [];
    bgmRuntime.chatBgRefreshTimers.forEach((t) => clearTimeout(t));
    bgmRuntime.chatBgRefreshTimers = [];
}

export async function loadSavedActiveStateForTheme(themeNameRaw) {
    const themeKey = normalizeThemeKey(themeNameRaw || getCurrentThemeName());
    if (!themeKey || getIsNukingDB()) return createEmptyWorkingState(themeKey);

    const pointer = await BGMData.loadPointerForTheme(themeKey);
    const savedManualBg = pointer.manualBgOverride || '';
    if (pointer.isReset || !pointer.activePresetId) {
        const emptyState = createEmptyWorkingState(themeKey);
        if (savedManualBg) {
            emptyState.manualBgOverride = savedManualBg;
            emptyState.linkedBg = savedManualBg;
            emptyState.bgYieldedToNative = true;
        }
        return emptyState;
    }

    const presetsMeta = await BGMData.loadPresetsMeta(themeKey);
    const matched = presetsMeta.find((p) => p.id === pointer.activePresetId);
    if (!matched) {
        const emptyState = createEmptyWorkingState(themeKey);
        if (savedManualBg) {
            emptyState.manualBgOverride = savedManualBg;
            emptyState.linkedBg = savedManualBg;
            emptyState.bgYieldedToNative = true;
        }
        return emptyState;
    }

    const lazyImages = await BGMData.loadPresetImagesById(matched.id, matched.imagePaths);
    return {
        themeName: themeKey,
        basePresetId: matched.id,
        basePresetName: matched.name,
        isDirty: false,
        colors: Object.assign({}, matched.colors || {}),
        colorCoords: Object.assign({}, matched.colorCoords || {}),
        images: Object.assign({}, lazyImages || {}),
        linkedBg: savedManualBg || matched.linkedBg || '',
        manualBgOverride: savedManualBg,
        avatarOverride: matched.avatarOverride === 'hide' || matched.avatarOverride === 'show' ? matched.avatarOverride : '',
        bgYieldedToNative: Boolean(savedManualBg),
    };
}

export function removeAllScriptOverlayStyles() {
    const stDoc = getStDoc();
    const stWin = getStWin();
    bgmRuntime.bgBypassChatLockedForKey = '';
    bgmRuntime.lastColorCssSig = null;
    restoreNativeAvatarClassIfModified(stDoc, stWin);
    removeAllElementsById(stDoc, INJECT_IMAGE_STYLE_ID);
    removeAllElementsById(stDoc, INJECT_COLOR_STYLE_ID);
    revokeListUrls(bgmRuntime.activeObjectUrls);
    bgmRuntime.activeObjectUrls = [];
    syncPluginUiThemeVars({});
    emitToolboxEvent('bgm-colors-changed', { source: 'bgm-reset' });
}

// 轨道 1：纯 <style id="native-bgm-color-overrides">（颜色变量 + 关联/手动背景 #bg1 + 方案级隐藏/显示头像覆盖）
export function applyWorkingColorStyleOnly(options = {}) {
    if (getIsNukingDB() || !isCurrentInstanceActive()) return;
    const silentIfUnchanged = Boolean(options && options.silentIfUnchanged);
    const stDoc = getStDoc();
    const stWin = getStWin();
    const ws = bgmRuntime.workingState || createEmptyWorkingState(getCurrentThemeName());
    const colors = ws.colors || {};
    const manualBg = String(ws.manualBgOverride || '').trim();
    const linkedBg = String(ws.linkedBg || '').trim();
    const avatarOverride = ws.avatarOverride === 'hide' || ws.avatarOverride === 'show' ? ws.avatarOverride : '';
    const themeKey = ws.themeName || getCurrentThemeName();

    let cssRules = '';
    let hasColorChanges = false;
    ST_COLOR_CONFIG.forEach((item) => {
        if (colors[item.key]) {
            hasColorChanges = true;
            const val = String(colors[item.key]).trim();
            cssRules += `    ${item.cssVar}: ${val} !important;\n`;
        }
    });

    // 若当前聊天确实在酒馆中绑定了专属聊天背景，则礼让该角色专属背景（除非用户刚刚在该聊天内主动切换了配方）；
    // 否则优先保持用户手动选中的背景（manualBgOverride），其次保持当前配方绑定的关联背景（linkedBg），
    // 绝不让切角色时酒馆默认背景或 #bg_custom 残留覆盖掉当前背景。
    const chatLockedBg = getChatLockedBackground();
    const bypassLockedInThisChat = Boolean(
        chatLockedBg &&
        bgmRuntime.bgBypassChatLockedForKey &&
        bgmRuntime.bgBypassChatLockedForKey === getCurrentChatBgScopeKey()
    );
    const effectiveBg = manualBg || (!ws.bgYieldedToNative ? linkedBg : '');
    let bgCssBlock = '';
    if (effectiveBg && (!chatLockedBg || bypassLockedInThisChat)) {
        const encodedBg = encodeURIComponent(effectiveBg).replace(/%2F/g, '/');
        bgCssBlock =
            `\nhtml body #bg1 {\n    background-image: url("backgrounds/${encodedBg}") !important;\n}\n` +
            `html body #bg_custom[style*="backgrounds/"] {\n    background-image: none !important;\n}\n`;
    }

    // 仅作用于当前配色/换图方案的聊天头像覆盖，镜像酒馆原生隐藏头像机制并保留装饰图层
    const avatarCssBlock = applyPresetAvatarOverride(stDoc, stWin, avatarOverride);

    const fullColorCss = (hasColorChanges || bgCssBlock || avatarCssBlock)
        ? (hasColorChanges ? `html:root, html, body {\n${cssRules}}` : '') + bgCssBlock + avatarCssBlock
        : '';
    const nextSig = `${themeKey}::${avatarOverride}::${fullColorCss}`;
    if (silentIfUnchanged && bgmRuntime.lastColorCssSig === nextSig) {
        const existingEl = stDoc.getElementById(INJECT_COLOR_STYLE_ID);
        if (Boolean(fullColorCss) === Boolean(existingEl)) {
            return;
        }
    }
    bgmRuntime.lastColorCssSig = nextSig;

    if (fullColorCss) {
        upsertSingleStyleTag(stDoc, INJECT_COLOR_STYLE_ID, fullColorCss, themeKey);
    } else {
        removeAllElementsById(stDoc, INJECT_COLOR_STYLE_ID);
    }

    syncPluginUiThemeVars(colors);
    emitToolboxEvent('bgm-colors-changed', { source: 'bgm', themeKey });
    emitToolboxEvent('status-changed', { source: 'bgm' });
}

// 用户在酒馆原生背景面板点击切换背景图时：
// - 若点击全局背景列表（非聊天专属锁），持久化记录为本机 manualBgOverride，切到其他未绑背景的角色也不会被重置
// - 若点击聊天专属背景列表（#bg_custom_content），仅作为该聊天的专属背景，不改写全局手动背景记忆
export function handleNativeBackgroundPicked(pickedBgRaw, options = {}) {
    if (!isCurrentInstanceActive() || getIsNukingDB()) return;
    if (!bgmRuntime.workingState) {
        bgmRuntime.workingState = createEmptyWorkingState(getCurrentThemeName());
    }
    const isPerChatCustomPick = Boolean(options && options.isPerChatCustom);
    const cleanBg = String(pickedBgRaw || '').trim();

    if (isPerChatCustomPick) {
        bgmRuntime.bgBypassChatLockedForKey = '';
        // 聊天专属背景由酒馆 chat_metadata 管理，延迟刷新让 applyWorkingColorStyleOnly 按当前聊天的锁定状态生效
        setTimeout(() => {
            if (!isCurrentInstanceActive() || getIsNukingDB()) return;
            applyWorkingColorStyleOnly();
        }, 90);
        return;
    }

    bgmRuntime.bgBypassChatLockedForKey = '';

    bgmRuntime.workingState.bgYieldedToNative = true;
    bgmRuntime.workingState.manualBgOverride = cleanBg;
    bgmRuntime.workingState.linkedBg = cleanBg;
    bgmRuntime.workingState.isDirty = !!(
        bgmRuntime.workingState.basePresetId ||
        Object.keys(bgmRuntime.workingState.colors || {}).length > 0 ||
        Object.keys(bgmRuntime.workingState.images || {}).length > 0 ||
        bgmRuntime.workingState.avatarOverride
    );

    const curTheme = bgmRuntime.workingState.themeName || getCurrentThemeName();
    if (curTheme) {
        BGMData.savePointerForTheme(curTheme, {
            themeName: curTheme,
            activePresetId: bgmRuntime.workingState.basePresetId || '',
            activePresetName: bgmRuntime.workingState.basePresetName || '',
            manualBgOverride: cleanBg,
            isReset: !bgmRuntime.workingState.basePresetId,
            updatedAt: Date.now(),
        }).catch(() => {});
    }

    applyWorkingColorStyleOnly();
    if (typeof bgmRuntime.activePopupBgSyncCallback === 'function') {
        bgmRuntime.activePopupBgSyncCallback(cleanBg);
    }
}

// 切换聊天角色后校准背景层（在有专属聊天背景的角色与普通角色之间平滑切换，绝不丢配方背景或手动背景）
export function scheduleChatChangedBgRefresh() {
    if (!isCurrentInstanceActive() || getIsNukingDB()) return;
    bgmRuntime.chatBgRefreshTimers.forEach((t) => clearTimeout(t));
    bgmRuntime.chatBgRefreshTimers = [];

    const ws = bgmRuntime.workingState;
    const hasActiveBgOverride = Boolean(
        ws && (String(ws.manualBgOverride || '').trim() || (!ws.bgYieldedToNative && String(ws.linkedBg || '').trim()))
    );
    if (!hasActiveBgOverride && !(ws && ws.avatarOverride)) {
        return;
    }

    [80, 260, 620].forEach((delay) => {
        const tid = setTimeout(() => {
            if (!isCurrentInstanceActive() || getIsNukingDB()) return;
            applyWorkingColorStyleOnly({ silentIfUnchanged: true });
        }, delay);
        bgmRuntime.chatBgRefreshTimers.push(tid);
    });
}

// 轨道 2：纯 <style id="native-bgm-injected-overrides">（精准属性级换图抽取）
export function applyWorkingImageStyleOnly() {
    if (getIsNukingDB() || !isCurrentInstanceActive()) return;
    const stDoc = getStDoc();
    const ws = bgmRuntime.workingState || createEmptyWorkingState(getCurrentThemeName());
    const imageOverrides = ws.images || {};
    const themeKey = ws.themeName || getCurrentThemeName();
    const overrideKeys = Object.keys(imageOverrides);

    const prevUrlsToRevoke = bgmRuntime.activeObjectUrls;
    const nextObjectUrls = [];

    if (overrideKeys.length === 0) {
        bgmRuntime.activeObjectUrls = [];
        removeAllElementsById(stDoc, INJECT_IMAGE_STYLE_ID);
        setTimeout(() => revokeListUrls(prevUrlsToRevoke), 80);
        return;
    }

    const $ta = getCustomCssTextarea();
    const originalCss = $ta.length > 0 ? String($ta.val() || '') : '';
    if (!originalCss) {
        bgmRuntime.activeObjectUrls = [];
        removeAllElementsById(stDoc, INJECT_IMAGE_STYLE_ID);
        setTimeout(() => revokeListUrls(prevUrlsToRevoke), 80);
        return;
    }

    const urlReplacementMap = new Map();
    overrideKeys.forEach((oldUrl) => {
        if (!originalCss.includes(oldUrl)) return;
        const fileData = imageOverrides[oldUrl];
        let injectUrl = '';
        if (fileData instanceof Blob) {
            injectUrl = URL.createObjectURL(fileData);
            nextObjectUrls.push(injectUrl);
        } else if (typeof fileData === 'string' && fileData.trim()) {
            injectUrl = fileData.trim();
        }
        if (injectUrl) {
            urlReplacementMap.set(oldUrl, injectUrl);
        }
    });

    bgmRuntime.activeObjectUrls = nextObjectUrls;

    if (urlReplacementMap.size > 0) {
        const targetedCss = buildTargetedImageOverrideCss(originalCss, urlReplacementMap);
        if (targetedCss) {
            const finalImgCss = `/* ST-betterCSS BGM - Targeted Image Overrides [${themeKey}] */\n${targetedCss}`;
            upsertSingleStyleTag(stDoc, INJECT_IMAGE_STYLE_ID, finalImgCss, themeKey);
            const colorStyleEl = stDoc.getElementById(INJECT_COLOR_STYLE_ID);
            const mountTarget = stDoc.body || stDoc.head || stDoc.documentElement;
            if (colorStyleEl && mountTarget) {
                mountTarget.appendChild(colorStyleEl);
            }
        } else {
            removeAllElementsById(stDoc, INJECT_IMAGE_STYLE_ID);
        }
    } else {
        removeAllElementsById(stDoc, INJECT_IMAGE_STYLE_ID);
    }

    setTimeout(() => revokeListUrls(prevUrlsToRevoke), 80);
}

export function applyWorkingStateStylesSync() {
    applyWorkingColorStyleOnly();
    applyWorkingImageStyleOnly();
}

export async function handleThemeSwitchLifecycle(newThemeRaw) {
    if (getIsNukingDB() || !isCurrentInstanceActive()) return;
    const nextTheme = normalizeThemeKey(newThemeRaw || getCurrentThemeName());
    if (!nextTheme) return;

    clearPendingThemeSwitchTimers();
    const mySeq = ++bgmRuntime.currentSwitchSeq;
    bgmRuntime.lastActiveThemeName = nextTheme;

    removeAllScriptOverlayStyles();

    const loadedState = await loadSavedActiveStateForTheme(nextTheme);
    if (mySeq !== bgmRuntime.currentSwitchSeq || !isCurrentInstanceActive()) return;

    bgmRuntime.workingState = loadedState;
    applyWorkingStateStylesSync();

    [120, 380, 750].forEach((delay) => {
        const tid = setTimeout(() => {
            if (mySeq !== bgmRuntime.currentSwitchSeq || !isCurrentInstanceActive()) return;
            if (!bgmRuntime.workingState || bgmRuntime.workingState.themeName !== nextTheme) return;
            if (Object.keys(bgmRuntime.workingState.images || {}).length > 0) {
                applyWorkingImageStyleOnly();
            }
            if (bgmRuntime.workingState.avatarOverride) {
                applyWorkingColorStyleOnly();
            }
            syncPluginUiThemeVars(bgmRuntime.workingState.colors || {});
        }, delay);
        bgmRuntime.activeThemeSwitchTimers.push(tid);
    });

    if (typeof bgmRuntime.activePopupRefreshCallback === 'function') {
        bgmRuntime.activePopupRefreshCallback(nextTheme);
    }
}
