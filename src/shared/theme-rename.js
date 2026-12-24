// 轻量无冗余的美化重命名与跨模块关联迁移引擎
// 设计原则：绝不新增任何持久化映射表或后台轮询，仅在用户触发时原地改键并清理旧键（零额外存储占用）
import { BGMData } from '../bgm/storage.js';
import { applyWorkingStateStylesSync, bgmRuntime } from '../bgm/state.js';
import { stripById } from '../css-templates/engine.js';
import { loadStore as loadCtmStore, saveStore as saveCtmStore } from '../css-templates/storage.js';
import { fmState } from '../font-manager/state.js';
import { getStContext, getStDoc, getStRequestHeaders, getStWin } from './env.js';
import { getCapturedMainWindowFetch, isCurrentFetchHijackedByLegacyIframe } from './fetch-rescue.js';
import { readLocalSavedTheme, writeLocalSavedTheme } from './local-theme-memory.js';
import { getModuleData, setModuleData } from './storage-hub.js';
import { getAvailableStThemes, notifyThemeChangeNow } from './theme-hub.js';
import { normalizeThemeKey } from './utils.js';

const INVALID_THEME_FILENAME_RE = /[\\/:*?"<>|\x00-\x1f]/;
const ST_POWER_USER_MODULE_PATH = '/scripts/power-user.js';

function getSafeFetch() {
    const stWin = getStWin();
    if (isCurrentFetchHijackedByLegacyIframe()) {
        const clean = getCapturedMainWindowFetch();
        if (typeof clean === 'function') return clean.bind(stWin);
    }
    if (stWin && typeof stWin.fetch === 'function') {
        return stWin.fetch.bind(stWin);
    }
    return fetch.bind(globalThis);
}

function isSameThemeName(a, b) {
    const ka = normalizeThemeKey(String(a || '')).toLowerCase();
    const kb = normalizeThemeKey(String(b || '')).toLowerCase();
    return Boolean(ka && kb && ka === kb);
}

function replaceThemeInNameArray(list, oldThemeRaw, newThemeName) {
    if (!Array.isArray(list) || list.length === 0) {
        return { list: Array.isArray(list) ? list : [], changed: false };
    }
    const cleanNew = String(newThemeName || '').trim();
    let changed = false;
    const out = [];
    const seen = new Set();

    list.forEach((entry) => {
        const raw = String(entry || '').trim();
        if (!raw) return;
        const matched = raw === oldThemeRaw || isSameThemeName(raw, oldThemeRaw);
        const nextVal = matched ? cleanNew : raw;
        if (matched && raw !== cleanNew) changed = true;
        const dedupeKey = normalizeThemeKey(nextVal).toLowerCase();
        if (!dedupeKey || seen.has(dedupeKey)) {
            if (matched) changed = true;
            return;
        }
        seen.add(dedupeKey);
        out.push(nextVal);
    });

    if (out.length !== list.length) changed = true;
    return { list: out, changed };
}

/**
 * 扫描插件各模块中实际存有配方/字体绑定/模板绑定的美化名称（用于「从旧美化继承关联」下拉列表）
 */
export async function listPluginAssociatedThemes(excludeThemeRaw = '') {
    const excludeKeyLower = normalizeThemeKey(excludeThemeRaw).toLowerCase();
    const stThemes = getAvailableStThemes();
    const liveKeySet = new Set(stThemes.map((t) => normalizeThemeKey(t.key || t.value).toLowerCase()));

    const map = new Map();
    const ensureEntry = (rawName) => {
        const clean = normalizeThemeKey(String(rawName || '').trim());
        if (!clean) return null;
        const lower = clean.toLowerCase();
        if (excludeKeyLower && lower === excludeKeyLower) return null;
        if (!map.has(lower)) {
            map.set(lower, {
                themeName: clean,
                presetCount: 0,
                hasActiveOverride: false,
                fontCount: 0,
                templateCount: 0,
                existsInSt: liveKeySet.has(lower),
            });
        }
        return map.get(lower);
    };

    const bgmSummary = await BGMData.listStoredThemeSummary();
    Object.keys(bgmSummary).forEach((tKey) => {
        const info = bgmSummary[tKey];
        if (!info || (!info.presetCount && !info.activePresetName)) return;
        const entry = ensureEntry(tKey);
        if (!entry) return;
        entry.presetCount += Number(info.presetCount) || 0;
        if (info.activePresetName) entry.hasActiveOverride = true;
    });

    const fmStored = getModuleData('fontManager', null);
    const schemes = Array.isArray(fmStored && fmStored.schemes)
        ? fmStored.schemes
        : (Array.isArray(fmState.schemes) ? fmState.schemes : []);
    schemes.forEach((sc) => {
        if (!sc || !Array.isArray(sc.linkedThemes)) return;
        sc.linkedThemes.forEach((tName) => {
            const entry = ensureEntry(tName);
            if (entry) entry.fontCount += 1;
        });
    });

    const ctmStore = loadCtmStore();
    (ctmStore.templates || []).forEach((tpl) => {
        if (!tpl || !Array.isArray(tpl.themeBindings)) return;
        tpl.themeBindings.forEach((tName) => {
            const entry = ensureEntry(tName);
            if (entry) entry.templateCount += 1;
        });
    });

    const results = Array.from(map.values()).filter(
        (it) => it.presetCount > 0 || it.hasActiveOverride || it.fontCount > 0 || it.templateCount > 0
    );

    // 已不在酒馆美化下拉框中的“旧名字残留”优先排在最前面，方便改名后一眼找到
    results.sort((a, b) => {
        if (a.existsInSt !== b.existsInSt) return a.existsInSt ? 1 : -1;
        const scoreA = a.presetCount * 10 + a.fontCount * 3 + a.templateCount * 2;
        const scoreB = b.presetCount * 10 + b.fontCount * 3 + b.templateCount * 2;
        if (scoreB !== scoreA) return scoreB - scoreA;
        return a.themeName.localeCompare(b.themeName, 'zh-CN');
    });

    return results;
}

/**
 * 原地将 oldTheme 下的配方预设、启用指针、字体方案绑定、CSS 模板绑定与本机记忆迁移至 newTheme，并删除旧键（零额外体积）
 */
export async function migratePluginThemeAssociations(oldThemeRaw, newThemeRaw) {
    const oldClean = String(oldThemeRaw || '').trim();
    const newClean = normalizeThemeKey(String(newThemeRaw || '').trim());
    const oldKey = normalizeThemeKey(oldClean);
    if (!oldKey || !newClean || isSameThemeName(oldKey, newClean)) {
        return { movedPresets: 0, movedFonts: 0, movedTemplates: 0 };
    }

    // 1. 美化配方预设与指针原地改键并清理旧键
    const bgmRes = await BGMData.migrateThemeRecords(oldKey, newClean);

    // 2. 字体管理器 linkedThemes 原地替换
    let movedFonts = 0;
    const fmStored = getModuleData('fontManager', null);
    if (fmStored && typeof fmStored === 'object' && Array.isArray(fmStored.schemes)) {
        let fmChanged = false;
        const nextSchemes = fmStored.schemes.map((sc) => {
            if (!sc || !Array.isArray(sc.linkedThemes)) return sc;
            const rep = replaceThemeInNameArray(sc.linkedThemes, oldClean, newClean);
            if (rep.changed) {
                fmChanged = true;
                movedFonts++;
                return Object.assign({}, sc, { linkedThemes: rep.list });
            }
            return sc;
        });
        if (fmChanged) {
            setModuleData('fontManager', Object.assign({}, fmStored, { schemes: nextSchemes }));
        }
    }
    if (Array.isArray(fmState.schemes) && fmState.schemes.length > 0) {
        fmState.schemes.forEach((sc) => {
            if (!sc || !Array.isArray(sc.linkedThemes)) return;
            const rep = replaceThemeInNameArray(sc.linkedThemes, oldClean, newClean);
            if (rep.changed) {
                sc.linkedThemes = rep.list;
                if (!fmStored) movedFonts++;
            }
        });
    }
    if (fmState.lastDetectedThemeName && isSameThemeName(fmState.lastDetectedThemeName, oldKey)) {
        fmState.lastDetectedThemeName = '';
    }

    // 3. CSS 模板 themeBindings 原地替换
    let movedTemplates = 0;
    const ctmStore = loadCtmStore();
    if (Array.isArray(ctmStore.templates) && ctmStore.templates.length > 0) {
        let ctmChanged = false;
        ctmStore.templates.forEach((tpl) => {
            if (!tpl || !Array.isArray(tpl.themeBindings)) return;
            const rep = replaceThemeInNameArray(tpl.themeBindings, oldClean, newClean);
            if (rep.changed) {
                tpl.themeBindings = rep.list;
                ctmChanged = true;
                movedTemplates++;
            }
        });
        if (ctmChanged) {
            saveCtmStore(ctmStore);
        }
    }

    // 4. 本机独立美化记忆 & 头像工坊本机手动主题锁同步更新
    try {
        const savedLocal = readLocalSavedTheme();
        if (savedLocal && isSameThemeName(savedLocal, oldKey)) {
            writeLocalSavedTheme(newClean);
        }
    } catch (e) {}

    try {
        const ls = getStWin().localStorage;
        if (ls) {
            for (let i = 0; i < ls.length; i++) {
                const k = ls.key(i);
                if (!k || !k.startsWith('TT_AVATAR_MANUAL_THEME_LOCKS_')) continue;
                const raw = ls.getItem(k);
                if (!raw) continue;
                const parsed = JSON.parse(raw);
                if (!parsed || typeof parsed !== 'object') continue;
                let lockChanged = false;
                ['char', 'chat'].forEach((scope) => {
                    const mapObj = parsed[scope];
                    if (!mapObj || typeof mapObj !== 'object') return;
                    Object.keys(mapObj).forEach((targetKey) => {
                        if (mapObj[targetKey] && mapObj[targetKey] !== '*' && isSameThemeName(mapObj[targetKey], oldKey)) {
                            mapObj[targetKey] = newClean;
                            lockChanged = true;
                        }
                    });
                });
                if (lockChanged) {
                    ls.setItem(k, JSON.stringify(parsed));
                }
            }
        }
    } catch (e) {}

    return {
        movedPresets: bgmRes.movedPresets,
        movedPointer: bgmRes.movedPointer,
        movedFonts,
        movedTemplates,
    };
}

async function readNativeThemeObjectFromHost(targetThemeName) {
    const doFetch = getSafeFetch();
    const targetKey = normalizeThemeKey(targetThemeName);

    // 优先从酒馆服务端 /api/settings/get 读取磁盘上完整无损的原版主题 JSON
    try {
        const res = await doFetch('/api/settings/get', {
            method: 'POST',
            headers: getStRequestHeaders(),
            body: JSON.stringify({}),
        });
        if (res && res.ok) {
            const data = await res.json();
            const list = Array.isArray(data && data.themes) ? data.themes : [];
            const exact = list.find((t) => t && String(t.name || '').trim() === targetThemeName);
            if (exact) return JSON.parse(JSON.stringify(exact));
            const byKey = list.find((t) => t && normalizeThemeKey(String(t.name || '')) === targetKey);
            if (byKey) return JSON.parse(JSON.stringify(byKey));
        }
    } catch (e) {}

    // 兜底：从前端 power-user.js 内存 themes 数组读取
    try {
        const puMod = await import(ST_POWER_USER_MODULE_PATH);
        const list = Array.isArray(puMod && puMod.themes) ? puMod.themes : [];
        const matched = list.find(
            (t) => t && (String(t.name || '').trim() === targetThemeName || normalizeThemeKey(String(t.name || '')) === targetKey)
        );
        if (matched) return JSON.parse(JSON.stringify(matched));
    } catch (e) {}

    return null;
}

/**
 * 直接在工具箱内重命名当前酒馆原生美化文件，并原地无损迁移所有插件关联
 */
export async function renameNativeStThemeAndMigrate(oldThemeRaw, newThemeInput) {
    const stDoc = getStDoc();
    const stWin = getStWin();
    const ctx = getStContext();

    const sel = stDoc.getElementById('themes') || stDoc.querySelector('#themes, select[name="theme"], #ui_preset_select');
    const actualOldName = String(
        (sel && sel.value) || oldThemeRaw || ''
    ).trim();
    const nextName = normalizeThemeKey(String(newThemeInput || '').trim());

    if (!actualOldName) {
        throw new Error('未检测到当前美化名称');
    }
    if (!nextName) {
        throw new Error('请输入新的美化名称');
    }
    if (INVALID_THEME_FILENAME_RE.test(nextName)) {
        throw new Error('名称不能包含 / \\ : * ? " < > | 等文件名特殊符号');
    }
    if (actualOldName === nextName) {
        throw new Error('新名称与当前美化名称相同');
    }

    const isCaseOnlyRename = actualOldName.toLowerCase() === nextName.toLowerCase();
    if (!isCaseOnlyRename && sel && sel.options) {
        const conflict = Array.from(sel.options).some(
            (opt) => normalizeThemeKey(String(opt.value || opt.textContent || '')).toLowerCase() === nextName.toLowerCase()
        );
        if (conflict) {
            throw new Error(`已存在同名美化「${nextName}」，请换一个名称`);
        }
    }

    const sourceThemeObj = await readNativeThemeObjectFromHost(actualOldName);
    if (!sourceThemeObj || typeof sourceThemeObj !== 'object') {
        throw new Error('未能读取到酒馆原美化配置数据，已安全取消，未改动任何文件');
    }

    // 剥离动态注入的未填充 CSS 模板块，确保写入磁盘的新主题文件干净纯粹
    const newThemeObj = Object.assign({}, sourceThemeObj, { name: nextName });
    if (typeof newThemeObj.custom_css === 'string') {
        let cleanCss = newThemeObj.custom_css;
        const ctmStore = loadCtmStore();
        (ctmStore.templates || []).forEach((tpl) => {
            if (tpl && tpl.id) cleanCss = stripById(cleanCss, tpl.id);
        });
        newThemeObj.custom_css = cleanCss;
    }

    const doFetch = getSafeFetch();

    // 仅大小写变更时，为避免大小写不敏感文件系统后删把新文件删掉，先删旧再写新；其余常规改名一律“先存新、确认成功后再删旧”确保零丢失风险
    let deletedOldFile = false;
    if (isCaseOnlyRename) {
        try {
            const delRes = await doFetch('/api/themes/delete', {
                method: 'POST',
                headers: getStRequestHeaders(),
                body: JSON.stringify({ name: actualOldName }),
            });
            deletedOldFile = Boolean(delRes && delRes.ok);
        } catch (e) {}
    }

    const saveRes = await doFetch('/api/themes/save', {
        method: 'POST',
        headers: getStRequestHeaders(),
        body: JSON.stringify(newThemeObj),
    });
    if (!saveRes || !saveRes.ok) {
        throw new Error(`保存新美化文件失败（HTTP ${saveRes ? saveRes.status : 'Error'}）`);
    }

    if (!isCaseOnlyRename) {
        try {
            const delRes = await doFetch('/api/themes/delete', {
                method: 'POST',
                headers: getStRequestHeaders(),
                body: JSON.stringify({ name: actualOldName }),
            });
            deletedOldFile = Boolean(delRes && delRes.ok);
        } catch (e) {
            deletedOldFile = false;
        }
    }

    // 同步更新酒馆前端内存 themes 列表、power_user.theme 与 #themes 下拉框（免刷新即时生效）
    try {
        const puMod = await import(ST_POWER_USER_MODULE_PATH);
        if (puMod && Array.isArray(puMod.themes)) {
            const idx = puMod.themes.findIndex(
                (t) => t && (t.name === actualOldName || normalizeThemeKey(String(t.name || '')) === normalizeThemeKey(actualOldName))
            );
            if (idx >= 0 && deletedOldFile) {
                puMod.themes[idx] = newThemeObj;
            } else {
                const existNewIdx = puMod.themes.findIndex((t) => t && t.name === nextName);
                if (existNewIdx >= 0) puMod.themes[existNewIdx] = newThemeObj;
                else puMod.themes.push(newThemeObj);
            }
        }
        if (puMod && puMod.power_user && typeof puMod.power_user === 'object') {
            puMod.power_user.theme = nextName;
        }
    } catch (e) {}

    try {
        if (stWin.power_user && typeof stWin.power_user === 'object') {
            stWin.power_user.theme = nextName;
        }
        if (ctx && ctx.powerUserSettings && typeof ctx.powerUserSettings === 'object') {
            ctx.powerUserSettings.theme = nextName;
        }
    } catch (e) {}

    try {
        const selects = stDoc.querySelectorAll('#themes, select[name="theme"], #ui_preset_select');
        selects.forEach((selectEl) => {
            if (!selectEl || !selectEl.options) return;
            const opts = Array.from(selectEl.options);
            const matchedOpt = opts.find(
                (o) => String(o.value || '').trim() === actualOldName || isSameThemeName(o.value || o.textContent, actualOldName)
            );
            if (matchedOpt && deletedOldFile) {
                matchedOpt.value = nextName;
                matchedOpt.textContent = nextName;
                matchedOpt.selected = true;
            } else {
                let targetOpt = opts.find((o) => String(o.value || '').trim() === nextName);
                if (!targetOpt) {
                    targetOpt = stDoc.createElement('option');
                    targetOpt.value = nextName;
                    targetOpt.textContent = nextName;
                    selectEl.appendChild(targetOpt);
                }
                targetOpt.selected = true;
            }
            selectEl.value = nextName;
        });
    } catch (e) {}

    try {
        if (ctx && typeof ctx.saveSettingsDebounced === 'function') {
            ctx.saveSettingsDebounced();
        } else if (typeof stWin.saveSettingsDebounced === 'function') {
            stWin.saveSettingsDebounced();
        }
    } catch (e) {}

    // 保护当前屏幕尚未点保存的临时换图/调色状态不因切名被冲掉
    const preservedDirtyState =
        bgmRuntime.workingState &&
        bgmRuntime.workingState.isDirty &&
        isSameThemeName(bgmRuntime.workingState.themeName, actualOldName)
            ? Object.assign({}, bgmRuntime.workingState, { themeName: nextName })
            : null;

    const migStats = await migratePluginThemeAssociations(actualOldName, nextName);

    bgmRuntime.lastActiveThemeName = nextName;
    if (bgmRuntime.workingState && isSameThemeName(bgmRuntime.workingState.themeName, actualOldName)) {
        bgmRuntime.workingState.themeName = nextName;
    }

    notifyThemeChangeNow('theme-renamed', true);

    if (preservedDirtyState) {
        bgmRuntime.workingState = preservedDirtyState;
        applyWorkingStateStylesSync();
    }

    return {
        oldName: actualOldName,
        newName: nextName,
        deletedOldFile,
        ...migStats,
    };
}
