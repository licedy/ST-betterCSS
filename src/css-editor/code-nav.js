import { getCustomCssTextarea, getJq, getStDoc, getStWin, notify } from '../shared/env.js';
import { escapeHtml } from '../shared/utils.js';
import { PANEL_ID, PLAIN_EDITOR_BOX_ID } from './constants.js';
import { editorState, isCompactMobileViewport } from './state.js';

const LONG_DATA_MIN_LINE_LEN = 140;
const DATA_URI_REGEX = /data:[a-zA-Z0-9/+.-]+(?:;[a-zA-Z0-9=:+-]+)*,[^"')\r\n]{110,}/g;
const CHINESE_CHAR_REGEX = /[\u4e00-\u9fa5]/;

// ==================== 纯注释目录解析（以中文注释与章节标题为核心） ====================
function parseCommentEntry(rawComment) {
    const inner = String(rawComment || '')
        .replace(/^\/\*+/, '')
        .replace(/\*+\/$/, '')
        .trim();
    if (!inner) return null;

    // 1. 美化工具箱 CSS 模板标记
    const tplMatch =
        inner.match(/\[ST-betterCSS Template\]\s*(.+?)(?:\s*\[[^\]]+\])?\s*={0,}/i) ||
        inner.match(/^={2,}\s*(?:Template|模板)[:：]?\s*(.+?)\s*={2,}$/i);
    if (tplMatch && tplMatch[1]) {
        const title = tplMatch[1].trim();
        if (/^(end|结束)\b/i.test(title) || /\bend\b|结束$/i.test(title)) return null;
        return { title: `🧩 ${title}`, isMajor: true };
    }

    // 2. 排除被整段注释掉的 CSS 规则块（含大括号或成段样式声明）
    if (/[{}]/.test(inner)) return null;
    const lines = inner.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return null;

    const hasChinese = CHINESE_CHAR_REGEX.test(inner);
    const looksLikeCssProp = /^[a-zA-Z_-]+\s*:\s*[^;]+;?\s*$/.test(lines[0]) && !hasChinese;
    if (looksLikeCssProp) return null;
    if (lines.length > 4 && !hasChinese) return null;

    // 优先取包含中文的首行，否则取首行
    const pickedLine = lines.find((l) => CHINESE_CHAR_REGEX.test(l)) || lines[0];
    const hasBannerDecor = /^[=\-*#~★☆◆◇▶▸【\[「『]|([=\-*#~]{2,})/.test(pickedLine);
    const cleaned = pickedLine
        .replace(/^[=\-*#~/\s|]+/, '')
        .replace(/[=\-*#~/\s|]+$/, '')
        .replace(/\s+/g, ' ')
        .trim();

    if (!cleaned || cleaned.length > 52) return null;
    if (/^(end|结束|endregion|\/\s*end)$/i.test(cleaned)) return null;
    if (/^(?:https?:\/\/|data:)/i.test(cleaned)) return null;

    // 含中文的注释或带明显分隔符的章节标题全部收录
    if (CHINESE_CHAR_REGEX.test(cleaned)) {
        return { title: cleaned, isMajor: hasBannerDecor || lines.length === 1 };
    }
    if (hasBannerDecor && cleaned.length >= 2) {
        return { title: cleaned, isMajor: true };
    }
    return null;
}

export function extractCssCommentDirectory(cssText) {
    const text = String(cssText || '');
    const len = text.length;
    const entries = [];

    let line = 0;
    let i = 0;

    while (i < len) {
        const c = text[i];
        const next = text[i + 1];

        // 跳过字符串中的 /*
        if (c === '"' || c === "'") {
            const quote = c;
            i++;
            while (i < len) {
                if (text[i] === '\\') {
                    i += 2;
                    continue;
                }
                if (text[i] === '\n') {
                    line++;
                    i++;
                    break;
                }
                if (text[i] === quote) {
                    i++;
                    break;
                }
                i++;
            }
            continue;
        }

        if (c === '/' && next === '*') {
            const startIdx = i;
            const startLine = line;
            i += 2;
            while (i < len && !(text[i] === '*' && text[i + 1] === '/')) {
                if (text[i] === '\n') line++;
                i++;
            }
            if (i < len) i += 2;

            const rawComment = text.slice(startIdx, i);
            const parsed = parseCommentEntry(rawComment);
            if (parsed) {
                entries.push({
                    line: startLine,
                    title: parsed.title,
                    isMajor: parsed.isMajor,
                });
            }
            continue;
        }

        if (c === '\n') line++;
        i++;
    }

    return entries;
}

export function getCommentDirectory(cm) {
    if (!cm) return [];
    const doc = cm.getDoc();
    const gen = typeof doc.changeGeneration === 'function' ? doc.changeGeneration() : -1;
    if (editorState.commentOutlineCache && gen !== -1 && editorState.commentOutlineGen === gen) {
        return editorState.commentOutlineCache;
    }
    const entries = extractCssCommentDirectory(cm.getValue());
    editorState.commentOutlineCache = entries;
    editorState.commentOutlineGen = gen;
    return entries;
}

// ==================== 超长内联 Base64 / URL 数据自动折叠 ====================
export function clearLongDataFolds() {
    if (Array.isArray(editorState.longDataMarks)) {
        editorState.longDataMarks.forEach((m) => {
            try { m.clear(); } catch (e) {}
        });
    }
    editorState.longDataMarks = [];
}

function formatByteSize(charCount) {
    const bytes = Math.round(charCount * 0.75);
    if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + 'MB';
    if (bytes >= 1024) return (bytes / 1024).toFixed(1) + 'KB';
    return charCount + '字符';
}

export function refreshLongDataFolds(cm, alreadyInOperation = false) {
    if (!cm) return;
    const stDoc = getStDoc();
    if (editorState.appSettings.autoFoldLongData === false) {
        if (editorState.longDataMarks.length > 0) {
            if (alreadyInOperation) clearLongDataFolds();
            else cm.operation(() => clearLongDataFolds());
        }
        return;
    }

    const doc = cm.getDoc();
    const toFold = [];
    let lineNo = 0;

    cm.eachLine((lineHandle) => {
        const text = lineHandle.text;
        if (text && text.length >= LONG_DATA_MIN_LINE_LEN && text.includes('data:')) {
            DATA_URI_REGEX.lastIndex = 0;
            let match;
            while ((match = DATA_URI_REGEX.exec(text)) !== null) {
                const fullStr = match[0];
                if (fullStr.length < 130) continue;
                const startCh = match.index;
                const endCh = startCh + fullStr.length;
                const mimeMatch = fullStr.match(/^data:([^;,]+)/i);
                const mimeShort = mimeMatch ? mimeMatch[1].replace('application/', '').replace('font/', '字体/') : 'data';
                toFold.push({
                    line: lineNo,
                    fromCh: startCh,
                    toCh: endCh,
                    label: `📦 内联${mimeShort} (${formatByteSize(fullStr.length)} · 点此展开)`,
                });
            }
        }
        lineNo++;
    });

    if (toFold.length === 0 && editorState.longDataMarks.length === 0) return;

    const applyMarks = () => {
        clearLongDataFolds();
        toFold.forEach((item) => {
            const chip = stDoc.createElement('span');
            chip.className = 'vce-longdata-pill';
            chip.textContent = item.label;
            chip.title = '点击临时展开此段超长内联编码';
            const marker = doc.markText(
                { line: item.line, ch: item.fromCh },
                { line: item.line, ch: item.toCh },
                {
                    replacedWith: chip,
                    clearOnEnter: false,
                    handleMouseEvents: false,
                }
            );
            chip.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                try { marker.clear(); } catch (err) {}
            });
            editorState.longDataMarks.push(marker);
        });
    };

    if (alreadyInOperation) {
        applyMarks();
    } else {
        cm.operation(applyMarks);
    }
}

// ==================== 跨行精准锚点选区（零卡顿 / 滚屏绝不丢选区） ====================
function clearRangeHighlights(cm) {
    const rs = editorState.rangeSelect;
    if (!cm || !rs || !Array.isArray(rs.highlightedHandles) || rs.highlightedHandles.length === 0) {
        if (rs) rs.highlightedHandles = [];
        return;
    }
    cm.operation(() => {
        rs.highlightedHandles.forEach((handle) => {
            try {
                cm.removeLineClass(handle, 'background', 'vce-range-selected-line');
                cm.removeLineClass(handle, 'background', 'vce-range-anchor-line');
                cm.removeLineClass(handle, 'gutter', 'vce-range-gutter-active');
            } catch (e) {}
        });
    });
    rs.highlightedHandles = [];
}

function getNormalizedLineBounds(cm) {
    const rs = editorState.rangeSelect;
    if (!cm || rs.startLine === null || rs.startLine === undefined) return null;
    const maxLine = Math.max(0, cm.lineCount() - 1);
    const s = Math.max(0, Math.min(rs.startLine, maxLine));
    if (rs.endLine === null || rs.endLine === undefined) {
        return { fromLine: s, toLine: s, hasEnd: false };
    }
    const e = Math.max(0, Math.min(rs.endLine, maxLine));
    return {
        fromLine: Math.min(s, e),
        toLine: Math.max(s, e),
        hasEnd: true,
    };
}

function renderRangeHighlights(cm) {
    if (!cm) return;
    clearRangeHighlights(cm);
    const rs = editorState.rangeSelect;
    if (!rs.active || rs.startLine === null) return;

    const bounds = getNormalizedLineBounds(cm);
    if (!bounds) return;

    const handles = [];
    cm.operation(() => {
        for (let lineNo = bounds.fromLine; lineNo <= bounds.toLine; lineNo++) {
            const handle = cm.getLineHandle(lineNo);
            if (!handle) continue;
            if (!bounds.hasEnd) {
                cm.addLineClass(handle, 'background', 'vce-range-anchor-line');
            } else {
                cm.addLineClass(handle, 'background', 'vce-range-selected-line');
                if (lineNo === bounds.fromLine || lineNo === bounds.toLine) {
                    cm.addLineClass(handle, 'background', 'vce-range-anchor-line');
                }
            }
            cm.addLineClass(handle, 'gutter', 'vce-range-gutter-active');
            handles.push(handle);
        }
    });
    rs.highlightedHandles = handles;
}

function updateRangeBarUi() {
    const stDoc = getStDoc();
    const bar = stDoc.getElementById('vce-range-bar');
    const statusEl = stDoc.getElementById('vce-range-status');
    const nudgeEl = stDoc.getElementById('vce-range-nudge');
    const actionsEl = stDoc.getElementById('vce-range-actions');
    const btnToggle = stDoc.getElementById('code-btn-range-select');
    const cm = editorState.codeEditorInstance;
    const rs = editorState.rangeSelect;

    if (btnToggle) {
        btnToggle.classList.toggle('active', Boolean(rs.active));
    }
    if (!bar) return;

    if (!rs.active) {
        bar.classList.remove('open');
        return;
    }

    bar.classList.add('open');

    if (rs.startLine === null) {
        if (statusEl) {
            statusEl.innerHTML = `<span class="vce-range-badge">第1步</span><span class="vce-range-tip">点任意行或左侧行号定<strong>起点</strong>（可自由翻页或点目录）</span>`;
        }
        if (nudgeEl) nudgeEl.style.display = 'none';
        if (actionsEl) {
            actionsEl.innerHTML = `<button type="button" class="vce-range-btn" data-range-act="cancel">取消</button>`;
        }
        return;
    }

    const bounds = getNormalizedLineBounds(cm);
    if (!bounds) return;

    if (!bounds.hasEnd) {
        if (statusEl) {
            statusEl.innerHTML = `<span class="vce-range-badge">起点 L${bounds.fromLine + 1}</span><span class="vce-range-tip">自由滑到结尾，点任意行或行号定<strong>终点</strong></span>`;
        }
        if (nudgeEl) nudgeEl.style.display = 'none';
        if (actionsEl) {
            actionsEl.innerHTML = `
                <button type="button" class="vce-range-btn primary" data-range-act="copy">复制本行</button>
                <button type="button" class="vce-range-btn" data-range-act="reset">重定起点</button>
                <button type="button" class="vce-range-btn" data-range-act="cancel">取消</button>
            `;
        }
        return;
    }

    const count = bounds.toLine - bounds.fromLine + 1;
    if (statusEl) {
        statusEl.innerHTML = `<span class="vce-range-badge">L${bounds.fromLine + 1}–L${bounds.toLine + 1}</span><span class="vce-range-tip">已选 <strong>${count}</strong> 行（再点行可调边界）</span>`;
    }
    if (nudgeEl) nudgeEl.style.display = 'flex';
    if (actionsEl) {
        actionsEl.innerHTML = `
            <button type="button" class="vce-range-btn primary" data-range-act="copy"><i class="fa-solid fa-copy"></i> 复制</button>
            <button type="button" class="vce-range-btn" data-range-act="cut">剪切</button>
            <button type="button" class="vce-range-btn danger" data-range-act="delete">删除</button>
            <button type="button" class="vce-range-btn" data-range-act="comment">注释</button>
            <button type="button" class="vce-range-btn" data-range-act="reset">重选</button>
            <button type="button" class="vce-range-btn" data-range-act="cancel">取消</button>
        `;
    }
}

function copyTextReliable(text) {
    if (text === undefined || text === null) return false;
    const stDoc = getStDoc();
    const stWin = getStWin();

    // 优先在点击事件同步周期内使用 textarea + execCommand，兼容 TauriTavern / WebView / 非 HTTPS 局域网
    let ok = false;
    try {
        const ta = stDoc.createElement('textarea');
        ta.value = String(text);
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '0';
        ta.style.left = '-9999px';
        ta.style.opacity = '0';
        stDoc.body.appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, ta.value.length);
        ok = stDoc.execCommand('copy');
        stDoc.body.removeChild(ta);
    } catch (e) {
        ok = false;
    }

    if (!ok && stWin.navigator && stWin.navigator.clipboard && typeof stWin.navigator.clipboard.writeText === 'function') {
        stWin.navigator.clipboard.writeText(String(text)).catch(() => {});
        return true;
    }
    return ok;
}

function getSelectedRangeText(cm, bounds) {
    if (!cm || !bounds) return '';
    const lastLineStr = cm.getLine(bounds.toLine) || '';
    return cm.getRange(
        { line: bounds.fromLine, ch: 0 },
        { line: bounds.toLine, ch: lastLineStr.length }
    );
}

function syncCmToNativeImmediately(cm) {
    if (!cm) return;
    const val = cm.getValue();
    const $native = getCustomCssTextarea();
    if ($native.length) {
        editorState.lastSyncedCss = val;
        $native.val(val).trigger('input');
    }
    editorState.lastEditTime = Date.now();
}

export function enterRangeSelectMode(initialStartLine = null) {
    const cm = editorState.codeEditorInstance;
    if (!cm) return;

    closeOutlineDrawer();

    // 清空残留的浏览器原生选区并收起移动端软键盘，确保滚屏选范围全程 60fps 零弹窗干扰
    try {
        const stWin = getStWin();
        const sel = stWin.getSelection && stWin.getSelection();
        if (sel && sel.removeAllRanges) sel.removeAllRanges();
        const inp = cm.getInputField && cm.getInputField();
        if (inp && typeof inp.blur === 'function') inp.blur();
    } catch (e) {}

    editorState.rangeSelect.active = true;
    editorState.rangeSelect.startLine =
        typeof initialStartLine === 'number' && Number.isFinite(initialStartLine)
            ? Math.max(0, Math.min(initialStartLine, cm.lineCount() - 1))
            : null;
    editorState.rangeSelect.endLine = null;

    // 关键：选区模式临时设为 readOnly: 'nocursor'，彻底阻止触摸点选行时弹出软键盘与 contenteditable 卡顿
    cm.setOption('readOnly', 'nocursor');

    const panel = getStDoc().getElementById(PANEL_ID);
    if (panel) panel.classList.add('vce-range-selecting');

    renderRangeHighlights(cm);
    updateRangeBarUi();
}

export function exitRangeSelectMode() {
    const cm = editorState.codeEditorInstance;
    const rs = editorState.rangeSelect;
    const wasActive = rs.active;

    rs.active = false;
    rs.startLine = null;
    rs.endLine = null;

    if (cm) {
        clearRangeHighlights(cm);
        if (cm.getOption('readOnly') !== false) {
            cm.setOption('readOnly', false);
        }
    }

    const panel = getStDoc().getElementById(PANEL_ID);
    if (panel) panel.classList.remove('vce-range-selecting');

    if (wasActive) {
        updateRangeBarUi();
    } else {
        const bar = getStDoc().getElementById('vce-range-bar');
        const btn = getStDoc().getElementById('code-btn-range-select');
        if (bar) bar.classList.remove('open');
        if (btn) btn.classList.remove('active');
    }
}

export function handleRangeSelectTapLine(lineNo, fromGutter = false) {
    const cm = editorState.codeEditorInstance;
    if (!cm || typeof lineNo !== 'number' || !Number.isFinite(lineNo)) return;
    const clamped = Math.max(0, Math.min(lineNo, cm.lineCount() - 1));
    const rs = editorState.rangeSelect;

    if (!rs.active) {
        if (fromGutter) {
            enterRangeSelectMode(clamped);
        }
        return;
    }

    if (rs.startLine === null) {
        rs.startLine = clamped;
        rs.endLine = null;
    } else if (rs.endLine === null) {
        rs.endLine = clamped;
    } else {
        // 已有起点和终点时，再次点击自动调整更近的边界（或向外扩展）
        const fromLine = Math.min(rs.startLine, rs.endLine);
        const toLine = Math.max(rs.startLine, rs.endLine);
        if (clamped < fromLine) {
            rs.startLine = clamped;
            rs.endLine = toLine;
        } else if (clamped > toLine) {
            rs.startLine = fromLine;
            rs.endLine = clamped;
        } else {
            const distStart = Math.abs(clamped - fromLine);
            const distEnd = Math.abs(clamped - toLine);
            if (distStart <= distEnd) {
                rs.startLine = clamped;
                rs.endLine = toLine;
            } else {
                rs.startLine = fromLine;
                rs.endLine = clamped;
            }
        }
    }

    renderRangeHighlights(cm);
    updateRangeBarUi();
}

export function nudgeRangeBoundary(which, delta) {
    const cm = editorState.codeEditorInstance;
    const rs = editorState.rangeSelect;
    if (!cm || !rs.active || rs.startLine === null) return;

    const maxLine = Math.max(0, cm.lineCount() - 1);
    let fromLine = rs.endLine === null ? rs.startLine : Math.min(rs.startLine, rs.endLine);
    let toLine = rs.endLine === null ? rs.startLine : Math.max(rs.startLine, rs.endLine);

    if (which === 'start') {
        fromLine = Math.max(0, Math.min(toLine, fromLine + delta));
    } else {
        toLine = Math.max(fromLine, Math.min(maxLine, toLine + delta));
    }

    rs.startLine = fromLine;
    rs.endLine = toLine;
    renderRangeHighlights(cm);
    updateRangeBarUi();

    const focusLine = which === 'start' ? fromLine : toLine;
    const coords = cm.charCoords({ line: focusLine, ch: 0 }, 'local');
    const info = cm.getScrollInfo();
    if (coords.top < info.top + 16 || coords.bottom > info.top + info.clientHeight - 16) {
        cm.scrollTo(null, Math.max(0, coords.top - Math.round(info.clientHeight * 0.35)));
    }
}

function removeNormalizedRange(cm, bounds) {
    const totalLines = cm.lineCount();
    let fromPos;
    let toPos;
    if (bounds.toLine < totalLines - 1) {
        fromPos = { line: bounds.fromLine, ch: 0 };
        toPos = { line: bounds.toLine + 1, ch: 0 };
    } else if (bounds.fromLine > 0) {
        const prevLen = (cm.getLine(bounds.fromLine - 1) || '').length;
        const endLen = (cm.getLine(bounds.toLine) || '').length;
        fromPos = { line: bounds.fromLine - 1, ch: prevLen };
        toPos = { line: bounds.toLine, ch: endLen };
    } else {
        const endLen = (cm.getLine(bounds.toLine) || '').length;
        fromPos = { line: 0, ch: 0 };
        toPos = { line: bounds.toLine, ch: endLen };
    }
    cm.replaceRange('', fromPos, toPos, '+delete');
}

export function copySelectedRange() {
    const cm = editorState.codeEditorInstance;
    const bounds = getNormalizedLineBounds(cm);
    if (!cm || !bounds) return;

    const text = getSelectedRangeText(cm, bounds);
    const count = bounds.toLine - bounds.fromLine + 1;
    const ok = copyTextReliable(text);
    exitRangeSelectMode();
    if (ok) {
        notify('success', `已复制第 ${bounds.fromLine + 1}–${bounds.toLine + 1} 行（共 ${count} 行）`);
    } else {
        notify('error', '复制失败，请重试');
    }
}

export function cutSelectedRange() {
    const cm = editorState.codeEditorInstance;
    const bounds = getNormalizedLineBounds(cm);
    if (!cm || !bounds) return;

    const text = getSelectedRangeText(cm, bounds);
    const count = bounds.toLine - bounds.fromLine + 1;
    copyTextReliable(text);

    exitRangeSelectMode();
    cm.operation(() => {
        removeNormalizedRange(cm, bounds);
    });
    syncCmToNativeImmediately(cm);
    notify('success', `已剪切第 ${bounds.fromLine + 1}–${bounds.toLine + 1} 行（共 ${count} 行，可点撤回恢复）`);
}

export function deleteSelectedRange() {
    const cm = editorState.codeEditorInstance;
    const bounds = getNormalizedLineBounds(cm);
    if (!cm || !bounds) return;

    const count = bounds.toLine - bounds.fromLine + 1;
    exitRangeSelectMode();
    cm.operation(() => {
        removeNormalizedRange(cm, bounds);
    });
    syncCmToNativeImmediately(cm);
    notify('success', `已删除第 ${bounds.fromLine + 1}–${bounds.toLine + 1} 行（共 ${count} 行，可点撤回恢复）`);
}

export function toggleCommentSelectedRange() {
    const cm = editorState.codeEditorInstance;
    const bounds = getNormalizedLineBounds(cm);
    if (!cm || !bounds) return;

    const text = getSelectedRangeText(cm, bounds);
    const trimmed = text.trim();
    if (!trimmed) return;

    let replaced;
    let actionLabel;
    if (trimmed.startsWith('/*') && trimmed.endsWith('*/')) {
        replaced = text.replace(/^\s*\/\*\s?/, '').replace(/\s?\*\/\s*$/, '');
        actionLabel = '已取消注释';
    } else if (trimmed.includes('*/')) {
        replaced = text
            .split('\n')
            .map((line) => {
                const t = line.trim();
                if (!t || (t.startsWith('/*') && t.endsWith('*/'))) return line;
                return `/* ${line} */`;
            })
            .join('\n');
        actionLabel = '已逐行注释';
    } else {
        replaced = `/*\n${text}\n*/`;
        actionLabel = '已整段注释';
    }

    const lastLineLen = (cm.getLine(bounds.toLine) || '').length;
    exitRangeSelectMode();
    cm.operation(() => {
        cm.replaceRange(
            replaced,
            { line: bounds.fromLine, ch: 0 },
            { line: bounds.toLine, ch: lastLineLen },
            '+input'
        );
    });
    syncCmToNativeImmediately(cm);
    notify('success', `${actionLabel}第 ${bounds.fromLine + 1}–${bounds.toLine + 1} 行`);
}

// ==================== 目录平滑跳转 ====================
export function jumpToLineSmoothly(cm, targetLine, flash = true) {
    if (!cm) return;
    const stWin = getStWin();
    const clampedLine = Math.max(0, Math.min(targetLine, cm.lineCount() - 1));
    const coords = cm.charCoords({ line: clampedLine, ch: 0 }, 'local');
    const info = cm.getScrollInfo();
    const offset = Math.min(32, Math.round(info.clientHeight * 0.12));
    cm.scrollTo(null, Math.max(0, coords.top - offset));

    if (!editorState.rangeSelect.active) {
        cm.setCursor({ line: clampedLine, ch: 0 });
        if (!isCompactMobileViewport() && (stWin.innerWidth || window.innerWidth) >= 768) {
            cm.focus();
        }
    }

    if (flash) {
        const handle = cm.getLineHandle(clampedLine);
        if (handle) {
            cm.addLineClass(handle, 'background', 'cm-flash-highlight');
            setTimeout(() => {
                try { cm.removeLineClass(handle, 'background', 'cm-flash-highlight'); } catch (e) {}
            }, 1300);
        }
    }
}

// ==================== 注释目录抽屉 ====================
export function closeOutlineDrawer() {
    const stDoc = getStDoc();
    const drawer = stDoc.getElementById('vce-outline-drawer');
    const btn = stDoc.getElementById('code-btn-outline');
    if (drawer) drawer.classList.remove('open');
    if (btn) btn.classList.remove('active');
}

export function renderOutlineDrawer() {
    const stDoc = getStDoc();
    const cm = editorState.codeEditorInstance;
    const listEl = stDoc.getElementById('vce-outline-list');
    const filterInp = stDoc.getElementById('vce-outline-filter');
    const countEl = stDoc.getElementById('vce-outline-count');
    if (!cm || !listEl) return;

    const q = filterInp ? String(filterInp.value || '').trim().toLowerCase() : '';
    const allEntries = getCommentDirectory(cm);
    const filtered = q
        ? allEntries.filter((it) => it.title.toLowerCase().includes(q))
        : allEntries;

    if (countEl) {
        countEl.textContent = `${filtered.length} 条`;
    }

    if (filtered.length === 0) {
        listEl.innerHTML = q
            ? `<div class="vce-outline-empty">未找到包含「${escapeHtml(q)}」的注释</div>`
            : `<div class="vce-outline-empty">当前 CSS 中暂无中文或章节注释<br><small>写类似 /* 顶栏 */ 或 /* === 头像 === */ 即可自动生成目录</small></div>`;
        return;
    }

    // 标记距离当前视野顶部最近的注释行，方便知道自己正看哪一段
    const info = cm.getScrollInfo();
    const topLine = cm.lineAtHeight(info.top + 24, 'local');
    let activeIdx = -1;
    for (let i = 0; i < filtered.length; i++) {
        if (filtered[i].line <= topLine) activeIdx = i;
        else break;
    }

    let html = '';
    filtered.forEach((it, idx) => {
        const isCur = idx === activeIdx;
        const majorCls = it.isMajor ? 'is-major' : '';
        html += `
            <div class="vce-outline-item ${majorCls} ${isCur ? 'is-current' : ''}" data-jump-line="${it.line}">
                <span class="vce-outline-ln">L${it.line + 1}</span>
                <span class="vce-outline-title">${escapeHtml(it.title)}</span>
            </div>
        `;
    });

    listEl.innerHTML = html;

    const curItem = listEl.querySelector('.vce-outline-item.is-current');
    if (curItem && !q) {
        curItem.scrollIntoView({ block: 'nearest' });
    }
}

export function toggleOutlineDrawer() {
    const stDoc = getStDoc();
    const drawer = stDoc.getElementById('vce-outline-drawer');
    const btn = stDoc.getElementById('code-btn-outline');
    if (!drawer) return;

    const willOpen = !drawer.classList.contains('open');
    if (willOpen) {
        renderOutlineDrawer();
        drawer.classList.add('open');
        if (btn) btn.classList.add('active');
    } else {
        closeOutlineDrawer();
    }
}

// ==================== 绑定跨行选区与注释目录事件 ====================
export function bindCodeNavEvents() {
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return;

    const $panel = $(`#${PANEL_ID}`, stDoc);

    // 1. 工具栏：跨行选区 & 注释目录
    $('#code-btn-range-select', stDoc).off('click.quickcssNav').on('click.quickcssNav', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (editorState.rangeSelect.active) {
            exitRangeSelectMode();
        } else {
            enterRangeSelectMode(null);
        }
    });

    $('#code-btn-outline', stDoc).off('click.quickcssNav').on('click.quickcssNav', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleOutlineDrawer();
    });

    // 2. 跨行选区浮条按钮
    $panel.off('click.quickcssRangeAct', '[data-range-act]').on('click.quickcssRangeAct', '[data-range-act]', function (e) {
        e.preventDefault();
        e.stopPropagation();
        const act = $(this).attr('data-range-act');
        if (act === 'copy') copySelectedRange();
        else if (act === 'cut') cutSelectedRange();
        else if (act === 'delete') deleteSelectedRange();
        else if (act === 'comment') toggleCommentSelectedRange();
        else if (act === 'reset') enterRangeSelectMode(null);
        else if (act === 'cancel') exitRangeSelectMode();
    });

    $panel.off('click.quickcssRangeNudge', '[data-range-nudge]').on('click.quickcssRangeNudge', '[data-range-nudge]', function (e) {
        e.preventDefault();
        e.stopPropagation();
        const spec = $(this).attr('data-range-nudge') || '';
        const [which, deltaStr] = spec.split(':');
        const delta = parseInt(deltaStr, 10);
        if ((which === 'start' || which === 'end') && Number.isFinite(delta)) {
            nudgeRangeBoundary(which, delta);
        }
    });

    // 3. 注释目录抽屉交互
    $('#vce-outline-close', stDoc).off('click.quickcssNav').on('click.quickcssNav', (e) => {
        e.preventDefault();
        closeOutlineDrawer();
    });

    $('#vce-outline-filter', stDoc).off('input.quickcssNav').on('input.quickcssNav', () => {
        renderOutlineDrawer();
    });

    $panel.off('click.quickcssNavItem', '.vce-outline-item').on('click.quickcssNavItem', '.vce-outline-item', function (e) {
        e.preventDefault();
        const line = parseInt($(this).attr('data-jump-line') || '0', 10);
        closeOutlineDrawer();
        if (editorState.codeEditorInstance && Number.isFinite(line)) {
            jumpToLineSmoothly(editorState.codeEditorInstance, line, true);
        }
    });

    // 纯文本放大窗口触控隔离
    $(`#${PLAIN_EDITOR_BOX_ID}`, stDoc).off('touchmove.quickcssNav').on('touchmove.quickcssNav', (e) => {
        e.stopPropagation();
    });
}
