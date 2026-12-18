import { getStDoc, getStWin } from '../shared/env.js';

let cachedColorProbeEl = null;

function hslToRgb(h, s, l) {
    h = ((h % 360) + 360) % 360;
    s = Math.max(0, Math.min(1, s));
    l = Math.max(0, Math.min(1, l));
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0;
    let g = 0;
    let b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return {
        r: Math.round((r + m) * 255),
        g: Math.round((g + m) * 255),
        b: Math.round((b + m) * 255),
    };
}

export function parseColor(c) {
    const raw = String(c || '').trim();
    if (!raw) return null;

    // 1. 纯 JS 解析 #hex，避免 DOM 挂载与强制重排
    if (raw[0] === '#') {
        const hex = raw.slice(1);
        if (hex.length === 3 || hex.length === 4) {
            const r = parseInt(hex[0] + hex[0], 16);
            const g = parseInt(hex[1] + hex[1], 16);
            const b = parseInt(hex[2] + hex[2], 16);
            const a = hex.length === 4 ? Math.round((parseInt(hex[3] + hex[3], 16) / 255) * 100) / 100 : 1;
            if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return { r, g, b, a };
        } else if (hex.length === 6 || hex.length === 8) {
            const r = parseInt(hex.slice(0, 2), 16);
            const g = parseInt(hex.slice(2, 4), 16);
            const b = parseInt(hex.slice(4, 6), 16);
            const a = hex.length === 8 ? Math.round((parseInt(hex.slice(6, 8), 16) / 255) * 100) / 100 : 1;
            if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return { r, g, b, a };
        }
    }

    // 2. 纯 JS 解析 rgb / rgba
    const rgbMatch = raw.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s\/]+([\d.]+%?))?\s*\)$/i);
    if (rgbMatch) {
        let a = 1;
        if (rgbMatch[4] !== undefined) {
            a = rgbMatch[4].endsWith('%') ? parseFloat(rgbMatch[4]) / 100 : parseFloat(rgbMatch[4]);
        }
        return {
            r: Math.round(parseFloat(rgbMatch[1])),
            g: Math.round(parseFloat(rgbMatch[2])),
            b: Math.round(parseFloat(rgbMatch[3])),
            a: Math.max(0, Math.min(1, Number.isFinite(a) ? a : 1)),
        };
    }

    // 3. 纯 JS 解析 hsl / hsla
    const hslMatch = raw.match(/^hsla?\(\s*([-\d.]+)(?:deg)?[,\s]+([\d.]+)%[,\s]+([\d.]+)%(?:[,\s\/]+([\d.]+%?))?\s*\)$/i);
    if (hslMatch) {
        const rgb = hslToRgb(parseFloat(hslMatch[1]), parseFloat(hslMatch[2]) / 100, parseFloat(hslMatch[3]) / 100);
        let a = 1;
        if (hslMatch[4] !== undefined) {
            a = hslMatch[4].endsWith('%') ? parseFloat(hslMatch[4]) / 100 : parseFloat(hslMatch[4]);
        }
        return { r: rgb.r, g: rgb.g, b: rgb.b, a: Math.max(0, Math.min(1, Number.isFinite(a) ? a : 1)) };
    }

    // 4. 命名色等兜底：复用单个离屏探针节点
    const stWin = getStWin();
    const stDoc = getStDoc();
    if (!cachedColorProbeEl || !cachedColorProbeEl.isConnected) {
        cachedColorProbeEl = stDoc.createElement('div');
        cachedColorProbeEl.style.display = 'none';
        stDoc.body.appendChild(cachedColorProbeEl);
    }
    cachedColorProbeEl.style.color = '';
    cachedColorProbeEl.style.color = raw;
    const computed = stWin.getComputedStyle(cachedColorProbeEl).color;
    const match = computed.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s\/]+([\d.]+))?\s*\)/);
    if (!match) return null;
    return {
        r: parseInt(match[1], 10),
        g: parseInt(match[2], 10),
        b: parseInt(match[3], 10),
        a: match[4] !== undefined ? parseFloat(match[4]) : 1,
    };
}

export function toHex(cObj) {
    const toHexStr = (n) => Math.round(n).toString(16).padStart(2, '0');
    if (cObj.a === 1) return `#${toHexStr(cObj.r)}${toHexStr(cObj.g)}${toHexStr(cObj.b)}`;
    return `#${toHexStr(cObj.r)}${toHexStr(cObj.g)}${toHexStr(cObj.b)}${toHexStr(cObj.a * 255)}`;
}

export function toRgba(cObj) {
    if (cObj.a === 1) return `rgb(${cObj.r}, ${cObj.g}, ${cObj.b})`;
    return `rgba(${cObj.r}, ${cObj.g}, ${cObj.b}, ${cObj.a})`;
}

export function toHsla(cObj) {
    const r = cObj.r / 255;
    const g = cObj.g / 255;
    const b = cObj.b / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    let h;
    let s;
    let l = (max + min) / 2;
    if (max === min) {
        h = s = 0;
    } else {
        const d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
            case r: h = (g - b) / d + (g < b ? 6 : 0); break;
            case g: h = (b - r) / d + 2; break;
            case b: h = (r - g) / d + 4; break;
        }
        h /= 6;
    }
    h = Math.round(h * 360);
    s = Math.round(s * 100);
    l = Math.round(l * 100);
    if (cObj.a === 1) return `hsl(${h}, ${s}%, ${l}%)`;
    return `hsla(${h}, ${s}%, ${l}%, ${cObj.a})`;
}

export function autoResizeInput(input) {
    if (!input) return;
    // 等宽字体直接按字符长度估算 ch 宽度，零 DOM 测算、零回流
    const len = String(input.value || '').length;
    input.style.width = `${Math.max(7, len + 1)}ch`;
}
