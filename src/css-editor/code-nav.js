import { getCustomCssTextarea, getJq, getStDoc, getStWin, notify } from '../shared/env.js';
import { escapeHtml } from '../shared/utils.js';
import { PANEL_ID, PLAIN_EDITOR_BOX_ID } from './constants.js';
import { editorState, isCompactMobileViewport } from './state.js';

const LONG_DATA_MIN_LINE_LEN = 180;
const DATA_URI_REGEX = /data:[a-zA-Z0-9/+.-]+(?:;[a-zA-Z0-9=:+-]+)*,[A-Za-z0-9+/=%\s]{110,}/g;

function cleanCommentBannerText(rawComment) {
    const inner = String(rawComment || '')
        .replace(/^\/\*+/, '')
        .replace(/\*+\/$/, '')
        .trim();
    if (!inner) return '';

    // 识别美化工具箱 CSS 模板注入标记
    const tplMatch = inner.match(/\[ST-betterCSS Template\]\s*(.+?)(?:\s*\[[^\]]+\])?\s*={0,}/i)
        || inner.match(/^={2,}\s*(?:Template|模板)[:：]?\s*(.+?)\s*={2,}$/i);
    if (tplMatch && tplMatch[1]) {
        const title = tplMatch[1].trim();
        if (/end|结束/i.test(title)) return '';
        return `🧩 ${title}`;
    }

    // 排除被注释掉的普通 CSS 代码段（含大括号或连续分号声明）
    if (/[{}]/.test(inner)) return '';
    if (/;\s*[a-zA-Z_-]+\s*:/.test(inner) || /^[a-zA-Z_-]+\s*:\s*[^;]+;\s*$/.test(inner)) return '';
    if (inner.includes('\n') && inner.split('\n').length > 3) return '';

    const singleLine = inner.replace(/\s+/g, ' ').trim();
    // 带明显分隔符的章节注释：/* === 气泡 === */ / /* --- 顶栏 --- */ / /* 【字体】 */
    const hasBannerDecor = /^[=\-*#~★☆◆◇▶▸【\[「『]|([=\-*#~]{2,})/.test(singleLine);
    const stripped = singleLine
        .replace(/^[=\-*#~/\s]+/, '')
        .replace(/[=\-*#~/\s]+$/, '')
        .trim();

    if (!stripped || stripped.length > 52) return '';
    if (/^(end|结束|endregion)\b/i.test(stripped)) return '';
    if (hasBannerDecor || stripped.length <= 28) {
        return stripped;
    }
    return '';
}

export function parseCssStructure(cssText) {
    const text = String(cssText || '');
    const len = text.length;
    const sections = [];
    const blocks = [];
    const items = [];

    let line = 0;
    let ch = 0;
    let lastTopEndIdx = 0;
    let lastTopEndLine = 0;
    let lastTopEndCh = 0;
    let currentSection = '';

    const openStack = [];

    const advanceChar = (idx) => {
        if (text[idx] === '\n') {
            line++;
            ch = 0;
        } else {
            ch++;
        }
    };

    let i = 0;
    while (i < len) {
        const c = text[i];
        const next = text[i + 1];

        // 跳过字符串
        if (c === '"' || c === "'") {
            const quote = c;
            advanceChar(i);
            i++;
            while (i < len) {
                if (text[i] === '\\') {
                    advanceChar(i);
                    i++;
                    if (i < len) {
                        advanceChar(i);
                        i++;
                    }
                    continue;
                }
                const cur = text[i];
                advanceChar(i);
                i++;
                if (cur === quote || cur === '\n') break;
            }
            continue;
        }

        // 处理注释并提取章节标题
        if (c === '/' && next === '*') {
            const cStartIdx = i;
            const cStartLine = line;
            const cStartCh = ch;
            advanceChar(i);
            i++;
            advanceChar(i);
            i++;
            while (i < len && !(text[i] === '*' && text[i + 1] === '/')) {
                advanceChar(i);
                i++;
            }
            if (i < len) {
                advanceChar(i);
                i++;
                advanceChar(i);
                i++;
            }
            const rawComment = text.slice(cStartIdx, i);
            if (openStack.length === 0) {
                const banner = cleanCommentBannerText(rawComment);
                if (banner) {
                    currentSection = banner;
                    const secObj = {
                        kind: 'section',
                        title: banner,
                        line: cStartLine,
                        ch: cStartCh,
                        endLine: line,
                    };
                    sections.push(secObj);
                    items.push(secObj);
                }
                lastTopEndIdx = i;
                lastTopEndLine = line;
                lastTopEndCh = ch;
            }
            continue;
        }

        if (c === '{') {
            const braceLine = line;
            const braceCh = ch;
            const depth = openStack.length;

            // 回溯提取选择器文本
            const rawHeaderSlice = text.slice(lastTopEndIdx, i);
            const cleanedSelector = rawHeaderSlice
                .replace(/\/\*[\s\S]*?\*\//g, ' ')
                .replace(/\s+/g, ' ')
                .trim();

            // 计算选择器起始行号（跳过前置空行）
            let selStartLine = lastTopEndLine;
            let scanIdx = lastTopEndIdx;
            while (scanIdx < i) {
                const sc = text[scanIdx];
                if (sc === ' ' || sc === '\t' || sc === '\r') {
                    scanIdx++;
                } else if (sc === '\n') {
                    selStartLine++;
                    scanIdx++;
                } else if (sc === '/' && text[scanIdx + 1] === '*') {
                    const closeIdx = text.indexOf('*/', scanIdx + 2);
                    if (closeIdx === -1 || closeIdx >= i) break;
                    const chunk = text.slice(scanIdx, closeIdx + 2);
                    const nlCount = (chunk.match(/\n/g) || []).length;
                    selStartLine += nlCount;
                    scanIdx = closeIdx + 2;
                } else {
                    break;
                }
            }

            const parentEntry = depth > 0 ? openStack[depth - 1] : null;
            const entry = {
                kind: cleanedSelector.startsWith('@') ? 'at-rule' : 'rule',
                selector: cleanedSelector || '(未命名块)',
                section: currentSection,
                parentSelector: parentEntry ? parentEntry.selector : '',
                depth,
                startLine: Math.min(selStartLine, braceLine),
                braceLine,
                braceCh,
                endLine: braceLine,
                endCh: braceCh + 1,
                blockIndex: blocks.length,
            };

            blocks.push(entry);
            if (depth <= 1) {
                items.push(entry);
            }
            openStack.push(entry);

            advanceChar(i);
            i++;
            lastTopEndIdx = i;
            lastTopEndLine = line;
            lastTopEndCh = ch;
            continue;
        }

        if (c === '}') {
            const endLine = line;
            const endCh = ch;
            if (openStack.length > 0) {
                const closed = openStack.pop();
                closed.endLine = endLine;
                closed.endCh = endCh;
            }
            advanceChar(i);
            i++;
            lastTopEndIdx = i;
            lastTopEndLine = line;
            lastTopEndCh = ch;
            continue;
        }

        // 顶层独立分号语句（如 @import ...;）推进选择器起点
        if (c === ';' && openStack.length === 0) {
            advanceChar(i);
            i++;
            lastTopEndIdx = i;
            lastTopEndLine = line;
            lastTopEndCh = ch;
            continue;
        }

        advanceChar(i);
        i++;
    }

    // 闭合未完成的大括号兜底
    while (openStack.length > 0) {
        const unclosed = openStack.pop();
        unclosed.endLine = Math.max(unclosed.braceLine, line);
        unclosed.endCh = ch;
    }

    return { sections, blocks, items, lineCount: line + 1 };
}

export function getParsedCssStructure(cm) {
    if (!cm) return { sections: [], blocks: [], items: [], lineCount: 0 };
    const doc = cm.getDoc();
    const gen = typeof doc.changeGeneration === 'function' ? doc.changeGeneration() : -1;
    if (editorState.parsedStructureCache && gen !== -1 && editorState.parsedStructureGen === gen) {
        return editorState.parsedStructureCache;
    }
    const parsed = parseCssStructure(cm.getValue());
    editorState.parsedStructureCache = parsed;
    editorState.parsedStructureGen = gen;
    return parsed;
}

export function findEnclosingContextForLine(structure, targetLine) {
    if (!structure) return { section: '', block: null, outerBlock: null };
    let nearestSection = '';
    for (let i = 0; i < structure.sections.length; i++) {
        if (structure.sections[i].line <= targetLine) {
            nearestSection = structure.sections[i].title;
        } else {
            break;
        }
    }

    let bestBlock = null;
    let outerBlock = null;
    for (let i = 0; i < structure.blocks.length; i++) {
        const b = structure.blocks[i];
        if (targetLine >= b.startLine && targetLine <= b.endLine) {
            if (b.depth === 0) outerBlock = b;
            if (!bestBlock || b.depth >= bestBlock.depth) {
                bestBlock = b;
            }
        }
    }

    return {
        section: (bestBlock && bestBlock.section) || nearestSection,
        block: bestBlock,
        outerBlock: outerBlock || bestBlock,
    };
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

export function refreshLongDataFolds(cm) {
    if (!cm) return;
    const stDoc = getStDoc();
    clearLongDataFolds();
    if (editorState.appSettings.autoFoldLongData === false) return;

    const doc = cm.getDoc();
    const total = cm.lineCount();
    const toFold = [];

    for (let lineNo = 0; lineNo < total; lineNo++) {
        const text = cm.getLine(lineNo);
        if (!text || text.length < LONG_DATA_MIN_LINE_LEN) continue;
        if (!text.includes('data:')) continue;

        DATA_URI_REGEX.lastIndex = 0;
        let match;
        while ((match = DATA_URI_REGEX.exec(text)) !== null) {
            const fullStr = match[0];
            if (fullStr.length < 140) continue;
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

    if (toFold.length === 0) return;

    cm.operation(() => {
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
    });
}

// ==================== 代码块 { ... } 折叠 / 全折 / 全展 ====================
function pruneClearedFoldMarks() {
    if (!(editorState.foldedBlockMarks instanceof Map)) {
        editorState.foldedBlockMarks = new Map();
        return;
    }
    for (const [key, mark] of editorState.foldedBlockMarks.entries()) {
        if (!mark || typeof mark.find !== 'function' || !mark.find()) {
            editorState.foldedBlockMarks.delete(key);
        }
    }
}

export function clearAllBlockFolds(cm) {
    if (!(editorState.foldedBlockMarks instanceof Map)) {
        editorState.foldedBlockMarks = new Map();
        return;
    }
    const run = () => {
        for (const mark of editorState.foldedBlockMarks.values()) {
            try { mark.clear(); } catch (e) {}
        }
        editorState.foldedBlockMarks.clear();
        editorState.areAllBlocksFolded = false;
    };
    if (cm) cm.operation(run);
    else run();
    syncFoldButtonsUi();
}

function foldSingleBlockEntry(cm, block) {
    if (!cm || !block || block.endLine <= block.braceLine) return false;
    pruneClearedFoldMarks();
    if (editorState.foldedBlockMarks.has(block.braceLine)) return false;

    const stDoc = getStDoc();
    const doc = cm.getDoc();
    const hiddenLines = block.endLine - block.braceLine;
    const pill = stDoc.createElement('span');
    pill.className = 'vce-fold-pill';
    pill.textContent = `⋯ 已折 ${hiddenLines} 行`;
    pill.title = '点击展开此代码块';

    const fromPos = { line: block.braceLine, ch: block.braceCh + 1 };
    const toPos = { line: block.endLine, ch: block.endCh };
    const marker = doc.markText(fromPos, toPos, {
        replacedWith: pill,
        clearOnEnter: false,
    });

    const braceLineKey = block.braceLine;
    pill.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        try { marker.clear(); } catch (err) {}
        editorState.foldedBlockMarks.delete(braceLineKey);
        editorState.areAllBlocksFolded = false;
        syncFoldButtonsUi();
        updateStickyContextBar(cm, 'cursor');
    });

    editorState.foldedBlockMarks.set(braceLineKey, marker);
    return true;
}

export function unfoldContainingLine(cm, targetLine) {
    if (!cm) return;
    pruneClearedFoldMarks();
    if (editorState.foldedBlockMarks.size === 0) return;
    for (const [key, mark] of editorState.foldedBlockMarks.entries()) {
        const range = mark.find();
        if (range && targetLine >= range.from.line && targetLine <= range.to.line) {
            try { mark.clear(); } catch (e) {}
            editorState.foldedBlockMarks.delete(key);
        }
    }
    editorState.areAllBlocksFolded = false;
    syncFoldButtonsUi();
}

export function toggleFoldAtLine(cm, lineNo) {
    if (!cm) return false;
    pruneClearedFoldMarks();

    // 若该行已有折叠标记，直接展开
    for (const [key, mark] of editorState.foldedBlockMarks.entries()) {
        const range = mark.find();
        if (range && (range.from.line === lineNo || key === lineNo)) {
            try { mark.clear(); } catch (e) {}
            editorState.foldedBlockMarks.delete(key);
            editorState.areAllBlocksFolded = false;
            syncFoldButtonsUi();
            updateStickyContextBar(cm, 'cursor');
            return true;
        }
    }

    const structure = getParsedCssStructure(cm);
    // 优先找起始行或大括号行匹配的块，其次找包含当前行的最内层块
    let targetBlock = structure.blocks.find(
        (b) => b.endLine > b.braceLine && (b.braceLine === lineNo || (lineNo >= b.startLine && lineNo <= b.braceLine))
    );
    if (!targetBlock) {
        const ctx = findEnclosingContextForLine(structure, lineNo);
        targetBlock = ctx.block && ctx.block.endLine > ctx.block.braceLine ? ctx.block : null;
    }
    if (!targetBlock) return false;

    // 若目标块已经被外层或自身折叠，则展开它
    if (editorState.foldedBlockMarks.has(targetBlock.braceLine)) {
        const existing = editorState.foldedBlockMarks.get(targetBlock.braceLine);
        try { existing.clear(); } catch (e) {}
        editorState.foldedBlockMarks.delete(targetBlock.braceLine);
        editorState.areAllBlocksFolded = false;
        syncFoldButtonsUi();
        updateStickyContextBar(cm, 'cursor');
        return true;
    }

    const ok = foldSingleBlockEntry(cm, targetBlock);
    if (ok) {
        cm.setCursor({ line: targetBlock.braceLine, ch: targetBlock.braceCh });
        syncFoldButtonsUi();
        updateStickyContextBar(cm, 'cursor');
    }
    return ok;
}

export function toggleFoldCurrentBlock(cm) {
    if (!cm) return;
    const refLine = getReferenceLineForContext(cm, 'cursor');
    const ok = toggleFoldAtLine(cm, refLine);
    if (!ok) {
        notify('info', '当前位置不在可折叠的多行 { ... } 代码块内');
    }
}

export function toggleFoldAllBlocks(cm) {
    if (!cm) return;
    pruneClearedFoldMarks();

    if (editorState.areAllBlocksFolded || editorState.foldedBlockMarks.size > 0) {
        clearAllBlockFolds(cm);
        notify('info', '已展开全部代码块');
        return;
    }

    const structure = getParsedCssStructure(cm);
    const topBlocks = structure.blocks.filter((b) => b.depth === 0 && b.endLine > b.braceLine);
    if (topBlocks.length === 0) {
        notify('info', '当前 CSS 中没有可折叠的多行规则块');
        return;
    }

    let foldedCount = 0;
    cm.operation(() => {
        topBlocks.forEach((b) => {
            if (foldSingleBlockEntry(cm, b)) foldedCount++;
        });
    });

    editorState.areAllBlocksFolded = foldedCount > 0;
    syncFoldButtonsUi();
    if (foldedCount > 0) {
        cm.scrollTo(null, 0);
        notify('success', `已收起 ${foldedCount} 个规则块，点击任意胶囊或「全展」即可展开`);
    }
}

function syncFoldButtonsUi() {
    const stDoc = getStDoc();
    const foldAllBtn = stDoc.getElementById('code-btn-fold-all');
    if (foldAllBtn) {
        pruneClearedFoldMarks();
        const hasFolds = editorState.foldedBlockMarks.size > 0;
        foldAllBtn.classList.toggle('active', hasFolds);
        foldAllBtn.title = hasFolds ? '展开全部已折叠代码块' : '一键收起全部规则块（方便手机快速浏览定位）';
        const icon = foldAllBtn.querySelector('i');
        if (icon) {
            icon.className = hasFolds ? 'fa-solid fa-up-right-and-down-left-from-center' : 'fa-solid fa-compress';
        }
    }
}

// ==================== 当前行高亮 + 配对 { } 高亮 + 吸顶位置条 ====================
export function updateActiveLineAndBraces(cm) {
    if (!cm) return;
    const doc = cm.getDoc();

    if (editorState.activeLineHandle) {
        try { cm.removeLineClass(editorState.activeLineHandle, 'wrap', 'vce-cm-active-line'); } catch (e) {}
        try { cm.removeLineClass(editorState.activeLineHandle, 'gutter', 'vce-cm-active-gutter'); } catch (e) {}
        editorState.activeLineHandle = null;
    }

    if (Array.isArray(editorState.bracePairMarks) && editorState.bracePairMarks.length > 0) {
        editorState.bracePairMarks.forEach((m) => {
            try { m.clear(); } catch (e) {}
        });
        editorState.bracePairMarks = [];
    }

    if (cm.somethingSelected() || editorState.isPointerSelecting) return;

    const cur = doc.getCursor();
    const handle = cm.getLineHandle(cur.line);
    if (handle) {
        cm.addLineClass(handle, 'wrap', 'vce-cm-active-line');
        cm.addLineClass(handle, 'gutter', 'vce-cm-active-gutter');
        editorState.activeLineHandle = handle;
    }

    const structure = getParsedCssStructure(cm);
    const ctx = findEnclosingContextForLine(structure, cur.line);
    if (ctx.block) {
        const b = ctx.block;
        cm.operation(() => {
            const m1 = doc.markText(
                { line: b.braceLine, ch: b.braceCh },
                { line: b.braceLine, ch: b.braceCh + 1 },
                { className: 'cm-matching-brace-focus' }
            );
            const m2 = doc.markText(
                { line: b.endLine, ch: b.endCh },
                { line: b.endLine, ch: b.endCh + 1 },
                { className: 'cm-matching-brace-focus' }
            );
            editorState.bracePairMarks.push(m1, m2);
        });
    }
}

function getReferenceLineForContext(cm, mode = 'cursor') {
    if (!cm) return 0;
    if (mode === 'scroll' && !cm.hasFocus()) {
        const info = cm.getScrollInfo();
        if (info.top <= 6) return 0;
        const probeY = info.top + Math.min(48, Math.round(info.clientHeight * 0.16));
        return Math.max(0, Math.min(cm.lineCount() - 1, cm.lineAtHeight(probeY, 'local')));
    }
    return cm.getCursor().line;
}

export function updateStickyContextBar(cm, mode = 'cursor') {
    const stDoc = getStDoc();
    const textEl = stDoc.getElementById('vce-context-text');
    const foldCurBtn = stDoc.getElementById('vce-btn-fold-current');
    const editBlkBtn = stDoc.getElementById('vce-btn-edit-block');
    if (!cm || !textEl) return;

    const refLine = getReferenceLineForContext(cm, mode);
    const structure = getParsedCssStructure(cm);
    const ctx = findEnclosingContextForLine(structure, refLine);

    const lineTag = `L${refLine + 1}`;
    const parts = [];
    if (ctx.section) {
        parts.push(ctx.section);
    }
    if (ctx.block) {
        if (ctx.block.parentSelector && ctx.block.parentSelector !== ctx.block.selector) {
            parts.push(ctx.block.parentSelector);
        }
        parts.push(ctx.block.selector);
    }

    if (parts.length > 0) {
        textEl.innerHTML = `<span class="vce-ctx-line">${lineTag}</span><span class="vce-ctx-crumb">${escapeHtml(parts.join(' ▸ '))}</span>`;
        textEl.title = `${lineTag} · ${parts.join(' ▸ ')}（点击定位到该块开头）`;
    } else {
        textEl.innerHTML = `<span class="vce-ctx-line">${lineTag}</span><span class="vce-ctx-muted">顶层空白 / 注释区</span>`;
        textEl.title = `${lineTag} · 当前不在选择器规则块内`;
    }

    textEl.dataset.jumpLine = ctx.block ? String(ctx.block.startLine) : String(refLine);
    textEl.dataset.blockIndex = ctx.block ? String(ctx.block.blockIndex) : '';

    if (foldCurBtn) {
        pruneClearedFoldMarks();
        const canFold = Boolean(ctx.block && ctx.block.endLine > ctx.block.braceLine);
        const isFolded = Boolean(ctx.block && editorState.foldedBlockMarks.has(ctx.block.braceLine));
        foldCurBtn.disabled = !canFold;
        foldCurBtn.textContent = isFolded ? '展开块' : '折叠块';
    }

    if (editBlkBtn) {
        const targetBlk = ctx.outerBlock || ctx.block;
        editBlkBtn.disabled = !targetBlk;
        editBlkBtn.dataset.blockIndex = targetBlk ? String(targetBlk.blockIndex) : '';
    }
}

export function scheduleContextBarUpdate(cm, mode = 'scroll') {
    if (editorState.contextBarTimer) return;
    editorState.contextBarTimer = setTimeout(() => {
        editorState.contextBarTimer = null;
        if (editorState.codeEditorInstance) {
            updateStickyContextBar(cm || editorState.codeEditorInstance, mode);
        }
    }, 55);
}

export function jumpToLineSmoothly(cm, targetLine, flash = true) {
    if (!cm) return;
    const stWin = getStWin();
    const clampedLine = Math.max(0, Math.min(targetLine, cm.lineCount() - 1));
    unfoldContainingLine(cm, clampedLine);
    cm.setCursor({ line: clampedLine, ch: 0 });
    const coords = cm.charCoords({ line: clampedLine, ch: 0 }, 'local');
    const info = cm.getScrollInfo();
    const offset = Math.min(48, Math.round(info.clientHeight * 0.18));
    cm.scrollTo(null, Math.max(0, coords.top - offset));

    if (!isCompactMobileViewport() && (stWin.innerWidth || window.innerWidth) >= 768) {
        cm.focus();
    }

    updateActiveLineAndBraces(cm);
    updateStickyContextBar(cm, 'cursor');

    if (flash) {
        cm.addLineClass(clampedLine, 'background', 'cm-flash-highlight');
        setTimeout(() => {
            try { cm.removeLineClass(clampedLine, 'background', 'cm-flash-highlight'); } catch (e) {}
        }, 1400);
    }
}

// ==================== 目录 / 区块导航抽屉 ====================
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
    const filterType = editorState.outlineFilterType || 'all';
    const structure = getParsedCssStructure(cm);
    const curLine = getReferenceLineForContext(cm, 'cursor');
    const activeCtx = findEnclosingContextForLine(structure, curLine);
    const activeBlockIdx = activeCtx.block ? activeCtx.block.blockIndex : -1;

    const filtered = structure.items.filter((it) => {
        if (filterType === 'sections' && it.kind !== 'section') return false;
        if (filterType === 'rules' && it.kind === 'section') return false;
        if (!q) return true;
        const label = it.kind === 'section' ? it.title : `${it.selector} ${it.section || ''}`;
        return label.toLowerCase().includes(q);
    });

    if (countEl) {
        countEl.textContent = `${filtered.length} 项`;
    }

    if (filtered.length === 0) {
        listEl.innerHTML = `<div class="vce-outline-empty">未找到匹配的章节或选择器</div>`;
        return;
    }

    let html = '';
    filtered.forEach((it) => {
        if (it.kind === 'section') {
            html += `
                <div class="vce-outline-item is-section" data-jump-line="${it.line}">
                    <span class="vce-outline-ln">#${it.line + 1}</span>
                    <span class="vce-outline-section-tag">章节</span>
                    <span class="vce-outline-title">${escapeHtml(it.title)}</span>
                </div>
            `;
        } else {
            const isCur = it.blockIndex === activeBlockIdx;
            const indentCls = it.depth > 0 ? 'is-nested' : '';
            const kindBadge = it.kind === 'at-rule' ? '<span class="vce-outline-at-tag">@</span>' : '';
            const lineSpan = it.endLine > it.startLine ? `${it.startLine + 1}–${it.endLine + 1}` : `${it.startLine + 1}`;
            html += `
                <div class="vce-outline-item is-rule ${indentCls} ${isCur ? 'is-current' : ''}" data-jump-line="${it.startLine}">
                    <span class="vce-outline-ln">#${lineSpan}</span>
                    ${kindBadge}
                    <span class="vce-outline-title">${escapeHtml(it.selector)}</span>
                    <button type="button" class="vce-outline-edit-btn" data-edit-block="${it.blockIndex}" title="单独抽出此代码块编辑">单块改</button>
                </div>
            `;
        }
    });

    listEl.innerHTML = html;

    // 自动把当前所在块滚入目录可视区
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

// ==================== 单块抽离专注编辑卡片 ====================
export function openSingleBlockEditor(explicitBlockIndex = null) {
    const stDoc = getStDoc();
    const cm = editorState.codeEditorInstance;
    if (!cm) return;

    const structure = getParsedCssStructure(cm);
    let targetBlock = null;

    if (explicitBlockIndex !== null && explicitBlockIndex !== undefined && explicitBlockIndex !== '') {
        const idx = Number(explicitBlockIndex);
        if (Number.isFinite(idx) && structure.blocks[idx]) {
            targetBlock = structure.blocks[idx];
        }
    }

    if (!targetBlock) {
        const refLine = getReferenceLineForContext(cm, 'cursor');
        const ctx = findEnclosingContextForLine(structure, refLine);
        targetBlock = ctx.block || ctx.outerBlock;
    }

    if (!targetBlock) {
        notify('info', '请先将光标点在某个 { ... } 选择器块内，或打开「目录」点选一块进行单块编辑');
        return;
    }

    closeOutlineDrawer();

    const startLine = targetBlock.startLine;
    const endLine = targetBlock.endLine;
    const endLineText = cm.getLine(endLine) || '';
    const fromPos = { line: startLine, ch: 0 };
    const toPos = { line: endLine, ch: endLineText.length };
    const snippet = cm.getRange(fromPos, toPos);

    editorState.activeBlockEditRange = {
        from: { ...fromPos },
        to: { ...toPos },
        selector: targetBlock.selector,
        initialSnippet: snippet,
    };

    const modal = stDoc.getElementById('vce-block-editor-modal');
    const titleEl = stDoc.getElementById('vce-block-editor-title');
    const rangeEl = stDoc.getElementById('vce-block-editor-range');
    const ta = stDoc.getElementById('vce-block-editor-textarea');
    if (!modal || !ta) return;

    if (titleEl) titleEl.textContent = targetBlock.selector;
    if (rangeEl) rangeEl.textContent = `第 ${startLine + 1}–${endLine + 1} 行`;
    ta.value = snippet;
    modal.classList.add('open');
    ta.scrollTop = 0;
}

function applySingleBlockEditToCm(closeAfter = false) {
    const stDoc = getStDoc();
    const cm = editorState.codeEditorInstance;
    const ta = stDoc.getElementById('vce-block-editor-textarea');
    const rangeInfo = editorState.activeBlockEditRange;
    if (!cm || !ta || !rangeInfo) return;

    const newText = String(ta.value || '');
    const currentRangeText = cm.getRange(rangeInfo.from, rangeInfo.to);

    if (newText !== currentRangeText) {
        // 先展开该区间内可能存在的折叠标记，确保精准替换
        unfoldContainingLine(cm, rangeInfo.from.line);
        cm.replaceRange(newText, rangeInfo.from, rangeInfo.to);

        const newLines = newText.split('\n');
        const nextEndLine = rangeInfo.from.line + newLines.length - 1;
        const nextEndCh = newLines[newLines.length - 1].length;
        rangeInfo.to = { line: nextEndLine, ch: nextEndCh };

        const rangeEl = stDoc.getElementById('vce-block-editor-range');
        if (rangeEl) {
            rangeEl.textContent = `第 ${rangeInfo.from.line + 1}–${nextEndLine + 1} 行`;
        }

        const fullVal = cm.getValue();
        const $native = getCustomCssTextarea();
        if ($native.length) {
            editorState.lastSyncedCss = fullVal;
            $native.val(fullVal).trigger('input');
        }
        editorState.lastEditTime = Date.now();
        refreshLongDataFolds(cm);
    }

    if (closeAfter) {
        const targetJumpLine = rangeInfo.from.line;
        closeSingleBlockEditor();
        jumpToLineSmoothly(cm, targetJumpLine, true);
        notify('success', '已回写该代码块并实时生效');
    } else {
        notify('info', '已实时预览当前块修改');
    }
}

export function toggleCommentInBlockEditor() {
    const stDoc = getStDoc();
    const ta = stDoc.getElementById('vce-block-editor-textarea');
    if (!ta) return;
    const raw = String(ta.value || '');
    const trimmed = raw.trim();
    if (!trimmed) return;

    if (trimmed.startsWith('/*') && trimmed.endsWith('*/')) {
        const uncommented = trimmed
            .replace(/^\/\*\s?/, '')
            .replace(/\s?\*\/$/, '');
        ta.value = uncommented;
        notify('info', '已取消整块注释（点「实时预览」或「完成回写」生效）');
    } else {
        // 若块内部已有 /* */，做安全转义标记以便后续可逆或避免提前截断注释
        const hasInnerClose = trimmed.includes('*/');
        if (hasInnerClose) {
            const lines = raw.split('\n').map((l) => {
                const t = l.trim();
                if (!t || (t.startsWith('/*') && t.endsWith('*/'))) return l;
                return `/* ${l} */`;
            });
            ta.value = lines.join('\n');
        } else {
            ta.value = `/*\n${raw}\n*/`;
        }
        notify('info', '已整块注释（点「实时预览」或「完成回写」生效）');
    }
}

export function closeSingleBlockEditor() {
    const stDoc = getStDoc();
    const modal = stDoc.getElementById('vce-block-editor-modal');
    if (modal) modal.classList.remove('open');
    editorState.activeBlockEditRange = null;
}

// ==================== 绑定导航 / 折叠 / 单块编辑事件 ====================
export function bindCodeNavEvents() {
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return;

    const $panel = $(`#${PANEL_ID}`, stDoc);

    // 1. 工具栏：目录按钮 & 全折/全展按钮
    $('#code-btn-outline', stDoc).off('click.quickcssNav').on('click.quickcssNav', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleOutlineDrawer();
    });

    $('#code-btn-fold-all', stDoc).off('click.quickcssNav').on('click.quickcssNav', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleFoldAllBlocks(editorState.codeEditorInstance);
    });

    // 2. 吸顶位置条：点击文字跳到当前块首，右侧「折叠块」「单块改」
    $('#vce-context-text', stDoc).off('click.quickcssNav').on('click.quickcssNav', function () {
        const cm = editorState.codeEditorInstance;
        if (!cm) return;
        const jumpLine = parseInt($(this).attr('data-jump-line') || '0', 10);
        if (Number.isFinite(jumpLine)) {
            jumpToLineSmoothly(cm, jumpLine, true);
        }
    });

    $('#vce-btn-fold-current', stDoc).off('click.quickcssNav').on('click.quickcssNav', (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleFoldCurrentBlock(editorState.codeEditorInstance);
    });

    $('#vce-btn-edit-block', stDoc).off('click.quickcssNav').on('click.quickcssNav', function (e) {
        e.preventDefault();
        e.stopPropagation();
        const blkIdx = $(this).attr('data-block-index');
        openSingleBlockEditor(blkIdx !== '' ? blkIdx : null);
    });

    // 3. 目录抽屉内部交互
    $('#vce-outline-close', stDoc).off('click.quickcssNav').on('click.quickcssNav', (e) => {
        e.preventDefault();
        closeOutlineDrawer();
    });

    $('#vce-outline-filter', stDoc).off('input.quickcssNav').on('input.quickcssNav', () => {
        renderOutlineDrawer();
    });

    $panel.off('click.quickcssNavFilter', '.vce-outline-chip').on('click.quickcssNavFilter', '.vce-outline-chip', function (e) {
        e.preventDefault();
        const type = $(this).attr('data-filter') || 'all';
        editorState.outlineFilterType = type;
        $('.vce-outline-chip', stDoc).removeClass('active');
        $(this).addClass('active');
        renderOutlineDrawer();
    });

    $panel.off('click.quickcssNavItem', '.vce-outline-item').on('click.quickcssNavItem', '.vce-outline-item', function (e) {
        const $editBtn = $(e.target).closest('.vce-outline-edit-btn');
        if ($editBtn.length) {
            e.preventDefault();
            e.stopPropagation();
            const blkIdx = $editBtn.attr('data-edit-block');
            openSingleBlockEditor(blkIdx);
            return;
        }
        const line = parseInt($(this).attr('data-jump-line') || '0', 10);
        closeOutlineDrawer();
        if (editorState.codeEditorInstance && Number.isFinite(line)) {
            jumpToLineSmoothly(editorState.codeEditorInstance, line, true);
        }
    });

    // 4. 单块专注编辑卡片交互
    $('#vce-block-btn-cancel, #vce-block-btn-close', stDoc).off('click.quickcssNav').on('click.quickcssNav', (e) => {
        e.preventDefault();
        closeSingleBlockEditor();
    });

    $('#vce-block-btn-preview', stDoc).off('click.quickcssNav').on('click.quickcssNav', (e) => {
        e.preventDefault();
        applySingleBlockEditToCm(false);
    });

    $('#vce-block-btn-apply', stDoc).off('click.quickcssNav').on('click.quickcssNav', (e) => {
        e.preventDefault();
        applySingleBlockEditToCm(true);
    });

    $('#vce-block-btn-comment', stDoc).off('click.quickcssNav').on('click.quickcssNav', (e) => {
        e.preventDefault();
        toggleCommentInBlockEditor();
    });

    $panel.off('click.quickcssBlockSym', '.vce-block-sym-btn').on('click.quickcssBlockSym', '.vce-block-sym-btn', function (e) {
        e.preventDefault();
        const ta = stDoc.getElementById('vce-block-editor-textarea');
        if (!ta) return;
        const insertStr = $(this).attr('data-insert') || '';
        const offset = parseInt($(this).attr('data-offset') || '0', 10);
        const start = ta.selectionStart || 0;
        const end = ta.selectionEnd || 0;
        const val = ta.value;
        ta.value = val.slice(0, start) + insertStr + val.slice(end);
        const nextPos = Math.max(0, start + insertStr.length + offset);
        ta.focus();
        ta.setSelectionRange(nextPos, nextPos);
    });

    // 纯文本放大窗口打开前同步保持字号一致
    $(`#${PLAIN_EDITOR_BOX_ID}`, stDoc).on('touchmove', (e) => {
        e.stopPropagation();
    });
}
