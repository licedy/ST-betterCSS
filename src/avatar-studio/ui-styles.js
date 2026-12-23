// 模块六：头像工坊 - 弹窗与悬浮操作栏样式注入
import { getStDoc } from '../shared/env.js';
import { removeAllElementsById, upsertSingleStyleTag } from '../shared/utils.js';
import { AVATAR_STUDIO_STYLE_ID } from './constants.js';

export function injectAvatarStudioStyles() {
    const stDoc = getStDoc();
    const css = `
        #tt-avatar-action-popover {
            position: fixed;
            z-index: 10020;
            width: 218px;
            max-width: 86vw;
            background-color: var(--bgm-panel-bg, var(--SmartThemeBlurTintColor, rgba(28, 30, 36, 0.96)));
            color: var(--bgm-text, var(--SmartThemeBodyColor, #e2e8f0));
            border: 1px solid var(--bgm-border, var(--SmartThemeBorderColor, rgba(255, 255, 255, 0.22)));
            border-radius: 11px;
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
            backdrop-filter: blur(12px);
            -webkit-backdrop-filter: blur(12px);
            padding: 8px;
            display: flex;
            flex-direction: column;
            gap: 5px;
            user-select: none;
            box-sizing: border-box;
        }
        .tt-popover-header {
            display: flex;
            align-items: center;
            gap: 7px;
            padding-bottom: 6px;
            border-bottom: 1px solid var(--bgm-border, var(--SmartThemeBorderColor, rgba(255, 255, 255, 0.14)));
        }
        .tt-popover-thumb {
            width: 30px;
            height: 30px;
            border-radius: 6px;
            object-fit: cover;
            border: 1px solid var(--bgm-border, var(--SmartThemeBorderColor, rgba(255, 255, 255, 0.25)));
            flex-shrink: 0;
        }
        .tt-popover-meta {
            flex: 1;
            min-width: 0;
        }
        .tt-popover-title {
            font-size: 11.5px;
            font-weight: 700;
            color: var(--bgm-text, var(--SmartThemeBodyColor, #fff));
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .tt-popover-sub {
            font-size: 10px;
            opacity: 0.72;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
        }
        .tt-popover-btn {
            display: flex;
            align-items: center;
            gap: 7px;
            width: 100%;
            padding: 6px 8px;
            border-radius: 7px;
            border: 1px solid var(--bgm-border, var(--SmartThemeBorderColor, rgba(255, 255, 255, 0.14)));
            background-color: var(--bgm-card-bg, var(--SmartThemeChatTintColor, rgba(255, 255, 255, 0.06)));
            color: var(--bgm-text, var(--SmartThemeBodyColor, #e2e8f0));
            font-size: 11.5px;
            font-weight: 600;
            cursor: pointer;
            text-align: left;
            box-sizing: border-box;
        }
        .tt-popover-btn:hover {
            border-color: var(--bgm-accent, var(--SmartThemeQuoteColor, #60a5fa));
        }
        .tt-popover-btn i {
            width: 13px;
            text-align: center;
            font-size: 11px;
            color: var(--bgm-accent, var(--SmartThemeQuoteColor, #60a5fa));
        }
        .tt-popover-toggle {
            display: flex;
            align-items: center;
            gap: 6px;
            font-size: 10.5px;
            padding: 2px 4px;
            opacity: 0.88;
            cursor: pointer;
        }
        .tt-popover-toggle input {
            margin: 0;
            width: 13px;
            height: 13px;
            accent-color: var(--bgm-accent, var(--SmartThemeQuoteColor, #3b82f6));
        }
        .tt-studio-backdrop {
            position: fixed;
            inset: 0;
            z-index: 10030;
            background: rgba(0, 0, 0, 0.65);
            backdrop-filter: blur(4px);
            -webkit-backdrop-filter: blur(4px);
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 8px;
            box-sizing: border-box;
        }
        .tt-studio-modal {
            width: min(500px, 94vw);
            max-height: 86vh;
            display: flex;
            flex-direction: column;
            background-color: var(--bgm-panel-bg, var(--SmartThemeBlurTintColor, rgba(28, 30, 36, 0.97)));
            color: var(--bgm-text, var(--SmartThemeBodyColor, #f1f5f9));
            border: 1px solid var(--bgm-border, var(--SmartThemeBorderColor, rgba(255, 255, 255, 0.22)));
            border-radius: 12px;
            box-shadow: 0 14px 36px rgba(0, 0, 0, 0.55);
            overflow: hidden;
            box-sizing: border-box;
        }
        .tt-studio-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding: 8px 11px;
            border-bottom: 1px solid var(--bgm-border, var(--SmartThemeBorderColor, rgba(255, 255, 255, 0.15)));
            background-color: var(--bgm-card-bg, var(--SmartThemeChatTintColor, rgba(0, 0, 0, 0.18)));
        }
        .tt-studio-body {
            padding: 9px 11px;
            overflow-y: auto;
            flex: 1;
            display: flex;
            flex-direction: column;
            gap: 8px;
        }
        .tt-studio-footer {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 6px;
            padding: 7px 11px;
            border-top: 1px solid var(--bgm-border, var(--SmartThemeBorderColor, rgba(255, 255, 255, 0.15)));
            background-color: var(--bgm-card-bg, var(--SmartThemeChatTintColor, rgba(0, 0, 0, 0.18)));
        }
        .tt-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 4px;
            padding: 4px 8px;
            border-radius: 6px;
            border: 1px solid var(--bgm-border, var(--SmartThemeBorderColor, rgba(255, 255, 255, 0.2)));
            background-color: var(--bgm-card-bg, var(--SmartThemeChatTintColor, rgba(255, 255, 255, 0.08)));
            color: var(--bgm-text, var(--SmartThemeBodyColor, #f1f5f9));
            font-size: 11px;
            font-weight: 600;
            cursor: pointer;
            line-height: 1.2;
        }
        .tt-btn:hover {
            border-color: var(--bgm-accent, var(--SmartThemeQuoteColor, #3b82f6));
        }
        .tt-btn-primary {
            background-color: var(--bgm-accent, var(--SmartThemeQuoteColor, #3b82f6));
            color: var(--bgm-accent-fg, #ffffff);
            border-color: transparent;
        }
        .tt-hub-tabs {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 6px;
            padding: 3px;
            border-radius: 8px;
            background: var(--bgm-subtle-bg, rgba(255, 255, 255, 0.06));
            border: 1px solid var(--bgm-border, rgba(255, 255, 255, 0.14));
        }
        .tt-hub-tab {
            padding: 6px 8px;
            border-radius: 6px;
            border: 0;
            background: transparent;
            color: var(--bgm-subtext, inherit);
            font-size: 11.5px;
            font-weight: 700;
            cursor: pointer;
        }
        .tt-hub-tab.is-active {
            background: var(--bgm-accent, var(--SmartThemeQuoteColor, #3b82f6));
            color: var(--bgm-accent-fg, #ffffff);
        }
        .tt-hub-settings-bar {
            display: flex;
            flex-wrap: nowrap;
            align-items: center;
            justify-content: space-between;
            gap: 4px;
            padding: 6px 8px;
            border-radius: 8px;
            border: 1px solid var(--bgm-border, rgba(255, 255, 255, 0.14));
            background: var(--bgm-subtle-bg, rgba(255, 255, 255, 0.04));
            overflow-x: auto;
            scrollbar-width: none;
        }
        .tt-hub-settings-bar .tt-popover-toggle {
            gap: 4px;
            padding: 2px;
            font-size: 11px;
            white-space: nowrap;
            flex-shrink: 0;
        }
        .tt-checkbox-label {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            font-size: 11px;
            font-weight: 600;
            cursor: pointer;
            user-select: none;
            padding: 4px 7px;
            border-radius: 6px;
            border: 1px solid var(--bgm-border, var(--SmartThemeBorderColor, rgba(255, 255, 255, 0.18)));
            background-color: var(--bgm-card-bg, var(--SmartThemeChatTintColor, rgba(255, 255, 255, 0.05)));
        }
        .tt-checkbox-label input[type="checkbox"] {
            width: 13px;
            height: 13px;
            margin: 0;
            cursor: pointer;
            accent-color: var(--bgm-accent, var(--SmartThemeQuoteColor, #3b82f6));
        }
        .tt-gallery-grid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(74px, 1fr));
            gap: 7px;
            max-height: 46vh;
            overflow-y: auto;
            padding: 2px;
        }
        .tt-gallery-card {
            position: relative;
            aspect-ratio: 1 / 1;
            border-radius: 8px;
            overflow: hidden;
            border: 2px solid var(--bgm-border, var(--SmartThemeBorderColor, rgba(255, 255, 255, 0.18)));
            background-color: var(--bgm-card-bg, var(--SmartThemeChatTintColor, rgba(0, 0, 0, 0.22)));
            cursor: pointer;
        }
        .tt-gallery-card.is-bound {
            border-color: var(--bgm-accent, var(--SmartThemeQuoteColor, #22c55e));
            box-shadow: 0 0 0 1.5px var(--bgm-accent, var(--SmartThemeQuoteColor, #22c55e));
        }
        .tt-gallery-card img {
            width: 100%;
            height: 100%;
            object-fit: cover;
            display: block;
        }
        .tt-gallery-del {
            position: absolute;
            top: 3px;
            right: 3px;
            width: 20px;
            height: 20px;
            border-radius: 50%;
            background: rgba(220, 38, 38, 0.88);
            color: #fff;
            border: none;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 9.5px;
            cursor: pointer;
            opacity: 0.92;
            padding: 0;
        }
        .tt-crop-badge {
            position: absolute;
            bottom: 3px;
            right: 3px;
            padding: 1px 4px;
            border-radius: 4px;
            background: rgba(15, 23, 42, 0.85);
            color: #38bdf8;
            font-size: 9px;
            font-weight: 700;
            pointer-events: none;
        }
        .tt-crop-stage {
            position: relative;
            width: 100%;
            height: clamp(180px, 38vh, 275px);
            background: rgba(0, 0, 0, 0.55);
            border: 1px solid var(--bgm-border, var(--SmartThemeBorderColor, rgba(255, 255, 255, 0.18)));
            border-radius: 8px;
            overflow: hidden;
            display: flex;
            align-items: center;
            justify-content: center;
            user-select: none;
            touch-action: none;
        }
        .tt-crop-img-wrap {
            position: relative;
            display: inline-block;
            line-height: 0;
        }
        .tt-crop-box {
            position: absolute;
            border: 1.5px solid #ffffff;
            box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.62);
            cursor: move;
            box-sizing: border-box;
            touch-action: none;
        }
        .tt-crop-handle {
            position: absolute;
            width: 16px;
            height: 16px;
            background: var(--bgm-accent, var(--SmartThemeQuoteColor, #3b82f6));
            border: 2px solid #fff;
            border-radius: 50%;
            z-index: 5;
        }
        .tt-crop-handle.nw { top: -8px; left: -8px; cursor: nwse-resize; }
        .tt-crop-handle.ne { top: -8px; right: -8px; cursor: nesw-resize; }
        .tt-crop-handle.sw { bottom: -8px; left: -8px; cursor: nesw-resize; }
        .tt-crop-handle.se { bottom: -8px; right: -8px; cursor: nwse-resize; }
    `;
    upsertSingleStyleTag(stDoc, AVATAR_STUDIO_STYLE_ID, css);
}

export function removeAvatarStudioStyles() {
    const stDoc = getStDoc();
    removeAllElementsById(stDoc, AVATAR_STUDIO_STYLE_ID);
}
