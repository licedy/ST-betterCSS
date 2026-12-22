// 模块六：头像工坊 - 对话头像识别、未裁剪原图加载、图片上传与纯对话 CSS 注入引擎
import { getStContext, getStDoc, getStRequestHeaders, getStWin } from '../shared/env.js';
import { removeAllElementsById } from '../shared/utils.js';
import {
    AVATAR_BINDINGS_STYLE_ID,
    AVATAR_MODAL_ROOT_ID,
    AVATAR_POPOVER_ID,
    SAFE_FALLBACK_SVG,
} from './constants.js';
import {
    avatarRuntime,
    cleanPath,
    getCurrentChatBuckets,
    getCurrentChatScope,
    getSlotKey,
    isCroppedImagePath,
    isPluginGeneratedPath,
    resolveOverrideInChat,
} from './storage.js';

export function extractAvatarKeyFromSrc(rawSrc) {
    if (!rawSrc || typeof rawSrc !== 'string') return '';
    try {
        if (rawSrc.includes('file=')) {
            const match = rawSrc.match(/[?&]file=([^&#]+)/);
            if (match && match[1]) {
                return decodeURIComponent(match[1]);
            }
        }
        const withoutOrigin = rawSrc.replace(/^https?:\/\/[^/]+/i, '');
        const clean = withoutOrigin.split('?')[0].split('#')[0];
        const parts = clean.split('/').filter(Boolean);
        if (parts.length > 0) {
            return decodeURIComponent(parts[parts.length - 1]);
        }
    } catch (e) {}
    return '';
}

export function resolveCurrentCharacterAvatarKey() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const ctx = getStContext();
    const chid = ctx && ctx.characterId !== undefined ? ctx.characterId : stWin.this_chid;
    const chars = (ctx && ctx.characters) || stWin.characters;
    if (chid !== undefined && chid !== null && chars && chars[chid] && chars[chid].avatar) {
        return String(chars[chid].avatar);
    }
    const previewImg = stDoc.getElementById('avatar_load_preview');
    if (previewImg) {
        const key = extractAvatarKeyFromSrc(previewImg.getAttribute('src') || previewImg.src || '');
        if (key && !isPluginGeneratedPath(key)) return key;
    }
    return '';
}

export function resolveCurrentUserAvatarKey() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const ctx = getStContext();
    if (ctx && ctx.userAvatar && typeof ctx.userAvatar === 'string') {
        return String(ctx.userAvatar);
    }
    if (stWin.user_avatar && typeof stWin.user_avatar === 'string') {
        return String(stWin.user_avatar);
    }
    const selContainer = stDoc.querySelector(
        '#user_avatar_block .avatar_container.selected[data-avatar-id], #user_avatar_block [data-avatar-id].selected'
    );
    if (selContainer) {
        const aid = selContainer.getAttribute('data-avatar-id');
        if (aid) return aid;
    }
    const selImg = stDoc.querySelector('#user_avatar_block .selected img');
    if (selImg) {
        const k = extractAvatarKeyFromSrc(selImg.getAttribute('src') || '');
        if (k && !isPluginGeneratedPath(k)) return k;
    }
    return '';
}

export function buildFallbackTargetInfo(isUser) {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const ctx = getStContext();

    // 优先在当前对话中找一条匹配身份的消息头像以获得最精准信息
    const selector = isUser ? '#chat .mes[is_user="true"]' : '#chat .mes:not([is_user="true"])';
    const mesList = stDoc.querySelectorAll(selector);
    if (mesList && mesList.length > 0) {
        const target = buildMesAvatarTarget(mesList[mesList.length - 1]);
        if (target) return target;
    }

    if (isUser) {
        const avatarKey = resolveCurrentUserAvatarKey() || 'user-default.png';
        const userName = (ctx && ctx.name1) || stWin.name1 || 'User';
        return {
            imgEl: null,
            mesEl: null,
            avatarKey,
            isUser: true,
            label: `User · ${userName}`,
            origSrc: `/User Avatars/${encodeURIComponent(avatarKey)}`,
            rawSrc: `/User Avatars/${encodeURIComponent(avatarKey)}`,
        };
    }

    const avatarKey = resolveCurrentCharacterAvatarKey() || 'char-default.png';
    const chid = ctx && ctx.characterId !== undefined ? ctx.characterId : stWin.this_chid;
    const chars = (ctx && ctx.characters) || stWin.characters;
    const charName =
        (chid !== undefined && chid !== null && chars && chars[chid] && chars[chid].name) ||
        (ctx && ctx.name2) ||
        stWin.name2 ||
        'Char';
    return {
        imgEl: null,
        mesEl: null,
        avatarKey,
        isUser: false,
        label: `Char · ${charName}`,
        origSrc: `/characters/${encodeURIComponent(avatarKey)}`,
        rawSrc: `/characters/${encodeURIComponent(avatarKey)}`,
    };
}

function isPointInRect(x, y, rect, pad = 0) {
    if (!rect || (rect.width <= 0 && rect.height <= 0)) return false;
    return x >= rect.left - pad && x <= rect.right + pad && y >= rect.top - pad && y <= rect.bottom + pad;
}

export function buildMesAvatarTarget(mesEl, explicitImgEl = null) {
    if (!mesEl) return null;
    const stWin = getStWin();
    const imgEl = explicitImgEl || mesEl.querySelector('.avatar img, .mesAvatarWrapper img, img.avatar');
    if (!imgEl) return null;

    const rawAttrSrc = imgEl.getAttribute('src') || '';
    if (!imgEl.getAttribute('data-tt-orig-src') && rawAttrSrc && !isPluginGeneratedPath(rawAttrSrc)) {
        imgEl.setAttribute('data-tt-orig-src', rawAttrSrc);
    }
    const origSrc = imgEl.getAttribute('data-tt-orig-src') || imgEl.getAttribute('data-st-orig-src') || rawAttrSrc;

    let isUserFromChatData = null;
    let chatMsgObj = null;
    const mesIdAttr = mesEl.getAttribute('mesid');
    const ctx = getStContext();
    const chatArr = ctx && Array.isArray(ctx.chat) ? ctx.chat : Array.isArray(stWin.chat) ? stWin.chat : null;
    if (mesIdAttr !== null && mesIdAttr !== '' && chatArr) {
        const idx = parseInt(mesIdAttr, 10);
        if (!Number.isNaN(idx) && chatArr[idx]) {
            chatMsgObj = chatArr[idx];
            if (typeof chatMsgObj.is_user === 'boolean') {
                isUserFromChatData = chatMsgObj.is_user;
            }
        }
    }

    const isUserFromDom =
        mesEl.getAttribute('is_user') === 'true' ||
        mesEl.getAttribute('is_user') === '1' ||
        mesEl.classList.contains('is_user');
    const isUserFromSrc = /User(?:\s|%20)Avatars|type=persona|user-default/i.test(origSrc);
    const isCharFromSrc = /\/characters\/|type=avatar/i.test(origSrc);

    let isUser = false;
    if (isUserFromChatData !== null) {
        isUser = isUserFromChatData;
    } else if (isUserFromDom) {
        isUser = true;
    } else if (isUserFromSrc && !isCharFromSrc) {
        isUser = true;
    }

    let extractedKey = extractAvatarKeyFromSrc(origSrc);
    if (isPluginGeneratedPath(extractedKey)) {
        extractedKey = '';
    }
    if (!extractedKey && chatMsgObj && chatMsgObj.force_avatar) {
        const faKey = extractAvatarKeyFromSrc(String(chatMsgObj.force_avatar));
        if (faKey && !isPluginGeneratedPath(faKey)) extractedKey = faKey;
    }

    let avatarKey = extractedKey;
    if (!avatarKey) {
        avatarKey = isUser
            ? resolveCurrentUserAvatarKey() || 'user-default.png'
            : resolveCurrentCharacterAvatarKey() || 'char-default.png';
    }

    const chNameEl = mesEl.querySelector('.name_text, .ch_name');
    const chName =
        (chatMsgObj && chatMsgObj.name) ||
        (chNameEl && chNameEl.textContent ? chNameEl.textContent.trim().split('\n')[0].trim() : '') ||
        (isUser ? 'User' : 'Char');
    const label = (isUser ? 'User · ' : 'Char · ') + chName;

    return {
        imgEl,
        mesEl,
        avatarKey,
        isUser,
        label,
        origSrc,
        rawSrc: imgEl.src || origSrc,
    };
}

export function resolveAvatarTargetFromEvent(ev) {
    if (!ev) return null;
    const stDoc = getStDoc();
    const rawTarget = ev.target;
    const el = rawTarget && rawTarget.nodeType === 1 ? rawTarget : rawTarget && rawTarget.parentElement ? rawTarget.parentElement : null;
    if (!el || !el.closest) return null;

    if (el.closest(`#${AVATAR_POPOVER_ID}, #${AVATAR_MODAL_ROOT_ID}`)) {
        return null;
    }

    const clickedMes = el.closest('#chat .mes');
    if (!clickedMes) return null;

    if (
        el.closest(
            '.mes_buttons, .mes_edit_buttons, .swipes-counter, .swipe_left, .swipe_right, ' +
                '.mes_reasoning, .mes_reasoning_header, .mes_reasoning_details, .mes_reasoning_content, ' +
                '.mes_text, details, summary, [role="button"], button, input, textarea, select, a'
        )
    ) {
        return null;
    }

    const avImg = clickedMes.querySelector('.avatar img, .mesAvatarWrapper img, img.avatar');
    if (!avImg) return null;

    const avatarHost = avImg.closest('.avatar') || avImg.closest('.mesAvatarWrapper');
    const isNodeInsideAvatar = (node) => Boolean(node && (node === avImg || (avatarHost && avatarHost.contains(node))));

    // 1. 实际触发节点必须在头像容器内部（若点在叠于头像上方的思维链、正文或其它层上，直接放行）
    if (!isNodeInsideAvatar(el)) {
        return null;
    }

    const cx =
        typeof ev.clientX === 'number'
            ? ev.clientX
            : ev.changedTouches && ev.changedTouches[0]
            ? ev.changedTouches[0].clientX
            : -1;
    const cy =
        typeof ev.clientY === 'number'
            ? ev.clientY
            : ev.changedTouches && ev.changedTouches[0]
            ? ev.changedTouches[0].clientY
            : -1;

    // 2. 视觉最顶层命中校验：若当前坐标处有思维链、浮层或任意非头像元素覆盖在头像上方，绝不拦截
    if (cx >= 0 && cy >= 0 && typeof stDoc.elementFromPoint === 'function') {
        const topEl = stDoc.elementFromPoint(cx, cy);
        if (topEl && !isNodeInsideAvatar(topEl)) {
            return null;
        }
    }

    const imgRect = avImg.getBoundingClientRect();
    if (imgRect.width <= 0 || imgRect.height <= 0) return null;

    if (cx >= 0 && cy >= 0) {
        if (!isPointInRect(cx, cy, imgRect, 0)) return null;
    }

    return buildMesAvatarTarget(clickedMes, avImg);
}

// ============================================================================
// 未裁剪原图加载与酒馆图片上传
// ============================================================================
function extractDataUrlFromRenderedImg(imgEl) {
    if (!imgEl) return null;
    const stDoc = getStDoc();
    try {
        const w = imgEl.naturalWidth || imgEl.width || 0;
        const h = imgEl.naturalHeight || imgEl.height || 0;
        if (w <= 0 || h <= 0) return null;
        const canvas = stDoc.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(imgEl, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/png');
        if (dataUrl && dataUrl.length > 64) return dataUrl;
    } catch (e) {}
    return null;
}

export function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            if (reader.result) resolve(String(reader.result));
            else reject(new Error('FileReader empty'));
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

export async function loadCropSourceDataUrl(targetInfo, explicitOriginalUrl) {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const buckets = getCurrentChatBuckets(false);
    const slotKey = getSlotKey(targetInfo);
    const avatarKey = targetInfo.avatarKey;
    const boundOriginalPath = explicitOriginalUrl !== undefined ? explicitOriginalUrl : buckets.bindings[slotKey] || '';

    const candidates = [];
    if (boundOriginalPath && !isCroppedImagePath(boundOriginalPath)) {
        candidates.push(cleanPath(boundOriginalPath));
    }
    if (targetInfo.origSrc && !isCroppedImagePath(targetInfo.origSrc)) {
        candidates.push(cleanPath(targetInfo.origSrc));
    }
    if (avatarKey) {
        if (targetInfo.isUser) {
            candidates.push(`/User Avatars/${encodeURIComponent(avatarKey)}`);
            candidates.push(`/User Avatars/${avatarKey}`);
            candidates.push(`/thumbnail?type=persona&file=${encodeURIComponent(avatarKey)}`);
            candidates.push(`/img/${encodeURIComponent(avatarKey)}`);
        } else {
            candidates.push(`/characters/${encodeURIComponent(avatarKey)}`);
            candidates.push(`/characters/${avatarKey}`);
            candidates.push(`/thumbnail?type=avatar&file=${encodeURIComponent(avatarKey)}`);
            candidates.push(`/img/${encodeURIComponent(avatarKey)}`);
        }
    }
    if (targetInfo.imgEl && targetInfo.imgEl.src && !isCroppedImagePath(targetInfo.imgEl.src)) {
        candidates.push(targetInfo.imgEl.src);
    }

    for (let i = 0; i < candidates.length; i++) {
        const url = candidates[i];
        if (!url) continue;
        if (url.startsWith('data:')) return url;
        try {
            const resp = await stWin.fetch(url, { cache: 'no-cache' });
            if (resp && resp.ok) {
                const blob = await resp.blob();
                if (blob && blob.size > 0 && (!blob.type || blob.type.startsWith('image/'))) {
                    return await blobToDataUrl(blob);
                }
            }
        } catch (e) {}
    }

    const directCanvasUrl = extractDataUrlFromRenderedImg(targetInfo.imgEl);
    if (directCanvasUrl) return directCanvasUrl;

    if (targetInfo.isUser) {
        const selUserImg = stDoc.querySelector('#user_avatar_block .selected img, #your_avatar_button img');
        const userCanvasUrl = extractDataUrlFromRenderedImg(selUserImg);
        if (userCanvasUrl) return userCanvasUrl;
    } else {
        const previewEl = stDoc.getElementById('avatar_load_preview');
        const previewCanvasUrl = extractDataUrlFromRenderedImg(previewEl);
        if (previewCanvasUrl) return previewCanvasUrl;
    }

    return SAFE_FALLBACK_SVG;
}

export async function uploadImageToTavernServer(base64Data, prefix = 'tt_avatar') {
    const stWin = getStWin();
    const match = String(base64Data || '').match(/^data:image\/([a-zA-Z0-9+]+);base64,(.+)$/);
    if (!match) throw new Error('无效的图像数据格式');
    const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
    const rawBase64 = match[2];
    const filename = `${prefix}_${Date.now()}_${Math.floor(Math.random() * 1000)}.${ext}`;

    const response = await stWin.fetch('/api/images/upload', {
        method: 'POST',
        headers: getStRequestHeaders(),
        body: JSON.stringify({
            image: rawBase64,
            format: ext,
            ch_name: '',
            filename,
        }),
    });

    if (!response.ok) {
        throw new Error(`上传服务器失败 (${response.status})`);
    }
    const resJson = await response.json();
    if (!resJson || !resJson.path) {
        throw new Error('服务器未返回有效图片路径');
    }
    return cleanPath(resJson.path);
}

// ============================================================================
// 仅按【当前对话】解析头像覆盖状态并注入 CSS
// ============================================================================
function verifyImageUrl(url, cb) {
    const stWin = getStWin();
    if (!url) {
        cb(false);
        return;
    }
    if (avatarRuntime.verifiedUrlCache[url] === true) {
        cb(true);
        return;
    }
    if (avatarRuntime.verifiedUrlCache[url] === false) {
        cb(false);
        return;
    }
    const probe = new stWin.Image();
    probe.onload = () => {
        probe.onload = null;
        probe.onerror = null;
        avatarRuntime.verifiedUrlCache[url] = true;
        cb(true);
    };
    probe.onerror = () => {
        probe.onload = null;
        probe.onerror = null;
        avatarRuntime.verifiedUrlCache[url] = false;
        cb(false);
    };
    probe.src = url;
}

export function applyAvatarCss(force = false) {
    const stDoc = getStDoc();
    const currentChat = getCurrentChatScope();
    avatarRuntime.lastObservedChatScope = currentChat;

    const chatBuckets = getCurrentChatBuckets(false);
    const allSlots = {};
    Object.keys(chatBuckets.bindings).forEach((ck1) => {
        allSlots[ck1] = true;
    });
    Object.keys(chatBuckets.crops).forEach((ck2) => {
        allSlots[ck2] = true;
    });

    const activeEntries = [];
    Object.keys(allSlots).forEach((rawSlot) => {
        const isUser = rawSlot.startsWith('user::');
        const rawAvatarId = rawSlot.replace(/^(?:user|char)::/, '');
        if (!rawAvatarId) return;
        const finalUrl = resolveOverrideInChat(chatBuckets, rawSlot, rawAvatarId);
        if (finalUrl) {
            activeEntries.push({
                slotKey: rawSlot,
                avatarKey: rawAvatarId,
                url: finalUrl,
                isUser,
            });
        }
    });

    const sig = `chat:${currentChat}|${JSON.stringify(activeEntries)}`;
    if (!force && sig === avatarRuntime.lastCssSignature) return;
    avatarRuntime.lastCssSignature = sig;

    let styleEl = stDoc.getElementById(AVATAR_BINDINGS_STYLE_ID);
    if (!styleEl) {
        styleEl = stDoc.createElement('style');
        styleEl.id = AVATAR_BINDINGS_STYLE_ID;
        (stDoc.head || stDoc.documentElement).appendChild(styleEl);
    }

    if (activeEntries.length === 0) {
        styleEl.innerHTML = '';
        return;
    }

    const validRules = [];
    let pending = activeEntries.length;

    activeEntries.forEach((entry) => {
        verifyImageUrl(entry.url, (ok) => {
            if (ok) {
                const rawId = entry.avatarKey;
                const encId = encodeURIComponent(rawId);
                const spaceEncId = rawId.replace(/ /g, '%20');
                const safeUrl = entry.url.replace(/"/g, '\\"');
                const selectors = [];
                if (entry.isUser) {
                    selectors.push(`#chat .mes[is_user="true"] .avatar img[src*="${rawId}"]`);
                    selectors.push(`#chat .mes[is_user="true"] .avatar img[src*="${encId}"]`);
                    if (spaceEncId !== rawId && spaceEncId !== encId) {
                        selectors.push(`#chat .mes[is_user="true"] .avatar img[src*="${spaceEncId}"]`);
                    }
                    if (rawId === 'user-default.png' || rawId === resolveCurrentUserAvatarKey()) {
                        selectors.push('#chat .mes[is_user="true"] .avatar img');
                    }
                    selectors.push(`.zoomed_avatar img[src*="${rawId}"]`);
                    selectors.push(`.zoomed_avatar img[src*="${encId}"]`);
                } else {
                    selectors.push(`#chat .mes:not([is_user="true"]) .avatar img[src*="${rawId}"]`);
                    selectors.push(`#chat .mes:not([is_user="true"]) .avatar img[src*="${encId}"]`);
                    if (spaceEncId !== rawId && spaceEncId !== encId) {
                        selectors.push(`#chat .mes:not([is_user="true"]) .avatar img[src*="${spaceEncId}"]`);
                    }
                    selectors.push(`.zoomed_avatar img[src*="${rawId}"]`);
                    selectors.push(`.zoomed_avatar img[src*="${encId}"]`);
                }
                validRules.push(
                    `${selectors.join(',\n')} { content: url("${safeUrl}") !important; object-fit: cover !important; }`
                );
            }
            pending--;
            if (pending === 0) {
                styleEl.innerHTML = validRules.join('\n');
            }
        });
    });
}

export function removeAvatarBindingsStyle() {
    const stDoc = getStDoc();
    removeAllElementsById(stDoc, AVATAR_BINDINGS_STYLE_ID);
    avatarRuntime.lastCssSignature = '';
}
