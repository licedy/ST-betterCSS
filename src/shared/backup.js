// 美化工具箱全量备份与一键恢复（兼容单模块各自独立导出格式）
import { getStDoc, notify } from './env.js';
import { refreshPluginUiThemeFromCurrentSt } from './theme-sync.js';
import { emitToolboxEvent } from './toolbox.js';
import { loadModuleSettings, saveModuleSettings } from './utils.js';
import { PLUGIN_VERSION } from './version.js';
import { exportBgmData, importBgmData } from '../bgm/index.js';
import { exportCssEditorData, importCssEditorData } from '../css-editor/index.js';
import { exportFontManagerData, importFontManagerData } from '../font-manager/index.js';
import { exportCssTemplatesData, importCssTemplatesAndRefresh } from '../css-templates/index.js';
import { exportFloatingDockData, importFloatingDockAndRefresh } from '../floating-dock/index.js';

export const TOOLBOX_BACKUP_FORMAT = 'st-bettercss-toolbox-backup-v1';

function buildDateStamp() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}`;
}

async function downloadJsonBlob(jsonText, filename) {
    const stDoc = getStDoc();
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
        const a = stDoc.createElement('a');
        a.href = url;
        a.download = filename;
        a.style.display = 'none';
        (stDoc.body || stDoc.documentElement).appendChild(a);
        a.click();
        setTimeout(() => {
            if (a.parentNode) a.parentNode.removeChild(a);
            URL.revokeObjectURL(url);
        }, 1200);
    } catch (e) {
        URL.revokeObjectURL(url);
        throw e;
    }
}

export async function exportUnifiedToolboxBackup(options = {}) {
    const includeMedia = options.includeMedia !== false;
    notify('info', includeMedia ? '正在打包全量配置（含本地字体与图片），请稍候...' : '正在打包轻量配置，请稍候...');

    try {
        const [bgmData, fontManagerData] = await Promise.all([
            exportBgmData(includeMedia).catch((e) => {
                console.warn('[ST-betterCSS] BGM 备份读取失败:', e);
                return null;
            }),
            exportFontManagerData(includeMedia).catch((e) => {
                console.warn('[ST-betterCSS] 字体管理备份读取失败:', e);
                return null;
            }),
        ]);

        let cssEditorData = null;
        try {
            cssEditorData = exportCssEditorData();
        } catch (e) {
            console.warn('[ST-betterCSS] CSS 编辑器备份读取失败:', e);
        }

        let cssTemplatesData = null;
        try {
            cssTemplatesData = exportCssTemplatesData();
        } catch (e) {
            console.warn('[ST-betterCSS] CSS 模板备份读取失败:', e);
        }

        let floatingDockData = null;
        try {
            floatingDockData = exportFloatingDockData();
        } catch (e) {
            console.warn('[ST-betterCSS] 悬浮收纳备份读取失败:', e);
        }

        const payload = {
            format: TOOLBOX_BACKUP_FORMAT,
            pluginVersion: PLUGIN_VERSION,
            timestamp: new Date().toISOString(),
            includeMedia,
            moduleSettings: loadModuleSettings(),
            modules: {
                bgm: bgmData,
                cssEditor: cssEditorData,
                fontManager: fontManagerData,
                cssTemplates: cssTemplatesData,
                floatingDock: floatingDockData,
            },
        };

        const suffix = includeMedia ? 'full' : 'lite';
        const filename = `ST-betterCSS_backup_${suffix}_${buildDateStamp()}.json`;
        await downloadJsonBlob(JSON.stringify(payload, null, 2), filename);
        notify('success', `美化工具箱全量备份已导出：${filename}`);
        return true;
    } catch (e) {
        console.error('[ST-betterCSS] 全量备份导出失败:', e);
        notify('error', `全量备份导出失败：${e?.message || '未知错误'}`);
        return false;
    }
}

export async function importUnifiedToolboxBackup(parsedData) {
    if (!parsedData || typeof parsedData !== 'object') {
        notify('error', '导入失败：无效的 JSON 文件');
        return false;
    }

    if (parsedData.format !== TOOLBOX_BACKUP_FORMAT || !parsedData.modules || typeof parsedData.modules !== 'object') {
        notify('error', '导入失败：不是美化工具箱全量备份文件（单模块备份请在对应工具内导入）');
        return false;
    }

    const restored = [];
    const failed = [];
    const mods = parsedData.modules;

    if (parsedData.moduleSettings && typeof parsedData.moduleSettings === 'object') {
        saveModuleSettings(parsedData.moduleSettings);
    }

    if (mods.bgm) {
        try {
            const ok = await importBgmData(mods.bgm);
            if (ok) restored.push('换图配色');
            else failed.push('换图配色');
        } catch (e) {
            console.warn('[ST-betterCSS] 导入 BGM 失败:', e);
            failed.push('换图配色');
        }
    }

    if (mods.cssEditor) {
        try {
            const ok = importCssEditorData(mods.cssEditor);
            if (ok) restored.push('CSS 编辑器');
            else failed.push('CSS 编辑器');
        } catch (e) {
            console.warn('[ST-betterCSS] 导入 CSS 编辑器失败:', e);
            failed.push('CSS 编辑器');
        }
    }

    if (mods.fontManager) {
        try {
            const ok = await importFontManagerData(mods.fontManager);
            if (ok) restored.push('字体管理');
            else failed.push('字体管理');
        } catch (e) {
            console.warn('[ST-betterCSS] 导入字体管理失败:', e);
            failed.push('字体管理');
        }
    }

    if (mods.cssTemplates) {
        try {
            const ok = importCssTemplatesAndRefresh(mods.cssTemplates);
            if (ok) restored.push('CSS 模板');
            else failed.push('CSS 模板');
        } catch (e) {
            console.warn('[ST-betterCSS] 导入 CSS 模板失败:', e);
            failed.push('CSS 模板');
        }
    }

    if (mods.floatingDock) {
        try {
            const ok = importFloatingDockAndRefresh(mods.floatingDock);
            if (ok) restored.push('悬浮窗收纳');
            else failed.push('悬浮窗收纳');
        } catch (e) {
            console.warn('[ST-betterCSS] 导入悬浮窗收纳失败:', e);
            failed.push('悬浮窗收纳');
        }
    }

    refreshPluginUiThemeFromCurrentSt();
    emitToolboxEvent('status-changed', { source: 'unified-backup-import' });

    if (restored.length > 0 && failed.length === 0) {
        notify('success', `已恢复全部模块：${restored.join('、')}`);
        return true;
    }
    if (restored.length > 0) {
        notify('warning', `部分恢复完成（成功：${restored.join('、')}；失败：${failed.join('、')}）`);
        return true;
    }
    notify('error', '全量备份导入失败，未恢复任何模块数据');
    return false;
}

export function importUnifiedToolboxBackupFromFile(file) {
    return new Promise((resolve) => {
        if (!file) {
            resolve(false);
            return;
        }
        const reader = new FileReader();
        reader.onload = async (ev) => {
            try {
                const parsed = JSON.parse(String(ev.target?.result || ''));
                const ok = await importUnifiedToolboxBackup(parsed);
                resolve(ok);
            } catch (e) {
                notify('error', '导入失败：备份文件 JSON 解析出错');
                resolve(false);
            }
        };
        reader.onerror = () => {
            notify('error', '读取备份文件失败');
            resolve(false);
        };
        reader.readAsText(file);
    });
}
