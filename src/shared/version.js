export const PLUGIN_ID = 'ST-betterCSS';
export const PLUGIN_NAME = '美化工具箱';
export const PLUGIN_VERSION = '1.8.0';

// 统一插件库持久化命名空间（随 SillyTavern / TauriTavern 数据目录跨设备同步）
export const SUITE_STORAGE_KEY = 'st_bettercss_suite';
export const SUITE_LS_MIRROR_KEY = 'stBetterCss_SuiteMirror_v1';
export const SUITE_ASSETS_DB_NAME = 'ST_BetterCSS_Assets_DB';
export const SUITE_ASSETS_DB_VERSION = 1;

// 严格限本机使用的设备标识与迁移标记（绝不同步到酒馆 settings.json，确保电脑与手机各自独立合并本机旧数据）
export const DEVICE_ID_STORAGE_KEY = 'stBetterCss_DeviceId_v1';
export const DEVICE_LEGACY_MERGED_KEY = 'stBetterCss_DeviceLegacyMerged_v1';

// 旧版总控设置键名（仅用于一次性无感迁移与手动清理）
export const MODULE_SETTINGS_KEY = 'stBetterCss_PluginSettings_v1';
