// 捕获酒馆主窗口原始 fetch，并在旧版酒馆助手 iframe 脚本劫持 window.fetch 时提供一键恢复通道
import { getStDoc, getStWin, notify } from './env.js';

let capturedMainWindowFetch = null;

function isForeignIframeFunction(stWin, fn) {
    if (typeof fn !== 'function') return true;
    try {
        if (stWin && typeof stWin.Function === 'function' && !(fn instanceof stWin.Function)) {
            return true;
        }
    } catch (e) {
        return true;
    }
    return false;
}

function isSuspiciousLegacyCtmFetch(fn) {
    if (typeof fn !== 'function') return true;
    if (fn.__stbcSaveAsGuard || fn.__stbcCleanFetch) return false;
    try {
        const src = Function.prototype.toString.call(fn);
        if (src.includes('/api/themes/save') || src.includes('stripById')) {
            return true;
        }
    } catch (e) {}
    return false;
}

export function captureInitialCleanFetch() {
    try {
        const stWin = getStWin();
        const cur = stWin && stWin.fetch;
        if (
            typeof cur === 'function' &&
            !cur.__stbcSaveAsGuard &&
            !isForeignIframeFunction(stWin, cur) &&
            !isSuspiciousLegacyCtmFetch(cur)
        ) {
            capturedMainWindowFetch = cur;
        }
    } catch (e) {}
}

// 模块加载时立即第一时间捕获纯净 fetch（早于酒馆助手异步脚本注入）
captureInitialCleanFetch();

function createPersistentIframeCleanFetch(stWin, stDoc) {
    const iframeId = 'stbc-clean-fetch-bridge';
    let frame = stDoc.getElementById(iframeId);
    if (!frame) {
        frame = stDoc.createElement('iframe');
        frame.id = iframeId;
        frame.style.display = 'none';
        frame.setAttribute('aria-hidden', 'true');
        (stDoc.body || stDoc.documentElement).appendChild(frame);
    }
    const win = frame.contentWindow;
    if (!win || typeof win.fetch !== 'function') return null;
    const nativeFetch = win.fetch.bind(win);
    const cleanFetch = function (input, init) {
        try {
            if (typeof input === 'string' && !/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(input)) {
                input = new URL(input, stWin.location.href).href;
            } else if (input && typeof URL !== 'undefined' && input instanceof URL) {
                input = input.href;
            }
        } catch (e) {}
        return nativeFetch(input, init);
    };
    cleanFetch.__stbcCleanFetch = true;
    return cleanFetch;
}

export function getCleanFetchCandidate() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    if (
        typeof capturedMainWindowFetch === 'function' &&
        !isForeignIframeFunction(stWin, capturedMainWindowFetch) &&
        !isSuspiciousLegacyCtmFetch(capturedMainWindowFetch)
    ) {
        return { fn: capturedMainWindowFetch, source: 'main' };
    }
    const cur = stWin && stWin.fetch;
    if (
        typeof cur === 'function' &&
        !cur.__stbcSaveAsGuard &&
        !isForeignIframeFunction(stWin, cur) &&
        !isSuspiciousLegacyCtmFetch(cur)
    ) {
        capturedMainWindowFetch = cur;
        return { fn: cur, source: 'current' };
    }
    const bridge = createPersistentIframeCleanFetch(stWin, stDoc);
    if (bridge) {
        return { fn: bridge, source: 'bridge' };
    }
    return null;
}

export function isCurrentFetchHijackedByLegacyIframe() {
    const stWin = getStWin();
    const cur = stWin && stWin.fetch;
    if (typeof cur !== 'function') return true;
    if (cur.__stbcSaveAsGuard || cur.__stbcCleanFetch) return false;
    return isForeignIframeFunction(stWin, cur) || isSuspiciousLegacyCtmFetch(cur);
}

export function rescueLegacyFetchHijack(hooks = {}) {
    const stWin = getStWin();
    if (!stWin) return false;

    try {
        if (typeof hooks.beforeRestore === 'function') {
            hooks.beforeRestore();
        }

        const candidate = getCleanFetchCandidate();
        if (!candidate || typeof candidate.fn !== 'function') {
            notify('error', '未能获取可用网络通道，请刷新页面后重试');
            return false;
        }

        stWin.fetch = candidate.fn;

        if (typeof hooks.afterRestore === 'function') {
            hooks.afterRestore();
        }

        notify(
            'success',
            '网络通道已恢复！请先不要刷新，直接去酒馆助手停用或删除旧脚本，等待 3 秒保存完成后再刷新页面。'
        );
        return true;
    } catch (e) {
        console.error('[ST-betterCSS] 恢复网络通道失败:', e);
        notify('error', `恢复网络通道失败：${e?.message || '未知错误'}`);
        return false;
    }
}
