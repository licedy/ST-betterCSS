import { PLUGIN_VERSION } from '../shared/version.js';

export const BGM_SCRIPT_NAME = '主题一键换图与配色';
export const BGM_VER = `stbc-${PLUGIN_VERSION}`;
export const BGM_STYLE_ID = 'native-bgm-style-st-bettercss';
export const BGM_LEGACY_STYLE_IDS = [
    'native-bgm-style-v11-0',
    'native-bgm-style-v10-2',
    'native-bgm-style-v9-5',
    'native-bgm-style-v9-6',
    'native-bgm-style-v9-7',
    'native-bgm-style-v9-8',
    'native-bgm-style-v9-9',
    'native-bgm-style-v10-0',
    'native-bgm-style-v10-1',
];

export const INJECT_IMAGE_STYLE_ID = 'native-bgm-injected-overrides';
export const INJECT_COLOR_STYLE_ID = 'native-bgm-color-overrides';
export const BGM_MENU_BTN_ID = 'st-bgm-ext-btn-v11-0';

// 无感继承原脚本的持久化标识（严禁更改）
export const SYNC_MANIFEST_FILENAME = 'ST_BGM_Sync_Manifest_v8.json';
export const LEGACY_MANIFEST_FILENAME = 'ST_BGM_Sync_Manifest_v7.json';
export const SYNC_IMAGE_FOLDER = 'bgm_theme_assets';

export const DB_NAME = 'ST_BGM_Theme_DB';
export const DB_VERSION = 5;
export const STORE_OVERRIDES = 'theme_overrides';
export const STORE_PRESETS = 'theme_presets';
export const STORE_PRESET_BLOBS = 'theme_preset_blobs';

export const ST_COLOR_CONFIG = [
    { key: 'main_text_color', label: '主要文本', cssVar: '--SmartThemeBodyColor', pickerId: 'main-text-color-picker' },
    { key: 'italics_text_color', label: '斜体文本', cssVar: '--SmartThemeEmColor', pickerId: 'italics-color-picker' },
    { key: 'underline_text_color', label: '下划线文本', cssVar: '--SmartThemeUnderlineColor', pickerId: 'underline-color-picker' },
    { key: 'quote_text_color', label: '引用文本', cssVar: '--SmartThemeQuoteColor', pickerId: 'quote-color-picker' },
    { key: 'shadow_color', label: '阴影颜色', cssVar: '--SmartThemeShadowColor', pickerId: 'shadow-color-picker' },
    { key: 'chat_tint_color', label: '聊天背景', cssVar: '--SmartThemeChatTintColor', pickerId: 'chat-tint-color-picker' },
    { key: 'blur_tint_color', label: 'UI 背景', cssVar: '--SmartThemeBlurTintColor', pickerId: 'blur-tint-color-picker' },
    { key: 'border_color', label: 'UI 边框', cssVar: '--SmartThemeBorderColor', pickerId: 'border-color-picker' },
    { key: 'user_mes_blur_tint_color', label: '用户消息模糊色调', cssVar: '--SmartThemeUserMesBlurTintColor', pickerId: 'user-mes-blur-tint-color-picker' },
    { key: 'bot_mes_blur_tint_color', label: 'AI 消息模糊色调', cssVar: '--SmartThemeBotMesBlurTintColor', pickerId: 'bot-mes-blur-tint-color-picker' },
];
