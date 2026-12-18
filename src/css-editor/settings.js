import { getJq, getStDoc, notify } from '../shared/env.js';
import { DEFAULT_SETTINGS } from './constants.js';
import { editorState } from './state.js';
import { applySizes, saveMemoData, saveSettings } from './storage.js';
import { renderMemo } from './memo.js';

export function renderSymbolsBar() {
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return;
    const bar = $('#code-symbols-bar', stDoc);
    bar.empty();
    let moreItemsHtml = '';

    editorState.appSettings.symbols.forEach((sym) => {
        if (sym.loc === 'main') {
            bar.append($(`<button class="sym-btn" data-sym="${sym.insert.replace(/"/g, '&quot;')}">${sym.display}</button>`));
        } else {
            moreItemsHtml += `<div class="vce-search-item sym-drop-item" data-sym="${sym.insert.replace(/"/g, '&quot;')}" style="padding:10px 0; text-align:center;">${sym.display}</div>`;
        }
    });

    bar.append($(`
        <div style="position:relative; flex-shrink: 0;">
            <button class="sym-btn" id="sym-more-btn" style="padding: 4px 11px;"><i class="fa-solid fa-ellipsis-vertical"></i></button>
            <div id="sym-more-dropdown" class="vce-search-dropdown" style="width:60px; right:0; left:auto; bottom:100%; margin-bottom:5px; top:auto; text-align:center;">
                ${moreItemsHtml}
            </div>
        </div>
    `));
}

export function renderSettingsSymbols() {
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return;
    const container = $('#settings-symbols-list', stDoc);
    container.empty();
    editorState.appSettings.symbols.forEach((sym, idx) => {
        container.append($(`
            <div class="sym-edit-row" data-idx="${idx}">
                <div class="sym-edit-display">${sym.display}</div>
                <div class="sym-edit-actions">
                    <button class="sym-action-btn ${sym.loc === 'main' ? 'active' : ''}" data-action="main" title="显示在主栏"><i class="fa-solid fa-eye"></i></button>
                    <button class="sym-action-btn ${sym.loc === 'more' ? 'active' : ''}" data-action="more" title="收纳于更多"><i class="fa-solid fa-eye-slash"></i></button>
                    <div class="sym-divider"></div>
                    <button class="sym-action-btn" data-action="up" title="上移"><i class="fa-solid fa-arrow-up"></i></button>
                    <button class="sym-action-btn" data-action="down" title="下移"><i class="fa-solid fa-arrow-down"></i></button>
                </div>
            </div>
        `));
    });
}

export function setupSettingsEvents() {
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return;

    $('#set-font-size', stDoc).val(editorState.appSettings.fontSize);
    $('#set-ui-font-size', stDoc).val(editorState.appSettings.uiFontSize);
    $('#set-icon-size', stDoc).val(editorState.appSettings.iconSize);
    $('#set-sym-size', stDoc).val(editorState.appSettings.symSize);

    $('.settings-block-header', stDoc).off('click.quickcss').on('click.quickcss', function () {
        $(this).toggleClass('collapsed');
        $(this).next('.settings-block-body').slideToggle(200);
    });

    $('#set-font-size', stDoc).off('change.quickcss').on('change.quickcss', function () {
        editorState.appSettings.fontSize = parseInt($(this).val(), 10) || 14;
        saveSettings();
        applySizes();
    });
    $('#set-ui-font-size', stDoc).off('change.quickcss').on('change.quickcss', function () {
        editorState.appSettings.uiFontSize = parseInt($(this).val(), 10) || 14;
        saveSettings();
        applySizes();
    });
    $('#set-icon-size', stDoc).off('change.quickcss').on('change.quickcss', function () {
        editorState.appSettings.iconSize = parseInt($(this).val(), 10) || 14;
        saveSettings();
        applySizes();
    });
    $('#set-sym-size', stDoc).off('change.quickcss').on('change.quickcss', function () {
        editorState.appSettings.symSize = parseInt($(this).val(), 10) || 13;
        saveSettings();
        applySizes();
    });

    $('#settings-symbols-list', stDoc).off('click.quickcss').on('click.quickcss', '.sym-action-btn', function (e) {
        e.stopPropagation();
        const action = $(this).data('action');
        const idx = $(this).closest('.sym-edit-row').data('idx');

        if (action === 'main' || action === 'more') {
            editorState.appSettings.symbols[idx].loc = action;
        } else if (action === 'up' && idx > 0) {
            const temp = editorState.appSettings.symbols[idx];
            editorState.appSettings.symbols[idx] = editorState.appSettings.symbols[idx - 1];
            editorState.appSettings.symbols[idx - 1] = temp;
        } else if (action === 'down' && idx < editorState.appSettings.symbols.length - 1) {
            const temp = editorState.appSettings.symbols[idx];
            editorState.appSettings.symbols[idx] = editorState.appSettings.symbols[idx + 1];
            editorState.appSettings.symbols[idx + 1] = temp;
        }
        saveSettings();
        renderSettingsSymbols();
        renderSymbolsBar();
    });

    $('.ac-edit-btn', stDoc).off('click.quickcss').on('click.quickcss', function () {
        editorState.currentEditingAcType = $(this).data('type');
        const title = $(this).text();
        $('#settings-modal-title', stDoc).text(title);
        $('#settings-modal-content', stDoc).val(editorState.appSettings[editorState.currentEditingAcType]);
        $('#settings-edit-modal', stDoc).css('display', 'block');
        setTimeout(() => {
            const elContent = $('#settings-modal-content', stDoc)[0];
            if (elContent) {
                elContent.style.height = 'auto';
                elContent.style.height = elContent.scrollHeight + 2 + 'px';
            }
        }, 10);
    });

    $('#settings-modal-cancel', stDoc).off('click.quickcss').on('click.quickcss', function () {
        $('#settings-edit-modal', stDoc).hide();
        editorState.currentEditingAcType = null;
    });

    $('#settings-modal-save', stDoc).off('click.quickcss').on('click.quickcss', function () {
        if (editorState.currentEditingAcType) {
            editorState.appSettings[editorState.currentEditingAcType] = $('#settings-modal-content', stDoc).val();
            saveSettings();
        }
        $('#settings-edit-modal', stDoc).hide();
        editorState.currentEditingAcType = null;
    });

    $('#settings-modal-content', stDoc).off('input.quickcss').on('input.quickcss', function () {
        const container = $('#settings-edit-modal', stDoc)[0];
        const st = container.scrollTop;
        const oldHeight = this.offsetHeight;
        this.style.height = 'auto';
        const newHeight = this.scrollHeight + 2;
        this.style.height = newHeight + 'px';
        if (newHeight > oldHeight) {
            container.scrollTop = st + (newHeight - oldHeight);
        } else {
            container.scrollTop = st;
        }
    });

    $('#st-export-btn', stDoc).off('click.quickcss').on('click.quickcss', () => {
        const data = { memoData: editorState.memoData, settings: editorState.appSettings };
        const json = JSON.stringify(data, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = stDoc.createElement('a');
        a.href = url;
        a.download = 'CSS_Editor_Backup.json';
        a.click();
        URL.revokeObjectURL(url);
    });

    $('#st-import-btn', stDoc).off('click.quickcss').on('click.quickcss', () => {
        $('#st-file-input', stDoc).click();
    });

    $('#st-file-input', stDoc).off('change.quickcss').on('change.quickcss', function (e) {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function (evt) {
            try {
                const data = JSON.parse(evt.target.result);
                if (data.memoData) editorState.memoData = data.memoData;
                if (data.settings) {
                    editorState.appSettings = { ...JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), ...data.settings };
                }
                saveMemoData();
                saveSettings();
                renderMemo();
                renderSymbolsBar();
                renderSettingsSymbols();
                $('#set-font-size', stDoc).val(editorState.appSettings.fontSize);
                $('#set-ui-font-size', stDoc).val(editorState.appSettings.uiFontSize);
                $('#set-icon-size', stDoc).val(editorState.appSettings.iconSize);
                $('#set-sym-size', stDoc).val(editorState.appSettings.symSize);
                applySizes();
                notify('success', '配置与笔记导入成功', 'CSS编辑器');
            } catch (err) {
                notify('error', '导入失败，文件格式错误', 'CSS编辑器');
            }
            $('#st-file-input', stDoc).val('');
        };
        reader.readAsText(file);
    });
}
