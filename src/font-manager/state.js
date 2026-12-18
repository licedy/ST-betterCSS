import { getStWin } from '../shared/env.js';
import { FM_DEFAULT_CONFIG, FM_LS_KEYS } from './constants.js';

function readInitialUiTheme() {
    try {
        const storage = getStWin().localStorage || window.localStorage;
        const integrated = storage.getItem(FM_LS_KEYS.UI_THEME_INTEGRATED);
        if (integrated === 'theme' || integrated === 'day' || integrated === 'night') {
            return integrated;
        }
    } catch (e) {}
    // 整合版默认跟随当前酒馆/美化主题色（方案 1A），同时保留日间/夜间护眼切换
    return 'theme';
}

export const fmState = {
    isInitialized: false,
    uiTheme: readInitialUiTheme(),
    importedFonts: [],
    fontImportUrls: [],
    localFonts: [],
    globalFallbackEnabled: false,
    globalFallbackFont: '',
    schemeFontOnly: false,
    config: Object.assign({}, FM_DEFAULT_CONFIG),
    globalConfig: Object.assign({}, FM_DEFAULT_CONFIG),
    activeSchemeId: null,
    wasAutoLinkedScheme: false,
    schemes: [],
    pendingLocalFile: null,
    linkingSchemeId: null,
    themeSearchQuery: '',
    themeFilterOnlyLinked: false,
    lastDetectedThemeName: '',
    dialogPos: { left: null, top: null },
    idbInstance: null,
    mountedBlobUrls: new Map(),
    unsubThemeHub: null,
    unsubCssUpdated: null,
};

export function resetFmRuntimeFlags() {
    fmState.pendingLocalFile = null;
    fmState.linkingSchemeId = null;
    fmState.themeSearchQuery = '';
    fmState.themeFilterOnlyLinked = false;
}
