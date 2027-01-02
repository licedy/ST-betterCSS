// 多功能插件库统一模块注册表：
// 统一管理三类功能模块：
//   1. 美化套件（category: 'beauty-suite'）：共享美化工具箱顶部互切与统一总入口
//   2. 独立增强工具（category: 'standalone-tool'）：各自独立菜单入口、独立开关与独立弹窗
//   3. 任意由旧脚本迁移进来的模块（sourceType: 'migrated-script'）：声明标准 migrateLegacy() 与 cleanupLegacy() 钩子，
//      首次启动按设备自动去重合并旧数据，之后永久走统一同步存储

import { getStWin, notify } from './env.js';
import {
    cleanupLegacyCoreKeys,
    clearCurrentDeviceMergedMarkers,
    formatFreedBytes,
    hasHostSyncedSuiteRoot,
    hasModuleData,
    isCurrentDeviceMergedInSuite,
    isUsingHostSyncedStorage,
    markCurrentDeviceMergedInSuite,
    migrateLegacyCoreSettings,
    trimOversizedMirrorIfHostSynced,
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
        purgeObsoleteCaches: typeof descriptor.purgeObsoleteCaches === 'function' ? descriptor.purgeObsoleteCaches : null,
        hasLegacyLocalStorage: typeof descriptor.hasLegacyLocalStorage === 'function' ? descriptor.hasLegacyLocalStorage : null,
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

function normalizeCleanupResult(res) {
    if (typeof res === 'number') {
        return { count: res, bytes: 0 };
    }
    if (res && typeof res === 'object') {
        return {
            count: typeof res.count === 'number' ? res.count : 0,
            bytes: typeof res.bytes === 'number' ? res.bytes : 0,
        };
    }
    return { count: 0, bytes: 0 };
}

/**
 * 启动后自动安全释放已冗余的旧版 localStorage 缓存，防止浏览器 10 MB localStorage 配额被旧脚本撑爆：
 * 1. 无条件清除零配置价值的旧版纯临时缓存键（例如旧字体脚本遗留的数 MB `fmPro_importCssCache`）；
 * 2. 若已启用宿主 extensionSettings 同步且本地镜像超过 256 KB，则自动释放多余镜像副本；
 * 3. 仅当确认宿主同步库已存在、且本机已完成该模块无感合并并写入统一库后，才安全清除该模块在 localStorage 里的旧版散落键；
 * 4. 绝不触碰任何 IndexedDB 资产库、绝不触碰本机活跃本地键（如本机美化记忆、手动锁）或其它扩展的键。
 */
let sessionAutoCleanupCompleted = false;

export async function autoCleanupMigratedLegacyLocalStorage(options = {}) {
    const silent = Boolean(options && options.silent);
    const force = Boolean(options && options.force);
    if (sessionAutoCleanupCompleted && !force) {
        return { totalCleaned: 0, totalBytes: 0, details: [] };
    }
    sessionAutoCleanupCompleted = true;

    let totalCleaned = 0;
    let totalBytes = 0;
    const details = [];

    const modules = getPluginModules();

    let localStore = null;
    try {
        localStore = getStWin().localStorage || window.localStorage;
    } catch (e) {}

    // 1. 无条件清除各模块声明的纯临时废弃缓存键（若模块声明了快速键检测且不存在残留，则零开销跳过，不触发按需加载）
    for (const mod of modules) {
        if (!mod.purgeObsoleteCaches) continue;
        if (localStore && mod.hasLegacyLocalStorage && !mod.hasLegacyLocalStorage(localStore)) continue;
        try {
            const res = normalizeCleanupResult(await mod.purgeObsoleteCaches());
            if (res.count > 0) {
                totalCleaned += res.count;
                totalBytes += res.bytes;
                details.push(`${mod.shortLabel}临时缓存 ${res.count} 项`);
            }
        } catch (e) {
            console.warn(`[ST-betterCSS][Registry] 清理模块 ${mod.id} 废弃缓存失败:`, e);
        }
    }

    // 2. 宿主已同步时，释放超过 256 KB 的本地镜像冗余副本
    try {
        const mirrorRes = normalizeCleanupResult(trimOversizedMirrorIfHostSynced());
        if (mirrorRes.count > 0) {
            totalCleaned += mirrorRes.count;
            totalBytes += mirrorRes.bytes;
            details.push('冗余本地镜像');
        }
    } catch (e) {}

    // 3. 仅在确认宿主同步库生效且本机已完成迁移后，自动清理已迁移的旧版 localStorage 配置键
    if (isUsingHostSyncedStorage() && hasHostSyncedSuiteRoot()) {
        if (isCurrentDeviceMergedInSuite('core')) {
            try {
                const coreRes = normalizeCleanupResult(cleanupLegacyCoreKeys());
                if (coreRes.count > 0) {
                    totalCleaned += coreRes.count;
                    totalBytes += coreRes.bytes;
                    details.push(`核心旧键 ${coreRes.count} 项`);
                }
            } catch (e) {}
        }

        for (const mod of modules) {
            if (!mod.cleanupLegacy) continue;
            if (!isCurrentDeviceMergedInSuite(mod.id)) continue;
            if (!hasModuleData(mod.storageKey)) continue;
            if (localStore && mod.hasLegacyLocalStorage && !mod.hasLegacyLocalStorage(localStore)) continue;
            try {
                const res = normalizeCleanupResult(await mod.cleanupLegacy({ localStorageOnly: true }));
                if (res.count > 0) {
                    totalCleaned += res.count;
                    totalBytes += res.bytes;
                    details.push(`${mod.shortLabel} ${res.count} 项`);
                }
            } catch (e) {
                console.warn(`[ST-betterCSS][Registry] 自动清理模块 ${mod.id} 已迁移旧键失败:`, e);
            }
        }
    }

    if (totalCleaned > 0) {
        console.info(
            `[ST-betterCSS][Registry] 已自动清理 ${totalCleaned} 项旧版 localStorage 缓存（释放 ${formatFreedBytes(totalBytes)}）：${details.join('、')}`
        );
        if (!silent && totalBytes >= 100 * 1024) {
            notify('success', `已自动清理 ${formatFreedBytes(totalBytes)} 旧版脚本冗余缓存，释放浏览器存储空间`, '美化工具箱');
        }
    }

    return { totalCleaned, totalBytes, details };
}

/**
 * 手动清理已迁移的旧版缓存（包含 localStorage 与旧版 IndexedDB，仅在用户主动点击并二次确认后调用）。
 */
export async function cleanupAllLegacyCaches() {
    let totalCleaned = 0;
    let totalBytes = 0;
    const details = [];

    try {
        const coreRes = normalizeCleanupResult(cleanupLegacyCoreKeys());
        if (coreRes.count > 0) {
            totalCleaned += coreRes.count;
            totalBytes += coreRes.bytes;
            details.push(`核心旧键 ${coreRes.count} 项`);
        }
    } catch (e) {}

    try {
        const mirrorRes = normalizeCleanupResult(trimOversizedMirrorIfHostSynced());
        if (mirrorRes.count > 0) {
            totalCleaned += mirrorRes.count;
            totalBytes += mirrorRes.bytes;
            details.push('冗余本地镜像');
        }
    } catch (e) {}

    const modules = getPluginModules();
    for (const mod of modules) {
        let modCount = 0;
        let modBytes = 0;
        if (mod.purgeObsoleteCaches) {
            try {
                const r = normalizeCleanupResult(await mod.purgeObsoleteCaches());
                modCount += r.count;
                modBytes += r.bytes;
            } catch (e) {}
        }
        if (mod.cleanupLegacy) {
            try {
                const r = normalizeCleanupResult(await mod.cleanupLegacy({ localStorageOnly: false }));
                modCount += r.count;
                modBytes += r.bytes;
            } catch (e) {
                console.warn(`[ST-betterCSS][Registry] 清理模块 ${mod.id} 旧缓存失败:`, e);
            }
        }
        if (modCount > 0) {
            totalCleaned += modCount;
            totalBytes += modBytes;
            details.push(`${mod.shortLabel} ${modCount} 项`);
        }
    }

    return { totalCleaned, totalBytes, details };
}
