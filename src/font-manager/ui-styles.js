import { getStDoc } from '../shared/env.js';
import { FM_DIALOG_ID, FM_MODAL_ID, FM_STYLE_ID } from './constants.js';

export function getFontManagerUiStyles() {
    return `
#${FM_MODAL_ID} {
  --fm-bg: var(--bgm-panel-bg, #22252b);
  --fm-surface: var(--bgm-subtle-bg, rgba(128, 128, 128, 0.1));
  --fm-card: var(--bgm-card-bg, rgba(40, 44, 52, 0.92));
  --fm-text: var(--bgm-text, #eef0f4);
  --fm-text-sub: var(--bgm-subtext, #9fa6b2);
  --fm-border: var(--bgm-border, rgba(160, 160, 170, 0.28));
  --fm-accent: var(--bgm-accent, #667eea);
  --fm-accent-fg: var(--bgm-accent-fg, #ffffff);
  --fm-accent-soft: var(--stbc-accent-soft, rgba(102, 126, 234, 0.18));
  --fm-danger: #d9534f;
  --fm-danger-soft: rgba(217, 83, 79, 0.14);
  --fm-input-bg: var(--bgm-input-bg, rgba(0, 0, 0, 0.25));
  --fm-shadow: 0 12px 34px rgba(0, 0, 0, 0.34);

  position: fixed !important;
  inset: 0 !important;
  z-index: 2147483000 !important;
  background: transparent !important;
  pointer-events: none !important;
  display: none;
  font-family: inherit;
  font-size: 13px !important;
  line-height: 1.4 !important;
  color: var(--fm-text) !important;
}
html[data-stbc-ui-mode="day"] #${FM_MODAL_ID} {
  --fm-danger: #B85450;
  --fm-danger-soft: rgba(184, 84, 80, 0.12);
  --fm-shadow: 0 12px 38px rgba(38, 43, 39, 0.22);
}
html[data-stbc-ui-mode="night"] #${FM_MODAL_ID} {
  --fm-danger: #D97A76;
  --fm-danger-soft: rgba(217, 122, 118, 0.15);
  --fm-shadow: 0 14px 40px rgba(0, 0, 0, 0.48);
}
#${FM_MODAL_ID}.fm-open {
  display: block !important;
}
#${FM_MODAL_ID}.fm-open.fm-minimized #${FM_DIALOG_ID} {
  display: none !important;
}
#${FM_MODAL_ID}.fm-open.fm-minimized .stbc-minimized-pill {
  display: inline-flex !important;
}
#${FM_DIALOG_ID} {
  position: fixed !important;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 460px !important;
  max-width: 94vw !important;
  max-height: 84vh !important;
  display: flex !important;
  flex-direction: column !important;
  background: var(--bgm-panel-solid, var(--fm-bg)) !important;
  border: 1px solid var(--fm-border) !important;
  border-radius: 16px !important;
  box-shadow: var(--fm-shadow) !important;
  overflow: hidden !important;
  pointer-events: auto !important;
  color: var(--fm-text) !important;
  box-sizing: border-box !important;
  contain: layout style !important;
  font-family: inherit;
}
#${FM_DIALOG_ID} *, #${FM_DIALOG_ID} *::before, #${FM_DIALOG_ID} *::after {
  box-sizing: border-box !important;
}
#${FM_DIALOG_ID} .fm-header {
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  gap: 8px !important;
  padding: 10px 12px !important;
  background: transparent !important;
  border-bottom: 1px solid var(--fm-border) !important;
  cursor: grab !important;
  user-select: none !important;
  touch-action: none !important;
  flex-shrink: 0 !important;
}
#${FM_DIALOG_ID} .fm-header:active {
  cursor: grabbing !important;
}
#${FM_DIALOG_ID} .fm-header-left {
  display: flex !important;
  align-items: center !important;
  gap: 7px !important;
  min-width: 0 !important;
  flex: 1 !important;
}
#${FM_DIALOG_ID} .fm-title {
  margin: 0 !important;
  font-size: 14.5px !important;
  font-weight: 700 !important;
  color: var(--fm-text) !important;
  white-space: nowrap !important;
  display: inline-flex !important;
  align-items: center !important;
  gap: 6px !important;
}
#${FM_DIALOG_ID} .fm-title i {
  color: var(--fm-accent) !important;
}
#${FM_DIALOG_ID} .fm-status-pill {
  font-size: 11px !important;
  color: var(--fm-text-sub) !important;
  background: var(--fm-card) !important;
  border: 1px solid var(--fm-border) !important;
  padding: 2px 7px !important;
  border-radius: 99px !important;
  white-space: nowrap !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
  max-width: 155px !important;
}
#${FM_DIALOG_ID} .fm-header-actions {
  display: flex !important;
  align-items: center !important;
  gap: 6px !important;
  flex-shrink: 0 !important;
}
#${FM_DIALOG_ID} .fm-minimize-btn,
#${FM_DIALOG_ID} .fm-close-btn {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  width: 28px !important;
  height: 28px !important;
  padding: 0 !important;
  margin: 0 !important;
  border-radius: 50% !important;
  border: 1px solid var(--fm-border) !important;
  background: var(--fm-card) !important;
  color: var(--fm-text) !important;
  font-size: 13px !important;
  cursor: pointer !important;
  flex-shrink: 0 !important;
  transition: background 0.15s, border-color 0.15s, color 0.15s !important;
}
#${FM_DIALOG_ID} .fm-minimize-btn:hover {
  border-color: var(--fm-accent) !important;
  color: var(--fm-accent) !important;
}
#${FM_DIALOG_ID} .fm-close-btn:hover {
  background: #e57373 !important;
  border-color: #e57373 !important;
  color: #ffffff !important;
}
#${FM_DIALOG_ID} .fm-body {
  padding: 9px 11px !important;
  overflow-y: auto !important;
  flex: 1 !important;
  display: flex !important;
  flex-direction: column !important;
  gap: 9px !important;
  -webkit-overflow-scrolling: touch !important;
}
#${FM_DIALOG_ID} .fm-body::-webkit-scrollbar,
#${FM_DIALOG_ID} .fm-font-scroll::-webkit-scrollbar,
#${FM_DIALOG_ID} .fm-theme-grid::-webkit-scrollbar {
  width: 5px !important;
}
#${FM_DIALOG_ID} .fm-body::-webkit-scrollbar-thumb,
#${FM_DIALOG_ID} .fm-font-scroll::-webkit-scrollbar-thumb,
#${FM_DIALOG_ID} .fm-theme-grid::-webkit-scrollbar-thumb {
  background: var(--fm-border) !important;
  border-radius: 3px !important;
}
#${FM_DIALOG_ID} .fm-card {
  background: var(--fm-card) !important;
  border: 1px solid var(--fm-border) !important;
  border-radius: 9px !important;
  padding: 9px 10px !important;
  flex-shrink: 0 !important;
}
#${FM_DIALOG_ID} .fm-sec-bar {
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  gap: 6px !important;
  margin-bottom: 7px !important;
  flex-wrap: wrap !important;
}
#${FM_DIALOG_ID} .fm-sec-title {
  margin: 0 !important;
  font-size: 12.5px !important;
  font-weight: 700 !important;
  color: var(--fm-text) !important;
}
#${FM_DIALOG_ID} .fm-btn {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  gap: 3px !important;
  height: 26px !important;
  min-height: 26px !important;
  padding: 0 8px !important;
  margin: 0 !important;
  border-radius: 6px !important;
  border: 1px solid var(--fm-border) !important;
  background: var(--fm-surface) !important;
  color: var(--fm-text) !important;
  font-size: 11.5px !important;
  font-weight: 600 !important;
  line-height: 1 !important;
  cursor: pointer !important;
  white-space: nowrap !important;
  width: auto !important;
  flex-shrink: 0 !important;
  transition: opacity 0.12s, border-color 0.12s !important;
}
#${FM_DIALOG_ID} .fm-btn:hover {
  border-color: var(--fm-accent) !important;
}
#${FM_DIALOG_ID} .fm-btn-primary {
  background: var(--fm-accent) !important;
  color: var(--fm-accent-fg) !important;
  border-color: transparent !important;
}
#${FM_DIALOG_ID} .fm-btn-soft {
  background: var(--fm-accent-soft) !important;
  color: var(--fm-accent) !important;
  border-color: transparent !important;
}
#${FM_DIALOG_ID} .fm-btn-danger {
  background: var(--fm-danger-soft) !important;
  color: var(--fm-danger) !important;
  border-color: transparent !important;
}
#${FM_DIALOG_ID} .fm-mini-icon-btn {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  gap: 2px !important;
  height: 24px !important;
  min-width: 24px !important;
  padding: 0 5px !important;
  margin: 0 !important;
  border-radius: 5px !important;
  border: 1px solid var(--fm-border) !important;
  background: var(--fm-surface) !important;
  color: var(--fm-text-sub) !important;
  font-size: 11px !important;
  font-weight: 700 !important;
  cursor: pointer !important;
  flex-shrink: 0 !important;
}
#${FM_DIALOG_ID} .fm-mini-icon-btn:hover {
  border-color: var(--fm-accent) !important;
  color: var(--fm-accent) !important;
}
#${FM_DIALOG_ID} .fm-mini-icon-btn.active-link {
  background: var(--fm-accent-soft) !important;
  color: var(--fm-accent) !important;
  border-color: var(--fm-accent) !important;
}
#${FM_DIALOG_ID} .fm-mini-icon-btn.danger:hover {
  border-color: var(--fm-danger) !important;
  color: var(--fm-danger) !important;
  background: var(--fm-danger-soft) !important;
}
#${FM_DIALOG_ID} .fm-input,
#${FM_DIALOG_ID} .fm-select,
#${FM_DIALOG_ID} .fm-textarea {
  width: 100% !important;
  min-width: 0 !important;
  padding: 4px 8px !important;
  margin: 0 !important;
  height: 27px !important;
  border-radius: 6px !important;
  border: 1px solid var(--fm-border) !important;
  background: var(--fm-input-bg) !important;
  color: var(--fm-text) !important;
  font-size: 12px !important;
  outline: none !important;
}
#${FM_DIALOG_ID} .fm-textarea {
  height: auto !important;
  min-height: 44px !important;
  resize: vertical !important;
  line-height: 1.35 !important;
  font-family: monospace !important;
  font-size: 11px !important;
}
#${FM_DIALOG_ID} .fm-input:focus,
#${FM_DIALOG_ID} .fm-select:focus,
#${FM_DIALOG_ID} .fm-textarea:focus {
  border-color: var(--fm-accent) !important;
}
#${FM_DIALOG_ID} .fm-chk {
  width: 14px !important;
  height: 14px !important;
  min-width: 14px !important;
  min-height: 14px !important;
  margin: 0 !important;
  padding: 0 !important;
  cursor: pointer !important;
  accent-color: var(--fm-accent) !important;
  flex-shrink: 0 !important;
}
#${FM_DIALOG_ID} .fm-font-scroll {
  max-height: 265px !important;
  overflow-y: auto !important;
  display: flex !important;
  flex-direction: column !important;
  gap: 5px !important;
  padding-right: 2px !important;
}
#${FM_DIALOG_ID} .fm-font-row {
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  gap: 8px !important;
  padding: 6px 9px !important;
  border-radius: 7px !important;
  border: 1.5px solid var(--fm-border) !important;
  background: var(--fm-bg) !important;
  cursor: pointer !important;
  user-select: none !important;
  -webkit-user-select: none !important;
  -webkit-touch-callout: none !important;
  transition: border-color 0.12s, background 0.12s !important;
}
#${FM_DIALOG_ID} .fm-font-row.is-renaming {
  cursor: default !important;
  user-select: auto !important;
  -webkit-user-select: auto !important;
  border-color: var(--fm-accent) !important;
  background: var(--fm-card) !important;
  gap: 5px !important;
}
#${FM_DIALOG_ID} .fm-font-rename-input {
  flex: 1 !important;
  min-width: 0 !important;
}
#${FM_DIALOG_ID} .fm-font-row:hover {
  border-color: var(--fm-accent) !important;
}
#${FM_DIALOG_ID} .fm-font-row.active-row {
  border-color: var(--fm-accent) !important;
  background: var(--fm-accent-soft) !important;
  box-shadow: inset 3px 0 0 var(--fm-accent) !important;
}
#${FM_DIALOG_ID} .fm-font-preview {
  flex: 1 !important;
  min-width: 0 !important;
  font-size: 13.5px !important;
  color: var(--fm-text) !important;
  white-space: nowrap !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
}
#${FM_DIALOG_ID} .fm-font-tag {
  font-size: 10.5px !important;
  color: var(--fm-text-sub) !important;
  margin-left: 4px !important;
  font-family: inherit !important;
}
#${FM_DIALOG_ID} .fm-sec-collapsible {
  cursor: pointer !important;
  user-select: none !important;
}
#${FM_DIALOG_ID} .fm-sec-collapsible.is-collapsed {
  margin-bottom: 0 !important;
}
#${FM_DIALOG_ID} .fm-sec-title-wrap {
  display: inline-flex !important;
  align-items: center !important;
  gap: 6px !important;
  min-width: 0 !important;
}
#${FM_DIALOG_ID} .fm-sec-chevron {
  font-size: 11px !important;
  color: var(--fm-text-sub) !important;
  transition: transform 0.16s ease !important;
  flex-shrink: 0 !important;
}
#${FM_DIALOG_ID} .fm-sec-collapsible.is-collapsed .fm-sec-chevron {
  transform: rotate(-90deg) !important;
}
#${FM_DIALOG_ID} .fm-sec-summary {
  font-size: 10.5px !important;
  font-weight: 500 !important;
  color: var(--fm-text-sub) !important;
  white-space: nowrap !important;
}
#${FM_DIALOG_ID} .fm-layout-body.is-collapsed {
  display: none !important;
}
#${FM_DIALOG_ID} .fm-slider-block {
  margin-bottom: 8px !important;
}
#${FM_DIALOG_ID} .fm-slider-block:last-child {
  margin-bottom: 0 !important;
}
#${FM_DIALOG_ID} .fm-slider-head {
  display: flex !important;
  justify-content: space-between !important;
  align-items: center !important;
  gap: 6px !important;
  font-size: 11.5px !important;
  font-weight: 600 !important;
  margin-bottom: 3px !important;
  color: var(--fm-text) !important;
}
#${FM_DIALOG_ID} .fm-slider-title-wrap {
  display: inline-flex !important;
  align-items: center !important;
  gap: 5px !important;
  min-width: 0 !important;
}
#${FM_DIALOG_ID} .fm-lock-btn {
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  width: 20px !important;
  height: 20px !important;
  min-width: 20px !important;
  padding: 0 !important;
  margin: 0 !important;
  border-radius: 5px !important;
  border: 1px solid var(--fm-border) !important;
  background: var(--fm-surface) !important;
  color: var(--fm-text-sub) !important;
  font-size: 10px !important;
  cursor: pointer !important;
  flex-shrink: 0 !important;
  transition: border-color 0.14s, background-color 0.14s, color 0.14s !important;
}
#${FM_DIALOG_ID} .fm-lock-btn:hover {
  border-color: var(--fm-accent) !important;
  color: var(--fm-accent) !important;
}
#${FM_DIALOG_ID} .fm-lock-btn.is-locked {
  border-color: var(--fm-accent) !important;
  background: var(--fm-accent-soft) !important;
  color: var(--fm-accent) !important;
}
#${FM_DIALOG_ID} .fm-val-tag {
  font-family: monospace !important;
  color: var(--fm-accent) !important;
  white-space: nowrap !important;
  flex-shrink: 0 !important;
}
#${FM_DIALOG_ID} .fm-val-tag.is-default-val {
  color: var(--fm-text-sub) !important;
}
#${FM_DIALOG_ID} .fm-slider-row {
  display: flex !important;
  align-items: center !important;
  gap: 6px !important;
}
#${FM_DIALOG_ID} .fm-slider-block.is-locked .fm-slider-row,
#${FM_DIALOG_ID} .fm-slider-block.is-locked .fm-preset-chips {
  opacity: 0.56 !important;
  pointer-events: none !important;
}
#${FM_DIALOG_ID} .fm-range {
  flex: 1 !important;
  height: 5px !important;
  accent-color: var(--fm-accent) !important;
  margin: 0 !important;
  cursor: pointer !important;
}
#${FM_DIALOG_ID} .fm-num-mini {
  width: 58px !important;
  flex-shrink: 0 !important;
  text-align: center !important;
  padding: 2px 4px !important;
}
#${FM_DIALOG_ID} .fm-num-mini.is-default-val {
  color: var(--fm-text-sub) !important;
}
#${FM_DIALOG_ID} .fm-preset-chips {
  display: flex !important;
  align-items: center !important;
  gap: 4px !important;
  margin-top: 4px !important;
  flex-wrap: wrap !important;
}
#${FM_DIALOG_ID} .fm-preset-chip {
  height: 21px !important;
  padding: 0 7px !important;
  border-radius: 5px !important;
  border: 1px solid var(--fm-border) !important;
  background: var(--fm-surface) !important;
  color: var(--fm-text-sub) !important;
  font-size: 10.5px !important;
  cursor: pointer !important;
  line-height: 1 !important;
}
#${FM_DIALOG_ID} .fm-preset-chip:hover,
#${FM_DIALOG_ID} .fm-preset-chip.is-active {
  border-color: var(--fm-accent) !important;
  background: var(--fm-accent-soft) !important;
  color: var(--fm-accent) !important;
  font-weight: 700 !important;
}
#${FM_DIALOG_ID} .fm-hint-note {
  font-size: 10.5px !important;
  color: var(--fm-text-sub) !important;
  margin-top: 3px !important;
  line-height: 1.35 !important;
}
#${FM_DIALOG_ID} .fm-sub-divider {
  border-top: 1px dashed var(--fm-border) !important;
  margin: 8px 0 !important;
}
#${FM_DIALOG_ID} .fm-scheme-list {
  display: flex !important;
  flex-direction: column !important;
  gap: 6px !important;
}
#${FM_DIALOG_ID} .fm-scheme-box {
  border: 1.5px solid var(--fm-border) !important;
  border-radius: 8px !important;
  background: var(--fm-bg) !important;
  overflow: hidden !important;
  transition: border-color 0.12s, background 0.12s !important;
}
#${FM_DIALOG_ID} .fm-scheme-box.active-scheme {
  border-color: var(--fm-accent) !important;
  background: var(--fm-accent-soft) !important;
  box-shadow: inset 3px 0 0 var(--fm-accent) !important;
}
#${FM_DIALOG_ID} .fm-scheme-row {
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  gap: 6px !important;
  padding: 6px 8px !important;
}
#${FM_DIALOG_ID} .fm-scheme-info {
  flex: 1 !important;
  min-width: 0 !important;
  cursor: pointer !important;
}
#${FM_DIALOG_ID} .fm-scheme-name-line {
  font-size: 12.5px !important;
  font-weight: 700 !important;
  color: var(--fm-text) !important;
  white-space: nowrap !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
}
#${FM_DIALOG_ID} .fm-scheme-sub {
  font-size: 10.5px !important;
  color: var(--fm-text-sub) !important;
  margin-top: 1px !important;
  white-space: nowrap !important;
  overflow: hidden !important;
  text-overflow: ellipsis !important;
}
#${FM_DIALOG_ID} .fm-theme-drawer {
  border-top: 1px dashed var(--fm-border) !important;
  background: var(--fm-surface) !important;
  padding: 7px 8px !important;
  display: flex !important;
  flex-direction: column !important;
  gap: 6px !important;
}
#${FM_DIALOG_ID} .fm-theme-grid {
  display: grid !important;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)) !important;
  gap: 4px !important;
  max-height: 140px !important;
  overflow-y: auto !important;
  padding-right: 2px !important;
}
#${FM_DIALOG_ID} .fm-theme-item {
  display: flex !important;
  align-items: center !important;
  gap: 5px !important;
  padding: 3px 6px !important;
  border-radius: 5px !important;
  border: 1px solid var(--fm-border) !important;
  background: var(--fm-card) !important;
  font-size: 11px !important;
  color: var(--fm-text) !important;
  cursor: pointer !important;
  min-width: 0 !important;
}
#${FM_DIALOG_ID} .fm-theme-item.checked {
  border-color: var(--fm-accent) !important;
  background: var(--fm-accent-soft) !important;
}
#${FM_DIALOG_ID} .fm-theme-item span {
  overflow: hidden !important;
  text-overflow: ellipsis !important;
  white-space: nowrap !important;
}
#${FM_DIALOG_ID} .fm-footer {
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  gap: 6px !important;
  padding: 8px 11px !important;
  background: var(--fm-surface) !important;
  border-top: 1px solid var(--fm-border) !important;
  flex-shrink: 0 !important;
  flex-wrap: wrap !important;
}
`;
}

export function injectFontManagerUiStyles() {
    const stDoc = getStDoc();
    if (!stDoc) return;
    let styleEl = stDoc.getElementById(FM_STYLE_ID);
    if (!styleEl) {
        styleEl = stDoc.createElement('style');
        styleEl.id = FM_STYLE_ID;
        (stDoc.head || stDoc.documentElement).appendChild(styleEl);
    }
    const css = getFontManagerUiStyles();
    if (styleEl.textContent !== css) {
        styleEl.textContent = css;
    }
}
