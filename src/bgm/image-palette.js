// 美化配方 - 头像与图片主色智能提取引擎（用于「一键调色」围绕头像/换图自动发散配色）
import { getStDoc, getStWin } from '../shared/env.js';
import { rgbToHsv } from './color-utils.js';
import { hsvToHex } from './palette-generator.js';

function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
}

function hueDistance(h1, h2) {
    const d = Math.abs(h1 - h2) % 360;
    return Math.min(d, 360 - d);
}

/**
 * 纯函数：从 RGBA 像素数组聚类提取最具代表性的 1~5 个主题色
 * @param {Uint8ClampedArray|number[]} pixels RGBA 扁平数组
 * @param {number} [maxColors=5]
 * @returns {{ colors: Array<{h:number,s:number,v:number,hex:string,rgbCss:string}>, avgLuminance: number }}
 */
export function extractDominantColorsFromRgbaPixels(pixels, maxColors = 5) {
    if (!pixels || pixels.length < 4) {
        return { colors: [], avgLuminance: 0.5 };
    }

    const HUE_BINS = 24; // 每 15° 一格
    const buckets = Array.from({ length: HUE_BINS }, () => ({
        weight: 0,
        count: 0,
        rSum: 0,
        gSum: 0,
        bSum: 0,
        bestSalience: -1,
        bestRgb: null,
    }));

    let neutralWeight = 0;
    let neutralR = 0;
    let neutralG = 0;
    let neutralB = 0;
    let lumSum = 0;
    let validCount = 0;

    for (let i = 0; i < pixels.length; i += 4) {
        const a = pixels[i + 3];
        if (a < 110) continue;
        const r = pixels[i];
        const g = pixels[i + 1];
        const b = pixels[i + 2];
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        lumSum += lum;
        validCount += 1;

        const hsv = rgbToHsv(r, g, b);
        const s = hsv.s;
        const v = hsv.v;

        // 过滤极近纯黑/纯白的无彩像素，单独汇入中性桶
        if (s < 0.10 || v < 0.09 || (v > 0.96 && s < 0.16)) {
            const nw = 1 - Math.abs(v - 0.5) * 0.6;
            neutralWeight += nw;
            neutralR += r * nw;
            neutralG += g * nw;
            neutralB += b * nw;
            continue;
        }

        const binIdx = Math.floor((((hsv.h % 360) + 360) % 360) / (360 / HUE_BINS)) % HUE_BINS;
        // 视觉显著度权重：兼顾画面占比、清晰饱和度与适中明度，防止灰白背景压过发色/瞳色/衣色
        const midVBoost = 1 - Math.abs(v - 0.58) * 0.72;
        const salience = (0.28 + s * 1.15) * Math.max(0.22, midVBoost);

        const bucket = buckets[binIdx];
        bucket.weight += salience;
        bucket.count += 1;
        bucket.rSum += r * salience;
        bucket.gSum += g * salience;
        bucket.bSum += b * salience;
        if (salience > bucket.bestSalience) {
            bucket.bestSalience = salience;
            bucket.bestRgb = [r, g, b];
        }
    }

    const avgLuminance = validCount > 0 ? lumSum / validCount : 0.5;

    const candidates = [];
    buckets.forEach((b) => {
        if (b.weight <= 0 || b.count < 2) return;
        const avgR = Math.round(b.rSum / b.weight);
        const avgG = Math.round(b.gSum / b.weight);
        const avgB = Math.round(b.bSum / b.weight);
        const hsv = rgbToHsv(avgR, avgG, avgB);
        candidates.push({
            score: b.weight,
            h: Math.round(hsv.h),
            s: Math.round(clamp(hsv.s, 0, 1) * 1000) / 1000,
            v: Math.round(clamp(hsv.v, 0, 1) * 1000) / 1000,
            r: avgR,
            g: avgG,
            b: avgB,
        });
    });

    candidates.sort((a, b) => b.score - a.score);

    const picked = [];
    for (const c of candidates) {
        if (picked.length >= maxColors) break;
        const tooClose = picked.some(
            (p) => hueDistance(p.h, c.h) < 22 && Math.abs(p.s - c.s) < 0.24 && Math.abs(p.v - c.v) < 0.24,
        );
        if (!tooClose) picked.push(c);
    }

    // 若画面极度素雅/黑白，补充代表性中性灰/墨色
    if (picked.length === 0 && neutralWeight > 0) {
        const nr = Math.round(neutralR / neutralWeight);
        const ng = Math.round(neutralG / neutralWeight);
        const nb = Math.round(neutralB / neutralWeight);
        const nhsv = rgbToHsv(nr, ng, nb);
        picked.push({
            h: Math.round(nhsv.h),
            s: Math.round(clamp(nhsv.s, 0, 1) * 1000) / 1000,
            v: Math.round(clamp(nhsv.v, 0.16, 0.88) * 1000) / 1000,
            r: nr,
            g: ng,
            b: nb,
        });
    } else if (picked.length < maxColors && candidates.length > picked.length) {
        for (const c of candidates) {
            if (picked.length >= maxColors) break;
            if (!picked.includes(c)) picked.push(c);
        }
    }

    return {
        colors: picked.map((c) => ({
            h: c.h,
            s: c.s,
            v: c.v,
            hex: hsvToHex(c.h, c.s, c.v),
            rgbCss: `rgb(${c.r}, ${c.g}, ${c.b})`,
        })),
        avgLuminance,
    };
}

/**
 * 从图片 URL / Blob / File 中提取 1~5 个主配色
 */
export function extractDominantColorsFromImageSource(src, maxColors = 5) {
    return new Promise((resolve, reject) => {
        if (!src) {
            reject(new Error('未提供图片'));
            return;
        }
        const stDoc = getStDoc();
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
            try {
                const sampleSize = 64;
                const canvas = stDoc.createElement('canvas');
                canvas.width = sampleSize;
                canvas.height = sampleSize;
                const ctx = canvas.getContext('2d', { willReadFrequently: true });
                ctx.drawImage(img, 0, 0, sampleSize, sampleSize);
                const imgData = ctx.getImageData(0, 0, sampleSize, sampleSize);
                const result = extractDominantColorsFromRgbaPixels(imgData.data, maxColors);
                // 生成轻量 48px 预览缩略图供色卡条展示
                let thumbUrl = '';
                try {
                    thumbUrl = canvas.toDataURL('image/webp', 0.72);
                } catch (err) {}
                cleanup();
                resolve({ ...result, thumbUrl });
            } catch (err) {
                cleanup();
                reject(new Error('跨域图片无法读取像素，请改选本地图片'));
            }
        };

        img.onerror = () => {
            cleanup();
            reject(new Error('图片加载失败'));
        };

        if (src instanceof Blob) {
            tempUrl = URL.createObjectURL(src);
            img.src = tempUrl;
        } else {
            const urlStr = String(src);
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
 * 探测当前酒馆对话中的角色头像 URL（优先当前角色消息头像，其次上下文当前角色，再退回用户头像）
 */
export function findCurrentStAvatarUrl() {
    const stDoc = getStDoc();
    const stWin = getStWin();

    // 1. 最近一条角色消息的头像（群聊/单聊最直观）
    const botAvatars = stDoc.querySelectorAll('#chat .mes[is_user="false"] .avatar img');
    for (let i = botAvatars.length - 1; i >= 0; i--) {
        const src = botAvatars[i].currentSrc || botAvatars[i].getAttribute('src') || '';
        if (src && !src.includes('ai4.png')) return src;
    }

    // 2. SillyTavern 上下文当前角色
    try {
        const ctx = stWin.SillyTavern?.getContext?.();
        const chid = ctx?.characterId ?? stWin.this_chid;
        const chars = ctx?.characters || stWin.characters;
        if (chars && chid !== undefined && chid !== null && chars[chid]?.avatar) {
            return `/characters/${encodeURIComponent(chars[chid].avatar)}`;
        }
    } catch (e) {}

    // 3. 角色面板预览头像
    const previewImg = stDoc.querySelector('#avatar_load_preview, #char_avatar img');
    if (previewImg) {
        const src = previewImg.currentSrc || previewImg.getAttribute('src') || '';
        if (src) return src;
    }

    // 4. 退回到用户头像
    const userAvatar = stDoc.querySelector('#chat .mes[is_user="true"] .avatar img, #user_avatar_block .avatar.selected img');
    if (userAvatar) {
        const src = userAvatar.currentSrc || userAvatar.getAttribute('src') || '';
        if (src) return src;
    }

    return '';
}
