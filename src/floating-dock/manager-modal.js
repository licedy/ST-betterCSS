// 悬浮窗收纳边栏 - 独立管理弹窗（与四合一美化面板完全解耦）
import { getStDoc, notify } from '../shared/env.js';
import {
    cycleToolboxUiThemeMode,
    getToolboxUiThemeLabel,
    syncPluginUiThemeVars,
} from '../shared/theme-sync.js';
import { escapeHtml } from '../shared/utils.js';
import {
    getVectorIconSvg,
    renderItemIconHtml,
    VECTOR_ICON_KEYS,
    VECTOR_ICONS,
} from './icons.js';
import {
    createDockItemFromElement,
    findTargetElement,
    reconcileCapturedElements,
    restoreOriginalElement,
    scanFloatingCandidates,
    triggerDockedItem,
} from './scanner.js';
import {
    detectDockProfileKey,
    DOCK_PROFILE_DESKTOP,
    DOCK_PROFILE_MOBILE,
    dockRuntime,
    getDockProfile,
    saveDockConfig,
    saveDockProfileConfig,
} from './storage.js';
import { renderFloatingDock } from './dock-ui.js';
import { startFloatingPicker, stopFloatingPicker } from './picker.js';

export const DOCK_MANAGER_OVERLAY_ID = 'stbc-dock-manager-overlay';

let activeTab = 'items'; // 'items' | 'settings'
let editingProfileKey = null; // 'desktop' | 'mobile' | null(跟随当前设备)
let expandedIconPickerUid = null;
let lastScannedCandidates = null;

function getEditingProfileKey() {
    if (editingProfileKey === DOCK_PROFILE_DESKTOP || editingProfileKey === DOCK_PROFILE_MOBILE) {
        return editingProfileKey;
    }
    return detectDockProfileKey();
}

export function syncManagerEditingProfileToCurrentDevice() {
    editingProfileKey = detectDockProfileKey();
}

export function hideFloatingDockManager() {
    stopFloatingPicker();
    const stDoc = getStDoc();
    const el = stDoc.getElementById(DOCK_MANAGER_OVERLAY_ID);
    if (el && el.parentNode) el.parentNode.removeChild(el);
    expandedIconPickerUid = null;
}

export { stopFloatingPicker };

export function openFloatingDockManager(initialTab = '') {
    stopFloatingPicker();
    syncPluginUiThemeVars();
    if (initialTab === 'items' || initialTab === 'settings') {
        activeTab = initialTab;
    }
    editingProfileKey = detectDockProfileKey();
    lastScannedCandidates = null;
    renderManagerModal();
}

function renderCandidatePreviewIcon(cand) {
    if (cand.origIcon && cand.origIcon.kind === 'svg') {
        return `<span class="stbc-dock-icon-wrap">${cand.origIcon.value}</span>`;
    }
    if (cand.origIcon && cand.origIcon.kind === 'fa') {
        return `<span class="stbc-dock-icon-wrap"><i class="${cand.origIcon.value}" aria-hidden="true"></i></span>`;
    }
    return `<span class="stbc-dock-icon-wrap">${getVectorIconSvg(cand.vectorKey || 'puzzle')}</span>`;
}

function buildItemsTabHtml() {
    const cfg = dockRuntime.config;
    const activeProfile = getDockProfile(cfg);
    const items = cfg.items || [];

    const candidatesCardHtml = Array.isArray(lastScannedCandidates) ? `
        <div class="stbc-dm-card">
            <div class="stbc-dm-card-title">
                <span>扫描结果（发现 ${lastScannedCandidates.length} 个悬浮球）</span>
                <button type="button" class="stbc-dm-btn is-sm" data-dm-action="close-scan">收起</button>
            </div>
            ${lastScannedCandidates.length === 0 ? `
                <div class="stbc-dm-hint">暂未自动扫描到其他悬浮球。若目标悬浮球结构特殊，可直接点上方「点选拾取」在屏幕上轻点它。</div>
            ` : `
                <div class="stbc-dm-list">
                    ${lastScannedCandidates.map((cand, idx) => `
                        <div class="stbc-dm-item">
                            <div class="stbc-dm-item-top">
                                <div class="stbc-dm-item-preview" title="图标预览">${renderCandidatePreviewIcon(cand)}</div>
                                <div class="stbc-dm-item-meta">
                                    <div style="font-weight:600;font-size:12.5px;">${escapeHtml(cand.name)}</div>
                                    <div class="stbc-dm-item-sub">${escapeHtml(cand.fallbackId ? `#${cand.fallbackId}` : cand.selector)}</div>
                                </div>
                                ${cand.isDocked ? `
                                    <button type="button" class="stbc-dm-btn is-sm" data-dm-action="release-uid" data-uid="${escapeHtml(cand.dockedUid)}">已收纳 · 放回</button>
                                ` : `
                                    <button type="button" class="stbc-dm-btn is-sm is-primary" data-dm-action="add-candidate" data-idx="${idx}">收纳</button>
                                `}
                            </div>
                        </div>
                    `).join('')}
                </div>
            `}
        </div>
    ` : '';

    const itemsListHtml = items.length === 0 ? `
        <div class="stbc-dm-empty">
            还没有收纳任何第三方悬浮球。<br/>
            点上方<strong>「扫描悬浮球」</strong>一键勾选，或点<strong>「点选拾取」</strong>直接轻点屏幕上的悬浮球即可收进侧边隆起栏。
        </div>
    ` : `
        <div class="stbc-dm-list">
            ${items.map((item, idx) => {
                const liveEl = dockRuntime.capturedElements.get(item.uid) || findTargetElement(item);
                const isOnline = !!liveEl;
                const isPickerOpen = expandedIconPickerUid === item.uid;
                const iconHtml = renderItemIconHtml(item, liveEl);
                const modeLabel = item.iconMode === 'vector' ? '统一矢量' : (item.cachedOrigIcon ? '原图标' : '自动矢量');

                const iconPickerGrid = isPickerOpen ? `
                    <div class="stbc-dm-icon-grid">
                        <button type="button" class="stbc-dm-icon-cell ${item.iconMode !== 'vector' ? 'is-active' : ''}"
                            data-dm-action="set-item-icon-auto" data-uid="${escapeHtml(item.uid)}" title="自动提取原图标（无合适图标时自动配矢量图）"
                            style="font-size:10.5px;width:auto;padding:0 6px;grid-column:span 2;">
                            自动原图
                        </button>
                        ${VECTOR_ICON_KEYS.map((key) => `
                            <button type="button" class="stbc-dm-icon-cell ${item.iconMode === 'vector' && item.vectorKey === key ? 'is-active' : ''}"
                                data-dm-action="set-item-icon-vec" data-uid="${escapeHtml(item.uid)}" data-vec="${key}"
                                title="${escapeHtml(VECTOR_ICONS[key].label)}">
                                ${VECTOR_ICONS[key].svg}
                            </button>
                        `).join('')}
                    </div>
                ` : '';

                return `
                    <div class="stbc-dm-item" data-item-uid="${escapeHtml(item.uid)}">
                        <div class="stbc-dm-item-top">
                            <button type="button" class="stbc-dm-item-preview" data-dm-action="toggle-icon-picker" data-uid="${escapeHtml(item.uid)}" title="点击切换图标（当前：${modeLabel}）">
                                ${iconHtml}
                            </button>
                            <div class="stbc-dm-item-meta">
                                <input type="text" class="stbc-dm-name-input" data-dm-input="item-name" data-uid="${escapeHtml(item.uid)}"
                                    value="${escapeHtml(item.name)}" placeholder="图标备注名" />
                                <div class="stbc-dm-item-sub">
                                    <span class="stbc-dm-status-dot ${isOnline ? 'is-on' : 'is-off'}"></span>
                                    ${isOnline ? '已捕获并隐藏原球' : '等待对应插件加载'} · ${modeLabel} · ${escapeHtml(item.fallbackId ? `#${item.fallbackId}` : item.selector)}
                                </div>
                            </div>
                        </div>
                        <div class="stbc-dm-item-actions">
                            <button type="button" class="stbc-dm-btn is-sm" data-dm-action="move-up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="上移">↑</button>
                            <button type="button" class="stbc-dm-btn is-sm" data-dm-action="move-down" data-idx="${idx}" ${idx === items.length - 1 ? 'disabled' : ''} title="下移">↓</button>
                            <button type="button" class="stbc-dm-btn is-sm" data-dm-action="toggle-icon-picker" data-uid="${escapeHtml(item.uid)}">
                                ${isPickerOpen ? '收起图标库' : '换图标'}
                            </button>
                            <button type="button" class="stbc-dm-btn is-sm" data-dm-action="toggle-trigger" data-uid="${escapeHtml(item.uid)}" title="轮换触发方式：智能触发 / 纯点击 / 触摸强力">
                                触发：${item.triggerMode === 'click' ? '纯点击' : (item.triggerMode === 'pointer' ? '触摸强力' : '智能触发')}
                            </button>
                            <button type="button" class="stbc-dm-btn is-sm" data-dm-action="test-click" data-uid="${escapeHtml(item.uid)}">测试</button>
                            <button type="button" class="stbc-dm-btn is-sm is-danger" data-dm-action="release-uid" data-uid="${escapeHtml(item.uid)}">放回原位</button>
                        </div>
                        ${iconPickerGrid}
                    </div>
                `;
            }).join('')}
        </div>
    `;

    return `
        <div class="stbc-dm-card">
            <div class="stbc-dm-card-title">
                <span>添加悬浮球到侧边隆起栏</span>
                <span class="stbc-dm-hint">${activeProfile.mode === 'collapsible' ? '折叠收纳' : '常驻展开'}</span>
            </div>
            <div class="stbc-dm-btn-row">
                <button type="button" class="stbc-dm-btn is-primary" data-dm-action="scan">
                    <i class="fa-solid fa-radar"></i> 扫描当前页面悬浮球
                </button>
                <button type="button" class="stbc-dm-btn" data-dm-action="pick">
                    <i class="fa-solid fa-crosshairs"></i> 点选拾取（指哪收哪）
                </button>
                <button type="button" class="stbc-dm-btn" data-dm-action="toggle-mode-quick">
                    <i class="fa-solid fa-arrows-up-down"></i> ${activeProfile.mode === 'collapsible' ? '切为常驻展开' : '切为单图标折叠'}
                </button>
            </div>
            <label class="stbc-dm-switch" style="padding-top:2px;">
                <span>可选：同时在边栏中加入「美化工具箱」快捷图标</span>
                <input type="checkbox" data-dm-check="includeToolboxEntry" ${cfg.includeToolboxEntry ? 'checked' : ''} />
            </label>
        </div>
        ${candidatesCardHtml}
        <div class="stbc-dm-card">
            <div class="stbc-dm-card-title">
                <span>已收纳悬浮球（${items.length}）</span>
                ${items.length > 0 ? '<button type="button" class="stbc-dm-btn is-sm is-danger" data-dm-action="release-all">全部放回</button>' : ''}
            </div>
            ${itemsListHtml}
        </div>
    `;
}

function buildSettingsTabHtml() {
    const cfg = dockRuntime.config;
    const currentDevice = detectDockProfileKey();
    const editKey = getEditingProfileKey();
    const profile = getDockProfile(cfg, editKey);

    return `
        <div class="stbc-dm-device-bar">
            <button type="button" class="stbc-dm-device-btn ${editKey === DOCK_PROFILE_DESKTOP ? 'is-active' : ''}" data-dm-action="set-edit-profile" data-profile="${DOCK_PROFILE_DESKTOP}">
                <i class="fa-solid fa-desktop"></i>
                <span>电脑端</span>
                ${currentDevice === DOCK_PROFILE_DESKTOP ? '<span class="stbc-dm-now-tag">当前</span>' : ''}
            </button>
            <button type="button" class="stbc-dm-device-btn ${editKey === DOCK_PROFILE_MOBILE ? 'is-active' : ''}" data-dm-action="set-edit-profile" data-profile="${DOCK_PROFILE_MOBILE}">
                <i class="fa-solid fa-mobile-screen-button"></i>
                <span>手机端</span>
                ${currentDevice === DOCK_PROFILE_MOBILE ? '<span class="stbc-dm-now-tag">当前</span>' : ''}
            </button>
        </div>

        <div class="stbc-dm-card">
            <div class="stbc-dm-card-title"><span>展开方式</span></div>
            <div class="stbc-dm-seg">
                <button type="button" class="stbc-dm-seg-btn ${profile.mode === 'collapsible' ? 'is-active' : ''}" data-dm-action="set-mode" data-mode="collapsible">
                    折叠收纳
                </button>
                <button type="button" class="stbc-dm-seg-btn ${profile.mode === 'always-open' ? 'is-active' : ''}" data-dm-action="set-mode" data-mode="always-open">
                    常驻展开
                </button>
            </div>
            ${profile.mode === 'collapsible' ? `
                <label class="stbc-dm-switch">
                    <span>点击图标后自动收起</span>
                    <input type="checkbox" data-dm-profile-check="autoCollapseAfterClick" ${profile.autoCollapseAfterClick ? 'checked' : ''} />
                </label>
            ` : ''}
        </div>

        <div class="stbc-dm-card">
            <div class="stbc-dm-card-title"><span>位置与外观</span></div>
            <div class="stbc-dm-setting-row">
                <span>贴边位置</span>
                <div class="stbc-dm-btn-row">
                    <button type="button" class="stbc-dm-btn is-sm ${profile.side === 'left' ? 'is-primary' : ''}" data-dm-action="set-side" data-side="left">左侧</button>
                    <button type="button" class="stbc-dm-btn is-sm ${profile.side === 'right' ? 'is-primary' : ''}" data-dm-action="set-side" data-side="right">右侧</button>
                </div>
            </div>

            <div class="stbc-dm-slider-row">
                <div class="stbc-dm-slider-head">
                    <span>图标大小</span>
                    <span class="stbc-dm-slider-val" data-dm-val="iconSize">${profile.iconSize}px</span>
                </div>
                <input type="range" min="12" max="32" step="1" value="${profile.iconSize}" data-dm-range="iconSize" />
            </div>

            <div class="stbc-dm-slider-row">
                <div class="stbc-dm-slider-head">
                    <span>图标与边线间距</span>
                    <span class="stbc-dm-slider-val" data-dm-val="edgePadding">${profile.edgePadding}px</span>
                </div>
                <input type="range" min="0" max="14" step="1" value="${profile.edgePadding}" data-dm-range="edgePadding" />
            </div>

            <div class="stbc-dm-slider-row">
                <div class="stbc-dm-slider-head">
                    <span>图标纵向间距</span>
                    <span class="stbc-dm-slider-val" data-dm-val="itemGap">${profile.itemGap}px</span>
                </div>
                <input type="range" min="2" max="24" step="1" value="${profile.itemGap}" data-dm-range="itemGap" />
            </div>

            <div class="stbc-dm-slider-row">
                <div class="stbc-dm-slider-head">
                    <span>底色不透明度</span>
                    <span class="stbc-dm-slider-val" data-dm-val="bgOpacity">${Math.round((profile.bgOpacity ?? 0.06) * 100)}%</span>
                </div>
                <input type="range" min="0" max="100" step="5" value="${Math.round((profile.bgOpacity ?? 0.06) * 100)}" data-dm-range="bgOpacity" />
            </div>

            <div class="stbc-dm-slider-row">
                <div class="stbc-dm-slider-head">
                    <span>外边线透明度</span>
                    <span class="stbc-dm-slider-val" data-dm-val="borderOpacity">${Math.round((profile.borderOpacity ?? 0.22) * 100)}%</span>
                </div>
                <input type="range" min="0" max="100" step="5" value="${Math.round((profile.borderOpacity ?? 0.22) * 100)}" data-dm-range="borderOpacity" />
            </div>

            <div class="stbc-dm-slider-row">
                <div class="stbc-dm-slider-head">
                    <span>整体不透明度</span>
                    <span class="stbc-dm-slider-val" data-dm-val="opacity">${Math.round(profile.opacity * 100)}%</span>
                </div>
                <input type="range" min="15" max="100" step="5" value="${Math.round(profile.opacity * 100)}" data-dm-range="opacity" />
            </div>

            <label class="stbc-dm-switch">
                <span>底部显示管理入口</span>
                <input type="checkbox" data-dm-check="showManageBtnInDock" ${cfg.showManageBtnInDock !== false ? 'checked' : ''} />
            </label>
        </div>

        <div class="stbc-dm-card">
            <div class="stbc-dm-card-title"><span>收起态主图标样式</span></div>
            <div class="stbc-dm-icon-grid" style="border-top:0;padding-top:0;">
                ${VECTOR_ICON_KEYS.map((key) => `
                    <button type="button" class="stbc-dm-icon-cell ${cfg.collapsedIconKey === key ? 'is-active' : ''}"
                        data-dm-action="set-collapsed-icon" data-vec="${key}" title="${escapeHtml(VECTOR_ICONS[key].label)}">
                        ${VECTOR_ICONS[key].svg}
                    </button>
                `).join('')}
            </div>
        </div>
    `;
}

export function renderManagerModal() {
    const stDoc = getStDoc();
    if (!stDoc.body) return;

    let overlay = stDoc.getElementById(DOCK_MANAGER_OVERLAY_ID);
    const isFresh = !overlay;
    if (!overlay) {
        overlay = stDoc.createElement('div');
        overlay.id = DOCK_MANAGER_OVERLAY_ID;
        stDoc.body.appendChild(overlay);
    }

    const bodyScrollTop = overlay.querySelector('.stbc-dm-body')?.scrollTop || 0;

    overlay.innerHTML = `
        <div id="stbc-dock-manager-dialog" role="dialog" aria-modal="true" aria-label="悬浮窗收纳管理">
            <div class="stbc-dm-header">
                <div class="stbc-dm-title">
                    <span class="stbc-dm-title-icon">${getVectorIconSvg('dock')}</span>
                    <span>悬浮窗收纳边栏</span>
                </div>
                <div class="stbc-dm-header-actions">
                    <button type="button" class="stbc-dm-ui-mode-btn stbc-ui-mode-btn" data-dm-action="cycle-theme" title="切换界面外观（跟随 / 日间 / 夜间）">
                        ${escapeHtml(getToolboxUiThemeLabel())}
                    </button>
                    <button type="button" class="stbc-dm-close-btn" data-dm-action="close" title="关闭">✕</button>
                </div>
            </div>
            <div class="stbc-dm-tabs">
                <button type="button" class="stbc-dm-tab ${activeTab === 'items' ? 'is-active' : ''}" data-dm-tab="items">收纳列表</button>
                <button type="button" class="stbc-dm-tab ${activeTab === 'settings' ? 'is-active' : ''}" data-dm-tab="settings">边栏与外观</button>
            </div>
            <div class="stbc-dm-body">
                ${activeTab === 'items' ? buildItemsTabHtml() : buildSettingsTabHtml()}
            </div>
        </div>
    `;

    const bodyEl = overlay.querySelector('.stbc-dm-body');
    if (bodyEl && bodyScrollTop > 0) {
        bodyEl.scrollTop = bodyScrollTop;
    }

    if (isFresh) {
        bindManagerModalEvents(overlay);
    }
}

function bindManagerModalEvents(overlay) {
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
            hideFloatingDockManager();
            return;
        }

        const tabBtn = e.target.closest ? e.target.closest('[data-dm-tab]') : null;
        if (tabBtn) {
            activeTab = tabBtn.getAttribute('data-dm-tab') === 'settings' ? 'settings' : 'items';
            renderManagerModal();
            return;
        }

        const actBtn = e.target.closest ? e.target.closest('[data-dm-action]') : null;
        if (!actBtn) return;

        const action = actBtn.getAttribute('data-dm-action');
        const cfg = dockRuntime.config;

        if (action === 'close') {
            hideFloatingDockManager();
            return;
        }
        if (action === 'cycle-theme') {
            cycleToolboxUiThemeMode();
            renderFloatingDock();
            return;
        }
        if (action === 'scan') {
            lastScannedCandidates = scanFloatingCandidates();
            renderManagerModal();
            return;
        }
        if (action === 'close-scan') {
            lastScannedCandidates = null;
            renderManagerModal();
            return;
        }
        if (action === 'pick') {
            hideFloatingDockManager();
            startFloatingPicker({
                onPicked: () => {
                    openFloatingDockManager('items');
                },
                onCancel: () => {
                    openFloatingDockManager('items');
                },
            });
            return;
        }
        if (action === 'set-edit-profile') {
            const nextProfile = actBtn.getAttribute('data-profile') === DOCK_PROFILE_MOBILE
                ? DOCK_PROFILE_MOBILE
                : DOCK_PROFILE_DESKTOP;
            editingProfileKey = nextProfile;
            renderManagerModal();
            return;
        }
        if (action === 'toggle-mode-quick') {
            const curProfile = getDockProfile(cfg);
            const nextMode = curProfile.mode === 'collapsible' ? 'always-open' : 'collapsible';
            saveDockProfileConfig({ mode: nextMode, expanded: nextMode === 'always-open' ? true : curProfile.expanded });
            renderFloatingDock();
            renderManagerModal();
            return;
        }
        if (action === 'add-candidate') {
            const idx = parseInt(actBtn.getAttribute('data-idx'), 10);
            const cand = Array.isArray(lastScannedCandidates) ? lastScannedCandidates[idx] : null;
            if (!cand || !cand.el) return;
            const newItem = createDockItemFromElement(cand.el);
            if (!newItem) return;
            const nextItems = [...(cfg.items || []), newItem];
            saveDockConfig({ items: nextItems, expanded: true });
            reconcileCapturedElements();
            renderFloatingDock();
            lastScannedCandidates = scanFloatingCandidates();
            notify('success', `已收纳「${newItem.name}」`);
            renderManagerModal();
            return;
        }
        if (action === 'release-uid') {
            const uid = actBtn.getAttribute('data-uid');
            const prevEl = dockRuntime.capturedElements.get(uid);
            if (prevEl) restoreOriginalElement(prevEl);
            dockRuntime.capturedElements.delete(uid);
            const nextItems = (cfg.items || []).filter((it) => it.uid !== uid);
            saveDockConfig({ items: nextItems });
            reconcileCapturedElements();
            renderFloatingDock();
            if (Array.isArray(lastScannedCandidates)) {
                lastScannedCandidates = scanFloatingCandidates();
            }
            renderManagerModal();
            return;
        }
        if (action === 'release-all') {
            dockRuntime.capturedElements.forEach((el) => restoreOriginalElement(el));
            dockRuntime.capturedElements.clear();
            saveDockConfig({ items: [] });
            reconcileCapturedElements();
            renderFloatingDock();
            if (Array.isArray(lastScannedCandidates)) {
                lastScannedCandidates = scanFloatingCandidates();
            }
            notify('info', '已将全部悬浮球放回原位');
            renderManagerModal();
            return;
        }
        if (action === 'move-up' || action === 'move-down') {
            const idx = parseInt(actBtn.getAttribute('data-idx'), 10);
            const list = [...(cfg.items || [])];
            const targetIdx = action === 'move-up' ? idx - 1 : idx + 1;
            if (idx >= 0 && targetIdx >= 0 && targetIdx < list.length) {
                const tmp = list[idx];
                list[idx] = list[targetIdx];
                list[targetIdx] = tmp;
                saveDockConfig({ items: list });
                renderFloatingDock();
                renderManagerModal();
            }
            return;
        }
        if (action === 'toggle-icon-picker') {
            const uid = actBtn.getAttribute('data-uid');
            expandedIconPickerUid = expandedIconPickerUid === uid ? null : uid;
            renderManagerModal();
            return;
        }
        if (action === 'set-item-icon-auto') {
            const uid = actBtn.getAttribute('data-uid');
            const item = (cfg.items || []).find((it) => it.uid === uid);
            if (item) {
                item.iconMode = 'auto';
                saveDockConfig();
                renderFloatingDock();
                renderManagerModal();
            }
            return;
        }
        if (action === 'set-item-icon-vec') {
            const uid = actBtn.getAttribute('data-uid');
            const vec = actBtn.getAttribute('data-vec');
            const item = (cfg.items || []).find((it) => it.uid === uid);
            if (item && vec && VECTOR_ICONS[vec]) {
                item.iconMode = 'vector';
                item.vectorKey = vec;
                saveDockConfig();
                renderFloatingDock();
                renderManagerModal();
            }
            return;
        }
        if (action === 'toggle-trigger') {
            const uid = actBtn.getAttribute('data-uid');
            const item = (cfg.items || []).find((it) => it.uid === uid);
            if (item) {
                const order = ['auto', 'click', 'pointer'];
                const nextIdx = (order.indexOf(item.triggerMode) + 1) % order.length;
                item.triggerMode = order[nextIdx];
                saveDockConfig();
                renderManagerModal();
            }
            return;
        }
        if (action === 'test-click') {
            const uid = actBtn.getAttribute('data-uid');
            const item = (cfg.items || []).find((it) => it.uid === uid);
            if (item) {
                // 先关闭高 z-index 的管理弹窗，避免目标插件面板被遮挡在管理窗背后看不见
                hideFloatingDockManager();
                const ok = triggerDockedItem(item);
                if (!ok) notify('warning', `当前页面未检测到「${item.name}」`);
            }
            return;
        }
        if (action === 'set-mode') {
            const editKey = getEditingProfileKey();
            const curProfile = getDockProfile(cfg, editKey);
            const nextMode = actBtn.getAttribute('data-mode') === 'always-open' ? 'always-open' : 'collapsible';
            saveDockProfileConfig({ mode: nextMode, expanded: nextMode === 'always-open' ? true : curProfile.expanded }, editKey);
            renderFloatingDock();
            renderManagerModal();
            return;
        }
        if (action === 'set-side') {
            const editKey = getEditingProfileKey();
            const side = actBtn.getAttribute('data-side') === 'left' ? 'left' : 'right';
            saveDockProfileConfig({ side }, editKey);
            renderFloatingDock();
            renderManagerModal();
            return;
        }
        if (action === 'set-collapsed-icon') {
            const vec = actBtn.getAttribute('data-vec');
            if (vec && VECTOR_ICONS[vec]) {
                saveDockConfig({ collapsedIconKey: vec });
                renderFloatingDock();
                renderManagerModal();
            }
        }
    });

    overlay.addEventListener('change', (e) => {
        const target = e.target;
        if (!target) return;

        const profileCheckKey = target.getAttribute && target.getAttribute('data-dm-profile-check');
        if (profileCheckKey) {
            saveDockProfileConfig({ [profileCheckKey]: !!target.checked }, getEditingProfileKey());
            renderFloatingDock();
            return;
        }

        const checkKey = target.getAttribute && target.getAttribute('data-dm-check');
        if (checkKey) {
            saveDockConfig({ [checkKey]: !!target.checked });
            renderFloatingDock();
            return;
        }

        const inputType = target.getAttribute && target.getAttribute('data-dm-input');
        if (inputType === 'item-name') {
            const uid = target.getAttribute('data-uid');
            const item = (dockRuntime.config.items || []).find((it) => it.uid === uid);
            if (item) {
                const val = String(target.value || '').trim();
                if (val) {
                    item.name = val.slice(0, 32);
                    saveDockConfig();
                    renderFloatingDock();
                }
            }
        }
    });

    overlay.addEventListener('input', (e) => {
        const target = e.target;
        if (!target || !target.getAttribute) return;
        const rangeKey = target.getAttribute('data-dm-range');
        if (!rangeKey) return;

        const rawVal = Number(target.value);
        if (!Number.isFinite(rawVal)) return;

        const editKey = getEditingProfileKey();
        if (rangeKey === 'opacity' || rangeKey === 'borderOpacity' || rangeKey === 'bgOpacity') {
            const val = Math.round(rawVal) / 100;
            saveDockProfileConfig({ [rangeKey]: val }, editKey);
            const label = overlay.querySelector(`[data-dm-val="${rangeKey}"]`);
            if (label) label.textContent = `${Math.round(rawVal)}%`;
        } else {
            saveDockProfileConfig({ [rangeKey]: Math.round(rawVal) }, editKey);
            const label = overlay.querySelector(`[data-dm-val="${rangeKey}"]`);
            if (label) label.textContent = `${Math.round(rawVal)}px`;
        }
        renderFloatingDock();
    });
}
