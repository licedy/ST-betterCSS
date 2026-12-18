import { getJq, getStDoc, getStWin, notify } from '../shared/env.js';
import { addTemplateFromMemo } from '../css-templates/index.js';
import { MEMO_CONTAINER_ID } from './constants.js';
import { editorState } from './state.js';
import { copyText, generateId, saveMemoData } from './storage.js';

export function findMemoNode(id, list = editorState.memoData) {
    for (let i = 0; i < list.length; i++) {
        if (list[i].id === id) return [list, i, list[i]];
        if (list[i].children) {
            const res = findMemoNode(id, list[i].children);
            if (res) return res;
        }
    }
    return null;
}

export function createMemoItemRow(item, groupHint = '') {
    const stDoc = getStDoc();
    const $ = getJq();
    const isHidden = item.collapsed ?? true;
    const $row = $(`
        <div class="memo-item-row ${isHidden ? 'memo-item-hidden' : ''}" data-id="${item.id}">
            <div class="memo-item-top">
                <div class="memo-item-name">
                   <i class="fa-solid fa-caret-down memo-arrow" style="transform:${isHidden ? 'rotate(-90deg)' : 'none'}"></i>
                   <input type="checkbox" class="memo-checkbox" data-id="${item.id}">
                   <span>${item.name || '未命名'}</span>
                </div>
                <div class="memo-btn-group">
                    <button class="memo-icon-btn to-tpl-btn" title="存为 CSS 模板"><i class="fa-solid fa-layer-group"></i></button>
                    <button class="memo-icon-btn copy-btn" title="复制内容"><i class="fa-solid fa-copy"></i></button>
                    <button class="memo-icon-btn edit-btn" title="编辑"><i class="fa-solid fa-pencil"></i></button>
                </div>
            </div>
            <div class="memo-item-val">${item.content || ''}</div>
        </div>
    `);

    $row.find('.memo-checkbox').on('click', (e) => e.stopPropagation());

    $row.find('.memo-item-top').on('click', function (e) {
        if ($(e.target).closest('.memo-btn-group, .memo-checkbox').length) return;
        $('.show-btns', stDoc).removeClass('show-btns');
        $(this).addClass('show-btns');
        item.collapsed = !item.collapsed;
        $row.toggleClass('memo-item-hidden');
        $(this).find('.memo-arrow').css('transform', item.collapsed ? 'rotate(-90deg)' : 'none');
        saveMemoData();
    });

    $row.find('.to-tpl-btn').on('click', function (e) {
        e.stopPropagation();
        addTemplateFromMemo({
            name: item.name || '未命名笔记模板',
            css: item.content || '',
            group: groupHint || '来自笔记',
        });
    });

    $row.find('.copy-btn').on('click', function (e) {
        e.stopPropagation();
        copyText(item.content);
    });

    return $row;
}

export function renderMemo() {
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return;
    const container = $(`#${MEMO_CONTAINER_ID}`, stDoc);
    container.empty();

    editorState.memoData.forEach((cat) => {
        const isCatCollapsed = cat.collapsed ?? true;
        const $catBlock = $(`<div class="memo-category-block" data-id="${cat.id}"></div>`);

        const $catHeader = $(`
            <div class="memo-cat-header ${isCatCollapsed ? 'memo-collapsed' : ''}">
                <div class="memo-cat-header-left">
                   <i class="fa-solid fa-chevron-down memo-arrow"></i>
                   <input type="checkbox" class="memo-checkbox" data-id="${cat.id}">
                   <span class="memo-cat-title">${cat.title}</span>
                </div>
                <div class="memo-btn-group">
                    <button class="memo-icon-btn edit-btn" title="编辑"><i class="fa-solid fa-pencil"></i></button>
                    <button class="memo-icon-btn add-sub-btn" title="添加子分类"><i class="fa-solid fa-folder-plus"></i></button>
                    <button class="memo-icon-btn add-item-btn" title="添加条目"><i class="fa-solid fa-plus"></i></button>
                </div>
            </div>
        `);

        $catHeader.find('.memo-checkbox').on('click', (e) => e.stopPropagation());

        const $catBody = $(`<div class="memo-cat-body"></div>`);

        (cat.children || []).forEach((child) => {
            if (child.type === 'subcategory') {
                const isSubCollapsed = child.collapsed ?? true;
                const $subBlock = $(`<div class="memo-sub-block" data-id="${child.id}"></div>`);
                const $subHeader = $(`
                    <div class="memo-sub-header">
                        <div style="display:flex;align-items:center;gap:8px;flex-grow:1;">
                           <i class="fa-solid fa-chevron-down memo-arrow" style="font-size:10px;transform:${isSubCollapsed ? 'rotate(-90deg)' : 'none'}"></i>
                           <input type="checkbox" class="memo-checkbox" data-id="${child.id}">
                           <span class="memo-sub-title">${child.title}</span>
                        </div>
                        <div class="memo-btn-group">
                            <button class="memo-icon-btn edit-btn" title="编辑"><i class="fa-solid fa-pencil"></i></button>
                            <button class="memo-icon-btn add-item-btn" title="添加条目"><i class="fa-solid fa-plus"></i></button>
                        </div>
                    </div>
                `);

                $subHeader.find('.memo-checkbox').on('click', (e) => e.stopPropagation());

                const $subBody = $(`<div class="memo-sub-body" style="display:${isSubCollapsed ? 'none' : 'block'}"></div>`);
                (child.children || []).forEach((item) => {
                    $subBody.append(createMemoItemRow(item, child.title || cat.title || '来自笔记'));
                });

                $subBlock.append($subHeader).append($subBody);
                $catBody.append($subBlock);
                $subHeader.on('click', function (e) {
                    if ($(e.target).closest('.memo-btn-group, .memo-checkbox, textarea, .memo-edit-title-wrapper').length) return;
                    $('.show-btns', stDoc).removeClass('show-btns');
                    $(this).addClass('show-btns');
                    child.collapsed = !child.collapsed;
                    $subBody.toggle();
                    $(this).find('.memo-arrow').css('transform', child.collapsed ? 'rotate(-90deg)' : 'none');
                    saveMemoData();
                });
            } else {
                $catBody.append(createMemoItemRow(child, cat.title || '来自笔记'));
            }
        });

        $catBlock.append($catHeader).append($catBody);
        container.append($catBlock);
        $catHeader.on('click', function (e) {
            if ($(e.target).closest('.memo-btn-group, .memo-checkbox, textarea, .memo-edit-title-wrapper').length) return;
            $('.show-btns', stDoc).removeClass('show-btns');
            $(this).addClass('show-btns');
            cat.collapsed = !cat.collapsed;
            $(this).toggleClass('memo-collapsed');
            saveMemoData();
        });
    });
}

export function setupMemoEvents() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return;

    const $container = $(`#${MEMO_CONTAINER_ID}`, stDoc);
    const $page = $('#page-memo', stDoc);

    $('#memo-mode-btn', stDoc).off('click.quickcss').on('click.quickcss', function () {
        editorState.isSelectionMode = !editorState.isSelectionMode;
        if (editorState.isSelectionMode) {
            $page.addClass('memo-mode-active');
            $(this).addClass('active');
        } else {
            $page.removeClass('memo-mode-active');
            $(this).removeClass('active');
            $container.find('.memo-checkbox').prop('checked', false);
        }
    });

    $container.off('change.quickcss', '.memo-checkbox').on('change.quickcss', '.memo-checkbox', function () {
        const isChecked = $(this).prop('checked');
        if ($(this).closest('.memo-cat-header').length) {
            $(this).closest('.memo-category-block').find('.memo-checkbox').prop('checked', isChecked);
        } else if ($(this).closest('.memo-sub-header').length) {
            $(this).closest('.memo-sub-block').find('.memo-checkbox').prop('checked', isChecked);
        }
    });

    $('#memo-add-cat-btn', stDoc).off('click.quickcss').on('click.quickcss', () => {
        editorState.memoData.push({ id: generateId(), title: '新分类', type: 'category', collapsed: false, children: [] });
        saveMemoData();
        renderMemo();
    });

    $container.off('click.quickcss', '.add-sub-btn').on('click.quickcss', '.add-sub-btn', function (e) {
        e.stopPropagation();
        const id = $(this).closest('.memo-category-block').data('id');
        const found = findMemoNode(id);
        const node = found ? found[2] : null;
        if (node) {
            node.collapsed = false;
            node.children.push({ id: generateId(), title: '新子分类', type: 'subcategory', collapsed: false, children: [] });
            saveMemoData();
            renderMemo();
        }
    });

    $container.off('click.quickcss', '.add-item-btn').on('click.quickcss', '.add-item-btn', function (e) {
        e.stopPropagation();
        const $cat = $(this).closest('.memo-category-block');
        const $sub = $(this).closest('.memo-sub-block');
        const targetId = $sub.length ? $sub.data('id') : $cat.data('id');
        const found = findMemoNode(targetId);
        const node = found ? found[2] : null;
        if (node) {
            node.collapsed = false;
            node.children.push({ id: generateId(), name: '新条目', content: '内容', type: 'item', collapsed: false });
            saveMemoData();
            renderMemo();
        }
    });

    $container.off('click.quickcss', '.edit-btn').on('click.quickcss', '.edit-btn', function (e) {
        e.stopPropagation();
        const $row = $(this).closest('.memo-item-row, .memo-cat-header, .memo-sub-header');
        const isItem = $row.hasClass('memo-item-row');
        const id = isItem
            ? $row.data('id')
            : ($row.hasClass('memo-cat-header')
                ? $row.closest('.memo-category-block').data('id')
                : $row.closest('.memo-sub-block').data('id'));
        const found = findMemoNode(id);
        const node = found ? found[2] : null;
        if (!node) return;

        if (isItem) {
            editorState.currentEditingMemoId = id;
            $('#memo-modal-name', stDoc).val(node.name);
            $('#memo-modal-content', stDoc).val(node.content);
            $('#memo-edit-modal', stDoc).css('display', 'block');
            setTimeout(() => {
                const elName = $('#memo-modal-name', stDoc)[0];
                if (elName) {
                    elName.style.height = 'auto';
                    elName.style.height = elName.scrollHeight + 2 + 'px';
                }
                const elContent = $('#memo-modal-content', stDoc)[0];
                if (elContent) {
                    elContent.style.height = 'auto';
                    elContent.style.height = elContent.scrollHeight + 2 + 'px';
                }
            }, 10);
        } else {
            const $title = $row.hasClass('memo-cat-header') ? $row.find('.memo-cat-title') : $row.find('.memo-sub-title');
            const currentTitle = node.title;
            $title.hide().after(`
                <div class="memo-edit-title-wrapper" data-id="${id}">
                    <textarea rows="1" class="edit-title">${currentTitle}</textarea>
                    <button class="save-edit-btn" title="保存"><i class="fa-solid fa-check"></i></button>
                </div>
            `);
            $row.find('.memo-btn-group').hide();
            setTimeout(() => {
                const el = $row.find('.edit-title')[0];
                if (el) {
                    el.style.height = 'auto';
                    el.style.height = el.scrollHeight + 2 + 'px';
                }
            }, 10);
        }
    });

    $container.off('click.quickcss', '.save-edit-btn').on('click.quickcss', '.save-edit-btn', function (e) {
        e.stopPropagation();
        const $wrapper = $(this).closest('.memo-edit-title-wrapper');
        const id = $wrapper.data('id');
        const found = findMemoNode(id);
        const node = found ? found[2] : null;
        if (node) {
            node.title = $wrapper.find('.edit-title').val();
            saveMemoData();
            renderMemo();
        }
    });

    $('#memo-modal-save', stDoc).off('click.quickcss').on('click.quickcss', function () {
        if (!editorState.currentEditingMemoId) return;
        const found = findMemoNode(editorState.currentEditingMemoId);
        const node = found ? found[2] : null;
        if (node) {
            node.name = $('#memo-modal-name', stDoc).val();
            node.content = $('#memo-modal-content', stDoc).val();
            saveMemoData();
            renderMemo();
        }
        $('#memo-edit-modal', stDoc).hide();
        editorState.currentEditingMemoId = null;
    });

    $('#memo-modal-cancel', stDoc).off('click.quickcss').on('click.quickcss', function () {
        $('#memo-edit-modal', stDoc).hide();
        editorState.currentEditingMemoId = null;
    });

    $('#memo-modal-name, #memo-modal-content', stDoc).off('input.quickcss').on('input.quickcss', function () {
        const container = $('#memo-edit-modal', stDoc)[0];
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

    $container.off('input.quickcss', '.edit-title').on('input.quickcss', '.edit-title', function () {
        const container = $(this).closest('.memo-category-block')[0] || stWin;
        const st = container.scrollTop;
        this.style.height = 'auto';
        this.style.height = this.scrollHeight + 2 + 'px';
        container.scrollTop = st;
    });

    $('#memo-delete-multi-btn', stDoc).off('click.quickcss').on('click.quickcss', function () {
        const idsToDelete = [];
        $container.find('.memo-checkbox:checked').each(function () {
            idsToDelete.push($(this).data('id'));
        });
        if (idsToDelete.length === 0) return notify('warning', '请选择要删除的项目');
        if (!stWin.confirm(`确定删除 ${idsToDelete.length} 个项目?`)) return;
        function deleteRecursive(list) {
            for (let i = list.length - 1; i >= 0; i--) {
                const node = list[i];
                if (idsToDelete.includes(node.id)) list.splice(i, 1);
                else if (node.children) deleteRecursive(node.children);
            }
        }
        deleteRecursive(editorState.memoData);
        saveMemoData();
        renderMemo();
    });

    $('#memo-copy-multi-btn', stDoc).off('click.quickcss').on('click.quickcss', function () {
        const contentList = [];
        $container.find('.memo-checkbox:checked').each(function () {
            const id = $(this).data('id');
            function findItemContent(list) {
                for (const node of list) {
                    if (node.id === id && node.type === 'item') contentList.push(node.content);
                    if (node.children) findItemContent(node.children);
                }
            }
            findItemContent(editorState.memoData);
        });
        if (contentList.length === 0) return notify('warning', '未选择任何条目');
        copyText(contentList.join('\n\n'));
    });

    $container.off('click.quickcssBg').on('click.quickcssBg', function (e) {
        if (!$(e.target).closest('.memo-cat-header, .memo-sub-header, .memo-item-top').length) {
            $('.show-btns', stDoc).removeClass('show-btns');
        }
    });
}
