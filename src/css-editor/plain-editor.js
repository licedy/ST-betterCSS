import { getCustomCssTextarea, getJq, getStDoc, getStWin } from '../shared/env.js';
import { PLAIN_EDITOR_BOX_ID, PLAIN_EDITOR_STYLE_ID } from './constants.js';
import { scheduleBraceCheck, setCodeMirrorValueFast } from './codemirror.js';
import { editorState } from './state.js';

// 纯文本CSS编辑窗口：不使用CodeMirror，方便移动端全选编辑
export function setupPlainCssEditor() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return;

    const css = `
      #${PLAIN_EDITOR_BOX_ID} {position:fixed;width:94%;height:86%;left:3%;top:7%;z-index:100000;background:var(--bgm-panel-solid, #1e1e20) !important;border:1px solid var(--bgm-border, #444);border-radius:14px;box-shadow:0 16px 45px rgba(0,0,0,0.38);display:none;flex-direction:column;overflow:hidden;touch-action:pan-y;}
      #${PLAIN_EDITOR_BOX_ID} .plain-css-body {position:relative;flex:1;overflow:hidden;background:var(--stbc-code-bg, #111) !important;}
      #${PLAIN_EDITOR_BOX_ID} textarea {position:absolute;inset:0;width:100%;height:100%;resize:none;background:var(--stbc-code-bg, #111) !important;color:var(--bgm-text, #eee) !important;-webkit-text-fill-color:var(--bgm-text, #eee) !important;caret-color:var(--bgm-accent, #5c8cff);border:0;outline:0;padding:14px;font-family:ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;font-size:14px !important;line-height:1.58;white-space:pre-wrap;word-break:break-all;overflow-wrap:break-word;overflow-x:hidden;overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;box-sizing:border-box;-webkit-text-size-adjust:100%;text-size-adjust:100%;touch-action:pan-y;}
      #${PLAIN_EDITOR_BOX_ID} textarea::selection {background:var(--stbc-accent-soft-strong, rgba(92,140,255,0.45));color:var(--bgm-text, #fff);}
      #${PLAIN_EDITOR_BOX_ID} textarea::-moz-selection {background:var(--stbc-accent-soft-strong, rgba(92,140,255,0.45));color:var(--bgm-text, #fff);}
      #${PLAIN_EDITOR_BOX_ID} .plain-css-highlight-bar {position:absolute;left:0;right:0;background:var(--stbc-accent-soft, rgba(92,140,255,0.28));border-top:1px solid var(--bgm-accent, rgba(92,140,255,0.85));border-bottom:1px solid var(--bgm-accent, rgba(92,140,255,0.85));pointer-events:none;opacity:0;transition:opacity 0.4s ease-out;z-index:1;}
      #${PLAIN_EDITOR_BOX_ID} .plain-css-highlight-bar.active {opacity:1;}
      .plain-css-head {height:44px;display:flex;align-items:center;justify-content:space-between;padding:0 14px;color:var(--bgm-text, #fff) !important;border-bottom:1px solid var(--bgm-border, #333);flex-shrink:0;background:var(--bgm-panel-solid, #1e1e20) !important;font-weight:700;}
      #plain-css-close {color:var(--bgm-accent-fg, #fff) !important;background:var(--bgm-accent, #333336) !important;border:0;border-radius:7px;padding:5px 14px;cursor:pointer;font-weight:600;}
    `;

    if (!$(`#${PLAIN_EDITOR_STYLE_ID}`, stDoc).length) {
        $('head', stDoc).append(`<style id="${PLAIN_EDITOR_STYLE_ID}">${css}</style>`);
    }
    if ($(`#${PLAIN_EDITOR_BOX_ID}`, stDoc).length) return;

    const $box = $(
        `<div id="${PLAIN_EDITOR_BOX_ID}"><div class="plain-css-head"><span>CSS代码</span><button id="plain-css-close">关闭</button></div><div class="plain-css-body"><textarea spellcheck="false"></textarea><div class="plain-css-highlight-bar"></div></div></div>`
    );

    let plainEditorSavedScroll = null;
    let plainEditorSavedSelFrom = null;
    let plainEditorSavedSelTo = null;
    let plainCssMirror = null;
    let plainCssHighlightTimer = null;

    const posToIndex = (cssText, pos) => {
        const lines = cssText.split('\n');
        const line = Math.max(0, Math.min(pos && typeof pos.line === 'number' ? pos.line : 0, lines.length - 1));
        let idx = 0;
        for (let i = 0; i < line; i++) idx += lines[i].length + 1;
        const chLimit = lines[line] ? lines[line].length : 0;
        idx += Math.max(0, Math.min(pos && typeof pos.ch === 'number' ? pos.ch : 0, chLimit));
        return idx;
    };

    const getMirror = (textarea) => {
        const doc = textarea.ownerDocument;
        if (!plainCssMirror || !plainCssMirror.isConnected) {
            plainCssMirror = doc.createElement('div');
            plainCssMirror.style.position = 'absolute';
            plainCssMirror.style.top = '0';
            plainCssMirror.style.left = '-9999px';
            plainCssMirror.style.visibility = 'hidden';
            plainCssMirror.style.pointerEvents = 'none';
            plainCssMirror.style.whiteSpace = 'pre-wrap';
            plainCssMirror.style.wordBreak = 'break-all';
            plainCssMirror.style.overflowWrap = 'break-word';
            plainCssMirror.style.boxSizing = 'border-box';
            doc.body.appendChild(plainCssMirror);
        }
        const cs = stWin.getComputedStyle(textarea);
        plainCssMirror.style.fontFamily = cs.fontFamily;
        plainCssMirror.style.fontSize = cs.fontSize;
        plainCssMirror.style.fontWeight = cs.fontWeight;
        plainCssMirror.style.fontStyle = cs.fontStyle;
        plainCssMirror.style.letterSpacing = cs.letterSpacing;
        plainCssMirror.style.lineHeight = cs.lineHeight;
        plainCssMirror.style.padding = cs.padding;
        plainCssMirror.style.width = textarea.clientWidth + 'px';
        return plainCssMirror;
    };

    const measureOffsetTop = (textarea, index) => {
        const text = textarea.value;
        const safeIndex = Math.max(0, Math.min(index, text.length));
        const mirror = getMirror(textarea);
        const doc = textarea.ownerDocument;
        mirror.textContent = '';
        mirror.appendChild(doc.createTextNode(text.substring(0, safeIndex)));
        const marker = doc.createElement('span');
        const afterChar = text.charAt(safeIndex);
        marker.textContent = (!afterChar || afterChar === '\n') ? ' ' : afterChar;
        mirror.appendChild(marker);
        return marker.offsetTop;
    };

    const syncTextareaToCodeMirror = () => {
        const textarea = $box.find('textarea')[0];
        if (!textarea) return;
        const cm = editorState.codeEditorInstance;

        const cssText = cm ? cm.getValue() : (textarea.value || '');
        const fromPos =
            plainEditorSavedSelFrom ||
            (cm && typeof cm.getCursor === 'function' ? cm.getCursor('from') : { line: 0, ch: 0 });
        const toPos = plainEditorSavedSelTo || fromPos;

        const matchStart = Math.max(0, Math.min(posToIndex(cssText, fromPos), cssText.length));
        const matchEnd = Math.max(matchStart, Math.min(posToIndex(cssText, toPos), cssText.length));

        let lineHeight = parseFloat(stWin.getComputedStyle(textarea).lineHeight);
        if (!Number.isFinite(lineHeight)) {
            lineHeight = (parseFloat(stWin.getComputedStyle(textarea).fontSize) || 14) * 1.6;
        }

        const startOffsetTop = measureOffsetTop(textarea, matchStart);
        const endOffsetTop = matchEnd > matchStart ? measureOffsetTop(textarea, matchEnd) : startOffsetTop;

        textarea.scrollTop = Math.max(0, startOffsetTop - textarea.clientHeight * 0.35);
        textarea.selectionStart = textarea.selectionEnd = matchStart;

        const $bar = $box.find('.plain-css-highlight-bar');
        if ($bar.length) {
            const barTop = startOffsetTop - textarea.scrollTop;
            const barHeight = Math.max(lineHeight, (endOffsetTop - startOffsetTop) + lineHeight);
            $bar.css({ top: barTop + 'px', height: barHeight + 'px' });
            $bar.addClass('active');
            clearTimeout(plainCssHighlightTimer);
            plainCssHighlightTimer = setTimeout(() => $bar.removeClass('active'), 1600);
        }
    };

    $('body', stDoc).append($box);

    editorState.cleanupFns.push(() => {
        clearTimeout(plainCssHighlightTimer);
        if (plainCssMirror && plainCssMirror.parentNode) {
            plainCssMirror.parentNode.removeChild(plainCssMirror);
        }
        plainCssMirror = null;
    });

    $('#code-btn-expand-text', stDoc).off('click.quickcss').on('click.quickcss', function () {
        const cm = editorState.codeEditorInstance;
        if (!cm) return;
        const textarea = $box.find('textarea');
        textarea.val(cm.getValue());
        $box.find('.plain-css-highlight-bar').removeClass('active');

        plainEditorSavedScroll =
            typeof cm.getScrollInfo === 'function' ? cm.getScrollInfo() : { left: 0, top: 0 };
        plainEditorSavedSelFrom = cm.getCursor('from');
        plainEditorSavedSelTo = cm.getCursor('to');

        $box.css('display', 'flex');
        stWin.requestAnimationFrame(() => {
            syncTextareaToCodeMirror();
        });
    });

    $('#plain-css-close', stDoc).off('click.quickcss').on('click.quickcss', function () {
        const cm = editorState.codeEditorInstance;
        if (cm) {
            const newValue = $box.find('textarea').val();
            const currentValue = cm.getValue();

            const restoreScroll = plainEditorSavedScroll || { left: 0, top: 0 };
            const restoreFrom = plainEditorSavedSelFrom || { line: 0, ch: 0 };
            const restoreTo = plainEditorSavedSelTo || restoreFrom;

            if (newValue !== currentValue) {
                setCodeMirrorValueFast(cm, newValue, { preserveScroll: false });
                const $native = getCustomCssTextarea();
                if ($native.length) {
                    editorState.lastSyncedCss = newValue;
                    $native.val(newValue).trigger('input').trigger('change');
                }
                editorState.lastEditTime = Date.now();
            }

            if (typeof cm.setSelection === 'function') {
                cm.setSelection(restoreFrom, restoreTo, { scroll: false });
            }
            scheduleBraceCheck(cm, 300);

            stWin.requestAnimationFrame(() => {
                if (typeof cm.refresh === 'function') {
                    cm.refresh();
                }
                cm.scrollTo(restoreScroll.left || 0, restoreScroll.top || 0);
                stWin.requestAnimationFrame(() => {
                    cm.scrollTo(restoreScroll.left || 0, restoreScroll.top || 0);
                });
            });
        }
        $box.hide();
    });
}
