import { getStDoc, getStWin } from '../shared/env.js';

export function parseColor(c) {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const div = stDoc.createElement('div');
    div.style.color = c;
    stDoc.body.appendChild(div);
    const rgb = stWin.getComputedStyle(div).color;
    stDoc.body.removeChild(div);
    const match = rgb.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s\/]+([\d.]+))?\s*\)/);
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
    const stWin = getStWin();
    const stDoc = getStDoc();
    const span = stDoc.createElement('span');
    span.style.font = stWin.getComputedStyle(input).font;
    span.style.visibility = 'hidden';
    span.style.position = 'absolute';
    span.style.whiteSpace = 'pre';
    span.textContent = input.value || ' ';
    stDoc.body.appendChild(span);
    input.style.width = Math.ceil(span.getBoundingClientRect().width) + 'px';
    span.remove();
}
