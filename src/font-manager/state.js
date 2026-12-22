import { getToolboxUiThemeMode } from '../shared/theme-sync.js';
import { FM_DEFAULT_CONFIG } from './constants.js';

export const fmState = {
    isInitialized: false,
    uiTheme: getToolboxUiThemeMode(),
    importedFonts: [],
    fontImportUrls: [],
    localFonts: [],
    syncedLocalFonts: [],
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
