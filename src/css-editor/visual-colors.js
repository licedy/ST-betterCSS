import { getCustomCssTextarea, getJq, getStDoc, getStWin, notify } from '../shared/env.js';
import { escapeRegExp } from '../shared/utils.js';
import { COLOR_REGEX, CSS_BLOCK_REGEX, PALETTE_CONTAINER_ID } from './constants.js';
import { autoResizeInput, parseColor, toHex, toHsla, toRgba } from './color-utils.js';
import { scheduleBraceCheck, setCodeMirrorValueFast } from './codemirror.js';
import { editorState } from './state.js';

function scheduleDeferredCodeMirrorSync(latestCss) {
    editorState.codeMirrorDirtyFromVisual = true;
    clearTimeout(editorState.visualCmSyncTimer);
    editorState.visualCmSyncTimer = setTimeout(() => {
        editorState.visualCmSyncTimer = null;
        if (!editorState.codeMirrorDirtyFromVisual || !editorState.codeEditorInstance) return;
        const stDoc = getStDoc();
        const $ = getJq();
        // 如果仍在颜色页，等待切回代码页再同步或仅在空闲时静默同步，避免拖动过程阻塞
        const isCodeVisible = $ && $('#page-code', stDoc).hasClass('active');
        if (!isCodeVisible) return;
        editorState.codeMirrorDirtyFromVisual = false;
        if (editorState.codeEditorInstance.getValue() !== latestCss) {
            setCodeMirrorValueFast(editorState.codeEditorInstance, latestCss, { preserveScroll: true });
            editorState.lastSyncedCss = latestCss;
            scheduleBraceCheck(editorState.codeEditorInstance, 400);
        }
    }, 350);
}

export function createColorControl(selector, propKey, color, colorIndex) {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();

    const wrapper = $('<div class="vce-color-wrapper"></div>');
    const pickerId = `vce-pk-${Math.random().toString(36).substr(2, 5)}`;
    const picker = $(`<toolcool-color-picker id="${pickerId}" color="${color}" class="vce-picker"></toolcool-color-picker>`);
    const input = $(`<input type="text" class="vce-color-input" value="${color}">`);
    autoResizeInput(input[0]);

    let currentFmt = 'hex';
    if (color.trim().toLowerCase().startsWith('rgb')) currentFmt = 'rgb';
    else if (color.trim().toLowerCase().startsWith('hsl')) currentFmt = 'hsl';
    const formatBtn = $(`<button class="vce-color-fmt-btn" title="切换格式">${currentFmt.toUpperCase()}</button>`);

    wrapper.append(picker).append(input).append(formatBtn);

    const escapedSelector = escapeRegExp(selector);
    const escapedProp = escapeRegExp(propKey);
    let syncTimer = null;
    let pendingColor = null;

    const commitSync = (newColor) => {
        const $native = getCustomCssTextarea();
        if (!$native.length) return;
        const cssText = String($native.val() || '');
        const blockRegex = new RegExp(`(${escapedSelector}\\s*\\{)([^}]+)(\\})`, 'g');
        const newCss = cssText.replace(blockRegex, (_m, prefix, content, suffix) => {
            const propRegex = new RegExp(`(^|[;\\{\\s])(${escapedProp}\\s*:\\s*)([^;]+)(;?)`, 'gi');
            return (
                prefix +
                content.replace(propRegex, (_m2, pStart, pPrefix, pValue, pSuffix) => {
                    let cur = 0;
                    const localCol = new RegExp(COLOR_REGEX.source, COLOR_REGEX.flags);
                    return `${pStart}${pPrefix}${pValue.replace(localCol, (old) => (cur++ === colorIndex ? newColor : old))}${pSuffix}`;
                }) +
                suffix
            );
        });
        if (newCss !== cssText) {
            editorState.lastEditTime = Date.now();
            editorState.lastSyncedCss = newCss;
            $native.val(newCss);
            $native[0].dispatchEvent(new Event('input', { bubbles: true }));
            scheduleDeferredCodeMirrorSync(newCss);
        }
    };

    const sync = (newColor, immediate = false) => {
        if (immediate) {
            clearTimeout(syncTimer);
            syncTimer = null;
            pendingColor = null;
            commitSync(newColor);
            return;
        }
        pendingColor = newColor;
        if (syncTimer) return;
        syncTimer = setTimeout(() => {
            syncTimer = null;
            if (pendingColor !== null) {
                const c = pendingColor;
                pendingColor = null;
                commitSync(c);
            }
        }, 65);
    };

    let pickerReady = false;
    setTimeout(() => { pickerReady = true; }, 180);

    picker.on('change', (e) => {
        if (!pickerReady) return;
        const detail = e.detail || (e.originalEvent && e.originalEvent.detail);
        if (!detail || !detail.rgba) return;
        const cObj = parseColor(detail.rgba);
        if (!cObj) return;
        let c = detail.rgba;
        if (currentFmt === 'hex') c = toHex(cObj);
        else if (currentFmt === 'rgb') c = toRgba(cObj);
        else if (currentFmt === 'hsl') c = toHsla(cObj);

        if (c !== input.val()) {
            input.val(c);
            autoResizeInput(input[0]);
            sync(c, false);
        }
    });

    input.on('change', () => {
        const c = input.val();
        const el = stDoc.getElementById(pickerId);
        if (el) el.color = c;
        autoResizeInput(input[0]);
        sync(c, true);
    });

    formatBtn.on('click', () => {
        let c = input.val();
        const cObj = parseColor(c);
        if (!cObj) return;

        if (currentFmt === 'hex') {
            currentFmt = 'rgb';
            c = toRgba(cObj);
        } else if (currentFmt === 'rgb') {
            currentFmt = 'hsl';
            c = toHsla(cObj);
        } else {
            currentFmt = 'hex';
            c = toHex(cObj);
        }

        formatBtn.text(currentFmt.toUpperCase());
        input.val(c);
        autoResizeInput(input[0]);
        sync(c, true);
    });

    const EyeDropperCtor = stWin.EyeDropper || window.EyeDropper;
    if (EyeDropperCtor) {
        const dropperBtn = $('<i class="fa-solid fa-eye-dropper vce-eyedropper-btn" title="吸取屏幕颜色"></i>');
        dropperBtn.on('click', async (e) => {
            e.stopPropagation();
            try {
                const eyeDropper = new EyeDropperCtor();
                const result = await eyeDropper.open();
                const c = result.sRGBHex;
                if (c !== input.val()) {
                    input.val(c);
                    const el = stDoc.getElementById(pickerId);
                    if (el) el.color = c;
                    autoResizeInput(input[0]);
                    sync(c, true);
                }
            } catch (err) {
                // 用户取消取色
            }
        });
        wrapper.append(dropperBtn);
    }

    return wrapper;
}

function buildColorCard(block, stDoc, $) {
    const card = $('<div class="vce-card"></div>');
    const cardHeader = $('<div class="vce-card-header"></div>');
    cardHeader.append($('<div class="vce-card-title-text"></div>').attr('title', block.displayTitle).text(block.displayTitle));

    const targetBtn = $(
        '<button class="vce-btn target-btn" title="在页面中定位并高亮此元素" style="width:24px;height:24px;flex-shrink:0;margin-left:8px;"><i class="fa-solid fa-crosshairs" style="font-size:12px !important;"></i></button>'
    );
    targetBtn.on('click', (e) => {
        e.stopPropagation();
        const cleanSelector = block.rawHeader.replace(/\/\*[\s\S]*?\*\//g, '').trim();
        if (!cleanSelector) return notify('warning', '无法解析选择器', 'CSS编辑器');
        let els;
        try {
            els = stDoc.querySelectorAll(cleanSelector);
        } catch (e1) {
            try {
                const stripped = cleanSelector.replace(/:+[\w-()]+/g, '');
                els = stDoc.querySelectorAll(stripped);
            } catch (e2) {
                return notify('warning', '选择器包含无法在页面定位的语法', 'CSS编辑器');
            }
        }
        if (!els || els.length === 0) {
            notify('info', '页面中未找到该元素 (可能是动态生成或已被隐藏)', 'CSS编辑器');
            return;
        }

        if (els[0] && els[0].scrollIntoView) {
            try {
                els[0].scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
            } catch (err) {
                els[0].scrollIntoView();
            }
        }

        els.forEach((el) => {
            el.classList.add('vce-highlight-target');
            setTimeout(() => el.classList.remove('vce-highlight-target'), 3000);
        });
        notify('success', `已定位并高亮 ${els.length} 个元素`, 'CSS编辑器');
    });

    cardHeader.append(targetBtn);
    card.append(cardHeader);

    block.props.forEach((p) => {
        const row = $('<div class="vce-prop-row"></div>');
        row.append($('<div class="vce-prop-name"></div>').text(p.k));
        const regex = new RegExp(COLOR_REGEX.source, COLOR_REGEX.flags);
        let m;
        let idx = 0;
        while ((m = regex.exec(p.v)) !== null) {
            row.append(createColorControl(block.rawHeader.trim(), p.k, m[0], idx++));
        }
        card.append(row);
    });

    return card[0];
}

export function readAndRenderCSS() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return;

    const rawCssText = String(getCustomCssTextarea().val() || '');
    // 解析颜色卡片前临时跳过超长 data: 内联载荷（仅影响扫描副本，绝不改动原 CSS），大幅提速大主题颜色页载入
    const cssText = rawCssText.includes('data:')
        ? rawCssText.replace(/data:[a-zA-Z0-9/+.-]+(?:;[a-zA-Z0-9=:+-]+)*,[^"')\r\n]{110,}/g, '')
        : rawCssText;
    const container = $(`#${PALETTE_CONTAINER_ID}`, stDoc);
    if (!container.length) return;

    const taskId = ++editorState.visualRenderTaskId;
    container.empty();
    CSS_BLOCK_REGEX.lastIndex = 0;

    const blocks = [];
    let match;
    while ((match = CSS_BLOCK_REGEX.exec(cssText)) !== null) {
        const rawHeader = match[1];
        const body = match[2];
        const cleanBody = body.replace(/\/\*[\s\S]*?\*\//g, '');
        let displayTitle = '';
        const commentRegex = /\/\*([\s\S]*?)\*\//g;
        let lastMatch = null;
        let temp;
        while ((temp = commentRegex.exec(rawHeader)) !== null) lastMatch = temp;

        if (lastMatch) {
            let comment = lastMatch[1].replace(/^\/\*+|\*+\/$/g, '').trim();
            comment = comment.replace(/[=\-]/g, '').trim();
            const selector = rawHeader.substring(lastMatch.index + lastMatch[0].length).trim();
            displayTitle = comment ? (selector ? `${comment} | ${selector}` : comment) : selector;
        } else {
            displayTitle = rawHeader.trim().replace(/\s+/g, ' ');
        }

        displayTitle = displayTitle.replace(/[{}]/g, '').trim();
        if (displayTitle.toLowerCase().includes('root')) {
            displayTitle = 'root';
        }

        const props = [];
        cleanBody.split(';').forEach((line) => {
            const colon = line.indexOf(':');
            if (colon !== -1) {
                const k = line.substring(0, colon).trim();
                const v = line.substring(colon + 1).trim();
                COLOR_REGEX.lastIndex = 0;
                if (COLOR_REGEX.test(v)) props.push({ k, v });
            }
        });

        if (props.length > 0) {
            blocks.push({ rawHeader, displayTitle, props });
        }
    }

    const containerEl = container[0];
    const BATCH_SIZE = 14;
    let cursor = 0;
    const raf = stWin.requestAnimationFrame || window.requestAnimationFrame || ((fn) => setTimeout(fn, 16));

    const renderNextBatch = () => {
        if (taskId !== editorState.visualRenderTaskId) return;
        const frag = stDoc.createDocumentFragment();
        const end = Math.min(cursor + BATCH_SIZE, blocks.length);
        for (; cursor < end; cursor++) {
            frag.appendChild(buildColorCard(blocks[cursor], stDoc, $));
        }
        containerEl.appendChild(frag);
        if (cursor < blocks.length) {
            raf(renderNextBatch);
        }
    };

    renderNextBatch();
}
