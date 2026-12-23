export const BUTTON_ID = 'quick-css-ext-button';
export const OVERLAY_ID = 'quick-css-overlay';
export const PANEL_ID = 'quick-css-panel';
export const EDITOR_CONTAINER_ID = 'quick-css-editor';
export const PALETTE_CONTAINER_ID = 'quick-css-palette';
export const MEMO_CONTAINER_ID = 'quick-css-memo';
export const CLOSE_BUTTON_ID = 'quick-css-close-btn';
export const MINIMIZE_BUTTON_ID = 'quick-css-minimize-btn';
export const TOOLBAR_COLLAPSE_BTN_ID = 'quick-css-toolbar-collapse-btn';
export const SIDEBAR_TOGGLE_BTN_ID = 'quick-css-sidebar-toggle-btn';
export const FLOATING_BALL_ID = 'quick-css-floating-ball';
export const STYLE_ID = 'quick-css-styles';
export const PLAIN_EDITOR_STYLE_ID = 'quick-css-text-editor-style';
export const PLAIN_EDITOR_BOX_ID = 'quick-css-text-editor-box';

// 无感继承原脚本 localStorage 键名（严禁更改）
export const STORAGE_SETTINGS_KEY = 'quickCssSettings_ST';
export const STORAGE_MEMO_KEY = 'quickCssMemoData_ST';

export const CODEMIRROR_BASE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.15/';

export const COLOR_REGEX =
    /(#[0-9a-fA-F]{3,8}|rgba?\([\d\s,.\/%]+\)|hsla?\([\d\s,.\/%]+\)|transparent|white|black|red|green|blue|yellow|cyan|magenta|gray|grey|orange|pink|purple|brown|silver|gold|navy|olive|teal)/gi;
export const CSS_BLOCK_REGEX = /([^{]+)\{([^}]+)\}/g;

export const DEFAULT_SETTINGS = {
    fontSize: 14,
    uiFontSize: 14,
    iconSize: 14,
    symSize: 13,
    mobileFontSize: 12,
    mobileUiFontSize: 12.5,
    mobileIconSize: 13,
    mobileSymSize: 12,
    mobileCompactMode: true,
    autoFoldLongData: true,
    aiConfig: {
        baseUrl: '',
        apiKey: '',
        model: '',
        customInstruction: '',
        includeCurrentCss: true,
    },
    acVariables: '',
    acProperties: '',
    acValues: '',
    acFunctions: '',
    symbols: [
        { display: '#', insert: '#', loc: 'main' },
        { display: '.', insert: '.', loc: 'main' },
        { display: ',', insert: ',', loc: 'main' },
        { display: '{}', insert: '{}', loc: 'main' },
        { display: ':', insert: ':', loc: 'main' },
        { display: ';', insert: ';', loc: 'main' },
        { display: '!', insert: '!important', loc: 'main' },
        { display: '()', insert: '()', loc: 'more' },
        { display: '[]', insert: '[]', loc: 'more' },
        { display: '""', insert: '""', loc: 'more' },
        { display: '-', insert: '-', loc: 'more' },
        { display: '%', insert: '%', loc: 'more' },
        { display: '_', insert: '_', loc: 'more' },
        { display: '/*  */', insert: '/*  */', loc: 'more' },
    ],
};
