// 悬浮窗收纳边栏 - 单隆起史莱姆贴边样式、点选拾取层与独立管理弹窗样式
import { getStDoc } from '../shared/env.js';
import { upsertSingleStyleTag } from '../shared/utils.js';

export const FLOATING_DOCK_STYLE_ID = 'stbc-floating-dock-styles';

export function injectFloatingDockStyles() {
    const stDoc = getStDoc();
    const css = `
        /* 被收纳原悬浮球的无损隐身态（不删节点、不改 display，取消收纳立刻原样复原） */
        .stbc-dock-hidden-origin {
            visibility: hidden !important;
            opacity: 0 !important;
            pointer-events: none !important;
            clip-path: inset(50%) !important;
            -webkit-clip-path: inset(50%) !important;
        }

        /* ==================== 单隆起史莱姆流线贴边收纳栏 ==================== */
        #stbc-float-dock {
            position: fixed;
            z-index: 99985;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            padding: 0;
            margin: 0;
            background: transparent !important;
            background-color: transparent !important;
            background-image: none !important;
            border: 0 !important;
            box-shadow: none !important;
            outline: none !important;
            user-select: none;
            -webkit-user-select: none;
            -webkit-tap-highlight-color: transparent;
            touch-action: none;
            overflow: visible !important;
            box-sizing: border-box;
            color: var(--bgm-text, #eceef2);
            transition:
                height 0.24s cubic-bezier(0.22, 1, 0.36, 1),
                transform 0.22s cubic-bezier(0.34, 1.56, 0.64, 1),
                opacity 0.18s ease;
        }

        #stbc-float-dock.is-side-right {
            right: 0;
            left: auto;
            transform-origin: right center;
        }

        #stbc-float-dock.is-side-left {
            left: 0;
            right: auto;
            transform-origin: left center;
        }

        #stbc-float-dock.is-dragging {
            transition: none !important;
            cursor: grabbing !important;
            border-radius: 999px !important;
            background: var(--bgm-panel-solid, #1e2128) !important;
            border: 1px solid var(--bgm-accent, #7aa2ff) !important;
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.36) !important;
            transform: scale(1.04);
        }

        #stbc-float-dock.is-dragging .stbc-slime-bg {
            display: none !important;
        }

        #stbc-float-dock .stbc-slime-bg {
            position: absolute;
            inset: 0;
            width: 100%;
            height: 100%;
            pointer-events: none;
            overflow: visible;
            display: block;
            filter: none;
        }

        #stbc-float-dock.is-side-left .stbc-slime-bg {
            transform: scaleX(-1);
        }

        #stbc-float-dock .stbc-slime-fill {
            fill: var(--bgm-panel-solid, #ffffff);
            fill-opacity: var(--stbc-dock-bg-opacity, 0.06);
            transition: fill 0.18s ease, fill-opacity 0.18s ease;
        }

        #stbc-float-dock .stbc-slime-stroke {
            fill: none;
            stroke: rgba(156, 166, 184, 0.46);
            stroke: color-mix(in srgb, var(--bgm-text, #9ca6b8) 44%, transparent);
            stroke-opacity: var(--stbc-dock-border-opacity, 0.22);
            stroke-width: 1;
            stroke-linecap: round;
            vector-effect: non-scaling-stroke;
            transition: stroke 0.18s ease, stroke-opacity 0.16s ease;
        }

        #stbc-float-dock:hover:not(.is-dragging) .stbc-slime-fill {
            fill-opacity: min(0.84, calc(var(--stbc-dock-bg-opacity, 0.06) + 0.14));
        }

        #stbc-float-dock:hover:not(.is-dragging) .stbc-slime-stroke {
            stroke: var(--bgm-accent, #7aa2ff);
            stroke-opacity: min(0.75, calc(var(--stbc-dock-border-opacity, 0.22) + 0.22));
        }

        #stbc-float-dock.is-collapsed:hover:not(.is-dragging) {
            transform: scaleX(1.05) scaleY(0.99);
        }

        #stbc-float-dock.is-collapsed:active:not(.is-dragging) {
            transform: scaleX(0.95) scaleY(1.02);
        }

        #stbc-float-dock .stbc-dock-inner {
            position: relative;
            z-index: 2;
            width: 100%;
            max-height: 100%;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            box-sizing: border-box;
            pointer-events: auto;
        }

        /* 按钮触控区横向 100% 铺满直抵外边线与屏幕边缘（零死区浪费），图标视觉上轻贴屏幕一侧远离正文 */
        #stbc-float-dock.is-side-right .stbc-dock-inner,
        #stbc-float-dock.is-side-right .stbc-dock-scroll,
        #stbc-float-dock.is-side-right .stbc-dock-footer {
            align-items: stretch;
        }

        #stbc-float-dock.is-side-left .stbc-dock-inner,
        #stbc-float-dock.is-side-left .stbc-dock-scroll,
        #stbc-float-dock.is-side-left .stbc-dock-footer {
            align-items: stretch;
        }

        #stbc-float-dock.is-side-right .stbc-dock-btn {
            justify-content: flex-end;
            padding-right: var(--stbc-dock-edge-inset, 2px);
            padding-left: 1px;
            border-radius: 999px 0 0 999px;
        }

        #stbc-float-dock.is-side-left .stbc-dock-btn {
            justify-content: flex-start;
            padding-left: var(--stbc-dock-edge-inset, 2px);
            padding-right: 1px;
            border-radius: 0 999px 999px 0;
        }

        #stbc-float-dock.is-dragging .stbc-dock-btn {
            justify-content: center !important;
            padding-left: 0 !important;
            padding-right: 0 !important;
            border-radius: 999px !important;
        }

        #stbc-float-dock .stbc-dock-scroll {
            width: 100%;
            display: flex;
            flex-direction: column;
            align-items: stretch;
            overflow-y: auto;
            overflow-x: hidden;
            scrollbar-width: none;
            -webkit-overflow-scrolling: touch;
            touch-action: pan-y;
        }

        #stbc-float-dock .stbc-dock-footer {
            width: 100%;
            display: flex;
            flex-direction: column;
            align-items: stretch;
            flex-shrink: 0;
        }

        #stbc-float-dock .stbc-dock-scroll::-webkit-scrollbar {
            display: none;
        }

        #stbc-float-dock .stbc-dock-btn {
            position: relative;
            width: 100%;
            display: flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
            padding: 0;
            margin: 0;
            border: 0 !important;
            background: transparent !important;
            color: var(--bgm-subtext, var(--bgm-text, #8b94a8));
            color: color-mix(in srgb, var(--bgm-accent, #7e8ea8) 26%, var(--bgm-subtext, var(--bgm-text, #8b94a8)));
            opacity: 0.38;
            cursor: pointer;
            border-radius: 9px;
            transition: opacity 0.16s ease, transform 0.18s cubic-bezier(0.34, 1.56, 0.64, 1), background-color 0.16s ease, color 0.16s ease;
            outline: none;
            box-sizing: border-box;
        }

        #stbc-float-dock:hover:not(.is-dragging) .stbc-dock-btn {
            opacity: 0.78;
        }

        #stbc-float-dock .stbc-dock-btn:hover,
        #stbc-float-dock .stbc-dock-btn:focus-visible {
            opacity: 1 !important;
            color: var(--bgm-accent, #7aa2ff);
            background: var(--stbc-hover-bg, rgba(255, 255, 255, 0.10)) !important;
        }

        #stbc-float-dock .stbc-dock-btn:hover .stbc-dock-icon-wrap,
        #stbc-float-dock .stbc-dock-btn:focus-visible .stbc-dock-icon-wrap {
            transform: scale(1.08);
        }

        #stbc-float-dock .stbc-dock-btn:active {
            opacity: 1 !important;
        }

        #stbc-float-dock .stbc-dock-btn:active .stbc-dock-icon-wrap {
            transform: scale(0.9);
        }

        #stbc-float-dock .stbc-dock-btn.is-offline {
            opacity: 0.2;
        }

        #stbc-float-dock .stbc-dock-icon-wrap {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: var(--stbc-dock-icon-size, 18px);
            height: var(--stbc-dock-icon-size, 18px);
            line-height: 1;
            pointer-events: none;
            transition: transform 0.16s cubic-bezier(0.34, 1.56, 0.64, 1);
        }

        #stbc-float-dock .stbc-dock-icon-wrap svg {
            width: 100%;
            height: 100%;
            display: block;
        }

        #stbc-float-dock .stbc-dock-icon-wrap svg[stroke="currentColor"] {
            stroke-width: 1.55;
        }

        #stbc-float-dock .stbc-dock-icon-wrap i {
            font-size: calc(var(--stbc-dock-icon-size, 18px) * 0.88);
            line-height: 1;
        }

        #stbc-float-dock .stbc-dock-divider {
            width: calc(var(--stbc-dock-icon-size, 16px) * 0.72);
            height: 1px;
            margin: 5px 0;
            border-radius: 1px;
            background: var(--bgm-border, rgba(160, 168, 184, 0.34));
            opacity: 0.2;
            flex-shrink: 0;
            pointer-events: none;
        }

        #stbc-float-dock.is-side-right .stbc-dock-divider {
            align-self: flex-end;
            margin-right: calc(var(--stbc-dock-edge-inset, 2px) + var(--stbc-dock-icon-size, 16px) * 0.14) !important;
        }

        #stbc-float-dock.is-side-left .stbc-dock-divider {
            align-self: flex-start;
            margin-left: calc(var(--stbc-dock-edge-inset, 2px) + var(--stbc-dock-icon-size, 16px) * 0.14) !important;
        }

        /* 底部管理齿轮与收起按钮作为次级工具入口，刻意弱化显眼度与尺寸，与主功能图标拉开层次 */
        #stbc-float-dock .stbc-dock-btn-collapse,
        #stbc-float-dock .stbc-dock-btn-manage {
            opacity: 0.24;
        }

        #stbc-float-dock:hover:not(.is-dragging) .stbc-dock-btn-collapse,
        #stbc-float-dock:hover:not(.is-dragging) .stbc-dock-btn-manage {
            opacity: 0.5;
        }

        #stbc-float-dock .stbc-dock-btn-collapse .stbc-dock-icon-wrap,
        #stbc-float-dock .stbc-dock-btn-manage .stbc-dock-icon-wrap {
            width: calc(var(--stbc-dock-icon-size, 18px) * 0.76);
            height: calc(var(--stbc-dock-icon-size, 18px) * 0.76);
        }

        #stbc-float-dock .stbc-dock-btn-collapse:hover,
        #stbc-float-dock .stbc-dock-btn-manage:hover,
        #stbc-float-dock .stbc-dock-btn-collapse:focus-visible,
        #stbc-float-dock .stbc-dock-btn-manage:focus-visible {
            opacity: 0.95 !important;
        }

        /* ==================== 点选拾取悬浮球模式 ==================== */
        #stbc-dock-picker-banner {
            position: fixed;
            top: 14px;
            left: 50%;
            transform: translateX(-50%);
            z-index: 100060;
            display: flex;
            align-items: center;
            gap: 10px;
            max-width: 92vw;
            padding: 9px 14px;
            border-radius: 999px;
            background: var(--bgm-panel-solid, #1e2128);
            color: var(--bgm-text, #eceef2);
            border: 1.5px solid var(--bgm-accent, #7aa2ff);
            box-shadow: 0 10px 28px rgba(0, 0, 0, 0.38);
            font-size: 13px;
            line-height: 1.3;
        }

        #stbc-dock-picker-banner button {
            padding: 4px 10px;
            border-radius: 999px;
            border: 1px solid var(--bgm-border, rgba(160, 168, 184, 0.4));
            background: var(--bgm-subtle-bg, rgba(255, 255, 255, 0.08));
            color: var(--bgm-text, #eceef2);
            cursor: pointer;
            font-size: 12px;
            white-space: nowrap;
        }

        #stbc-dock-picker-banner button:hover {
            border-color: var(--bgm-accent, #7aa2ff);
            color: var(--bgm-accent, #7aa2ff);
        }

        #stbc-dock-picker-highlight {
            position: fixed;
            z-index: 100055;
            pointer-events: none;
            border: 2px dashed var(--bgm-accent, #7aa2ff);
            background: var(--stbc-accent-soft, rgba(122, 162, 255, 0.18));
            border-radius: 10px;
            display: none;
            box-sizing: border-box;
            transition: left 0.08s ease, top 0.08s ease, width 0.08s ease, height 0.08s ease;
        }

        /* ==================== 独立「悬浮窗收纳管理」弹窗 ==================== */
        #stbc-dock-manager-overlay {
            position: fixed;
            inset: 0;
            z-index: 100040;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 12px;
            background: rgba(0, 0, 0, 0.46);
            box-sizing: border-box;
        }

        #stbc-dock-manager-dialog {
            width: 540px;
            max-width: 96vw;
            max-height: 88vh;
            display: flex;
            flex-direction: column;
            background: var(--bgm-panel-bg, #1f232b);
            color: var(--bgm-text, #eceef2);
            border: 1px solid var(--bgm-border, rgba(160, 168, 184, 0.35));
            border-radius: 16px;
            box-shadow: 0 18px 46px rgba(0, 0, 0, 0.42);
            overflow: hidden;
            box-sizing: border-box;
            font-size: 13px;
        }

        .stbc-dm-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding: 12px 14px;
            border-bottom: 1px solid var(--bgm-border, rgba(160, 168, 184, 0.25));
            background: var(--bgm-card-bg, rgba(255, 255, 255, 0.03));
            flex-shrink: 0;
        }

        .stbc-dm-title {
            display: flex;
            align-items: center;
            gap: 8px;
            font-size: 14.5px;
            font-weight: 700;
            min-width: 0;
        }

        .stbc-dm-title-icon {
            width: 18px;
            height: 18px;
            color: var(--bgm-accent, #7aa2ff);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
        }

        .stbc-dm-title-icon svg {
            width: 100%;
            height: 100%;
        }

        .stbc-dm-header-actions {
            display: flex;
            align-items: center;
            gap: 6px;
            flex-shrink: 0;
        }

        .stbc-dm-ui-mode-btn {
            padding: 4px 9px;
            border-radius: 999px;
            border: 1px solid var(--bgm-border, rgba(160, 168, 184, 0.35));
            background: var(--bgm-subtle-bg, rgba(255, 255, 255, 0.06));
            color: var(--bgm-text, #eceef2);
            font-size: 11.5px;
            cursor: pointer;
        }

        .stbc-dm-close-btn {
            width: 28px;
            height: 28px;
            border-radius: 50%;
            border: 1px solid var(--bgm-border, rgba(160, 168, 184, 0.35));
            background: var(--bgm-subtle-bg, rgba(255, 255, 255, 0.06));
            color: var(--bgm-text, #eceef2);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            font-size: 14px;
            line-height: 1;
        }

        .stbc-dm-close-btn:hover {
            border-color: var(--bgm-accent, #7aa2ff);
            color: var(--bgm-accent, #7aa2ff);
        }

        .stbc-dm-tabs {
            display: flex;
            gap: 6px;
            padding: 8px 14px 0;
            border-bottom: 1px solid var(--bgm-border, rgba(160, 168, 184, 0.2));
            flex-shrink: 0;
        }

        .stbc-dm-tab {
            padding: 7px 12px;
            border: 0;
            border-bottom: 2px solid transparent;
            background: transparent;
            color: var(--bgm-subtext, #9aa0ad);
            font-size: 13px;
            font-weight: 600;
            cursor: pointer;
            margin-bottom: -1px;
        }

        .stbc-dm-tab.is-active {
            color: var(--bgm-accent, #7aa2ff);
            border-bottom-color: var(--bgm-accent, #7aa2ff);
        }

        .stbc-dm-body {
            flex: 1;
            min-height: 0;
            overflow-y: auto;
            padding: 12px 14px 16px;
            display: flex;
            flex-direction: column;
            gap: 12px;
            -webkit-overflow-scrolling: touch;
        }

        .stbc-dm-card {
            background: var(--bgm-card-bg, rgba(255, 255, 255, 0.04));
            border: 1px solid var(--bgm-border, rgba(160, 168, 184, 0.24));
            border-radius: 12px;
            padding: 11px 12px;
            display: flex;
            flex-direction: column;
            gap: 9px;
        }

        .stbc-dm-card-title {
            font-size: 13px;
            font-weight: 700;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
        }

        .stbc-dm-hint {
            font-size: 11.5px;
            line-height: 1.5;
            color: var(--bgm-subtext, #9aa0ad);
        }

        .stbc-dm-btn-row {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
        }

        .stbc-dm-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            padding: 6px 12px;
            border-radius: 8px;
            border: 1px solid var(--bgm-border, rgba(160, 168, 184, 0.35));
            background: var(--bgm-subtle-bg, rgba(255, 255, 255, 0.06));
            color: var(--bgm-text, #eceef2);
            cursor: pointer;
            font-size: 12.5px;
            line-height: 1.25;
            transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
        }

        .stbc-dm-btn:hover {
            border-color: var(--bgm-accent, #7aa2ff);
            color: var(--bgm-accent, #7aa2ff);
        }

        .stbc-dm-btn.is-primary {
            background: var(--bgm-accent, #7aa2ff);
            border-color: var(--bgm-accent, #7aa2ff);
            color: var(--bgm-accent-fg, #ffffff);
            font-weight: 600;
        }

        .stbc-dm-btn.is-primary:hover {
            opacity: 0.92;
            color: var(--bgm-accent-fg, #ffffff);
        }

        .stbc-dm-btn.is-sm {
            padding: 4px 8px;
            font-size: 11.5px;
            border-radius: 6px;
        }

        .stbc-dm-btn.is-danger:hover {
            border-color: #e56b6f;
            color: #e56b6f;
        }

        .stbc-dm-seg {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 6px;
            padding: 4px;
            border-radius: 10px;
            background: var(--bgm-subtle-bg, rgba(255, 255, 255, 0.06));
            border: 1px solid var(--bgm-border, rgba(160, 168, 184, 0.24));
        }

        .stbc-dm-seg-btn {
            padding: 7px 8px;
            border-radius: 7px;
            border: 1px solid transparent;
            background: transparent;
            color: var(--bgm-subtext, #9aa0ad);
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            text-align: center;
        }

        .stbc-dm-seg-btn.is-active {
            background: var(--bgm-accent, #7aa2ff);
            color: var(--bgm-accent-fg, #ffffff);
        }

        .stbc-dm-device-bar {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 6px;
            padding: 4px;
            border-radius: 10px;
            background: var(--bgm-card-bg, rgba(255, 255, 255, 0.04));
            border: 1px solid var(--bgm-border, rgba(160, 168, 184, 0.24));
        }

        .stbc-dm-device-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            height: 32px;
            padding: 0 8px;
            border-radius: 7px;
            border: 1px solid transparent;
            background: transparent;
            color: var(--bgm-subtext, #9aa0ad);
            font-size: 12.5px;
            font-weight: 600;
            cursor: pointer;
            transition: background-color 0.15s ease, color 0.15s ease;
        }

        .stbc-dm-device-btn.is-active {
            background: var(--bgm-accent, #7aa2ff);
            color: var(--bgm-accent-fg, #ffffff);
        }

        .stbc-dm-now-tag {
            font-size: 10px;
            line-height: 1;
            padding: 2px 5px;
            border-radius: 999px;
            background: rgba(128, 128, 128, 0.22);
            color: inherit;
        }

        .stbc-dm-device-btn.is-active .stbc-dm-now-tag {
            background: rgba(255, 255, 255, 0.24);
        }

        .stbc-dm-list {
            display: flex;
            flex-direction: column;
            gap: 8px;
        }

        .stbc-dm-item {
            border: 1px solid var(--bgm-border, rgba(160, 168, 184, 0.24));
            border-radius: 10px;
            padding: 9px 10px;
            background: var(--bgm-panel-bg, rgba(0, 0, 0, 0.14));
            display: flex;
            flex-direction: column;
            gap: 8px;
        }

        .stbc-dm-item-top {
            display: flex;
            align-items: center;
            gap: 9px;
        }

        .stbc-dm-item-preview {
            width: 34px;
            height: 34px;
            border-radius: 9px;
            border: 1px solid var(--bgm-border, rgba(160, 168, 184, 0.3));
            background: var(--bgm-subtle-bg, rgba(255, 255, 255, 0.06));
            display: inline-flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
            color: var(--bgm-text, #eceef2);
            cursor: pointer;
        }

        .stbc-dm-item-preview .stbc-dock-icon-wrap {
            width: 18px;
            height: 18px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
        }

        .stbc-dm-item-preview svg {
            width: 100%;
            height: 100%;
        }

        .stbc-dm-item-meta {
            flex: 1;
            min-width: 0;
            display: flex;
            flex-direction: column;
            gap: 3px;
        }

        .stbc-dm-name-input {
            width: 100%;
            padding: 4px 8px;
            border-radius: 6px;
            border: 1px solid var(--bgm-border, rgba(160, 168, 184, 0.3));
            background: var(--bgm-input-bg, rgba(0, 0, 0, 0.2));
            color: var(--bgm-text, #eceef2);
            font-size: 12.5px;
            box-sizing: border-box;
        }

        .stbc-dm-item-sub {
            font-size: 11px;
            color: var(--bgm-subtext, #9aa0ad);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .stbc-dm-status-dot {
            display: inline-block;
            width: 6px;
            height: 6px;
            border-radius: 50%;
            margin-right: 5px;
            vertical-align: middle;
        }

        .stbc-dm-status-dot.is-on {
            background: #52c48c;
        }

        .stbc-dm-status-dot.is-off {
            background: #9aa0ad;
        }

        .stbc-dm-item-actions {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 5px;
        }

        .stbc-dm-icon-grid {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(36px, 1fr));
            gap: 6px;
            padding-top: 6px;
            border-top: 1px dashed var(--bgm-border, rgba(160, 168, 184, 0.26));
        }

        .stbc-dm-icon-cell {
            height: 34px;
            border-radius: 8px;
            border: 1px solid var(--bgm-border, rgba(160, 168, 184, 0.26));
            background: var(--bgm-subtle-bg, rgba(255, 255, 255, 0.05));
            color: var(--bgm-text, #eceef2);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            padding: 0;
        }

        .stbc-dm-icon-cell svg {
            width: 17px;
            height: 17px;
        }

        .stbc-dm-icon-cell.is-active {
            border-color: var(--bgm-accent, #7aa2ff);
            background: var(--stbc-accent-soft, rgba(122, 162, 255, 0.2));
            color: var(--bgm-accent, #7aa2ff);
        }

        .stbc-dm-setting-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            font-size: 12.5px;
        }

        .stbc-dm-slider-row {
            display: flex;
            flex-direction: column;
            gap: 5px;
        }

        .stbc-dm-slider-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            font-size: 12px;
        }

        .stbc-dm-slider-val {
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 11.5px;
            color: var(--bgm-accent, #7aa2ff);
        }

        .stbc-dm-slider-row input[type="range"] {
            width: 100%;
            accent-color: var(--bgm-accent, #7aa2ff);
            cursor: pointer;
        }

        .stbc-dm-switch {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            cursor: pointer;
            font-size: 12.5px;
        }

        .stbc-dm-empty {
            text-align: center;
            padding: 18px 10px;
            color: var(--bgm-subtext, #9aa0ad);
            font-size: 12.5px;
            line-height: 1.6;
        }

        @media (max-width: 600px) {
            #stbc-dock-manager-dialog {
                width: 96vw;
                max-height: 90vh;
                border-radius: 14px;
            }
            .stbc-dm-header {
                padding: 10px 12px;
            }
            .stbc-dm-body {
                padding: 10px 12px 14px;
            }
        }
    `;
    upsertSingleStyleTag(stDoc, FLOATING_DOCK_STYLE_ID, css);
}

export function removeFloatingDockStyles() {
    const stDoc = getStDoc();
    try {
        const el = stDoc.getElementById(FLOATING_DOCK_STYLE_ID);
        if (el && el.parentNode) el.parentNode.removeChild(el);
    } catch (e) {}
}
