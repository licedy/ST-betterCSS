import { getStWin, isMobileDevice } from '../shared/env.js';

export const editorState = {
    isInitialized: false,
    isDomBootstrapped: false,
    onPanelActiveChange: null,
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
    codeMirrorPendingSync: false,
    symbolsRendered: false,
    settingsRendered: false,
    lastAppliedSizesSig: '',
    visualCmSyncTimer: null,
    isSelectionMode: false,
    isPointerSelecting: false,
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
    longDataMarks: [],
    commentOutlineCache: null,
    commentOutlineGen: -1,
    rangeSelect: {
        active: false,
        startLine: null,
        endLine: null,
        highlightedHandles: [],
    },
    lastScrollTime: 0,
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
    editorState.syncTimeout = null;
    editorState.braceCheckTimer = null;
    editorState.acTimer = null;
    editorState.visualCmSyncTimer = null;
    editorState.acCache = null;
    editorState.dynamicVarsCache = [];
    editorState.dynamicVarsDirty = true;
    editorState.visualRenderTaskId++;
    editorState.codeMirrorDirtyFromVisual = false;
    editorState.codeMirrorPendingSync = false;
    editorState.symbolsRendered = false;
    editorState.settingsRendered = false;
    editorState.lastAppliedSizesSig = '';
    editorState.isInitialized = false;
    editorState.isDomBootstrapped = false;
    editorState.onPanelActiveChange = null;
    editorState.codeEditorInstance = null;
    editorState.isDragging = false;
    editorState.isResizing = false;
    editorState.resizeDirection = '';
    editorState.hasUserResized = false;
    editorState.isSelectionMode = false;
    editorState.isPointerSelecting = false;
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
    editorState.longDataMarks = [];
    editorState.commentOutlineCache = null;
    editorState.commentOutlineGen = -1;
    editorState.rangeSelect = {
        active: false,
        startLine: null,
        endLine: null,
        highlightedHandles: [],
    };
}

export function isEditorMobile() {
    return isMobileDevice();
}

export function isCompactMobileViewport() {
    const stWin = getStWin();
    const vw = stWin.innerWidth || window.innerWidth || document.documentElement.clientWidth || 1024;
    return isMobileDevice() || vw <= 768;
}

export function hasActiveDomSelection() {
    try {
        const stWin = getStWin();
        const sel = stWin && typeof stWin.getSelection === 'function' ? stWin.getSelection() : null;
        return Boolean(sel && !sel.isCollapsed && String(sel.toString() || '').length > 0);
    } catch (e) {
        return false;
    }
}
