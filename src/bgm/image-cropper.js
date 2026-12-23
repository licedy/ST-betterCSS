// 美化配方 - 换图原比例可视化裁剪弹窗（支持自动读取原图宽高比、单指拖动、双指缩放与比例切换）
import { getStDoc, getStWin } from '../shared/env.js';
import { escapeHtml } from '../shared/utils.js';

function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
}

function gcd(a, b) {
    let x = Math.abs(Math.round(a)) || 1;
    let y = Math.abs(Math.round(b)) || 1;
    while (y) {
        const t = x % y;
        x = y;
        y = t;
    }
    return x || 1;
}

export function formatAspectRatioLabel(w, h) {
    const nw = Number(w) || 0;
    const nh = Number(h) || 0;
    if (nw <= 0 || nh <= 0) return '1:1';
    const ratio = nw / nh;
    const common = [
        [1, 1],
        [4, 3],
        [3, 4],
        [16, 9],
        [9, 16],
        [3, 2],
        [2, 3],
        [5, 4],
        [4, 5],
        [16, 10],
        [10, 16],
        [21, 9],
        [2, 1],
        [1, 2],
    ];
    for (const [rw, rh] of common) {
        if (Math.abs(ratio - rw / rh) / (rw / rh) <= 0.035) {
            return `${rw}:${rh}`;
        }
    }
    const g = gcd(nw, nh);
    const sw = Math.round(nw / g);
    const sh = Math.round(nh / g);
    if (sw <= 16 && sh <= 16) return `${sw}:${sh}`;
    if (ratio >= 1) return `${ratio.toFixed(2).replace(/\.00$/, '')}:1`;
    return `1:${(1 / ratio).toFixed(2).replace(/\.00$/, '')}`;
}

export function detectImageDimensions(src, timeoutMs = 2500) {
    return new Promise((resolve) => {
        if (!src) {
            resolve(null);
            return;
        }
        const stWin = getStWin();
        const ImageCtor = stWin.Image || globalThis.Image;
        if (typeof ImageCtor !== 'function') {
            resolve(null);
            return;
        }

        let tempUrl = '';
        let resolved = false;
        const finish = (res) => {
            if (resolved) return;
            resolved = true;
            clearTimeout(timer);
            if (tempUrl) {
                try { URL.revokeObjectURL(tempUrl); } catch (e) {}
            }
            resolve(res);
        };

        const timer = setTimeout(() => finish(null), timeoutMs);
        const img = new ImageCtor();
        img.onload = () => {
            const w = img.naturalWidth || img.width || 0;
            const h = img.naturalHeight || img.height || 0;
            finish(w > 0 && h > 0 ? { width: w, height: h, ratio: w / h } : null);
        };
        img.onerror = () => finish(null);

        if (src instanceof Blob) {
            try {
                tempUrl = URL.createObjectURL(src);
                img.src = tempUrl;
            } catch (e) {
                finish(null);
            }
        } else {
            img.src = String(src);
        }
    });
}

function loadCropperImage(source) {
    return new Promise((resolve, reject) => {
        const stWin = getStWin();
        const ImageCtor = stWin.Image || globalThis.Image;
        const img = new ImageCtor();
        let tempUrl = '';
        const cleanup = () => {
            if (tempUrl) {
                try { URL.revokeObjectURL(tempUrl); } catch (e) {}
            }
        };

        img.onload = () => {
            cleanup();
            resolve(img);
        };
        img.onerror = () => {
            cleanup();
            reject(new Error('图片加载失败'));
        };

        if (source instanceof Blob) {
            tempUrl = URL.createObjectURL(source);
            img.src = tempUrl;
        } else {
            const urlStr = String(source || '');
            if (/^https?:\/\//i.test(urlStr)) {
                try {
                    const parsed = new URL(urlStr, stWin.location?.href);
                    if (parsed.origin !== stWin.location?.origin) {
                        img.crossOrigin = 'anonymous';
                    }
                } catch (e) {}
            }
            img.src = urlStr;
        }
    });
}

/**
 * 打开可视化原比例裁剪弹窗
 * @param {object} opts
 * @param {File|Blob} [opts.file] 用户选择的新图片文件
 * @param {string} [opts.sourceUrl] 重新裁剪已有图片时的 URL（无 file 时使用）
 * @param {string} [opts.originalUrl] 原 CSS 图片地址（用于自动读取原始宽高比）
 * @param {number} [opts.originalWidth] 已知原图宽（可选）
 * @param {number} [opts.originalHeight] 已知原图高（可选）
 * @returns {Promise<{ action: 'cropped'|'original'|'cancel', file?: File|Blob }>}
 */
export async function openBgmImageCropper({
    file = null,
    sourceUrl = '',
    originalUrl = '',
    originalWidth = 0,
    originalHeight = 0,
} = {}) {
    const stDoc = getStDoc();
    const stWin = getStWin();
    const source = file || sourceUrl;
    if (!source) return { action: 'cancel' };

    let loadedImg;
    try {
        loadedImg = await loadCropperImage(source);
    } catch (e) {
        return file ? { action: 'original', file } : { action: 'cancel' };
    }

    let origW = Number(originalWidth) || 0;
    let origH = Number(originalHeight) || 0;
    if ((origW <= 0 || origH <= 0) && originalUrl) {
        const detected = await detectImageDimensions(originalUrl);
        if (detected) {
            origW = detected.width;
            origH = detected.height;
        }
    }

    const hasOriginalRatio = origW > 0 && origH > 0;
    const origRatio = hasOriginalRatio
        ? clamp(origW / origH, 0.22, 4.5)
        : clamp((loadedImg.naturalWidth || 1) / (loadedImg.naturalHeight || 1), 0.25, 4);
    const origLabel = hasOriginalRatio
        ? `原图 ${formatAspectRatioLabel(origW, origH)}`
        : `图片 ${formatAspectRatioLabel(loadedImg.naturalWidth, loadedImg.naturalHeight)}`;

    const ratioOptions = [
        { id: 'orig', label: origLabel, ratio: origRatio },
        { id: '1:1', label: '1:1', ratio: 1 },
        { id: '3:4', label: '3:4', ratio: 3 / 4 },
        { id: '4:3', label: '4:3', ratio: 4 / 3 },
        { id: '16:9', label: '16:9', ratio: 16 / 9 },
    ];

    const isGif = file && String(file.type || '').toLowerCase() === 'image/gif';

    return new Promise((resolve) => {
        const existing = stDoc.getElementById('bgm-cropper-overlay');
        if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

        const overlay = stDoc.createElement('div');
        overlay.id = 'bgm-cropper-overlay';
        overlay.className = 'bgm-cropper-overlay';
        overlay.innerHTML = `
            <div class="bgm-cropper-box" role="dialog" aria-modal="true" aria-label="裁剪图片">
                <div class="bgm-cropper-head">
                    <span class="bgm-cropper-title"><i class="fa-solid fa-crop-simple"></i> 裁剪图片</span>
                    <button type="button" class="bgm-cropper-close" id="bgm-crop-close" aria-label="关闭"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <div class="bgm-cropper-stage-wrap" id="bgm-crop-stage">
                    <canvas class="bgm-cropper-canvas" id="bgm-crop-canvas"></canvas>
                </div>
                <div class="bgm-cropper-controls">
                    <div class="bgm-cropper-ratios" id="bgm-crop-ratios">
                        ${ratioOptions
                            .map(
                                (opt, idx) =>
                                    `<button type="button" class="bgm-cropper-ratio-btn ${idx === 0 ? 'is-active' : ''}" data-ratio-id="${escapeHtml(opt.id)}">${escapeHtml(opt.label)}</button>`,
                            )
                            .join('')}
                    </div>
                    <div class="bgm-cropper-zoom-row">
                        <span class="bgm-cropper-zoom-label">缩放</span>
                        <input type="range" class="bgm-cropper-zoom-slider" id="bgm-crop-zoom" min="1" max="4" step="0.02" value="1">
                        <span class="bgm-cropper-zoom-val" id="bgm-crop-zoom-val">1.0x</span>
                        <button type="button" class="bgm-cropper-reset-btn" id="bgm-crop-reset" title="重置位置"><i class="fa-solid fa-rotate-left"></i></button>
                    </div>
                </div>
                <div class="bgm-cropper-foot">
                    ${file ? `<button type="button" class="bgm-cropper-btn ghost" id="bgm-crop-skip">${isGif ? '原图直传(动图)' : '原图直传'}</button>` : '<span></span>'}
                    <div class="bgm-cropper-foot-right">
                        <button type="button" class="bgm-cropper-btn outline" id="bgm-crop-cancel">取消</button>
                        <button type="button" class="bgm-cropper-btn primary" id="bgm-crop-confirm">确认裁剪</button>
                    </div>
                </div>
            </div>
        `;

        (stDoc.body || stDoc.documentElement).appendChild(overlay);

        const stageEl = overlay.querySelector('#bgm-crop-stage');
        const canvasEl = overlay.querySelector('#bgm-crop-canvas');
        const zoomInput = overlay.querySelector('#bgm-crop-zoom');
        const zoomValEl = overlay.querySelector('#bgm-crop-zoom-val');
        const ctx = canvasEl.getContext('2d');

        let activeRatio = origRatio;
        let zoom = 1;
        let panX = 0;
        let panY = 0;
        let stageW = 320;
        let stageH = 260;
        let frameW = 200;
        let frameH = 200;
        let frameX = 60;
        let frameY = 30;
        let baseScale = 1;

        const imgW = loadedImg.naturalWidth || loadedImg.width || 1;
        const imgH = loadedImg.naturalHeight || loadedImg.height || 1;

        const recomputeGeometry = (resetPan = false) => {
            const rect = stageEl.getBoundingClientRect();
            stageW = Math.max(220, Math.round(rect.width || 320));
            stageH = Math.max(200, Math.round(rect.height || 260));
            const dpr = Math.min(stWin.devicePixelRatio || 1, 2);
            canvasEl.width = Math.round(stageW * dpr);
            canvasEl.height = Math.round(stageH * dpr);
            canvasEl.style.width = `${stageW}px`;
            canvasEl.style.height = `${stageH}px`;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            const pad = 20;
            const maxW = Math.max(80, stageW - pad * 2);
            const maxH = Math.max(80, stageH - pad * 2);
            if (maxW / maxH > activeRatio) {
                frameH = maxH;
                frameW = frameH * activeRatio;
            } else {
                frameW = maxW;
                frameH = frameW / activeRatio;
            }
            frameX = (stageW - frameW) / 2;
            frameY = (stageH - frameH) / 2;

            // 让图片在 zoom=1 时刚好铺满裁剪框（cover 模式）
            baseScale = Math.max(frameW / imgW, frameH / imgH);
            if (resetPan) {
                zoom = 1;
                panX = 0;
                panY = 0;
            }
            clampPan();
        };

        const clampPan = () => {
            const drawW = imgW * baseScale * zoom;
            const drawH = imgH * baseScale * zoom;
            const maxPanX = Math.max(0, (drawW - frameW) / 2);
            const maxPanY = Math.max(0, (drawH - frameH) / 2);
            panX = clamp(panX, -maxPanX, maxPanX);
            panY = clamp(panY, -maxPanY, maxPanY);
        };

        const renderCanvas = () => {
            ctx.clearRect(0, 0, stageW, stageH);

            // 棋盘底色（便于透明 PNG 辨识）
            ctx.fillStyle = '#15171d';
            ctx.fillRect(0, 0, stageW, stageH);

            const scale = baseScale * zoom;
            const drawW = imgW * scale;
            const drawH = imgH * scale;
            const drawX = stageW / 2 - drawW / 2 + panX;
            const drawY = stageH / 2 - drawH / 2 + panY;

            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.drawImage(loadedImg, drawX, drawY, drawW, drawH);

            // 裁切框外半透明暗遮罩（evenodd 镂空）
            ctx.save();
            ctx.beginPath();
            ctx.rect(0, 0, stageW, stageH);
            ctx.rect(frameX, frameY, frameW, frameH);
            ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
            ctx.fill('evenodd');
            ctx.restore();

            // 三分构图线
            ctx.save();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(frameX + frameW / 3, frameY);
            ctx.lineTo(frameX + frameW / 3, frameY + frameH);
            ctx.moveTo(frameX + (frameW * 2) / 3, frameY);
            ctx.lineTo(frameX + (frameW * 2) / 3, frameY + frameH);
            ctx.moveTo(frameX, frameY + frameH / 3);
            ctx.lineTo(frameX + frameW, frameY + frameH / 3);
            ctx.moveTo(frameX, frameY + (frameH * 2) / 3);
            ctx.lineTo(frameX + frameW, frameY + (frameH * 2) / 3);
            ctx.stroke();

            // 裁切框白边 + 四角折线标尺
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
            ctx.lineWidth = 1.5;
            ctx.strokeRect(frameX + 0.5, frameY + 0.5, frameW - 1, frameH - 1);

            const corner = Math.min(16, frameW * 0.18, frameH * 0.18);
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            // 左上
            ctx.moveTo(frameX, frameY + corner);
            ctx.lineTo(frameX, frameY);
            ctx.lineTo(frameX + corner, frameY);
            // 右上
            ctx.moveTo(frameX + frameW - corner, frameY);
            ctx.lineTo(frameX + frameW, frameY);
            ctx.lineTo(frameX + frameW, frameY + corner);
            // 左下
            ctx.moveTo(frameX, frameY + frameH - corner);
            ctx.lineTo(frameX, frameY + frameH);
            ctx.lineTo(frameX + corner, frameY + frameH);
            // 右下
            ctx.moveTo(frameX + frameW - corner, frameY + frameH);
            ctx.lineTo(frameX + frameW, frameY + frameH);
            ctx.lineTo(frameX + frameW, frameY + frameH - corner);
            ctx.stroke();
            ctx.restore();

            zoomInput.value = String(Number(zoom.toFixed(2)));
            zoomValEl.textContent = `${zoom.toFixed(1)}x`;
        };

        const cleanupAndResolve = (result) => {
            stWin.removeEventListener('resize', onResize);
            if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
            resolve(result);
        };

        const onResize = () => {
            recomputeGeometry(false);
            renderCanvas();
        };
        stWin.addEventListener('resize', onResize);

        // 指针拖动 + 双指捏合缩放
        const activePointers = new Map();
        let lastPinchDist = 0;
        let lastSinglePt = null;

        const getPinchDistance = () => {
            const pts = [...activePointers.values()];
            if (pts.length < 2) return 0;
            return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        };

        canvasEl.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            try { canvasEl.setPointerCapture(e.pointerId); } catch (err) {}
            activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (activePointers.size === 1) {
                lastSinglePt = { x: e.clientX, y: e.clientY };
                lastPinchDist = 0;
            } else if (activePointers.size === 2) {
                lastPinchDist = getPinchDistance();
                lastSinglePt = null;
            }
        });

        canvasEl.addEventListener('pointermove', (e) => {
            if (!activePointers.has(e.pointerId)) return;
            e.preventDefault();
            activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

            if (activePointers.size === 2) {
                const nextDist = getPinchDistance();
                if (lastPinchDist > 4 && nextDist > 4) {
                    const factor = nextDist / lastPinchDist;
                    zoom = clamp(zoom * factor, 1, 4);
                    clampPan();
                    renderCanvas();
                }
                lastPinchDist = nextDist;
            } else if (activePointers.size === 1 && lastSinglePt) {
                const dx = e.clientX - lastSinglePt.x;
                const dy = e.clientY - lastSinglePt.y;
                lastSinglePt = { x: e.clientX, y: e.clientY };
                panX += dx;
                panY += dy;
                clampPan();
                renderCanvas();
            }
        });

        const releasePointer = (e) => {
            activePointers.delete(e.pointerId);
            try { canvasEl.releasePointerCapture(e.pointerId); } catch (err) {}
            if (activePointers.size === 1) {
                const [remaining] = activePointers.values();
                lastSinglePt = { x: remaining.x, y: remaining.y };
                lastPinchDist = 0;
            } else {
                lastSinglePt = null;
                lastPinchDist = 0;
            }
        };
        canvasEl.addEventListener('pointerup', releasePointer);
        canvasEl.addEventListener('pointercancel', releasePointer);

        canvasEl.addEventListener(
            'wheel',
            (e) => {
                e.preventDefault();
                const step = e.deltaY < 0 ? 1.08 : 0.92;
                zoom = clamp(zoom * step, 1, 4);
                clampPan();
                renderCanvas();
            },
            { passive: false },
        );

        zoomInput.addEventListener('input', () => {
            zoom = clamp(Number(zoomInput.value) || 1, 1, 4);
            clampPan();
            renderCanvas();
        });

        overlay.querySelector('#bgm-crop-reset').addEventListener('click', () => {
            recomputeGeometry(true);
            renderCanvas();
        });

        overlay.querySelector('#bgm-crop-ratios').addEventListener('click', (e) => {
            const btn = e.target.closest('.bgm-cropper-ratio-btn');
            if (!btn) return;
            const id = btn.getAttribute('data-ratio-id');
            const found = ratioOptions.find((o) => o.id === id);
            if (!found) return;
            activeRatio = found.ratio;
            overlay.querySelectorAll('.bgm-cropper-ratio-btn').forEach((b) => {
                b.classList.toggle('is-active', b === btn);
            });
            recomputeGeometry(true);
            renderCanvas();
        });

        overlay.querySelector('#bgm-crop-close').addEventListener('click', () => cleanupAndResolve({ action: 'cancel' }));
        overlay.querySelector('#bgm-crop-cancel').addEventListener('click', () => cleanupAndResolve({ action: 'cancel' }));
        const skipBtn = overlay.querySelector('#bgm-crop-skip');
        if (skipBtn) {
            skipBtn.addEventListener('click', () => cleanupAndResolve({ action: 'original', file }));
        }

        overlay.querySelector('#bgm-crop-confirm').addEventListener('click', () => {
            const scale = baseScale * zoom;
            const drawW = imgW * scale;
            const drawH = imgH * scale;
            const drawX = stageW / 2 - drawW / 2 + panX;
            const drawY = stageH / 2 - drawH / 2 + panY;

            // 反算裁剪框在原图像素坐标系中的精确区域
            const srcX = clamp((frameX - drawX) / scale, 0, imgW);
            const srcY = clamp((frameY - drawY) / scale, 0, imgH);
            const srcW = clamp(frameW / scale, 1, imgW - srcX);
            const srcH = clamp(frameH / scale, 1, imgH - srcY);

            const maxEdge = 1600;
            const outScale = Math.min(1, maxEdge / Math.max(srcW, srcH));
            const outW = Math.max(2, Math.round(srcW * outScale));
            const outH = Math.max(2, Math.round(srcH * outScale));

            const outCanvas = stDoc.createElement('canvas');
            outCanvas.width = outW;
            outCanvas.height = outH;
            const outCtx = outCanvas.getContext('2d');
            outCtx.imageSmoothingEnabled = true;
            outCtx.imageSmoothingQuality = 'high';
            outCtx.drawImage(loadedImg, srcX, srcY, srcW, srcH, 0, 0, outW, outH);

            const rawType = file && file.type ? String(file.type).toLowerCase() : '';
            const mime = rawType === 'image/png' ? 'image/png' : (rawType === 'image/jpeg' ? 'image/jpeg' : 'image/webp');
            const ext = mime === 'image/png' ? 'png' : (mime === 'image/jpeg' ? 'jpg' : 'webp');
            const baseName = file && file.name ? file.name.replace(/\.[^.]+$/, '') : 'cropped';

            outCanvas.toBlob(
                (blob) => {
                    if (!blob) {
                        cleanupAndResolve(file ? { action: 'original', file } : { action: 'cancel' });
                        return;
                    }
                    let finalFile = blob;
                    try {
                        if (typeof File === 'function') {
                            finalFile = new File([blob], `${baseName}_crop.${ext}`, { type: mime });
                        }
                    } catch (err) {}
                    cleanupAndResolve({ action: 'cropped', file: finalFile });
                },
                mime,
                0.92,
            );
        });

        // 首次排版测量并绘制
        requestAnimationFrame(() => {
            recomputeGeometry(true);
            renderCanvas();
        });
    });
}
