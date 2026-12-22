// 模块六：头像工坊 - 自由比例裁剪器弹窗、公共图库弹窗、总控中心与紧凑悬浮操作栏
import { getStDoc, getStWin, notify } from '../shared/env.js';
import { syncPluginUiThemeVars } from '../shared/theme-sync.js';
import { escapeHtml } from '../shared/utils.js';
import { AVATAR_MODAL_ROOT_ID, AVATAR_POPOVER_ID, AVATAR_STUDIO_LOG_PREFIX, SAFE_FALLBACK_SVG } from './constants.js';
import {
    addOriginalToPublicGallery,
    avatarRuntime,
    cleanPath,
    getActiveCropUrlForBase,
    getActiveOverrideUrlForTarget,
    getAvatarStore,
    getCurrentChatBuckets,
    getPublicGalleryList,
    getSavedCropBox,
    getSlotKey,
    isCroppedImagePath,
    mergeAvatarStoreData,
    removeOriginalFromPublicGallery,
    saveAvatarStore,
    setSavedCropBox,
} from './storage.js';
import {
    applyAvatarCss,
    blobToDataUrl,
    buildFallbackTargetInfo,
    loadCropSourceDataUrl,
    uploadImageToTavernServer,
} from './avatar-engine.js';
import { scheduleAutoUnlockChecks } from './theme-unlock.js';

export function closeStudioModal() {
    const stDoc = getStDoc();
    const existing = stDoc.getElementById(AVATAR_MODAL_ROOT_ID);
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
}

export function closeActionPopover() {
    const stDoc = getStDoc();
    const pop = stDoc.getElementById(AVATAR_POPOVER_ID);
    if (pop && pop.parentNode) pop.parentNode.removeChild(pop);
}

export function unbindAvatarForCurrentChat(targetInfo) {
    const slotKey = getSlotKey(targetInfo);
    const chatB = getCurrentChatBuckets(false);
    delete chatB.bindings[slotKey];
    delete chatB.crops[slotKey];
    delete chatB.cropBoxes[slotKey];
    saveAvatarStore();
    applyAvatarCss(true);
    notify('info', '已恢复当前对话默认头像', '头像工坊');
}

// ============================================================================
// 自由比例裁剪器弹窗（仅保存在当前对话，记忆选框坐标，手机端紧凑布局）
// ============================================================================
export async function openCropperModal(targetInfo, explicitOriginalUrl) {
    const stDoc = getStDoc();
    syncPluginUiThemeVars();
    closeActionPopover();
    closeStudioModal();

    const buckets = getCurrentChatBuckets(false);
    const slotKey = getSlotKey(targetInfo);
    const avatarKey = targetInfo.avatarKey;
    const baseOriginalKey = explicitOriginalUrl
        ? cleanPath(explicitOriginalUrl)
        : buckets.bindings[slotKey]
        ? cleanPath(buckets.bindings[slotKey])
        : avatarKey;

    const dataUrl = await loadCropSourceDataUrl(targetInfo, explicitOriginalUrl);
    const savedBoxMem = getSavedCropBox(slotKey, baseOriginalKey);
    const publicGalName = targetInfo.isUser ? 'User图库' : 'Char图库';

    const pubList = getPublicGalleryList(targetInfo.isUser);
    const alreadyInGallery = pubList.includes(cleanPath(baseOriginalKey));

    const backdrop = stDoc.createElement('div');
    backdrop.className = 'tt-studio-backdrop';
    backdrop.id = AVATAR_MODAL_ROOT_ID;

    const modal = stDoc.createElement('div');
    modal.className = 'tt-studio-modal';

    modal.innerHTML = `
        <div class="tt-studio-header">
            <div style="min-width:0;flex:1;">
                <div style="font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                    <i class="fa-solid fa-crop-simple"></i> 裁剪 · ${escapeHtml(targetInfo.label)}
                </div>
                <div style="font-size:10px;opacity:0.72;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                    ${escapeHtml(buckets.chatId)}
                </div>
            </div>
            <button type="button" class="tt-btn" id="tt-crop-close-top" title="关闭"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="tt-studio-body">
            <div style="display:flex;flex-wrap:wrap;gap:4px;align-items:center;justify-content:space-between;">
                <div style="display:flex;flex-wrap:wrap;gap:4px;" id="tt-ratio-bar">
                    <button type="button" class="tt-btn tt-btn-primary" data-ratio="0">自由</button>
                    <button type="button" class="tt-btn" data-ratio="1">1:1</button>
                    <button type="button" class="tt-btn" data-ratio="0.6667">2:3</button>
                    <button type="button" class="tt-btn" data-ratio="0.75">3:4</button>
                    <button type="button" class="tt-btn" data-ratio="1.3333">4:3</button>
                    <button type="button" class="tt-btn" data-ratio="1.7778">16:9</button>
                </div>
                <button type="button" class="tt-btn" id="tt-crop-reset-box" title="恢复完整原图大小">
                    <i class="fa-solid fa-rotate-left"></i> 重置选框
                </button>
            </div>
            <div class="tt-crop-stage" id="tt-crop-stage">
                <div class="tt-crop-img-wrap" id="tt-crop-img-wrap">
                    <img id="tt-crop-target-img" style="max-width:min(440px, 84vw);max-height:clamp(165px, 34vh, 250px);display:block;pointer-events:none;" />
                    <div class="tt-crop-box" id="tt-crop-box">
                        <div class="tt-crop-handle nw" data-dir="nw"></div>
                        <div class="tt-crop-handle ne" data-dir="ne"></div>
                        <div class="tt-crop-handle sw" data-dir="sw"></div>
                        <div class="tt-crop-handle se" data-dir="se"></div>
                    </div>
                </div>
            </div>
        </div>
        <div class="tt-studio-footer">
            <label class="tt-checkbox-label">
                <input type="checkbox" id="tt-crop-add-to-gallery" ${alreadyInGallery ? 'checked disabled' : ''} />
                <span>${alreadyInGallery ? `已在${publicGalName}` : `原图入${publicGalName}`}</span>
            </label>
            <div style="display:flex;gap:6px;align-items:center;">
                <button type="button" class="tt-btn" id="tt-crop-cancel">取消</button>
                <button type="button" class="tt-btn tt-btn-primary" id="tt-crop-apply-btn">
                    <i class="fa-solid fa-check"></i> 确认裁剪
                </button>
            </div>
        </div>
    `;

    backdrop.appendChild(modal);
    (stDoc.body || stDoc.documentElement).appendChild(backdrop);

    const imgNode = modal.querySelector('#tt-crop-target-img');
    const cropBoxEl = modal.querySelector('#tt-crop-box');
    const ratioBtns = modal.querySelectorAll('#tt-ratio-bar [data-ratio]');
    let ratio = savedBoxMem && typeof savedBoxMem.ratio === 'number' ? savedBoxMem.ratio : 0;
    const box = { x: 0, y: 0, w: 100, h: 100 };

    const syncRatioButtonsUI = () => {
        ratioBtns.forEach((b) => {
            const rVal = parseFloat(b.getAttribute('data-ratio') || '0') || 0;
            if (Math.abs(rVal - ratio) < 0.01) b.classList.add('tt-btn-primary');
            else b.classList.remove('tt-btn-primary');
        });
    };
    syncRatioButtonsUI();

    const syncBoxUI = () => {
        cropBoxEl.style.left = `${box.x}px`;
        cropBoxEl.style.top = `${box.y}px`;
        cropBoxEl.style.width = `${box.w}px`;
        cropBoxEl.style.height = `${box.h}px`;
    };

    const resetBoxToFullOrRatio = (useFullWhenFree) => {
        const iw = imgNode.clientWidth || 200;
        const ih = imgNode.clientHeight || 200;
        if (ratio <= 0 && useFullWhenFree) {
            box.x = 0;
            box.y = 0;
            box.w = iw;
            box.h = ih;
            syncBoxUI();
            return;
        }
        let bw = iw * 0.82;
        let bh = ih * 0.82;
        if (ratio > 0) {
            if (bw / bh > ratio) bw = bh * ratio;
            else bh = bw / ratio;
        }
        box.w = Math.max(28, Math.min(iw, bw));
        box.h = Math.max(28, Math.min(ih, bh));
        box.x = (iw - box.w) / 2;
        box.y = (ih - box.h) / 2;
        syncBoxUI();
    };

    const initBoxOnLoad = () => {
        const iw = imgNode.clientWidth || 200;
        const ih = imgNode.clientHeight || 200;
        if (savedBoxMem && savedBoxMem.rw > 0 && savedBoxMem.rh > 0) {
            box.w = Math.max(24, Math.min(iw, savedBoxMem.rw * iw));
            box.h = Math.max(24, Math.min(ih, savedBoxMem.rh * ih));
            box.x = Math.max(0, Math.min(iw - box.w, savedBoxMem.rx * iw));
            box.y = Math.max(0, Math.min(ih - box.h, savedBoxMem.ry * ih));
            syncBoxUI();
        } else {
            resetBoxToFullOrRatio(false);
        }
    };

    imgNode.onload = () => {
        imgNode.onload = null;
        imgNode.onerror = null;
        initBoxOnLoad();
    };
    imgNode.onerror = () => {
        imgNode.onload = null;
        imgNode.onerror = null;
        imgNode.src = SAFE_FALLBACK_SVG;
        setTimeout(initBoxOnLoad, 30);
    };
    imgNode.src = dataUrl;

    ratioBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
            ratio = parseFloat(btn.getAttribute('data-ratio') || '0') || 0;
            syncRatioButtonsUI();
            resetBoxToFullOrRatio(false);
        });
    });

    modal.querySelector('#tt-crop-reset-box').addEventListener('click', () => {
        ratio = 0;
        syncRatioButtonsUI();
        resetBoxToFullOrRatio(true);
    });

    modal.querySelector('#tt-crop-close-top').addEventListener('click', closeStudioModal);
    modal.querySelector('#tt-crop-cancel').addEventListener('click', closeStudioModal);

    let backdropDownOnSelf = false;
    backdrop.addEventListener('pointerdown', (ev) => {
        backdropDownOnSelf = ev.target === backdrop;
    });
    backdrop.addEventListener('click', (ev) => {
        const shouldClose = backdropDownOnSelf && ev.target === backdrop;
        backdropDownOnSelf = false;
        if (shouldClose) closeStudioModal();
    });

    let dragState = null;
    cropBoxEl.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation();
        ev.preventDefault();
        const handle = ev.target.closest ? ev.target.closest('.tt-crop-handle') : null;
        dragState = {
            mode: handle ? handle.getAttribute('data-dir') : 'move',
            startX: ev.clientX,
            startY: ev.clientY,
            startBox: { x: box.x, y: box.y, w: box.w, h: box.h },
        };
        try {
            cropBoxEl.setPointerCapture(ev.pointerId);
        } catch (e) {}
    });

    cropBoxEl.addEventListener('pointermove', (ev) => {
        if (!dragState) return;
        const iw = imgNode.clientWidth || 200;
        const ih = imgNode.clientHeight || 200;
        const dx = ev.clientX - dragState.startX;
        const dy = ev.clientY - dragState.startY;
        const sb = dragState.startBox;

        if (dragState.mode === 'move') {
            box.x = Math.max(0, Math.min(iw - sb.w, sb.x + dx));
            box.y = Math.max(0, Math.min(ih - sb.h, sb.y + dy));
        } else {
            let nw = sb.w;
            let nh = sb.h;
            let nx = sb.x;
            let ny = sb.y;
            if (dragState.mode.includes('e')) nw = Math.max(24, Math.min(iw - sb.x, sb.w + dx));
            if (dragState.mode.includes('s')) nh = Math.max(24, Math.min(ih - sb.y, sb.h + dy));
            if (dragState.mode.includes('w')) {
                const maxDx = sb.w - 24;
                const clampedDx = Math.max(-sb.x, Math.min(maxDx, dx));
                nx = sb.x + clampedDx;
                nw = sb.w - clampedDx;
            }
            if (dragState.mode.includes('n')) {
                const maxDy = sb.h - 24;
                const clampedDy = Math.max(-sb.y, Math.min(maxDy, dy));
                ny = sb.y + clampedDy;
                nh = sb.h - clampedDy;
            }
            if (ratio > 0) {
                nh = nw / ratio;
                if (ny + nh > ih) {
                    nh = ih - ny;
                    nw = nh * ratio;
                }
            }
            box.x = nx;
            box.y = ny;
            box.w = nw;
            box.h = nh;
        }
        syncBoxUI();
    });

    const endCropDrag = () => {
        dragState = null;
    };
    cropBoxEl.addEventListener('pointerup', endCropDrag);
    cropBoxEl.addEventListener('pointercancel', endCropDrag);

    async function performCropAndUpload() {
        const natW = imgNode.naturalWidth || imgNode.clientWidth || 200;
        const natH = imgNode.naturalHeight || imgNode.clientHeight || 200;
        const dispW = imgNode.clientWidth || 200;
        const dispH = imgNode.clientHeight || 200;
        const scaleX = natW / dispW;
        const scaleY = natH / dispH;

        const sx = Math.max(0, box.x * scaleX);
        const sy = Math.max(0, box.y * scaleY);
        const sw = Math.max(16, Math.min(natW - sx, box.w * scaleX));
        const sh = Math.max(16, Math.min(natH - sy, box.h * scaleY));

        const canvas = stDoc.createElement('canvas');
        canvas.width = Math.round(sw);
        canvas.height = Math.round(sh);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(imgNode, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        const croppedBase64 = canvas.toDataURL('image/png');
        return await uploadImageToTavernServer(croppedBase64, 'tt_crop');
    }

    modal.querySelector('#tt-crop-apply-btn').addEventListener('click', async () => {
        try {
            const dispW = imgNode.clientWidth || 200;
            const dispH = imgNode.clientHeight || 200;
            const isFullImageReset =
                box.x <= 2 && box.y <= 2 && Math.abs(box.w - dispW) <= 4 && Math.abs(box.h - dispH) <= 4;
            const addToGalleryCheckbox = modal.querySelector('#tt-crop-add-to-gallery');
            const shouldAddToGallery =
                addToGalleryCheckbox && addToGalleryCheckbox.checked && !addToGalleryCheckbox.disabled;

            const curBuckets = getCurrentChatBuckets(true);

            if (shouldAddToGallery) {
                let origToSave = baseOriginalKey;
                if (!origToSave.startsWith('/user/images/')) {
                    const origPrefix = targetInfo.isUser ? 'tt_user_orig' : 'tt_char_orig';
                    origToSave = await uploadImageToTavernServer(dataUrl, origPrefix);
                }
                addOriginalToPublicGallery(targetInfo.isUser, origToSave);
                avatarRuntime.verifiedUrlCache[origToSave] = true;
            }

            if (explicitOriginalUrl) {
                curBuckets.bindings[slotKey] = cleanPath(explicitOriginalUrl);
            }

            if (isFullImageReset) {
                if (curBuckets.crops[slotKey]) {
                    delete curBuckets.crops[slotKey][baseOriginalKey];
                }
                setSavedCropBox(slotKey, baseOriginalKey, null);
                saveAvatarStore();
                applyAvatarCss(true);
                closeStudioModal();
                notify('success', '已恢复完整原图显示', '头像工坊');
                return;
            }

            const savedCropPath = await performCropAndUpload();
            if (!curBuckets.crops[slotKey] || typeof curBuckets.crops[slotKey] !== 'object') {
                curBuckets.crops[slotKey] = {};
            }
            curBuckets.crops[slotKey][baseOriginalKey] = savedCropPath;

            setSavedCropBox(slotKey, baseOriginalKey, {
                rx: box.x / dispW,
                ry: box.y / dispH,
                rw: box.w / dispW,
                rh: box.h / dispH,
                ratio,
            });

            avatarRuntime.verifiedUrlCache[savedCropPath] = true;
            saveAvatarStore();
            applyAvatarCss(true);
            closeStudioModal();
            notify('success', '已保存裁剪至当前对话', '头像工坊');
        } catch (err) {
            notify('error', `裁剪失败: ${err && err.message ? err.message : err}`, '头像工坊');
        }
    });
}

// ============================================================================
// 公共图库弹窗（既可由双击某头像打开，也可由插件菜单/设置总控入口切换 Char/User 打开）
// ============================================================================
export function openGalleryModal(initialTargetInfo, options = {}) {
    const stDoc = getStDoc();
    syncPluginUiThemeVars();
    closeActionPopover();
    closeStudioModal();

    const showHubControls = Boolean(options.showHubControls);
    let targetInfo = initialTargetInfo || buildFallbackTargetInfo(false);

    const backdrop = stDoc.createElement('div');
    backdrop.className = 'tt-studio-backdrop';
    backdrop.id = AVATAR_MODAL_ROOT_ID;

    const modal = stDoc.createElement('div');
    modal.className = 'tt-studio-modal';

    const store = getAvatarStore();

    modal.innerHTML = `
        <div class="tt-studio-header">
            <div style="min-width:0;flex:1;">
                <div style="font-size:12.5px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" id="tt-gal-header-title"></div>
                <div style="font-size:10px;opacity:0.72;" id="tt-gal-scope-desc"></div>
            </div>
            <button type="button" class="tt-btn" id="tt-gal-close"><i class="fa-solid fa-xmark"></i></button>
        </div>
        <div class="tt-studio-body">
            ${
                showHubControls
                    ? `
                <div class="tt-hub-tabs">
                    <button type="button" class="tt-hub-tab ${!targetInfo.isUser ? 'is-active' : ''}" data-hub-role="char">Char 公共图库</button>
                    <button type="button" class="tt-hub-tab ${targetInfo.isUser ? 'is-active' : ''}" data-hub-role="user">User 公共图库</button>
                </div>
            `
                    : ''
            }
            <div style="display:flex;flex-wrap:wrap;gap:5px;align-items:center;justify-content:space-between;">
                <div style="display:flex;flex-wrap:wrap;gap:5px;">
                    <button type="button" class="tt-btn tt-btn-primary" id="tt-gal-upload-btn"><i class="fa-solid fa-cloud-arrow-up"></i> 上传原图</button>
                    <button type="button" class="tt-btn" id="tt-gal-crop-current"><i class="fa-solid fa-crop-simple"></i> 裁剪当前</button>
                    <input type="file" id="tt-gal-file-input" accept="image/*" multiple style="display:none;" />
                </div>
                <div style="display:flex;gap:4px;">
                    <button type="button" class="tt-btn" id="tt-gal-export-json" title="导出头像工坊备份"><i class="fa-solid fa-file-export"></i> 导出</button>
                    <button type="button" class="tt-btn" id="tt-gal-import-json" title="导入头像工坊备份"><i class="fa-solid fa-file-import"></i> 导入</button>
                    <input type="file" id="tt-gal-json-input" accept=".json" style="display:none;" />
                </div>
            </div>
            <div class="tt-gallery-grid" id="tt-gallery-grid"></div>
            ${
                showHubControls
                    ? `
                <div class="tt-hub-settings-bar">
                    <label class="tt-popover-toggle">
                        <input type="checkbox" id="tt-hub-dblclick-avatar" ${store.enableDoubleClickAvatar !== false ? 'checked' : ''} />
                        <span>双击头像呼出</span>
                    </label>
                    <label class="tt-popover-toggle">
                        <input type="checkbox" id="tt-hub-no-zoom" ${store.disableSingleClickZoom ? 'checked' : ''} />
                        <span>单击不放大</span>
                    </label>
                    <label class="tt-popover-toggle">
                        <input type="checkbox" id="tt-hub-auto-unlock" ${store.autoUnlockThemeBind ? 'checked' : ''} />
                        <span>自动解绑同步主题锁</span>
                    </label>
                </div>
            `
                    : ''
            }
        </div>
    `;

    backdrop.appendChild(modal);
    (stDoc.body || stDoc.documentElement).appendChild(backdrop);

    const headerTitleEl = modal.querySelector('#tt-gal-header-title');
    const gridEl = modal.querySelector('#tt-gallery-grid');
    const scopeDescEl = modal.querySelector('#tt-gal-scope-desc');

    const renderGalleryItems = () => {
        const slotKey = getSlotKey(targetInfo);
        const avatarKey = targetInfo.avatarKey;
        const galleryTitle = targetInfo.isUser ? 'User 公共图库' : 'Char 公共图库';
        headerTitleEl.innerHTML = `<i class="fa-solid fa-images"></i> ${escapeHtml(galleryTitle)} · ${escapeHtml(targetInfo.label)}`;

        const curBuckets = getCurrentChatBuckets(false);
        scopeDescEl.textContent = curBuckets.chatId || '当前对话';

        const boundOriginal = curBuckets.bindings[slotKey] ? cleanPath(curBuckets.bindings[slotKey]) : '';
        const defaultCropUrl = getActiveCropUrlForBase(slotKey, avatarKey);
        gridEl.innerHTML = '';

        const resetCard = stDoc.createElement('div');
        resetCard.className = `tt-gallery-card${!boundOriginal ? ' is-bound' : ''}`;
        resetCard.innerHTML = `
            <div style="width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:4px;text-align:center;">
                <i class="fa-solid fa-rotate-left" style="font-size:16px;color:var(--bgm-accent, var(--SmartThemeQuoteColor, #60a5fa));"></i>
                <span style="font-size:10px;font-weight:700;line-height:1.2;">默认头像</span>
                <span style="font-size:9px;opacity:0.68;">${!boundOriginal ? '使用中' : '点此恢复'}</span>
            </div>
        `;

        if (defaultCropUrl) {
            const defBadge = stDoc.createElement('span');
            defBadge.className = 'tt-crop-badge';
            defBadge.textContent = '已裁';
            resetCard.appendChild(defBadge);
        }

        const defCropBtn = stDoc.createElement('button');
        defCropBtn.type = 'button';
        defCropBtn.className = 'tt-gallery-del';
        defCropBtn.style.left = '3px';
        defCropBtn.style.right = 'auto';
        defCropBtn.style.background = 'rgba(37, 99, 235, 0.9)';
        defCropBtn.title = '裁剪默认头像';
        defCropBtn.innerHTML = '<i class="fa-solid fa-crop-simple"></i>';
        defCropBtn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            const b = getCurrentChatBuckets(true);
            delete b.bindings[slotKey];
            saveAvatarStore();
            applyAvatarCss(true);
            openCropperModal(targetInfo, '');
        });
        resetCard.appendChild(defCropBtn);

        resetCard.addEventListener('click', () => {
            const b = getCurrentChatBuckets(true);
            delete b.bindings[slotKey];
            saveAvatarStore();
            applyAvatarCss(true);
            renderGalleryItems();
            notify('info', '已恢复当前对话默认头像', '头像工坊');
        });
        gridEl.appendChild(resetCard);

        const publicGalleryList = getPublicGalleryList(targetInfo.isUser);
        publicGalleryList.forEach((rawImgPath) => {
            const imgPath = cleanPath(rawImgPath);
            if (!imgPath || isCroppedImagePath(imgPath)) return;

            const card = stDoc.createElement('div');
            const isSelected = boundOriginal === imgPath;
            const cropForThisOriginal = getActiveCropUrlForBase(slotKey, imgPath);
            card.className = `tt-gallery-card${isSelected ? ' is-bound' : ''}`;

            const img = stDoc.createElement('img');
            img.loading = 'lazy';
            img.onerror = function () {
                this.onerror = null;
                this.src = SAFE_FALLBACK_SVG;
            };
            img.src = imgPath;
            card.appendChild(img);

            if (cropForThisOriginal) {
                const badge = stDoc.createElement('span');
                badge.className = 'tt-crop-badge';
                badge.textContent = '已裁';
                card.appendChild(badge);
            }

            const cropBtn = stDoc.createElement('button');
            cropBtn.type = 'button';
            cropBtn.className = 'tt-gallery-del';
            cropBtn.style.left = '3px';
            cropBtn.style.right = 'auto';
            cropBtn.style.background = 'rgba(37, 99, 235, 0.9)';
            cropBtn.title = '裁剪此图';
            cropBtn.innerHTML = '<i class="fa-solid fa-crop-simple"></i>';
            cropBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                openCropperModal(targetInfo, imgPath);
            });
            card.appendChild(cropBtn);

            const delBtn = stDoc.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'tt-gallery-del';
            delBtn.title = '从图库删除';
            delBtn.innerHTML = '<i class="fa-solid fa-trash"></i>';
            delBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                removeOriginalFromPublicGallery(targetInfo.isUser, imgPath);
                saveAvatarStore();
                applyAvatarCss(true);
                renderGalleryItems();
                notify('info', '已从公共图库移除', '头像工坊');
            });
            card.appendChild(delBtn);

            card.addEventListener('click', () => {
                const b = getCurrentChatBuckets(true);
                b.bindings[slotKey] = imgPath;
                avatarRuntime.verifiedUrlCache[imgPath] = true;
                saveAvatarStore();
                applyAvatarCss(true);
                renderGalleryItems();
                notify('success', '已在当前对话应用此头像', '头像工坊');
            });

            gridEl.appendChild(card);
        });
    };

    renderGalleryItems();

    if (showHubControls) {
        modal.querySelectorAll('.tt-hub-tab[data-hub-role]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const isUserTab = btn.getAttribute('data-hub-role') === 'user';
                targetInfo = buildFallbackTargetInfo(isUserTab);
                modal.querySelectorAll('.tt-hub-tab').forEach((t) => t.classList.remove('is-active'));
                btn.classList.add('is-active');
                renderGalleryItems();
            });
        });

        const dblClickCb = modal.querySelector('#tt-hub-dblclick-avatar');
        if (dblClickCb) {
            dblClickCb.addEventListener('change', (ev) => {
                store.enableDoubleClickAvatar = Boolean(ev.target.checked);
                saveAvatarStore();
                notify('info', store.enableDoubleClickAvatar ? '已开启双击头像呼出' : '已关闭双击头像呼出', '头像工坊');
            });
        }

        const noZoomCb = modal.querySelector('#tt-hub-no-zoom');
        if (noZoomCb) {
            noZoomCb.addEventListener('change', (ev) => {
                store.disableSingleClickZoom = Boolean(ev.target.checked);
                saveAvatarStore();
                notify('info', store.disableSingleClickZoom ? '已开启单击不放大' : '已恢复单击放大', '头像工坊');
            });
        }

        const autoUnlockCb = modal.querySelector('#tt-hub-auto-unlock');
        if (autoUnlockCb) {
            autoUnlockCb.addEventListener('change', (ev) => {
                store.autoUnlockThemeBind = Boolean(ev.target.checked);
                saveAvatarStore();
                if (store.autoUnlockThemeBind) {
                    scheduleAutoUnlockChecks();
                    notify('info', '已开启自动解绑同步主题锁', '头像工坊');
                } else {
                    notify('info', '已关闭自动解绑同步主题锁', '头像工坊');
                }
            });
        }
    }

    const fileInput = modal.querySelector('#tt-gal-file-input');
    modal.querySelector('#tt-gal-upload-btn').addEventListener('click', () => {
        fileInput.value = '';
        fileInput.click();
    });

    fileInput.addEventListener('change', async (ev) => {
        const files = ev.target.files;
        if (!files || files.length === 0) return;
        let uploadedCount = 0;
        let lastServerPath = '';
        for (let i = 0; i < files.length; i++) {
            try {
                const b64 = await blobToDataUrl(files[i]);
                const prefix = targetInfo.isUser ? 'tt_user_orig' : 'tt_char_orig';
                const serverPath = await uploadImageToTavernServer(b64, prefix);
                addOriginalToPublicGallery(targetInfo.isUser, serverPath);
                avatarRuntime.verifiedUrlCache[serverPath] = true;
                lastServerPath = serverPath;
                uploadedCount++;
            } catch (err) {
                console.error(AVATAR_STUDIO_LOG_PREFIX, '上传图库原图失败:', err);
            }
        }
        if (uploadedCount > 0) {
            if (lastServerPath) {
                const b = getCurrentChatBuckets(true);
                b.bindings[getSlotKey(targetInfo)] = lastServerPath;
            }
            saveAvatarStore();
            applyAvatarCss(true);
            renderGalleryItems();
            notify('success', `已上传 ${uploadedCount} 张原图并在当前对话应用`, '头像工坊');
        }
    });

    modal.querySelector('#tt-gal-crop-current').addEventListener('click', () => {
        openCropperModal(targetInfo);
    });

    modal.querySelector('#tt-gal-export-json').addEventListener('click', () => {
        const curStore = getAvatarStore();
        const blob = new Blob([JSON.stringify(curStore, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = stDoc.createElement('a');
        a.href = url;
        a.download = `TT-AvatarStudio-Backup-${Date.now()}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        notify('success', '已导出配置备份', '头像工坊');
    });

    const jsonInput = modal.querySelector('#tt-gal-json-input');
    modal.querySelector('#tt-gal-import-json').addEventListener('click', () => {
        jsonInput.value = '';
        jsonInput.click();
    });
    jsonInput.addEventListener('change', (ev) => {
        const f = ev.target.files && ev.target.files[0];
        if (!f) return;
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const imported = JSON.parse(String(e.target.result || '{}'));
                mergeAvatarStoreData(getAvatarStore(), imported, { preferIncomingFlags: true });
                saveAvatarStore();
                applyAvatarCss(true);
                renderGalleryItems();
                notify('success', '导入成功', '头像工坊');
            } catch (err) {
                notify('error', '配置文件格式有误', '头像工坊');
            }
        };
        reader.readAsText(f);
    });

    modal.querySelector('#tt-gal-close').addEventListener('click', closeStudioModal);

    let backdropDownOnSelf = false;
    backdrop.addEventListener('pointerdown', (ev) => {
        backdropDownOnSelf = ev.target === backdrop;
    });
    backdrop.addEventListener('click', (ev) => {
        const shouldClose = backdropDownOnSelf && ev.target === backdrop;
        backdropDownOnSelf = false;
        if (shouldClose) closeStudioModal();
    });
}

// ============================================================================
// 紧凑悬浮操作栏（仅双击对话界面头像弹出 + 自动解除跨端主题锁定开关）
// ============================================================================
export function openActionPopover(targetInfo, clientX, clientY) {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const now = Date.now();
    if (now - avatarRuntime.lastPopoverOpenTime < 120) return;
    avatarRuntime.lastPopoverOpenTime = now;

    syncPluginUiThemeVars();
    closeActionPopover();

    const store = getAvatarStore();
    const activeOverride = getActiveOverrideUrlForTarget(targetInfo);
    const thumbSrc = activeOverride || (targetInfo.imgEl && targetInfo.imgEl.src) || SAFE_FALLBACK_SVG;

    const pop = stDoc.createElement('div');
    pop.id = AVATAR_POPOVER_ID;

    pop.innerHTML = `
        <div class="tt-popover-header">
            <img class="tt-popover-thumb" id="tt-pop-thumb-img" />
            <div class="tt-popover-meta">
                <div class="tt-popover-title">${escapeHtml(targetInfo.label)}</div>
            </div>
        </div>
        <button type="button" class="tt-popover-btn" id="tt-act-crop"><i class="fa-solid fa-crop-simple"></i> <span>裁剪头像</span></button>
        <button type="button" class="tt-popover-btn" id="tt-act-gallery"><i class="fa-solid fa-images"></i> <span>${
            targetInfo.isUser ? 'User 图库' : 'Char 图库'
        }</span></button>
        <button type="button" class="tt-popover-btn" id="tt-act-reset"><i class="fa-solid fa-rotate-left"></i> <span>恢复默认</span></button>
        <label class="tt-popover-toggle">
            <input type="checkbox" id="tt-act-no-zoom" ${store.disableSingleClickZoom ? 'checked' : ''} />
            <span>单击不放大</span>
        </label>
        <label class="tt-popover-toggle">
            <input type="checkbox" id="tt-act-auto-unlock-theme" ${store.autoUnlockThemeBind ? 'checked' : ''} />
            <span>自动解绑同步主题锁</span>
        </label>
    `;

    (stDoc.body || stDoc.documentElement).appendChild(pop);

    const thumbImg = pop.querySelector('#tt-pop-thumb-img');
    thumbImg.onerror = function () {
        this.onerror = null;
        this.src = SAFE_FALLBACK_SVG;
    };
    thumbImg.src = thumbSrc;

    const vw = stWin.innerWidth || 375;
    const vh = stWin.innerHeight || 667;
    const rect = pop.getBoundingClientRect();
    const pw = rect.width || 210;
    const ph = rect.height || 195;
    const left =
        vw < 520
            ? Math.max(8, Math.min(vw - pw - 8, (clientX || vw / 2) - pw / 2))
            : Math.max(10, Math.min(vw - pw - 10, (clientX || 180) + 8));
    const top = Math.max(10, Math.min(vh - ph - 10, (clientY || 180) - 10));
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;

    pop.querySelector('#tt-act-no-zoom').addEventListener('change', (ev) => {
        ev.stopPropagation();
        store.disableSingleClickZoom = Boolean(ev.target.checked);
        saveAvatarStore();
        notify('info', store.disableSingleClickZoom ? '已开启单击不放大' : '已恢复单击放大', '头像工坊');
    });

    pop.querySelector('#tt-act-auto-unlock-theme').addEventListener('change', (ev) => {
        ev.stopPropagation();
        store.autoUnlockThemeBind = Boolean(ev.target.checked);
        saveAvatarStore();
        if (store.autoUnlockThemeBind) {
            scheduleAutoUnlockChecks();
            notify('info', '已开启自动解绑同步主题锁', '头像工坊');
        } else {
            notify('info', '已关闭自动解绑同步主题锁', '头像工坊');
        }
    });

    pop.querySelector('#tt-act-crop').addEventListener('click', (ev) => {
        ev.stopPropagation();
        openCropperModal(targetInfo);
    });
    pop.querySelector('#tt-act-gallery').addEventListener('click', (ev) => {
        ev.stopPropagation();
        openGalleryModal(targetInfo, { showHubControls: false });
    });
    pop.querySelector('#tt-act-reset').addEventListener('click', (ev) => {
        ev.stopPropagation();
        unbindAvatarForCurrentChat(targetInfo);
        closeActionPopover();
    });
}
