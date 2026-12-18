export function getStWin() {
    try {
        if (window.parent && window.parent !== window && window.parent.document) {
            return window.parent;
        }
    } catch (e) {
        // 跨域保护兜底，直接回落到当前窗口
    }
    return window;
}

export function getStDoc() {
    return getStWin().document;
}

export function getJq() {
    const stWin = getStWin();
    return stWin.jQuery || stWin.$ || window.jQuery || window.$;
}

export function getStContext() {
    const stWin = getStWin();
    try {
        if (stWin.SillyTavern && typeof stWin.SillyTavern.getContext === 'function') {
            return stWin.SillyTavern.getContext();
        }
    } catch (e) {}
    return null;
}

export function getStRequestHeaders() {
    const stWin = getStWin();
    try {
        if (typeof stWin.getRequestHeaders === 'function') return stWin.getRequestHeaders();
        if (typeof globalThis.getRequestHeaders === 'function') return globalThis.getRequestHeaders();
        const ctx = getStContext();
        if (ctx && typeof ctx.getRequestHeaders === 'function') return ctx.getRequestHeaders();
    } catch (e) {}
    return { 'Content-Type': 'application/json' };
}

export function notify(type, message, title) {
    const stWin = getStWin();
    const toastr = stWin.toastr || window.toastr;
    if (toastr && typeof toastr[type] === 'function') {
        if (title !== undefined) {
            toastr[type](message, title);
        } else {
            toastr[type](message);
        }
    }
}

export function getCustomCssTextarea() {
    const $ = getJq();
    const stDoc = getStDoc();
    if (!$ || !stDoc) return { length: 0, val: () => '' };
    let $ta = $(stDoc).find('#customCSS');
    if ($ta.length === 0) $ta = $(stDoc).find('#CustomCSS');
    if ($ta.length === 0) $ta = $(stDoc).find('#CustomCSS-textAreaBlock textarea');
    return $ta;
}

export function isMobileDevice() {
    return /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent || '');
}
