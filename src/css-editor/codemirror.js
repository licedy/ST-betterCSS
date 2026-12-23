import { getCustomCssTextarea, getStDoc, getStWin } from '../shared/env.js';
import {
    exitRangeSelectMode,
    handleRangeSelectTapLine,
    refreshLongDataFolds,
} from './code-nav.js';
import { EDITOR_CONTAINER_ID } from './constants.js';
import { editorState, hasActiveDomSelection, isCompactMobileViewport, isEditorMobile } from './state.js';
import { applySizes } from './storage.js';

export function handleEnterKey(cm) {
    const stWin = getStWin();
    if (cm.state.completionActive && cm.state.completionActive.widget) {
        return stWin.CodeMirror.Pass;
    }

    cm.execCommand('newlineAndIndent');
    let i = cm.getCursor().line - 1;
    let closedBraces = 0;
    while (i >= 0) {
        const text = cm.getLine(i);
        for (let charIdx = text.length - 1; charIdx >= 0; charIdx--) {
            const char = text[charIdx];
            if (char === '}') {
                closedBraces++;
            } else if (char === '{') {
                if (closedBraces > 0) {
                    closedBraces--;
                } else {
                    if (text.includes(':root')) {
                        cm.replaceSelection('--');
                    }
                    return;
                }
            }
        }
        i--;
    }
}

function normalizeCssText(s) {
    return String(s || '').replace(/\r\n/g, '\n');
}

export function flushPendingCssSync() {
    clearTimeout(editorState.syncTimeout);
    editorState.syncTimeout = null;
    clearTimeout(editorState.visualCmSyncTimer);
    editorState.visualCmSyncTimer = null;

    const cm = editorState.codeEditorInstance;
    const $native = getCustomCssTextarea();
    if (!$native.length) return;

    const nativeVal = String($native.val() || '');

    if (editorState.codeMirrorDirtyFromVisual) {
        editorState.codeMirrorDirtyFromVisual = false;
        editorState.lastSyncedCss = nativeVal;
        if (cm && normalizeCssText(cm.getValue()) !== normalizeCssText(nativeVal)) {
            const scrollInfo = cm.getScrollInfo();
            cm.setValue(nativeVal);
            cm.scrollTo(scrollInfo.left, scrollInfo.top);
        }
        $native.trigger('input').trigger('change');
        return;
    }

    if (!cm) return;
    const cmVal = cm.getValue();
    const normNative = normalizeCssText(nativeVal);
    const normCm = normalizeCssText(cmVal);
    const normLast = normalizeCssText(editorState.lastSyncedCss);

    // 若酒馆原生 #customCSS 已被外部替换（例如切换了美化主题），严禁把旧主题缓存写回，改为拉取最新内容
    if (normNative !== normLast) {
        editorState.lastSyncedCss = nativeVal;
        if (normCm !== normNative) {
            const scrollInfo = cm.getScrollInfo();
            cm.setValue(nativeVal);
            cm.scrollTo(scrollInfo.left, scrollInfo.top);
        }
        return;
    }

    // 仅当用户在当前主题下真正编辑过 CodeMirror 且原生文本未被切主题替换时，才回写 #customCSS
    if (normCm !== normLast && normCm !== normNative) {
        editorState.lastSyncedCss = cmVal;
        $native.val(cmVal).trigger('input').trigger('change');
    }
}

export function handleTyping(cm, text) {
    if (!text || !cm || cm.somethingSelected()) return;
    const cur = cm.getCursor();

    if (text === '(') {
        cm.replaceRange(')', cur);
        cm.setCursor(cur);
        return;
    } else if (text === '{') {
        const lineText = cm.getLine(cur.line);
        const indentMatch = lineText.match(/^\s*/);
        const baseIndent = indentMatch ? indentMatch[0] : '';
        const tabSize = cm.getOption('indentUnit') || 4;
        const extraIndent = ' '.repeat(tabSize);

        cm.replaceRange('\n' + baseIndent + extraIndent + '\n' + baseIndent + '}', cur);
        cm.setCursor({ line: cur.line + 1, ch: baseIndent.length + tabSize });
        return;
    } else if (text === '[') {
        cm.replaceRange(']', cur);
        cm.setCursor(cur);
        return;
    } else if (text === '"') {
        cm.replaceRange('"', cur);
        cm.setCursor(cur);
        return;
    } else if (text === ':') {
        cm.replaceRange(' ;', cur);
        cm.setCursor({ line: cur.line, ch: cur.ch + 1 });
        return;
    }
}

const MAX_HINT_ITEMS = 40;
const DESKTOP_FULL_RENDER_MAX_LINES = 400;
const DESKTOP_LARGE_VIEWPORT_MARGIN = 65;
const MOBILE_FULL_RENDER_MAX_LINES = 140;
const MOBILE_LARGE_VIEWPORT_MARGIN = 35;

function computeTargetViewportMargin(lineCount) {
    if (isCompactMobileViewport()) {
        return lineCount <= MOBILE_FULL_RENDER_MAX_LINES ? Infinity : MOBILE_LARGE_VIEWPORT_MARGIN;
    }
    return lineCount <= DESKTOP_FULL_RENDER_MAX_LINES ? Infinity : DESKTOP_LARGE_VIEWPORT_MARGIN;
}

export function updateAdaptiveViewportMargin(cm) {
    if (!cm) return;
    const targetMargin = computeTargetViewportMargin(cm.lineCount());
    if (cm.getOption('viewportMargin') !== targetMargin) {
        cm.setOption('viewportMargin', targetMargin);
    }
}

function getCachedAutocompleteLists() {
    if (editorState.acCache) return editorState.acCache;
    const parseLines = (raw) => String(raw || '').split('\n').map((s) => s.trim()).filter(Boolean);
    const vars = parseLines(editorState.appSettings.acVariables);
    const props = parseLines(editorState.appSettings.acProperties);
    const vals = parseLines(editorState.appSettings.acValues);
    const funcs = parseLines(editorState.appSettings.acFunctions);

    const propsSet = new Set(props);
    const varsSet = new Set(vars);
    const allStatic = [...props, ...vars, ...funcs, ...vals, 'root'].map((item) => {
        const lower = item.toLowerCase();
        return {
            item,
            lower,
            clean: lower.replace(/^[#\.\-]+/, ''),
        };
    });

    editorState.acCache = { vars, props, vals, funcs, propsSet, varsSet, allStatic };
    return editorState.acCache;
}

function getHintType(item, cache) {
    if (cache.propsSet.has(item)) return 1;
    if (cache.varsSet.has(item) || item.startsWith('--')) return 2;
    return 0;
}

function getDynamicVars(cm) {
    if (!editorState.dynamicVarsDirty) {
        return editorState.dynamicVarsCache;
    }

    const vars = new Set();
    let inRoot = false;
    let braceDepth = 0;
    const varRegex = /(--[a-zA-Z0-9_\-\u4e00-\u9fa5]+)\s*:/g;

    cm.eachLine((lineHandle) => {
        const lineText = lineHandle.text || '';
        if (!inRoot) {
            const rootIdx = lineText.indexOf(':root');
            if (rootIdx === -1) return;
            inRoot = true;
            const afterRoot = lineText.slice(rootIdx);
            for (let i = 0; i < afterRoot.length; i++) {
                if (afterRoot[i] === '{') braceDepth++;
                else if (afterRoot[i] === '}') braceDepth--;
            }
            varRegex.lastIndex = 0;
            let m;
            while ((m = varRegex.exec(afterRoot)) !== null) vars.add(m[1]);
            if (braceDepth <= 0 && afterRoot.includes('}')) {
                inRoot = false;
            }
            return;
        }

        varRegex.lastIndex = 0;
        let m;
        while ((m = varRegex.exec(lineText)) !== null) vars.add(m[1]);
        for (let i = 0; i < lineText.length; i++) {
            if (lineText[i] === '{') braceDepth++;
            else if (lineText[i] === '}') braceDepth--;
        }
        if (braceDepth <= 0) {
            inRoot = false;
        }
    });

    editorState.dynamicVarsCache = [...vars].map((item) => {
        const lower = item.toLowerCase();
        return { item, lower, clean: lower.replace(/^[#\.\-]+/, '') };
    });
    editorState.dynamicVarsDirty = false;
    return editorState.dynamicVarsCache;
}

export function checkBraces(cm) {
    if (!cm || cm.somethingSelected() || editorState.isPointerSelecting || editorState.rangeSelect.active || hasActiveDomSelection()) {
        return;
    }
    // 移动端聚焦或刚触控后不执行 markText，防止重建 contenteditable DOM 闪退原生选区
    if (isEditorMobile() && (cm.hasFocus() || Date.now() - editorState.lastEditTime < 2500)) {
        return;
    }

    const doc = cm.getDoc();
    const text = doc.getValue();
    const len = text.length;

    let inComment = false;
    const stack = [];
    let line = 0;
    let ch = 0;
    const unclosedBraces = [];

    for (let i = 0; i < len; i++) {
        const char = text[i];
        const nextChar = text[i + 1];

        if (!inComment && char === '/' && nextChar === '*') {
            inComment = true;
            i++;
            ch++;
        } else if (inComment && char === '*' && nextChar === '/') {
            inComment = false;
            i++;
            ch++;
        } else if (!inComment) {
            if (char === '{') {
                stack.push({ line, ch });
            } else if (char === '}') {
                if (stack.length > 0) {
                    stack.pop();
                } else {
                    unclosedBraces.push({ line, ch });
                }
            }
        }

        if (char === '\n') {
            line++;
            ch = 0;
        } else {
            ch++;
        }
    }

    while (stack.length > 0) {
        unclosedBraces.push(stack.pop());
    }

    // 合并为单次 CodeMirror operation，避免多个 markText 引发重复布局回流
    cm.operation(() => {
        editorState.braceMarks.forEach((mark) => mark.clear());
        editorState.braceMarks = [];
        unclosedBraces.forEach((pos) => {
            const mark = doc.markText(
                { line: pos.line, ch: pos.ch },
                { line: pos.line, ch: pos.ch + 1 },
                { className: 'cm-unclosed-brace' }
            );
            editorState.braceMarks.push(mark);
        });
    });
}

export function scheduleBraceCheck(cm, delay = 750) {
    clearTimeout(editorState.braceCheckTimer);
    editorState.braceCheckTimer = setTimeout(() => {
        editorState.braceCheckTimer = null;
        if (!cm || cm.somethingSelected() || editorState.isPointerSelecting || editorState.rangeSelect.active || hasActiveDomSelection()) return;
        const stWin = getStWin();
        const run = () => {
            if (!cm || cm.somethingSelected() || editorState.isPointerSelecting || editorState.rangeSelect.active || hasActiveDomSelection()) return;
            checkBraces(cm);
        };
        if (typeof stWin.requestIdleCallback === 'function') {
            stWin.requestIdleCallback(run, { timeout: 600 });
        } else {
            run();
        }
    }, delay);
}

export function triggerAutocomplete(cm) {
    const stWin = getStWin();
    const isMobile = isEditorMobile();
    if (!cm || cm.state.completionActive || cm.somethingSelected() || editorState.isPointerSelecting) return;

    const cache = getCachedAutocompleteLists();
    const dynamicVars = getDynamicVars(cm);

    const hintOptions = {
        completeSingle: false,
        closeOnUnfocus: true,
        extraKeys: {
            Space: function (editor) {
                if (editor.state.completionActive) {
                    editor.state.completionActive.close();
                }
                return stWin.CodeMirror.Pass;
            },
        },
        hint: function (editor) {
            const cursor = editor.getCursor();
            const lineTextStr = editor.getLine(cursor.line).substring(0, cursor.ch);
            const match = lineTextStr.match(/[#\.]?[a-zA-Z0-9_\-\u4e00-\u9fa5]*$/);

            const currentWordRaw = match ? match[0] : '';
            if (!currentWordRaw) return null;

            const start = cursor.ch - currentWordRaw.length;
            const end = cursor.ch;

            const currentWord = currentWordRaw.toLowerCase();
            const searchWord = currentWord.replace(/^[#\.\-]+/, '');
            const wantDot = currentWordRaw.startsWith('.');
            const wantHash = currentWordRaw.startsWith('#');
            const wantVar = currentWordRaw.startsWith('--');

            const prefixMatches = [];
            const partialMatches = [];
            const seen = new Set();

            const collectFrom = (entries) => {
                for (let i = 0; i < entries.length; i++) {
                    const entry = entries[i];
                    if (seen.has(entry.item)) continue;

                    if (currentWordRaw === '.') {
                        if (!entry.lower.startsWith('.')) continue;
                    } else if (currentWordRaw === '#') {
                        if (!entry.lower.startsWith('#')) continue;
                    } else if (currentWordRaw === '--') {
                        if (!entry.lower.startsWith('--')) continue;
                    } else {
                        if (wantDot && !entry.lower.startsWith('.')) continue;
                        if (wantHash && !entry.lower.startsWith('#')) continue;
                        if (wantVar && !entry.lower.startsWith('--')) continue;
                        if (!entry.clean.includes(searchWord)) continue;
                    }

                    seen.add(entry.item);
                    if (!searchWord || entry.clean.startsWith(searchWord)) {
                        prefixMatches.push(entry.item);
                    } else if (partialMatches.length < MAX_HINT_ITEMS) {
                        partialMatches.push(entry.item);
                    }
                    if (prefixMatches.length >= MAX_HINT_ITEMS) break;
                }
            };

            collectFrom(dynamicVars);
            if (prefixMatches.length < MAX_HINT_ITEMS) {
                collectFrom(cache.allStatic);
            }

            const matchedItems = prefixMatches.concat(partialMatches).slice(0, MAX_HINT_ITEMS);
            if (matchedItems.length === 0) return null;

            const list = matchedItems.map((item) => {
                const type = getHintType(item, cache);
                let displayText = item;
                let text = item;
                let cursorOffset = 0;

                if (item === 'var()') {
                    text = 'var(--)';
                    cursorOffset = -1;
                    displayText = 'var()';
                } else if (item === 'url()') {
                    text = 'url("")';
                    cursorOffset = -2;
                } else if (item.endsWith('()')) {
                    text = item;
                    cursorOffset = -1;
                } else if (item === 'root') {
                    const curLineStr = editor.getLine(cursor.line);
                    const baseIndent = (curLineStr.match(/^\s*/) || [''])[0];
                    text = `:root {\n${baseIndent}  --\n${baseIndent}}`;
                    cursorOffset = 'root';
                    displayText = ':root {}';
                } else if (item === 'content') {
                    text = 'content: "";';
                    cursorOffset = -2;
                    displayText = 'content*';
                } else if (type === 1) {
                    text = item + ': ;';
                    cursorOffset = -1;
                    displayText = item + '*';
                } else if (type === 2) {
                    cursorOffset = 0;
                }

                return {
                    text,
                    displayText,
                    hint: function (cmInner) {
                        cmInner.replaceRange(text, { line: cursor.line, ch: start }, { line: cursor.line, ch: end });
                        if (cursorOffset === 'root') {
                            const curLineStr = cmInner.getLine(cursor.line);
                            const baseIndent = (curLineStr.match(/^\s*/) || [''])[0];
                            cmInner.setCursor({ line: cursor.line + 1, ch: baseIndent.length + 4 });
                        } else if (cursorOffset !== 0) {
                            const newCursor = cmInner.getCursor();
                            cmInner.setCursor({ line: newCursor.line, ch: newCursor.ch + cursorOffset });
                        }

                        setTimeout(() => {
                            if (!cmInner.hasFocus()) cmInner.focus();
                        }, 10);
                    },
                };
            });

            return {
                list,
                from: stWin.CodeMirror.Pos(cursor.line, start),
                to: stWin.CodeMirror.Pos(cursor.line, end),
            };
        },
    };

    if (isMobile) {
        hintOptions.extraKeys.Up = function () {};
        hintOptions.extraKeys.Down = function () {};
    }

    cm.showHint(hintOptions);
}

function scheduleAutocomplete(cm, delay = 110) {
    clearTimeout(editorState.acTimer);
    editorState.acTimer = setTimeout(() => {
        editorState.acTimer = null;
        if (!cm || cm.state.completionActive || cm.somethingSelected() || editorState.isPointerSelecting) return;
        if (!cm.hasFocus()) return;
        triggerAutocomplete(cm);
    }, delay);
}

export function initCodeMirror() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const isMobile = isEditorMobile();
    const container = stDoc.getElementById(EDITOR_CONTAINER_ID);
    if (!container || !stWin.CodeMirror) return;

    const initialVal = String(getCustomCssTextarea().val() || '');
    const initialLines = initialVal.split('\n').length;

    const cm = stWin.CodeMirror(container, {
        mode: 'css',
        theme: 'material-darker',
        lineNumbers: true,
        lineWrapping: true,
        // 移动端采用轻量虚拟视口减少 contenteditable 节点回流，桌面端保持充足缓冲
        viewportMargin: computeTargetViewportMargin(initialLines),
        inputStyle: isMobile ? 'contenteditable' : 'textarea',
        spellcheck: false,
        autocorrect: false,
        autocapitalize: false,
        extraKeys: {
            Enter: handleEnterKey,
        },
    });
    editorState.codeEditorInstance = cm;

    cm.setValue(initialVal);
    editorState.lastSyncedCss = initialVal;
    editorState.dynamicVarsDirty = true;
    cm.clearHistory();
    refreshLongDataFolds(cm);
    scheduleBraceCheck(cm, 300);

    cm.on('scroll', () => {
        editorState.lastScrollTime = Date.now();
    });
    // 点击左侧行号直接进入/操作「跨行选区」（零软键盘、滚屏绝不丢选区）
    cm.on('gutterClick', (editor, line) => {
        handleRangeSelectTapLine(line, true);
    });
    cm.on('focus', () => {
        editorState.lastEditTime = Date.now();
    });
    cm.on('touchstart', () => { editorState.lastEditTime = Date.now(); });
    cm.on('blur', () => {
        clearTimeout(editorState.acTimer);
        flushPendingCssSync();
        if (!cm.somethingSelected() && !editorState.isPointerSelecting && !editorState.rangeSelect.active && !hasActiveDomSelection()) {
            scheduleBraceCheck(cm, 320);
        }
    });

    // 1. 追踪指针/触摸拖选状态，避免拖选期间被轮询或括号标记打断选区
    // 2. 在「跨行选区」模式下，识别轻点代码行（非滑动）以精准设置起点/终点
    const wrapperEl = cm.getWrapperElement();
    let rangeTapStartX = 0;
    let rangeTapStartY = 0;
    let rangeTapTracking = false;
    let lastRangeTouchTs = 0;

    const onSelectStart = (e) => {
        editorState.isPointerSelecting = true;
        editorState.lastEditTime = Date.now();

        if (editorState.rangeSelect.active) {
            const target = e.target;
            if (target && !target.closest('.CodeMirror-gutters')) {
                const pt = e.touches && e.touches[0] ? e.touches[0] : e;
                rangeTapStartX = pt.clientX;
                rangeTapStartY = pt.clientY;
                rangeTapTracking = true;
            }
        }
    };

    const onSelectEnd = (e) => {
        if (rangeTapTracking && editorState.rangeSelect.active) {
            rangeTapTracking = false;
            const isTouch = e.type === 'touchend';
            if (isTouch) {
                lastRangeTouchTs = Date.now();
            }
            if (isTouch || Date.now() - lastRangeTouchTs > 380) {
                const pt = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0] : e;
                if (pt && typeof pt.clientX === 'number' && typeof pt.clientY === 'number') {
                    const dx = Math.abs(pt.clientX - rangeTapStartX);
                    const dy = Math.abs(pt.clientY - rangeTapStartY);
                    if (dx < 10 && dy < 10) {
                        const pos = cm.coordsChar({ left: pt.clientX, top: pt.clientY }, 'window');
                        if (pos && typeof pos.line === 'number') {
                            handleRangeSelectTapLine(pos.line, false);
                        }
                    }
                }
            }
        } else {
            rangeTapTracking = false;
        }

        if (!editorState.isPointerSelecting) return;
        editorState.isPointerSelecting = false;
        editorState.lastEditTime = Date.now();
        if (!cm.somethingSelected() && !editorState.rangeSelect.active && !hasActiveDomSelection() && (!isMobile || !cm.hasFocus())) {
            scheduleBraceCheck(cm, 900);
        }
    };

    if (wrapperEl) {
        wrapperEl.addEventListener('pointerdown', onSelectStart);
        wrapperEl.addEventListener('touchstart', onSelectStart, { passive: true });
    }
    stDoc.addEventListener('pointerup', onSelectEnd);
    stDoc.addEventListener('pointercancel', onSelectEnd);
    stDoc.addEventListener('touchend', onSelectEnd, { passive: true });
    stDoc.addEventListener('touchcancel', onSelectEnd, { passive: true });
    editorState.cleanupFns.push(() => {
        if (wrapperEl) {
            wrapperEl.removeEventListener('pointerdown', onSelectStart);
            wrapperEl.removeEventListener('touchstart', onSelectStart);
        }
        stDoc.removeEventListener('pointerup', onSelectEnd);
        stDoc.removeEventListener('pointercancel', onSelectEnd);
        stDoc.removeEventListener('touchend', onSelectEnd);
        stDoc.removeEventListener('touchcancel', onSelectEnd);
    });

    const isSelectionReplace = (change) => {
        if (!change || !Array.isArray(change.removed)) return false;
        return change.removed.length > 1 || (change.removed[0] && change.removed[0].length > 0);
    };

    if (!isMobile) {
        cm.on('inputRead', function (editor, change) {
            if (change.origin === '+input' && !editor.somethingSelected() && !isSelectionReplace(change)) {
                const text = change.text[0];
                handleTyping(editor, text);

                if (/[a-zA-Z0-9_\-\u4e00-\u9fa5#\.]/.test(text) && text !== ',') {
                    scheduleAutocomplete(editor, 90);
                }
            }
        });
    }

    cm.on('change', (editor, change) => {
        const isInputOrDelete = change.origin !== 'setValue';
        const replacedSelection = isSelectionReplace(change);

        editorState.dynamicVarsDirty = true;
        if (change.origin === 'setValue') {
            exitRangeSelectMode();
            updateAdaptiveViewportMargin(editor);
            refreshLongDataFolds(editor);
        }

        if (isInputOrDelete) {
            editorState.lastEditTime = Date.now();
        }

        // 保持酒馆实时预览：仅触发 input 更新实时样式，避免重复触发 change 导致二次重算；失焦/保存/切页时会立即完整 flush
        clearTimeout(editorState.syncTimeout);
        editorState.syncTimeout = setTimeout(() => {
            editorState.syncTimeout = null;
            if (isInputOrDelete) {
                const val = editor.getValue();
                const $native = getCustomCssTextarea();
                if ($native.length) {
                    const nativeVal = String($native.val() || '');
                    const normNative = normalizeCssText(nativeVal);
                    const normLast = normalizeCssText(editorState.lastSyncedCss);
                    const normVal = normalizeCssText(val);
                    // 仅当原生 #customCSS 未被切主题替换且编辑器确实发生改动时才回写
                    if (normNative === normLast && normVal !== normNative) {
                        editorState.lastSyncedCss = val;
                        $native.val(val).trigger('input');
                    } else if (normNative !== normLast) {
                        editorState.lastSyncedCss = nativeVal;
                    }
                }
            }
            if ((!isMobile || !editor.hasFocus()) && !editor.somethingSelected() && !editorState.isPointerSelecting) {
                scheduleBraceCheck(editor, 400);
            }
        }, 420);

        if (isMobile && isInputOrDelete && !editor.somethingSelected() && !replacedSelection) {
            if (change.text && change.text.length === 1 && change.origin === '+input') {
                const char = change.text[0];
                if ([':', '(', '{', '[', '"', "'"].includes(char)) {
                    handleTyping(editor, char);
                }
            }

            if (change.origin === '+input') {
                const cur = editor.getCursor();
                const lineTextStr = editor.getLine(cur.line).substring(0, cur.ch);
                const match = lineTextStr.match(/[#\.]?[a-zA-Z0-9_\-\u4e00-\u9fa5]*$/);
                if (match && match[0].trim().length > 0) {
                    if (!editor.state.completionActive) {
                        scheduleAutocomplete(editor, 130);
                    }
                }
            }
        } else if (!isMobile && change.origin === '+delete' && !editor.somethingSelected()) {
            const removedSingleChar = Array.isArray(change.removed) && change.removed.length === 1 && change.removed[0].length <= 1;
            if (removedSingleChar) {
                const cur = editor.getCursor();
                const lineTextStr = editor.getLine(cur.line).substring(0, cur.ch);
                const match = lineTextStr.match(/[#\.]?[a-zA-Z0-9_\-\u4e00-\u9fa5]*$/);
                if (match && match[0].trim().length > 0 && !match[0].endsWith(',')) {
                    if (!editor.state.completionActive) {
                        scheduleAutocomplete(editor, 120);
                    }
                }
            }
        }

        const lastChange = change.text && change.text[0];
        if (lastChange && lastChange.includes('注释') && !editor.somethingSelected()) {
            const cur = editor.getCursor();
            const lineText = editor.getLine(cur.line);
            const pos = lineText.lastIndexOf('注释');
            if (pos !== -1) {
                editor.replaceRange('/*  */', { line: cur.line, ch: pos }, { line: cur.line, ch: pos + 2 });
                editor.setCursor({ line: cur.line, ch: pos + 3 });
            }
        }
    });

    applySizes();
}
