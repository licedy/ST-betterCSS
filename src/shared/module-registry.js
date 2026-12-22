// 多功能插件库统一模块注册表：
// 统一管理三类功能模块：
//   1. 美化套件（category: 'beauty-suite'）：共享美化工具箱顶部互切与统一总入口
//   2. 独立增强工具（category: 'standalone-tool'）：各自独立菜单入口、独立开关与独立弹窗
//   3. 任意由旧脚本迁移进来的模块（sourceType: 'migrated-script'）：声明标准 migrateLegacy() 与 cleanupLegacy() 钩子，
//      首次启动按设备自动去重合并旧数据，之后永久走统一同步存储

import { notify } from './env.js';
import {
    cleanupLegacyCoreKeys,
    clearCurrentDeviceMergedMarkers,
    isCurrentDeviceMergedInSuite,
    markCurrentDeviceMergedInSuite,
    migrateLegacyCoreSettings,
} from './storage-hub.js';

export const MODULE_CATEGORIES = [
    {
        id: 'beauty-suite',
        title: '美化套件（工具箱内互切）',
    },
    {
        id: 'standalone-tool',
        title: '独立增强工具（各自独立入口与开关）',
    },
];

const pluginModules = new Map();
const pluginModuleOrder = [];

export function registerPluginModule(descriptor) {
    if (!descriptor || !descriptor.id) return;
    const normalized = {
        id: String(descriptor.id),
        storageKey: String(descriptor.storageKey || descriptor.id),
        backupKey: String(descriptor.backupKey || descriptor.storageKey || descriptor.id),
        name: String(descriptor.name || descriptor.id),
        shortLabel: String(descriptor.shortLabel || descriptor.name || descriptor.id),
        description: String(descriptor.description || descriptor.name || descriptor.id),
        icon: String(descriptor.icon || 'fa-solid fa-puzzle-piece'),
        category: descriptor.category === 'standalone-tool' ? 'standalone-tool' : 'beauty-suite',
        sourceType: descriptor.sourceType === 'native' ? 'native' : 'migrated-script',
        defaultEnabled: descriptor.defaultEnabled !== false,
        launchText: String(descriptor.launchText || '打开'),
        initDelayMs: typeof descriptor.initDelayMs === 'number' ? Math.max(0, descriptor.initDelayMs) : 0,
        menuEntry: descriptor.menuEntry || null,
        init: typeof descriptor.init === 'function' ? descriptor.init : () => {},
        teardown: typeof descriptor.teardown === 'function' ? descriptor.teardown : () => {},
        open: typeof descriptor.open === 'function' ? descriptor.open : () => {},
        hide: typeof descriptor.hide === 'function' ? descriptor.hide : () => {},
        exportData: typeof descriptor.exportData === 'function' ? descriptor.exportData : null,
        importData: typeof descriptor.importData === 'function' ? descriptor.importData : null,
        migrateLegacy: typeof descriptor.migrateLegacy === 'function' ? descriptor.migrateLegacy : null,
        cleanupLegacy: typeof descriptor.cleanupLegacy === 'function' ? descriptor.cleanupLegacy : null,
    };

    if (!pluginModules.has(normalized.id)) {
        pluginModuleOrder.push(normalized.id);
    }
    pluginModules.set(normalized.id, normalized);
}

export function getPluginModule(id) {
    return pluginModules.get(id) || null;
}

export function getPluginModules(category = null) {
    const list = pluginModuleOrder.map((id) => pluginModules.get(id)).filter(Boolean);
    if (!category) return list;
    return list.filter((m) => m.category === category);
}

/**
 * 在启动时（或用户手动点「重新检测合并旧数据」时）运行所有待执行的旧数据无感去重合并。
 * 通过 per-device mergedDevices 机制，保证电脑与手机两端各自的旧数据都能安全合并进统一同步库，绝不互相覆盖。
 */
export async function runAllPendingLegacyMigrations(options = {}) {
    const forceRecheck = Boolean(options.forceRecheck);
    const silent = Boolean(options.silent);

    if (forceRecheck) {
        clearCurrentDeviceMergedMarkers();
    }

    const summary = [];

    try {
        migrateLegacyCoreSettings();
    } catch (e) {
        console.warn('[ST-betterCSS][Registry] 核心配置迁移异常:', e);
    }

    const modules = getPluginModules();
    for (const mod of modules) {
        if (!mod.migrateLegacy) {
            if (!isCurrentDeviceMergedInSuite(mod.id)) {
                markCurrentDeviceMergedInSuite(mod.id);
            }
            continue;
        }
        if (!forceRecheck && isCurrentDeviceMergedInSuite(mod.id)) {
            continue;
        }
        try {
            const res = await mod.migrateLegacy({ forceRecheck });
            markCurrentDeviceMergedInSuite(mod.id);
            if (res && res.migrated) {
                summary.push(res.summary ? `${mod.shortLabel}（${res.summary}）` : mod.shortLabel);
            }
        } catch (e) {
            console.warn(`[ST-betterCSS][Registry] 模块 ${mod.id} 旧数据迁移合并异常:`, e);
        }
    }

    if (!silent) {
        if (summary.length > 0) {
            notify('success', `已无感合并本机旧数据并纳入酒馆同步：${summary.join('、')}`, '美化工具箱');
        } else if (forceRecheck) {
            notify('info', '检测完成：本机没有待合并的新旧数据差异', '美化工具箱');
        }
    }

    return summary;
}

/**
 * 手动清理已迁移的旧版缓存（仅在用户主动点击并二次确认后调用，平时保留作安全兜底）。
 */
export async function cleanupAllLegacyCaches() {
    let totalCleaned = 0;
    const details = [];

    try {
        const coreCount = cleanupLegacyCoreKeys();
        if (coreCount > 0) {
            totalCleaned += coreCount;
            details.push(`核心旧键 ${coreCount} 项`);
        }
    } catch (e) {}

    const modules = getPluginModules();
    for (const mod of modules) {
        if (!mod.cleanupLegacy) continue;
        try {
            const res = await mod.cleanupLegacy();
            const count = typeof res === 'number' ? res : (res && typeof res.count === 'number' ? res.count : 0);
            if (count > 0) {
                totalCleaned += count;
                details.push(`${mod.shortLabel} ${count} 项`);
            }
        } catch (e) {
            console.warn(`[ST-betterCSS][Registry] 清理模块 ${mod.id} 旧缓存失败:`, e);
        }
    }

    return { totalCleaned, details };
}
