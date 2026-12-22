// 悬浮窗收纳边栏 - 点选拾取模式（指哪收哪，兼容各种第三方悬浮球）
import { getStDoc, getStWin, notify } from '../shared/env.js';
import {
    createDockItemFromElement,
    findMatchingDockItemForElement,
    isExcludedElement,
    reconcileCapturedElements,
    resolveOutermostFloatingHost,
} from './scanner.js';
import { dockRuntime, saveDockConfig } from './storage.js';
import { renderFloatingDock } from './dock-ui.js';

const PICKER_BANNER_ID = 'stbc-dock-picker-banner';
const PICKER_HIGHLIGHT_ID = 'stbc-dock-picker-highlight';

export function stopFloatingPicker() {
    if (typeof dockRuntime.pickerCleanup === 'function') {
        try { dockRuntime.pickerCleanup(); } catch (e) {}
    }
    dockRuntime.pickerCleanup = null;
    dockRuntime.pickerActive = false;

    const stDoc = getStDoc();
    [PICKER_BANNER_ID, PICKER_HIGHLIGHT_ID].forEach((id) => {
        const el = stDoc.getElementById(id);
        if (el && el.parentNode) el.parentNode.removeChild(el);
    });
}

export function startFloatingPicker({ onPicked, onCancel } = {}) {
    stopFloatingPicker();

    const stDoc = getStDoc();
    const stWin = getStWin();
    if (!stDoc.body) return;

    dockRuntime.pickerActive = true;

    const banner = stDoc.createElement('div');
    banner.id = PICKER_BANNER_ID;
    banner.innerHTML = `
        <span>请直接点击屏幕上要收纳的悬浮球</span>
        <button type="button" id="stbc-dock-picker-cancel">取消</button>
    `;
    stDoc.body.appendChild(banner);

    const highlight = stDoc.createElement('div');
    highlight.id = PICKER_HIGHLIGHT_ID;
    stDoc.body.appendChild(highlight);

    const updateHighlight = (target) => {
        const host = resolveOutermostFloatingHost(target);
        if (!host || isExcludedElement(host)) {
            highlight.style.display = 'none';
            return;
        }
        const rect = host.getBoundingClientRect();
        if (rect.width < 10 || rect.height < 10) {
            highlight.style.display = 'none';
            return;
        }
        highlight.style.display = 'block';
        highlight.style.left = `${Math.max(0, rect.left - 3)}px`;
        highlight.style.top = `${Math.max(0, rect.top - 3)}px`;
        highlight.style.width = `${rect.width + 6}px`;
        highlight.style.height = `${rect.height + 6}px`;
    };

    const onPointerMove = (e) => {
        if (!dockRuntime.pickerActive) return;
        const target = e.target;
        if (target && banner.contains(target)) {
            highlight.style.display = 'none';
            return;
        }
        updateHighlight(target);
    };

    const onCaptureClick = (e) => {
        if (!dockRuntime.pickerActive) return;
        const target = e.target;
        if (target && banner.contains(target)) {
            if (target.closest && target.closest('#stbc-dock-picker-cancel')) {
                e.preventDefault();
                e.stopPropagation();
                stopFloatingPicker();
                if (typeof onCancel === 'function') onCancel();
            }
            return;
        }

        e.preventDefault();
        e.stopPropagation();
        if (typeof e.stopImmediatePropagation === 'function') {
            e.stopImmediatePropagation();
        }

        const host = resolveOutermostFloatingHost(target);
        if (!host || isExcludedElement(host)) {
            notify('warning', '该区域属于酒馆核心界面，无法作为悬浮球收纳');
            return;
        }

        const existed = findMatchingDockItemForElement(host);
        if (existed) {
            if (!existed.enabled) {
                existed.enabled = true;
                saveDockConfig();
                reconcileCapturedElements();
                renderFloatingDock();
            }
            notify('info', `「${existed.name}」已经在收纳边栏中`);
            stopFloatingPicker();
            if (typeof onPicked === 'function') onPicked(existed);
            return;
        }

        const newItem = createDockItemFromElement(host, target);
        if (!newItem) {
            notify('warning', '未能识别该元素的稳定特征，请尝试点选其外层按钮');
            return;
        }

        const nextItems = [...(dockRuntime.config.items || []), newItem];
        saveDockConfig({ items: nextItems, expanded: true });
        reconcileCapturedElements();
        renderFloatingDock();
        notify('success', `已将「${newItem.name}」收纳到侧边栏`);

        stopFloatingPicker();
        if (typeof onPicked === 'function') onPicked(newItem);
    };

    const onKeyDown = (e) => {
        if (e.key === 'Escape') {
            stopFloatingPicker();
            if (typeof onCancel === 'function') onCancel();
        }
    };

    stDoc.addEventListener('pointermove', onPointerMove, true);
    stDoc.addEventListener('click', onCaptureClick, true);
    stWin.addEventListener('keydown', onKeyDown, true);

    dockRuntime.pickerCleanup = () => {
        stDoc.removeEventListener('pointermove', onPointerMove, true);
        stDoc.removeEventListener('click', onCaptureClick, true);
        stWin.removeEventListener('keydown', onKeyDown, true);
    };
}
