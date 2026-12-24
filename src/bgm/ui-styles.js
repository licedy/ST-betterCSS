import { getStDoc } from '../shared/env.js';
import { removeAllElementsById, upsertSingleStyleTag } from '../shared/utils.js';
import { BGM_LEGACY_STYLE_IDS, BGM_STYLE_ID } from './constants.js';

export const BGM_UI_CSS = `
    .bgm-overlay {
        position: fixed !important; top: 0 !important; left: 0 !important; width: 100vw !important; height: 100vh !important;
        z-index: 99999 !important; background: rgba(0, 0, 0, 0.32) !important;
        box-sizing: border-box !important;
    }
    .bgm-overlay *, .bgm-overlay *::before, .bgm-overlay *::after {
        box-sizing: border-box !important;
    }
    .bgm-overlay.is-minimized {
        width: 0 !important; height: 0 !important; background: transparent !important;
        pointer-events: none !important; overflow: visible !important;
    }
    .bgm-overlay.is-minimized .bgm-box { display: none !important; }

    .bgm-minimized-pill {
        display: none !important; position: fixed !important; bottom: 20px; right: 16px; z-index: 100001 !important;
        pointer-events: auto !important; cursor: pointer !important; user-select: none !important; touch-action: none !important;
        background-color: var(--bgm-panel-solid, #2a2a30) !important;
        background-image: linear-gradient(var(--bgm-panel-bg, rgba(42, 42, 48, 0.95)), var(--bgm-panel-bg, rgba(42, 42, 48, 0.95))) !important;
        color: var(--bgm-text, #f1f5f9) !important;
        border: 1.5px solid var(--bgm-accent, var(--SmartThemeQuoteColor, #d991b3)) !important;
        border-radius: 999px !important; padding: 8px 14px !important;
        box-shadow: 0 8px 25px rgba(0, 0, 0, 0.35) !important;
        align-items: center !important; gap: 7px !important; font-weight: bold !important; font-size: 12px !important;
        backdrop-filter: blur(10px) !important;
    }
    .bgm-overlay.is-minimized .bgm-minimized-pill { display: inline-flex !important; }
    .bgm-pill-badge {
        background: var(--bgm-accent, var(--SmartThemeQuoteColor, #d991b3)) !important;
        color: var(--bgm-accent-fg, #fff) !important;
        font-size: 11px !important; padding: 2px 7px !important; border-radius: 999px !important; font-weight: 600 !important;
    }

    .bgm-box {
        position: fixed !important; top: 50%; left: 50%; transform: translate(-50%, -50%);
        width: 95vw !important; max-width: 520px !important; height: 86vh !important; max-height: 820px !important;
        background-color: var(--bgm-panel-solid, #f2f2f5) !important;
        background-image: linear-gradient(var(--bgm-panel-bg, rgba(242, 242, 245, 0.95)), var(--bgm-panel-bg, rgba(242, 242, 245, 0.95))) !important;
        backdrop-filter: blur(14px) !important;
        border: 1px solid var(--bgm-border, rgba(128, 128, 128, 0.28)) !important;
        border-radius: 16px !important; box-shadow: 0 12px 45px rgba(0, 0, 0, 0.35) !important;
        display: flex !important; flex-direction: column !important; overflow: hidden !important;
        font-family: inherit;
        color: var(--bgm-text, var(--SmartThemeBodyColor, #333)) !important;
        margin: 0 !important;
    }
    .bgm-box.is-dragging-window {
        box-shadow: 0 18px 55px rgba(0, 0, 0, 0.48) !important;
        border: 1.5px solid var(--bgm-accent, var(--SmartThemeQuoteColor, #d991b3)) !important;
    }

    .bgm-header {
        display: flex !important; flex-direction: row !important; justify-content: space-between !important; align-items: center !important;
        padding: 10px 12px !important; border-bottom: 1px solid var(--bgm-border, rgba(128,128,128,0.2)) !important;
        flex-shrink: 0 !important; gap: 8px !important;
        cursor: grab !important; user-select: none !important; touch-action: none !important;
    }
    .bgm-header:active { cursor: grabbing !important; }
    .bgm-title-block { display: flex !important; flex-direction: column !important; min-width: 0 !important; flex: 1 !important; pointer-events: none; }
    .bgm-title { font-weight: bold !important; font-size: 14.5px !important; display: flex !important; align-items: center !important; gap: 6px !important; color: var(--bgm-text) !important; white-space: nowrap !important; }
    .bgm-title i { color: var(--bgm-accent, var(--SmartThemeQuoteColor)) !important; }
    .bgm-subtitle {
        font-size: 11px !important; color: var(--bgm-subtext) !important; margin-top: 2px !important; line-height: 1.3 !important;
        white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important;
    }
    .bgm-subtitle strong { color: var(--bgm-accent, var(--SmartThemeQuoteColor)) !important; }
    .bgm-dirty-tag {
        display: inline-block !important; padding: 0 5px !important; margin-left: 3px !important; border-radius: 4px !important;
        background: rgba(245, 158, 11, 0.2) !important; color: #d97706 !important; font-weight: 700 !important; font-size: 10px !important;
    }
    .bgm-header-actions { display: flex !important; flex-direction: row !important; align-items: center !important; gap: 6px !important; flex-shrink: 0 !important; }
    .bgm-switch-tool {
        cursor: pointer !important; background: var(--bgm-card-bg, rgba(255,255,255,0.9)) !important;
        border: 1px solid var(--bgm-border, rgba(128,128,128,0.25)) !important;
        padding: 0 9px !important; height: 28px !important; border-radius: 999px !important;
        font-size: 11.5px !important; font-weight: 700 !important; color: var(--bgm-text) !important;
        display: inline-flex !important; align-items: center !important; justify-content: center !important; gap: 5px !important;
        white-space: nowrap !important; flex-shrink: 0 !important; transition: border-color 0.15s, color 0.15s, background-color 0.15s;
    }
    .bgm-switch-tool i { color: var(--bgm-accent, var(--SmartThemeQuoteColor)) !important; font-size: 11px !important; }
    .bgm-switch-tool:hover { border-color: var(--bgm-accent) !important; color: var(--bgm-accent) !important; background: var(--stbc-accent-soft, rgba(92,140,255,0.12)) !important; }
    .bgm-minimize, .bgm-close {
        cursor: pointer !important; background: var(--bgm-card-bg, rgba(255,255,255,0.9)) !important;
        border: 1px solid var(--bgm-border, rgba(128,128,128,0.25)) !important;
        padding: 0 !important; font-size: 13px !important; display: flex !important; align-items: center !important; justify-content: center !important;
        width: 28px !important; height: 28px !important; border-radius: 50% !important; color: var(--bgm-text) !important; flex-shrink: 0 !important;
    }
    .bgm-minimize:hover { border-color: var(--bgm-accent) !important; color: var(--bgm-accent) !important; }
    .bgm-close:hover { background: #e57373 !important; color: #fff !important; border-color: #e57373 !important; }

    .bgm-toolbar {
        display: grid !important; grid-template-columns: repeat(5, minmax(0, 1fr)) !important; gap: 4px !important;
        padding: 8px 10px !important; background: var(--bgm-subtle-bg, rgba(0,0,0,0.04)) !important;
        border-bottom: 1px solid var(--bgm-border, rgba(128,128,128,0.18)) !important; flex-shrink: 0 !important;
    }
    .bgm-tool-btn {
        padding: 6px 4px !important; border: 1px solid var(--bgm-border, rgba(128,128,128,0.22)) !important; border-radius: 7px !important;
        background: var(--bgm-card-bg, rgba(255,255,255,0.9)) !important; color: var(--bgm-text) !important; cursor: pointer !important;
        font-size: 12px !important; font-weight: 700 !important;
        display: flex !important; flex-direction: row !important; align-items: center !important; justify-content: center !important; gap: 4px !important;
        white-space: nowrap !important; user-select: none !important; min-width: 0 !important; width: auto !important; flex: initial !important;
    }
    .bgm-tool-btn:hover { border-color: var(--bgm-accent) !important; color: var(--bgm-accent) !important; }
    .bgm-tool-btn.active {
        background: var(--bgm-accent, var(--SmartThemeQuoteColor)) !important;
        color: var(--bgm-accent-fg, #ffffff) !important;
        border-color: var(--bgm-accent, var(--SmartThemeQuoteColor)) !important;
    }
    .bgm-tool-btn.danger-lite { color: #dc2626 !important; }
    .bgm-tool-btn.danger-lite:hover { background: rgba(220, 38, 38, 0.08) !important; border-color: #dc2626 !important; }

    .bgm-content {
        flex: 1 !important; overflow-y: auto !important; overflow-x: hidden !important; padding: 10px !important;
        position: relative !important; display: flex !important; flex-direction: column !important;
    }
    .bgm-sub-panel, .bgm-list {
        display: none !important; flex-direction: column !important; gap: 8px !important;
    }
    .bgm-sub-panel.active, .bgm-list.active {
        display: flex !important;
    }

    .bgm-avatar-override-card {
        display: flex !important; flex-direction: row !important; align-items: center !important; justify-content: space-between !important;
        flex-wrap: nowrap !important; gap: 10px !important; order: -2 !important;
        padding: 7px 10px !important; border-radius: 10px !important;
        background: var(--bgm-card-bg) !important;
        border: 1px solid var(--bgm-border) !important;
        color: var(--bgm-text) !important;
    }
    .bgm-avatar-override-card.is-overridden {
        border: 1.5px solid var(--bgm-accent) !important;
    }
    .bgm-avatar-override-title {
        display: inline-flex !important; align-items: center !important; gap: 6px !important;
        font-size: 12.5px !important; font-weight: 700 !important; color: var(--bgm-text) !important;
        white-space: nowrap !important; flex-shrink: 0 !important;
    }
    .bgm-avatar-override-title i {
        color: var(--bgm-accent) !important; font-size: 12px !important; flex-shrink: 0 !important;
    }
    .bgm-avatar-seg-group {
        display: grid !important; grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 3px !important;
        flex: 1 !important; max-width: 224px !important; min-width: 0 !important;
        padding: 3px !important; border-radius: 8px !important;
        background: var(--bgm-subtle-bg) !important;
        border: 1px solid var(--bgm-border) !important;
    }
    .bgm-avatar-seg-btn {
        height: 26px !important; padding: 0 6px !important; margin: 0 !important;
        border-radius: 6px !important; border: 1px solid transparent !important;
        background: transparent !important; color: var(--bgm-subtext) !important;
        font-size: 11.5px !important; font-weight: 600 !important; cursor: pointer !important;
        white-space: nowrap !important; line-height: 1 !important; text-align: center !important;
        transition: background 0.14s, color 0.14s !important;
    }
    .bgm-avatar-seg-btn:hover {
        color: var(--bgm-text) !important;
    }
    .bgm-avatar-seg-btn.is-active {
        background: var(--bgm-accent) !important;
        color: var(--bgm-accent-fg, #ffffff) !important;
        font-weight: 700 !important;
    }

    .bgm-color-header-bar {
        display: flex !important; flex-direction: row !important; justify-content: space-between !important; align-items: center !important;
        padding: 6px 8px !important; border-radius: 10px !important;
        background: var(--bgm-card-bg) !important;
        border: 1px solid var(--bgm-border) !important; color: var(--bgm-text) !important;
        gap: 6px !important; flex-wrap: nowrap !important;
    }
    .bgm-color-header-actions {
        display: flex !important; flex-direction: row !important; align-items: center !important; gap: 5px !important; flex-shrink: 0 !important;
    }
    .bgm-color-mini-btn {
        height: 28px !important; padding: 0 9px !important; border-radius: 7px !important; border: 1px solid var(--bgm-border) !important;
        background: var(--bgm-subtle-bg) !important; color: var(--bgm-text) !important; font-size: 11.5px !important; font-weight: 700 !important;
        cursor: pointer !important; white-space: nowrap !important; flex-shrink: 0 !important;
        display: inline-flex !important; align-items: center !important; justify-content: center !important; gap: 4px !important;
        transition: border-color 0.14s, background 0.14s, color 0.14s !important;
    }
    .bgm-color-mini-btn:hover { border-color: var(--bgm-accent) !important; color: var(--bgm-accent) !important; }
    .bgm-color-mini-btn.accent-soft {
        background: var(--stbc-accent-soft, rgba(102, 126, 234, 0.14)) !important;
        border-color: var(--bgm-accent) !important;
        color: var(--bgm-accent) !important;
    }
    .bgm-color-mini-btn.accent-soft.is-open,
    .bgm-color-mini-btn.primary-lite {
        background: var(--bgm-accent) !important; color: var(--bgm-accent-fg, #fff) !important; border-color: var(--bgm-accent) !important;
    }
    .bgm-color-mini-btn.primary-lite:hover,
    .bgm-color-mini-btn.accent-soft.is-open:hover { opacity: 0.92 !important; color: var(--bgm-accent-fg, #fff) !important; }

    .bgm-smart-palette-card {
        display: flex !important; flex-direction: column !important; gap: 9px !important;
        padding: 10px !important; border-radius: 11px !important;
        background: var(--bgm-card-open-bg, var(--bgm-card-bg)) !important;
        border: 1.5px solid var(--bgm-accent) !important;
        color: var(--bgm-text) !important;
    }
    .bgm-sp-sv-board {
        height: 118px !important;
    }
    .bgm-sp-slider-row {
        display: flex !important; flex-direction: row !important; align-items: center !important; gap: 8px !important;
    }
    .bgm-sp-slider-label {
        font-size: 11px !important; font-weight: 700 !important; color: var(--bgm-subtext) !important;
        width: 40px !important; flex-shrink: 0 !important; white-space: nowrap !important;
    }
    .bgm-sp-preview-row {
        display: flex !important; flex-direction: row !important; align-items: center !important; gap: 8px !important;
    }
    .bgm-sp-swatch {
        width: 26px !important; height: 26px !important; flex-shrink: 0 !important;
        border-radius: 7px !important; border: 1px solid rgba(0, 0, 0, 0.24) !important;
        box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.25) !important;
    }
    .bgm-sp-hex-text {
        flex: 1 !important; min-width: 92px !important; height: 26px !important; padding: 0 8px !important;
        border-radius: 6px !important; border: 1px solid var(--bgm-border) !important;
        background: var(--bgm-input-bg) !important; color: var(--bgm-text) !important;
        font-family: monospace !important; font-size: 11.5px !important;
    }
    .bgm-sp-hsv-readout {
        font-family: monospace !important; font-size: 11px !important; color: var(--bgm-subtext) !important;
        white-space: nowrap !important; flex-shrink: 0 !important;
    }
    .bgm-sp-seg-grid {
        display: grid !important; grid-template-columns: repeat(4, minmax(0, 1fr)) !important; gap: 3px !important;
        padding: 3px !important; border-radius: 8px !important;
        background: var(--bgm-subtle-bg) !important; border: 1px solid var(--bgm-border) !important;
    }
    .bgm-sp-seg-btn {
        height: 26px !important; padding: 0 4px !important; margin: 0 !important;
        border-radius: 6px !important; border: none !important;
        background: transparent !important; color: var(--bgm-subtext) !important;
        font-size: 11.5px !important; font-weight: 600 !important; cursor: pointer !important;
        white-space: nowrap !important; transition: background 0.14s, color 0.14s !important;
    }
    .bgm-sp-seg-btn:hover { color: var(--bgm-text) !important; }
    .bgm-sp-seg-btn.is-active {
        background: var(--bgm-accent) !important; color: var(--bgm-accent-fg, #fff) !important; font-weight: 700 !important;
    }
    .bgm-sp-bottom-row {
        display: flex !important; flex-direction: row !important; align-items: center !important; justify-content: space-between !important;
        gap: 6px !important; flex-wrap: nowrap !important;
    }
    .bgm-sp-polarity-group {
        display: grid !important; grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 2px !important;
        padding: 2px !important; border-radius: 7px !important;
        background: var(--bgm-subtle-bg) !important; border: 1px solid var(--bgm-border) !important;
        width: 102px !important; flex-shrink: 0 !important;
    }
    .bgm-sp-polarity-group .bgm-sp-seg-btn {
        height: 24px !important; font-size: 11px !important;
    }
    .bgm-sp-right-ops {
        display: flex !important; flex-direction: row !important; align-items: center !important; gap: 6px !important; flex-shrink: 0 !important;
    }
    .bgm-sp-check {
        display: inline-flex !important; align-items: center !important; gap: 4px !important;
        font-size: 11px !important; font-weight: 600 !important; color: var(--bgm-text) !important;
        cursor: pointer !important; white-space: nowrap !important; user-select: none !important;
    }
    .bgm-sp-check input {
        width: 13px !important; height: 13px !important; margin: 0 !important;
        accent-color: var(--bgm-accent) !important; cursor: pointer !important;
    }
    .bgm-sp-undo-btn {
        height: 26px !important; padding: 0 8px !important; border-radius: 6px !important;
        border: 1px solid var(--bgm-border) !important; background: var(--bgm-subtle-bg) !important;
        color: var(--bgm-text) !important; font-size: 11px !important; font-weight: 700 !important;
        cursor: pointer !important; white-space: nowrap !important;
        display: inline-flex !important; align-items: center !important; gap: 4px !important;
    }
    .bgm-sp-undo-btn:hover:not(:disabled) { border-color: var(--bgm-accent) !important; color: var(--bgm-accent) !important; }
    .bgm-sp-undo-btn:disabled { opacity: 0.4 !important; cursor: not-allowed !important; }
    .bgm-sp-source-row {
        display: grid !important; grid-template-columns: repeat(3, minmax(0, 1fr)) !important; gap: 5px !important;
    }
    .bgm-sp-source-btn {
        height: 27px !important; padding: 0 6px !important; border-radius: 7px !important;
        border: 1px solid var(--bgm-border) !important; background: var(--bgm-subtle-bg) !important;
        color: var(--bgm-text) !important; font-size: 11px !important; font-weight: 600 !important;
        cursor: pointer !important; white-space: nowrap !important;
        display: inline-flex !important; align-items: center !important; justify-content: center !important; gap: 4px !important;
        transition: border-color 0.14s, color 0.14s, background 0.14s !important;
    }
    .bgm-sp-source-btn:hover { border-color: var(--bgm-accent) !important; color: var(--bgm-accent) !important; }
    .bgm-sp-source-btn i { font-size: 10.5px !important; color: var(--bgm-accent) !important; }
    .bgm-sp-extracted-row {
        display: flex !important; flex-direction: row !important; align-items: center !important; gap: 8px !important;
        padding: 6px 8px !important; border-radius: 8px !important;
        background: var(--bgm-subtle-bg) !important; border: 1px solid var(--bgm-border) !important;
    }
    .bgm-sp-extracted-thumb {
        width: 28px !important; height: 28px !important; border-radius: 6px !important; object-fit: cover !important;
        border: 1px solid var(--bgm-border) !important; flex-shrink: 0 !important;
    }
    .bgm-sp-extracted-dots {
        display: flex !important; flex-direction: row !important; align-items: center !important; gap: 7px !important;
        flex: 1 !important; min-width: 0 !important;
    }
    .bgm-sp-extracted-dot {
        width: 24px !important; height: 24px !important; border-radius: 50% !important; padding: 0 !important; margin: 0 !important;
        border: 2px solid transparent !important; box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.22) !important;
        cursor: pointer !important; flex-shrink: 0 !important; transition: transform 0.14s, border-color 0.14s !important;
    }
    .bgm-sp-extracted-dot:hover { transform: scale(1.1) !important; }
    .bgm-sp-extracted-dot.is-active { border-color: var(--bgm-text) !important; transform: scale(1.1) !important; }
    .bgm-sp-thumb-strip {
        display: flex !important; flex-direction: row !important; align-items: center !important; gap: 6px !important;
        overflow-x: auto !important; scrollbar-width: none !important; padding: 2px 0 !important;
    }
    .bgm-sp-thumb-strip::-webkit-scrollbar { display: none !important; }
    .bgm-sp-thumb-pick {
        width: 34px !important; height: 34px !important; padding: 0 !important; border-radius: 7px !important;
        border: 1.5px solid var(--bgm-border) !important; overflow: hidden !important; flex-shrink: 0 !important;
        cursor: pointer !important; background: var(--bgm-subtle-bg) !important;
    }
    .bgm-sp-thumb-pick.is-active { border-color: var(--bgm-accent) !important; }
    .bgm-sp-thumb-pick img { width: 100% !important; height: 100% !important; object-fit: cover !important; display: block !important; }

    .bgm-color-list { display: flex !important; flex-direction: column !important; gap: 6px !important; }
    .bgm-color-card {
        border-radius: 11px !important; background: var(--bgm-card-bg) !important;
        border: 1px solid var(--bgm-border) !important; overflow: hidden !important; color: var(--bgm-text) !important;
    }
    .bgm-color-card.is-modified { border: 1.5px solid var(--bgm-accent) !important; }
    .bgm-color-card.is-open {
        background: var(--bgm-card-open-bg) !important;
        border: 1.5px solid var(--bgm-accent) !important;
        box-shadow: 0 4px 14px rgba(0,0,0,0.12) !important;
    }
    .bgm-color-row {
        display: flex !important; flex-direction: row !important; flex-wrap: nowrap !important;
        align-items: center !important; justify-content: space-between !important;
        gap: 8px !important; padding: 8px 10px !important; cursor: pointer !important; user-select: none !important;
    }
    .bgm-color-left {
        display: flex !important; flex-direction: row !important; flex-wrap: nowrap !important;
        align-items: center !important; gap: 10px !important; flex: 1 !important; min-width: 0 !important;
    }
    .bgm-swatch-box {
        position: relative !important; width: 34px !important; height: 34px !important; flex-shrink: 0 !important;
        border: 1px solid rgba(0,0,0,0.28) !important; border-radius: 7px !important; overflow: hidden !important;
        background-image: linear-gradient(45deg, #ccc 25%, transparent 25%), linear-gradient(-45deg, #ccc 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #ccc 75%), linear-gradient(-45deg, transparent 75%, #ccc 75%) !important;
        background-size: 8px 8px !important; background-position: 0 0, 0 4px, 4px -4px, -4px 0 !important;
    }
    .bgm-swatch-fill { width: 100% !important; height: 100% !important; }
    .bgm-color-label-block {
        flex: 1 !important; min-width: 0 !important; display: flex !important; flex-direction: column !important; justify-content: center !important; gap: 2px !important;
    }
    .bgm-color-label {
        display: flex !important; flex-direction: row !important; align-items: center !important; gap: 6px !important;
        white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important;
    }
    .bgm-color-title {
        font-size: 13.5px !important; font-weight: 700 !important; color: var(--bgm-text) !important;
        white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important;
    }
    .bgm-badge-mini {
        display: inline-block !important; padding: 1px 6px !important;
        background: var(--bgm-accent) !important; color: var(--bgm-accent-fg, #fff) !important;
        border-radius: 4px !important; font-size: 10px !important; font-weight: 600 !important;
        white-space: nowrap !important; flex-shrink: 0 !important;
    }
    .bgm-color-subval {
        font-family: monospace !important; font-size: 11px !important; color: var(--bgm-subtext) !important;
        white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important;
    }
    .bgm-color-right {
        display: flex !important; flex-direction: row !important; align-items: center !important; gap: 5px !important; flex-shrink: 0 !important;
    }
    .bgm-color-reset-btn {
        width: 30px !important; height: 30px !important; border-radius: 7px !important; border: 1px solid var(--bgm-border) !important;
        background: var(--bgm-subtle-bg) !important; color: var(--bgm-subtext) !important; cursor: pointer !important;
        display: flex !important; align-items: center !important; justify-content: center !important; flex-shrink: 0 !important;
    }
    .bgm-color-reset-btn:hover { color: #e57373 !important; border-color: #e57373 !important; }

    .bgm-picker-drawer {
        padding: 10px 12px !important; border-top: 1px dashed var(--bgm-border) !important;
        background: var(--bgm-subtle-bg) !important; display: flex; flex-direction: column !important; gap: 10px !important; color: var(--bgm-text) !important;
    }
    .bgm-sv-board {
        position: relative !important; width: 100% !important; height: 140px !important; border-radius: 8px !important;
        cursor: crosshair !important; touch-action: none !important; user-select: none !important; overflow: hidden !important;
        border: 1px solid rgba(0,0,0,0.2) !important;
        background-image: linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent) !important;
    }
    .bgm-sv-cursor {
        position: absolute !important; width: 16px !important; height: 16px !important; border-radius: 50% !important;
        border: 2px solid #fff !important; box-shadow: 0 1px 4px rgba(0,0,0,0.6) !important;
        transform: translate(-50%, -50%) !important; pointer-events: none !important;
    }
    .bgm-slider-row { display: flex !important; flex-direction: row !important; align-items: center !important; gap: 10px !important; }
    .bgm-slider-label {
        font-size: 11px !important; font-weight: 600 !important; color: var(--bgm-subtext) !important; width: 44px !important; flex-shrink: 0 !important; white-space: nowrap !important;
    }
    .bgm-track-hue {
        position: relative !important; flex: 1 !important; height: 16px !important; border-radius: 999px !important; cursor: pointer !important;
        touch-action: none !important; user-select: none !important; border: 1px solid rgba(0,0,0,0.15) !important;
        background: linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%) !important;
    }
    .bgm-track-alpha {
        position: relative !important; flex: 1 !important; height: 16px !important; border-radius: 999px !important; cursor: pointer !important;
        touch-action: none !important; user-select: none !important; border: 1px solid rgba(0,0,0,0.15) !important; overflow: hidden !important;
        background-image: linear-gradient(45deg, #ccc 25%, transparent 25%), linear-gradient(-45deg, #ccc 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #ccc 75%), linear-gradient(-45deg, transparent 75%, #ccc 75%) !important;
        background-size: 8px 8px !important; background-position: 0 0, 0 4px, 4px -4px, -4px 0 !important;
    }
    .bgm-track-alpha-grad { width: 100% !important; height: 100% !important; border-radius: 999px !important; }
    .bgm-slider-thumb {
        position: absolute !important; top: 50% !important; width: 16px !important; height: 16px !important; border-radius: 50% !important;
        background: #fff !important; border: 2px solid #262626 !important; box-shadow: 0 1px 3px rgba(0,0,0,0.35) !important;
        transform: translate(-50%, -50%) !important; pointer-events: none !important;
    }
    .bgm-picker-footer {
        display: flex !important; flex-direction: row !important; align-items: center !important; justify-content: space-between !important; gap: 8px !important; flex-wrap: wrap !important;
    }
    .bgm-rgba-direct-input {
        flex: 1 !important; min-width: 145px !important; height: 28px !important; padding: 0 10px !important; border-radius: 5px !important;
        border: 1px solid var(--bgm-border) !important; font-family: monospace !important; font-size: 12px !important;
        color: var(--bgm-text) !important; background: var(--bgm-input-bg) !important;
    }
    .bgm-hsv-coord-text {
        font-family: monospace !important; font-size: 11px !important; color: var(--bgm-subtext) !important; white-space: nowrap !important;
    }

    .bgm-preset-create-box {
        background: var(--bgm-card-bg) !important; border: 1px solid var(--bgm-border) !important;
        border-radius: 11px !important; padding: 10px !important; display: flex !important; flex-direction: column !important; gap: 8px !important; color: var(--bgm-text) !important;
    }
    .bgm-preset-create-row { display: flex !important; flex-direction: row !important; gap: 6px !important; align-items: center !important; }
    .bgm-preset-input, .bgm-bg-select {
        flex: 1 !important; height: 32px !important; padding: 0 8px !important; border-radius: 7px !important; border: 1px solid var(--bgm-border) !important;
        background: var(--bgm-input-bg) !important; color: var(--bgm-text) !important; font-size: 12px !important; min-width: 0 !important;
    }
    .bgm-preset-save-btn {
        height: 32px !important; padding: 0 12px !important; border-radius: 7px !important; border: none !important;
        background: var(--bgm-accent) !important; color: var(--bgm-accent-fg, #fff) !important;
        font-weight: bold !important; font-size: 12px !important; cursor: pointer !important; white-space: nowrap !important; flex-shrink: 0 !important;
    }
    .bgm-preset-item {
        display: flex !important; flex-direction: column !important; background: var(--bgm-card-bg) !important; color: var(--bgm-text) !important;
        padding: 10px !important; border-radius: 11px !important; border: 1px solid var(--bgm-border) !important; gap: 7px !important;
    }
    .bgm-preset-item.is-active-preset {
        background: var(--bgm-card-open-bg) !important; border: 1.5px solid var(--bgm-accent) !important;
    }
    .bgm-preset-top { display: flex !important; flex-direction: row !important; align-items: center !important; justify-content: space-between !important; gap: 8px !important; }
    .bgm-preset-name { flex: 1 !important; min-width: 0 !important; font-weight: 700 !important; font-size: 13px !important; cursor: pointer !important; display: flex !important; flex-direction: column !important; gap: 3px !important; }
    .bgm-preset-meta { display: flex !important; flex-direction: row !important; align-items: center !important; gap: 6px !important; font-size: 11px !important; font-weight: normal !important; color: var(--bgm-subtext) !important; flex-wrap: wrap !important; }
    .bgm-preset-swatches { display: inline-flex !important; align-items: center !important; gap: 2px !important; }
    .bgm-preset-dot { width: 9px !important; height: 9px !important; border-radius: 2px !important; border: 1px solid rgba(128,128,128,0.3) !important; display: inline-block !important; }
    .bgm-preset-actions { display: flex !important; flex-direction: row !important; gap: 4px !important; flex-shrink: 0 !important; }
    .bgm-icon-btn { width: 28px !important; height: 28px !important; border-radius: 6px !important; background: var(--bgm-subtle-bg) !important; display: flex !important; align-items: center !important; justify-content: center !important; cursor: pointer !important; color: var(--bgm-subtext) !important; font-size: 12px !important; border: 1px solid var(--bgm-border) !important; }
    .bgm-icon-btn:hover { border-color: var(--bgm-accent) !important; color: var(--bgm-accent) !important; }
    .bgm-icon-btn.del:hover { color: #e57373 !important; border-color: #e57373 !important; }
    .bgm-preset-bg-bar {
        display: flex !important; flex-direction: row !important; align-items: center !important; gap: 6px !important; padding-top: 6px !important;
        border-top: 1px dashed var(--bgm-border) !important; font-size: 11px !important; color: var(--bgm-subtext) !important;
    }
    .bgm-preset-bg-bar select {
        flex: 1 !important; height: 28px !important; padding: 0 6px !important; border-radius: 6px !important; border: 1px solid var(--bgm-border) !important;
        background: var(--bgm-input-bg) !important; color: var(--bgm-text) !important; font-size: 11.5px !important; min-width: 0 !important;
    }

    .bgm-storage-card { background: var(--bgm-card-bg) !important; color: var(--bgm-text) !important; border: 1px solid var(--bgm-border) !important; border-radius: 11px !important; padding: 11px !important; display: flex !important; flex-direction: column !important; gap: 7px !important; }
    .bgm-storage-title { font-weight: bold !important; font-size: 13px !important; color: var(--bgm-accent) !important; display: flex !important; align-items: center !important; gap: 6px !important; }
    .bgm-storage-desc { font-size: 11.5px !important; color: var(--bgm-subtext) !important; line-height: 1.45 !important; }
    .bgm-storage-stats { background: var(--bgm-subtle-bg) !important; padding: 7px 10px !important; border-radius: 7px !important; font-family: monospace !important; font-size: 11.5px !important; }
    .bgm-btn-action { padding: 7px 10px !important; border-radius: 7px !important; border: none !important; cursor: pointer !important; font-size: 12px !important; font-weight: bold !important; display: inline-flex !important; align-items: center !important; justify-content: center !important; gap: 5px !important; }
    .bgm-btn-action.safe { background: var(--bgm-accent) !important; color: var(--bgm-accent-fg, #fff) !important; }
    .bgm-btn-action.outline { background: var(--bgm-input-bg) !important; border: 1px solid var(--bgm-border) !important; color: var(--bgm-text) !important; }
    .bgm-btn-action.nuke { background: transparent !important; border: 1px solid #e57373 !important; color: #e57373 !important; }

    .bgm-item { display: flex !important; flex-direction: row !important; padding: 10px !important; background: var(--bgm-card-bg) !important; color: var(--bgm-text) !important; border: 1px solid var(--bgm-border) !important; border-radius: 12px !important; gap: 10px !important; align-items: flex-start !important; }
    .bgm-item.is-overridden { border: 1.5px solid var(--bgm-accent) !important; order: -1 !important; }
    .bgm-item-preview { width: 64px !important; height: 64px !important; flex-shrink: 0 !important; border-radius: 9px !important; background: var(--bgm-subtle-bg) !important; overflow: hidden !important; display: flex !important; align-items: center !important; justify-content: center !important; border: 1px solid var(--bgm-border) !important; position: relative !important; }
    .bgm-item-preview img { width: 100% !important; height: 100% !important; object-fit: cover !important; position: absolute !important; top: 0 !important; left: 0 !important; }
    .bgm-fallback-icon { font-size: 1.6em !important; color: var(--bgm-subtext) !important; z-index: 1 !important; display: none; }
    .bgm-item-info { flex: 1 !important; min-width: 0 !important; display: flex !important; flex-direction: column !important; gap: 4px !important; }
    .bgm-item-selector { font-weight: 700 !important; font-size: 12.5px !important; color: var(--bgm-accent) !important; word-break: break-all !important; line-height: 1.25 !important; }
    .bgm-meta-row { display: flex !important; flex-direction: row !important; align-items: center !important; gap: 5px !important; flex-wrap: nowrap !important; min-width: 0 !important; }
    .bgm-badge { display: inline-flex !important; align-items: center !important; gap: 3px !important; padding: 1px 6px !important; background: var(--bgm-accent) !important; color: var(--bgm-accent-fg, #fff) !important; border-radius: 5px !important; font-size: 10.5px !important; font-weight: 600 !important; white-space: nowrap !important; flex-shrink: 0 !important; }
    .bgm-item-url { font-size: 11px !important; color: var(--bgm-subtext) !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; font-family: monospace !important; flex: 1 !important; min-width: 0 !important; }
    .bgm-item-actions { display: flex !important; flex-direction: row !important; gap: 6px !important; width: 100% !important; margin-top: 3px !important; }
    .bgm-btn { padding: 6px 8px !important; border-radius: 7px !important; border: none !important; cursor: pointer !important; font-size: 12px !important; display: flex !important; align-items: center !important; justify-content: center !important; gap: 4px !important; flex: 1 !important; font-weight: 700 !important; white-space: nowrap !important; }
    .bgm-btn-replace { background: var(--bgm-accent) !important; color: var(--bgm-accent-fg, #fff) !important; }
    .bgm-btn-reset { background: var(--bgm-input-bg) !important; color: var(--bgm-text) !important; border: 1px solid var(--bgm-border) !important; }
    .bgm-btn-icon-crop {
        width: 32px !important; flex: 0 0 32px !important; padding: 6px 0 !important; border-radius: 7px !important;
        background: var(--bgm-input-bg) !important; color: var(--bgm-text) !important; border: 1px solid var(--bgm-border) !important;
        cursor: pointer !important; display: flex !important; align-items: center !important; justify-content: center !important;
        font-size: 12px !important;
    }
    .bgm-btn-icon-crop:hover { border-color: var(--bgm-accent) !important; color: var(--bgm-accent) !important; }
    .bgm-empty { text-align: center !important; padding: 28px 12px !important; color: var(--bgm-subtext) !important; font-size: 12.5px !important; display: flex !important; flex-direction: column !important; gap: 8px !important; }
    .bgm-empty i { font-size: 2em !important; color: var(--bgm-accent) !important; }

    .bgm-cropper-overlay {
        position: fixed !important; inset: 0 !important; z-index: 100080 !important;
        background: rgba(0, 0, 0, 0.62) !important; backdrop-filter: blur(4px) !important;
        display: flex !important; align-items: center !important; justify-content: center !important;
        padding: 12px !important; box-sizing: border-box !important;
    }
    .bgm-cropper-overlay *, .bgm-cropper-overlay *::before, .bgm-cropper-overlay *::after {
        box-sizing: border-box !important;
    }
    .bgm-cropper-box {
        width: 94vw !important; max-width: 440px !important; max-height: 90vh !important;
        background: var(--bgm-panel-solid, #1e2128) !important; color: var(--bgm-text, #f1f5f9) !important;
        border: 1px solid var(--bgm-border, rgba(160, 168, 184, 0.35)) !important;
        border-radius: 14px !important; overflow: hidden !important;
        display: flex !important; flex-direction: column !important;
        box-shadow: 0 18px 46px rgba(0, 0, 0, 0.45) !important;
    }
    .bgm-cropper-head {
        display: flex !important; align-items: center !important; justify-content: space-between !important;
        padding: 10px 12px !important; border-bottom: 1px solid var(--bgm-border) !important;
    }
    .bgm-cropper-title {
        font-size: 13.5px !important; font-weight: 700 !important; display: inline-flex !important; align-items: center !important; gap: 6px !important;
    }
    .bgm-cropper-title i { color: var(--bgm-accent) !important; }
    .bgm-cropper-close {
        width: 26px !important; height: 26px !important; border-radius: 50% !important;
        border: 1px solid var(--bgm-border) !important; background: var(--bgm-subtle-bg) !important;
        color: var(--bgm-text) !important; cursor: pointer !important;
        display: inline-flex !important; align-items: center !important; justify-content: center !important;
    }
    .bgm-cropper-stage-wrap {
        width: 100% !important; height: min(50vh, 320px) !important; min-height: 210px !important;
        background: #15171d !important; position: relative !important; overflow: hidden !important;
        user-select: none !important; touch-action: none !important;
    }
    .bgm-cropper-canvas {
        display: block !important; width: 100% !important; height: 100% !important; cursor: grab !important; touch-action: none !important;
    }
    .bgm-cropper-canvas:active { cursor: grabbing !important; }
    .bgm-cropper-controls {
        padding: 10px 12px !important; display: flex !important; flex-direction: column !important; gap: 8px !important;
        border-top: 1px solid var(--bgm-border) !important;
    }
    .bgm-cropper-ratios {
        display: flex !important; flex-direction: row !important; align-items: center !important; gap: 4px !important;
        overflow-x: auto !important; scrollbar-width: none !important;
    }
    .bgm-cropper-ratios::-webkit-scrollbar { display: none !important; }
    .bgm-cropper-ratio-btn {
        height: 26px !important; padding: 0 9px !important; border-radius: 6px !important; flex-shrink: 0 !important;
        border: 1px solid var(--bgm-border) !important; background: var(--bgm-subtle-bg) !important;
        color: var(--bgm-subtext) !important; font-size: 11.5px !important; font-weight: 600 !important;
        cursor: pointer !important; white-space: nowrap !important;
    }
    .bgm-cropper-ratio-btn.is-active {
        background: var(--bgm-accent) !important; border-color: var(--bgm-accent) !important;
        color: var(--bgm-accent-fg, #fff) !important; font-weight: 700 !important;
    }
    .bgm-cropper-zoom-row {
        display: flex !important; flex-direction: row !important; align-items: center !important; gap: 8px !important;
    }
    .bgm-cropper-zoom-label {
        font-size: 11.5px !important; font-weight: 600 !important; color: var(--bgm-subtext) !important; flex-shrink: 0 !important;
    }
    .bgm-cropper-zoom-slider {
        flex: 1 !important; accent-color: var(--bgm-accent) !important; cursor: pointer !important;
    }
    .bgm-cropper-zoom-val {
        font-family: monospace !important; font-size: 11.5px !important; color: var(--bgm-accent) !important;
        width: 34px !important; text-align: right !important; flex-shrink: 0 !important;
    }
    .bgm-cropper-reset-btn {
        width: 26px !important; height: 26px !important; border-radius: 6px !important; flex-shrink: 0 !important;
        border: 1px solid var(--bgm-border) !important; background: var(--bgm-subtle-bg) !important;
        color: var(--bgm-subtext) !important; cursor: pointer !important;
        display: inline-flex !important; align-items: center !important; justify-content: center !important;
    }
    .bgm-cropper-foot {
        display: flex !important; flex-direction: row !important; align-items: center !important; justify-content: space-between !important;
        gap: 8px !important; padding: 9px 12px !important;
        border-top: 1px solid var(--bgm-border) !important; background: var(--bgm-subtle-bg) !important;
    }
    .bgm-cropper-foot-right {
        display: flex !important; flex-direction: row !important; align-items: center !important; gap: 6px !important;
    }
    .bgm-cropper-btn {
        height: 30px !important; padding: 0 12px !important; border-radius: 7px !important;
        font-size: 12px !important; font-weight: 700 !important; cursor: pointer !important; white-space: nowrap !important;
    }
    .bgm-cropper-btn.ghost {
        border: 1px dashed var(--bgm-border) !important; background: transparent !important; color: var(--bgm-subtext) !important;
    }
    .bgm-cropper-btn.outline {
        border: 1px solid var(--bgm-border) !important; background: var(--bgm-card-bg) !important; color: var(--bgm-text) !important;
    }
    .bgm-cropper-btn.primary {
        border: 1px solid var(--bgm-accent) !important; background: var(--bgm-accent) !important; color: var(--bgm-accent-fg, #fff) !important;
    }

    .bgm-theme-rename-btn {
        pointer-events: auto !important; cursor: pointer !important;
        display: inline-flex !important; align-items: center !important; justify-content: center !important;
        width: 18px !important; height: 18px !important; margin-left: 4px !important; padding: 0 !important;
        vertical-align: -2px !important; border-radius: 5px !important;
        border: 1px solid transparent !important; background: transparent !important;
        color: var(--bgm-subtext) !important; font-size: 10px !important; opacity: 0.72 !important;
        transition: opacity 0.15s, color 0.15s, background-color 0.15s, border-color 0.15s !important;
    }
    .bgm-theme-rename-btn:hover {
        opacity: 1 !important; color: var(--bgm-accent) !important;
        border-color: var(--bgm-border) !important; background: var(--bgm-card-bg) !important;
    }

    .bgm-rename-modal-mask {
        position: fixed !important; inset: 0 !important; z-index: 100020 !important;
        background: rgba(0, 0, 0, 0.42) !important;
        display: flex !important; align-items: center !important; justify-content: center !important;
        padding: 14px !important;
    }
    .bgm-rename-modal {
        width: 100% !important; max-width: 360px !important;
        background: var(--bgm-panel-solid, #f2f2f5) !important;
        color: var(--bgm-text) !important;
        border: 1px solid var(--bgm-border) !important;
        border-radius: 14px !important;
        box-shadow: 0 14px 40px rgba(0, 0, 0, 0.38) !important;
        padding: 14px !important;
        display: flex !important; flex-direction: column !important; gap: 10px !important;
    }
    .bgm-rename-head {
        display: flex !important; align-items: center !important; justify-content: space-between !important;
        font-size: 13.5px !important; font-weight: 700 !important; color: var(--bgm-text) !important;
    }
    .bgm-rename-desc {
        font-size: 11.5px !important; line-height: 1.45 !important; color: var(--bgm-subtext) !important;
    }
    .bgm-rename-input, .bgm-rename-select {
        width: 100% !important; height: 34px !important; padding: 0 10px !important;
        border-radius: 8px !important; border: 1px solid var(--bgm-border) !important;
        background: var(--bgm-card-bg) !important; color: var(--bgm-text) !important;
        font-size: 12.5px !important; outline: none !important;
    }
    .bgm-rename-input:focus, .bgm-rename-select:focus {
        border-color: var(--bgm-accent) !important;
    }
    .bgm-rename-actions {
        display: flex !important; justify-content: flex-end !important; gap: 7px !important;
    }
    .bgm-rename-divider {
        border-top: 1px dashed var(--bgm-border) !important; padding-top: 10px !important;
        display: flex !important; flex-direction: column !important; gap: 7px !important;
    }
    .bgm-rename-inherit-row {
        display: flex !important; gap: 6px !important; align-items: center !important;
    }
    .bgm-rename-inherit-row .bgm-rename-select {
        flex: 1 !important; min-width: 0 !important;
    }

    @media (max-width: 480px) {
        .bgm-box {
            width: 96vw !important; height: 88vh !important; border-radius: 14px !important;
        }
        .bgm-header { padding: 8px 10px !important; }
        .bgm-toolbar { padding: 6px 8px !important; }
        .bgm-content { padding: 8px !important; }
        .bgm-color-row { padding: 7px 9px !important; }
        .bgm-swatch-box { width: 30px !important; height: 30px !important; }
        .bgm-color-title { font-size: 13px !important; }
    }
`;

export function ensureUiStylesInjected() {
    const stDoc = getStDoc();
    BGM_LEGACY_STYLE_IDS.forEach((id) => removeAllElementsById(stDoc, id));
    removeAllElementsById(stDoc, BGM_STYLE_ID);
    upsertSingleStyleTag(stDoc, BGM_STYLE_ID, BGM_UI_CSS, 'ui');
}
