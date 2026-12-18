import { getJq, getStDoc, getStWin } from './src/shared/env.js';
import { refreshPluginUiThemeFromCurrentSt } from './src/shared/theme-sync.js';
import { registerToolboxModule, switchToToolboxModule } from './src/shared/toolbox.js';
import { PLUGIN_ID, PLUGIN_NAME, PLUGIN_VERSION } from './src/shared/version.js';
import { loadModuleSettings, saveModuleSettings } from './src/shared/utils.js';
import { hideBgmPopup, initBgmModule, openBgmPopup, teardownBgmModule } from './src/bgm/index.js';
import { hideCssEditorPanel, initCssEditorModule, openCssEditor, teardownCssEditorModule } from './src/css-editor/index.js';

const SETTINGS_CARD_ID = 'st-bettercss-settings-card';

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

                    <div class="stbc-toggle-row">
                        <label class="stbc-toggle-label">
                            <input type="checkbox" id="stbc-toggle-bgm" ${settings.enableBgm ? 'checked' : ''} />
                            <span>启用「主题一键换图与配色」</span>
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

                    <div class="stbc-inherit-note">
                        已自动无感继承原酒馆助手脚本数据（ST_BGM_Theme_DB、同步清单及 quickCssSettings_ST / quickCssMemoData_ST）。建议在酒馆助手中停用旧脚本以避免重复加载。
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

    $card.find('#stbc-open-bgm').on('click', () => {
        switchToToolboxModule('bgm');
    });

    $card.find('#stbc-open-css-editor').on('click', () => {
        switchToToolboxModule('css-editor');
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
        label: '换图配色',
        icon: 'fa-solid fa-paw',
        open: () => openBgmPopup('images'),
        hide: () => hideBgmPopup(),
    });
    registerToolboxModule({
        id: 'css-editor',
        label: 'CSS 编辑器',
        icon: 'fa-solid fa-code',
        open: () => openCssEditor(),
        hide: () => hideCssEditorPanel(),
    });

    refreshPluginUiThemeFromCurrentSt();
    if ($) {
        $(stDoc)
            .off('change.stbcThemeSync', '#themes')
            .on('change.stbcThemeSync', '#themes', () => {
                setTimeout(() => refreshPluginUiThemeFromCurrentSt(), 120);
                setTimeout(() => refreshPluginUiThemeFromCurrentSt(), 450);
            });
    }

    const settings = loadModuleSettings();

    if (settings.enableBgm) {
        initBgmModule();
    }

    if (settings.enableCssEditor) {
        setTimeout(() => {
            const latest = loadModuleSettings();
            if (latest.enableCssEditor) {
                initCssEditorModule();
            }
        }, 500);
    }

    injectExtensionSettingsCard();
    setTimeout(injectExtensionSettingsCard, 1200);
    setTimeout(injectExtensionSettingsCard, 3500);

    stWin.addEventListener('pagehide', () => {
        if ($) {
            $(stDoc).off('.stbcThemeSync');
        }
        teardownBgmModule();
        teardownCssEditorModule();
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
