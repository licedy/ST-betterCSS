import { rescueLegacyFetchHijack } from './src/shared/fetch-rescue.js';
import { getJq, getStDoc, getStWin } from './src/shared/env.js';
import { exportUnifiedToolboxBackup, importUnifiedToolboxBackupFromFile } from './src/shared/backup.js';
import { initThemeHub, teardownThemeHub } from './src/shared/theme-hub.js';
import {
    openLastOrDefaultToolboxModule,
    registerToolboxModule,
    switchToToolboxModule,
} from './src/shared/toolbox.js';
import {
    loadModuleSettings,
    removeAllElementsById,
    saveModuleSettings,
} from './src/shared/utils.js';
import { PLUGIN_ID, PLUGIN_NAME, PLUGIN_VERSION } from './src/shared/version.js';
import { hideBgmPopup, initBgmModule, openBgmPopup, teardownBgmModule } from './src/bgm/index.js';
import { hideCssEditorPanel, initCssEditorModule, openCssEditor, teardownCssEditorModule } from './src/css-editor/index.js';
import {
    hideFontManager,
    initFontManagerModule,
    openFontManager,
    teardownFontManagerModule,
} from './src/font-manager/index.js';
import {
    forceResetSaveAsGuard,
    hideCssTemplatesModal,
    initCssTemplatesModule,
    openCssTemplatesModal,
    setupSaveAsGuard,
    teardownCssTemplatesModule,
} from './src/css-templates/index.js';
import {
    initFloatingDockModule,
    openFloatingDockManager,
    teardownFloatingDockModule,
} from './src/floating-dock/index.js';

const SETTINGS_CARD_ID = 'st-bettercss-settings-card';
const UNIFIED_MENU_BTN_ID = 'st-bettercss-menu-btn';
const DOCK_MENU_BTN_ID = 'st-bettercss-dock-menu-btn';
const LEGACY_MENU_BTN_IDS = ['native-bgm-menu-btn', 'quick-css-editor-btn', 'fontManagerMenuButton'];

function ensureUnifiedMenuButton() {
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return false;

    // 清理旧版独立脚本可能遗留的扩展菜单入口，统一收拢至「美化工具箱」总入口
    LEGACY_MENU_BTN_IDS.forEach((id) => removeAllElementsById(stDoc, id));

    const $menu = $('#extensionsMenu', stDoc);
    if ($menu.length === 0) return false;

    const existing = stDoc.querySelectorAll(`[id="${UNIFIED_MENU_BTN_ID}"]`);
    if (existing.length > 1) {
        for (let i = 1; i < existing.length; i++) {
            if (existing[i].parentNode) existing[i].parentNode.removeChild(existing[i]);
        }
    }

    if ($menu.find(`#${UNIFIED_MENU_BTN_ID}`).length === 0) {
        const $btn = $(`
            <div id="${UNIFIED_MENU_BTN_ID}" class="list-group-item flex-container flexGap5 interactable" tabindex="0" title="打开美化工具箱（美化配方 / CSS 编辑 / 字体管理 / CSS 模板）">
                <i class="fa-solid fa-wand-magic-sparkles"></i>
                <span>${PLUGIN_NAME}</span>
            </div>
        `);
        $btn.on('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            $menu.hide();
            openLastOrDefaultToolboxModule();
        });
        $menu.append($btn);
    }

    // 独立工具入口：悬浮窗收纳（不与四合一美化面板强绑定）
    const dockEnabled = loadModuleSettings().enableFloatingDock !== false;
    if (dockEnabled) {
        const existingDock = stDoc.querySelectorAll(`[id="${DOCK_MENU_BTN_ID}"]`);
        if (existingDock.length > 1) {
            for (let i = 1; i < existingDock.length; i++) {
                if (existingDock[i].parentNode) existingDock[i].parentNode.removeChild(existingDock[i]);
            }
        }
        if ($menu.find(`#${DOCK_MENU_BTN_ID}`).length === 0) {
            const $dockBtn = $(`
                <div id="${DOCK_MENU_BTN_ID}" class="list-group-item flex-container flexGap5 interactable" tabindex="0" title="管理悬浮窗收纳边栏（贴边单隆起收纳第三方悬浮球）">
                    <i class="fa-solid fa-layer-group"></i>
                    <span>悬浮窗收纳</span>
                </div>
            `);
            $dockBtn.on('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                $menu.hide();
                initFloatingDockModule();
                openFloatingDockManager('items');
            });
            $menu.append($dockBtn);
        }
    } else {
        removeAllElementsById(stDoc, DOCK_MENU_BTN_ID);
    }

    return true;
}

function injectExtensionSettingsCard() {
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return;

    const $host = $('#extensions_settings2', stDoc).length > 0
        ? $('#extensions_settings2', stDoc)
        : $('#extensions_settings', stDoc);
    if ($host.length === 0) return;
    if ($(`#${SETTINGS_CARD_ID}`, stDoc).length > 0) return;

    const settings = loadModuleSettings();

    const $card = $(`
        <div id="${SETTINGS_CARD_ID}" class="inline-drawer">
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>${PLUGIN_NAME}（${PLUGIN_ID}）</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <div class="stbc-settings-body">
                    <div class="stbc-version-row">
                        <span>SillyTavern / TauriTavern 原生美化整合插件</span>
                        <span class="stbc-version-badge">v${PLUGIN_VERSION}</span>
                    </div>

                    <div class="stbc-group-label">美化套件（四合一面板内互切）</div>

                    <div class="stbc-toggle-row">
                        <label class="stbc-toggle-label">
                            <input type="checkbox" id="stbc-toggle-bgm" ${settings.enableBgm ? 'checked' : ''} />
                            <span>启用「美化配方」（换图、配色与预设方案）</span>
                        </label>
                        <button type="button" class="stbc-launch-btn" id="stbc-open-bgm">打开</button>
                    </div>

                    <div class="stbc-toggle-row">
                        <label class="stbc-toggle-label">
                            <input type="checkbox" id="stbc-toggle-css-editor" ${settings.enableCssEditor ? 'checked' : ''} />
                            <span>启用「CSS 编辑器」</span>
                        </label>
                        <button type="button" class="stbc-launch-btn" id="stbc-open-css-editor">打开</button>
                    </div>

                    <div class="stbc-toggle-row">
                        <label class="stbc-toggle-label">
                            <input type="checkbox" id="stbc-toggle-font-manager" ${settings.enableFontManager ? 'checked' : ''} />
                            <span>启用「字体管理器 Pro」（含独立正文字重与段首缩进）</span>
                        </label>
                        <button type="button" class="stbc-launch-btn" id="stbc-open-font-manager">打开</button>
                    </div>

                    <div class="stbc-toggle-row">
                        <label class="stbc-toggle-label">
                            <input type="checkbox" id="stbc-toggle-css-templates" ${settings.enableCssTemplates ? 'checked' : ''} />
                            <span>启用「自定义 CSS 模板管理」（工具箱内统一管理）</span>
                        </label>
                        <button type="button" class="stbc-launch-btn" id="stbc-open-css-templates">打开</button>
                    </div>

                    <div class="stbc-group-label">独立增强工具（各自独立入口与开关）</div>

                    <div class="stbc-toggle-row">
                        <label class="stbc-toggle-label">
                            <input type="checkbox" id="stbc-toggle-floating-dock" ${settings.enableFloatingDock ? 'checked' : ''} />
                            <span>启用「悬浮窗收纳边栏」（贴边单隆起收纳多个悬浮球）</span>
                        </label>
                        <button type="button" class="stbc-launch-btn" id="stbc-open-floating-dock">管理</button>
                    </div>

                    <div class="stbc-backup-box">
                        <div class="stbc-backup-title">工具箱全量备份与一键恢复</div>
                        <label class="stbc-backup-check">
                            <input type="checkbox" id="stbc-backup-include-media" checked />
                            <span>包含本地字体与本地图片（勾选体积较大，适合换设备迁移）</span>
                        </label>
                        <div class="stbc-backup-actions">
                            <button type="button" class="stbc-launch-btn stbc-backup-btn" id="stbc-export-all-btn">
                                <i class="fa-solid fa-file-export"></i> 导出全部配置
                            </button>
                            <button type="button" class="stbc-launch-btn stbc-backup-btn" id="stbc-import-all-btn">
                                <i class="fa-solid fa-file-import"></i> 导入全部配置
                            </button>
                            <input type="file" id="stbc-import-all-file" accept=".json,application/json" style="display:none;" />
                        </div>
                    </div>

                    <div class="stbc-rescue-box">
                        <div class="stbc-backup-title">旧版 CSS 模板脚本删不掉 / 停用断联修复</div>
                        <div class="stbc-rescue-desc">
                            若酒馆助手里停用或删除旧版「自定义 CSS 模板管理 v3」会断联并在刷新后恢复，请先点下方按钮恢复网络通道，再直接去酒馆助手删掉旧脚本（等 3 秒后再刷新）。
                        </div>
                        <button type="button" class="stbc-launch-btn stbc-rescue-btn" id="stbc-rescue-fetch-btn">
                            <i class="fa-solid fa-wrench"></i> 修复旧脚本断联（解锁停用/删除）
                        </button>
                    </div>

                    <div class="stbc-inherit-note">
                        已自动无感继承原酒馆助手脚本全部数据（ST_BGM_Theme_DB、quickCssSettings_ST / quickCssMemoData_ST、fontManagerDB / fmPro_*、cssTemplateBox）。建议在酒馆助手中停用旧脚本以避免重复加载；扩展菜单现已统一收拢为「${PLUGIN_NAME}」总入口。
                    </div>
                </div>
            </div>
        </div>
    `);

    $host.append($card);

    $card.find('#stbc-toggle-bgm').on('change', function () {
        const next = loadModuleSettings();
        next.enableBgm = !!$(this).prop('checked');
        saveModuleSettings(next);
        if (next.enableBgm) {
            initBgmModule();
        } else {
            teardownBgmModule();
        }
    });

    $card.find('#stbc-toggle-css-editor').on('change', async function () {
        const next = loadModuleSettings();
        next.enableCssEditor = !!$(this).prop('checked');
        saveModuleSettings(next);
        if (next.enableCssEditor) {
            await initCssEditorModule();
        } else {
            teardownCssEditorModule();
        }
    });

    $card.find('#stbc-toggle-font-manager').on('change', async function () {
        const next = loadModuleSettings();
        next.enableFontManager = !!$(this).prop('checked');
        saveModuleSettings(next);
        if (next.enableFontManager) {
            await initFontManagerModule();
        } else {
            teardownFontManagerModule();
        }
    });

    $card.find('#stbc-toggle-css-templates').on('change', function () {
        const next = loadModuleSettings();
        next.enableCssTemplates = !!$(this).prop('checked');
        saveModuleSettings(next);
        if (next.enableCssTemplates) {
            initCssTemplatesModule();
        } else {
            teardownCssTemplatesModule();
        }
    });

    $card.find('#stbc-toggle-floating-dock').on('change', function () {
        const next = loadModuleSettings();
        next.enableFloatingDock = !!$(this).prop('checked');
        saveModuleSettings(next);
        if (next.enableFloatingDock) {
            initFloatingDockModule();
        } else {
            teardownFloatingDockModule();
        }
        ensureUnifiedMenuButton();
    });

    $card.find('#stbc-open-bgm').on('click', () => {
        switchToToolboxModule('bgm');
    });

    $card.find('#stbc-open-css-editor').on('click', () => {
        switchToToolboxModule('css-editor');
    });

    $card.find('#stbc-open-font-manager').on('click', () => {
        switchToToolboxModule('font-manager');
    });

    $card.find('#stbc-open-css-templates').on('click', () => {
        switchToToolboxModule('css-templates');
    });

    $card.find('#stbc-open-floating-dock').on('click', () => {
        const cur = loadModuleSettings();
        if (!cur.enableFloatingDock) {
            cur.enableFloatingDock = true;
            saveModuleSettings(cur);
            $card.find('#stbc-toggle-floating-dock').prop('checked', true);
            ensureUnifiedMenuButton();
        }
        initFloatingDockModule();
        openFloatingDockManager('items');
    });

    $card.find('#stbc-export-all-btn').on('click', async function () {
        const $btn = $(this);
        if ($btn.prop('disabled')) return;
        const includeMedia = !!$card.find('#stbc-backup-include-media').prop('checked');
        $btn.prop('disabled', true);
        try {
            await exportUnifiedToolboxBackup({ includeMedia });
        } finally {
            $btn.prop('disabled', false);
        }
    });

    $card.find('#stbc-import-all-btn').on('click', () => {
        $card.find('#stbc-import-all-file').val('').trigger('click');
    });

    $card.find('#stbc-import-all-file').on('change', async function (e) {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const $btn = $card.find('#stbc-import-all-btn');
        $btn.prop('disabled', true);
        try {
            await importUnifiedToolboxBackupFromFile(file);
        } finally {
            $btn.prop('disabled', false);
            $(this).val('');
        }
    });

    $card.find('#stbc-rescue-fetch-btn').on('click', () => {
        rescueLegacyFetchHijack({
            beforeRestore: () => {
                forceResetSaveAsGuard();
            },
            afterRestore: () => {
                const latest = loadModuleSettings();
                if (latest.enableCssTemplates) {
                    setupSaveAsGuard();
                }
            },
        });
    });
}

async function bootstrap() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();
    if (stWin.__ST_BETTERCSS_BOOTSTRAPPED) return;
    stWin.__ST_BETTERCSS_BOOTSTRAPPED = true;

    registerToolboxModule({
        id: 'bgm',
        label: '美化配方',
        shortLabel: '美化配方',
        icon: 'fa-solid fa-paw',
        open: () => openBgmPopup('images'),
        hide: () => hideBgmPopup(),
    });
    registerToolboxModule({
        id: 'css-editor',
        label: 'CSS 编辑器',
        shortLabel: 'CSS 编辑',
        icon: 'fa-solid fa-code',
        open: (options) => openCssEditor(options),
        hide: () => hideCssEditorPanel(),
    });
    registerToolboxModule({
        id: 'font-manager',
        label: '字体管理',
        shortLabel: '字体',
        icon: 'fa-solid fa-font',
        open: () => openFontManager(),
        hide: () => hideFontManager(),
    });
    registerToolboxModule({
        id: 'css-templates',
        label: 'CSS 模板管理',
        shortLabel: '模板',
        icon: 'fa-solid fa-layer-group',
        open: () => openCssTemplatesModal(),
        hide: () => hideCssTemplatesModal(),
    });

    // 启动全局唯一主题/美化总控（替代各子模块重复轮询）
    initThemeHub();

    const settings = loadModuleSettings();

    if (settings.enableBgm) {
        initBgmModule();
    }

    if (settings.enableFontManager) {
        initFontManagerModule();
    }

    if (settings.enableCssTemplates) {
        setTimeout(() => {
            const latest = loadModuleSettings();
            if (latest.enableCssTemplates) {
                initCssTemplatesModule();
            }
        }, 260);
    }

    if (settings.enableCssEditor) {
        setTimeout(() => {
            const latest = loadModuleSettings();
            if (latest.enableCssEditor) {
                initCssEditorModule();
            }
        }, 480);
    }

    if (settings.enableFloatingDock) {
        setTimeout(() => {
            const latest = loadModuleSettings();
            if (latest.enableFloatingDock) {
                initFloatingDockModule();
            }
        }, 320);
    }

    ensureUnifiedMenuButton();
    setTimeout(ensureUnifiedMenuButton, 800);
    setTimeout(ensureUnifiedMenuButton, 2200);

    if ($) {
        $(stDoc)
            .off('click.stbcMenuGuard', '#extensionsMenuButton, .extensions_button')
            .on('click.stbcMenuGuard', '#extensionsMenuButton, .extensions_button', () => {
                setTimeout(ensureUnifiedMenuButton, 40);
            });
    }

    injectExtensionSettingsCard();
    setTimeout(injectExtensionSettingsCard, 1200);
    setTimeout(injectExtensionSettingsCard, 3500);

    stWin.addEventListener('pagehide', () => {
        if ($) {
            $(stDoc).off('.stbcMenuGuard');
        }
        teardownThemeHub();
        teardownBgmModule();
        teardownCssEditorModule();
        teardownFontManagerModule();
        teardownCssTemplatesModule();
        teardownFloatingDockModule();
        removeAllElementsById(stDoc, UNIFIED_MENU_BTN_ID);
        removeAllElementsById(stDoc, DOCK_MENU_BTN_ID);
    });
}

(function start() {
    const $ = getJq();
    if (typeof $ === 'function') {
        $(() => {
            bootstrap();
        });
    } else if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', bootstrap);
    } else {
        bootstrap();
    }
})();
