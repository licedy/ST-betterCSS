import { getToolboxUiThemeMode } from '../shared/theme-sync.js';
import { FM_DEFAULT_CONFIG } from './constants.js';

export const fmState = {
    isInitialized: false,
    uiTheme: getToolboxUiThemeMode(),
    importedFonts: [],
    fontImportUrls: [],
    fontDisplayNames: {},
    localFonts: [],
    syncedLocalFonts: [],
    globalFallbackEnabled: false,
    globalFallbackFont: '',
    lightweightPerfMode: false,
    schemeFontOnly: false,
    layoutSectionCollapsed: false,
    schemeSectionCollapsed: false,
    lockedTypoFields: {},
    config: Object.assign({}, FM_DEFAULT_CONFIG),
    globalConfig: Object.assign({}, FM_DEFAULT_CONFIG),
    activeSchemeId: null,
    wasAutoLinkedScheme: false,
    schemes: [],
    pendingLocalFile: null,
    renamingFontKey: null,
    linkingSchemeId: null,
    themeSearchQuery: '',
    themeFilterOnlyLinked: false,
    lastDetectedThemeName: '',
    dialogPos: { left: null, top: null },
    mountedBlobUrls: new Map(),
    allLocalFontsMounted: false,
    idleSyncTimer: null,
    unsubThemeHub: null,
    unsubCssUpdated: null,
};

export function resetFmRuntimeFlags() {
    fmState.pendingLocalFile = null;
    fmState.renamingFontKey = null;
    fmState.linkingSchemeId = null;
    fmState.themeSearchQuery = '';
    fmState.themeFilterOnlyLinked = false;
}
