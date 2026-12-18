import { getStDoc } from '../shared/env.js';
import { applyTplState, refreshAllEnabled } from './engine.js';
import {
    getAllThemeOptions,
    getCurrentThemeRaw,
    getStPopupHost,
    loadTemplates,
    notifyCtm,
    saveTemplates,
} from './storage.js';

export function mkEl(tag, o = {}) {
    const stDoc = getStDoc();
    const el = stDoc.createElement(tag);
    if (o.id) el.id = o.id;
    if (o.cls) el.className = o.cls;
    if (o.title) el.title = o.title;
    if (o.text) el.textContent = o.text;
    if (o.html) el.innerHTML = o.html;
    if (o.style) el.style.cssText = o.style;
    if (o.attr) Object.entries(o.attr).forEach(([k, v]) => el.setAttribute(k, v));
    if (o.on) Object.entries(o.on).forEach(([ev, fn]) => el.addEventListener(ev, fn));
    return el;
}

export function askImportConflict(count) {
    const ST = getStPopupHost();
    const wrap = mkEl('div', {
        style: 'display:flex;flex-direction:column;gap:10px;text-align:left;',
    });
    wrap.appendChild(mkEl('h4', { text: '导入冲突处理', style: 'margin:0;text-align:center;' }));
    wrap.appendChild(mkEl('div', {
        cls: 'ctm-modal-desc',
        text: `检测到 ${count} 个模板与现有模板 ID 相同，请选择处理方式：`,
    }));

    if (!ST || typeof ST.callGenericPopup !== 'function') {
        const overwrite = window.confirm(`检测到 ${count} 个模板 ID 冲突。\n点「确定」覆盖现有模板，点「取消」保留两份。`);
        return Promise.resolve(overwrite ? 'overwrite' : 'duplicate');
    }

    return new Promise((resolve) => {
        let choice = 'cancel';
        const btnOverwrite = mkEl('div', {
            cls: 'menu_button ctm-modal-fullbtn',
            text: '覆盖现有模板',
            on: {
                click: () => {
                    choice = 'overwrite';
                    const okBtn = wrap.closest('.popup')?.querySelector('.popup-button-ok');
                    if (okBtn) okBtn.click();
                },
            },
        });
        const btnDup = mkEl('div', {
            cls: 'menu_button ctm-modal-fullbtn',
            text: '保留两份（新生成 ID）',
            on: {
                click: () => {
                    choice = 'duplicate';
                    const okBtn = wrap.closest('.popup')?.querySelector('.popup-button-ok');
                    if (okBtn) okBtn.click();
                },
            },
        });
        wrap.appendChild(btnOverwrite);
        wrap.appendChild(btnDup);

        ST.callGenericPopup(wrap, ST.POPUP_TYPE.CONFIRM, '', {
            okButton: '覆盖现有',
            cancelButton: '取消',
        }).then((res) => {
            if (res === ST.POPUP_RESULT.AFFIRMATIVE) {
                resolve(choice === 'cancel' ? 'overwrite' : choice);
            } else {
                resolve('cancel');
            }
        });
    });
}

export function showGroupPrompt(initial, cb) {
    const ST = getStPopupHost();
    const list = loadTemplates();
    const allGroups = [...new Set(list.map((t) => t.group).filter(Boolean))];
    const wrap = mkEl('div', {
        style: 'display:flex;flex-direction:column;gap:10px;text-align:left;',
    });
    wrap.appendChild(mkEl('h4', { text: '设置分组', style: 'margin:0;text-align:center;' }));
    wrap.appendChild(mkEl('div', {
        cls: 'ctm-modal-desc',
        text: '输入新分组名或点击下方已有分组；留空表示移出分组。',
    }));

    const input = mkEl('input', {
        cls: 'text_pole',
        attr: { type: 'text', placeholder: '输入分组名称（留空＝未分组）' },
        style: 'margin:0;',
    });
    input.value = initial || '';
    wrap.appendChild(input);

    if (allGroups.length) {
        const chips = mkEl('div', { cls: 'ctm-chips' });
        const paint = () => {
            const cur = input.value.trim();
            chips.querySelectorAll('.ctm-chip').forEach((c) => {
                c.classList.toggle('ctm-chip-active', c.dataset.g === cur);
            });
        };
        allGroups.forEach((g) => {
            const chip = mkEl('div', { cls: 'ctm-chip', attr: { 'data-g': g } });
            chip.appendChild(mkEl('i', { cls: 'fa-solid fa-folder' }));
            chip.appendChild(mkEl('span', { text: g }));
            chip.addEventListener('click', (e) => {
                e.stopPropagation();
                input.value = input.value.trim() === g ? '' : g;
                paint();
            });
            chips.appendChild(chip);
        });
        input.addEventListener('input', paint);
        wrap.appendChild(chips);
        paint();
    }

    if (!ST || typeof ST.callGenericPopup !== 'function') {
        const val = window.prompt('请输入分组名称（留空则取消分组）：', initial || '');
        if (val !== null) cb(val.trim());
        return;
    }

    ST.callGenericPopup(wrap, ST.POPUP_TYPE.CONFIRM, '', {
        okButton: '确定',
        cancelButton: '取消',
    }).then((result) => {
        if (result === ST.POPUP_RESULT.AFFIRMATIVE) cb(input.value.trim());
    });
}

function buildThemeBindList(themes, initialCheckedSet) {
    const bindListEl = mkEl('div', { cls: 'ctm-bind-list' });
    if (!themes.length) {
        bindListEl.appendChild(mkEl('span', { text: '未检测到美化主题', style: 'font-size:.85em;opacity:.6' }));
        return bindListEl;
    }

    const makeThemeLabel = (th) => {
        const lbl = mkEl('label');
        const cb = mkEl('input');
        cb.type = 'checkbox';
        cb.value = th.value;
        cb.checked = initialCheckedSet.has(th.value);
        lbl.appendChild(cb);
        lbl.appendChild(mkEl('span', { text: th.label || th.value }));
        return lbl;
    };

    const makeSection = (title, arr, startCollapsed) => {
        const sec = mkEl('div', { cls: 'ctm-bind-section' });
        const body = mkEl('div', { cls: 'ctm-bind-section-body' });
        const chevron = mkEl('i', {
            cls: 'fa-solid fa-chevron-down',
            style: 'font-size:.75em;transition:transform .2s;',
        });
        const header = mkEl('div', { cls: 'ctm-bind-section-header' });
        header.appendChild(chevron);
        header.appendChild(mkEl('span', { text: `${title} (${arr.length})` }));
        arr.forEach((th) => body.appendChild(makeThemeLabel(th)));
        sec._collapsed = !!startCollapsed;
        const paint = () => {
            body.style.display = sec._collapsed ? 'none' : '';
            chevron.style.transform = sec._collapsed ? 'rotate(-90deg)' : '';
        };
        header.addEventListener('click', () => {
            sec._collapsed = !sec._collapsed;
            paint();
        });
        paint();
        sec._body = body;
        sec._chevron = chevron;
        sec._paint = paint;
        sec.appendChild(header);
        sec.appendChild(body);
        return sec;
    };

    const boundThemes = themes.filter((th) => initialCheckedSet.has(th.value));
    const unboundThemes = themes.filter((th) => !initialCheckedSet.has(th.value));
    if (boundThemes.length) bindListEl.appendChild(makeSection('已绑定', boundThemes, false));
    if (unboundThemes.length) bindListEl.appendChild(makeSection('未绑定', unboundThemes, boundThemes.length > 0));
    return bindListEl;
}

export function showBindPrompt(id, onAfterSave) {
    const ST = getStPopupHost();
    const list = loadTemplates();
    const tpl = list.find((x) => x.id === id);
    if (!tpl) return;
    const themes = getAllThemeOptions();
    const curTheme = getCurrentThemeRaw();
    const curSet = new Set(tpl.themeBindings || []);

    const wrap = mkEl('div', { style: 'display:flex;flex-direction:column;gap:12px;text-align:left;' });
    wrap.appendChild(mkEl('h4', { text: '绑定主题', style: 'margin:0;text-align:center;' }));
    wrap.appendChild(mkEl('div', {
        cls: 'ctm-modal-desc',
        text: '勾选后此模板只在选中的主题下生效；一个都不勾＝全局生效。',
    }));

    const bindCurBtn = mkEl('div', { cls: 'menu_button ctm-modal-fullbtn' });
    const search = mkEl('input', {
        cls: 'text_pole',
        attr: { type: 'text', placeholder: '搜索主题...' },
        style: 'margin:0;',
    });
    const bindListEl = buildThemeBindList(themes, curSet);

    const findCb = (val) =>
        Array.from(bindListEl.querySelectorAll('input[type=checkbox]')).find((cb) => cb.value === val) || null;

    const updateBindCurBtn = () => {
        const cb = findCb(curTheme);
        const bound = !!(cb && cb.checked);
        bindCurBtn.textContent = '';
        if (!curTheme) {
            bindCurBtn.appendChild(mkEl('i', { cls: 'fa-solid fa-triangle-exclamation' }));
            bindCurBtn.append(' 当前未选择主题');
        } else {
            bindCurBtn.appendChild(mkEl('i', { cls: bound ? 'fa-solid fa-circle-check' : 'fa-solid fa-thumbtack' }));
            bindCurBtn.append(' ' + (bound ? '已绑定当前主题：' : '绑定到当前主题：'));
            bindCurBtn.appendChild(mkEl('span', { text: curTheme }));
        }
        bindCurBtn.style.opacity = curTheme ? '1' : '0.5';
        bindCurBtn.classList.toggle('ctm-baked', bound);
    };

    bindCurBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!curTheme) return;
        const cb = findCb(curTheme);
        if (cb) {
            cb.checked = !cb.checked;
            updateBindCurBtn();
        }
    });

    bindListEl.addEventListener('change', updateBindCurBtn);
    search.addEventListener('input', () => {
        const q = search.value.trim().toLowerCase();
        bindListEl.querySelectorAll('.ctm-bind-section').forEach((sec) => {
            if (q) {
                sec._body.style.display = '';
                sec._chevron.style.transform = '';
            } else {
                sec._paint();
            }
        });
        bindListEl.querySelectorAll('label').forEach((l) => {
            l.style.display = !q || l.textContent.toLowerCase().includes(q) ? '' : 'none';
        });
    });

    updateBindCurBtn();
    wrap.appendChild(bindCurBtn);
    if (themes.length) wrap.appendChild(search);
    wrap.appendChild(bindListEl);

    const apply = () => {
        const l = loadTemplates();
        const t = l.find((x) => x.id === id);
        if (!t) return;
        t.themeBindings = Array.from(bindListEl.querySelectorAll('input[type=checkbox]:checked')).map((cb) => cb.value);
        saveTemplates(l);
        applyTplState(t);
        if (typeof onAfterSave === 'function') onAfterSave();
    };

    if (!ST || typeof ST.callGenericPopup !== 'function') {
        notifyCtm('warning', '弹窗不可用，绑定操作已取消');
        return;
    }

    ST.callGenericPopup(wrap, ST.POPUP_TYPE.CONFIRM, '', {
        okButton: '保存',
        cancelButton: '取消',
    }).then((result) => {
        if (result === ST.POPUP_RESULT.AFFIRMATIVE) apply();
    });
}

export function showBatchBindPrompt(ids, onAfterSave) {
    const ST = getStPopupHost();
    const list = loadTemplates();
    const sel = list.filter((x) => ids.includes(x.id));
    if (!sel.length) return;
    const themes = getAllThemeOptions();
    const curTheme = getCurrentThemeRaw();
    const commonSet = new Set(
        themes
            .filter((th) => sel.every((t) => Array.isArray(t.themeBindings) && t.themeBindings.includes(th.value)))
            .map((th) => th.value)
    );

    const wrap = mkEl('div', { style: 'display:flex;flex-direction:column;gap:12px;text-align:left;' });
    wrap.appendChild(mkEl('h4', { text: `批量绑定主题 (${sel.length} 个模板)`, style: 'margin:0;text-align:center;' }));
    wrap.appendChild(mkEl('div', {
        cls: 'ctm-modal-desc',
        text: '保存后将把所选模板的主题绑定统一更新为以下勾选结果；全部不勾＝全局生效。',
    }));

    const bindCurBtn = mkEl('div', { cls: 'menu_button ctm-modal-fullbtn' });
    const search = mkEl('input', {
        cls: 'text_pole',
        attr: { type: 'text', placeholder: '搜索主题...' },
        style: 'margin:0;',
    });
    const bindListEl = buildThemeBindList(themes, commonSet);

    const findCb = (val) =>
        Array.from(bindListEl.querySelectorAll('input[type=checkbox]')).find((cb) => cb.value === val) || null;

    const updateBindCurBtn = () => {
        const cb = findCb(curTheme);
        const bound = !!(cb && cb.checked);
        bindCurBtn.textContent = '';
        if (!curTheme) {
            bindCurBtn.appendChild(mkEl('i', { cls: 'fa-solid fa-triangle-exclamation' }));
            bindCurBtn.append(' 当前未选择主题');
        } else {
            bindCurBtn.appendChild(mkEl('i', { cls: bound ? 'fa-solid fa-circle-check' : 'fa-solid fa-thumbtack' }));
            bindCurBtn.append(' ' + (bound ? '已绑定当前主题：' : '绑定到当前主题：'));
            bindCurBtn.appendChild(mkEl('span', { text: curTheme }));
        }
        bindCurBtn.style.opacity = curTheme ? '1' : '0.5';
        bindCurBtn.classList.toggle('ctm-baked', bound);
    };

    bindCurBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!curTheme) return;
        const cb = findCb(curTheme);
        if (cb) {
            cb.checked = !cb.checked;
            updateBindCurBtn();
        }
    });

    bindListEl.addEventListener('change', updateBindCurBtn);
    search.addEventListener('input', () => {
        const q = search.value.trim().toLowerCase();
        bindListEl.querySelectorAll('.ctm-bind-section').forEach((sec) => {
            if (q) {
                sec._body.style.display = '';
                sec._chevron.style.transform = '';
            } else {
                sec._paint();
            }
        });
        bindListEl.querySelectorAll('label').forEach((l) => {
            l.style.display = !q || l.textContent.toLowerCase().includes(q) ? '' : 'none';
        });
    });

    updateBindCurBtn();
    wrap.appendChild(bindCurBtn);
    if (themes.length) wrap.appendChild(search);
    wrap.appendChild(bindListEl);

    const apply = () => {
        const chosen = Array.from(bindListEl.querySelectorAll('input[type=checkbox]:checked')).map((cb) => cb.value);
        const l = loadTemplates();
        l.forEach((t) => {
            if (ids.includes(t.id)) t.themeBindings = chosen.slice();
        });
        saveTemplates(l);
        refreshAllEnabled();
        if (typeof onAfterSave === 'function') onAfterSave();
    };

    if (!ST || typeof ST.callGenericPopup !== 'function') {
        notifyCtm('warning', '弹窗不可用，批量绑定操作已取消');
        return;
    }

    ST.callGenericPopup(wrap, ST.POPUP_TYPE.CONFIRM, '', {
        okButton: '保存',
        cancelButton: '取消',
    }).then((result) => {
        if (result === ST.POPUP_RESULT.AFFIRMATIVE) apply();
    });
}
