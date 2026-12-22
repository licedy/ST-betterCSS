import { getStWin, isMobileDevice } from '../shared/env.js';

export const editorState = {
    isInitialized: false,
    appSettings: {},
    memoData: [],
    codeEditorInstance: null,
    isDragging: false,
    panelOffsetX: 0,
    panelOffsetY: 0,
    isResizing: false,
    resizeDirection: '',
    hasUserResized: false,
    syncTimeout: null,
    braceCheckTimer: null,
    acTimer: null,
    acCache: null,
    dynamicVarsCache: [],
    dynamicVarsDirty: true,
    visualRenderTaskId: 0,
    codeMirrorDirtyFromVisual: false,
    visualCmSyncTimer: null,
    isSelectionMode: false,
    isPointerSelecting: false,
    activeLineHandle: null,
    currentEditingMemoId: null,
    currentEditingAcType: null,
    lastEditTime: 0,
    isBallDragging: false,
    ballStartX: 0,
    ballStartY: 0,
    ballOffsetX: 0,
    ballOffsetY: 0,
    lastScreenWidth: 0,
    isCurrentlySmallScreen: false,
    desktopPanelState: { w: '', h: '', l: '', t: '' },
    desktopBallState: { l: '', t: '' },
    initialSessionCss: null,
    lastSyncedCss: '',
    braceMarks: [],
    bracePairMarks: [],
    foldedBlockMarks: new Map(),
    longDataMarks: [],
    areAllBlocksFolded: false,
    parsedStructureCache: null,
    parsedStructureGen: -1,
    activeBlockEditRange: null,
    outlineFilterType: 'all',
    lastScrollTime: 0,
    contextBarTimer: null,
    syncPollTimer: null,
    initTimer: null,
    hintsObserver: null,
    cleanupFns: [],
};

export function resetEditorRuntimeState() {
    const stWin = getStWin();
    clearTimeout(editorState.syncTimeout);
    clearTimeout(editorState.braceCheckTimer);
    clearTimeout(editorState.acTimer);
    clearTimeout(editorState.visualCmSyncTimer);
    clearTimeout(editorState.contextBarTimer);
    editorState.syncTimeout = null;
    editorState.braceCheckTimer = null;
    editorState.acTimer = null;
    editorState.visualCmSyncTimer = null;
    editorState.contextBarTimer = null;
    editorState.acCache = null;
    editorState.dynamicVarsCache = [];
    editorState.dynamicVarsDirty = true;
    editorState.visualRenderTaskId++;
    editorState.codeMirrorDirtyFromVisual = false;
    editorState.isInitialized = false;
    editorState.codeEditorInstance = null;
    editorState.isDragging = false;
    editorState.isResizing = false;
    editorState.resizeDirection = '';
    editorState.hasUserResized = false;
    editorState.isSelectionMode = false;
    editorState.isPointerSelecting = false;
    editorState.activeLineHandle = null;
    editorState.currentEditingMemoId = null;
    editorState.currentEditingAcType = null;
    editorState.lastEditTime = 0;
    editorState.lastScrollTime = 0;
    editorState.isBallDragging = false;
    editorState.lastScreenWidth = 0;
    editorState.isCurrentlySmallScreen = (stWin.innerWidth || document.documentElement.clientWidth) <= 850;
    editorState.desktopPanelState = { w: '', h: '', l: '', t: '' };
    editorState.desktopBallState = { l: '', t: '' };
    editorState.initialSessionCss = null;
    editorState.lastSyncedCss = '';
    editorState.braceMarks = [];
    editorState.bracePairMarks = [];
    editorState.foldedBlockMarks = new Map();
    editorState.longDataMarks = [];
    editorState.areAllBlocksFolded = false;
    editorState.parsedStructureCache = null;
    editorState.parsedStructureGen = -1;
    editorState.activeBlockEditRange = null;
    editorState.outlineFilterType = 'all';
}

export function isEditorMobile() {
    return isMobileDevice();
}

export function isCompactMobileViewport() {
    const stWin = getStWin();
    const vw = stWin.innerWidth || window.innerWidth || document.documentElement.clientWidth || 1024;
    return isMobileDevice() || vw <= 768;
}
