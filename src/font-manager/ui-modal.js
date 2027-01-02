import { getStDoc, getStWin, notify } from '../shared/env.js';
import {
    createMinimizedPillEl,
    createQuickInvertIconBtnEl,
    createToolboxNavBarEl,
    createToolboxThemeModeButtonEl,
} from '../shared/toolbox.js';
import { escapeHtml } from '../shared/utils.js';
import { FM_DIALOG_ID, FM_MODAL_ID } from './constants.js';
import { fmState } from './state.js';
import {
    deleteLocalFontFromIndexedDB,
    getFontDisplayName,
    handleExportFontPack,
    mountOnlineImportUrls,
    mountSingleLocalFontToPage,
    processImportedBackupData,
    saveBaseListsToStorage,
    saveCurrentSettingsToStorage,
    saveLocalFontToIndexedDB,
} from './storage.js';
import {
    applyAllTypographyAndFonts,
    applySchemeObject,
    detectEffectiveNativeTypography,
    findMatchedSchemeForTheme,
    getAvailableTavernThemes,
    getCurrentTavernThemeName,
    getEffectiveFontName,
    resetLayoutToDefault,
} from './typography.js';
import { injectFontManagerUiStyles } from './ui-styles.js';

function bindHeaderDrag(headerEl, dialogEl) {
    const stWin = getStWin();
    const stDoc = getStDoc();
    let dragging = false;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    function onStart(e) {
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
    }

    function onMove(e) {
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
        fmState.dialogPos.left = nextLeft;
        fmState.dialogPos.top = nextTop;
    }

    function onEnd() {
        dragging = false;
        stDoc.removeEventListener('mousemove', onMove);
        stDoc.removeEventListener('mouseup', onEnd);
        stDoc.removeEventListener('touchmove', onMove);
        stDoc.removeEventListener('touchend', onEnd);
    }

    headerEl.addEventListener('mousedown', onStart);
    headerEl.addEventListener('touchstart', onStart, { passive: true });
}

export function isFontManagerModalOpen() {
    const stDoc = getStDoc();
    const overlay = stDoc.getElementById(FM_MODAL_ID);
    return Boolean(overlay && overlay.classList.contains('fm-open'));
}

export function minimizeFontManagerModal() {
    const stDoc = getStDoc();
    const overlay = stDoc.getElementById(FM_MODAL_ID);
    if (overlay && overlay.classList.contains('fm-open')) {
        overlay.classList.add('fm-minimized');
    }
}

export function restoreFontManagerModal() {
    const stDoc = getStDoc();
    const overlay = stDoc.getElementById(FM_MODAL_ID);
    if (overlay) {
        overlay.classList.remove('fm-minimized');
        overlay.classList.add('fm-open');
    }
}

export function closeFontManagerModal() {
    const stDoc = getStDoc();
    fmState.renamingFontKey = null;
    const overlay = stDoc.getElementById(FM_MODAL_ID);
    if (overlay) {
        overlay.classList.remove('fm-open');
        overlay.classList.remove('fm-minimized');
    }
}

function ensureModalDOM() {
    const stDoc = getStDoc();
    injectFontManagerUiStyles();
    let overlay = stDoc.getElementById(FM_MODAL_ID);
    if (!overlay) {
        overlay = stDoc.createElement('div');
        overlay.id = FM_MODAL_ID;
        const pill = createMinimizedPillEl({
            id: 'fm-restore-pill',
            iconClass: 'fa-solid fa-font',
            label: '字体管理',
            onRestore: () => {
                restoreFontManagerModal();
                renderFontManagerModalContent();
            },
        });
        overlay.appendChild(pill);
        const dialog = stDoc.createElement('div');
        dialog.id = FM_DIALOG_ID;
        overlay.appendChild(dialog);
        (stDoc.body || stDoc.documentElement).appendChild(overlay);
    }
    return overlay;
}

function isSchemeCurrentlyActive(sc) {
    if (!sc) return false;
    if (fmState.activeSchemeId && fmState.activeSchemeId === sc.id) return true;
    return false;
}

function toggleThemeLinkForScheme(targetScheme, themeName, shouldCheck) {
    const clean = (themeName || '').trim();
    if (!clean) return;
    if (shouldCheck) {
        fmState.schemes.forEach((s) => {
            if (s.id !== targetScheme.id && Array.isArray(s.linkedThemes)) {
                s.linkedThemes = s.linkedThemes.filter((t) => t !== clean);
            }
        });
        if (!targetScheme.linkedThemes.includes(clean)) {
            targetScheme.linkedThemes.push(clean);
        }
    } else {
        targetScheme.linkedThemes = targetScheme.linkedThemes.filter((t) => t !== clean);
    }
    saveBaseListsToStorage();
    saveCurrentSettingsToStorage();
    const curTheme = getCurrentTavernThemeName();
    const matched = findMatchedSchemeForTheme(curTheme);
    if (matched) {
        applySchemeObject(matched, true);
    }
    renderFontManagerModalContent();
}

function createSliderBlock(opts) {
    const stDoc = getStDoc();
    const {
        fieldKey = '',
        label,
        unit,
        min,
        max,
        step,
        defaultVal,
        currentVal,
        isLocked = false,
        onToggleLock = null,
        onChange,
        zeroLabel = '',
        presets = null,
        hintText = '',
    } = opts;

    const effectiveMin = Number.isFinite(defaultVal) ? Math.min(min, defaultVal) : min;
    const effectiveMax = Number.isFinite(defaultVal) ? Math.max(max, defaultVal) : max;

    const resolveDisplayVal = (v) => (v !== null && v !== undefined && !isNaN(v) ? Number(v) : Number(defaultVal));
    const formatDisplay = (v) => {
        const numeric = resolveDisplayVal(v);
        if (zeroLabel && numeric === 0) return zeroLabel;
        return numeric + unit;
    };

    let locked = Boolean(isLocked);

    const block = stDoc.createElement('div');
    block.className = 'fm-slider-block' + (locked ? ' is-locked' : '');

    const head = stDoc.createElement('div');
    head.className = 'fm-slider-head';

    const titleWrap = stDoc.createElement('span');
    titleWrap.className = 'fm-slider-title-wrap';

    const lockBtn = stDoc.createElement('button');
    lockBtn.type = 'button';
    lockBtn.className = 'fm-lock-btn' + (locked ? ' is-locked' : '');
    const syncLockVisual = () => {
        lockBtn.classList.toggle('is-locked', locked);
        lockBtn.innerHTML = locked ? '<i class="fa-solid fa-lock"></i>' : '<i class="fa-solid fa-lock-open"></i>';
        lockBtn.title = locked ? '已锁定此项（点击解锁）' : '点击锁定此项，防止误触滑动';
        block.classList.toggle('is-locked', locked);
        range.disabled = locked;
        num.disabled = locked;
        defBtn.disabled = locked;
        block.querySelectorAll('.fm-preset-chip').forEach((chip) => {
            chip.disabled = locked;
        });
    };

    const lbl = stDoc.createElement('span');
    lbl.textContent = label;
    titleWrap.appendChild(lockBtn);
    titleWrap.appendChild(lbl);

    const isUntouchedInit = currentVal === null || currentVal === undefined || isNaN(currentVal);
    const valTag = stDoc.createElement('span');
    valTag.className = 'fm-val-tag' + (isUntouchedInit ? ' is-default-val' : '');
    valTag.textContent = formatDisplay(currentVal);
    head.appendChild(titleWrap);
    head.appendChild(valTag);
    block.appendChild(head);

    const row = stDoc.createElement('div');
    row.className = 'fm-slider-row';

    const range = stDoc.createElement('input');
    range.type = 'range';
    range.className = 'fm-range';
    range.min = String(effectiveMin);
    range.max = String(effectiveMax);
    range.step = String(step);
    range.value = String(resolveDisplayVal(currentVal));

    const num = stDoc.createElement('input');
    num.type = 'number';
    num.className = 'fm-input fm-num-mini' + (isUntouchedInit ? ' is-default-val' : '');
    num.min = String(effectiveMin);
    num.max = String(effectiveMax);
    num.step = String(step);
    num.value = String(resolveDisplayVal(currentVal));

    const defBtn = stDoc.createElement('button');
    defBtn.type = 'button';
    defBtn.className = 'fm-btn';
    defBtn.textContent = '重置';

    const syncDefaultStyle = (isDefault) => {
        valTag.classList.toggle('is-default-val', Boolean(isDefault));
        num.classList.toggle('is-default-val', Boolean(isDefault));
    };

    const syncPresetChips = (val) => {
        if (!presets) return;
        block.querySelectorAll('.fm-preset-chip').forEach((chip) => {
            const pVal = chip.getAttribute('data-preset-val');
            const isMatch = (pVal === 'null' && (val === null || val === undefined)) ||
                (pVal !== 'null' && val !== null && val !== undefined && Math.abs(Number(pVal) - Number(val)) < 0.001);
            chip.classList.toggle('is-active', isMatch);
        });
    };

    lockBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        locked = !locked;
        syncLockVisual();
        if (typeof onToggleLock === 'function') {
            onToggleLock(fieldKey, locked);
        }
    };

    defBtn.onclick = () => {
        if (locked) return;
        num.value = String(defaultVal);
        range.value = String(defaultVal);
        valTag.textContent = formatDisplay(null);
        syncDefaultStyle(true);
        syncPresetChips(null);
        onChange(null);
    };

    range.addEventListener('input', () => {
        if (locked) return;
        const v = parseFloat(range.value);
        num.value = String(v);
        valTag.textContent = formatDisplay(v);
        syncDefaultStyle(false);
        syncPresetChips(v);
        onChange(v);
    });

    num.addEventListener('change', () => {
        if (locked) return;
        const v = parseFloat(num.value);
        if (isNaN(v)) {
            num.value = String(defaultVal);
            range.value = String(defaultVal);
            valTag.textContent = formatDisplay(null);
            syncDefaultStyle(true);
            syncPresetChips(null);
            onChange(null);
        } else {
            range.value = String(v);
            valTag.textContent = formatDisplay(v);
            syncDefaultStyle(false);
            syncPresetChips(v);
            onChange(v);
        }
    });

    row.appendChild(range);
    row.appendChild(num);
    row.appendChild(defBtn);
    block.appendChild(row);

    if (Array.isArray(presets) && presets.length > 0) {
        const chipsWrap = stDoc.createElement('div');
        chipsWrap.className = 'fm-preset-chips';
        presets.forEach((p) => {
            const chip = stDoc.createElement('button');
            chip.type = 'button';
            chip.className = 'fm-preset-chip';
            chip.setAttribute('data-preset-val', p.value === null ? 'null' : String(p.value));
            chip.textContent = p.label;
            chip.onclick = () => {
                if (locked) return;
                if (p.value === null) {
                    num.value = String(defaultVal);
                    range.value = String(defaultVal);
                    valTag.textContent = formatDisplay(null);
                    syncDefaultStyle(true);
                    syncPresetChips(null);
                    onChange(null);
                } else {
                    num.value = String(p.value);
                    range.value = String(p.value);
                    valTag.textContent = formatDisplay(p.value);
                    syncDefaultStyle(false);
                    syncPresetChips(p.value);
                    onChange(p.value);
                }
            };
            chipsWrap.appendChild(chip);
        });
        block.appendChild(chipsWrap);
        syncPresetChips(currentVal);
    }

    if (hintText) {
        const hint = stDoc.createElement('div');
        hint.className = 'fm-hint-note';
        hint.textContent = hintText;
        block.appendChild(hint);
    }

    syncLockVisual();
    return block;
}

function handleImportPackFile(event) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const parsed = JSON.parse(e.target.result);
            await processImportedBackupData(parsed, () => {
                applyAllTypographyAndFonts();
                renderFontManagerModalContent();
            });
        } catch (err) {
            console.error('[ST-betterCSS][FontManager] Error parsing font pack file:', err);
            notify('error', '无法解析字体包文件，请确认是有效的 .json 备份文件。');
        }
        event.target.value = '';
    };
    reader.onerror = () => {
        notify('error', '读取字体包文件时发生错误。');
        event.target.value = '';
    };
    reader.readAsText(file);
}

export function renderFontManagerModalContent() {
    const stDoc = getStDoc();
    const dialog = stDoc.getElementById(FM_DIALOG_ID);
    if (!dialog) return;

    const prevBody = dialog.querySelector('.fm-body');
    const prevBodyScrollTop = prevBody ? prevBody.scrollTop : 0;
    const prevFontScroll = dialog.querySelector('.fm-font-scroll');
    const prevFontScrollTop = prevFontScroll ? prevFontScroll.scrollTop : 0;
    const prevThemeGrid = dialog.querySelector('.fm-theme-grid');
    const prevThemeGridScrollTop = prevThemeGrid ? prevThemeGrid.scrollTop : 0;

    dialog.innerHTML = '';

    if (fmState.dialogPos.left !== null && fmState.dialogPos.top !== null) {
        dialog.style.transform = 'none';
        dialog.style.left = fmState.dialogPos.left + 'px';
        dialog.style.top = fmState.dialogPos.top + 'px';
    }

    const currentThemeName = getCurrentTavernThemeName();
    const matchedScheme = findMatchedSchemeForTheme(currentThemeName);
    const effFont = getEffectiveFontName();

    // 1. 可拖拽顶部栏
    const header = stDoc.createElement('div');
    header.className = 'fm-header';
    header.title = '按住标题栏可拖拽窗口位置';

    const headerLeft = stDoc.createElement('div');
    headerLeft.className = 'fm-header-left';
    const title = stDoc.createElement('h3');
    title.className = 'fm-title';
    title.appendChild(createQuickInvertIconBtnEl('fa-solid fa-font'));
    const titleText = stDoc.createElement('span');
    titleText.textContent = '字体管理';
    title.appendChild(titleText);
    headerLeft.appendChild(title);

    const statusBadge = stDoc.createElement('span');
    statusBadge.className = 'fm-status-pill';
    const statusText = matchedScheme ? '方案:' + matchedScheme.name : effFont.fontName ? getFontDisplayName(effFont.fontName) : '原生';
    statusBadge.textContent = currentThemeName + ' · ' + statusText;
    headerLeft.appendChild(statusBadge);
    header.appendChild(headerLeft);

    const headerActions = stDoc.createElement('div');
    headerActions.className = 'fm-header-actions';
    headerActions.appendChild(createToolboxThemeModeButtonEl());

    const minBtn = stDoc.createElement('button');
    minBtn.type = 'button';
    minBtn.className = 'fm-minimize-btn';
    minBtn.title = '最小化窗口';
    minBtn.innerHTML = '<i class="fa-solid fa-minus"></i>';
    minBtn.onclick = minimizeFontManagerModal;
    headerActions.appendChild(minBtn);

    const closeBtn = stDoc.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'fm-close-btn';
    closeBtn.title = '关闭窗口';
    closeBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    closeBtn.onclick = closeFontManagerModal;
    headerActions.appendChild(closeBtn);

    header.appendChild(headerActions);
    dialog.appendChild(header);
    bindHeaderDrag(header, dialog);

    // 1.5 统一工具箱顶部 4 模块切换栏
    const navBarEl = createToolboxNavBarEl('font-manager');
    if (navBarEl) dialog.appendChild(navBarEl);

    // 2. 长滚动主体区
    const body = stDoc.createElement('div');
    body.className = 'fm-body';

    // -------- 区块 1：全局兜底字体 --------
    const fbCard = stDoc.createElement('div');
    fbCard.className = 'fm-card';
    const fbBar = stDoc.createElement('div');
    fbBar.className = 'fm-sec-bar';
    fbBar.style.marginBottom = '5px';

    const fbLabel = stDoc.createElement('label');
    fbLabel.style.cssText = 'display:inline-flex;align-items:center;gap:5px;font-size:12.5px;font-weight:700;cursor:pointer;';
    const fbCheck = stDoc.createElement('input');
    fbCheck.type = 'checkbox';
    fbCheck.className = 'fm-chk';
    fbCheck.checked = Boolean(fmState.globalFallbackEnabled);
    fbCheck.onchange = (e) => {
        fmState.globalFallbackEnabled = e.target.checked;
        saveCurrentSettingsToStorage();
        applyAllTypographyAndFonts();
        renderFontManagerModalContent();
    };
    const fbTxt = stDoc.createElement('span');
    fbTxt.textContent = '兜底字体（切到无方案主题时使用）';
    fbLabel.appendChild(fbCheck);
    fbLabel.appendChild(fbTxt);
    fbBar.appendChild(fbLabel);
    fbCard.appendChild(fbBar);

    const fbSelect = stDoc.createElement('select');
    fbSelect.className = 'fm-select';
    const defFbOpt = stDoc.createElement('option');
    defFbOpt.value = '';
    defFbOpt.textContent = fmState.globalFallbackEnabled ? '-- 选择兜底字体 --' : '-- 未开启兜底字体 --';
    fbSelect.appendChild(defFbOpt);
    fmState.importedFonts.forEach((fn) => {
        const o = stDoc.createElement('option');
        o.value = fn;
        o.textContent = getFontDisplayName(fn);
        if (fmState.globalFallbackFont === fn) o.selected = true;
        fbSelect.appendChild(o);
    });
    fbSelect.onchange = (e) => {
        fmState.globalFallbackFont = e.target.value;
        if (e.target.value && !fmState.globalFallbackEnabled) {
            fmState.globalFallbackEnabled = true;
        }
        saveCurrentSettingsToStorage();
        applyAllTypographyAndFonts();
        renderFontManagerModalContent();
    };
    fbCard.appendChild(fbSelect);

    const perfDiv = stDoc.createElement('div');
    perfDiv.className = 'fm-sub-divider';
    fbCard.appendChild(perfDiv);

    const perfLabel = stDoc.createElement('label');
    perfLabel.style.cssText = 'display:flex;align-items:center;gap:6px;font-size:12px;font-weight:700;cursor:pointer;';
    const perfCheck = stDoc.createElement('input');
    perfCheck.type = 'checkbox';
    perfCheck.className = 'fm-chk';
    perfCheck.checked = Boolean(fmState.lightweightPerfMode);
    perfCheck.onchange = (e) => {
        fmState.lightweightPerfMode = Boolean(e.target.checked);
        saveCurrentSettingsToStorage();
        applyAllTypographyAndFonts();
        notify(
            'info',
            fmState.lightweightPerfMode
                ? '已开启轻量继承性能模式：长对话流式生成将大幅降低样式重算开销'
                : '已切回强力全局覆盖模式'
        );
    };
    const perfTxt = stDoc.createElement('span');
    perfTxt.textContent = '轻量继承性能模式（百楼以上流式输出防卡推荐）';
    perfLabel.appendChild(perfCheck);
    perfLabel.appendChild(perfTxt);
    fbCard.appendChild(perfLabel);

    const perfHint = stDoc.createElement('div');
    perfHint.className = 'fm-hint-note';
    perfHint.textContent = '开启后改用容器级继承替代全页面通配匹配，大幅减轻流式打字卡顿；若个别顽固主题局部未换上字体，关闭即可。';
    fbCard.appendChild(perfHint);

    body.appendChild(fbCard);

    // -------- 区块 2：字体库与导入新字体 --------
    const fontCard = stDoc.createElement('div');
    fontCard.className = 'fm-card';
    const fontTopBar = stDoc.createElement('div');
    fontTopBar.className = 'fm-sec-bar';
    const fontTitleWrap = stDoc.createElement('div');
    fontTitleWrap.className = 'fm-sec-title-wrap';
    const fontTitle = stDoc.createElement('h4');
    fontTitle.className = 'fm-sec-title';
    fontTitle.textContent = `字体库 (${fmState.importedFonts.length})`;
    const fontHint = stDoc.createElement('span');
    fontHint.className = 'fm-sec-summary';
    fontHint.textContent = '长按可改名';
    fontTitleWrap.appendChild(fontTitle);
    fontTitleWrap.appendChild(fontHint);
    fontTopBar.appendChild(fontTitleWrap);

    if (fmState.config.activeFont) {
        const clearFontBtn = stDoc.createElement('button');
        clearFontBtn.type = 'button';
        clearFontBtn.className = 'fm-btn fm-btn-danger';
        clearFontBtn.textContent = `停用 (${getFontDisplayName(fmState.config.activeFont)})`;
        clearFontBtn.onclick = () => {
            fmState.config.activeFont = '';
            fmState.globalConfig.activeFont = '';
            fmState.activeSchemeId = null;
            fmState.wasAutoLinkedScheme = false;
            saveCurrentSettingsToStorage();
            applyAllTypographyAndFonts();
            renderFontManagerModalContent();
        };
        fontTopBar.appendChild(clearFontBtn);
    }
    fontCard.appendChild(fontTopBar);

    const fontScroll = stDoc.createElement('div');
    fontScroll.className = 'fm-font-scroll';
    if (fmState.importedFonts.length === 0) {
        const emptyF = stDoc.createElement('div');
        emptyF.style.cssText = 'font-size:11.5px;color:var(--fm-text-sub);text-align:center;padding:8px;';
        emptyF.textContent = '尚未导入字体，请在下方导入本地或在线字体。';
        fontScroll.appendChild(emptyF);
    } else {
        fmState.importedFonts.forEach((fontName) => {
            const displayName = getFontDisplayName(fontName);
            const isCurrentActive = fmState.config.activeFont === fontName;
            const isFallback = fmState.globalFallbackEnabled && fmState.globalFallbackFont === fontName;
            const localMeta = fmState.localFonts.find((f) => f.fontName === fontName);
            const isRenaming = fmState.renamingFontKey === fontName;

            const row = stDoc.createElement('div');
            row.className = 'fm-font-row' + (isCurrentActive ? ' active-row' : '') + (isRenaming ? ' is-renaming' : '');

            if (isRenaming) {
                const renameInp = stDoc.createElement('input');
                renameInp.type = 'text';
                renameInp.className = 'fm-input fm-font-rename-input';
                renameInp.value = displayName;
                renameInp.placeholder = `留空恢复原名 (${fontName})`;

                const commitRename = () => {
                    const nextLabel = renameInp.value.trim();
                    if (!fmState.fontDisplayNames || typeof fmState.fontDisplayNames !== 'object') {
                        fmState.fontDisplayNames = {};
                    }
                    if (!nextLabel || nextLabel === fontName) {
                        delete fmState.fontDisplayNames[fontName];
                    } else {
                        fmState.fontDisplayNames[fontName] = nextLabel;
                    }
                    fmState.renamingFontKey = null;
                    saveBaseListsToStorage();
                    applyAllTypographyAndFonts();
                    renderFontManagerModalContent();
                    notify('success', nextLabel && nextLabel !== fontName ? `已将显示名称修改为「${nextLabel}」` : `已恢复原名称「${fontName}」`);
                };

                const cancelRename = () => {
                    fmState.renamingFontKey = null;
                    renderFontManagerModalContent();
                };

                renameInp.addEventListener('keydown', (ev) => {
                    if (ev.key === 'Enter') {
                        ev.preventDefault();
                        commitRename();
                    } else if (ev.key === 'Escape') {
                        ev.preventDefault();
                        cancelRename();
                    }
                });

                const okBtn = stDoc.createElement('button');
                okBtn.type = 'button';
                okBtn.className = 'fm-btn fm-btn-primary';
                okBtn.textContent = '保存';
                okBtn.onclick = (e) => {
                    e.stopPropagation();
                    commitRename();
                };

                const cancelBtn = stDoc.createElement('button');
                cancelBtn.type = 'button';
                cancelBtn.className = 'fm-btn';
                cancelBtn.textContent = '取消';
                cancelBtn.onclick = (e) => {
                    e.stopPropagation();
                    cancelRename();
                };

                row.appendChild(renameInp);
                row.appendChild(okBtn);
                row.appendChild(cancelBtn);
                fontScroll.appendChild(row);

                setTimeout(() => {
                    try {
                        renameInp.focus();
                        renameInp.select();
                    } catch (e) {}
                }, 10);
                return;
            }

            const aliasNote = displayName !== fontName ? `（原名：${fontName}）` : '';
            row.title = (isCurrentActive ? '当前已启用（点击取消，长按改名）' : '点击启用此字体，长按改名') + aliasNote;

            const preview = stDoc.createElement('div');
            preview.className = 'fm-font-preview';
            preview.style.fontFamily = `"${fontName}", sans-serif`;
            preview.innerHTML =
                `<strong>${escapeHtml(displayName)}</strong> <span style="opacity:0.7;font-size:11.5px;">汉Aa</span>` +
                `<span class="fm-font-tag">${localMeta ? '[本地]' : ''}${isFallback ? '[兜底]' : ''}</span>`;

            let lpTimer = null;
            let lpStartX = 0;
            let lpStartY = 0;
            let lpTriggered = false;

            const cancelLongPress = () => {
                if (lpTimer) {
                    clearTimeout(lpTimer);
                    lpTimer = null;
                }
            };

            row.addEventListener('pointerdown', (e) => {
                if (e.button !== undefined && e.button !== 0) return;
                if (e.target && (e.target.tagName === 'BUTTON' || e.target.closest('button'))) return;
                lpTriggered = false;
                lpStartX = e.clientX || 0;
                lpStartY = e.clientY || 0;
                cancelLongPress();
                lpTimer = setTimeout(() => {
                    lpTimer = null;
                    lpTriggered = true;
                    try {
                        if (navigator && typeof navigator.vibrate === 'function') navigator.vibrate(15);
                    } catch (err) {}
                    fmState.renamingFontKey = fontName;
                    renderFontManagerModalContent();
                }, 480);
            });

            row.addEventListener('pointermove', (e) => {
                if (!lpTimer) return;
                if (Math.abs((e.clientX || 0) - lpStartX) > 8 || Math.abs((e.clientY || 0) - lpStartY) > 8) {
                    cancelLongPress();
                }
            });

            row.addEventListener('pointerup', cancelLongPress);
            row.addEventListener('pointercancel', cancelLongPress);
            row.addEventListener('pointerleave', cancelLongPress);
            row.addEventListener('contextmenu', (e) => {
                if (e.target && (e.target.tagName === 'BUTTON' || e.target.closest('button'))) return;
                e.preventDefault();
            });

            row.onclick = (e) => {
                if (lpTriggered) {
                    lpTriggered = false;
                    e.preventDefault();
                    e.stopPropagation();
                    return;
                }
                if (e.target && (e.target.tagName === 'BUTTON' || e.target.closest('button'))) return;
                const nextFont = isCurrentActive ? '' : fontName;
                fmState.config.activeFont = nextFont;
                fmState.globalConfig.activeFont = nextFont;
                fmState.activeSchemeId = null;
                fmState.wasAutoLinkedScheme = false;
                saveCurrentSettingsToStorage();
                applyAllTypographyAndFonts();
                renderFontManagerModalContent();
            };

            const delBtn = stDoc.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'fm-mini-icon-btn danger';
            delBtn.textContent = '✕';
            delBtn.title = '从字体库移除此字体';
            delBtn.onclick = async (e) => {
                e.stopPropagation();
                cancelLongPress();
                fmState.importedFonts = fmState.importedFonts.filter((fn) => fn !== fontName);
                if (fmState.fontDisplayNames && fmState.fontDisplayNames[fontName]) {
                    delete fmState.fontDisplayNames[fontName];
                }
                if (fmState.renamingFontKey === fontName) fmState.renamingFontKey = null;
                if (fmState.config.activeFont === fontName) fmState.config.activeFont = '';
                if (fmState.globalConfig.activeFont === fontName) fmState.globalConfig.activeFont = '';
                if (fmState.globalFallbackFont === fontName) fmState.globalFallbackFont = '';
                if (localMeta) await deleteLocalFontFromIndexedDB(fontName);
                saveBaseListsToStorage();
                saveCurrentSettingsToStorage();
                applyAllTypographyAndFonts();
                renderFontManagerModalContent();
                notify('info', `已移除字体「${displayName}」`);
            };

            row.appendChild(preview);
            row.appendChild(delBtn);
            fontScroll.appendChild(row);
        });
    }
    fontCard.appendChild(fontScroll);

    const impDivider = stDoc.createElement('div');
    impDivider.className = 'fm-sub-divider';
    fontCard.appendChild(impDivider);

    // 本地字体导入
    const localRow = stDoc.createElement('div');
    localRow.style.marginBottom = '8px';
    const localLabel = stDoc.createElement('div');
    localLabel.style.cssText = 'font-size:11.5px;font-weight:700;margin-bottom:4px;';
    localLabel.textContent = '导入本地字体 (.ttf / .otf / .woff / .woff2)';
    localRow.appendChild(localLabel);

    const filePickLine = stDoc.createElement('div');
    filePickLine.style.cssText = 'display:flex;gap:5px;align-items:center;';

    const hiddenFileInput = stDoc.createElement('input');
    hiddenFileInput.type = 'file';
    hiddenFileInput.accept = '.ttf,.otf,.woff,.woff2,font/*';
    hiddenFileInput.style.display = 'none';

    const pickFileBtn = stDoc.createElement('button');
    pickFileBtn.type = 'button';
    pickFileBtn.className = 'fm-btn';
    pickFileBtn.textContent = fmState.pendingLocalFile ? '重选文件' : '选择文件';
    pickFileBtn.onclick = () => hiddenFileInput.click();

    const localNameInp = stDoc.createElement('input');
    localNameInp.type = 'text';
    localNameInp.className = 'fm-input';
    localNameInp.style.flex = '1';
    localNameInp.placeholder = '输入自定义字体名称...';
    if (fmState.pendingLocalFile) {
        localNameInp.value = fmState.pendingLocalFile.suggestedName || '';
    }

    const confirmLocalBtn = stDoc.createElement('button');
    confirmLocalBtn.type = 'button';
    confirmLocalBtn.className = 'fm-btn fm-btn-primary';
    confirmLocalBtn.textContent = '导入';

    const clearLocalPendingInput = () => {
        fmState.pendingLocalFile = null;
        localNameInp.value = '';
        hiddenFileInput.value = '';
        pickFileBtn.textContent = '选择文件';
    };

    hiddenFileInput.onchange = (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        const baseName = f.name.replace(/\.[^/.]+$/, '');
        fmState.pendingLocalFile = { file: f, suggestedName: baseName };
        localNameInp.value = baseName;
        pickFileBtn.textContent = '重选文件';
    };

    confirmLocalBtn.onclick = () => {
        if (!fmState.pendingLocalFile || !fmState.pendingLocalFile.file) {
            notify('warning', '请先点击「选择文件」挑选字体文件');
            return;
        }
        const finalName = localNameInp.value.trim();
        if (!finalName) {
            notify('warning', '请输入字体名称');
            return;
        }
        const existingDup = fmState.importedFonts.find((fn) => fn.toLowerCase() === finalName.toLowerCase());
        if (existingDup) {
            clearLocalPendingInput();
            notify('warning', `该字体已存在，与「${existingDup}」相同，无需重复导入。`);
            return;
        }
        const file = fmState.pendingLocalFile.file;
        confirmLocalBtn.disabled = true;
        confirmLocalBtn.textContent = '处理中...';
        const reader = new FileReader();
        reader.onload = async (ev) => {
            try {
                const dataUrl = ev.target.result;
                mountSingleLocalFontToPage(finalName, dataUrl, file.name, file.size);
                await saveLocalFontToIndexedDB(finalName, dataUrl, file.name, file.size);
                fmState.config.activeFont = finalName;
                fmState.globalConfig.activeFont = finalName;
                fmState.activeSchemeId = null;
                fmState.wasAutoLinkedScheme = false;
                clearLocalPendingInput();
                saveBaseListsToStorage();
                saveCurrentSettingsToStorage();
                applyAllTypographyAndFonts();
                renderFontManagerModalContent();
                notify('success', `本地字体「${finalName}」已导入并立即生效！`);
            } catch (err) {
                clearLocalPendingInput();
                confirmLocalBtn.disabled = false;
                confirmLocalBtn.textContent = '导入';
                notify('error', '导入本地字体失败: ' + (err.message || err));
            }
        };
        reader.onerror = (err) => {
            clearLocalPendingInput();
            confirmLocalBtn.disabled = false;
            confirmLocalBtn.textContent = '导入';
            notify('error', '读取字体文件出错: ' + (err.message || err));
        };
        reader.readAsDataURL(file);
    };

    filePickLine.appendChild(hiddenFileInput);
    filePickLine.appendChild(pickFileBtn);
    filePickLine.appendChild(localNameInp);
    filePickLine.appendChild(confirmLocalBtn);
    localRow.appendChild(filePickLine);
    fontCard.appendChild(localRow);

    // 在线 CSS @import 导入区
    const cssTitleRow = stDoc.createElement('div');
    cssTitleRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;';
    cssTitleRow.innerHTML =
        `<span style="font-size:11.5px;font-weight:700;">导入在线字体 (CSS @import)</span>` +
        `<a href="https://fonts.zeoseven.com/" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:var(--fm-accent);text-decoration:none;">ZeoSeven字体库 ↗</a>`;
    fontCard.appendChild(cssTitleRow);

    const cssRow = stDoc.createElement('div');
    cssRow.style.cssText = 'display:flex;gap:5px;align-items:center;';
    const cssInp = stDoc.createElement('textarea');
    cssInp.className = 'fm-textarea';
    cssInp.rows = 2;
    cssInp.style.flex = '1';
    cssInp.placeholder = '粘贴 @import url("..."); 及 font-family: "...";';

    const parseCssBtn = stDoc.createElement('button');
    parseCssBtn.type = 'button';
    parseCssBtn.className = 'fm-btn fm-btn-primary';
    parseCssBtn.style.alignSelf = 'stretch';
    parseCssBtn.textContent = '导入';
    parseCssBtn.onclick = () => {
        const raw = cssInp.value.trim();
        if (!raw) return notify('warning', '请先粘贴 CSS @import 代码');
        const importRegex = /@import\s+url\((['"]?)(.*?)\1\)\s*;?/gi;
        const familyRegex = /font-family\s*:\s*(['"]?)([^;'"]+)\1/gi;
        let m;
        const familiesAdded = [];
        const duplicatesFound = [];
        while ((m = importRegex.exec(raw)) !== null) {
            const url = m[2].trim();
            if (url && !fmState.fontImportUrls.includes(url)) {
                fmState.fontImportUrls.push(url);
            }
        }
        while ((m = familyRegex.exec(raw)) !== null) {
            const group = m[2].trim();
            group.split(',').forEach((part) => {
                const clean = part.trim().replace(/^['"]|['"]$/g, '');
                if (clean && !['sans-serif', 'serif', 'monospace', 'cursive', 'system-ui'].includes(clean.toLowerCase())) {
                    const existing = fmState.importedFonts.find((fn) => fn.toLowerCase() === clean.toLowerCase());
                    if (existing) {
                        duplicatesFound.push(existing);
                    } else {
                        fmState.importedFonts.unshift(clean);
                        familiesAdded.push(clean);
                    }
                }
            });
        }
        cssInp.value = '';
        if (familiesAdded.length === 0 && duplicatesFound.length > 0) {
            notify('warning', `该字体已存在，与「${duplicatesFound.join('、')}」相同，无需重复导入。`);
            return;
        }
        mountOnlineImportUrls();
        if (familiesAdded.length > 0) {
            fmState.config.activeFont = familiesAdded[0];
            fmState.globalConfig.activeFont = familiesAdded[0];
            fmState.activeSchemeId = null;
            fmState.wasAutoLinkedScheme = false;
        }
        saveBaseListsToStorage();
        saveCurrentSettingsToStorage();
        applyAllTypographyAndFonts();
        renderFontManagerModalContent();
        let msg = '成功导入字体：' + (familiesAdded.join('、') || '在线样式');
        if (duplicatesFound.length > 0) msg += `（已跳过重复：${duplicatesFound.join('、')}）`;
        notify('success', msg);
    };

    cssRow.appendChild(cssInp);
    cssRow.appendChild(parseCssBtn);
    fontCard.appendChild(cssRow);
    body.appendChild(fontCard);

    // -------- 区块 3：正文排版与 UI 粗细（支持折叠、单项锁定、读取美化真实默认数值） --------
    const cfg = fmState.config;
    const lockedMap = fmState.lockedTypoFields || {};
    const nativeTypo = detectEffectiveNativeTypography();
    const typoKeys = ['bodyFontSize', 'lineHeight', 'letterSpacing', 'bodyTextIndent', 'bodyFontWeight', 'uiFontWeight'];
    const modifiedCount = typoKeys.filter((k) => cfg[k] !== null && cfg[k] !== undefined).length;
    const lockedCount = typoKeys.filter((k) => Boolean(lockedMap[k])).length;

    const layoutCard = stDoc.createElement('div');
    layoutCard.className = 'fm-card';
    const isCollapsed = Boolean(fmState.layoutSectionCollapsed);
    const layoutBar = stDoc.createElement('div');
    layoutBar.className = 'fm-sec-bar fm-sec-collapsible' + (isCollapsed ? ' is-collapsed' : '');
    layoutBar.title = isCollapsed ? '点击展开排版与粗细调节' : '点击折叠排版与粗细调节（防误触）';

    const layoutTitleWrap = stDoc.createElement('div');
    layoutTitleWrap.className = 'fm-sec-title-wrap';
    const layoutChev = stDoc.createElement('i');
    layoutChev.className = 'fa-solid fa-chevron-down fm-sec-chevron';
    const layoutTitle = stDoc.createElement('h4');
    layoutTitle.className = 'fm-sec-title';
    layoutTitle.textContent = '正文排版与 UI 粗细';
    layoutTitleWrap.appendChild(layoutChev);
    layoutTitleWrap.appendChild(layoutTitle);

    const summaryParts = [];
    if (modifiedCount > 0) summaryParts.push(`已调${modifiedCount}`);
    if (lockedCount > 0) summaryParts.push(`锁${lockedCount}`);
    if (isCollapsed || summaryParts.length > 0) {
        const layoutSummary = stDoc.createElement('span');
        layoutSummary.className = 'fm-sec-summary';
        layoutSummary.textContent = summaryParts.length > 0 ? summaryParts.join(' · ') : '已折叠';
        layoutTitleWrap.appendChild(layoutSummary);
    }
    layoutBar.appendChild(layoutTitleWrap);

    const resetLayoutBtn = stDoc.createElement('button');
    resetLayoutBtn.type = 'button';
    resetLayoutBtn.className = 'fm-btn fm-btn-danger';
    resetLayoutBtn.textContent = '↺ 恢复默认布局';
    resetLayoutBtn.onclick = (e) => {
        e.stopPropagation();
        resetLayoutToDefault(false, renderFontManagerModalContent);
    };
    layoutBar.appendChild(resetLayoutBtn);
    layoutCard.appendChild(layoutBar);

    const layoutBody = stDoc.createElement('div');
    layoutBody.className = 'fm-layout-body' + (isCollapsed ? ' is-collapsed' : '');

    layoutBar.onclick = (e) => {
        if (e.target && (e.target.tagName === 'BUTTON' || e.target.closest('button'))) return;
        fmState.layoutSectionCollapsed = !fmState.layoutSectionCollapsed;
        saveCurrentSettingsToStorage();
        renderFontManagerModalContent();
    };

    const handleToggleTypoLock = (fieldKey, nextLocked) => {
        if (!fmState.lockedTypoFields || typeof fmState.lockedTypoFields !== 'object') {
            fmState.lockedTypoFields = {};
        }
        if (nextLocked) {
            fmState.lockedTypoFields[fieldKey] = true;
        } else {
            delete fmState.lockedTypoFields[fieldKey];
        }
        saveCurrentSettingsToStorage();
    };

    layoutBody.appendChild(createSliderBlock({
        fieldKey: 'bodyFontSize',
        label: '正文字号 (.mes_text)',
        unit: 'px',
        min: 10,
        max: 30,
        step: 0.5,
        defaultVal: nativeTypo.bodyFontSize,
        currentVal: cfg.bodyFontSize,
        isLocked: Boolean(lockedMap.bodyFontSize),
        onToggleLock: handleToggleTypoLock,
        onChange: (val) => {
            cfg.bodyFontSize = val;
            fmState.globalConfig.bodyFontSize = val;
            saveCurrentSettingsToStorage();
            applyAllTypographyAndFonts();
        },
    }));

    layoutBody.appendChild(createSliderBlock({
        fieldKey: 'lineHeight',
        label: '正文行间距 (Line Height)',
        unit: '倍',
        min: 1.1,
        max: 2.5,
        step: 0.05,
        defaultVal: nativeTypo.lineHeight,
        currentVal: cfg.lineHeight,
        isLocked: Boolean(lockedMap.lineHeight),
        onToggleLock: handleToggleTypoLock,
        onChange: (val) => {
            cfg.lineHeight = val;
            fmState.globalConfig.lineHeight = val;
            saveCurrentSettingsToStorage();
            applyAllTypographyAndFonts();
        },
    }));

    layoutBody.appendChild(createSliderBlock({
        fieldKey: 'letterSpacing',
        label: '正文字间距 (Letter Spacing)',
        unit: 'em',
        min: -0.05,
        max: 0.25,
        step: 0.01,
        defaultVal: nativeTypo.letterSpacing,
        currentVal: cfg.letterSpacing,
        isLocked: Boolean(lockedMap.letterSpacing),
        onToggleLock: handleToggleTypoLock,
        onChange: (val) => {
            cfg.letterSpacing = val;
            fmState.globalConfig.letterSpacing = val;
            saveCurrentSettingsToStorage();
            applyAllTypographyAndFonts();
        },
    }));

    layoutBody.appendChild(createSliderBlock({
        fieldKey: 'bodyTextIndent',
        label: '正文段首缩进（仅正文纯文本段落）',
        unit: 'em',
        min: 0,
        max: 3,
        step: 0.1,
        defaultVal: nativeTypo.bodyTextIndent,
        currentVal: cfg.bodyTextIndent,
        isLocked: Boolean(lockedMap.bodyTextIndent),
        onToggleLock: handleToggleTypoLock,
        presets: [
            { label: '关闭(不干预)', value: null },
            { label: '0em(顶格)', value: 0 },
            { label: '1.5em', value: 1.5 },
            { label: '2em', value: 2 },
        ],
        hintText: '严格仅作用于 .mes_text 直属无样式纯文本段落；不影响美化卡片、状态栏、居中段落、生图或代码块。「关闭」可彻底交还原美化。',
        onChange: (val) => {
            const normalized = val !== null && val !== undefined && !isNaN(Number(val)) && Number(val) >= 0
                ? Number(val)
                : null;
            cfg.bodyTextIndent = normalized;
            fmState.globalConfig.bodyTextIndent = normalized;
            saveCurrentSettingsToStorage();
            applyAllTypographyAndFonts();
        },
    }));

    layoutBody.appendChild(createSliderBlock({
        fieldKey: 'bodyFontWeight',
        label: '正文字体粗细 (仅正文，独立于 UI)',
        unit: '',
        min: 100,
        max: 900,
        step: 100,
        defaultVal: nativeTypo.bodyFontWeight,
        currentVal: cfg.bodyFontWeight,
        isLocked: Boolean(lockedMap.bodyFontWeight),
        onToggleLock: handleToggleTypoLock,
        onChange: (val) => {
            cfg.bodyFontWeight = val;
            fmState.globalConfig.bodyFontWeight = val;
            saveCurrentSettingsToStorage();
            applyAllTypographyAndFonts();
        },
    }));

    const uiDiv = stDoc.createElement('div');
    uiDiv.className = 'fm-sub-divider';
    layoutBody.appendChild(uiDiv);

    layoutBody.appendChild(createSliderBlock({
        fieldKey: 'uiFontWeight',
        label: 'UI 字体粗细 (仅界面，不影响正文)',
        unit: '',
        min: 100,
        max: 900,
        step: 100,
        defaultVal: nativeTypo.uiFontWeight,
        currentVal: cfg.uiFontWeight,
        isLocked: Boolean(lockedMap.uiFontWeight),
        onToggleLock: handleToggleTypoLock,
        onChange: (val) => {
            cfg.uiFontWeight = val;
            fmState.globalConfig.uiFontWeight = val;
            saveCurrentSettingsToStorage();
            applyAllTypographyAndFonts();
        },
    }));

    layoutCard.appendChild(layoutBody);
    body.appendChild(layoutCard);

    // -------- 区块 4：方案预设与主题联动（支持折叠） --------
    const schemeCard = stDoc.createElement('div');
    schemeCard.className = 'fm-card';
    const isSchemeCollapsed = Boolean(fmState.schemeSectionCollapsed);
    const scBar = stDoc.createElement('div');
    scBar.className = 'fm-sec-bar fm-sec-collapsible' + (isSchemeCollapsed ? ' is-collapsed' : '');
    scBar.title = isSchemeCollapsed ? '点击展开方案预设与主题联动' : '点击折叠方案预设与主题联动';

    const scTitleWrap = stDoc.createElement('div');
    scTitleWrap.className = 'fm-sec-title-wrap';
    const scChev = stDoc.createElement('i');
    scChev.className = 'fa-solid fa-chevron-down fm-sec-chevron';
    const scTitle = stDoc.createElement('h4');
    scTitle.className = 'fm-sec-title';
    scTitle.textContent = '方案预设与主题联动';
    scTitleWrap.appendChild(scChev);
    scTitleWrap.appendChild(scTitle);

    const activeSchemeObj = fmState.schemes.find((sc) => isSchemeCurrentlyActive(sc)) || null;
    if (isSchemeCollapsed || fmState.schemes.length > 0) {
        const scSummary = stDoc.createElement('span');
        scSummary.className = 'fm-sec-summary';
        if (activeSchemeObj) {
            scSummary.textContent = `${activeSchemeObj.name} · ${fmState.schemes.length}个`;
        } else if (fmState.schemes.length > 0) {
            scSummary.textContent = `${fmState.schemes.length}个`;
        } else {
            scSummary.textContent = '已折叠';
        }
        scTitleWrap.appendChild(scSummary);
    }
    scBar.appendChild(scTitleWrap);

    const fontOnlyLbl = stDoc.createElement('label');
    fontOnlyLbl.style.cssText = 'display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--fm-text-sub);cursor:pointer;';
    fontOnlyLbl.onclick = (e) => e.stopPropagation();
    const fontOnlyChk = stDoc.createElement('input');
    fontOnlyChk.type = 'checkbox';
    fontOnlyChk.className = 'fm-chk';
    fontOnlyChk.checked = Boolean(fmState.schemeFontOnly);
    fontOnlyChk.onclick = (e) => e.stopPropagation();
    fontOnlyChk.onchange = (e) => {
        fmState.schemeFontOnly = e.target.checked;
        saveCurrentSettingsToStorage();
    };
    const fontOnlySpan = stDoc.createElement('span');
    fontOnlySpan.textContent = '只启用字体（不改布局）';
    fontOnlyLbl.appendChild(fontOnlyChk);
    fontOnlyLbl.appendChild(fontOnlySpan);
    scBar.appendChild(fontOnlyLbl);
    schemeCard.appendChild(scBar);

    const schemeBody = stDoc.createElement('div');
    schemeBody.className = 'fm-layout-body' + (isSchemeCollapsed ? ' is-collapsed' : '');

    scBar.onclick = (e) => {
        if (e.target && (e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT' || e.target.closest('button, label'))) return;
        fmState.schemeSectionCollapsed = !fmState.schemeSectionCollapsed;
        saveCurrentSettingsToStorage();
        renderFontManagerModalContent();
    };

    const saveRow = stDoc.createElement('div');
    saveRow.style.cssText = 'display:flex;gap:5px;margin-bottom:7px;';
    const nameInput = stDoc.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'fm-input';
    nameInput.style.flex = '1';
    nameInput.placeholder = '输入方案名，保存当前字体与排版...';
    const saveBtn = stDoc.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'fm-btn fm-btn-primary';
    saveBtn.textContent = '+ 保存';
    saveBtn.onclick = () => {
        const name = nameInput.value.trim();
        if (!name) return notify('warning', '请输入方案名称');
        const newScheme = {
            id: 'scheme-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
            name,
            config: Object.assign({}, fmState.config),
            linkedThemes: [],
        };
        fmState.schemes.push(newScheme);
        fmState.activeSchemeId = newScheme.id;
        fmState.linkingSchemeId = newScheme.id;
        fmState.themeSearchQuery = '';
        saveBaseListsToStorage();
        saveCurrentSettingsToStorage();
        nameInput.value = '';
        notify('success', `已保存方案「${name}」，可勾选关联主题`);
        renderFontManagerModalContent();
    };
    saveRow.appendChild(nameInput);
    saveRow.appendChild(saveBtn);
    schemeBody.appendChild(saveRow);

    const schemeList = stDoc.createElement('div');
    schemeList.className = 'fm-scheme-list';
    const allTavernThemes = getAvailableTavernThemes();

    if (fmState.schemes.length === 0) {
        const empty = stDoc.createElement('div');
        empty.style.cssText = 'font-size:11.5px;color:var(--fm-text-sub);text-align:center;padding:6px;';
        empty.textContent = '暂无保存的专属方案（日常直接上方选字体调布局即可自动全局生效）。';
        schemeList.appendChild(empty);
    } else {
        fmState.schemes.forEach((sc) => {
            if (!Array.isArray(sc.linkedThemes)) sc.linkedThemes = [];
            const linkedCount = sc.linkedThemes.length;
            const isLinkingThis = fmState.linkingSchemeId === sc.id;
            const isActiveScheme = isSchemeCurrentlyActive(sc);

            const box = stDoc.createElement('div');
            box.className = 'fm-scheme-box' + (isActiveScheme ? ' active-scheme' : '');

            const row = stDoc.createElement('div');
            row.className = 'fm-scheme-row';

            const info = stDoc.createElement('div');
            info.className = 'fm-scheme-info';
            info.title = `点击直接启用方案「${sc.name}」`;
            info.onclick = () => applySchemeObject(sc, false, renderFontManagerModalContent);

            const nameLine = stDoc.createElement('div');
            nameLine.className = 'fm-scheme-name-line';
            nameLine.textContent = sc.name;

            const subLine = stDoc.createElement('div');
            subLine.className = 'fm-scheme-sub';
            const c = sc.config || {};
            const fLabel = c.activeFont ? getFontDisplayName(c.activeFont) : '默认字体';
            const sLabel = c.bodyFontSize ? c.bodyFontSize + 'px' : '原字号';
            const lhLabel = c.lineHeight ? '·行距' + c.lineHeight : '';
            const indLabel = c.bodyTextIndent !== null && c.bodyTextIndent !== undefined ? '·缩进' + c.bodyTextIndent + 'em' : '';
            subLine.textContent = fLabel + ' · ' + sLabel + lhLabel + indLabel;

            info.appendChild(nameLine);
            info.appendChild(subLine);
            row.appendChild(info);

            const btns = stDoc.createElement('div');
            btns.style.cssText = 'display:flex;align-items:center;gap:4px;flex-shrink:0;';

            const linkBtn = stDoc.createElement('button');
            linkBtn.type = 'button';
            linkBtn.className = 'fm-mini-icon-btn' + (isLinkingThis || linkedCount > 0 ? ' active-link' : '');
            linkBtn.textContent = '🔗' + (linkedCount > 0 ? linkedCount : '');
            linkBtn.title = `关联酒馆主题 (已关联 ${linkedCount} 个)`;
            linkBtn.onclick = (e) => {
                e.stopPropagation();
                fmState.linkingSchemeId = isLinkingThis ? null : sc.id;
                fmState.themeSearchQuery = '';
                fmState.themeFilterOnlyLinked = false;
                renderFontManagerModalContent();
            };

            const overwriteBtn = stDoc.createElement('button');
            overwriteBtn.type = 'button';
            overwriteBtn.className = 'fm-mini-icon-btn';
            overwriteBtn.textContent = '↻';
            overwriteBtn.title = '用当前字体与排版覆盖更新此方案';
            overwriteBtn.onclick = (e) => {
                e.stopPropagation();
                sc.config = Object.assign({}, fmState.config);
                saveBaseListsToStorage();
                saveCurrentSettingsToStorage();
                notify('success', `已更新方案：「${sc.name}」`);
                renderFontManagerModalContent();
            };

            const delBtn = stDoc.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'fm-mini-icon-btn danger';
            delBtn.textContent = '✕';
            delBtn.title = '删除此方案';
            delBtn.onclick = (e) => {
                e.stopPropagation();
                fmState.schemes = fmState.schemes.filter((x) => x.id !== sc.id);
                if (fmState.linkingSchemeId === sc.id) fmState.linkingSchemeId = null;
                if (fmState.activeSchemeId === sc.id) fmState.activeSchemeId = null;
                saveBaseListsToStorage();
                saveCurrentSettingsToStorage();
                renderFontManagerModalContent();
            };

            btns.appendChild(linkBtn);
            btns.appendChild(overwriteBtn);
            btns.appendChild(delBtn);
            row.appendChild(btns);
            box.appendChild(row);

            if (isLinkingThis) {
                const drawer = stDoc.createElement('div');
                drawer.className = 'fm-theme-drawer';

                const filterBar = stDoc.createElement('div');
                filterBar.style.cssText = 'display:flex;align-items:center;gap:4px;flex-wrap:wrap;';

                const searchInp = stDoc.createElement('input');
                searchInp.type = 'text';
                searchInp.className = 'fm-input';
                searchInp.style.cssText = 'flex:1;min-width:100px;';
                searchInp.placeholder = `🔍 搜主题 (${allTavernThemes.length})...`;
                searchInp.value = fmState.themeSearchQuery || '';

                const onlyLinkedBtn = stDoc.createElement('button');
                onlyLinkedBtn.type = 'button';
                onlyLinkedBtn.className = 'fm-btn ' + (fmState.themeFilterOnlyLinked ? 'fm-btn-primary' : '');
                onlyLinkedBtn.textContent = `已选(${sc.linkedThemes.length})`;

                const bindCurBtn = stDoc.createElement('button');
                bindCurBtn.type = 'button';
                bindCurBtn.className = 'fm-btn fm-btn-soft';
                bindCurBtn.textContent = '+当前';
                bindCurBtn.onclick = () => toggleThemeLinkForScheme(sc, currentThemeName, true);

                filterBar.appendChild(searchInp);
                filterBar.appendChild(onlyLinkedBtn);
                filterBar.appendChild(bindCurBtn);
                drawer.appendChild(filterBar);

                const gridContainer = stDoc.createElement('div');
                gridContainer.className = 'fm-theme-grid';
                drawer.appendChild(gridContainer);

                const renderThemeGridItems = () => {
                    gridContainer.innerHTML = '';
                    const q = (fmState.themeSearchQuery || '').trim().toLowerCase();
                    const candidateList = allTavernThemes.slice();
                    if (currentThemeName && !candidateList.includes(currentThemeName)) {
                        candidateList.unshift(currentThemeName);
                    }
                    candidateList.sort((a, b) => {
                        const aChecked = sc.linkedThemes.includes(a) ? 0 : 1;
                        const bChecked = sc.linkedThemes.includes(b) ? 0 : 1;
                        return aChecked - bChecked;
                    });
                    const filtered = candidateList.filter((tName) => {
                        if (fmState.themeFilterOnlyLinked && !sc.linkedThemes.includes(tName)) return false;
                        if (q && tName.toLowerCase().indexOf(q) === -1) return false;
                        return true;
                    });
                    if (filtered.length === 0) {
                        const noMatch = stDoc.createElement('div');
                        noMatch.style.cssText = 'font-size:11px;color:var(--fm-text-sub);padding:4px;';
                        noMatch.textContent = q ? '无匹配主题' : '暂无已关联主题';
                        gridContainer.appendChild(noMatch);
                        return;
                    }
                    filtered.forEach((themeName) => {
                        const isChecked = sc.linkedThemes.includes(themeName);
                        const chip = stDoc.createElement('label');
                        chip.className = 'fm-theme-item' + (isChecked ? ' checked' : '');
                        const chk = stDoc.createElement('input');
                        chk.type = 'checkbox';
                        chk.className = 'fm-chk';
                        chk.checked = isChecked;
                        chk.onchange = (e) => toggleThemeLinkForScheme(sc, themeName, e.target.checked);
                        const span = stDoc.createElement('span');
                        span.textContent = themeName;
                        chip.appendChild(chk);
                        chip.appendChild(span);
                        gridContainer.appendChild(chip);
                    });
                };

                onlyLinkedBtn.onclick = () => {
                    fmState.themeFilterOnlyLinked = !fmState.themeFilterOnlyLinked;
                    onlyLinkedBtn.className = 'fm-btn ' + (fmState.themeFilterOnlyLinked ? 'fm-btn-primary' : '');
                    renderThemeGridItems();
                };

                searchInp.addEventListener('input', (e) => {
                    fmState.themeSearchQuery = e.target.value;
                    renderThemeGridItems();
                });

                renderThemeGridItems();
                if (prevThemeGridScrollTop > 0) {
                    gridContainer.scrollTop = prevThemeGridScrollTop;
                }
                box.appendChild(drawer);
            }
            schemeList.appendChild(box);
        });
    }
    schemeBody.appendChild(schemeList);
    schemeCard.appendChild(schemeBody);
    body.appendChild(schemeCard);
    dialog.appendChild(body);

    if (prevBodyScrollTop > 0) body.scrollTop = prevBodyScrollTop;
    if (prevFontScrollTop > 0) fontScroll.scrollTop = prevFontScrollTop;

    // 3. 底部栏
    const footer = stDoc.createElement('div');
    footer.className = 'fm-footer';

    const leftFoot = stDoc.createElement('div');
    leftFoot.style.cssText = 'display:flex;gap:5px;flex-wrap:wrap;';

    const exportBtn = stDoc.createElement('button');
    exportBtn.type = 'button';
    exportBtn.className = 'fm-btn';
    exportBtn.textContent = '导出备份 (.json)';
    exportBtn.onclick = handleExportFontPack;
    leftFoot.appendChild(exportBtn);

    const packInput = stDoc.createElement('input');
    packInput.type = 'file';
    packInput.accept = '.json,application/json';
    packInput.style.display = 'none';
    packInput.onchange = handleImportPackFile;

    const importBtn = stDoc.createElement('button');
    importBtn.type = 'button';
    importBtn.className = 'fm-btn';
    importBtn.textContent = '导入备份';
    importBtn.onclick = () => packInput.click();
    leftFoot.appendChild(importBtn);
    leftFoot.appendChild(packInput);

    const closeFootBtn = stDoc.createElement('button');
    closeFootBtn.type = 'button';
    closeFootBtn.className = 'fm-btn fm-btn-primary';
    closeFootBtn.textContent = '完成';
    closeFootBtn.onclick = closeFontManagerModal;

    footer.appendChild(leftFoot);
    footer.appendChild(closeFootBtn);
    dialog.appendChild(footer);
}

export function openFontManagerModal() {
    const overlay = ensureModalDOM();
    overlay.classList.remove('fm-minimized');
    renderFontManagerModalContent();
    overlay.classList.add('fm-open');
}
