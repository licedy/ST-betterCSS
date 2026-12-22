// 美化工具箱全量备份与一键恢复（基于统一模块注册表动态驱动，100% 兼容历史 v1 备份格式）
import { getStDoc, notify } from './env.js';
import { getPluginModules } from './module-registry.js';
import { refreshPluginUiThemeFromCurrentSt } from './theme-sync.js';
import { emitToolboxEvent } from './toolbox.js';
import { loadModuleSettings, saveModuleSettings } from './utils.js';
import { PLUGIN_VERSION } from './version.js';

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
        const modules = getPluginModules();
        const exportedModules = {};

        await Promise.all(
            modules.map(async (mod) => {
                if (!mod.exportData) return;
                try {
                    exportedModules[mod.backupKey] = await mod.exportData(includeMedia);
                } catch (e) {
                    console.warn(`[ST-betterCSS] 模块 ${mod.name} 备份读取失败:`, e);
                    exportedModules[mod.backupKey] = null;
                }
            })
        );

        const payload = {
            format: TOOLBOX_BACKUP_FORMAT,
            pluginVersion: PLUGIN_VERSION,
            timestamp: new Date().toISOString(),
            includeMedia,
            moduleSettings: loadModuleSettings(),
            modules: exportedModules,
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
    const modsPayload = parsedData.modules;

    if (parsedData.moduleSettings && typeof parsedData.moduleSettings === 'object') {
        saveModuleSettings(parsedData.moduleSettings);
    }

    const registeredModules = getPluginModules();
    for (const mod of registeredModules) {
        if (!mod.importData) continue;
        const incoming =
            Object.prototype.hasOwnProperty.call(modsPayload, mod.backupKey)
                ? modsPayload[mod.backupKey]
                : modsPayload[mod.id];
        if (!incoming) continue;
        try {
            const ok = await mod.importData(incoming);
            if (ok) restored.push(mod.shortLabel || mod.name);
            else failed.push(mod.shortLabel || mod.name);
        } catch (e) {
            console.warn(`[ST-betterCSS] 导入模块 ${mod.name} 失败:`, e);
            failed.push(mod.shortLabel || mod.name);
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
