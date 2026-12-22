import { getJq, getStDoc, getStWin, notify } from '../shared/env.js';
import {
    CLOSE_BUTTON_ID,
    CODEMIRROR_BASE_URL,
    EDITOR_CONTAINER_ID,
    MINIMIZE_BUTTON_ID,
    OVERLAY_ID,
    PANEL_ID,
    SIDEBAR_TOGGLE_BTN_ID,
    STYLE_ID,
    TOOLBAR_COLLAPSE_BTN_ID,
} from './constants.js';

function loadScript(url, doc) {
    return new Promise((resolve, reject) => {
        const existing = doc.querySelector(`script[src="${url}"]`);
        if (existing) {
            resolve();
            return;
        }
        const script = doc.createElement('script');
        script.src = url;
        script.onload = resolve;
        script.onerror = reject;
        doc.head.appendChild(script);
    });
}

function ensureStylesheetLink(url, doc) {
    if (doc.querySelector(`link[href="${url}"]`)) return;
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = url;
    doc.head.appendChild(link);
}

export async function injectStylesAndLibraries() {
    const stWin = getStWin();
    const stDoc = getStDoc();
    const $ = getJq();

    ensureStylesheetLink(`${CODEMIRROR_BASE_URL}codemirror.min.css`, stDoc);
    ensureStylesheetLink(`${CODEMIRROR_BASE_URL}theme/material-darker.min.css`, stDoc);
    ensureStylesheetLink(`${CODEMIRROR_BASE_URL}addon/hint/show-hint.min.css`, stDoc);

    try {
        if (!stWin.CodeMirror) {
            await loadScript(`${CODEMIRROR_BASE_URL}codemirror.min.js`, stDoc);
        }
        if (!stWin.CodeMirror || !stWin.CodeMirror.modes || !stWin.CodeMirror.modes.css) {
            await loadScript(`${CODEMIRROR_BASE_URL}mode/css/css.min.js`, stDoc);
        }
        if (!stWin.CodeMirror || typeof stWin.CodeMirror.showHint !== 'function') {
            await loadScript(`${CODEMIRROR_BASE_URL}addon/hint/show-hint.min.js`, stDoc);
        }
    } catch (error) {
        notify('error', 'CSS编辑器依赖库加载失败');
        return false;
    }

    if (stDoc.getElementById(STYLE_ID)) return true;

    const styles = `
    <style id="${STYLE_ID}">
      @keyframes vce-target-glow {
          0% { box-shadow: 0 0 15px 5px rgba(255, 0, 127, 0.8), inset 0 0 15px 5px rgba(255, 0, 127, 0.8); outline: 4px solid rgba(255, 0, 127, 1); filter: brightness(1.2); }
          50% { box-shadow: 0 0 30px 10px rgba(255, 0, 127, 0.3), inset 0 0 30px 10px rgba(255, 0, 127, 0.3); outline: 4px solid rgba(255, 0, 127, 0.5); filter: brightness(1); }
          100% { box-shadow: 0 0 15px 5px rgba(255, 0, 127, 0.8), inset 0 0 15px 5px rgba(255, 0, 127, 0.8); outline: 4px solid rgba(255, 0, 127, 1); filter: brightness(1.2); }
      }
      .vce-highlight-target {
          outline: 4px solid #ff007f !important;
          outline-offset: 2px !important;
          animation: vce-target-glow 1s ease-in-out 3 !important;
          z-index: 999999 !important;
          border-radius: 4px !important;
          transition: all 0.3s !important;
      }

      #${OVERLAY_ID} { position: fixed; top: 0; left: 0; width: 100%; height: 100%; z-index: 9999; visibility: hidden; opacity: 0; pointer-events: none; }
      #${OVERLAY_ID}.vce-active { visibility: visible; opacity: 1; }

      #${PANEL_ID} *::-webkit-scrollbar { width: 8px; height: 8px; }
      #${PANEL_ID} *::-webkit-scrollbar-track { background: transparent; border-radius: 4px; }
      #${PANEL_ID} *::-webkit-scrollbar-thumb { background: var(--stbc-scrollbar-thumb, rgba(128,128,128,0.28)); border-radius: 4px; }
      #${PANEL_ID} *::-webkit-scrollbar-thumb:hover { background: var(--stbc-scrollbar-thumb-hover, rgba(128,128,128,0.45)); }
      #${PANEL_ID} * { -webkit-tap-highlight-color: transparent !important; box-sizing: border-box; }

      #${PANEL_ID} {
        --code-font-size: 14px;
        --ui-font-size: 14px;
        --icon-size: 14px;
        --sym-size: 13px;
        width: 850px;
        background-color: var(--bgm-panel-solid, #1e1e20);
        color: var(--bgm-text, #ececec);
        border: 1px solid var(--bgm-border, rgba(128, 128, 128, 0.28));
        border-radius: 16px;
        box-shadow: 0 14px 40px rgba(0, 0, 0, 0.34) !important;
        display: flex; flex-direction: column; pointer-events: auto;
        position: fixed; top: 60px; left: calc(50% - 425px); z-index: 10000; overflow: hidden;
        min-width: 320px; max-width: 95vw; max-height: 95vh;
        contain: layout style;
        font-family: inherit;
      }

      #${PANEL_ID} input:focus, #${PANEL_ID} textarea:focus {
        border-color: var(--bgm-accent, #5c8cff) !important;
        box-shadow: 0 0 0 2px var(--stbc-accent-soft, rgba(92,140,255,0.22)) !important;
      }
      #${PANEL_ID} input, #${PANEL_ID} textarea { margin: 0 !important; box-shadow: none !important; font-family: inherit; }

      #${PANEL_ID} input[type="checkbox"] {
          -webkit-appearance: checkbox !important; appearance: auto !important; width: 16px !important; height: 16px !important;
          accent-color: var(--bgm-accent, #5c8cff) !important;
          border-radius: 4px !important; cursor: pointer !important; margin: 0 !important;
          position: static !important; opacity: 1 !important; outline: none !important; border: none !important; box-shadow: none !important;
      }

      #${PANEL_ID} .panel-top-row {
        display: flex; align-items: center; justify-content: space-between; padding: 10px 12px;
        background: transparent;
        border-bottom: 1px solid var(--bgm-border, rgba(128,128,128,0.22));
        cursor: grab; flex-shrink: 0; user-select: none; gap: 8px;
      }
      #${PANEL_ID} .panel-top-row:active { cursor: grabbing; }
      #${PANEL_ID} .panel-title-area { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
      #${PANEL_ID} .panel-title-text {
        font-weight: 700; font-size: calc(var(--ui-font-size) + 1px);
        color: var(--bgm-text, #ececec); letter-spacing: 0.3px; font-family: inherit;
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      #${PANEL_ID} .panel-title-text i { color: var(--bgm-accent, #5c8cff); margin-right: 4px; }
      #${PANEL_ID} .panel-buttons { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }

      #${PANEL_ID} .vce-switch-tool-btn {
        height: 28px; padding: 0 9px; border-radius: 999px;
        background: var(--bgm-card-bg, rgba(255,255,255,0.08));
        border: 1px solid var(--bgm-border, rgba(128,128,128,0.28));
        color: var(--bgm-text, #ececec); cursor: pointer;
        display: inline-flex; align-items: center; gap: 5px;
        font-size: 11.5px; font-weight: 600; white-space: nowrap; transition: all 0.2s;
      }
      #${PANEL_ID} .vce-switch-tool-btn i { color: var(--bgm-accent, #5c8cff) !important; font-size: 12px !important; }
      #${PANEL_ID} .vce-switch-tool-btn:hover {
        border-color: var(--bgm-accent, #5c8cff);
        background: var(--bgm-card-open-bg, var(--bgm-card-bg));
        color: var(--bgm-accent, #5c8cff);
      }

      #${PANEL_ID} .panel-body { display: flex; flex-grow: 1; overflow: hidden; position: relative; }
      #${PANEL_ID} .panel-sidebar {
        position: absolute; top: 0; left: 0; bottom: 0; width: 164px;
        background: var(--bgm-panel-solid, #161618);
        border-right: 1px solid var(--bgm-border, rgba(128,128,128,0.25));
        display: flex; flex-direction: column; padding: 12px 10px;
        transform: translateX(-100%); transition: transform 0.26s cubic-bezier(0.25, 0.8, 0.25, 1);
        z-index: 20; box-shadow: 5px 0 20px rgba(0,0,0,0.28);
      }
      #${PANEL_ID} .panel-sidebar.open { transform: translateX(0); }
      #${PANEL_ID} .panel-sidebar-overlay { position: absolute; top: 0; left: 0; width: 100%; height: 100%; background: rgba(0,0,0,0.32); z-index: 19; display: none; }
      #${PANEL_ID} .panel-sidebar.open + .panel-sidebar-overlay { display: block; }
      #${PANEL_ID} .sidebar-section-label {
        font-size: 11px; font-weight: 700; color: var(--bgm-subtext, #8a8a8e);
        padding: 4px 10px 6px; letter-spacing: 0.5px; opacity: 0.85;
      }
      #${PANEL_ID} .sidebar-divider {
        height: 1px; background: var(--bgm-border, rgba(128,128,128,0.2)); margin: 8px 6px;
      }
      #${PANEL_ID} .sidebar-btn {
        padding: 9px 12px; border-radius: 9px; cursor: pointer; display: flex; align-items: center; gap: 10px;
        font-size: var(--ui-font-size); transition: all 0.2s; user-select: none; margin-bottom: 5px;
        color: var(--bgm-subtext, #a9a9a9); font-family: inherit; border: 1px solid transparent;
      }
      #${PANEL_ID} .sidebar-btn i { color: var(--bgm-subtext, #a9a9a9) !important; transition: color 0.2s !important; font-size: var(--icon-size) !important; width: 16px; text-align: center; }
      #${PANEL_ID} .sidebar-btn:hover { background: var(--bgm-subtle-bg, rgba(128,128,128,0.08)); color: var(--bgm-text, #ececec); }
      #${PANEL_ID} .sidebar-btn:hover i { color: var(--bgm-text, #ececec) !important; }
      #${PANEL_ID} .sidebar-btn.active {
        background: var(--bgm-card-bg, rgba(128,128,128,0.12));
        border-color: var(--bgm-border, rgba(128,128,128,0.22));
        font-weight: 700; color: var(--bgm-text, #ffffff);
      }
      #${PANEL_ID} .sidebar-btn.active i { color: var(--bgm-accent, #5c8cff) !important; }
      #${PANEL_ID} .sidebar-tool-link { color: var(--bgm-text, #ececec); }
      #${PANEL_ID} .sidebar-tool-link i { color: var(--bgm-accent, #5c8cff) !important; }

      #${PANEL_ID} .panel-content { flex-grow: 1; position: relative; display: flex; flex-direction: column; background: transparent; min-width: 0; width: 100%; }
      #${PANEL_ID} .tab-page { position: absolute; top: 0; left: 0; width: 100%; height: 100%; display: none; flex-direction: column; overflow: hidden; }
      #${PANEL_ID} .tab-page.active { display: flex; }

      #${PANEL_ID} .vce-toolbar, #${PANEL_ID} .code-tools-row {
        padding: 0 14px; display: flex; flex-direction: row; align-items: center;
        background: var(--bgm-subtle-bg, rgba(0,0,0,0.05));
        border-bottom: 1px solid var(--bgm-border, rgba(128,128,128,0.18));
        gap: 8px; flex-shrink: 0; height: 48px; box-sizing: border-box;
        transition: height 0.25s ease, padding 0.25s ease, opacity 0.2s ease, min-height 0.25s ease;
        overflow: visible;
      }
      #${PANEL_ID} .vce-tool-divider { width: 1px; height: 18px; background: var(--bgm-border, rgba(128,128,128,0.25)); margin: 0 2px; flex-shrink: 0; }
      #${PANEL_ID}.toolbar-hidden .vce-toolbar,
      #${PANEL_ID}.toolbar-hidden .code-tools-row,
      #${PANEL_ID}.toolbar-hidden #code-search-bar-container {
        height: 0 !important; min-height: 0 !important; padding-top: 0 !important; padding-bottom: 0 !important;
        border: none !important; opacity: 0 !important; pointer-events: none !important; overflow: hidden !important; display: none !important;
      }

      #${PANEL_ID} .vce-search-wrapper { position: relative; flex: 1; min-width: 0; display: flex; align-items: center; }
      #${PANEL_ID} input.vce-search-input {
        width: 100%; height: 30px !important; padding: 0 14px !important; border-radius: 50px !important;
        font-size: var(--ui-font-size) !important;
        border: 1px solid var(--bgm-border, rgba(128,128,128,0.3)) !important;
        background: var(--bgm-input-bg, rgba(0,0,0,0.2)) !important;
        color: var(--bgm-text, #ececec) !important; outline: none !important; transition: border-color 0.2s, box-shadow 0.2s;
      }

      #${PANEL_ID} .code-tools-btn, #${PANEL_ID} .vce-btn {
        width: 30px; height: 30px; border-radius: 50px;
        border: 1px solid var(--bgm-border, rgba(128,128,128,0.26));
        background: var(--bgm-card-bg, rgba(255,255,255,0.08));
        cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all 0.2s; font-family: inherit;
      }
      #${PANEL_ID} .code-tools-btn i, #${PANEL_ID} .vce-btn i {
        font-size: var(--icon-size) !important; color: var(--bgm-subtext, #96969c) !important; transition: color 0.2s !important;
      }
      #${PANEL_ID} .code-tools-btn:hover, #${PANEL_ID} .vce-btn:hover {
        border-color: var(--bgm-accent, #5c8cff); background: var(--bgm-card-open-bg, var(--bgm-card-bg));
      }
      #${PANEL_ID} .code-tools-btn:hover i, #${PANEL_ID} .vce-btn:hover i { color: var(--bgm-accent, #5c8cff) !important; }
      #${PANEL_ID} .code-tools-btn.active, #${PANEL_ID} .vce-btn.active { border-color: var(--bgm-accent, #5c8cff); background: var(--stbc-accent-soft, rgba(92,140,255,0.2)); }
      #${PANEL_ID} .code-tools-btn.active i, #${PANEL_ID} .vce-btn.active i { color: var(--bgm-accent, #5c8cff) !important; }
      #${PANEL_ID} .memo-del-btn i { color: #e55353 !important; }

      #${PANEL_ID} #code-symbols-bar-container {
        background: var(--bgm-subtle-bg, rgba(0,0,0,0.06));
        border-top: 1px solid var(--bgm-border, rgba(128,128,128,0.2));
        z-index: 10;
      }
      #${PANEL_ID} .vce-symbols-bar { display:flex; flex-wrap:wrap; justify-content: center; align-items:center; gap:8px; padding: 6px 10px; }
      #${PANEL_ID} .sym-btn {
        background: var(--bgm-card-bg, rgba(255,255,255,0.08));
        color: var(--bgm-text, #a1a1aa); border-radius: 7px; padding: 3px 9px; cursor: pointer;
        transition: all 0.2s; font-size: var(--sym-size); flex-shrink: 0;
        border: 1px solid var(--bgm-border, rgba(128,128,128,0.25)); font-family: inherit; font-weight: 600;
      }
      #${PANEL_ID} .sym-btn:hover { border-color: var(--bgm-accent, #5c8cff); color: var(--bgm-accent, #5c8cff); background: var(--bgm-card-open-bg, var(--bgm-card-bg)); }

      #${PANEL_ID} .vce-card {
        background: var(--bgm-card-bg, #252528);
        border: 1px solid var(--bgm-border, #333336);
        border-radius: 12px; margin-bottom: 14px; padding: 13px 14px 2px; transition: 0.2s; position: relative;
      }
      #${PANEL_ID} .vce-card-header {
        display: flex; align-items: center; justify-content: space-between;
        font-size: calc(var(--ui-font-size) + 0.5px); font-weight: 700;
        color: var(--bgm-text, #ffffff); margin-bottom: 10px; padding-bottom: 8px;
        border-bottom: 1px solid var(--bgm-border, #333336); font-family: inherit;
      }
      #${PANEL_ID} .vce-card-title-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex-grow: 1; }
      #${PANEL_ID} .vce-prop-row { margin-bottom: 12px; }
      #${PANEL_ID} .vce-prop-name {
        font-size: calc(var(--ui-font-size) - 1.5px); color: var(--bgm-subtext, #a1a1aa);
        margin-bottom: 5px; font-weight: 600; letter-spacing: 0.3px; font-family: inherit;
      }
      #${PANEL_ID} .vce-color-wrapper {
        display: flex; align-items: center; background: var(--bgm-input-bg, #1e1e20);
        border: 1px solid var(--bgm-border, rgba(128,128,128,0.2));
        border-radius: 8px; padding: 4px 10px 4px 6px; gap: 10px; margin-bottom: 8px;
      }
      #${PANEL_ID} .vce-color-fmt-btn {
        background: var(--bgm-subtle-bg, #2b2b30) !important;
        border: 1px solid var(--bgm-border, #3a3a3e) !important;
        color: var(--bgm-subtext, #a1a1aa) !important;
        border-radius: 5px !important; padding: 2px 7px !important;
        font-size: calc(var(--ui-font-size) - 3px) !important; cursor: pointer !important;
        transition: 0.2s !important; margin-left: auto !important; font-family: inherit !important; font-weight: 600 !important;
      }
      #${PANEL_ID} .vce-color-fmt-btn:hover { border-color: var(--bgm-accent, #5c8cff) !important; color: var(--bgm-accent, #5c8cff) !important; }
      #${PANEL_ID} .vce-eyedropper-btn { cursor: pointer; color: var(--bgm-subtext, #8a8a8e) !important; font-size: var(--icon-size) !important; margin-left: 6px; transition: color 0.2s; }
      #${PANEL_ID} .vce-eyedropper-btn:hover { color: var(--bgm-accent, #5c8cff) !important; }

      #${PANEL_ID} .memo-toolbar-actions { display: flex; gap: 8px; }
      #${PANEL_ID} .memo-selection-btns { display: none; gap: 8px; }
      #${PANEL_ID} .memo-mode-active .memo-selection-btns { display: flex; }

      #${PANEL_ID} .memo-category-block {
        margin-bottom: 12px; background: var(--bgm-card-bg, #252528);
        border: 1px solid var(--bgm-border, #333336); border-radius: 11px; overflow: hidden;
      }
      #${PANEL_ID} .memo-cat-header {
        background: transparent; padding: 10px 12px; display: flex; align-items: center; justify-content: space-between;
        border-bottom: 1px solid var(--bgm-border, #333336); cursor: pointer; user-select: none; transition: background 0.2s;
      }
      #${PANEL_ID} .memo-cat-header.memo-collapsed { border-bottom: none !important; }
      #${PANEL_ID} .memo-cat-header:hover { background: var(--bgm-subtle-bg, rgba(128,128,128,0.08)); }
      #${PANEL_ID} .memo-cat-header-left { display: flex; align-items: center; gap: 10px; flex-grow: 1; }
      #${PANEL_ID} .memo-cat-title { font-weight: 700; color: var(--bgm-text, #ffffff); font-size: calc(var(--ui-font-size) + 0.5px); letter-spacing: 0.2px; line-height: 1.4 !important; font-family: inherit; }
      #${PANEL_ID} .memo-cat-body { padding: 8px 12px; display: block; }
      #${PANEL_ID} .memo-collapsed + .memo-cat-body { display: none; }

      #${PANEL_ID} .memo-sub-block { margin: 8px 0; border-left: 2px solid var(--bgm-accent, #4a4a4e); padding: 4px 0 4px 12px; }
      #${PANEL_ID} .memo-sub-header { display: flex; align-items: center; justify-content: space-between; padding: 0 0 3px; cursor: pointer; }
      #${PANEL_ID} .memo-sub-header:hover .memo-sub-title { color: var(--bgm-text, #ffffff); }
      #${PANEL_ID} .memo-sub-title { font-size: var(--ui-font-size); color: var(--bgm-subtext, #a1a1aa); font-weight: 600; transition: color 0.2s; line-height: 1.4 !important; font-family: inherit; }

      #${PANEL_ID} .memo-item-row {
        display: flex; flex-direction: column; gap: 5px; padding: 8px 10px;
        background: var(--bgm-subtle-bg, rgba(128,128,128,0.06));
        border-radius: 8px; margin: 7px 0; border: 1px solid var(--bgm-border, #3a3a3e); transition: border-color 0.2s, background 0.2s;
      }
      #${PANEL_ID} .memo-item-top { display: flex; align-items: center; justify-content: space-between; cursor: pointer; }
      #${PANEL_ID} .memo-item-name { font-size: var(--ui-font-size); color: var(--bgm-text, #ffffff); font-weight: 600; display: flex; align-items: center; gap: 8px; font-family: inherit; }
      #${PANEL_ID} .memo-item-name span { line-height: 1.4 !important; }

      #${PANEL_ID} .memo-item-val {
        font-size: calc(var(--ui-font-size) - 1px); color: var(--bgm-text, #a1a1aa);
        white-space: pre-wrap; word-break: break-all; padding: 10px 12px;
        background: var(--bgm-input-bg, #26262b); border-radius: 7px;
        border: 1px solid var(--bgm-border, #333336); display: block; margin-top: 6px;
        line-height: 1.5; max-height: 350px !important; overflow-y: auto !important; font-family: monospace;
      }
      #${PANEL_ID} .memo-item-hidden .memo-item-val { display: none; }

      #${PANEL_ID} .memo-edit-title-wrapper { display: flex; align-items: center; gap: 8px; flex-grow: 1; width: 100%; }
      #${PANEL_ID} .memo-edit-title-wrapper textarea.edit-title {
          flex-grow: 1; background: var(--bgm-input-bg, #39393f) !important; color: var(--bgm-text, #ececec) !important;
          border: 1px solid var(--bgm-border, rgba(128,128,128,0.3)) !important;
          border-radius: 6px !important; padding: 5px 8px !important; font-size: var(--ui-font-size); box-shadow: none !important; line-height: 1.4 !important; outline: none !important; resize: none; overflow: hidden;
      }
      #${PANEL_ID} .memo-edit-title-wrapper .save-edit-btn {
          background: var(--bgm-accent, #5c8cff) !important; width: 28px; height: 28px; border-radius: 6px; flex-shrink: 0;
          display: flex; align-items: center; justify-content: center; cursor: pointer; border: none; margin: 0;
      }
      #${PANEL_ID} .memo-edit-title-wrapper .save-edit-btn i { font-size: var(--icon-size) !important; color: var(--bgm-accent-fg, #fff) !important; }

      #${PANEL_ID} .memo-arrow { transition: transform 0.2s !important; color: var(--bgm-subtext, #8a8a8e) !important; font-size: calc(var(--icon-size) - 2px) !important; width: 14px; text-align: center; }
      #${PANEL_ID} .memo-collapsed .memo-arrow { transform: rotate(-90deg) !important; }

      #${PANEL_ID} .memo-checkbox { display: none !important; }
      #${PANEL_ID} .memo-mode-active .memo-checkbox { display: inline-block !important; }

      #${PANEL_ID} .memo-btn-group { display: none; gap: 5px; }
      #${PANEL_ID} .show-btns > .memo-btn-group, #${PANEL_ID} .show-btns .memo-btn-group { display: flex; animation: fadeIn 0.2s; }
      #${PANEL_ID} .memo-icon-btn { cursor: pointer; padding: 4px; background: transparent; border: none; transition: background 0.2s; }
      #${PANEL_ID} .memo-icon-btn i { font-size: var(--icon-size) !important; color: var(--bgm-subtext, #8a8a8e) !important; transition: color 0.2s !important; }
      #${PANEL_ID} .memo-icon-btn:hover i { color: var(--bgm-accent, #ececec) !important; }

      #${PANEL_ID} .memo-modal-overlay { position: absolute; top: 0; left: 0; width: 100%; height: 100%; background: var(--bgm-panel-solid, #1e1e20); z-index: 10002; display: none; overflow-y: auto; border-radius: 0; }
      #${PANEL_ID} .memo-modal { background: var(--bgm-panel-solid, #1e1e20); border: none; border-radius: 0; width: 100%; min-height: 100%; max-width: none; display: flex; flex-direction: column; box-shadow: none; }
      #${PANEL_ID} .memo-modal-header { padding: 12px 16px; font-weight: 700; font-size: calc(var(--ui-font-size) + 1px); color: var(--bgm-text, #ffffff); border-bottom: 1px solid var(--bgm-border, #333336); font-family: inherit; }
      #${PANEL_ID} .memo-modal-body { padding: 12px 15px; display: flex; flex-direction: column; gap: 10px; flex-grow: 1; }
      #${PANEL_ID} .memo-modal-body label { font-size: calc(var(--ui-font-size) - 1px); color: var(--bgm-subtext, #8a8a8e); margin-bottom: -4px; font-family: inherit; font-weight: 600; }
      #${PANEL_ID} .memo-modal-body input, #${PANEL_ID} .memo-modal-body textarea {
        background: var(--bgm-input-bg, #242427) !important; color: var(--bgm-text, #ececec) !important;
        border: 1px solid var(--bgm-border, #3e3e43) !important; border-radius: 8px !important; padding: 9px !important;
        outline: none !important; resize: none; overflow: hidden; font-size: var(--ui-font-size) !important; line-height: 1.5 !important;
      }
      #${PANEL_ID} .memo-modal-footer { padding: 10px 15px; border-top: 1px solid var(--bgm-border, #333336); display: flex; justify-content: flex-end; gap: 10px; position: sticky; bottom: 0; z-index: 10; background: var(--bgm-panel-solid, #1e1e20); }
      #${PANEL_ID} .vce-modal-btn-cancel {
        width: auto !important; padding: 0 16px !important; border-radius: 8px !important;
        background: var(--bgm-card-bg, #3a3a3e) !important; color: var(--bgm-text, #ececec) !important;
        border: 1px solid var(--bgm-border, rgba(128,128,128,0.3)) !important; font-size: calc(var(--ui-font-size) - 1px) !important; font-weight: 600 !important;
      }
      #${PANEL_ID} .vce-modal-btn-save {
        width: auto !important; padding: 0 16px !important; border-radius: 8px !important;
        background: var(--bgm-accent, #5c8cff) !important; color: var(--bgm-accent-fg, #fff) !important;
        border: none !important; font-size: calc(var(--ui-font-size) - 1px) !important; font-weight: 700 !important;
      }

      #${PANEL_ID} .settings-block { margin-bottom: 12px; background: var(--bgm-card-bg, #252528); border: 1px solid var(--bgm-border, #333336); border-radius: 11px; overflow: hidden; }
      #${PANEL_ID} .settings-block-header { background: transparent; padding: 11px 12px; display: flex; align-items: center; gap: 10px; cursor: pointer; user-select: none; transition: background 0.2s; }
      #${PANEL_ID} .settings-block-header:hover { background: var(--bgm-subtle-bg, rgba(128,128,128,0.08)); }
      #${PANEL_ID} .settings-title-text { font-weight: 700; color: var(--bgm-text, #ffffff); font-size: calc(var(--ui-font-size) + 0.5px); letter-spacing: 0.2px; font-family: inherit; }
      #${PANEL_ID} .settings-arrow { transition: transform 0.2s !important; color: var(--bgm-subtext, #8a8a8e) !important; font-size: calc(var(--icon-size) - 2px) !important; width: 14px !important; text-align: center !important; transform: rotate(0deg) !important; }
      #${PANEL_ID} .settings-block-header.collapsed .settings-arrow { transform: rotate(-90deg) !important; }
      #${PANEL_ID} .settings-block-body { padding: 12px 14px; border-top: 1px dashed var(--bgm-border, rgba(128,128,128,0.2)); }
      #${PANEL_ID} .vce-setting-label { font-size: calc(var(--ui-font-size) - 0.5px); color: var(--bgm-subtext, #a1a1aa); margin: 0; flex-shrink: 0; }

      #${PANEL_ID} .vce-size-group-card {
        background: var(--bgm-subtle-bg, rgba(128,128,128,0.06));
        border: 1px solid var(--bgm-border, rgba(128,128,128,0.2));
        border-radius: 9px; padding: 9px 11px; margin-bottom: 10px;
      }
      #${PANEL_ID} .vce-size-group-title {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        font-size: calc(var(--ui-font-size) - 0.5px); font-weight: 700;
        color: var(--bgm-text, #ececec); margin-bottom: 8px;
      }
      #${PANEL_ID} .vce-size-group-title i { color: var(--bgm-accent, #5c8cff); margin-right: 4px; }
      #${PANEL_ID} .vce-device-badge {
        display: inline-flex; align-items: center; padding: 1px 7px; border-radius: 999px;
        font-size: 11px; font-weight: 700;
        color: var(--bgm-accent, #5c8cff);
        background: var(--stbc-accent-soft, rgba(92,140,255,0.16));
        border: 1px solid var(--bgm-accent, rgba(92,140,255,0.4));
      }
      #${PANEL_ID} .vce-size-grid {
        display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 12px;
      }
      #${PANEL_ID} .vce-size-field {
        display: flex; align-items: center; justify-content: space-between; gap: 6px; min-width: 0;
      }
      #${PANEL_ID} .vce-size-field .vce-set-input { width: 64px !important; flex-shrink: 0; }
      #${PANEL_ID} .vce-setting-check-row {
        display: flex; align-items: flex-start; gap: 8px; padding: 6px 2px;
        font-size: calc(var(--ui-font-size) - 0.5px); color: var(--bgm-text, #ececec);
        cursor: pointer; user-select: none; line-height: 1.45;
      }
      #${PANEL_ID} .vce-setting-check-row input[type="checkbox"] { margin-top: 2px !important; flex-shrink: 0; }
      @media (max-width: 380px) {
        #${PANEL_ID} .vce-size-grid { grid-template-columns: 1fr; }
      }

      #${PANEL_ID} .ac-edit-btn {
        background: var(--bgm-input-bg, #2b2b30); border: 1px solid var(--bgm-border, #3a3a3e);
        color: var(--bgm-text, #ececec); border-radius: 7px; padding: 6px 10px; cursor: pointer;
        transition: all 0.2s; font-size: var(--ui-font-size); text-align: center; flex: 1 1 calc(50% - 12px); font-family: inherit; font-weight: 600;
      }
      #${PANEL_ID} .ac-edit-btn:hover { border-color: var(--bgm-accent, #5c8cff); color: var(--bgm-accent, #5c8cff); }

      #${PANEL_ID} .sym-edit-row {
        display: flex; align-items: center; background: var(--bgm-input-bg, #1e1e20);
        border: 1px solid var(--bgm-border, rgba(128,128,128,0.2));
        padding: 4px 8px; margin: 8px 0; border-radius: 8px !important; gap: 10px;
      }
      #${PANEL_ID} .sym-edit-display { width: 60px; text-align: center; font-weight: 700; color: var(--bgm-text, #ececec); font-family: monospace; }
      #${PANEL_ID} .sym-edit-actions { margin-left: auto; display: flex; gap: 6px; align-items: center; }
      #${PANEL_ID} .sym-divider { width: 1px; height: 16px; background: var(--bgm-border, #3a3a3e); margin: 0 4px; }

      #${PANEL_ID} .sym-action-btn { background: none !important; border: none !important; padding: 4px 7px !important; cursor: pointer !important; transition: 0.2s !important; display:flex !important; align-items:center !important; justify-content:center !important; }
      #${PANEL_ID} .sym-action-btn i { font-size: var(--icon-size) !important; color: var(--bgm-subtext, #8a8a8e) !important; transition: color 0.2s !important; }
      #${PANEL_ID} .sym-action-btn:hover i { color: var(--bgm-text, #ececec) !important; }
      #${PANEL_ID} .sym-action-btn.active i { color: var(--bgm-accent, #5c8cff) !important; }

      #${PANEL_ID} #st-import-btn span, #${PANEL_ID} #st-export-btn span { color: var(--bgm-text, #ececec) !important; font-size: var(--ui-font-size) !important; transition: color 0.2s !important; font-family: inherit; font-weight: 600; }
      #${PANEL_ID} #st-import-btn i, #${PANEL_ID} #st-export-btn i { color: var(--bgm-accent, #5c8cff) !important; font-size: var(--icon-size) !important; margin-right: 8px !important; transition: color 0.2s !important; }

      #${PANEL_ID} .vce-set-input {
        width: 80px !important; background: var(--bgm-input-bg, #333339) !important;
        color: var(--bgm-text, #ececec) !important; border: 1px solid var(--bgm-border, rgba(128,128,128,0.3)) !important;
        padding: 5px !important; border-radius: 6px !important; text-align: center !important;
        outline: none !important; font-size: calc(var(--ui-font-size) - 1px) !important; box-shadow: none !important; margin: 0 !important; font-family: inherit;
      }

      #${PANEL_ID} .vce-scroll-area { flex-grow: 1; overflow-y: auto; padding: 12px 14px; position: relative; }

      #${PANEL_ID} .vce-search-dropdown {
        position: absolute; top: 38px; left: 0; right: 0;
        background: var(--bgm-panel-solid, #252528);
        border: 1px solid var(--bgm-border, rgba(128,128,128,0.28));
        border-radius: 10px; z-index: 10001; display: none; overflow-y: auto;
        box-shadow: 0 12px 30px rgba(0,0,0,0.32); overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
      }
      #${PANEL_ID} .vce-search-item {
        padding: 10px; font-size: calc(var(--ui-font-size) - 1px);
        color: var(--bgm-text, #a1a1aa); cursor: pointer;
        border-bottom: 1px solid var(--bgm-border, #2d2d30); word-break: break-all; transition: background 0.2s; font-family: inherit;
      }
      #${PANEL_ID} .vce-search-item:last-child { border-bottom: none; }
      #${PANEL_ID} .vce-search-item:hover { background: var(--stbc-hover-bg, rgba(128,128,128,0.12)); }
      #${PANEL_ID} .vce-line-num { margin-right: 12px; color: var(--bgm-subtext, rgba(128,128,128,0.65)); font-size: calc(var(--ui-font-size) - 3px); user-select: none; }
      #${PANEL_ID} .vce-highlight-text { color: var(--bgm-accent-fg, #ffffff); background: var(--bgm-accent, rgba(92, 140, 255, 0.7)); border-radius: 3px; padding: 0 2px; }
      #${PANEL_ID} .vce-flash-highlight { animation: vce-flash 1.2s ease-out; border-color: var(--bgm-accent, #5c8cff) !important; }

      /* ==================== CodeMirror 明暗双模式自适应与移动端阅读增强 ==================== */
      #${EDITOR_CONTAINER_ID} { flex-grow: 1; display: block; position: relative; overflow: hidden; contain: strict; }
      #${PANEL_ID} .CodeMirror {
        position: absolute !important; top: 0; bottom: 0; left: 0; right: 0; height: auto !important; width: 100% !important;
        font-size: var(--code-font-size, 14px);
        background: var(--stbc-code-bg, #1e1e20) !important;
        color: var(--bgm-text, #ececec) !important;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Maple Mono NF CN", monospace !important;
      }
      #${PANEL_ID} .CodeMirror-scroll {
        -webkit-overflow-scrolling: touch !important;
        overscroll-behavior: contain !important;
        touch-action: pan-y;
      }
      #${PANEL_ID} .CodeMirror pre.CodeMirror-line,
      #${PANEL_ID} .CodeMirror pre.CodeMirror-line-like {
        line-height: 1.56 !important;
        padding-left: 15px !important;
        text-indent: -11px !important;
      }
      #${PANEL_ID} .CodeMirror-gutters {
        background: var(--stbc-code-gutter-bg, #1e1e20) !important;
        border-right: 1px solid var(--bgm-border, #333336) !important;
      }
      #${PANEL_ID} .CodeMirror-linenumber {
        color: var(--bgm-subtext, #777) !important;
        opacity: 0.78;
        cursor: pointer;
        transition: color 0.15s;
      }
      #${PANEL_ID} .CodeMirror-linenumber:hover { color: var(--bgm-accent, #5c8cff) !important; opacity: 1; }
      #${PANEL_ID} .vce-cm-active-line {
        background: var(--stbc-accent-soft, rgba(92, 140, 255, 0.10)) !important;
      }
      #${PANEL_ID} .vce-cm-active-gutter .CodeMirror-linenumber {
        color: var(--bgm-accent, #5c8cff) !important;
        font-weight: 800 !important;
        opacity: 1 !important;
      }
      #${PANEL_ID} .cm-matching-brace-focus {
        color: var(--bgm-accent, #5c8cff) !important;
        font-weight: 800 !important;
        background: var(--stbc-accent-soft-strong, rgba(92, 140, 255, 0.24));
        border-radius: 3px;
        box-shadow: 0 0 0 1px var(--bgm-accent, rgba(92, 140, 255, 0.45));
      }
      #${PANEL_ID} .vce-fold-pill,
      #${PANEL_ID} .vce-longdata-pill {
        display: inline-flex; align-items: center;
        text-indent: 0 !important;
        vertical-align: baseline;
        margin: 0 4px; padding: 1px 8px;
        border-radius: 999px;
        font-size: 0.88em; font-weight: 600; line-height: 1.35;
        cursor: pointer; user-select: none;
        transition: filter 0.15s, transform 0.1s;
      }
      #${PANEL_ID} .vce-fold-pill {
        color: var(--bgm-accent, #5c8cff);
        background: var(--stbc-accent-soft, rgba(92, 140, 255, 0.16));
        border: 1px solid var(--bgm-accent, rgba(92, 140, 255, 0.42));
      }
      #${PANEL_ID} .vce-longdata-pill {
        color: var(--bgm-text, #ececec);
        background: var(--bgm-card-bg, rgba(128, 128, 128, 0.18));
        border: 1px dashed var(--bgm-border, rgba(128, 128, 128, 0.48));
      }
      #${PANEL_ID} .vce-fold-pill:hover,
      #${PANEL_ID} .vce-longdata-pill:hover { filter: brightness(1.12); }

      #${PANEL_ID} .CodeMirror-cursor { border-left-color: var(--bgm-accent, #5c8cff) !important; }
      #${PANEL_ID} .CodeMirror-lines { padding-bottom: 36px !important; }
      #${PANEL_ID} .CodeMirror .cm-error { background: transparent !important; text-decoration: none !important; color: inherit !important; }

      #${PANEL_ID} .cm-s-material-darker .cm-comment { color: var(--bgm-subtext, #8a8a8e) !important; opacity: 0.85; }
      #${PANEL_ID} .cm-flash-highlight { background-color: var(--stbc-accent-soft, rgba(92, 140, 255, 0.25)) !important; animation: cm-flash 1.5s ease-out; }

      #${PANEL_ID} .CodeMirror-selected { background: var(--stbc-accent-soft-strong, rgba(92, 140, 255, 0.34)) !important; }
      #${PANEL_ID} .CodeMirror-line::selection,
      #${PANEL_ID} .CodeMirror-line > span::selection,
      #${PANEL_ID} .CodeMirror-line > span > span::selection { background: var(--stbc-accent-soft-strong, rgba(92, 140, 255, 0.34)) !important; }
      #${PANEL_ID} .CodeMirror-line::-moz-selection,
      #${PANEL_ID} .CodeMirror-line > span::-moz-selection,
      #${PANEL_ID} .CodeMirror-line > span > span::-moz-selection { background: var(--stbc-accent-soft-strong, rgba(92, 140, 255, 0.34)) !important; }

      #${PANEL_ID} .cm-unclosed-brace { background-color: rgba(239, 68, 68, 0.38) !important; border-radius: 2px; }
      #${PANEL_ID} .CodeMirror div[contenteditable="true"] { caret-color: var(--bgm-accent, #5c8cff) !important; }

      /* ==================== 吸顶位置面包屑导航栏 ==================== */
      #${PANEL_ID} #vce-context-bar {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 4px 12px; min-height: 30px; flex-shrink: 0;
        background: var(--bgm-card-bg, rgba(128,128,128,0.08));
        border-bottom: 1px solid var(--bgm-border, rgba(128,128,128,0.2));
      }
      #${PANEL_ID} #vce-context-text {
        display: flex; align-items: center; gap: 6px; min-width: 0; flex: 1;
        cursor: pointer; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
        font-size: calc(var(--ui-font-size) - 1.5px);
      }
      #${PANEL_ID} .vce-ctx-line {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-weight: 700; font-size: calc(var(--ui-font-size) - 2px);
        color: var(--bgm-accent, #5c8cff);
        background: var(--stbc-accent-soft, rgba(92,140,255,0.15));
        padding: 1px 6px; border-radius: 5px; flex-shrink: 0;
      }
      #${PANEL_ID} .vce-ctx-crumb {
        color: var(--bgm-text, #ececec); font-weight: 600;
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      }
      #${PANEL_ID} .vce-ctx-muted {
        color: var(--bgm-subtext, #8a8a8e);
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      #${PANEL_ID} .vce-context-actions { display: flex; align-items: center; gap: 5px; flex-shrink: 0; }
      #${PANEL_ID} .vce-ctx-btn {
        height: 23px; padding: 0 8px; border-radius: 6px;
        border: 1px solid var(--bgm-border, rgba(128,128,128,0.28));
        background: var(--bgm-panel-solid, rgba(255,255,255,0.06));
        color: var(--bgm-text, #ececec);
        font-size: calc(var(--ui-font-size) - 2px); font-weight: 600;
        cursor: pointer; display: inline-flex; align-items: center; justify-content: center;
        white-space: nowrap; transition: all 0.15s; font-family: inherit;
      }
      #${PANEL_ID} .vce-ctx-btn:hover { border-color: var(--bgm-accent, #5c8cff); color: var(--bgm-accent, #5c8cff); }
      #${PANEL_ID} .vce-ctx-btn.primary {
        border-color: var(--bgm-accent, #5c8cff);
        color: var(--bgm-accent, #5c8cff);
        background: var(--stbc-accent-soft, rgba(92,140,255,0.14));
      }
      #${PANEL_ID} .vce-ctx-btn:disabled { opacity: 0.38; pointer-events: none; }

      /* ==================== 区块目录抽屉 ==================== */
      #${PANEL_ID} #vce-outline-drawer {
        position: absolute; inset: 0; z-index: 25;
        background: var(--bgm-panel-solid, #1e1e20);
        display: none; flex-direction: column; overflow: hidden;
      }
      #${PANEL_ID} #vce-outline-drawer.open { display: flex; animation: fadeIn 0.16s ease-out; }
      #${PANEL_ID} .vce-outline-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 9px 12px; border-bottom: 1px solid var(--bgm-border, rgba(128,128,128,0.22));
        flex-shrink: 0;
      }
      #${PANEL_ID} .vce-outline-head-title {
        font-weight: 700; font-size: var(--ui-font-size); color: var(--bgm-text, #ececec);
        display: flex; align-items: center; gap: 6px;
      }
      #${PANEL_ID} .vce-outline-head-title i { color: var(--bgm-accent, #5c8cff); }
      #${PANEL_ID} .vce-outline-head-title small {
        font-weight: 500; font-size: calc(var(--ui-font-size) - 2px);
        color: var(--bgm-subtext, #8a8a8e); margin-left: 4px;
      }
      #${PANEL_ID} .vce-outline-controls {
        padding: 8px 12px; display: flex; flex-direction: column; gap: 7px;
        border-bottom: 1px solid var(--bgm-border, rgba(128,128,128,0.18));
        background: var(--bgm-subtle-bg, rgba(0,0,0,0.04)); flex-shrink: 0;
      }
      #${PANEL_ID} .vce-outline-chips { display: flex; align-items: center; gap: 6px; }
      #${PANEL_ID} .vce-outline-chip {
        height: 24px; padding: 0 10px; border-radius: 999px;
        border: 1px solid var(--bgm-border, rgba(128,128,128,0.26));
        background: var(--bgm-card-bg, rgba(255,255,255,0.06));
        color: var(--bgm-subtext, #a1a1aa);
        font-size: calc(var(--ui-font-size) - 2px); font-weight: 600;
        cursor: pointer; transition: all 0.15s; font-family: inherit;
      }
      #${PANEL_ID} .vce-outline-chip.active {
        border-color: var(--bgm-accent, #5c8cff);
        background: var(--stbc-accent-soft, rgba(92,140,255,0.18));
        color: var(--bgm-accent, #5c8cff);
      }
      #${PANEL_ID} #vce-outline-list {
        flex: 1; overflow-y: auto; padding: 8px 10px 18px;
        -webkit-overflow-scrolling: touch; overscroll-behavior: contain;
      }
      #${PANEL_ID} .vce-outline-empty {
        padding: 28px 12px; text-align: center;
        color: var(--bgm-subtext, #8a8a8e); font-size: var(--ui-font-size);
      }
      #${PANEL_ID} .vce-outline-item {
        display: flex; align-items: center; gap: 7px;
        padding: 7px 9px; margin-bottom: 4px; border-radius: 8px;
        border: 1px solid transparent; cursor: pointer;
        transition: background 0.15s, border-color 0.15s;
      }
      #${PANEL_ID} .vce-outline-item:hover {
        background: var(--stbc-hover-bg, rgba(128,128,128,0.1));
      }
      #${PANEL_ID} .vce-outline-item.is-section {
        background: var(--bgm-card-bg, rgba(128,128,128,0.12));
        border-color: var(--bgm-border, rgba(128,128,128,0.22));
        margin-top: 8px; font-weight: 700;
      }
      #${PANEL_ID} .vce-outline-item.is-section:first-child { margin-top: 0; }
      #${PANEL_ID} .vce-outline-item.is-nested { padding-left: 22px; }
      #${PANEL_ID} .vce-outline-item.is-current {
        background: var(--stbc-accent-soft, rgba(92,140,255,0.14));
        border-color: var(--bgm-accent, rgba(92,140,255,0.45));
      }
      #${PANEL_ID} .vce-outline-ln {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: calc(var(--ui-font-size) - 2.5px);
        color: var(--bgm-subtext, #8a8a8e); flex-shrink: 0; min-width: 40px;
      }
      #${PANEL_ID} .vce-outline-section-tag {
        font-size: 10.5px; font-weight: 700; padding: 1px 6px; border-radius: 4px;
        background: var(--stbc-accent-soft, rgba(92,140,255,0.18));
        color: var(--bgm-accent, #5c8cff); flex-shrink: 0;
      }
      #${PANEL_ID} .vce-outline-at-tag {
        font-family: ui-monospace, monospace; font-size: 11px; font-weight: 700;
        padding: 0 5px; border-radius: 4px;
        background: rgba(245, 158, 11, 0.16); color: #f59e0b; flex-shrink: 0;
      }
      #${PANEL_ID} .vce-outline-title {
        flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        font-size: calc(var(--ui-font-size) - 0.5px); color: var(--bgm-text, #ececec);
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      }
      #${PANEL_ID} .vce-outline-item.is-section .vce-outline-title { font-family: inherit; }
      #${PANEL_ID} .vce-outline-edit-btn {
        height: 22px; padding: 0 7px; border-radius: 5px; flex-shrink: 0;
        border: 1px solid var(--bgm-border, rgba(128,128,128,0.3));
        background: var(--bgm-panel-solid, rgba(0,0,0,0.2));
        color: var(--bgm-accent, #5c8cff);
        font-size: calc(var(--ui-font-size) - 2.5px); font-weight: 600;
        cursor: pointer; font-family: inherit;
      }
      #${PANEL_ID} .vce-outline-edit-btn:hover {
        border-color: var(--bgm-accent, #5c8cff);
        background: var(--stbc-accent-soft, rgba(92,140,255,0.16));
      }

      /* ==================== 单块抽离专注编辑卡片 ==================== */
      #${PANEL_ID} #vce-block-editor-modal {
        position: absolute; inset: 0; z-index: 30;
        background: var(--bgm-panel-solid, #1e1e20);
        display: none; flex-direction: column; overflow: hidden;
      }
      #${PANEL_ID} #vce-block-editor-modal.open { display: flex; animation: fadeIn 0.16s ease-out; }
      #${PANEL_ID} .vce-block-editor-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 8px 12px; border-bottom: 1px solid var(--bgm-border, rgba(128,128,128,0.22));
        background: var(--bgm-card-bg, rgba(128,128,128,0.08)); flex-shrink: 0;
      }
      #${PANEL_ID} .vce-block-editor-meta { min-width: 0; flex: 1; }
      #${PANEL_ID} .vce-block-editor-title {
        font-weight: 700; font-size: var(--ui-font-size); color: var(--bgm-text, #ececec);
        overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      }
      #${PANEL_ID} .vce-block-editor-range {
        font-size: calc(var(--ui-font-size) - 2.5px); color: var(--bgm-subtext, #8a8a8e);
        margin-top: 2px;
      }
      #${PANEL_ID} .vce-block-editor-top-btns { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
      #${PANEL_ID} #vce-block-editor-textarea {
        flex: 1; width: 100%; border: none !important;
        border-bottom: 1px solid var(--bgm-border, rgba(128,128,128,0.2)) !important;
        border-radius: 0 !important; outline: none !important; box-shadow: none !important;
        resize: none; padding: 12px 14px !important;
        background: var(--stbc-code-bg, #18181b) !important;
        color: var(--bgm-text, #ececec) !important;
        caret-color: var(--bgm-accent, #5c8cff) !important;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Maple Mono NF CN", monospace !important;
        font-size: var(--code-font-size, 14px) !important;
        line-height: 1.58 !important;
        white-space: pre-wrap; word-break: break-all;
        overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior: contain;
      }
      #${PANEL_ID} .vce-block-sym-strip {
        display: flex; align-items: center; gap: 6px; padding: 6px 10px;
        overflow-x: auto; -webkit-overflow-scrolling: touch; scrollbar-width: none;
        background: var(--bgm-subtle-bg, rgba(0,0,0,0.06)); flex-shrink: 0;
      }
      #${PANEL_ID} .vce-block-sym-strip::-webkit-scrollbar { display: none; }
      #${PANEL_ID} .vce-block-sym-btn {
        height: 26px; padding: 0 9px; border-radius: 6px; flex-shrink: 0;
        border: 1px solid var(--bgm-border, rgba(128,128,128,0.26));
        background: var(--bgm-card-bg, rgba(255,255,255,0.08));
        color: var(--bgm-text, #ececec);
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: var(--sym-size, 12px); font-weight: 600; cursor: pointer;
      }
      #${PANEL_ID} .vce-block-sym-btn:active,
      #${PANEL_ID} .vce-block-sym-btn:hover {
        border-color: var(--bgm-accent, #5c8cff);
        color: var(--bgm-accent, #5c8cff);
      }
      #${PANEL_ID} .vce-block-editor-foot {
        display: flex; justify-content: flex-end; align-items: center; gap: 8px;
        padding: 8px 12px; border-top: 1px solid var(--bgm-border, rgba(128,128,128,0.2));
        background: var(--bgm-panel-solid, #1e1e20); flex-shrink: 0;
      }

      /* 浅色美化下自动切换为清晰高对比浅色代码语法配色 */
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker { color: #24292f !important; }
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker .cm-keyword { color: #9a3412 !important; }
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker .cm-operator { color: #475569 !important; }
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker .cm-variable-2,
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker .cm-variable-3 { color: #0f766e !important; }
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker .cm-builtin { color: #1d4ed8 !important; }
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker .cm-atom { color: #7c3aed !important; }
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker .cm-number { color: #c2410c !important; }
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker .cm-def { color: #2563eb !important; }
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker .cm-string,
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker .cm-string-2 { color: #15803d !important; }
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker .cm-tag { color: #be123c !important; }
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker .cm-qualifier { color: #6d28d9 !important; }
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker .cm-property { color: #0369a1 !important; }
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker .cm-attribute { color: #b45309 !important; }
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker .cm-meta { color: #64748b !important; }
      html[data-stbc-theme="light"] #${PANEL_ID} .cm-s-material-darker .cm-comment { color: #64748b !important; opacity: 0.9; }

      #${PANEL_ID} .resize-handle { position: absolute; background: transparent; z-index: 10005; }
      #${PANEL_ID} .resize-handle.right { right: 0; top: 0; bottom: 12px; width: 4px; cursor: ew-resize; }
      #${PANEL_ID} .resize-handle.bottom { bottom: 0; left: 0; right: 12px; height: 4px; cursor: ns-resize; }
      #${PANEL_ID} .resize-handle.corner { right: 0; bottom: 0; width: 14px; height: 14px; cursor: nwse-resize; }

      #${CLOSE_BUTTON_ID}, #${MINIMIZE_BUTTON_ID}, #${SIDEBAR_TOGGLE_BTN_ID}, #${TOOLBAR_COLLAPSE_BTN_ID} {
        background: var(--bgm-card-bg, rgba(255,255,255,0.08));
        border: 1px solid var(--bgm-border, rgba(128,128,128,0.25));
        cursor: pointer; width: 28px; height: 28px; border-radius: 50%;
        display: flex; align-items: center; justify-content: center; transition: all 0.2s; flex-shrink: 0;
      }
      #${CLOSE_BUTTON_ID} i, #${MINIMIZE_BUTTON_ID} i, #${SIDEBAR_TOGGLE_BTN_ID} i, #${TOOLBAR_COLLAPSE_BTN_ID} i {
        color: var(--bgm-text, #ececec) !important; transition: color 0.2s !important; font-size: calc(var(--icon-size) - 1px) !important;
      }
      #${CLOSE_BUTTON_ID}:hover { background: #e57373; border-color: #e57373; }
      #${CLOSE_BUTTON_ID}:hover i { color: #ffffff !important; }
      #${MINIMIZE_BUTTON_ID}:hover, #${SIDEBAR_TOGGLE_BTN_ID}:hover, #${TOOLBAR_COLLAPSE_BTN_ID}:hover {
        border-color: var(--bgm-accent, #5c8cff);
      }
      #${MINIMIZE_BUTTON_ID}:hover i, #${SIDEBAR_TOGGLE_BTN_ID}:hover i, #${TOOLBAR_COLLAPSE_BTN_ID}:hover i {
        color: var(--bgm-accent, #5c8cff) !important;
      }

      .vce-bars-icon { position: relative; width: 14px; height: 2px; background: var(--bgm-text, #8a8a8e); border-radius: 1px; transition: background 0.2s; flex-shrink: 0; }
      .vce-bars-icon::before, .vce-bars-icon::after { content: ''; position: absolute; left: 0; width: 14px; height: 2px; background: var(--bgm-text, #8a8a8e); border-radius: 1px; transition: background 0.2s; }
      .vce-bars-icon::before { top: -4.5px; }
      .vce-bars-icon::after { top: 4.5px; }
      #${SIDEBAR_TOGGLE_BTN_ID}:hover .vce-bars-icon,
      #${SIDEBAR_TOGGLE_BTN_ID}:hover .vce-bars-icon::before,
      #${SIDEBAR_TOGGLE_BTN_ID}:hover .vce-bars-icon::after { background: var(--bgm-accent, #5c8cff); }

      #code-search-bar-container {
        display: none; padding: 6px 14px 10px;
        background: var(--bgm-subtle-bg, rgba(0,0,0,0.05));
        border-bottom: 1px solid var(--bgm-border, rgba(128,128,128,0.18));
        animation: fadeIn 0.2s;
      }

      body input.vce-color-input {
        background: transparent !important; border: none !important;
        color: var(--bgm-text, #a1a1aa) !important; font-size: calc(var(--ui-font-size) - 2px) !important;
        outline: none !important; box-shadow: none !important; border-radius: 0 !important;
        width: auto; min-width: 0; padding: 0 !important; line-height: 1.8 !important; font-family: monospace !important;
      }

      .CodeMirror-hints {
          background: var(--bgm-panel-solid, #252528) !important;
          border: 1px solid var(--bgm-border, #333336) !important; border-radius: 10px !important;
          box-shadow: 0 12px 30px rgba(0,0,0,0.32) !important; padding: 0 !important; z-index: 20000 !important;
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace !important;
          min-width: 240px !important; max-height: 240px !important; overflow-y: auto !important; overflow-x: hidden !important;
          overscroll-behavior: contain !important; -webkit-overflow-scrolling: touch !important;
      }
      .CodeMirror-hints::-webkit-scrollbar { width: 8px; height: 8px; }
      .CodeMirror-hints::-webkit-scrollbar-track { background: transparent; border-radius: 4px; }
      .CodeMirror-hints::-webkit-scrollbar-thumb { background: var(--stbc-scrollbar-thumb, rgba(128,128,128,0.3)); border-radius: 4px; }

      .CodeMirror-hint {
          color: var(--bgm-text, #a1a1aa) !important; border-radius: 0 !important; padding: 9px 11px !important;
          font-size: calc(var(--ui-font-size) - 1px) !important;
          margin: 0 !important; white-space: pre-wrap !important; word-break: break-all !important;
          border-bottom: 1px solid var(--bgm-border, #2d2d30) !important; transition: background 0.15s !important;
      }
      .CodeMirror-hint:last-child { border-bottom: none !important; }
      .CodeMirror-hint-active { background: var(--bgm-accent, #5c8cff) !important; color: var(--bgm-accent-fg, #ffffff) !important; }
      .CodeMirror-hint:hover { background: var(--stbc-hover-bg, rgba(128,128,128,0.15)) !important; cursor: pointer; }

      @media (max-width: 768px) {
          .CodeMirror-hints { font-size: var(--ui-font-size) !important; line-height: 1.5 !important; width: 64vw !important; }
          .CodeMirror-hint { padding: 9px 10px !important; }
      }

      /* ==================== 手机端紧凑大视野布局 & 软键盘专注态 ==================== */
      #${PANEL_ID}.vce-mobile-compact {
        min-width: 290px;
        max-width: 98vw;
        max-height: 96vh;
        border-radius: 13px;
      }
      #${PANEL_ID}.vce-mobile-compact .panel-top-row {
        padding: 6px 10px;
      }
      #${PANEL_ID}.vce-mobile-compact .panel-buttons {
        gap: 4px;
      }
      #${PANEL_ID}.vce-mobile-compact #${CLOSE_BUTTON_ID},
      #${PANEL_ID}.vce-mobile-compact #${MINIMIZE_BUTTON_ID},
      #${PANEL_ID}.vce-mobile-compact #${SIDEBAR_TOGGLE_BTN_ID},
      #${PANEL_ID}.vce-mobile-compact #${TOOLBAR_COLLAPSE_BTN_ID} {
        width: 25px; height: 25px;
      }
      #${PANEL_ID}.vce-mobile-compact .stbc-toolbox-nav-wrap {
        padding: 4px 8px !important;
        gap: 4px !important;
      }
      #${PANEL_ID}.vce-mobile-compact .stbc-toolbox-tab {
        height: 25px !important;
        padding: 0 7px !important;
        font-size: 11.5px !important;
      }
      #${PANEL_ID}.vce-mobile-compact .vce-toolbar,
      #${PANEL_ID}.vce-mobile-compact .code-tools-row {
        height: 36px;
        padding: 0 8px;
        gap: 4.5px;
      }
      #${PANEL_ID}.vce-mobile-compact .code-tools-row {
        overflow-x: auto;
        overflow-y: hidden;
        scrollbar-width: none;
        -webkit-overflow-scrolling: touch;
      }
      #${PANEL_ID}.vce-mobile-compact .code-tools-row::-webkit-scrollbar { display: none; }
      #${PANEL_ID}.vce-mobile-compact .code-tools-btn,
      #${PANEL_ID}.vce-mobile-compact .vce-btn {
        width: 27px; height: 27px; flex-shrink: 0;
      }
      #${PANEL_ID}.vce-mobile-compact #code-search-bar-container {
        padding: 5px 8px 7px;
      }
      #${PANEL_ID}.vce-mobile-compact input.vce-search-input {
        height: 27px !important;
        padding: 0 11px !important;
      }
      #${PANEL_ID}.vce-mobile-compact #vce-context-bar {
        padding: 3px 8px;
        min-height: 26px;
        gap: 5px;
      }
      #${PANEL_ID}.vce-mobile-compact .vce-ctx-btn {
        height: 21px;
        padding: 0 6px;
      }
      #${PANEL_ID}.vce-mobile-compact .CodeMirror-linenumber {
        padding: 0 4px 0 2px !important;
        min-width: 20px !important;
        font-size: 10.5px !important;
      }
      #${PANEL_ID}.vce-mobile-compact .CodeMirror pre.CodeMirror-line,
      #${PANEL_ID}.vce-mobile-compact .CodeMirror pre.CodeMirror-line-like {
        line-height: 1.5 !important;
        padding-left: 12px !important;
        text-indent: -9px !important;
      }
      #${PANEL_ID}.vce-mobile-compact .vce-symbols-bar {
        gap: 5px; padding: 5px 8px;
      }
      #${PANEL_ID}.vce-mobile-compact .sym-btn {
        padding: 2px 7px;
      }
      #${PANEL_ID}.vce-mobile-compact .vce-scroll-area {
        padding: 9px 10px;
      }
      #${PANEL_ID}.vce-keyboard-open .stbc-toolbox-nav-wrap {
        display: none !important;
      }

      #quick-css-floating-ball {
        position: fixed; top: calc(50vh - 24px); left: calc(50vw - 24px); width: 48px; height: 48px;
        background-color: var(--bgm-panel-solid, #1e1e20);
        border: 1.5px solid var(--bgm-accent, #5c8cff);
        border-radius: 50%; display: flex; align-items: center; justify-content: center;
        cursor: pointer; z-index: 9998; box-shadow: 0 8px 22px rgba(0,0,0,0.32);
        user-select: none; touch-action: none; transition: transform 0.1s;
      }
      #quick-css-floating-ball i { color: var(--bgm-accent, #ececec) !important; font-size: calc(var(--icon-size) + 4px) !important; }
      #quick-css-floating-ball:active { transform: scale(0.95); }
      #quick-css-floating-ball.hidden { display: none; }

      @keyframes fadeIn { from { opacity: 0; transform: translateY(-5px); } to { opacity: 1; transform: translateY(0); } }
      @keyframes vce-flash { 0% { background: var(--stbc-accent-soft, rgba(92,140,255,0.25)); } 100% { background: var(--bgm-card-bg, #252528); } }
      @keyframes cm-flash { 0% { background-color: var(--stbc-accent-soft-strong, rgba(92, 140, 255, 0.35)); } 100% { background-color: transparent; } }
    </style>
    `;

    if ($) {
        $(stDoc.head).append(styles);
    }
    return true;
}
