import { getCustomCssTextarea, getStDoc, getStWin } from '../shared/env.js';
import { EDITOR_CONTAINER_ID } from './constants.js';
import { editorState, isEditorMobile } from './state.js';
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

export function flushPendingCssSync() {
    clearTimeout(editorState.syncTimeout);
    editorState.syncTimeout = null;
    const cm = editorState.codeEditorInstance;
    if (!cm) return;
    const val = cm.getValue();
    const $native = getCustomCssTextarea();
    if ($native.length && String($native.val() || '') !== val) {
        editorState.lastSyncedCss = val;
        $native.val(val).trigger('input').trigger('change');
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

function getHintType(item, lists) {
    if (lists.props.includes(item)) return 1;
    if (lists.vars.includes(item) || item.startsWith('--')) return 2;
    return 0;
}

function getDynamicVars(cm) {
    const text = cm.getValue();
    const rootMatch = text.match(/:root\s*\{([\s\S]*?)\}/);
    if (!rootMatch) return [];
    const content = rootMatch[1];
    const vars = [];
    const regex = /(--[a-zA-Z0-9_\-\u4e00-\u9fa5]+)\s*:/g;
    let match;
    while ((match = regex.exec(content)) !== null) {
        vars.push(match[1]);
    }
    return [...new Set(vars)];
}

export function checkBraces(cm) {
    if (!cm || cm.somethingSelected() || editorState.isPointerSelecting) return;
    editorState.braceMarks.forEach((mark) => mark.clear());
    editorState.braceMarks = [];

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

    unclosedBraces.forEach((pos) => {
        const mark = doc.markText(
            { line: pos.line, ch: pos.ch },
            { line: pos.line, ch: pos.ch + 1 },
            { className: 'cm-unclosed-brace' }
        );
        editorState.braceMarks.push(mark);
    });
}

export function scheduleBraceCheck(cm, delay = 500) {
    clearTimeout(editorState.braceCheckTimer);
    editorState.braceCheckTimer = setTimeout(() => {
        editorState.braceCheckTimer = null;
        if (!cm || cm.somethingSelected() || editorState.isPointerSelecting) return;
        checkBraces(cm);
    }, delay);
}

export function triggerAutocomplete(cm) {
    const stWin = getStWin();
    const isMobile = isEditorMobile();
    if (!cm || cm.state.completionActive || cm.somethingSelected() || editorState.isPointerSelecting) return;

    const lists = {
        vars: String(editorState.appSettings.acVariables || '').split('\n').map((s) => s.trim()).filter(Boolean),
        props: String(editorState.appSettings.acProperties || '').split('\n').map((s) => s.trim()).filter(Boolean),
        vals: String(editorState.appSettings.acValues || '').split('\n').map((s) => s.trim()).filter(Boolean),
        funcs: String(editorState.appSettings.acFunctions || '').split('\n').map((s) => s.trim()).filter(Boolean),
    };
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

            const allItems = [...lists.props, ...lists.vars, ...dynamicVars, ...lists.funcs, ...lists.vals, 'root'];

            const list = allItems
                .filter((item) => {
                    const lowerItem = item.toLowerCase();
                    const itemClean = lowerItem.replace(/^[#\.\-]+/, '');

                    if (currentWordRaw === '.') return lowerItem.startsWith('.');
                    if (currentWordRaw === '#') return lowerItem.startsWith('#');
                    if (currentWordRaw === '--') return lowerItem.startsWith('--');

                    if (currentWordRaw.startsWith('.') && !lowerItem.startsWith('.')) return false;
                    if (currentWordRaw.startsWith('#') && !lowerItem.startsWith('#')) return false;
                    if (currentWordRaw.startsWith('--') && !lowerItem.startsWith('--')) return false;

                    return itemClean.includes(searchWord);
                })
                .map((item) => {
                    const type = getHintType(item, lists);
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

            if (list.length === 0) return null;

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

export function initCodeMirror() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const isMobile = isEditorMobile();
    const container = stDoc.getElementById(EDITOR_CONTAINER_ID);
    if (!container || !stWin.CodeMirror) return;

    const initialVal = String(getCustomCssTextarea().val() || '');

    const cm = stWin.CodeMirror(container, {
        mode: 'css',
        theme: 'material-darker',
        lineNumbers: true,
        lineWrapping: true,
        // 保持全量行挂载，彻底解决跨屏从上往下拖选删除时只删掉视口内后半段的问题
        viewportMargin: Infinity,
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
    cm.clearHistory();
    checkBraces(cm);

    cm.on('focus', () => { editorState.lastEditTime = Date.now(); });
    cm.on('touchstart', () => { editorState.lastEditTime = Date.now(); });
    cm.on('blur', () => {
        flushPendingCssSync();
        if (!cm.somethingSelected() && !editorState.isPointerSelecting) {
            checkBraces(cm);
        }
    });

    // 追踪指针/触摸拖选状态，避免拖选期间被轮询或括号标记打断选区
    const wrapperEl = cm.getWrapperElement();
    const onSelectStart = () => {
        editorState.isPointerSelecting = true;
        editorState.lastEditTime = Date.now();
    };
    const onSelectEnd = () => {
        if (!editorState.isPointerSelecting) return;
        editorState.isPointerSelecting = false;
        editorState.lastEditTime = Date.now();
        if (!cm.somethingSelected() && (!isMobile || !cm.hasFocus())) {
            scheduleBraceCheck(cm, 500);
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
                    triggerAutocomplete(editor);
                }
            }
        });
    }

    cm.on('change', (editor, change) => {
        const isInputOrDelete = change.origin !== 'setValue';
        const replacedSelection = isSelectionReplace(change);

        if (isInputOrDelete) {
            editorState.lastEditTime = Date.now();
        }

        // 保持酒馆实时预览：适当防抖避免连续替换/输入卡顿，保存/切页/失焦时会立即 flush
        clearTimeout(editorState.syncTimeout);
        editorState.syncTimeout = setTimeout(() => {
            editorState.syncTimeout = null;
            if (isInputOrDelete) {
                const val = editor.getValue();
                const $native = getCustomCssTextarea();
                if ($native.length && String($native.val() || '') !== val) {
                    editorState.lastSyncedCss = val;
                    $native.val(val).trigger('input').trigger('change');
                }
            }
            if ((!isMobile || !editor.hasFocus()) && !editor.somethingSelected() && !editorState.isPointerSelecting) {
                scheduleBraceCheck(editor, 120);
            }
        }, 500);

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
                        triggerAutocomplete(editor);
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
                        triggerAutocomplete(editor);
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
