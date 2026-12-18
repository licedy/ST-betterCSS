// 模块三：字体管理器 Pro 常量定义（100% 保留原有存储键名与 IndexedDB 结构，实现零感无损继承）
export const FM_STYLE_ID = 'fm-pro-ui-styles';
export const FM_TYPO_STYLE_ID = 'fm-pro-high-priority-typo';
export const FM_MODAL_ID = 'fmProModalOverlay';
export const FM_DIALOG_ID = 'fmProDraggableDialog';
export const FM_LEGACY_MENU_BTN_ID = 'fontManagerMenuButton';

export const FM_LS_KEYS = {
    UI_THEME: 'fmPro_uiThemeMode',
    UI_THEME_INTEGRATED: 'fmPro_stbcUiThemeMode_v1',
    IMPORTED_FONTS: 'fontManagerImportedFonts',
    IMPORT_URLS: 'fontManagerFontImportUrls',
    CURRENT_CONFIG: 'fmPro_currentConfig_v24',
    GLOBAL_CONFIG: 'fmPro_globalConfig_v24',
    ACTIVE_SCHEME_ID: 'fmPro_activeSchemeId_v24',
    WAS_AUTO_LINKED: 'fmPro_wasAutoLinked_v24',
    GLOBAL_FALLBACK_ENABLED: 'fmPro_globalFallbackEnabled',
    GLOBAL_FALLBACK_FONT: 'fmPro_globalFallbackFont',
    SCHEME_FONT_ONLY: 'fmPro_schemeFontOnly',
    SCHEMES: 'fmPro_fontSchemes_v21',
    LEGACY_SCHEMES: 'fmPro_fontSchemes',
    LEGACY_PRESETS: 'fontManagerFontPresets',
    LEGACY_RULES: 'fontManagerAutoPresetRules',
};

export const FM_INDEXED_DB_NAME = 'fontManagerDB';
export const FM_FONT_STORE_NAME = 'localFonts';
export const FM_PACK_VERSION = '2.5.0';

export const FM_DEFAULT_CONFIG = {
    activeFont: '',
    bodyFontSize: null,
    letterSpacing: null,
    lineHeight: null,
    bodyFontWeight: null,
    bodyTextIndent: null,
    uiFontWeight: null,
};
