import { getStDoc, getStWin } from '../shared/env.js';
import {
    createToolboxNavBarEl,
    createToolboxThemeModeButtonEl,
    emitToolboxEvent,
    switchToToolboxModule,
} from '../shared/toolbox.js';
import {
    CTM_BLOCK_ID,
    CTM_CONTENT_ID,
    CTM_MODAL_BODY_ID,
    CTM_MODAL_DIALOG_ID,
    CTM_MODAL_OVERLAY_ID,
} from './constants.js';
import {
    applyTplState,
    bStart,
    clearAllBlocks,
    disableTpl,
    duplicateTpl,
    fillGroup,
    fillTpl,
    getBakedTemplateIds,
    hasBlock,
    invalidateBakedCache,
    isDormant,
    refreshAllEnabled,
    setEngineMutatedCallback,
    setGroupEnabled,
    setTemplateEnabled,
    syncBakedCss,
    triggerNativeSaveTheme,
} from './engine.js';
import {
    askImportConflict,
    mkEl,
    showBatchBindPrompt,
    showBindPrompt,
    showGroupPrompt,
} from './prompts.js';
import {
    confirmPopup,
    extractDocxText,
    genTemplateId,
    getCurrentThemeRaw,
    loadCollapsedGroups,
    loadGroupOrder,
    loadTemplates,
    notifyCtm,
    saveCollapsedGroups,
    saveGroupOrder,
    saveTemplates,
    triggerExportJson,
} from './storage.js';
import { injectCtmStyles } from './ui-styles.js';

let editingId = null;
let batchMode = false;
const batchSel = new Set();
let searchQuery = '';
let drawerCollapsed = true;
let collapsedGroups = new Set();
let modalDialogPos = { left: null, top: null };
let touchDragState = null;

function ctmEscHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function ctmHighlightName(text, q) {
    const idx = text.toLowerCase().indexOf(q);
    if (idx < 0) return ctmEscHtml(text);
    return (
        ctmEscHtml(text.slice(0, idx)) +
        '<mark class="ctm-hl">' +
        ctmEscHtml(text.slice(idx, idx + q.length)) +
        '</mark>' +
        ctmEscHtml(text.slice(idx + q.length))
    );
}

function ctmCssSnippet(text, q) {
    const idx = text.toLowerCase().indexOf(q);
    if (idx < 0) return '';
    const start = Math.max(0, idx - 18);
    const end = Math.min(text.length, idx + q.length + 40);
    const before = (start > 0 ? '…' : '') + ctmEscHtml(text.slice(start, idx).replace(/\s+/g, ' '));
    const match = '<mark class="ctm-hl">' + ctmEscHtml(text.slice(idx, idx + q.length)) + '</mark>';
    const after = ctmEscHtml(text.slice(idx + q.length, end).replace(/\s+/g, ' ')) + (end < text.length ? '…' : '');
    return before + match + after;
}

function groupTemplates(templates) {
    const groups = new Map();
    const ungrouped = [];
    for (const tpl of templates) {
        if (tpl.group) {
            if (!groups.has(tpl.group)) groups.set(tpl.group, []);
            groups.get(tpl.group).push(tpl);
        } else {
            ungrouped.push(tpl);
        }
    }
    return { ungrouped, groups };
}

function reorderTemplate(draggedId, targetId, after) {
    if (!draggedId || draggedId === targetId) return;
    const list = loadTemplates();
    const fromIdx = list.findIndex((x) => x.id === draggedId);
    if (fromIdx < 0) return;
    const [moved] = list.splice(fromIdx, 1);
    const toIdx = list.findIndex((x) => x.id === targetId);
    if (toIdx < 0) {
        list.splice(fromIdx, 0, moved);
        return;
    }
    moved.group = list[toIdx]?.group;
    if (!moved.group) delete moved.group;
    list.splice(after ? toIdx + 1 : toIdx, 0, moved);
    saveTemplates(list);
    renderCtmUi();
}

function reorderGroup(fromG, toG, after) {
    if (!fromG || fromG === toG) return;
    const order = loadGroupOrder();
    const fromIdx = order.indexOf(fromG);
    const toIdx = order.indexOf(toG);
    if (fromIdx < 0 || toIdx < 0) return;
    order.splice(fromIdx, 1);
    const newToIdx = order.indexOf(toG);
    order.splice(after ? newToIdx + 1 : newToIdx, 0, fromG);
    saveGroupOrder(order);
    renderCtmUi();
}

function dropIntoGroup(draggedId, gName) {
    const list = loadTemplates();
    const fromIdx = list.findIndex((x) => x.id === draggedId);
    if (fromIdx < 0) return;
    const [moved] = list.splice(fromIdx, 1);
    moved.group = gName;
    let insertIdx = list.length;
    for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].group === gName) {
            insertIdx = i + 1;
            break;
        }
    }
    list.splice(insertIdx, 0, moved);
    saveTemplates(list);
    renderCtmUi();
}

function dropAboveGroup(draggedId, gName) {
    const list = loadTemplates();
    const fromIdx = list.findIndex((x) => x.id === draggedId);
    if (fromIdx < 0) return;
    const order = loadGroupOrder();
    const gi = order.indexOf(gName);
    const prevGroup = gi > 0 ? order[gi - 1] : null;
    const [moved] = list.splice(fromIdx, 1);
    if (prevGroup) {
        moved.group = prevGroup;
        let insertIdx = list.length;
        for (let i = list.length - 1; i >= 0; i--) {
            if (list[i].group === prevGroup) {
                insertIdx = i + 1;
                break;
            }
        }
        list.splice(insertIdx, 0, moved);
    } else {
        delete moved.group;
        let insertIdx = 0;
        for (let i = 0; i < list.length; i++) {
            if (!list[i].group) insertIdx = i + 1;
            else break;
        }
        list.splice(insertIdx, 0, moved);
    }
    saveTemplates(list);
    renderCtmUi();
}

function ungroupTemplate(id) {
    const list = loadTemplates();
    const idx = list.findIndex((x) => x.id === id);
    if (idx < 0 || !list[idx].group) return;
    const [moved] = list.splice(idx, 1);
    delete moved.group;
    let insertIdx = 0;
    for (let i = 0; i < list.length; i++) {
        if (!list[i].group) insertIdx = i + 1;
        else break;
    }
    list.splice(insertIdx, 0, moved);
    saveTemplates(list);
    renderCtmUi();
}

function initTouchDrag() {
    const stDoc = getStDoc();
    const listEl = stDoc.getElementById('ctm-list');
    if (!listEl || listEl._ctmTouchBound) return;
    listEl._ctmTouchBound = true;

    const clearHighlights = () => {
        listEl
            .querySelectorAll('.ctm-dragover, .ctm-dragover-bottom, .ctm-dragover-top')
            .forEach((el) => el.classList.remove('ctm-dragover', 'ctm-dragover-bottom', 'ctm-dragover-top'));
    };

    listEl.addEventListener('touchstart', (e) => {
        if (batchMode || e.touches.length !== 1) return;
        const handle = e.target.closest('.ctm-drag-handle');
        if (!handle) return;
        const itemEl = handle.closest('.ctm-item');
        const groupHdr = !itemEl ? handle.closest('.ctm-group-header') : null;
        if (!itemEl && !groupHdr) return;
        const touch = e.touches[0];
        touchDragState = {
            kind: itemEl ? 'item' : 'group',
            id: itemEl ? itemEl.dataset.id : groupHdr.dataset.group,
            srcEl: itemEl || groupHdr,
            startY: touch.clientY,
            active: false,
        };
    }, { passive: true });

    listEl.addEventListener('touchmove', (e) => {
        if (!touchDragState) return;
        const touch = e.touches[0];
        if (!touchDragState.active) {
            if (Math.abs(touch.clientY - touchDragState.startY) < 6) return;
            touchDragState.active = true;
            touchDragState.srcEl.classList.add('ctm-dragging');
            if (touchDragState.kind === 'item') listEl.classList.add('ctm-dragging-item');
        }
        if (e.cancelable) e.preventDefault();
        clearHighlights();
        const elAt = stDoc.elementFromPoint(touch.clientX, touch.clientY);
        if (!elAt) return;

        const ungroup = elAt.closest('.ctm-ungroup-zone');
        if (ungroup && touchDragState.kind === 'item') {
            ungroup.classList.add('ctm-dragover');
            touchDragState.target = { type: 'ungroup' };
            return;
        }
        const gHdr = elAt.closest('.ctm-group-header');
        if (gHdr) {
            const rect = gHdr.getBoundingClientRect();
            const after = touch.clientY - rect.top > rect.height / 2;
            gHdr.classList.add(after ? 'ctm-dragover' : 'ctm-dragover-top');
            touchDragState.target = { type: 'group', group: gHdr.dataset.group, after };
            return;
        }
        const tItem = elAt.closest('.ctm-item');
        if (tItem && tItem.dataset.id !== touchDragState.id) {
            const rect = tItem.getBoundingClientRect();
            const after = touch.clientY - rect.top > rect.height / 2;
            tItem.classList.add(after ? 'ctm-dragover-bottom' : 'ctm-dragover');
            touchDragState.target = { type: 'item', id: tItem.dataset.id, after };
            return;
        }
        touchDragState.target = null;
    }, { passive: false });

    const finishTouch = () => {
        if (!touchDragState) return;
        const d = touchDragState;
        touchDragState = null;
        d.srcEl?.classList.remove('ctm-dragging');
        listEl.classList.remove('ctm-dragging-item');
        clearHighlights();
        if (!d.active || !d.target) return;

        if (d.kind === 'item') {
            if (d.target.type === 'ungroup') ungroupTemplate(d.id);
            else if (d.target.type === 'item') reorderTemplate(d.id, d.target.id, d.target.after);
            else if (d.target.type === 'group') {
                if (d.target.after) dropIntoGroup(d.id, d.target.group);
                else dropAboveGroup(d.id, d.target.group);
            }
        } else if (d.kind === 'group' && d.target.type === 'group' && d.id !== d.target.group) {
            reorderGroup(d.id, d.target.group, d.target.after);
        }
    };

    listEl.addEventListener('touchend', finishTouch, { passive: true });
    listEl.addEventListener('touchcancel', finishTouch, { passive: true });
}

function resetDrawerGroups() {
    collapsedGroups = new Set(loadTemplates().map((tpl) => tpl.group).filter(Boolean));
    saveCollapsedGroups(collapsedGroups);
    searchQuery = '';
}

function isModalOpen() {
    const stDoc = getStDoc();
    const ov = stDoc.getElementById(CTM_MODAL_OVERLAY_ID);
    return Boolean(ov && ov.classList.contains('ctm-modal-open'));
}

function applyDrawerCollapse() {
    const stDoc = getStDoc();
    const content = stDoc.getElementById(CTM_CONTENT_ID);
    const icon = stDoc.getElementById('ctm-chevron');
    if (!content) return;
    // 若当前内容正停靠在悬浮工具箱弹窗里，始终保持展开显示
    if (isModalOpen()) {
        content.style.display = 'block';
        return;
    }
    if (!icon) return;
    if (drawerCollapsed) {
        icon.classList.remove('up', 'fa-circle-chevron-up');
        icon.classList.add('down', 'fa-circle-chevron-down');
        content.style.display = 'none';
    } else {
        icon.classList.remove('down', 'fa-circle-chevron-down');
        icon.classList.add('up', 'fa-circle-chevron-up');
        content.style.display = 'block';
    }
}

export function updateCtmStatus() {
    const stDoc = getStDoc();
    const list = loadTemplates();
    const bakedSet = getBakedTemplateIds();
    const applied = list.filter((t) => hasBlock(t)).length;
    const bakedCount = list.filter((t) => bakedSet.has(t.id)).length;
    const parts = [];
    if (applied > 0) parts.push('应用 ' + applied + ' 个');
    if (bakedCount > 0) parts.push('填充 ' + bakedCount + ' 个');
    const summary = parts.length ? '当前主题已' + parts.join(' / ') : '当前主题暂未应用模板';

    const drawerEl = stDoc.getElementById('ctm-status');
    if (drawerEl) drawerEl.textContent = summary;

    const modalEl = stDoc.getElementById('ctm-modal-status-pill');
    if (modalEl) modalEl.textContent = parts.length ? parts.join(' / ') : '未应用模板';

    emitToolboxEvent('status-changed', { source: 'css-templates' });
}

function updateGroupStats() {
    const stDoc = getStDoc();
    const listEl = stDoc.getElementById('ctm-list');
    if (!listEl) return;
    const list = loadTemplates();
    listEl.querySelectorAll('.ctm-group').forEach((g) => {
        const header = g.querySelector('.ctm-group-header');
        if (!header) return;
        const gName = header.dataset.group;
        const gtpls = list.filter((t) => t.group === gName);
        if (!gtpls.length) return;
        const gOn = gtpls.filter((t) => t.enabled === true).length;
        const cntEl = header.querySelector('.ctm-group-count');
        if (cntEl) {
            cntEl.textContent = gOn + '/' + gtpls.length;
            cntEl.title = `本组已启用 ${gOn} 个 / 共 ${gtpls.length} 个`;
        }
        const tg = header.querySelector('.ctm-action-toggle');
        if (tg) {
            const allOn = gOn === gtpls.length;
            tg.classList.toggle('fa-toggle-on', allOn);
            tg.classList.toggle('fa-toggle-off', !allOn);
            tg.title = allOn ? '关闭整个分组' : '启用整个分组';
            tg.style.color = allOn ? 'var(--SmartThemeValidColor,#4caf50)' : '';
            tg.style.opacity = allOn ? '' : '0.5';
        }
    });
}

function updateBatchToolbar() {
    const stDoc = getStDoc();
    const el = stDoc.querySelector('#ctm-toolbar .ctm-batch-count');
    if (el) el.textContent = '已选 ' + batchSel.size + ' 个';
}

function applySearchFilter() {
    const stDoc = getStDoc();
    const listEl = stDoc.getElementById('ctm-list');
    if (!listEl) return;
    const q = batchMode ? '' : (searchQuery || '').trim().toLowerCase();
    listEl.querySelectorAll('.ctm-css-snippet').forEach((el) => el.remove());
    const cssMap = {};
    if (q) {
        loadTemplates().forEach((t) => {
            cssMap[t.id] = t.css || '';
        });
    }
    listEl.querySelectorAll('.ctm-item').forEach((item) => {
        const nameEl = item.querySelector('.ctm-item-name');
        const rawName = nameEl ? nameEl.getAttribute('title') || nameEl.textContent : '';
        const nameHit = !q || rawName.toLowerCase().includes(q);
        let cssHit = false;
        if (!nameHit && q) cssHit = (cssMap[item.dataset.id] || '').toLowerCase().includes(q);
        const hit = nameHit || cssHit;
        item.style.display = hit ? '' : 'none';
        if (nameEl) {
            if (q && nameHit) nameEl.innerHTML = ctmHighlightName(rawName, q);
            else nameEl.textContent = rawName;
        }
        if (hit && cssHit) {
            const snip = mkEl('div', {
                cls: 'ctm-css-snippet',
                html: ctmCssSnippet(cssMap[item.dataset.id] || '', q),
            });
            item.insertAdjacentElement('afterend', snip);
        }
    });
    listEl.querySelectorAll('.ctm-group').forEach((g) => {
        const header = g.querySelector('.ctm-group-header');
        const gName = header ? header.dataset.group : '';
        const gItems = g.querySelector('.ctm-group-items');
        const chev = g.querySelector('.ctm-group-header i.ctm-group-chevron');
        const items = Array.from(g.querySelectorAll('.ctm-item'));
        const anyVisible = items.some((it) => it.style.display !== 'none');
        g.style.display = !q || anyVisible ? '' : 'none';
        if (q) {
            if (gItems) gItems.style.display = anyVisible ? '' : 'none';
            if (chev) chev.style.transform = anyVisible ? '' : 'rotate(-90deg)';
        } else {
            const isCol = collapsedGroups.has(gName);
            if (gItems) gItems.style.display = isCol ? 'none' : '';
            if (chev) chev.style.transform = isCol ? 'rotate(-90deg)' : '';
        }
    });
}

async function handleImportFile(file) {
    const stDoc = getStDoc();
    if (file.name.toLowerCase().endsWith('.json')) {
        try {
            const raw = JSON.parse(await file.text());
            const items = Array.isArray(raw) ? raw : Array.isArray(raw?.templates) ? raw.templates : null;
            if (!items) {
                notifyCtm('error', 'JSON 备份格式无效');
                return;
            }
            const valid = [];
            let skipped = 0;
            items.forEach((p) => {
                if (p && typeof p === 'object' && typeof p.css === 'string') {
                    const clone = Object.assign({}, p);
                    if (!clone.id || typeof clone.id !== 'string') clone.id = genTemplateId();
                    valid.push(clone);
                } else {
                    skipped++;
                }
            });
            if (!valid.length) {
                notifyCtm('warning', '未找到有效的模板条目');
                return;
            }
            const list = loadTemplates();
            const existingIds = new Set(list.map((x) => x.id));
            const conflictCount = valid.filter((p) => existingIds.has(p.id)).length;
            let mode = 'overwrite';
            if (conflictCount > 0) {
                mode = await askImportConflict(conflictCount);
                if (mode === 'cancel') return;
            }
            let added = 0;
            let overwritten = 0;
            let duplicated = 0;
            valid.forEach((p) => {
                if (typeof p.name !== 'string' || !p.name.trim()) p.name = '未命名';
                if (!Array.isArray(p.themeBindings)) p.themeBindings = [];
                p.enabled = !!p.enabled;
                const idx = list.findIndex((x) => x.id === p.id);
                if (idx >= 0) {
                    if (mode === 'overwrite') {
                        disableTpl(list[idx]);
                        list[idx] = p;
                        overwritten++;
                    } else {
                        p.id = genTemplateId();
                        p.name = p.name + ' (导入)';
                        list.push(p);
                        duplicated++;
                    }
                } else {
                    list.push(p);
                    added++;
                }
            });
            saveTemplates(list);
            refreshAllEnabled();
            renderCtmUi();
            const parts = [];
            if (added) parts.push('新增 ' + added);
            if (overwritten) parts.push('覆盖 ' + overwritten);
            if (duplicated) parts.push('保留两份 ' + duplicated);
            if (skipped > 0) parts.push('跳过 ' + skipped);
            notifyCtm(skipped > 0 ? 'warning' : 'success', '导入完成：' + parts.join('，'));
            return;
        } catch (e) {
            notifyCtm('error', '导入 JSON 备份失败: ' + e.message);
            return;
        }
    }

    const name = file.name.replace(/\.[^.]+$/, '');
    let css;
    try {
        css = file.name.toLowerCase().endsWith('.docx')
            ? await extractDocxText(await file.arrayBuffer())
            : await file.text();
    } catch (err) {
        notifyCtm('error', '导入失败：' + err.message);
        return;
    }
    if (editingId !== null) {
        const ok = await confirmPopup('当前正在编辑模板，未保存的内容会被丢弃。继续导入并新建模板？');
        if (!ok) return;
    }
    editingId = '__new__';
    renderCtmUi();
    const ne = stDoc.getElementById('ctm-edit-name');
    const ce = stDoc.getElementById('ctm-edit-css');
    if (ne) ne.value = name;
    if (ce) ce.value = css;
}

function triggerImportFile() {
    const stDoc = getStDoc();
    const stWin = getStWin();
    const input = stDoc.createElement('input');
    input.type = 'file';
    input.accept = '.txt,.docx,.json';
    input.style.display = 'none';
    const cleanup = () => input.remove();
    input.addEventListener('change', async () => {
        const f = input.files?.[0];
        cleanup();
        if (f) await handleImportFile(f);
    });
    stWin.addEventListener(
        'focus',
        () => {
            setTimeout(() => {
                if (!input.files?.length) cleanup();
            }, 300);
        },
        { once: true }
    );
    stDoc.body.appendChild(input);
    input.click();
}

function renderToolbar() {
    const stDoc = getStDoc();
    const toolbar = stDoc.getElementById('ctm-toolbar');
    if (!toolbar) return;
    toolbar.innerHTML = '';
    toolbar.classList.toggle('ctm-batch-active', batchMode);

    const btn = (icon, title, fn, extra) =>
        mkEl('div', {
            cls: 'menu_button' + (extra ? ' ' + extra : ''),
            html: `<i class='fa-solid ${icon}'></i>`,
            title,
            on: {
                click: (e) => {
                    e.stopPropagation();
                    fn(e);
                },
            },
        });

    if (!batchMode) {
        const searchWrap = mkEl('div', {
            style: 'position:relative;display:flex;align-items:center;flex:1 1 60px;min-width:60px;',
        });
        const searchInput = mkEl('input', {
            cls: 'text_pole',
            attr: { type: 'text', placeholder: '搜索名称或内容...' },
            style: 'width:100%;min-width:0;margin:0;height:auto;padding:5px 26px 5px 8px;font-size:.8em;box-sizing:border-box;',
        });
        searchInput.value = searchQuery;
        const clearBtn = mkEl('span', {
            cls: 'ctm-search-clear',
            html: "<i class='fa-solid fa-xmark'></i>",
            title: '清除搜索',
            style: `position:absolute;right:7px;cursor:pointer;opacity:.5;font-size:.85em;display:${searchQuery ? 'flex' : 'none'};align-items:center;`,
        });
        const syncClear = () => {
            clearBtn.style.display = searchInput.value ? 'flex' : 'none';
        };
        searchInput.addEventListener('input', () => {
            searchQuery = searchInput.value;
            syncClear();
            applySearchFilter();
        });
        clearBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            searchInput.value = '';
            searchQuery = '';
            syncClear();
            applySearchFilter();
        });
        searchWrap.appendChild(searchInput);
        searchWrap.appendChild(clearBtn);
        toolbar.appendChild(searchWrap);

        toolbar.appendChild(btn('fa-plus', '新建模板', () => {
            editingId = '__new__';
            renderCtmUi();
        }));
        toolbar.appendChild(btn('fa-file-import', '导入 (.txt / .docx / .json)', triggerImportFile));
        toolbar.appendChild(btn('fa-file-export', '导出全部模板 (.json)', () => triggerExportJson()));
        toolbar.appendChild(btn('fa-list-check', '批量操作', () => {
            batchMode = true;
            batchSel.clear();
            renderCtmUi();
        }));
        toolbar.appendChild(btn('fa-broom', '移除当前所有临时模板并全部关闭', () => {
            confirmPopup('移除当前主题中所有临时应用的模板块，并关闭全部模板开关？\n（已填充写入主题的 CSS 不受影响）').then((ok) => {
                if (!ok) return;
                clearAllBlocks(true);
                renderCtmUi();
                notifyCtm('info', '已清空全部临时模板块');
            });
        }, 'ctm-clear-btn'));
    } else {
        toolbar.appendChild(mkEl('span', { cls: 'ctm-batch-count', text: '已选 ' + batchSel.size + ' 个' }));
        toolbar.appendChild(btn('fa-check-double', '全选 / 取消全选', () => {
            const list = loadTemplates();
            if (batchSel.size === list.length) batchSel.clear();
            else list.forEach((t) => batchSel.add(t.id));
            renderCtmUi();
        }));
        const sel = loadTemplates().filter((t) => batchSel.has(t.id));
        const allOn = sel.length > 0 && sel.every((t) => t.enabled);
        toolbar.appendChild(btn(allOn ? 'fa-toggle-on' : 'fa-toggle-off', '开关选中的模板', () => {
            if (!batchSel.size) return;
            const list = loadTemplates();
            const selected = list.filter((t) => batchSel.has(t.id));
            if (!selected.length) return;
            const turnOn = !selected.every((t) => t.enabled);
            selected.forEach((t) => {
                t.enabled = turnOn;
            });
            saveTemplates(list);
            refreshAllEnabled();
            renderCtmUi();
        }));
        toolbar.appendChild(btn('fa-folder-open', '分组选中', () => {
            if (!batchSel.size) return notifyCtm('warning', '请先选择模板');
            showGroupPrompt('', (gName) => {
                const list = loadTemplates();
                list.forEach((t) => {
                    if (batchSel.has(t.id)) {
                        if (gName) t.group = gName;
                        else delete t.group;
                    }
                });
                saveTemplates(list);
                renderCtmUi();
            });
        }));
        toolbar.appendChild(btn('fa-link', '批量绑定主题', () => {
            if (!batchSel.size) return notifyCtm('warning', '请先选择模板');
            showBatchBindPrompt([...batchSel], renderCtmUi);
        }));
        toolbar.appendChild(btn('fa-file-export', '导出选中', () => {
            if (!batchSel.size) return notifyCtm('warning', '请先选择模板');
            triggerExportJson(loadTemplates().filter((x) => batchSel.has(x.id)));
        }));
        toolbar.appendChild(btn('fa-trash-can', '删除选中', () => {
            if (!batchSel.size) return;
            confirmPopup(`删除选中的 ${batchSel.size} 个模板？`).then((ok) => {
                if (!ok) return;
                const list = loadTemplates().filter((x) => {
                    if (batchSel.has(x.id)) {
                        disableTpl(x);
                        return false;
                    }
                    return true;
                });
                saveTemplates(list);
                batchSel.clear();
                renderCtmUi();
            });
        }, 'ctm-clear-btn'));
        toolbar.appendChild(btn('fa-xmark', '退出批量操作', () => {
            batchMode = false;
            batchSel.clear();
            renderCtmUi();
        }, 'ctm-baked'));
    }
}

function locateTemplateInCssEditor(tpl) {
    const marker = bStart(tpl);
    const firstNonEmptyLine = String(tpl.css || '')
        .split('\n')
        .map((s) => s.trim())
        .find((s) => s.length >= 4) || '';
    switchToToolboxModule('css-editor', {
        jumpToBlock: {
            id: tpl.id,
            name: tpl.name,
            marker,
            fallbackText: firstNonEmptyLine,
        },
    });
}

function renderItem(tpl) {
    const stDoc = getStDoc();
    const item = mkEl('div', {
        cls: 'ctm-item flex-container flexnowrap alignitemscenter gap5',
    });
    item.dataset.id = tpl.id;
    const isBaked = getBakedTemplateIds().has(tpl.id);
    const isActiveInCss = hasBlock(tpl);
    if (!tpl.enabled) item.classList.add('ctm-inactive');
    if (isBaked) item.classList.add('ctm-baked-in');

    const makeToggle = () => {
        const dormant = isDormant(tpl);
        const toggle = mkEl('div', {
            cls: 'menu_button menu_button_icon fa-solid ctm-action-btn ctm-action-toggle ' + (tpl.enabled ? 'fa-toggle-on' : 'fa-toggle-off'),
            title: !tpl.enabled
                ? '点击启用'
                : isBaked
                    ? '已填充进当前主题，开关无实际作用（点击关闭）'
                    : dormant
                        ? '已启用，但绑定了其它主题，当前主题下不生效（点击禁用）'
                        : '点击禁用',
            style:
                'margin-left:auto !important; ' +
                (!tpl.enabled
                    ? 'opacity:0.5;'
                    : isBaked
                        ? 'color:var(--SmartThemeQuoteColor,#e0a030);opacity:0.55;'
                        : dormant
                            ? 'color:var(--SmartThemeQuoteColor,#e0a030);'
                            : 'color:var(--SmartThemeValidColor,#4caf50);'),
            on: {
                click: (e) => {
                    e.stopPropagation();
                    const newState = !tpl.enabled;
                    if (newState && getBakedTemplateIds().has(tpl.id)) {
                        notifyCtm('info', `「${tpl.name}」已填充进当前主题，无需重复启用`);
                        return;
                    }
                    setTemplateEnabled(tpl.id, newState);
                    tpl.enabled = newState;
                    const b = tpl.themeBindings;
                    const boundElsewhere = b && b.length > 0 && !b.includes(getCurrentThemeRaw()) && !getBakedTemplateIds().has(tpl.id);
                    if (boundElsewhere) {
                        renderCtmUi();
                        return;
                    }
                    if (newState) {
                        toggle.classList.replace('fa-toggle-off', 'fa-toggle-on');
                        toggle.style.color = 'var(--SmartThemeValidColor,#4caf50)';
                        toggle.style.opacity = '1';
                        item.classList.remove('ctm-inactive');
                    } else {
                        toggle.classList.replace('fa-toggle-on', 'fa-toggle-off');
                        toggle.style.color = '';
                        toggle.style.opacity = '0.5';
                        item.classList.add('ctm-inactive');
                    }
                    toggle.title = newState ? '点击禁用' : '点击启用';
                    updateCtmStatus();
                    updateGroupStats();
                },
            },
        });
        return toggle;
    };

    if (batchMode) {
        const cb = mkEl('input');
        cb.type = 'checkbox';
        cb.className = 'checkbox';
        cb.checked = batchSel.has(tpl.id);
        cb.addEventListener('change', (e) => {
            e.stopPropagation();
            if (cb.checked) batchSel.add(tpl.id);
            else batchSel.delete(tpl.id);
            updateBatchToolbar();
        });
        item.appendChild(cb);
        item.appendChild(mkEl('span', { cls: 'flex1 ctm-item-name', text: tpl.name, title: tpl.name }));
        item.appendChild(makeToggle());
    } else {
        item.appendChild(mkEl('i', { cls: 'fa-solid fa-grip-vertical ctm-drag-handle', title: '拖拽排序' }));
        item.appendChild(mkEl('span', { cls: 'flex1 ctm-item-name', text: tpl.name, title: tpl.name }));

        if (isBaked) {
            item.appendChild(mkEl('span', {
                cls: 'ctm-baked-tag',
                text: '已填充',
                title: '这段 CSS 已经写进当前主题里了，不用再重复启用',
            }));
        }
        if (isDormant(tpl)) {
            item.appendChild(mkEl('span', {
                cls: 'ctm-dormant-tag',
                text: '待命',
                title: '已开启，但绑定了其他主题；切到对应主题或取消绑定后生效。',
            }));
        }

        const b = tpl.themeBindings;
        const cnt = b && b.length ? b.length : 0;
        const bound = cnt > 0;
        const bindBadge = mkEl('div', {
            cls: 'ctm-action-btn ctm-bind-badge' + (bound ? ' ctm-baked' : ''),
            html: bound ? `<i class='fa-solid fa-link'></i><span class='ctm-bind-num'>${cnt}</span>` : `<i class='fa-solid fa-link'></i>`,
            title: bound ? `仅在 ${cnt} 个主题下生效，点击修改绑定` : '绑定主题（当前全局生效，点击设置）',
            on: {
                click: (e) => {
                    e.stopPropagation();
                    showBindPrompt(tpl.id, renderCtmUi);
                },
            },
        });

        const ed = mkEl('div', {
            cls: 'menu_button menu_button_icon fa-solid fa-pen ctm-action-btn',
            title: '编辑',
            on: {
                click: (e) => {
                    e.stopPropagation();
                    editingId = tpl.id;
                    renderCtmUi();
                },
            },
        });

        // 协同 3：一键在 CSS 编辑器中定位（对已启用或已填充的模板直接可用，也收在更多操作里）
        const locateBtn = mkEl('div', {
            cls: 'menu_button menu_button_icon fa-solid fa-crosshairs ctm-action-btn',
            title: '在 CSS 编辑器中定位这段模板代码',
            on: {
                click: (e) => {
                    e.stopPropagation();
                    locateTemplateInCssEditor(tpl);
                },
            },
        });

        const dup = mkEl('div', {
            cls: 'menu_button menu_button_icon fa-solid fa-copy ctm-action-btn',
            title: '复制此模板',
            on: {
                click: (e) => {
                    e.stopPropagation();
                    duplicateTpl(tpl.id);
                },
            },
        });

        const fill = mkEl('div', {
            cls: 'menu_button menu_button_icon fa-solid fa-fill-drip ctm-action-btn',
            title: '填充到当前主题（把这段 CSS 直接写入主题并保存）',
            on: {
                click: (e) => {
                    e.stopPropagation();
                    confirmPopup(`把「${tpl.name}」的 CSS 直接填充写入当前主题并保存？\n\n它会作为普通 CSS 融进主题，之后由你自己管理。`).then((ok) => {
                        if (!ok) return;
                        if (fillTpl(tpl.id)) {
                            notifyCtm('success', `「${tpl.name}」已填充进主题，临时开关已自动关闭`);
                        }
                    });
                },
            },
        });

        const del = mkEl('div', {
            cls: 'menu_button menu_button_icon fa-solid fa-trash-can ctm-action-btn',
            title: '删除',
            on: {
                click: (e) => {
                    e.stopPropagation();
                    confirmPopup(`删除模板「${tpl.name}」？\n\n已临时应用的 CSS 会从编辑框移除。`).then((ok) => {
                        if (!ok) return;
                        disableTpl(tpl);
                        saveTemplates(loadTemplates().filter((x) => x.id !== tpl.id));
                        renderCtmUi();
                    });
                },
            },
        });

        const actionsWrap = mkEl('span', {
            cls: 'ctm-actions-inline',
            style: 'display:none;align-items:center;gap:3px;',
        });
        if (!isActiveInCss && !isBaked) {
            actionsWrap.appendChild(locateBtn);
        }
        actionsWrap.appendChild(dup);
        actionsWrap.appendChild(fill);
        actionsWrap.appendChild(del);

        const more = mkEl('div', {
            cls: 'menu_button menu_button_icon fa-solid fa-ellipsis ctm-action-btn',
            title: '更多操作',
            on: {
                click: (e) => {
                    e.stopPropagation();
                    stDoc.querySelectorAll('.ctm-actions-inline').forEach((w) => {
                        w.style.display = 'none';
                    });
                    stDoc.querySelectorAll('.ctm-more-hidden').forEach((bEl) => bEl.classList.remove('ctm-more-hidden'));
                    actionsWrap.style.display = 'inline-flex';
                    more.classList.add('ctm-more-hidden');
                    const collapse = (ev) => {
                        if (!item.contains(ev.target)) {
                            actionsWrap.style.display = 'none';
                            more.classList.remove('ctm-more-hidden');
                            stDoc.removeEventListener('click', collapse, true);
                            stDoc.removeEventListener('touchstart', collapse, true);
                        }
                        if (!stDoc.body.contains(item)) {
                            stDoc.removeEventListener('click', collapse, true);
                            stDoc.removeEventListener('touchstart', collapse, true);
                        }
                    };
                    setTimeout(() => {
                        stDoc.addEventListener('click', collapse, true);
                        stDoc.addEventListener('touchstart', collapse, true);
                    }, 0);
                },
            },
        });

        if (isActiveInCss || isBaked) {
            item.appendChild(locateBtn);
        }
        item.appendChild(bindBadge);
        item.appendChild(ed);
        item.appendChild(actionsWrap);
        item.appendChild(more);
        item.appendChild(makeToggle());
    }

    item.draggable = !batchMode;
    item.addEventListener('dragstart', (e) => {
        if (batchMode) return;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', tpl.id);
        item.classList.add('ctm-dragging');
        stDoc.getElementById('ctm-list')?.classList.add('ctm-dragging-item');
    });
    item.addEventListener('dragend', () => {
        item.classList.remove('ctm-dragging');
        stDoc.getElementById('ctm-list')?.classList.remove('ctm-dragging-item');
    });
    item.addEventListener('dragover', (e) => {
        if (batchMode) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const rect = item.getBoundingClientRect();
        const after = e.clientY - rect.top > rect.height / 2;
        item.classList.remove('ctm-dragover', 'ctm-dragover-bottom');
        item.classList.add(after ? 'ctm-dragover-bottom' : 'ctm-dragover');
    });
    item.addEventListener('dragleave', () => item.classList.remove('ctm-dragover', 'ctm-dragover-bottom'));
    item.addEventListener('drop', (e) => {
        if (batchMode) return;
        e.preventDefault();
        item.classList.remove('ctm-dragover', 'ctm-dragover-bottom');
        const draggedId = e.dataTransfer.getData('text/plain');
        if (draggedId && !draggedId.startsWith('group:') && draggedId !== tpl.id) {
            const rect = item.getBoundingClientRect();
            const after = e.clientY - rect.top > rect.height / 2;
            reorderTemplate(draggedId, tpl.id, after);
        } else if (draggedId && draggedId.startsWith('group:') && tpl.group) {
            const fromG = draggedId.slice(6);
            const toG = tpl.group;
            if (fromG && toG && fromG !== toG) reorderGroup(fromG, toG, false);
        }
    });

    return item;
}

export function renderCtmUi() {
    const stDoc = getStDoc();
    const listEl = stDoc.getElementById('ctm-list');
    const editEl = stDoc.getElementById('ctm-edit-panel');
    const toolbarEl = stDoc.getElementById('ctm-toolbar');
    if (!listEl || !editEl) return;

    const templates = loadTemplates();

    if (editingId !== null) {
        if (drawerCollapsed && !isModalOpen()) {
            drawerCollapsed = false;
            applyDrawerCollapse();
        }
        listEl.style.display = 'none';
        if (toolbarEl) toolbarEl.style.display = 'none';
        editEl.style.display = '';
        editEl.innerHTML = '';

        const isNew = editingId === '__new__';
        const tpl = isNew ? null : templates.find((x) => x.id === editingId);
        if (!isNew && !tpl) {
            editingId = null;
            renderCtmUi();
            return;
        }

        const nameGroupRow = mkEl('div', {
            cls: 'flex-container gap5',
            style: 'margin-bottom:4px; align-items:center;',
        });
        const nameInput = mkEl('input', {
            id: 'ctm-edit-name',
            cls: 'text_pole',
            attr: { type: 'text', placeholder: '模板名称' },
            style: 'flex:1; margin:0;',
        });
        const groupInput = mkEl('input', {
            id: 'ctm-edit-group',
            cls: 'text_pole',
            attr: { type: 'text', placeholder: '所属分组 (点击设置)', readonly: true },
            style: 'flex:1; margin:0; cursor:pointer; text-align:center;',
        });
        nameInput.value = tpl?.name || '';
        groupInput.value = tpl?.group || '';
        groupInput.addEventListener('click', (e) => {
            e.stopPropagation();
            showGroupPrompt(groupInput.value, (v) => {
                groupInput.value = v;
            });
        });
        nameGroupRow.appendChild(nameInput);
        nameGroupRow.appendChild(groupInput);
        nameGroupRow.appendChild(mkEl('div', {
            cls: 'menu_button menu_button_icon fa-solid fa-maximize editor_maximize',
            title: '放大编辑',
            attr: { 'data-for': 'ctm-edit-css', 'data-tab': '1' },
        }));

        const taRow = mkEl('div', { cls: 'flex-container flexnowrap gap5', style: 'align-items:flex-start' });
        const cssTA = mkEl('textarea', { id: 'ctm-edit-css', cls: 'text_pole monospace flex1' });
        cssTA.rows = 8;
        cssTA.placeholder = '/* CSS 代码 */';
        cssTA.value = tpl?.css || '';
        cssTA.style.resize = 'vertical';
        taRow.appendChild(cssTA);

        const btnRow = mkEl('div', { cls: 'flex-container gap5' });
        const saveBtn = mkEl('div', {
            cls: 'menu_button flex1',
            text: '保存',
            on: {
                click: (e) => {
                    e.stopPropagation();
                    const name = nameInput.value.trim();
                    const css = cssTA.value;
                    const gName = groupInput.value.trim();
                    if (!name) {
                        notifyCtm('warning', '请输入模板名称');
                        nameInput.focus();
                        return;
                    }
                    const themeBindings = isNew ? [] : tpl.themeBindings || [];
                    const list = loadTemplates();
                    if (isNew) {
                        const newTpl = { id: genTemplateId(), name, css, enabled: false, themeBindings };
                        if (gName) newTpl.group = gName;
                        list.push(newTpl);
                        saveTemplates(list);
                    } else {
                        const i = list.findIndex((x) => x.id === editingId);
                        if (i >= 0) {
                            const oldCss = list[i].css || '';
                            const cssChanged = oldCss.trim() !== String(css).trim();
                            const wasBaked = getBakedTemplateIds().has(editingId);
                            list[i].name = name;
                            list[i].css = css;
                            list[i].themeBindings = themeBindings;
                            if (gName) list[i].group = gName;
                            else delete list[i].group;
                            saveTemplates(list);
                            invalidateBakedCache();
                            let deferred = false;
                            if (wasBaked && cssChanged) {
                                if (syncBakedCss(oldCss, css)) {
                                    if (triggerNativeSaveTheme()) {
                                        deferred = true;
                                        notifyCtm('success', '已同步更新填充进主题的 CSS');
                                    }
                                } else {
                                    notifyCtm('warning', `「${name}」已融进当前主题，但没能自动定位到对应位置，请手动核对主题 CSS`);
                                }
                            }
                            if (deferred) {
                                const syncedId = list[i].id;
                                setTimeout(() => {
                                    invalidateBakedCache();
                                    const t2 = loadTemplates().find((x) => x.id === syncedId);
                                    if (t2) applyTplState(t2);
                                    if (editingId === null) renderCtmUi();
                                }, 0);
                            } else {
                                invalidateBakedCache();
                                applyTplState(list[i]);
                            }
                        }
                    }
                    editingId = null;
                    renderCtmUi();
                },
            },
        });
        const cancelBtn = mkEl('div', {
            cls: 'menu_button flex1',
            text: '取消',
            on: {
                click: (e) => {
                    e.stopPropagation();
                    editingId = null;
                    renderCtmUi();
                },
            },
        });
        btnRow.appendChild(saveBtn);
        btnRow.appendChild(cancelBtn);
        editEl.appendChild(nameGroupRow);
        editEl.appendChild(taRow);
        editEl.appendChild(btnRow);
        return;
    }

    editEl.style.display = 'none';
    listEl.style.display = '';
    if (toolbarEl) toolbarEl.style.display = '';
    renderToolbar();
    listEl.innerHTML = '';

    if (!templates.length) {
        listEl.appendChild(mkEl('div', { cls: 'ctm-empty', text: '暂无模板，点击「新建」或从文件导入' }));
        updateCtmStatus();
        return;
    }

    const { ungrouped, groups } = groupTemplates(templates);

    const ungroupZone = mkEl('div', {
        cls: 'ctm-ungroup-zone',
        html: "<i class='fa-solid fa-arrow-up-from-bracket'></i> 拖到此处移出分组",
    });
    ungroupZone.addEventListener('dragover', (e) => {
        e.preventDefault();
        ungroupZone.classList.add('ctm-dragover');
    });
    ungroupZone.addEventListener('dragleave', () => ungroupZone.classList.remove('ctm-dragover'));
    ungroupZone.addEventListener('drop', (e) => {
        e.preventDefault();
        ungroupZone.classList.remove('ctm-dragover');
        const draggedId = e.dataTransfer.getData('text/plain');
        if (draggedId && !draggedId.startsWith('group:')) ungroupTemplate(draggedId);
    });
    listEl.appendChild(ungroupZone);

    for (const tpl of ungrouped) {
        listEl.appendChild(renderItem(tpl));
    }

    const savedOrder = loadGroupOrder();
    const existingGroupNames = [...groups.keys()];
    const orderedGroups = savedOrder.filter((g) => groups.has(g));
    existingGroupNames.forEach((g) => {
        if (!orderedGroups.includes(g)) orderedGroups.push(g);
    });
    if (JSON.stringify(orderedGroups) !== JSON.stringify(savedOrder)) {
        saveGroupOrder(orderedGroups);
    }

    orderedGroups.forEach((gName) => {
        const gtpls = groups.get(gName) || [];
        if (!gtpls.length) return;
        const gIsCollapsed = collapsedGroups.has(gName);
        const groupDiv = mkEl('div', { cls: 'ctm-group' });
        const gHeader = mkEl('div', {
            cls: 'ctm-group-header flex-container flexnowrap alignitemscenter gap5',
        });
        gHeader.dataset.group = gName;

        const gNameArea = mkEl('div', {
            cls: 'flex1 flex-container flexnowrap alignitemscenter gap5',
            style: 'min-width:0;cursor:pointer;',
        });
        if (!batchMode) {
            gNameArea.appendChild(mkEl('i', { cls: 'fa-solid fa-grip-vertical ctm-drag-handle', title: '拖拽分组排序' }));
        }
        gNameArea.appendChild(mkEl('i', { cls: 'fa-solid fa-folder', style: 'opacity:.7;font-size:.85em;' }));
        gNameArea.appendChild(mkEl('span', {
            cls: 'ctm-group-name',
            text: gName,
            style: 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;',
        }));
        gHeader.appendChild(gNameArea);

        const gOn = gtpls.filter((t) => t.enabled === true).length;
        const gCount = mkEl('span', {
            cls: 'ctm-group-count',
            text: gOn + '/' + gtpls.length,
            title: `本组已启用 ${gOn} 个 / 共 ${gtpls.length} 个`,
        });

        const gEndChevron = mkEl('i', {
            cls: 'fa-solid fa-chevron-down ctm-group-chevron',
            style: `font-size:.75em;opacity:.7;cursor:pointer;padding:4px;transition:transform .2s;${gIsCollapsed ? 'transform:rotate(-90deg);' : ''}`,
        });

        if (!batchMode) {
            const gFill = mkEl('div', {
                cls: 'menu_button menu_button_icon fa-solid fa-fill-drip ctm-action-btn',
                title: '把本组所有模板填充写入当前主题',
                on: {
                    click: (e) => {
                        e.stopPropagation();
                        confirmPopup(`把分组「${gName}」里的全部模板 CSS 直接填充写入当前主题并保存？`).then((ok) => {
                            if (!ok) return;
                            if (fillGroup(gName)) notifyCtm('success', `分组「${gName}」已填充进主题`);
                        });
                    },
                },
            });
            const gRename = mkEl('div', {
                cls: 'menu_button menu_button_icon fa-solid fa-pen ctm-action-btn',
                title: '重命名分组',
                on: {
                    click: (e) => {
                        e.stopPropagation();
                        showGroupPrompt(gName, (newName) => {
                            if (!newName || newName === gName) return;
                            const list = loadTemplates();
                            list.forEach((t) => {
                                if (t.group === gName) t.group = newName;
                            });
                            if (collapsedGroups.has(gName)) {
                                collapsedGroups.delete(gName);
                                collapsedGroups.add(newName);
                                saveCollapsedGroups(collapsedGroups);
                            }
                            saveTemplates(list);
                            renderCtmUi();
                        });
                    },
                },
            });
            const gDisband = mkEl('div', {
                cls: 'menu_button menu_button_icon fa-solid fa-folder-minus ctm-action-btn',
                title: '解散分组',
                on: {
                    click: (e) => {
                        e.stopPropagation();
                        confirmPopup(`解散分组「${gName}」？分组里的模板会变回未分组状态，模板本身不会被删除。`).then((ok) => {
                            if (!ok) return;
                            const list = loadTemplates();
                            list.forEach((t) => {
                                if (t.group === gName) delete t.group;
                            });
                            saveTemplates(list);
                            renderCtmUi();
                        });
                    },
                },
            });
            const gBind = mkEl('div', {
                cls: 'menu_button menu_button_icon fa-solid fa-link ctm-action-btn',
                title: '批量绑定本组主题',
                on: {
                    click: (e) => {
                        e.stopPropagation();
                        showBatchBindPrompt(gtpls.map((t) => t.id), renderCtmUi);
                    },
                },
            });
            const gActionsWrap = mkEl('span', {
                cls: 'ctm-actions-inline',
                style: 'display:none;align-items:center;gap:3px;',
            });
            gActionsWrap.appendChild(gBind);
            gActionsWrap.appendChild(gFill);
            gActionsWrap.appendChild(gDisband);
            const gMore = mkEl('div', {
                cls: 'menu_button menu_button_icon fa-solid fa-ellipsis ctm-action-btn',
                title: '更多操作',
                on: {
                    click: (e) => {
                        e.stopPropagation();
                        stDoc.querySelectorAll('.ctm-actions-inline').forEach((w) => {
                            w.style.display = 'none';
                        });
                        stDoc.querySelectorAll('.ctm-more-hidden').forEach((bEl) => bEl.classList.remove('ctm-more-hidden'));
                        gActionsWrap.style.display = 'inline-flex';
                        gMore.classList.add('ctm-more-hidden');
                        const collapse = (ev) => {
                            if (!gHeader.contains(ev.target)) {
                                gActionsWrap.style.display = 'none';
                                gMore.classList.remove('ctm-more-hidden');
                                stDoc.removeEventListener('click', collapse, true);
                                stDoc.removeEventListener('touchstart', collapse, true);
                            }
                        };
                        setTimeout(() => {
                            stDoc.addEventListener('click', collapse, true);
                            stDoc.addEventListener('touchstart', collapse, true);
                        }, 0);
                    },
                },
            });
            const gAllOn = gtpls.every((t) => t.enabled === true);
            const gToggle = mkEl('div', {
                cls: 'menu_button menu_button_icon fa-solid ctm-action-btn ctm-action-toggle ' + (gAllOn ? 'fa-toggle-on' : 'fa-toggle-off'),
                title: gAllOn ? '关闭整个分组' : '启用整个分组',
                style: gAllOn ? 'color:var(--SmartThemeValidColor,#4caf50);' : 'opacity:0.5;',
                on: {
                    click: (e) => {
                        e.stopPropagation();
                        const cur = loadTemplates().filter((t) => t.group === gName);
                        const nowAllOn = cur.length > 0 && cur.every((t) => t.enabled === true);
                        setGroupEnabled(gName, !nowAllOn);
                    },
                },
            });
            gHeader.appendChild(gRename);
            gHeader.appendChild(gActionsWrap);
            gHeader.appendChild(gMore);
            gHeader.appendChild(gCount);
            gHeader.appendChild(gToggle);
        } else {
            gHeader.appendChild(gCount);
        }

        gHeader.appendChild(gEndChevron);
        gHeader.draggable = !batchMode;
        gHeader.addEventListener('dragstart', (e) => {
            if (batchMode) return;
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', 'group:' + gName);
            gHeader.classList.add('ctm-dragging');
        });
        gHeader.addEventListener('dragend', () => gHeader.classList.remove('ctm-dragging'));
        gHeader.addEventListener('dragover', (e) => {
            if (batchMode) return;
            e.preventDefault();
            const rect = gHeader.getBoundingClientRect();
            const after = e.clientY - rect.top > rect.height / 2;
            gHeader.classList.remove('ctm-dragover', 'ctm-dragover-top');
            gHeader.classList.add(after ? 'ctm-dragover' : 'ctm-dragover-top');
            if (collapsedGroups.has(gName) && !gHeader._expandTimer) {
                gHeader._expandTimer = setTimeout(() => {
                    collapsedGroups.delete(gName);
                    saveCollapsedGroups(collapsedGroups);
                    gItems.style.display = '';
                    gEndChevron.style.transform = '';
                    gHeader._expandTimer = null;
                }, 500);
            }
        });
        gHeader.addEventListener('dragleave', () => {
            gHeader.classList.remove('ctm-dragover', 'ctm-dragover-top');
            if (gHeader._expandTimer) {
                clearTimeout(gHeader._expandTimer);
                gHeader._expandTimer = null;
            }
        });
        gHeader.addEventListener('drop', (e) => {
            if (batchMode) return;
            e.preventDefault();
            gHeader.classList.remove('ctm-dragover', 'ctm-dragover-top');
            if (gHeader._expandTimer) {
                clearTimeout(gHeader._expandTimer);
                gHeader._expandTimer = null;
            }
            const data = e.dataTransfer.getData('text/plain');
            if (!data) return;
            const rect = gHeader.getBoundingClientRect();
            const after = e.clientY - rect.top > rect.height / 2;
            if (data.startsWith('group:')) {
                const fromG = data.slice(6);
                if (fromG && fromG !== gName) reorderGroup(fromG, gName, after);
                return;
            }
            if (after) dropIntoGroup(data, gName);
            else dropAboveGroup(data, gName);
        });

        groupDiv.appendChild(gHeader);
        const gItems = mkEl('div', { cls: 'ctm-group-items' });
        if (gIsCollapsed) gItems.style.display = 'none';
        for (const tpl of gtpls) gItems.appendChild(renderItem(tpl));
        groupDiv.appendChild(gItems);
        listEl.appendChild(groupDiv);

        const toggleGroupCollapse = (e) => {
            e.stopPropagation();
            e.preventDefault();
            const nowCollapsed = !collapsedGroups.has(gName);
            if (nowCollapsed) collapsedGroups.add(gName);
            else collapsedGroups.delete(gName);
            saveCollapsedGroups(collapsedGroups);
            gItems.style.display = nowCollapsed ? 'none' : '';
            gEndChevron.style.transform = nowCollapsed ? 'rotate(-90deg)' : '';
        };
        gNameArea.addEventListener('click', toggleGroupCollapse);
        gEndChevron.addEventListener('click', toggleGroupCollapse);
    });

    applySearchFilter();
    updateCtmStatus();
}

function createOrGetContentEl() {
    const stDoc = getStDoc();
    let contentDiv = stDoc.getElementById(CTM_CONTENT_ID);
    if (!contentDiv) {
        contentDiv = mkEl('div', {
            id: CTM_CONTENT_ID,
            cls: 'inline-drawer-content',
            style: 'display:none',
        });
        contentDiv.appendChild(mkEl('div', { id: 'ctm-toolbar' }));
        contentDiv.appendChild(mkEl('div', { id: 'ctm-list' }));
        contentDiv.appendChild(mkEl('div', {
            id: 'ctm-edit-panel',
            cls: 'flex-container flexFlowColumn',
            style: 'display:none',
        }));
    }
    return contentDiv;
}

export function mountNativeCtmDrawer() {
    const stDoc = getStDoc();
    injectCtmStyles();
    collapsedGroups = loadCollapsedGroups();
    setEngineMutatedCallback(() => {
        if (editingId === null) renderCtmUi();
    });

    const anchor = stDoc.getElementById('CustomCSS-block');
    if (!anchor) return false;

    let block = stDoc.getElementById(CTM_BLOCK_ID);
    if (!block) {
        block = mkEl('div', {
            id: CTM_BLOCK_ID,
            cls: 'inline-drawer wide100p flexFlowColumn',
        });
        const hdr = mkEl('div', {
            cls: 'inline-drawer-toggle inline-drawer-header standoutHeader',
        });
        const titleWrap = mkEl('div', {
            cls: 'flex1 flex-container alignitemscenter',
            style: 'min-width:0;gap:8px;',
        });
        titleWrap.appendChild(mkEl('b', { text: 'CSS 模板' }));
        titleWrap.appendChild(mkEl('span', {
            id: 'ctm-status',
            style: 'font-size:.85em;opacity:.75;margin-left:auto;padding-left:8px;font-weight:normal;text-align:right;color:var(--SmartThemeEmColor);',
        }));
        hdr.appendChild(titleWrap);
        hdr.appendChild(mkEl('div', {
            id: 'ctm-chevron',
            cls: 'inline-drawer-icon fa-solid fa-circle-chevron-down down',
        }));
        block.appendChild(hdr);

        const contentDiv = createOrGetContentEl();
        if (!isModalOpen()) {
            block.appendChild(contentDiv);
        }
        anchor.insertAdjacentElement('afterend', block);

        hdr.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            // 若浮窗正开着，点击原生抽屉时先归位
            if (isModalOpen()) {
                closeCtmModal();
            }
            drawerCollapsed = !drawerCollapsed;
            if (!drawerCollapsed) {
                resetDrawerGroups();
                renderCtmUi();
            }
            applyDrawerCollapse();
        });
    }

    applyDrawerCollapse();
    renderCtmUi();
    initTouchDrag();
    return true;
}

function bindModalHeaderDrag(headerEl, dialogEl) {
    const stWin = getStWin();
    const stDoc = getStDoc();
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    const onStart = (e) => {
        if (e.target && (e.target.tagName === 'BUTTON' || e.target.closest('button'))) return;
        const point = e.touches ? e.touches[0] : e;
        const rect = dialogEl.getBoundingClientRect();
        dragging = true;
        startX = point.clientX;
        startY = point.clientY;
        origLeft = rect.left;
        origTop = rect.top;
        dialogEl.style.transform = 'none';
        dialogEl.style.left = origLeft + 'px';
        dialogEl.style.top = origTop + 'px';
        stDoc.addEventListener('mousemove', onMove);
        stDoc.addEventListener('mouseup', onEnd);
        stDoc.addEventListener('touchmove', onMove, { passive: false });
        stDoc.addEventListener('touchend', onEnd);
    };

    const onMove = (e) => {
        if (!dragging) return;
        if (e.cancelable) e.preventDefault();
        const point = e.touches ? e.touches[0] : e;
        const dx = point.clientX - startX;
        const dy = point.clientY - startY;
        const vw = stWin.innerWidth || window.innerWidth;
        const vh = stWin.innerHeight || window.innerHeight;
        const maxLeft = Math.max(8, vw - dialogEl.offsetWidth - 8);
        const maxTop = Math.max(8, vh - 48);
        const nextLeft = Math.min(Math.max(8, origLeft + dx), maxLeft);
        const nextTop = Math.min(Math.max(8, origTop + dy), maxTop);
        dialogEl.style.left = nextLeft + 'px';
        dialogEl.style.top = nextTop + 'px';
        modalDialogPos.left = nextLeft;
        modalDialogPos.top = nextTop;
    };

    const onEnd = () => {
        dragging = false;
        stDoc.removeEventListener('mousemove', onMove);
        stDoc.removeEventListener('mouseup', onEnd);
        stDoc.removeEventListener('touchmove', onMove);
        stDoc.removeEventListener('touchend', onEnd);
    };

    headerEl.addEventListener('mousedown', onStart);
    headerEl.addEventListener('touchstart', onStart, { passive: true });
}

function ensureCtmModalDom() {
    const stDoc = getStDoc();
    injectCtmStyles();
    let overlay = stDoc.getElementById(CTM_MODAL_OVERLAY_ID);
    if (!overlay) {
        overlay = mkEl('div', { id: CTM_MODAL_OVERLAY_ID });
        const dialog = mkEl('div', { id: CTM_MODAL_DIALOG_ID });

        const header = mkEl('div', { cls: 'ctm-modal-header', title: '按住标题栏可拖拽窗口位置' });
        const titleWrap = mkEl('div', { cls: 'ctm-modal-title-wrap' });
        titleWrap.appendChild(mkEl('span', {
            cls: 'ctm-modal-title',
            html: '<i class="fa-solid fa-layer-group"></i> CSS 模板管理',
        }));
        titleWrap.appendChild(mkEl('span', {
            id: 'ctm-modal-status-pill',
            cls: 'ctm-modal-status-pill',
            text: '未应用模板',
        }));
        header.appendChild(titleWrap);

        const headerActions = mkEl('div', { cls: 'ctm-modal-header-actions' });
        headerActions.appendChild(createToolboxThemeModeButtonEl());

        const closeBtn = mkEl('button', {
            cls: 'ctm-modal-close',
            html: '<i class="fa-solid fa-xmark"></i>',
            title: '关闭窗口',
            attr: { type: 'button' },
            on: { click: () => closeCtmModal() },
        });
        headerActions.appendChild(closeBtn);
        header.appendChild(headerActions);
        dialog.appendChild(header);

        const navBar = createToolboxNavBarEl('css-templates');
        if (navBar) dialog.appendChild(navBar);

        const body = mkEl('div', { id: CTM_MODAL_BODY_ID });
        dialog.appendChild(body);
        overlay.appendChild(dialog);
        (stDoc.body || stDoc.documentElement).appendChild(overlay);
        bindModalHeaderDrag(header, dialog);
    }
    return overlay;
}

export function openCtmModal() {
    const stDoc = getStDoc();
    collapsedGroups = loadCollapsedGroups();
    setEngineMutatedCallback(() => {
        if (editingId === null) renderCtmUi();
    });

    const overlay = ensureCtmModalDom();
    const dialog = stDoc.getElementById(CTM_MODAL_DIALOG_ID);
    if (dialog && modalDialogPos.left !== null && modalDialogPos.top !== null) {
        dialog.style.transform = 'none';
        dialog.style.left = modalDialogPos.left + 'px';
        dialog.style.top = modalDialogPos.top + 'px';
    }

    // 每次打开刷新顶部统一导航栏（保持启用状态与状态条最新）
    const existingNav = dialog && dialog.querySelector('.stbc-toolbox-nav-wrap');
    if (existingNav) {
        const freshNav = createToolboxNavBarEl('css-templates');
        if (freshNav) existingNav.replaceWith(freshNav);
    }

    const body = stDoc.getElementById(CTM_MODAL_BODY_ID);
    const contentDiv = createOrGetContentEl();
    if (body && contentDiv.parentNode !== body) {
        body.appendChild(contentDiv);
    }
    contentDiv.style.display = 'block';
    overlay.classList.add('ctm-modal-open');

    invalidateBakedCache();
    renderCtmUi();
    initTouchDrag();
}

export function closeCtmModal() {
    const stDoc = getStDoc();
    const overlay = stDoc.getElementById(CTM_MODAL_OVERLAY_ID);
    if (overlay) overlay.classList.remove('ctm-modal-open');

    // 将 #ctm-content 归位到原生 #ctm-block 抽屉中（保证方案 2A 双向无冲突）
    const block = stDoc.getElementById(CTM_BLOCK_ID);
    const contentDiv = stDoc.getElementById(CTM_CONTENT_ID);
    if (block && contentDiv && contentDiv.parentNode !== block) {
        block.appendChild(contentDiv);
    }
    applyDrawerCollapse();
}

export function addTemplateFromMemo({ name, css, group = '来自笔记' }) {
    const cleanCss = String(css || '').trim();
    if (!cleanCss) {
        notifyCtm('warning', '该笔记内容为空，无法存为 CSS 模板');
        return null;
    }
    const cleanName = String(name || '').trim() || '未命名笔记模板';
    const list = loadTemplates();
    const newTpl = {
        id: genTemplateId(),
        name: cleanName,
        css: cleanCss,
        enabled: false,
        themeBindings: [],
    };
    if (group && String(group).trim()) {
        newTpl.group = String(group).trim();
    }
    list.push(newTpl);
    saveTemplates(list);
    if (editingId === null) renderCtmUi();
    notifyCtm('success', `已将「${cleanName}」存为 CSS 模板（分组：${newTpl.group || '未分组'}）`);
    return newTpl;
}

export function isCtmEditing() {
    return editingId !== null;
}

export function resetCtmUiState() {
    editingId = null;
    batchMode = false;
    batchSel.clear();
    searchQuery = '';
    drawerCollapsed = true;
}
