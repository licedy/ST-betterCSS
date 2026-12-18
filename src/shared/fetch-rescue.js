// 捕获酒馆/TauriTavern 主窗口原始 fetch，仅在检测到外部 iframe 脚本劫持时恢复，绝不破坏 TauriTavern IPC fetch
import { getStDoc, getStWin, notify } from './env.js';

let capturedMainWindowFetch = null;

function isTauriRuntime(stWin) {
    try {
        if (!stWin) return false;
        if (stWin.__TAURI__ || stWin.__TAURI_INTERNALS__ || stWin.__TAURI_IPC__) return true;
        const href = String(stWin.location?.href || '');
        if (/^tauri:/i.test(href) || /tauri\.localhost/i.test(href)) return true;
    } catch (e) {}
    return false;
}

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

export function captureInitialCleanFetch() {
    try {
        const stWin = getStWin();
        const cur = stWin && stWin.fetch;
        // 仅依据 Realm（是否来自主窗口而非外部 iframe）判断，避免误伤 TauriTavern 自带的 /api/* IPC 路由 fetch
        if (typeof cur === 'function' && !cur.__stbcSaveAsGuard && !isForeignIframeFunction(stWin, cur)) {
            capturedMainWindowFetch = cur;
        }
    } catch (e) {}
}

// 模块顶层第一时间捕获酒馆/TauriTavern 主窗口原始 fetch（早于酒馆助手异步脚本注入）
captureInitialCleanFetch();

function createPersistentIframeCleanFetch(stWin, stDoc) {
    // TauriTavern 后端通过主窗口 IPC fetch 转发，严禁使用空白 iframe 的原生 HTTP fetch 替代
    if (isTauriRuntime(stWin)) return null;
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

export function getCapturedMainWindowFetch() {
    const stWin = getStWin();
    if (typeof capturedMainWindowFetch === 'function' && !isForeignIframeFunction(stWin, capturedMainWindowFetch)) {
        return capturedMainWindowFetch;
    }
    return null;
}

export function isCurrentFetchHijackedByLegacyIframe() {
    const stWin = getStWin();
    const cur = stWin && stWin.fetch;
    if (typeof cur !== 'function') return true;
    if (cur.__stbcSaveAsGuard || cur.__stbcCleanFetch) return false;
    // 只检测真正的外部 iframe 劫持，绝不按函数源码关键字误判 TauriTavern 主窗口 IPC fetch
    return isForeignIframeFunction(stWin, cur);
}

export function rescueLegacyFetchHijack(hooks = {}) {
    const stWin = getStWin();
    const stDoc = getStDoc();
    if (!stWin) return false;

    try {
        const hijacked = isCurrentFetchHijackedByLegacyIframe();
        const mainClean = getCapturedMainWindowFetch();

        if (!hijacked && mainClean) {
            if (typeof hooks.beforeRestore === 'function') hooks.beforeRestore();
            stWin.fetch = mainClean;
            if (typeof hooks.afterRestore === 'function') hooks.afterRestore();
            notify('success', '当前网络通道已确认正常！可以直接在酒馆助手停用或删除旧脚本。');
            return true;
        }

        if (!hijacked) {
            notify('info', '当前网络通道正常，未被旧版 iframe 脚本劫持。');
            return true;
        }

        const restoreFn = mainClean || createPersistentIframeCleanFetch(stWin, stDoc);
        if (!restoreFn) {
            notify('warning', '请先刷新一次页面，让插件在旧脚本之前捕获主窗口网络通道，再点此按钮。');
            return false;
        }

        if (typeof hooks.beforeRestore === 'function') hooks.beforeRestore();
        stWin.fetch = restoreFn;
        if (typeof hooks.afterRestore === 'function') hooks.afterRestore();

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
