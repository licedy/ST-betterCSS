import { getStDoc } from '../shared/env.js';
import {
    CTM_MODAL_BODY_ID,
    CTM_MODAL_DIALOG_ID,
    CTM_MODAL_OVERLAY_ID,
    CTM_STYLE_ID,
} from './constants.js';

export function getCtmStylesText() {
    return `
#ctm-toolbar { display: flex; flex-wrap: wrap; gap: 4px; margin: 8px 0; justify-content: flex-end; align-items: center; }
#ctm-toolbar .menu_button { margin: 0 !important; flex: 0 0 auto; min-width: 0; padding: 6px 7px !important; font-size: .8em !important; display: flex; align-items: center; justify-content: center; height: auto; line-height: 1.2; }
#ctm-toolbar.ctm-batch-active { justify-content: flex-start; }
#ctm-toolbar .ctm-batch-count { margin-right: auto; align-self: center; font-size: .8em; opacity: .7; white-space: nowrap; }
#ctm-list { display: flex; flex-direction: column; margin-top: 2px; }
.ctm-item { min-height: 28px; padding: 2px 6px; border: none; margin-bottom: 4px; border-radius: 8px; background: var(--black10a, rgba(0,0,0,.04)); transition: background .15s; }
.ctm-item:hover { background: var(--black20a, rgba(0,0,0,.09)); }
.ctm-item, .ctm-group-header { gap: 3px !important; }
.ctm-inactive .ctm-item-name { opacity: .5; filter: grayscale(100%); }
.ctm-baked-in .ctm-item-name { text-decoration: line-through; text-decoration-color: var(--SmartThemeQuoteColor, #e0a030); text-decoration-thickness: 2px; opacity: .75; }
.ctm-baked-tag, .ctm-dormant-tag { display: inline-flex; align-items: center; font-size: .7em; flex-shrink: 0; padding: 1px 6px; border-radius: 8px; white-space: nowrap; background: var(--black20a, rgba(0,0,0,.12)); line-height: 1.2; }
.ctm-baked-tag { opacity: .75; }
.ctm-dormant-tag { opacity: .9; color: var(--SmartThemeQuoteColor, #e0a030); }
.ctm-item-name { font-size: .86em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; cursor: default; transition: opacity .15s; }
.ctm-drag-handle { cursor: grab; opacity: .35; margin-right: 6px; padding: 4px; touch-action: none; }
.ctm-drag-handle:hover { opacity: 1; }
.ctm-dragover { border-top: 2px solid var(--SmartThemeMenuHoverColor, #888) !important; }
.ctm-dragover-bottom { border-bottom: 2px solid var(--SmartThemeMenuHoverColor, #888) !important; }
.ctm-group-header.ctm-dragover { background: var(--SmartThemeMenuHoverColor, rgba(255,255,255,0.2)) !important; border-top: none !important; }
.ctm-group-header.ctm-dragover-top { border-top: 2px solid var(--SmartThemeQuoteColor, #e0a030) !important; }
.ctm-group-header.ctm-dragover-bottom { border-bottom: 2px solid var(--SmartThemeQuoteColor, #e0a030) !important; }
.ctm-dragging { opacity: .4 !important; }
.ctm-group { margin-top: 2px; }
.ctm-group-header { background: var(--black20a, rgba(0,0,0,.1)); border: 1px solid var(--SmartThemeBorderColor, rgba(255,255,255,.25)); border-radius: 8px; padding: 4px 6px; min-height: 28px; margin-bottom: 3px; font-size: .9em; font-weight: 600; letter-spacing: .01em; transition: background .15s, box-shadow .15s; }
.ctm-group-header:hover { box-shadow: 0 1px 4px rgba(0,0,0,.12); }
.ctm-group-header.ctm-dragging { opacity: .4; }
.ctm-group-name { cursor: inherit; }
.ctm-group-count { font-size: .90em; opacity: .55; flex-shrink: 0; white-space: nowrap; padding: 1px 6px; border-radius: 10px; background: var(--black20a, rgba(0,0,0,.12)); }
.ctm-group-items { padding-left: 4px; }
#ctm-edit-panel { gap: 6px; margin-top: 6px; }
#ctm-edit-panel .text_pole { margin: 0; }
#ctm-edit-css { resize: vertical; }
.ctm-empty { font-size: .85em; text-align: center; padding: 12px 0; opacity: .55; }
.ctm-clear-btn:hover { color: var(--SmartThemeDangerColor, #e74c3c) !important; }
.ctm-bind-list { display: flex; flex-direction: column; gap: 4px; max-height: 200px; overflow-y: auto; padding: 4px 0; }
.ctm-bind-list label { display: flex; align-items: center; gap: 6px; font-size: .85em; cursor: pointer; }
.ctm-bind-section-header { display: flex; align-items: center; gap: 6px; font-size: .8em; font-weight: 600; opacity: .7; cursor: pointer; padding: 5px 2px; user-select: none; }
.ctm-bind-section-header:hover { opacity: 1; }
.ctm-bind-section-body { display: flex; flex-direction: column; gap: 4px; padding-left: 8px; }
.ctm-action-btn { font-size: .9em !important; padding: 5px !important; min-width: 0 !important; min-height: 0 !important; width: auto !important; height: auto !important; display: inline-flex !important; align-items: center; justify-content: center; margin: 0 !important; background: transparent !important; border: none !important; box-shadow: none !important; border-radius: 5px !important; opacity: .65; transition: opacity .15s, background .15s; cursor: pointer; }
.ctm-action-btn:hover { opacity: 1 !important; background: var(--black20a, rgba(0,0,0,.15)) !important; }
.ctm-action-toggle { font-size: 1.3em !important; }
.ctm-baked { color: var(--SmartThemeQuoteColor, #e0a030) !important; }
.ctm-more-hidden { display: none !important; }
.ctm-modal-desc { margin: 0; font-size: .82em; opacity: .7; line-height: 1.4; }
.ctm-modal-fullbtn { width: 100%; box-sizing: border-box; text-align: center; white-space: normal; height: auto; line-height: 1.3; padding: 8px; margin: 0; }
.ctm-chips { display: flex; flex-wrap: wrap; gap: 6px; max-height: 130px; overflow-y: auto; }
.ctm-chip { display: inline-flex; align-items: center; gap: 5px; background: transparent; color: var(--SmartThemeDefaultColor, #eee); padding: 5px 12px; border-radius: 16px; font-size: .85em; cursor: pointer; border: 1px solid var(--SmartThemeBorderColor, rgba(255,255,255,.25)); transition: background .15s, border-color .15s; }
.ctm-chip i { opacity: .55; font-size: .9em; }
.ctm-chip.ctm-chip-active { background: var(--SmartThemeQuoteColor, #e0a030); color: #000; border-color: var(--SmartThemeQuoteColor, #e0a030); }
.ctm-search-clear:hover { opacity: 1 !important; color: var(--SmartThemeDangerColor, #e74c3c); }
.ctm-css-snippet { font-size: .72em; font-family: monospace; opacity: .85; padding: 2px 8px 5px 22px; margin: -1px 0 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; border-bottom: 1px solid var(--black10a, rgba(0,0,0,.08)); color: var(--SmartThemeEmColor, #aaa); }
.ctm-hl { background: var(--SmartThemeQuoteColor, #e0a030); color: #000; border-radius: 2px; padding: 0 1px; }
.ctm-ungroup-zone { display: none; align-items: center; justify-content: center; gap: 6px; font-size: .8em; opacity: .75; padding: 8px; margin-bottom: 4px; border: 1px dashed var(--SmartThemeBorderColor, rgba(255,255,255,.35)); border-radius: 8px; }
#ctm-list.ctm-dragging-item .ctm-ungroup-zone { display: flex; }
.ctm-ungroup-zone.ctm-dragover { background: var(--black20a, rgba(0,0,0,.15)) !important; border: 1px dashed var(--SmartThemeQuoteColor, #e0a030) !important; opacity: 1; }
.ctm-bind-badge { display: inline-flex !important; align-items: center; gap: 2px; }
.ctm-bind-num { font-size: .7em; font-weight: 600; }

/* 美化工具箱悬浮窗模式（统一在插件窗口内管理，跟随 --bgm-* 配色，无高耗毛玻璃） */
#${CTM_MODAL_OVERLAY_ID} {
  position: fixed !important;
  inset: 0 !important;
  z-index: 2147482900 !important;
  background: transparent !important;
  pointer-events: none !important;
  display: none;
}
#${CTM_MODAL_OVERLAY_ID}.ctm-modal-open {
  display: block !important;
}
#${CTM_MODAL_OVERLAY_ID}.ctm-modal-open.ctm-minimized #${CTM_MODAL_DIALOG_ID} {
  display: none !important;
}
#${CTM_MODAL_OVERLAY_ID}.ctm-modal-open.ctm-minimized .stbc-minimized-pill {
  display: inline-flex !important;
}
#${CTM_MODAL_DIALOG_ID} {
  position: fixed !important;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 460px !important;
  max-width: 94vw !important;
  max-height: 84vh !important;
  display: flex !important;
  flex-direction: column !important;
  background: var(--bgm-panel-solid, var(--bgm-panel-bg, #22252b)) !important;
  color: var(--bgm-text, #eef0f4) !important;
  border: 1px solid var(--bgm-border, rgba(160, 160, 170, 0.28)) !important;
  border-radius: 16px !important;
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.34) !important;
  overflow: hidden !important;
  pointer-events: auto !important;
  box-sizing: border-box !important;
  contain: layout style !important;
  font-family: inherit;
}
#${CTM_MODAL_DIALOG_ID} .ctm-modal-header {
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  gap: 8px !important;
  padding: 10px 12px !important;
  background: transparent !important;
  border-bottom: 1px solid var(--bgm-border, rgba(160,160,170,0.28)) !important;
  cursor: grab !important;
  user-select: none !important;
  touch-action: none !important;
  flex-shrink: 0 !important;
}
#${CTM_MODAL_DIALOG_ID} .ctm-modal-header:active {
  cursor: grabbing !important;
}
#${CTM_MODAL_DIALOG_ID} .ctm-modal-title-wrap {
  display: flex !important;
  align-items: center !important;
  gap: 7px !important;
  min-width: 0 !important;
  flex: 1 !important;
}
#${CTM_MODAL_DIALOG_ID} .ctm-modal-title {
  font-size: 14.5px !important;
  font-weight: 700 !important;
  color: var(--bgm-text, inherit) !important;
  white-space: nowrap !important;
  display: inline-flex !important;
  align-items: center !important;
  gap: 6px !important;
}
#${CTM_MODAL_DIALOG_ID} .ctm-modal-title i {
  color: var(--bgm-accent, #667eea) !important;
}
#${CTM_MODAL_DIALOG_ID} .ctm-modal-status-pill {
  font-size: 11px !important;
  color: var(--bgm-subtext, inherit) !important;
  background: var(--bgm-card-bg, rgba(255,255,255,0.06)) !important;
  border: 1px solid var(--bgm-border, rgba(160,160,170,0.28)) !important;
  padding: 2px 7px !important;
  border-radius: 99px !important;
  white-space: nowrap !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
  max-width: 155px !important;
}
#${CTM_MODAL_DIALOG_ID} .ctm-modal-header-actions {
  display: flex !important;
  align-items: center !important;
  gap: 6px !important;
  flex-shrink: 0 !important;
}
#${CTM_MODAL_DIALOG_ID} .ctm-modal-minimize,
#${CTM_MODAL_DIALOG_ID} .ctm-modal-close {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  width: 28px !important;
  height: 28px !important;
  border-radius: 50% !important;
  border: 1px solid var(--bgm-border, rgba(160,160,170,0.28)) !important;
  background: var(--bgm-card-bg, transparent) !important;
  color: var(--bgm-text, inherit) !important;
  cursor: pointer !important;
  font-size: 13px !important;
  padding: 0 !important;
  margin: 0 !important;
  flex-shrink: 0 !important;
  transition: background 0.15s, border-color 0.15s, color 0.15s !important;
}
#${CTM_MODAL_DIALOG_ID} .ctm-modal-minimize:hover {
  border-color: var(--bgm-accent, #667eea) !important;
  color: var(--bgm-accent, #667eea) !important;
}
#${CTM_MODAL_DIALOG_ID} .ctm-modal-close:hover {
  background: #e57373 !important;
  border-color: #e57373 !important;
  color: #ffffff !important;
}
#${CTM_MODAL_BODY_ID} {
  padding: 8px 11px 12px !important;
  overflow-y: auto !important;
  flex: 1 !important;
  min-height: 220px !important;
  -webkit-overflow-scrolling: touch !important;
}
#${CTM_MODAL_BODY_ID} .ctm-item {
  background: var(--bgm-card-bg, rgba(255,255,255,0.06)) !important;
  border: 1px solid var(--bgm-border, rgba(160,160,170,0.22)) !important;
  color: var(--bgm-text, inherit) !important;
}
#${CTM_MODAL_BODY_ID} .ctm-item:hover {
  border-color: var(--bgm-accent, #667eea) !important;
}
#${CTM_MODAL_BODY_ID} .ctm-group-header {
  background: var(--bgm-subtle-bg, rgba(128,128,128,0.12)) !important;
  border-color: var(--bgm-border, rgba(160,160,170,0.28)) !important;
  color: var(--bgm-text, inherit) !important;
}
#${CTM_MODAL_BODY_ID} .text_pole {
  background: var(--bgm-input-bg, rgba(0,0,0,0.25)) !important;
  color: var(--bgm-text, inherit) !important;
  border: 1px solid var(--bgm-border, rgba(160,160,170,0.28)) !important;
}
#${CTM_MODAL_BODY_ID} .ctm-action-btn {
  color: var(--bgm-text, inherit) !important;
}
#${CTM_MODAL_BODY_ID} #ctm-toolbar .menu_button {
  background: var(--bgm-card-bg, rgba(255,255,255,0.06)) !important;
  color: var(--bgm-text, inherit) !important;
  border: 1px solid var(--bgm-border, rgba(160,160,170,0.28)) !important;
}
#${CTM_MODAL_BODY_ID} #ctm-toolbar .menu_button:hover {
  border-color: var(--bgm-accent, #667eea) !important;
}
`;
}

export function injectCtmStyles() {
    const stDoc = getStDoc();
    if (!stDoc) return;
    let styleEl = stDoc.getElementById(CTM_STYLE_ID);
    if (!styleEl) {
        styleEl = stDoc.createElement('style');
        styleEl.id = CTM_STYLE_ID;
        (stDoc.head || stDoc.documentElement).appendChild(styleEl);
    }
    const css = getCtmStylesText();
    if (styleEl.textContent !== css) {
        styleEl.textContent = css;
    }
}
