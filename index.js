import { getJq, getStDoc, getStWin, notify } from './src/shared/env.js';
import {
    autoCleanupMigratedLegacyLocalStorage,
    cleanupAllLegacyCaches,
    getPluginModule,
    getPluginModules,
    MODULE_CATEGORIES,
    registerPluginModule,
    runAllPendingLegacyMigrations,
} from './src/shared/module-registry.js';
import { flushPendingMirrorWrite, formatFreedBytes, isUsingHostSyncedStorage } from './src/shared/storage-hub.js';
import {
    initLocalThemeMemory,
    isLocalThemeMemoryEnabled,
    setLocalThemeMemoryEnabled,
    teardownLocalThemeMemory,
} from './src/shared/local-theme-memory.js';
import { initQuickInvert, teardownQuickInvert } from './src/shared/quick-invert.js';
import { initThemeHub, teardownThemeHub } from './src/shared/theme-hub.js';
import {
    openLastOrDefaultToolboxModule,
    registerToolboxModule,
    switchToToolboxModule,
} from './src/shared/toolbox.js';
import {
    escapeHtml,
    getModuleEnabledFlag,
    loadModuleSettings,
    removeAllElementsById,
    setModuleEnabledFlag,
} from './src/shared/utils.js';
import { PLUGIN_ID, PLUGIN_NAME, PLUGIN_VERSION } from './src/shared/version.js';

const SETTINGS_CARD_ID = 'st-bettercss-settings-card';
const UNIFIED_MENU_BTN_ID = 'st-bettercss-menu-btn';
const LEGACY_MENU_BTN_IDS = ['native-bgm-menu-btn', 'quick-css-editor-btn', 'fontManagerMenuButton'];

function createLazyImporter(loader) {
    let loaded = null;
    let pending = null;
    const ensure = () => {
        if (loaded) return Promise.resolve(loaded);
        if (!pending) {
            pending = loader()
                .then((mod) => {
                    loaded = mod;
                    return mod;
                })
                .finally(() => {
                    pending = null;
                });
        }
        return pending;
    };
    return {
        ensure,
        peek: () => loaded,
    };
}

const lazyBgm = createLazyImporter(() => import('./src/bgm/index.js'));
const lazyFontManager = createLazyImporter(() => import('./src/font-manager/index.js'));
const lazyCssTemplates = createLazyImporter(() => import('./src/css-templates/index.js'));
const lazyCssEditor = createLazyImporter(() => import('./src/css-editor/index.js'));
const lazyFloatingDock = createLazyImporter(() => import('./src/floating-dock/index.js'));
const lazyAvatarStudio = createLazyImporter(() => import('./src/avatar-studio/index.js'));
const lazyBackup = createLazyImporter(() => import('./src/shared/backup.js'));
const lazyFetchRescue = createLazyImporter(() => import('./src/shared/fetch-rescue.js'));

function hasPrefixedStorageKey(storage, prefixes) {
    if (!storage) return false;
    try {
        for (let i = 0; i < storage.length; i++) {
            const k = storage.key(i);
            if (!k) continue;
            for (let p = 0; p < prefixes.length; p++) {
                if (k.startsWith(prefixes[p])) return true;
            }
        }
    } catch (e) {}
    return false;
}

function hasAnyExactStorageKey(storage, keys) {
    if (!storage) return false;
    try {
        for (let i = 0; i < keys.length; i++) {
            if (storage.getItem(keys[i]) !== null) return true;
        }
    } catch (e) {}
    return false;
}

function registerAllBuiltinModules() {
    // 1. 美化套件（共享美化工具箱顶部互切面板）
    registerPluginModule({
        id: 'bgm',
        storageKey: 'bgm',
        backupKey: 'bgm',
        name: '美化配方',
        shortLabel: '美化配方',
        description: '美化配方',
        icon: 'fa-solid fa-paw',
        category: 'beauty-suite',
        sourceType: 'migrated-script',
        defaultEnabled: true,
        launchText: '打开',
        initDelayMs: 0,
        init: async () => (await lazyBgm.ensure()).initBgmModule(),
        teardown: () => {
            const m = lazyBgm.peek();
            if (m) m.teardownBgmModule();
        },
        open: async () => (await lazyBgm.ensure()).openBgmPopup('images'),
        hide: () => {
            const m = lazyBgm.peek();
            if (m) m.hideBgmPopup();
        },
        exportData: async (includeMedia) => (await lazyBgm.ensure()).exportBgmData(includeMedia),
        importData: async (data) => (await lazyBgm.ensure()).importBgmData(data),
        migrateLegacy: async () => (await lazyBgm.ensure()).migrateBgmLegacy(),
        cleanupLegacy: async (options) => (await lazyBgm.ensure()).cleanupBgmLegacy(options),
        hasLegacyLocalStorage: () => false,
    });

    registerPluginModule({
        id: 'font-manager',
        storageKey: 'fontManager',
        backupKey: 'fontManager',
        name: '字体管理',
        shortLabel: '字体',
        description: '字体管理',
        icon: 'fa-solid fa-font',
        category: 'beauty-suite',
        sourceType: 'migrated-script',
        defaultEnabled: true,
        launchText: '打开',
        initDelayMs: 0,
        init: async () => (await lazyFontManager.ensure()).initFontManagerModule(),
        teardown: () => {
            const m = lazyFontManager.peek();
            if (m) m.teardownFontManagerModule();
        },
        open: async () => (await lazyFontManager.ensure()).openFontManager(),
        hide: () => {
            const m = lazyFontManager.peek();
            if (m) m.hideFontManager();
        },
        exportData: async (includeMedia) => (await lazyFontManager.ensure()).exportFontManagerData(includeMedia),
        importData: async (data) => (await lazyFontManager.ensure()).importFontManagerData(data),
        migrateLegacy: async () => (await lazyFontManager.ensure()).migrateFontManagerLegacy(),
        cleanupLegacy: async (options) => (await lazyFontManager.ensure()).cleanupFontManagerLegacy(options),
        purgeObsoleteCaches: async () => (await lazyFontManager.ensure()).purgeObsoleteFontManagerCaches(),
        hasLegacyLocalStorage: (s) => hasPrefixedStorageKey(s, ['fmPro_', 'fontManager']),
    });

    registerPluginModule({
        id: 'css-templates',
        storageKey: 'cssTemplates',
        backupKey: 'cssTemplates',
        name: 'CSS 模板管理',
        shortLabel: '模板',
        description: 'CSS 模板管理',
        icon: 'fa-solid fa-layer-group',
        category: 'beauty-suite',
        sourceType: 'migrated-script',
        defaultEnabled: true,
        launchText: '打开',
        initDelayMs: 240,
        init: async () => (await lazyCssTemplates.ensure()).initCssTemplatesModule(),
        teardown: () => {
            const m = lazyCssTemplates.peek();
            if (m) m.teardownCssTemplatesModule();
        },
        open: async () => (await lazyCssTemplates.ensure()).openCssTemplatesModal(),
        hide: () => {
            const m = lazyCssTemplates.peek();
            if (m) m.hideCssTemplatesModal();
        },
        exportData: async () => (await lazyCssTemplates.ensure()).exportCssTemplatesData(),
        importData: async (data) => (await lazyCssTemplates.ensure()).importCssTemplatesAndRefresh(data),
        migrateLegacy: async () => (await lazyCssTemplates.ensure()).migrateCssTemplatesLegacy(),
        cleanupLegacy: async (options) => (await lazyCssTemplates.ensure()).cleanupCssTemplatesLegacy(options),
        hasLegacyLocalStorage: (s) => hasAnyExactStorageKey(s, ['cssTemplateBox', 'ctm:groupOrder', 'ctm:collapsedGroups']),
    });

    // 2. 独立增强工具（原生新功能或独立脚本，拥有各自独立入口与开关）
    registerPluginModule({
        id: 'css-editor',
        storageKey: 'cssEditor',
        backupKey: 'cssEditor',
        name: 'CSS 编辑器',
        shortLabel: 'CSS 编辑',
        description: 'CSS 编辑器（含 AI 助手）',
        icon: 'fa-solid fa-code',
        category: 'standalone-tool',
        sourceType: 'migrated-script',
        defaultEnabled: true,
        launchText: '打开',
        initDelayMs: 0,
        menuEntry: {
            id: 'st-bettercss-css-editor-menu-btn',
            label: 'CSS 编辑器',
            title: '打开 CSS 编辑器与 AI 美化助手',
            icon: 'fa-solid fa-code',
        },
        // 启动阶段零模块下载/解析：仅写入防旧脚本冲突标记，真正点击打开或跳转时才按需动态加载整套编辑器与 CodeMirror
        init: () => {
            getStWin().__quickCssEditorInited = true;
            removeAllElementsById(getStDoc(), 'quick-css-editor-btn');
        },
        teardown: () => {
            const m = lazyCssEditor.peek();
            if (m) {
                m.teardownCssEditorModule();
            } else {
                getStWin().__quickCssEditorInited = false;
            }
        },
        open: async (options) => (await lazyCssEditor.ensure()).openCssEditor(options),
        hide: () => {
            const m = lazyCssEditor.peek();
            if (m) m.hideCssEditorPanel();
        },
        exportData: async () => (await lazyCssEditor.ensure()).exportCssEditorData(),
        importData: async (data) => (await lazyCssEditor.ensure()).importCssEditorData(data),
        migrateLegacy: async () => (await lazyCssEditor.ensure()).migrateCssEditorLegacy(),
        cleanupLegacy: async (options) => (await lazyCssEditor.ensure()).cleanupCssEditorLegacy(options),
        hasLegacyLocalStorage: (s) => hasAnyExactStorageKey(s, ['quickCssSettings_ST', 'quickCssMemoData_ST']),
    });

    registerPluginModule({
        id: 'floating-dock',
        storageKey: 'floatingDock',
        backupKey: 'floatingDock',
        name: '悬浮窗收纳',
        shortLabel: '悬浮窗收纳',
        description: '悬浮窗收纳',
        icon: 'fa-solid fa-layer-group',
        category: 'standalone-tool',
        sourceType: 'native',
        defaultEnabled: true,
        launchText: '管理',
        initDelayMs: 300,
        menuEntry: {
            id: 'st-bettercss-dock-menu-btn',
            label: '悬浮窗收纳',
            title: '管理悬浮窗收纳边栏',
            icon: 'fa-solid fa-layer-group',
        },
        init: async () => (await lazyFloatingDock.ensure()).initFloatingDockModule(),
        teardown: () => {
            const m = lazyFloatingDock.peek();
            if (m) m.teardownFloatingDockModule();
        },
        open: async () => (await lazyFloatingDock.ensure()).openFloatingDockManager('items'),
        hide: () => {
            const m = lazyFloatingDock.peek();
            if (m) m.hideFloatingDockManager();
        },
        exportData: async () => (await lazyFloatingDock.ensure()).exportFloatingDockData(),
        importData: async (data) => (await lazyFloatingDock.ensure()).importFloatingDockAndRefresh(data),
        migrateLegacy: async () => (await lazyFloatingDock.ensure()).migrateFloatingDockLegacy(),
        cleanupLegacy: async (options) => (await lazyFloatingDock.ensure()).cleanupFloatingDockLegacy(options),
        hasLegacyLocalStorage: (s) => hasAnyExactStorageKey(s, ['stBetterCss_FloatingDock_v1']),
    });

    registerPluginModule({
        id: 'avatar-studio',
        storageKey: 'avatarStudio',
        backupKey: 'avatarStudio',
        name: '头像工坊',
        shortLabel: '头像工坊',
        description: '头像工坊',
        icon: 'fa-solid fa-crop-simple',
        category: 'standalone-tool',
        sourceType: 'migrated-script',
        defaultEnabled: true,
        launchText: '图库',
        initDelayMs: 160,
        menuEntry: {
            id: 'st-bettercss-avatar-studio-menu-btn',
            label: '头像工坊',
            title: '打开头像工坊',
            icon: 'fa-solid fa-crop-simple',
        },
        init: async () => (await lazyAvatarStudio.ensure()).initAvatarStudioModule(),
        teardown: () => {
            const m = lazyAvatarStudio.peek();
            if (m) m.teardownAvatarStudioModule();
        },
        open: async () => (await lazyAvatarStudio.ensure()).openAvatarStudioHub(),
        hide: () => {
            const m = lazyAvatarStudio.peek();
            if (m) m.hideAvatarStudioUi();
        },
        exportData: async () => (await lazyAvatarStudio.ensure()).exportAvatarStudioData(),
        importData: async (data) => (await lazyAvatarStudio.ensure()).importAvatarStudioAndRefresh(data),
        migrateLegacy: async () => (await lazyAvatarStudio.ensure()).migrateAvatarStudioLegacy(),
        cleanupLegacy: async (options) => (await lazyAvatarStudio.ensure()).cleanupAvatarStudioLegacy(options),
        hasLegacyLocalStorage: (s) =>
            hasAnyExactStorageKey(s, [
                'TT_AVATAR_STUDIO_CHAT_ONLY_V11',
                'TT_AVATAR_STUDIO_CHAT_ONLY_V10',
                'TT_AVATAR_STUDIO_FILE_CACHE_V9',
                'TT_AVATAR_STUDIO_FILE_CACHE_V8',
                'TT_AVATAR_STUDIO_BACKUP_V7',
            ]),
    });

    // 将所有美化套件模块自动注册至顶部互切工具箱
    getPluginModules('beauty-suite').forEach((mod) => {
        registerToolboxModule({
            id: mod.id,
            label: mod.name,
            shortLabel: mod.shortLabel,
            icon: mod.icon,
            open: (options) => mod.open(options),
            hide: () => mod.hide(),
        });
    });
}

function ensureUnifiedMenuButton() {
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return false;

    // 清理旧版独立脚本可能遗留的扩展菜单入口，统一收拢至插件库总入口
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
        const beautyLabels = getPluginModules('beauty-suite')
            .map((m) => m.shortLabel)
            .join(' / ');
        const $btn = $(`
            <div id="${UNIFIED_MENU_BTN_ID}" class="list-group-item flex-container flexGap5 interactable" tabindex="0" title="打开${escapeHtml(PLUGIN_NAME)}（${escapeHtml(beautyLabels)}）">
                <i class="fa-solid fa-wand-magic-sparkles"></i>
                <span>${escapeHtml(PLUGIN_NAME)}</span>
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

    // 动态渲染所有带独立菜单入口的模块（如悬浮窗收纳及未来独立工具）
    const settings = loadModuleSettings();
    getPluginModules('standalone-tool').forEach((mod) => {
        if (!mod.menuEntry || !mod.menuEntry.id) return;
        const btnId = mod.menuEntry.id;
        const enabled = getModuleEnabledFlag(mod.id, settings, mod.defaultEnabled);
        if (!enabled) {
            removeAllElementsById(stDoc, btnId);
            return;
        }
        const dup = stDoc.querySelectorAll(`[id="${btnId}"]`);
        if (dup.length > 1) {
            for (let i = 1; i < dup.length; i++) {
                if (dup[i].parentNode) dup[i].parentNode.removeChild(dup[i]);
            }
        }
        if ($menu.find(`#${btnId}`).length === 0) {
            const $modBtn = $(`
                <div id="${escapeHtml(btnId)}" class="list-group-item flex-container flexGap5 interactable" tabindex="0" title="${escapeHtml(mod.menuEntry.title || mod.name)}">
                    <i class="${escapeHtml(mod.menuEntry.icon || mod.icon)}"></i>
                    <span>${escapeHtml(mod.menuEntry.label || mod.shortLabel)}</span>
                </div>
            `);
            $modBtn.on('click', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                $menu.hide();
                await mod.init();
                await mod.open();
            });
            $menu.append($modBtn);
        }
    });

    return true;
}

async function reloadAllEnabledModules() {
    const settings = loadModuleSettings();
    const modules = getPluginModules();
    for (const mod of modules) {
        if (!getModuleEnabledFlag(mod.id, settings, mod.defaultEnabled)) continue;
        try {
            await mod.teardown();
            await mod.init();
        } catch (e) {
            console.warn(`[ST-betterCSS] 重新加载模块 ${mod.id} 失败:`, e);
        }
    }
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
    const syncedBadgeText = isUsingHostSyncedStorage() ? '已同步' : '本地镜像';
    const localThemeMemChecked = isLocalThemeMemoryEnabled() ? 'checked' : '';

    const sectionsHtml = MODULE_CATEGORIES.map((cat) => {
        const mods = getPluginModules(cat.id);
        if (mods.length === 0) return '';
        const rowsHtml = mods
            .map((mod) => {
                const checked = getModuleEnabledFlag(mod.id, settings, mod.defaultEnabled) ? 'checked' : '';
                return `
                    <div class="stbc-toggle-row">
                        <label class="stbc-toggle-label">
                            <input type="checkbox" class="stbc-mod-toggle" data-mod-id="${escapeHtml(mod.id)}" ${checked} />
                            <span>${escapeHtml(mod.description)}</span>
                        </label>
                        <button type="button" class="stbc-launch-btn stbc-mod-launch" data-mod-id="${escapeHtml(mod.id)}">${escapeHtml(mod.launchText)}</button>
                    </div>
                `;
            })
            .join('');
        return `<div class="stbc-group-label">${escapeHtml(cat.title)}</div>${rowsHtml}`;
    }).join('');

    const $card = $(`
        <div id="${SETTINGS_CARD_ID}" class="inline-drawer">
            <div class="inline-drawer-toggle inline-drawer-header">
                <b>${escapeHtml(PLUGIN_NAME)}</b>
                <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
            </div>
            <div class="inline-drawer-content">
                <div class="stbc-settings-body">
                    <div class="stbc-version-row">
                        <span>${escapeHtml(PLUGIN_ID)} · ${escapeHtml(syncedBadgeText)}</span>
                        <span class="stbc-version-badge">v${escapeHtml(PLUGIN_VERSION)}</span>
                    </div>

                    ${sectionsHtml}

                    <div class="stbc-toggle-row" title="当前应用的整体美化、美化配方与字体排版仅存于本机浏览器缓存，绝不随跨端同步互相覆盖；字体库、方案库与配方库照常跨端同步">
                        <label class="stbc-toggle-label">
                            <input type="checkbox" id="stbc-local-theme-mem-toggle" ${localThemeMemChecked} />
                            <span>本机独立记忆当前美化与字体</span>
                        </label>
                    </div>

                    <div class="stbc-backup-box">
                        <div class="stbc-backup-title">全量备份</div>
                        <label class="stbc-backup-check">
                            <input type="checkbox" id="stbc-backup-include-media" checked />
                            <span>包含字体与图片</span>
                        </label>
                        <div class="stbc-backup-actions">
                            <button type="button" class="stbc-launch-btn stbc-backup-btn" id="stbc-export-all-btn">
                                <i class="fa-solid fa-file-export"></i> 导出
                            </button>
                            <button type="button" class="stbc-launch-btn stbc-backup-btn" id="stbc-import-all-btn">
                                <i class="fa-solid fa-file-import"></i> 导入
                            </button>
                            <input type="file" id="stbc-import-all-file" accept=".json,application/json" style="display:none;" />
                        </div>
                    </div>

                    <div class="stbc-backup-box">
                        <div class="stbc-backup-title">旧数据与缓存</div>
                        <div class="stbc-backup-actions">
                            <button type="button" class="stbc-launch-btn stbc-backup-btn" id="stbc-remerge-legacy-btn">
                                <i class="fa-solid fa-code-merge"></i> 合并旧数据
                            </button>
                            <button type="button" class="stbc-launch-btn stbc-backup-btn stbc-danger-btn" id="stbc-cleanup-legacy-btn">
                                <i class="fa-solid fa-broom"></i> 清理旧缓存
                            </button>
                        </div>
                    </div>

                    <div class="stbc-rescue-box">
                        <button type="button" class="stbc-launch-btn stbc-rescue-btn" id="stbc-rescue-fetch-btn">
                            <i class="fa-solid fa-wrench"></i> 修复旧脚本断联
                        </button>
                    </div>
                </div>
            </div>
        </div>
    `);

    $host.append($card);

    // 统一绑定模块启停开关
    $card.on('change', '.stbc-mod-toggle', async function () {
        const modId = String($(this).data('mod-id') || '');
        const mod = getPluginModule(modId);
        if (!mod) return;
        const enabled = !!$(this).prop('checked');
        setModuleEnabledFlag(modId, enabled);
        if (enabled) {
            await mod.init();
        } else {
            await mod.teardown();
        }
        ensureUnifiedMenuButton();
    });

    // 本机独立记忆当前整体美化与字体（纯浏览器缓存，不影响跨端同步）
    $card.find('#stbc-local-theme-mem-toggle').on('change', async function () {
        const enabled = !!$(this).prop('checked');
        setLocalThemeMemoryEnabled(enabled);
        if (enabled) {
            const fm = await lazyFontManager.ensure();
            fm.snapshotLocalDeviceFontState();
        }
        notify('info', enabled ? '已开启本机独立记忆当前美化与字体（电脑/手机各自记住）' : '已关闭本机独立记忆整体美化（字体仍保留本机缓存）', PLUGIN_NAME);
    });

    // 统一绑定模块快捷打开按钮
    $card.on('click', '.stbc-mod-launch', async function () {
        const modId = String($(this).data('mod-id') || '');
        const mod = getPluginModule(modId);
        if (!mod) return;

        if (mod.category === 'beauty-suite') {
            await switchToToolboxModule(modId);
            return;
        }

        const cur = loadModuleSettings();
        if (!getModuleEnabledFlag(modId, cur, mod.defaultEnabled)) {
            setModuleEnabledFlag(modId, true);
            $card.find(`.stbc-mod-toggle[data-mod-id="${modId}"]`).prop('checked', true);
            ensureUnifiedMenuButton();
        }
        await mod.init();
        await mod.open();
    });

    $card.find('#stbc-export-all-btn').on('click', async function () {
        const $btn = $(this);
        if ($btn.prop('disabled')) return;
        const includeMedia = !!$card.find('#stbc-backup-include-media').prop('checked');
        $btn.prop('disabled', true);
        try {
            const backupMod = await lazyBackup.ensure();
            await backupMod.exportUnifiedToolboxBackup({ includeMedia });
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
            const backupMod = await lazyBackup.ensure();
            await backupMod.importUnifiedToolboxBackupFromFile(file);
        } finally {
            $btn.prop('disabled', false);
            $(this).val('');
        }
    });

    $card.find('#stbc-remerge-legacy-btn').on('click', async function () {
        const $btn = $(this);
        if ($btn.prop('disabled')) return;
        $btn.prop('disabled', true);
        try {
            const summary = await runAllPendingLegacyMigrations({ forceRecheck: true, silent: false });
            if (summary && summary.length > 0) {
                await reloadAllEnabledModules();
            }
        } finally {
            $btn.prop('disabled', false);
        }
    });

    $card.find('#stbc-cleanup-legacy-btn').on('click', async function () {
        const $btn = $(this);
        if ($btn.prop('disabled')) return;
        const stWin = getStWin();
        const confirmed = stWin.confirm(
            '确定要清理本机已迁移的旧版脚本缓存吗？\n\n清理前请确认：\n1. 当前设备（电脑与手机）都已经升级并完成过一次合并同步；\n2. 各项换图、字体、笔记、模板和收纳配置均正常。\n\n（清理仅移除旧版散落缓存，绝不影响统一新数据与 TauriTavern 同步文件）'
        );
        if (!confirmed) return;
        $btn.prop('disabled', true);
        try {
            const res = await cleanupAllLegacyCaches();
            if (res.totalCleaned > 0) {
                const freedText = res.totalBytes > 0 ? `，释放 ${formatFreedBytes(res.totalBytes)}` : '';
                notify('success', `已清理 ${res.totalCleaned} 项旧版缓存${freedText}（${res.details.join('、')}）`, PLUGIN_NAME);
            } else {
                notify('info', '本机没有残留的旧版缓存需要清理', PLUGIN_NAME);
            }
        } finally {
            $btn.prop('disabled', false);
        }
    });

    $card.find('#stbc-rescue-fetch-btn').on('click', async () => {
        const [{ rescueLegacyFetchHijack }, ctmMod] = await Promise.all([
            lazyFetchRescue.ensure(),
            getModuleEnabledFlag('css-templates') || lazyCssTemplates.peek()
                ? lazyCssTemplates.ensure()
                : Promise.resolve(null),
        ]);
        rescueLegacyFetchHijack({
            beforeRestore: () => {
                if (ctmMod) ctmMod.forceResetSaveAsGuard();
            },
            afterRestore: () => {
                if (ctmMod && getModuleEnabledFlag('css-templates')) {
                    ctmMod.setupSaveAsGuard();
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

    // 1. 注册全部插件库模块
    registerAllBuiltinModules();

    // 2. 启动全局唯一主题/美化总控、本机整体美化记忆与快捷反色开关
    initThemeHub();
    initLocalThemeMemory();
    initQuickInvert();

    // 3. 在各模块加载前执行按设备无感旧数据去重合并（确保电脑与手机两份旧数据互不覆盖）
    try {
        await runAllPendingLegacyMigrations({ forceRecheck: false, silent: false });
    } catch (e) {
        console.warn('[ST-betterCSS] 自动迁移合并阶段出现异常（不影响继续启动）:', e);
    }

    // 3.5 将非关键的旧版脚本冗余 localStorage 清理推迟到首屏渲染完成后的空闲窗口，避免抢占启动主线程
    const scheduleIdleCleanup = () => {
        const runCleanup = () => {
            autoCleanupMigratedLegacyLocalStorage({ silent: false }).catch((e) => {
                console.warn('[ST-betterCSS] 自动清理旧版 localStorage 缓存阶段出现异常（不影响继续运行）:', e);
            });
        };
        if (typeof stWin.requestIdleCallback === 'function') {
            stWin.requestIdleCallback(runCleanup, { timeout: 3000 });
        } else {
            setTimeout(runCleanup, 400);
        }
    };
    setTimeout(scheduleIdleCleanup, 2400);

    // 4. 按注册表分批初始化已启用的模块（未启用模块与纯面板模块零下载、零解析）
    const settings = loadModuleSettings();
    const modules = getPluginModules();

    modules.forEach((mod) => {
        if (!getModuleEnabledFlag(mod.id, settings, mod.defaultEnabled)) return;
        if (mod.initDelayMs > 0) {
            setTimeout(() => {
                if (getModuleEnabledFlag(mod.id, loadModuleSettings(), mod.defaultEnabled)) {
                    mod.init();
                }
            }, mod.initDelayMs);
        } else {
            mod.init();
        }
    });

    ensureUnifiedMenuButton();
    setTimeout(ensureUnifiedMenuButton, 900);
    setTimeout(ensureUnifiedMenuButton, 2400);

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
        flushPendingMirrorWrite();
        if ($) {
            $(stDoc).off('.stbcMenuGuard');
        }
        teardownQuickInvert();
        teardownLocalThemeMemory();
        teardownThemeHub();
        getPluginModules().forEach((mod) => {
            try { mod.teardown(); } catch (e) {}
            if (mod.menuEntry && mod.menuEntry.id) {
                removeAllElementsById(stDoc, mod.menuEntry.id);
            }
        });
        removeAllElementsById(stDoc, UNIFIED_MENU_BTN_ID);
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
