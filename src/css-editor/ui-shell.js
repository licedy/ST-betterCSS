import { getCustomCssTextarea, getJq, getStDoc, getStWin, notify } from '../shared/env.js';
import { refreshPluginUiThemeFromCurrentSt } from '../shared/theme-sync.js';
import {
    bindToolboxNavBarEvents,
    buildToolboxNavBarHtml,
    buildToolboxThemeModeButtonHtml,
    createToolboxNavBarEl,
    switchToToolboxModule,
} from '../shared/toolbox.js';
import { escapeRegExp, removeAllElementsById } from '../shared/utils.js';
import {
    BUTTON_ID,
    CLOSE_BUTTON_ID,
    EDITOR_CONTAINER_ID,
    FLOATING_BALL_ID,
    MEMO_CONTAINER_ID,
    MINIMIZE_BUTTON_ID,
    OVERLAY_ID,
    PALETTE_CONTAINER_ID,
    PANEL_ID,
    SIDEBAR_TOGGLE_BTN_ID,
    TOOLBAR_COLLAPSE_BTN_ID,
} from './constants.js';
import {
    bindCodeNavEvents,
    closeOutlineDrawer,
    closeSingleBlockEditor,
    jumpToLineSmoothly,
    unfoldContainingLine,
    updateActiveLineAndBraces,
    updateStickyContextBar,
} from './code-nav.js';
import { checkBraces, flushPendingCssSync, initCodeMirror, scheduleBraceCheck, updateAdaptiveViewportMargin } from './codemirror.js';
import { renderMemo, setupMemoEvents } from './memo.js';
import { setupPlainCssEditor } from './plain-editor.js';
import { renderSettingsSymbols, renderSymbolsBar, setupSettingsEvents } from './settings.js';
import { editorState, isCompactMobileViewport, isEditorMobile } from './state.js';
import { applySizes, loadSettings, saveMemoData, triggerSave } from './storage.js';
import { readAndRenderCSS } from './visual-colors.js';

export function autoFitPanelWidth(force = false) {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const isMobile = isEditorMobile();
    const isCompactViewport = isCompactMobileViewport();
    const panel = stDoc.getElementById(PANEL_ID);
    if (!panel) return;
    const screenWidth = stWin.innerWidth || window.innerWidth;
    const screenHeight = stWin.innerHeight || window.innerHeight;

    if (!force && isMobile && editorState.lastScreenWidth > 0 && Math.abs(screenWidth - editorState.lastScreenWidth) < 50) {
        return;
    }
    editorState.lastScreenWidth = screenWidth;

    const useMobileCompact = isCompactViewport && editorState.appSettings.mobileCompactMode !== false;

    let targetWidth;
    if (useMobileCompact) {
        targetWidth = Math.round(screenWidth * 0.97);
        panel.style.height = '88vh';
    } else if (isMobile || isCompactViewport) {
        targetWidth = Math.round(screenWidth * 0.95);
        panel.style.height = '75vh';
    } else {
        targetWidth = Math.min(1200, Math.round(screenWidth * 0.92));
        panel.style.height = Math.min(850, Math.round(screenHeight * 0.85)) + 'px';
    }

    const leftPos = Math.max(2, Math.round((screenWidth - targetWidth) / 2));
    panel.style.width = `${targetWidth}px`;
    panel.style.left = `${leftPos}px`;

    if (!editorState.hasUserResized) {
        panel.style.top = useMobileCompact
            ? `${Math.max(10, Math.round(screenHeight * 0.035))}px`
            : '60px';
    }
}

export function injectCssEditorMenuButton() {
    // 统一由美化工具箱总入口进入，清理旧脚本可能残留的独立按钮
    removeAllElementsById(getStDoc(), BUTTON_ID);
}

export function createAndInjectUI() {
    const stDoc = getStDoc();
    const $ = getJq();
    const isMobile = isEditorMobile();
    if (!$) return;

    injectCssEditorMenuButton();

    if ($(`#${OVERLAY_ID}`, stDoc).length === 0) {
        const $overlay = $('<div/>', { id: OVERLAY_ID });
        const $panel = $('<div/>', { id: PANEL_ID });
        if (isMobile) $panel.addClass('vce-mobile-mode');

        $panel.html(`
            <div class="panel-top-row">
              <div class="panel-title-area">
                <button id="${SIDEBAR_TOGGLE_BTN_ID}" title="菜单"><span class="vce-bars-icon"></span></button>
                <span class="panel-title-text"><i class="fa-solid fa-code"></i> CSS 编辑器</span>
              </div>
              <div class="panel-buttons">
                ${buildToolboxThemeModeButtonHtml()}
                <button id="${TOOLBAR_COLLAPSE_BTN_ID}" title="折叠/展开工具栏"><i class="fa-solid fa-chevron-up"></i></button>
                <button id="${MINIMIZE_BUTTON_ID}" title="最小化"><i class="fa-solid fa-minus"></i></button>
                <button id="${CLOSE_BUTTON_ID}" title="关闭"><i class="fa-solid fa-xmark"></i></button>
              </div>
            </div>
            ${buildToolboxNavBarHtml('css-editor')}
            <div class="panel-body">
                <div class="panel-sidebar">
                    <div class="sidebar-section-label">CSS 编辑器</div>
                    <div class="sidebar-btn active" data-tab="code"><i class="fa-solid fa-code"></i> CSS</div>
                    <div class="sidebar-btn" data-tab="visual"><i class="fa-solid fa-palette"></i> 颜色</div>
                    <div class="sidebar-btn" data-tab="memo"><i class="fa-solid fa-note-sticky"></i> 笔记</div>
                    <div class="sidebar-btn" data-tab="settings"><i class="fa-solid fa-gear"></i> 设置</div>
                    <div class="sidebar-divider"></div>
                    <div class="sidebar-section-label">美化工具箱</div>
                    <div class="sidebar-btn sidebar-tool-link" data-stbc-sidebar-tool="bgm"><i class="fa-solid fa-paw"></i> 美化配方</div>
                    <div class="sidebar-btn sidebar-tool-link" data-stbc-sidebar-tool="font-manager"><i class="fa-solid fa-font"></i> 字体管理</div>
                    <div class="sidebar-btn sidebar-tool-link" data-stbc-sidebar-tool="css-templates"><i class="fa-solid fa-layer-group"></i> CSS 模板</div>
                </div>
                <div class="panel-sidebar-overlay"></div>

                <div class="panel-content">
                    <div id="page-code" class="tab-page active">
                        <div class="code-tools-row">
                            <button class="code-tools-btn" id="code-btn-undo" title="撤回"><i class="fa-solid fa-rotate-left"></i></button>
                            <button class="code-tools-btn" id="code-btn-redo" title="重做"><i class="fa-solid fa-rotate-right"></i></button>
                            <button class="code-tools-btn" id="code-btn-reset" title="一键重置（恢复到本次打开编辑器时的状态）"><i class="fa-solid fa-clock-rotate-left"></i></button>
                            <div class="vce-tool-divider"></div>
                            <button class="code-tools-btn" id="code-btn-outline" title="目录导航（按章节与选择器速跳）"><i class="fa-solid fa-list-ul"></i></button>
                            <button class="code-tools-btn" id="code-btn-fold-all" title="一键收起全部规则块（方便手机快速浏览定位）"><i class="fa-solid fa-compress"></i></button>
                            <button class="code-tools-btn" id="code-scroll-btn" title="滚动"><i class="fa-solid fa-arrow-down"></i></button>
                            <button class="code-tools-btn" id="code-btn-symbols" title="快捷符号栏"><i class="fa-solid fa-cube"></i></button>
                            <div class="vce-tool-divider"></div>
                            <button class="code-tools-btn" id="code-save-btn" title="保存"><i class="fa-solid fa-floppy-disk"></i></button>
                            <button class="code-tools-btn" id="code-btn-search" title="搜索"><i class="fa-solid fa-magnifying-glass"></i></button>
                            <button class="code-tools-btn" id="code-btn-expand-text" title="纯文本编辑CSS"><i class="fa-solid fa-expand"></i></button>
                        </div>
                        <div id="code-search-bar-container">
                            <div class="vce-search-wrapper">
                                <input type="search" id="code-search-input" class="vce-search-input" placeholder="Search CSS...">
                                <div id="code-search-dropdown" class="vce-search-dropdown"></div>
                            </div>
                        </div>
                        <div id="vce-context-bar">
                            <div id="vce-context-text" title="点击定位到当前规则块开头">
                                <span class="vce-ctx-line">L1</span><span class="vce-ctx-muted">准备就绪</span>
                            </div>
                            <div class="vce-context-actions">
                                <button type="button" id="vce-btn-fold-current" class="vce-ctx-btn" disabled>折叠块</button>
                                <button type="button" id="vce-btn-edit-block" class="vce-ctx-btn primary" disabled>单块改</button>
                            </div>
                        </div>
                        <div id="${EDITOR_CONTAINER_ID}"></div>
                        <div id="code-symbols-bar-container" style="display:none; z-index: 10;">
                            <div id="code-symbols-bar" class="vce-symbols-bar"></div>
                        </div>

                        <div id="vce-outline-drawer">
                            <div class="vce-outline-head">
                                <span class="vce-outline-head-title"><i class="fa-solid fa-list-ul"></i> 区块目录导航 <small id="vce-outline-count"></small></span>
                                <button type="button" id="vce-outline-close" class="vce-ctx-btn">收起</button>
                            </div>
                            <div class="vce-outline-controls">
                                <input type="search" id="vce-outline-filter" class="vce-search-input" placeholder="筛选章节或选择器...">
                                <div class="vce-outline-chips">
                                    <button type="button" class="vce-outline-chip active" data-filter="all">全部</button>
                                    <button type="button" class="vce-outline-chip" data-filter="sections">章节</button>
                                    <button type="button" class="vce-outline-chip" data-filter="rules">选择器</button>
                                </div>
                            </div>
                            <div id="vce-outline-list"></div>
                        </div>

                        <div id="vce-block-editor-modal">
                            <div class="vce-block-editor-head">
                                <div class="vce-block-editor-meta">
                                    <div id="vce-block-editor-title" class="vce-block-editor-title">选择器</div>
                                    <div id="vce-block-editor-range" class="vce-block-editor-range">第 1 行</div>
                                </div>
                                <div class="vce-block-editor-top-btns">
                                    <button type="button" id="vce-block-btn-comment" class="vce-ctx-btn" title="一键注释或恢复启用整个代码块">整块注释/启用</button>
                                    <button type="button" id="vce-block-btn-close" class="vce-ctx-btn" title="关闭单块编辑"><i class="fa-solid fa-xmark"></i></button>
                                </div>
                            </div>
                            <textarea id="vce-block-editor-textarea" spellcheck="false" autocorrect="off" autocapitalize="off"></textarea>
                            <div class="vce-block-sym-strip">
                                <button type="button" class="vce-block-sym-btn" data-insert=": ;" data-offset="-1">: ;</button>
                                <button type="button" class="vce-block-sym-btn" data-insert=" !important" data-offset="0">!important</button>
                                <button type="button" class="vce-block-sym-btn" data-insert="/*  */" data-offset="-3">/* */</button>
                                <button type="button" class="vce-block-sym-btn" data-insert="var(--)" data-offset="-1">var()</button>
                                <button type="button" class="vce-block-sym-btn" data-insert="{}" data-offset="-1">{}</button>
                                <button type="button" class="vce-block-sym-btn" data-insert="px" data-offset="0">px</button>
                                <button type="button" class="vce-block-sym-btn" data-insert="%" data-offset="0">%</button>
                                <button type="button" class="vce-block-sym-btn" data-insert="rgba(0,0,0,0.5)" data-offset="0">rgba</button>
                            </div>
                            <div class="vce-block-editor-foot">
                                <button type="button" id="vce-block-btn-cancel" class="vce-btn vce-modal-btn-cancel">取消</button>
                                <button type="button" id="vce-block-btn-preview" class="vce-btn vce-modal-btn-cancel">实时预览</button>
                                <button type="button" id="vce-block-btn-apply" class="vce-btn vce-modal-btn-save">完成回写</button>
                            </div>
                        </div>
                    </div>

                    <div id="page-visual" class="tab-page">
                        <div class="vce-toolbar">
                            <div style="display:flex; gap:10px; flex-shrink:0;">
                                <button id="visual-save-btn" class="vce-btn" title="保存"><i class="fa-solid fa-floppy-disk"></i></button>
                                <button id="visual-scroll-btn" class="vce-btn" title="回底"><i class="fa-solid fa-arrow-down"></i></button>
                            </div>
                            <div class="vce-search-wrapper" style="flex: 1;">
                                <input type="search" id="visual-search-input" class="vce-search-input" placeholder="Search Color...">
                                <div id="visual-search-dropdown" class="vce-search-dropdown"></div>
                            </div>
                        </div>
                        <div id="${PALETTE_CONTAINER_ID}" class="vce-scroll-area"></div>
                    </div>

                    <div id="page-memo" class="tab-page">
                        <div class="vce-toolbar">
                            <div class="memo-toolbar-actions">
                                 <button id="memo-mode-btn" class="vce-btn" title="管理/选择"><i class="fa-solid fa-list-check"></i></button>
                                 <div class="memo-selection-btns">
                                     <button id="memo-copy-multi-btn" class="vce-btn" title="复制选中内容"><i class="fa-solid fa-copy"></i></button>
                                     <button id="memo-delete-multi-btn" class="vce-btn memo-del-btn" title="删除选中项"><i class="fa-solid fa-trash-can"></i></button>
                                 </div>
                                 <button id="memo-add-cat-btn" class="vce-btn" title="添加分类"><i class="fa-solid fa-plus"></i></button>
                            </div>
                            <div class="vce-search-wrapper">
                                <input type="search" id="memo-search-input" class="vce-search-input" placeholder="Search Memo...">
                                <div id="memo-search-dropdown" class="vce-search-dropdown"></div>
                            </div>
                        </div>
                        <div id="${MEMO_CONTAINER_ID}" class="vce-scroll-area"></div>

                        <div id="memo-edit-modal" class="memo-modal-overlay">
                            <div class="memo-modal">
                                <div class="memo-modal-header">编辑条目</div>
                                <div class="memo-modal-body">
                                    <label>名称</label>
                                    <textarea id="memo-modal-name" rows="1"></textarea>
                                    <label>内容</label>
                                    <textarea id="memo-modal-content"></textarea>
                                </div>
                                <div class="memo-modal-footer">
                                    <button id="memo-modal-cancel" class="vce-btn vce-modal-btn-cancel">取消</button>
                                    <button id="memo-modal-save" class="vce-btn vce-modal-btn-save">保存</button>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div id="page-settings" class="tab-page">
                        <div class="vce-scroll-area settings-container">
                            <div class="settings-block">
                                <div class="settings-block-header collapsed">
                                    <i class="fa-solid fa-chevron-down settings-arrow"></i>
                                    <span class="settings-title-text">配置文件</span>
                                </div>
                                <div class="settings-block-body" style="display:none; padding:15px 15px;">
                                    <div style="display:flex; gap:12px; flex-wrap:wrap;">
                                        <button id="st-import-btn" class="vce-btn" style="width:auto !important; padding:0 30px !important;" title="导入配置与笔记"><i class="fa-solid fa-file-import"></i><span>导入</span></button>
                                        <button id="st-export-btn" class="vce-btn" style="width:auto !important; padding:0 30px !important;" title="导出配置与笔记"><i class="fa-solid fa-file-export"></i><span>导出</span></button>
                                    </div>
                                </div>
                            </div>

                            <div class="settings-block">
                                <div class="settings-block-header collapsed">
                                    <i class="fa-solid fa-chevron-down settings-arrow"></i>
                                    <span class="settings-title-text">界面设置（电脑 / 手机独立尺寸）</span>
                                </div>
                                <div class="settings-block-body" style="display:none; flex-direction:column; padding: 12px 14px 15px;">
                                    <div class="vce-size-group-card">
                                        <div class="vce-size-group-title">
                                            <span><i class="fa-solid fa-desktop"></i> 电脑端尺寸 (&gt; 768px)</span>
                                            <span id="vce-device-badge-pc" class="vce-device-badge">当前生效</span>
                                        </div>
                                        <div class="vce-size-grid">
                                            <div class="vce-size-field">
                                                <label class="vce-setting-label" for="set-font-size">代码字号 (px)</label>
                                                <input type="number" step="0.5" min="9" max="28" id="set-font-size" class="vce-set-input">
                                            </div>
                                            <div class="vce-size-field">
                                                <label class="vce-setting-label" for="set-ui-font-size">界面字号 (px)</label>
                                                <input type="number" step="0.5" min="9" max="24" id="set-ui-font-size" class="vce-set-input">
                                            </div>
                                            <div class="vce-size-field">
                                                <label class="vce-setting-label" for="set-icon-size">图标大小 (px)</label>
                                                <input type="number" step="0.5" min="9" max="24" id="set-icon-size" class="vce-set-input">
                                            </div>
                                            <div class="vce-size-field">
                                                <label class="vce-setting-label" for="set-sym-size">快捷符号 (px)</label>
                                                <input type="number" step="0.5" min="9" max="24" id="set-sym-size" class="vce-set-input">
                                            </div>
                                        </div>
                                    </div>

                                    <div class="vce-size-group-card">
                                        <div class="vce-size-group-title">
                                            <span><i class="fa-solid fa-mobile-screen-button"></i> 手机端尺寸 (≤ 768px)</span>
                                            <span id="vce-device-badge-mobile" class="vce-device-badge">当前生效</span>
                                        </div>
                                        <div class="vce-size-grid">
                                            <div class="vce-size-field">
                                                <label class="vce-setting-label" for="set-mobile-font-size">代码字号 (px)</label>
                                                <input type="number" step="0.5" min="9" max="24" id="set-mobile-font-size" class="vce-set-input">
                                            </div>
                                            <div class="vce-size-field">
                                                <label class="vce-setting-label" for="set-mobile-ui-font-size">界面字号 (px)</label>
                                                <input type="number" step="0.5" min="9" max="22" id="set-mobile-ui-font-size" class="vce-set-input">
                                            </div>
                                            <div class="vce-size-field">
                                                <label class="vce-setting-label" for="set-mobile-icon-size">图标大小 (px)</label>
                                                <input type="number" step="0.5" min="9" max="22" id="set-mobile-icon-size" class="vce-set-input">
                                            </div>
                                            <div class="vce-size-field">
                                                <label class="vce-setting-label" for="set-mobile-sym-size">快捷符号 (px)</label>
                                                <input type="number" step="0.5" min="9" max="22" id="set-mobile-sym-size" class="vce-set-input">
                                            </div>
                                        </div>
                                    </div>

                                    <label class="vce-setting-check-row">
                                        <input type="checkbox" id="set-mobile-compact">
                                        <span>手机紧凑大视野布局（压缩顶栏/工具栏/行号留白，扩大代码编辑区）</span>
                                    </label>
                                    <label class="vce-setting-check-row">
                                        <input type="checkbox" id="set-auto-fold-data">
                                        <span>自动收起超长 Base64 内联图片/字体编码（大幅减少手机滑动卡顿）</span>
                                    </label>
                                    <div style="margin-top: 8px; display: flex; justify-content: flex-end;">
                                        <button type="button" id="set-reset-sizes-btn" class="vce-btn vce-modal-btn-cancel" style="height: 30px !important;">恢复电脑/手机推荐默认尺寸</button>
                                    </div>
                                </div>
                            </div>

                            <div class="settings-block">
                                <div class="settings-block-header collapsed">
                                    <i class="fa-solid fa-chevron-down settings-arrow"></i>
                                    <span class="settings-title-text">快捷符号栏</span>
                                </div>
                                <div class="settings-block-body" style="display:none;">
                                    <div id="settings-symbols-list"></div>
                                </div>
                            </div>

                            <div class="settings-block">
                                <div class="settings-block-header collapsed">
                                    <i class="fa-solid fa-chevron-down settings-arrow"></i>
                                    <span class="settings-title-text">自动补全列表</span>
                                </div>
                                <div class="settings-block-body" style="display:none; flex-direction:row; flex-wrap:wrap; gap:10px; padding:15px 15px;">
                                    <button class="ac-edit-btn" data-type="acVariables">变量</button>
                                    <button class="ac-edit-btn" data-type="acProperties">属性</button>
                                    <button class="ac-edit-btn" data-type="acValues">值与类</button>
                                    <button class="ac-edit-btn" data-type="acFunctions">函数</button>
                                </div>
                            </div>
                        </div>

                        <div id="settings-edit-modal" class="memo-modal-overlay">
                            <div class="memo-modal">
                                <div class="memo-modal-header" id="settings-modal-title"></div>
                                <div class="memo-modal-body">
                                    <textarea id="settings-modal-content" style="white-space: pre-wrap !important; overflow-y: auto !important;"></textarea>
                                </div>
                                <div class="memo-modal-footer">
                                    <button id="settings-modal-cancel" class="vce-btn vce-modal-btn-cancel">取消</button>
                                    <button id="settings-modal-save" class="vce-btn vce-modal-btn-save">保存</button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="resize-handle right"></div><div class="resize-handle bottom"></div><div class="resize-handle corner"></div>
            <input type="file" id="st-file-input" style="display:none" accept=".json">
        `);

        $overlay.append($panel).appendTo($('body', stDoc));
        bindToolboxNavBarEvents($panel[0], 'css-editor');
        $('<div/>', { id: FLOATING_BALL_ID, class: 'hidden', html: '<i class="fa-solid fa-code"></i>' }).appendTo($('body', stDoc));
    }
}

export function hideCssEditorPanel() {
    const stDoc = getStDoc();
    const $ = getJq();
    flushPendingCssSync();
    if (!$) return;
    $(`#${OVERLAY_ID}`, stDoc).removeClass('vce-active');
    $(`#${FLOATING_BALL_ID}`, stDoc).addClass('hidden');
}

export function jumpToCssEditorBlock(jumpInfo) {
    if (!jumpInfo || !editorState.codeEditorInstance) return;
    const stDoc = getStDoc();
    const $ = getJq();
    const cm = editorState.codeEditorInstance;

    // 切回代码页签并收起浮层
    closeOutlineDrawer();
    closeSingleBlockEditor();
    if ($) {
        $('.sidebar-btn[data-tab]', stDoc).removeClass('active');
        $('.sidebar-btn[data-tab="code"]', stDoc).addClass('active');
        $('.tab-page', stDoc).removeClass('active');
        $('#page-code', stDoc).addClass('active');
    }

    const totalLines = cm.lineCount();
    const needles = [jumpInfo.marker, jumpInfo.id ? `[${jumpInfo.id}] ===` : '', jumpInfo.fallbackText].filter(Boolean);
    let targetLine = -1;
    for (const needle of needles) {
        for (let i = 0; i < totalLines; i++) {
            const txt = cm.getLine(i) || '';
            if (txt.includes(needle)) {
                targetLine = i;
                break;
            }
        }
        if (targetLine >= 0) break;
    }

    if (targetLine < 0) {
        notify('info', `未在当前自定义 CSS 中找到模板「${jumpInfo.name || ''}」的代码块（可能尚未启用或已改写）`);
        return;
    }

    setTimeout(() => {
        cm.refresh();
        jumpToLineSmoothly(cm, targetLine, true);
        notify('success', `已定位到模板「${jumpInfo.name || ''}」（第 ${targetLine + 1} 行）`);
    }, 60);
}

export function openCssEditorPanel(options = {}) {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();
    const isMobile = isEditorMobile();
    if (!$) return;

    refreshPluginUiThemeFromCurrentSt();
    loadSettings();
    applySizes();
    closeOutlineDrawer();
    closeSingleBlockEditor();

    editorState.lastEditTime = Date.now();
    editorState.initialSessionCss = String(getCustomCssTextarea().val() || '');

    const $drawer = $('.drawer-content:visible, #extensionsMenu:visible', stDoc);
    if ($drawer.length) {
        $('#settings_unfocus, .drawer-close-button', stDoc).click();
        if ($drawer.is(':visible')) $drawer.hide();
    }

    const panel = stDoc.getElementById(PANEL_ID);
    if (panel) {
        panel.classList.remove('vce-keyboard-open');
        const existingNav = panel.querySelector('.stbc-toolbox-nav-wrap');
        if (existingNav) {
            const freshNav = createToolboxNavBarEl('css-editor');
            if (freshNav) existingNav.replaceWith(freshNav);
        }
    }

    const $ball = $(`#${FLOATING_BALL_ID}`, stDoc);
    if ($ball.hasClass('hidden')) {
        if (panel) {
            const screenWidth = stWin.innerWidth || window.innerWidth;
            const screenHeight = stWin.innerHeight || window.innerHeight;
            const rect = panel.getBoundingClientRect();
            const currentWidth = parseInt(panel.style.width, 10) || 850;
            const currentHeight = parseInt(panel.style.height, 10) || 600;
            const currentLeft = parseInt(panel.style.left, 10) || rect.left;
            const currentTop = parseInt(panel.style.top, 10) || rect.top;

            if (currentLeft + currentWidth > screenWidth) panel.style.left = Math.max(0, screenWidth - currentWidth - 10) + 'px';
            if (currentTop + currentHeight > screenHeight) panel.style.top = Math.max(0, screenHeight - currentHeight - 10) + 'px';
        }
        $(`#${OVERLAY_ID}`, stDoc).addClass('vce-active');
        if (!editorState.hasUserResized) autoFitPanelWidth(true);
    } else {
        $ball.click();
        applySizes();
        if (editorState.codeEditorInstance) {
            editorState.codeEditorInstance.refresh();
            updateActiveLineAndBraces(editorState.codeEditorInstance);
            updateStickyContextBar(editorState.codeEditorInstance, 'cursor');
        }
        if (options && options.jumpToBlock) {
            setTimeout(() => jumpToCssEditorBlock(options.jumpToBlock), 120);
        }
        return;
    }

    if (!editorState.codeEditorInstance) initCodeMirror();
    renderSymbolsBar();
    renderSettingsSymbols();
    setupSettingsEvents();

    const val = String(getCustomCssTextarea().val() || '');
    const normalize = (s) => s.replace(/\r\n/g, '\n');
    if (editorState.codeEditorInstance && normalize(editorState.codeEditorInstance.getValue()) !== normalize(val)) {
        editorState.codeEditorInstance.setValue(val);
        editorState.lastSyncedCss = val;
        editorState.codeMirrorDirtyFromVisual = false;
        updateAdaptiveViewportMargin(editorState.codeEditorInstance);
        scheduleBraceCheck(editorState.codeEditorInstance, 260);
    }

    if (editorState.codeEditorInstance) {
        updateAdaptiveViewportMargin(editorState.codeEditorInstance);
        applySizes();
        if (!isMobile || !editorState.codeEditorInstance.hasFocus()) {
            editorState.codeEditorInstance.refresh();
        }
        updateActiveLineAndBraces(editorState.codeEditorInstance);
        updateStickyContextBar(editorState.codeEditorInstance, 'cursor');
    }

    if (options && options.jumpToBlock) {
        jumpToCssEditorBlock(options.jumpToBlock);
    }
}

function setupFloatingBase() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();
    const panel = stDoc.getElementById(PANEL_ID);
    const ball = stDoc.getElementById(FLOATING_BALL_ID);
    if (!panel || !ball) return;

    const topRow = panel.querySelector('.panel-top-row');

    $(`#${MINIMIZE_BUTTON_ID}`, stDoc).off('click.quickcss').on('click.quickcss', (e) => {
        e.stopPropagation();
        flushPendingCssSync();
        $(`#${OVERLAY_ID}`, stDoc).removeClass('vce-active');
        $(ball).removeClass('hidden');
    });
    $(`#${CLOSE_BUTTON_ID}`, stDoc).off('click.quickcss').on('click.quickcss', (e) => {
        e.stopPropagation();
        flushPendingCssSync();
        $(`#${OVERLAY_ID}`, stDoc).removeClass('vce-active');
        $(ball).addClass('hidden');
    });

    const handleMove = (e) => {
        const clientX = e.touches && e.touches[0] ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches && e.touches[0] ? e.touches[0].clientY : e.clientY;
        if (editorState.isDragging) {
            panel.style.left = (clientX - editorState.panelOffsetX) + 'px';
            panel.style.top = (clientY - editorState.panelOffsetY) + 'px';
            if (e.touches) e.preventDefault();
        } else if (editorState.isResizing) {
            const rect = panel.getBoundingClientRect();
            if (editorState.resizeDirection.includes('right') || editorState.resizeDirection.includes('corner')) {
                panel.style.width = Math.max(300, clientX - rect.left) + 'px';
            }
            if (editorState.resizeDirection.includes('bottom') || editorState.resizeDirection.includes('corner')) {
                panel.style.height = Math.max(360, clientY - rect.top) + 'px';
            }
            if (editorState.codeEditorInstance) editorState.codeEditorInstance.refresh();
            if (e.touches) e.preventDefault();
        }
    };

    const unbindDocDragListeners = () => {
        stDoc.removeEventListener('mousemove', handleMove);
        stDoc.removeEventListener('touchmove', handleMove);
        stDoc.removeEventListener('mouseup', handleEnd);
        stDoc.removeEventListener('touchend', handleEnd);
        stDoc.removeEventListener('touchcancel', handleEnd);
    };

    function handleEnd() {
        unbindDocDragListeners();
        if (editorState.isDragging || editorState.isResizing) {
            editorState.isDragging = false;
            editorState.isResizing = false;
            panel.style.transition = '';
            panel.dataset.userLeft = panel.style.left;
            panel.dataset.userTop = panel.style.top;
            panel.dataset.userHeight = panel.style.height;
        }
    }

    const bindDocDragListeners = () => {
        unbindDocDragListeners();
        stDoc.addEventListener('mousemove', handleMove);
        stDoc.addEventListener('touchmove', handleMove, { passive: false });
        stDoc.addEventListener('mouseup', handleEnd);
        stDoc.addEventListener('touchend', handleEnd);
        stDoc.addEventListener('touchcancel', handleEnd);
    };

    const handleStart = (e) => {
        if (e.target.closest('button, .panel-tab')) return;
        editorState.isDragging = true;
        editorState.hasUserResized = true;
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        const rect = panel.getBoundingClientRect();
        editorState.panelOffsetX = clientX - rect.left;
        editorState.panelOffsetY = clientY - rect.top;
        panel.style.transition = 'none';
        if (!e.touches) e.preventDefault();
        bindDocDragListeners();
    };

    topRow.addEventListener('mousedown', handleStart);
    topRow.addEventListener('touchstart', handleStart, { passive: true });

    const handles = panel.querySelectorAll('.resize-handle');
    handles.forEach((h) => {
        const startResize = (e) => {
            editorState.isResizing = true;
            editorState.hasUserResized = true;
            editorState.resizeDirection = h.className.split(' ')[1];
            e.preventDefault();
            e.stopPropagation();
            bindDocDragListeners();
        };
        h.addEventListener('mousedown', startResize);
        h.addEventListener('touchstart', startResize, { passive: false });
    });

    const handleBallMove = (e) => {
        if (!editorState.isBallDragging) return;
        const clientX = e.touches && e.touches[0] ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches && e.touches[0] ? e.touches[0].clientY : e.clientY;
        if (Math.abs(clientX - editorState.ballStartX) > 5 || Math.abs(clientY - editorState.ballStartY) > 5) {
            ball.style.left = (clientX - editorState.ballOffsetX) + 'px';
            ball.style.top = (clientY - editorState.ballOffsetY) + 'px';
            if (e.touches) e.preventDefault();
        }
    };

    const unbindDocBallListeners = () => {
        stDoc.removeEventListener('mousemove', handleBallMove);
        stDoc.removeEventListener('touchmove', handleBallMove);
        stDoc.removeEventListener('mouseup', handleBallEnd);
        stDoc.removeEventListener('touchend', handleBallEnd);
        stDoc.removeEventListener('touchcancel', handleBallEnd);
    };

    function handleBallEnd(e) {
        unbindDocBallListeners();
        if (e && (e.target === ball || ball.contains(e.target))) {
            e.stopPropagation();
        }
        if (editorState.isBallDragging) {
            editorState.isBallDragging = false;
            ball.style.transition = '';
            ball.dataset.userLeft = ball.style.left;
            ball.dataset.userTop = ball.style.top;

            const screenWidth = stWin.innerWidth || window.innerWidth;
            const screenHeight = stWin.innerHeight || window.innerHeight;
            ball.dataset.leftRatio = parseFloat(ball.style.left) / screenWidth;
            ball.dataset.topRatio = parseFloat(ball.style.top) / screenHeight;
        }
    }

    const bindDocBallListeners = () => {
        unbindDocBallListeners();
        stDoc.addEventListener('mousemove', handleBallMove);
        stDoc.addEventListener('touchmove', handleBallMove, { passive: false });
        stDoc.addEventListener('mouseup', handleBallEnd);
        stDoc.addEventListener('touchend', handleBallEnd);
        stDoc.addEventListener('touchcancel', handleBallEnd);
    };

    const handleBallStart = (e) => {
        e.stopPropagation();
        editorState.isBallDragging = true;
        editorState.ballStartX = e.touches ? e.touches[0].clientX : e.clientX;
        editorState.ballStartY = e.touches ? e.touches[0].clientY : e.clientY;
        const rect = ball.getBoundingClientRect();
        editorState.ballOffsetX = editorState.ballStartX - rect.left;
        editorState.ballOffsetY = editorState.ballStartY - rect.top;
        ball.style.transition = 'none';
        bindDocBallListeners();
    };

    ball.addEventListener('mousedown', handleBallStart);
    ball.addEventListener('touchstart', handleBallStart, { passive: true });

    editorState.cleanupFns.push(() => {
        unbindDocDragListeners();
        unbindDocBallListeners();
    });

    $(ball).off('click.quickcss').on('click.quickcss', (e) => {
        e.stopPropagation();
        e.preventDefault();
        const clientX = e.clientX || (e.changedTouches ? e.changedTouches[0].clientX : 0);
        const clientY = e.clientY || (e.changedTouches ? e.changedTouches[0].clientY : 0);
        if (
            clientX !== undefined &&
            clientY !== undefined &&
            (Math.abs(clientX - editorState.ballStartX) > 5 || Math.abs(clientY - editorState.ballStartY) > 5)
        ) {
            return;
        }
        $(ball).addClass('hidden');
        refreshPluginUiThemeFromCurrentSt();
        editorState.lastEditTime = Date.now();

        const screenWidth = stWin.innerWidth || window.innerWidth;
        const screenHeight = stWin.innerHeight || window.innerHeight;
        const rect = panel.getBoundingClientRect();
        const currentWidth = parseInt(panel.style.width, 10) || 850;
        const currentHeight = parseInt(panel.style.height, 10) || 600;
        const currentLeft = parseInt(panel.style.left, 10) || rect.left;
        const currentTop = parseInt(panel.style.top, 10) || rect.top;

        if (currentLeft + currentWidth > screenWidth) panel.style.left = Math.max(0, screenWidth - currentWidth - 10) + 'px';
        if (currentTop + currentHeight > screenHeight) panel.style.top = Math.max(0, screenHeight - currentHeight - 10) + 'px';

        $(`#${OVERLAY_ID}`, stDoc).addClass('vce-active');
        if (!editorState.hasUserResized) autoFitPanelWidth();
    });
}

function setupSearch() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();

    const updateDropdownHeight = ($dropdown) => {
        const $panelContent = $('.panel-content', stDoc);
        if ($panelContent.length) {
            const panelHeight = $panelContent.height();
            $dropdown.css('max-height', (panelHeight - 110) + 'px');
        }
    };

    const $vSearchInp = $('#visual-search-input', stDoc);
    const $vSearchDrop = $('#visual-search-dropdown', stDoc);
    $vSearchInp.off('input.quickcss focus.quickcss').on('input.quickcss focus.quickcss', function () {
        const q = $(this).val().trim().toLowerCase();
        $vSearchDrop.empty();
        if (!q) { $vSearchDrop.hide(); return; }
        updateDropdownHeight($vSearchDrop);
        const cards = $('.vce-card', stDoc);
        let found = false;
        cards.each(function (idx) {
            const head = $(this).find('.vce-card-title-text').text();
            if (head.toLowerCase().includes(q)) {
                found = true;
                const highlight = head.replace(new RegExp(`(${escapeRegExp(q)})`, 'gi'), '<span class="vce-highlight-text">$1</span>');
                $vSearchDrop.append($(`<div class="vce-search-item" data-idx="${idx}">${highlight}</div>`));
            }
        });
        found ? $vSearchDrop.show() : $vSearchDrop.hide();
    });
    $vSearchInp.off('blur.quickcss').on('blur.quickcss', () => setTimeout(() => $vSearchDrop.hide(), 300));

    $vSearchDrop.off('mousedown.quickcss').on('mousedown.quickcss', '.vce-search-item', function (e) {
        e.preventDefault();
        const idx = $(this).data('idx');
        const $card = $('.vce-card', stDoc).eq(idx);
        const $area = $(`#${PALETTE_CONTAINER_ID}`, stDoc);
        $vSearchInp.blur();
        if ($card.length && $area.length) {
            setTimeout(() => {
                const topPos = $card.offset().top - $area.offset().top + $area.scrollTop();
                $area[0].scrollTop = Math.max(0, topPos - 15);
                $card.addClass('vce-flash-highlight');
                setTimeout(() => $card.removeClass('vce-flash-highlight'), 1200);
            }, 10);
        }
        $vSearchDrop.hide();
    });

    const $cSearchInp = $('#code-search-input', stDoc);
    const $cSearchDrop = $('#code-search-dropdown', stDoc);
    $cSearchInp.off('input.quickcss focus.quickcss').on('input.quickcss focus.quickcss', function () {
        const q = $(this).val().trim().toLowerCase();
        $cSearchDrop.empty();
        if (!q || !editorState.codeEditorInstance) { $cSearchDrop.hide(); return; }
        updateDropdownHeight($cSearchDrop);
        const lines = editorState.codeEditorInstance.getValue().split('\n');
        let count = 0;
        for (let i = 0; i < lines.length; i++) {
            if (lines[i].toLowerCase().includes(q)) {
                const highlight = lines[i].trim().replace(new RegExp(`(${escapeRegExp(q)})`, 'gi'), '<span class="vce-highlight-text">$1</span>');
                $cSearchDrop.append($(`<div class="vce-search-item" data-line="${i}"><span class="vce-line-num">${i + 1}</span>${highlight}</div>`));
                if (++count >= 100) break;
            }
        }
        count > 0 ? $cSearchDrop.show() : $cSearchDrop.hide();
    });

    $cSearchDrop.off('mousedown.quickcss').on('mousedown.quickcss', '.vce-search-item', function (e) {
        e.preventDefault();
        const cm = editorState.codeEditorInstance;
        if (!cm) return;
        const line = $(this).data('line');
        const q = $cSearchInp.val().trim();
        unfoldContainingLine(cm, line);
        const lineStr = cm.getLine(line) || '';
        const ch = Math.max(0, lineStr.toLowerCase().indexOf(q.toLowerCase()));
        $cSearchInp.blur();

        cm.setSelection({ line: line, ch: ch }, { line: line, ch: ch + q.length });
        const coords = cm.charCoords({ line: line, ch: 0 }, 'local');
        cm.scrollTo(null, Math.max(0, coords.top - 24));

        if (!isCompactMobileViewport() && (stWin.innerWidth || window.innerWidth) >= 768) cm.focus();
        updateActiveLineAndBraces(cm);
        updateStickyContextBar(cm, 'cursor');
        cm.addLineClass(line, 'background', 'cm-flash-highlight');
        setTimeout(() => {
            try { cm.removeLineClass(line, 'background', 'cm-flash-highlight'); } catch (err) {}
        }, 1500);

        $cSearchDrop.hide();
    });

    const $mSearchInp = $('#memo-search-input', stDoc);
    const $mSearchDrop = $('#memo-search-dropdown', stDoc);
    $mSearchInp.off('input.quickcss focus.quickcss').on('input.quickcss focus.quickcss', function () {
        const q = $(this).val().trim().toLowerCase();
        $mSearchDrop.empty();
        if (!q) { $mSearchDrop.hide(); return; }
        updateDropdownHeight($mSearchDrop);
        let count = 0;

        function searchNodes(list, pathInfo) {
            for (const node of list) {
                const currentPath = { ...pathInfo };
                if (node.type === 'category') currentPath.catTitle = node.title;
                if (node.type === 'subcategory') currentPath.subTitle = node.title;

                if (node.type === 'item') {
                    const title = node.name || '';
                    const content = String(node.content || '');

                    if (title.toLowerCase().includes(q) || content.toLowerCase().includes(q)) {
                        let headerStr = currentPath.catTitle || '';
                        if (currentPath.subTitle) headerStr += ` | ${currentPath.subTitle}`;

                        const safeTitle = title.replace(/</g, '&lt;').replace(/>/g, '&gt;');
                        const hlTitle = safeTitle.replace(new RegExp(`(${escapeRegExp(q)})`, 'gi'), '<span class="vce-highlight-text">$1</span>');

                        let contentSnippet = content.replace(/\n/g, ' ').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                        const matchIdx = contentSnippet.toLowerCase().indexOf(q);
                        if (matchIdx > -1) {
                            const start = Math.max(0, matchIdx - 15);
                            contentSnippet =
                                (start > 0 ? '...' : '') +
                                contentSnippet.substring(start, start + 40) +
                                (contentSnippet.length > start + 40 ? '...' : '');
                        } else {
                            contentSnippet = contentSnippet.substring(0, 40) + (contentSnippet.length > 40 ? '...' : '');
                        }
                        const hlContent = contentSnippet.replace(new RegExp(`(${escapeRegExp(q)})`, 'gi'), '<span class="vce-highlight-text">$1</span>');

                        const topHtml = `<div style="font-size:calc(var(--ui-font-size) - 1px);color:var(--bgm-subtext, #a1a1aa);margin-bottom:4px;">${headerStr}</div>`;
                        const divider = `<div style="height:1px;background:var(--bgm-border, rgba(128,128,128,0.24));margin:4px 0;"></div>`;
                        const botHtml = `<div style="font-size:var(--ui-font-size);color:var(--bgm-text, #ececec);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"><span style="color:var(--bgm-accent, #5c8cff);">[${hlTitle}]</span> <span style="color:var(--bgm-subtext, #a1a1aa);">${hlContent}</span></div>`;

                        $mSearchDrop.append($(`<div class="vce-search-item" data-id="${node.id}" style="padding:10px;">${topHtml}${divider}${botHtml}</div>`));
                        if (++count >= 100) return;
                    }
                }

                if (node.children) {
                    searchNodes(node.children, currentPath);
                }
                if (count >= 100) return;
            }
        }
        searchNodes(editorState.memoData, {});
        count > 0 ? $mSearchDrop.show() : $mSearchDrop.hide();
    });
    $mSearchInp.off('blur.quickcss').on('blur.quickcss', () => setTimeout(() => $mSearchDrop.hide(), 300));

    $mSearchDrop.off('mousedown.quickcss').on('mousedown.quickcss', '.vce-search-item', function (e) {
        e.preventDefault();
        const id = $(this).data('id');
        $mSearchInp.blur();
        $mSearchDrop.hide();

        const pathNodes = [];
        let found = false;
        function traverse(list) {
            for (const node of list) {
                pathNodes.push(node);
                if (node.id === id) { found = true; return; }
                if (node.children) {
                    traverse(node.children);
                    if (found) return;
                }
                pathNodes.pop();
            }
        }
        traverse(editorState.memoData);
        if (found) {
            pathNodes.forEach((n) => { n.collapsed = false; });
            saveMemoData();
            renderMemo();
        }

        setTimeout(() => {
            const $area = $(`#${MEMO_CONTAINER_ID}`, stDoc);
            const $el = $area.find(`[data-id="${id}"]`);
            if ($el.length && $area.length) {
                const topPos = $el.offset().top - $area.offset().top + $area.scrollTop();
                $area[0].scrollTop = Math.max(0, topPos - 15);
                const targetBlock = $el.hasClass('memo-item-row') ? $el : $el.children('.memo-cat-header, .memo-sub-header');
                targetBlock.addClass('vce-flash-highlight');
                setTimeout(() => targetBlock.removeClass('vce-flash-highlight'), 1200);
            }
        }, 10);
    });

    $(stDoc).off('click.quickcssSearchDismiss').on('click.quickcssSearchDismiss', (e) => {
        if (!$(e.target).closest('.vce-search-wrapper, #sym-more-btn').length) {
            $vSearchDrop.hide();
            $cSearchDrop.hide();
            if ($mSearchDrop) $mSearchDrop.hide();
            $('#sym-more-dropdown', stDoc).hide();
        }
    });
}

export function bindEvents() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();
    const isMobile = isEditorMobile();
    if (!$) return;

    const $panel = $(`#${PANEL_ID}`, stDoc);

    $panel.off('mousedown.quickcss touchstart.quickcss pointerdown.quickcss click.quickcss')
        .on('mousedown.quickcss touchstart.quickcss pointerdown.quickcss click.quickcss', (e) => {
            e.stopPropagation();
        });

    $panel.off('mousedown.quickcssBtn touchstart.quickcssBtn')
        .on('mousedown.quickcssBtn touchstart.quickcssBtn', `#${TOOLBAR_COLLAPSE_BTN_ID}, .code-tools-btn, .sym-btn, .sym-drop-item, .vce-color-fmt-btn, .target-btn`, function (e) {
            const isSym = $(this).hasClass('sym-btn') || $(this).hasClass('sym-drop-item');
            if (e.type === 'mousedown' && !$(this).hasClass('target-btn') && !$(this).hasClass('vce-color-fmt-btn')) {
                e.preventDefault();
            } else if (e.type === 'touchstart' && isSym) {
                e.preventDefault();
                if (!$(this).data('handled')) {
                    $(this).data('handled', true);
                    setTimeout(() => $(this).data('handled', false), 300);
                    $(this).trigger('click');
                }
            }
        });

    if (editorState.hintsObserver) {
        try { editorState.hintsObserver.disconnect(); } catch (e) {}
    }
    editorState.hintsObserver = new MutationObserver((mutations) => {
        mutations.forEach((m) => {
            m.addedNodes.forEach((node) => {
                if (node.nodeType === 1 && node.classList.contains('CodeMirror-hints')) {
                    node.addEventListener('mousedown', (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                    });
                    node.addEventListener('touchstart', (e) => { e.stopPropagation(); }, { passive: false });

                    const stopIt = (e) => e.stopPropagation();
                    ['pointerdown', 'click'].forEach((evt) => {
                        node.addEventListener(evt, stopIt);
                    });
                }
            });
        });
    });
    editorState.hintsObserver.observe(stDoc.body, { childList: true });

    $(stDoc).off('mousedown.quickcssHints touchstart.quickcssHints pointerdown.quickcssHints click.quickcssHints', '.CodeMirror-hints, .CodeMirror-hint');
    $(stDoc).on('mousedown.quickcssHints touchstart.quickcssHints pointerdown.quickcssHints click.quickcssHints', '.CodeMirror-hints, .CodeMirror-hint', function (e) {
        e.stopPropagation();
    });

    $(`#${TOOLBAR_COLLAPSE_BTN_ID}`, stDoc).off('click.quickcss').on('click.quickcss', function (e) {
        e.stopPropagation();
        if (editorState.codeEditorInstance) {
            const info = editorState.codeEditorInstance.getScrollInfo();
            const isCollapsed = $panel.toggleClass('toolbar-hidden').hasClass('toolbar-hidden');
            $(this).find('i').attr('class', isCollapsed ? 'fa-solid fa-chevron-down' : 'fa-solid fa-chevron-up');
            setTimeout(() => {
                if (editorState.codeEditorInstance) {
                    editorState.codeEditorInstance.refresh();
                    editorState.codeEditorInstance.scrollTo(info.left, info.top);
                }
            }, 350);
        } else {
            const isCollapsed = $panel.toggleClass('toolbar-hidden').hasClass('toolbar-hidden');
            $(this).find('i').attr('class', isCollapsed ? 'fa-solid fa-chevron-down' : 'fa-solid fa-chevron-up');
        }
    });

    const toggleSidebar = () => { $('.panel-sidebar', stDoc).toggleClass('open'); };
    $(`#${SIDEBAR_TOGGLE_BTN_ID}`, stDoc).off('click.quickcss').on('click.quickcss', (e) => { e.stopPropagation(); toggleSidebar(); });
    $('.panel-sidebar-overlay', stDoc).off('click.quickcss').on('click.quickcss', toggleSidebar);

    $panel.off('click.quickcssTab', '.sidebar-btn[data-tab]').on('click.quickcssTab', '.sidebar-btn[data-tab]', function (e) {
        e.stopPropagation();
        const tab = $(this).data('tab');
        $('.sidebar-btn[data-tab]', stDoc).removeClass('active');
        $(this).addClass('active');
        $('.tab-page', stDoc).removeClass('active');
        $(`#page-${tab}`, stDoc).addClass('active');
        $('.panel-sidebar', stDoc).removeClass('open');

        if (tab === 'visual') {
            flushPendingCssSync();
            readAndRenderCSS();
        }
        if (tab === 'code' && editorState.codeEditorInstance) {
            if (editorState.codeMirrorDirtyFromVisual) {
                clearTimeout(editorState.visualCmSyncTimer);
                editorState.visualCmSyncTimer = null;
                editorState.codeMirrorDirtyFromVisual = false;
                const latestVal = String(getCustomCssTextarea().val() || '');
                if (editorState.codeEditorInstance.getValue() !== latestVal) {
                    const scrollInfo = editorState.codeEditorInstance.getScrollInfo();
                    editorState.codeEditorInstance.setValue(latestVal);
                    editorState.lastSyncedCss = latestVal;
                    editorState.codeEditorInstance.scrollTo(scrollInfo.left, scrollInfo.top);
                    scheduleBraceCheck(editorState.codeEditorInstance, 260);
                }
            }
            editorState.codeEditorInstance.refresh();
        }
        if (tab === 'memo') renderMemo();
    });

    $panel.off('click.quickcssSwitch', '[data-stbc-sidebar-tool]').on('click.quickcssSwitch', '[data-stbc-sidebar-tool]', function (e) {
        e.stopPropagation();
        const targetTool = $(this).attr('data-stbc-sidebar-tool');
        if (!targetTool) return;
        flushPendingCssSync();
        $('.panel-sidebar', stDoc).removeClass('open');
        switchToToolboxModule(targetTool);
    });

    $('body', stDoc)
        .off('click.quickcss', `#${BUTTON_ID}`)
        .on('click.quickcss', `#${BUTTON_ID}`, (e) => {
            e.stopPropagation();
            openCssEditorPanel();
        });

    $('#code-btn-undo', stDoc).off('click.quickcss').on('click.quickcss', () => {
        if (editorState.codeEditorInstance) editorState.codeEditorInstance.undo();
    });
    $('#code-btn-redo', stDoc).off('click.quickcss').on('click.quickcss', () => {
        if (editorState.codeEditorInstance) editorState.codeEditorInstance.redo();
    });
    $('#code-btn-search', stDoc).off('click.quickcss').on('click.quickcss', () => {
        $('#code-search-bar-container', stDoc).slideToggle(200);
    });

    $('#code-btn-reset', stDoc).off('click.quickcss').on('click.quickcss', () => {
        if (stWin.confirm('确定要撤销本次打开编辑器后的所有修改，重置为初始状态吗？\n(这将会覆盖当前编辑器中的所有内容)')) {
            if (editorState.initialSessionCss !== null && editorState.codeEditorInstance) {
                getCustomCssTextarea().val(editorState.initialSessionCss);
                editorState.codeEditorInstance.setValue(editorState.initialSessionCss);
                editorState.lastSyncedCss = editorState.initialSessionCss;
                checkBraces(editorState.codeEditorInstance);

                if ($('#page-visual', stDoc).hasClass('active')) readAndRenderCSS();

                triggerSave();
                notify('success', '已重置为本次打开时的状态', 'CSS编辑器');
            }
        }
    });

    $('#code-scroll-btn', stDoc).off('click.quickcss').on('click.quickcss', function (e) {
        e.preventDefault();
        e.stopPropagation();
        const cm = editorState.codeEditorInstance;
        if (!cm) return;
        const $icon = $(this).find('i');
        const info = cm.getScrollInfo();
        const maxScroll = info.height - info.clientHeight;
        const atBottom = info.top >= maxScroll - 5;

        if (!atBottom) {
            cm.scrollTo(null, info.height);
            $icon.removeClass('fa-arrow-down').addClass('fa-arrow-up');
            $(this).attr('title', '回顶');
        } else {
            cm.scrollTo(null, 0);
            $icon.removeClass('fa-arrow-up').addClass('fa-arrow-down');
            $(this).attr('title', '回底');
        }
    });

    $('#code-btn-symbols', stDoc).off('click.quickcss').on('click.quickcss', function () {
        $('#code-symbols-bar-container', stDoc).slideToggle(200);
    });

    $('#code-symbols-bar', stDoc).off('click.quickcss').on('click.quickcss', '.sym-btn, .sym-drop-item', function () {
        if ($(this).attr('id') === 'sym-more-btn') {
            $('#sym-more-dropdown', stDoc).toggle();
            return;
        }
        $('#sym-more-dropdown', stDoc).hide();

        const cm = editorState.codeEditorInstance;
        if (!cm) return;
        const sym = $(this).attr('data-sym') || $(this).text().trim();
        const doc = cm.getDoc();

        if (sym === '{}') {
            const cursor = doc.getCursor();
            const lineText = doc.getLine(cursor.line);
            const indentMatch = lineText.match(/^\s*/);
            const baseIndent = indentMatch ? indentMatch[0] : '';
            const tabSize = cm.getOption('indentUnit') || 4;
            const extraIndent = ' '.repeat(tabSize);

            doc.replaceSelection('{\n' + baseIndent + extraIndent + '\n' + baseIndent + '}');
            doc.setCursor({ line: cursor.line + 1, ch: baseIndent.length + tabSize });
        } else {
            const cursor = doc.getCursor();
            doc.replaceSelection(sym);
            if (sym === '()' || sym === '[]' || sym === '""') {
                doc.setCursor({ line: cursor.line, ch: cursor.ch + 1 });
            } else if (sym === '/*  */') {
                doc.setCursor({ line: cursor.line, ch: cursor.ch + 3 });
            }
        }
        if (!isMobile) cm.focus();
    });

    $('#visual-scroll-btn', stDoc).off('click.quickcss').on('click.quickcss', function (e) {
        e.preventDefault();
        e.stopPropagation();
        const container = stDoc.getElementById(PALETTE_CONTAINER_ID);
        if (!container) return;
        const $icon = $(this).find('i');
        const maxScroll = container.scrollHeight - container.clientHeight;
        const atBottom = container.scrollTop >= maxScroll - 5;

        if (!atBottom) {
            container.scrollTop = container.scrollHeight;
            $icon.removeClass('fa-arrow-down').addClass('fa-arrow-up');
            $(this).attr('title', '回顶');
        } else {
            container.scrollTop = 0;
            $icon.removeClass('fa-arrow-up').addClass('fa-arrow-down');
            $(this).attr('title', '回底');
        }
    });

    $('#visual-save-btn, #code-save-btn', stDoc).off('click.quickcss').on('click.quickcss', () => {
        flushPendingCssSync();
        triggerSave();
    });
    setupMemoEvents();
    setupSearch();
    setupPlainCssEditor();
    bindCodeNavEvents();
    setupFloatingBase();
    applySizes();

    $('#set-mobile-compact, #set-reset-sizes-btn', stDoc)
        .off('change.quickcssFit click.quickcssFit')
        .on('change.quickcssFit click.quickcssFit', () => {
            if (!editorState.hasUserResized) {
                setTimeout(() => autoFitPanelWidth(true), 20);
            }
        });

    const vp = stWin.visualViewport || window.visualViewport;
    if (vp) {
        const onVpResize = () => {
            if (!isMobile && !isCompactMobileViewport()) return;
            const panel = stDoc.getElementById(PANEL_ID);
            const overlay = stDoc.getElementById(OVERLAY_ID);
            if (!panel || (!panel.classList.contains('vce-active') && !(overlay && overlay.classList.contains('vce-active')))) return;

            const screenHeight = (stWin.screen && stWin.screen.height) || stWin.innerHeight || window.innerHeight;
            if (vp.height < screenHeight * 0.72) {
                panel.classList.add('vce-keyboard-open');
                panel.style.height = Math.max(220, Math.floor(vp.height - 10)) + 'px';
                panel.style.top = Math.max(4, Math.floor((vp.offsetTop || 0) + 5)) + 'px';
                if (
                    editorState.codeEditorInstance &&
                    $('#page-code', stDoc).hasClass('active') &&
                    !editorState.activeBlockEditRange &&
                    !editorState.isPointerSelecting &&
                    !editorState.codeEditorInstance.somethingSelected()
                ) {
                    setTimeout(() => {
                        if (
                            editorState.codeEditorInstance &&
                            !editorState.activeBlockEditRange &&
                            !editorState.isPointerSelecting &&
                            !editorState.codeEditorInstance.somethingSelected()
                        ) {
                            editorState.codeEditorInstance.refresh();
                            editorState.codeEditorInstance.scrollIntoView(editorState.codeEditorInstance.getCursor(), 36);
                        }
                    }, 90);
                }
            } else {
                const wasKbOpen = panel.classList.contains('vce-keyboard-open');
                panel.classList.remove('vce-keyboard-open');
                const useCompact = isCompactMobileViewport() && editorState.appSettings.mobileCompactMode !== false;
                const fullH = stWin.innerHeight || window.innerHeight;
                const defaultH = useCompact ? '88vh' : '75vh';
                const defaultTop = useCompact ? `${Math.max(10, Math.round(fullH * 0.035))}px` : '60px';
                panel.style.height = editorState.hasUserResized && panel.dataset.userHeight ? panel.dataset.userHeight : defaultH;
                panel.style.top = editorState.hasUserResized && panel.dataset.userTop ? panel.dataset.userTop : defaultTop;
                if (wasKbOpen && editorState.codeEditorInstance) {
                    setTimeout(() => {
                        if (editorState.codeEditorInstance) editorState.codeEditorInstance.refresh();
                    }, 60);
                }
            }

            setTimeout(() => {
                const $panelContent = $('.panel-content', stDoc);
                if ($panelContent.length) {
                    $('.vce-search-dropdown:visible', stDoc).css('max-height', ($panelContent.height() - 110) + 'px');
                }
            }, 50);
        };
        vp.addEventListener('resize', onVpResize);
        editorState.cleanupFns.push(() => vp.removeEventListener('resize', onVpResize));
    }

    $(stWin).off('resize.quickcss').on('resize.quickcss', () => {
        const screenWidth = stWin.innerWidth || window.innerWidth;
        const screenHeight = stWin.innerHeight || window.innerHeight;

        const newIsSmallScreen = screenWidth <= 850;
        const panel = stDoc.getElementById(PANEL_ID);
        const ball = stDoc.getElementById(FLOATING_BALL_ID);

        if (!editorState.isCurrentlySmallScreen && newIsSmallScreen) {
            if (panel) editorState.desktopPanelState = { w: panel.style.width, h: panel.style.height, l: panel.style.left, t: panel.style.top };
            if (ball) editorState.desktopBallState = { l: ball.style.left, t: ball.style.top };
        } else if (editorState.isCurrentlySmallScreen && !newIsSmallScreen) {
            if (panel && editorState.hasUserResized) {
                panel.style.width = editorState.desktopPanelState.w || '850px';
                panel.style.height = editorState.desktopPanelState.h || '850px';
                panel.style.left = editorState.desktopPanelState.l;
                panel.style.top = editorState.desktopPanelState.t;
            }
            if (ball) {
                ball.style.left = editorState.desktopBallState.l;
                ball.style.top = editorState.desktopBallState.t;
            }
        }
        editorState.isCurrentlySmallScreen = newIsSmallScreen;

        applySizes();
        if (editorState.codeEditorInstance) {
            updateAdaptiveViewportMargin(editorState.codeEditorInstance);
        }

        if (panel) {
            if (!editorState.hasUserResized) {
                autoFitPanelWidth();
            } else if (newIsSmallScreen) {
                const rect = panel.getBoundingClientRect();
                const currentWidth = parseInt(panel.style.width, 10) || rect.width;
                const currentHeight = parseInt(panel.style.height, 10) || rect.height;

                if (currentWidth > screenWidth * 0.98) panel.style.width = Math.round(screenWidth * 0.97) + 'px';
                if (currentHeight > screenHeight * 0.95) panel.style.height = Math.round(screenHeight * 0.94) + 'px';

                const newRect = panel.getBoundingClientRect();
                if (newRect.left + newRect.width > screenWidth) panel.style.left = Math.max(0, screenWidth - newRect.width - 6) + 'px';
                if (newRect.top + newRect.height > screenHeight) panel.style.top = Math.max(0, screenHeight - newRect.height - 6) + 'px';
            }
        }

        if (ball && !ball.classList.contains('hidden')) {
            if (ball.dataset.leftRatio !== undefined && ball.dataset.topRatio !== undefined && newIsSmallScreen) {
                const newLeft = parseFloat(ball.dataset.leftRatio) * screenWidth;
                const newTop = parseFloat(ball.dataset.topRatio) * screenHeight;
                ball.style.left = Math.max(0, Math.min(newLeft, screenWidth - 50)) + 'px';
                ball.style.top = Math.max(0, Math.min(newTop, screenHeight - 50)) + 'px';
            } else if (!editorState.hasUserResized && newIsSmallScreen) {
                ball.style.left = (screenWidth / 2 - 25) + 'px';
                ball.style.top = (screenHeight / 2 - 25) + 'px';
            }
        }

        setTimeout(() => {
            const $panelContent = $('.panel-content', stDoc);
            if ($panelContent.length) {
                $('.vce-search-dropdown:visible', stDoc).css('max-height', ($panelContent.height() - 110) + 'px');
            }
        }, 50);
    });
}
