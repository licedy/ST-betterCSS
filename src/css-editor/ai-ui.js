// CSS 编辑器 - AI 美化助手对话界面与无损实时预览对比控制器
import { getCustomCssTextarea, getJq, getStDoc, getStWin, notify } from '../shared/env.js';
import { escapeHtml, removeAllElementsById } from '../shared/utils.js';
import {
    applyParsedCssChanges,
    buildOpenAiMessages,
    compressImageFileToDataUrl,
    DEFAULT_AI_CONFIG,
    fetchAvailableModels,
    parseAiCssResponse,
    streamOpenAiCssChat,
} from './ai-engine.js';
import { checkBraces } from './codemirror.js';
import { FLOATING_BALL_ID, OVERLAY_ID, PANEL_ID } from './constants.js';
import { editorState } from './state.js';
import { saveSettings, triggerSave } from './storage.js';
import { readAndRenderCSS } from './visual-colors.js';

export const AI_PREVIEW_STYLE_ID = 'stbc-ai-css-preview';
export const AI_PREVIEW_BAR_ID = 'vce-ai-preview-bar';

const aiRuntime = {
    messages: [],
    pendingImageDataUrl: '',
    isSending: false,
    abortController: null,
    configOpen: false,
    activePreviewMsgId: null,
    previewShowingPatched: false,
    previewCss: '',
    fetchedModels: [],
    modelMenuOpen: false,
};

function createEmptyVariant() {
    return {
        rawText: '',
        parsed: null,
        patchResult: null,
        showCode: false,
        applied: false,
        undoCss: null,
        error: '',
    };
}

function getActiveVariant(msg) {
    if (!msg) return null;
    if (!Array.isArray(msg.variants) || msg.variants.length === 0) {
        const legacy = {
            rawText: msg.rawText || '',
            parsed: msg.parsed || null,
            patchResult: msg.patchResult || null,
            showCode: Boolean(msg.showCode),
            applied: Boolean(msg.applied),
            undoCss: typeof msg.undoCss === 'string' ? msg.undoCss : null,
            error: msg.error || '',
        };
        msg.variants = [legacy];
        msg.variantIndex = 0;
    }
    const idx = Math.max(0, Math.min(msg.variants.length - 1, Number(msg.variantIndex) || 0));
    msg.variantIndex = idx;
    return msg.variants[idx];
}

function getAiConfig() {
    const raw = (editorState.appSettings && editorState.appSettings.aiConfig) || {};
    return {
        ...DEFAULT_AI_CONFIG,
        ...raw,
    };
}

function saveAiConfig(patch) {
    if (!editorState.appSettings) editorState.appSettings = {};
    editorState.appSettings.aiConfig = {
        ...getAiConfig(),
        ...patch,
    };
    saveSettings();
}

function syncCachedModelsFromConfig() {
    if (aiRuntime.fetchedModels.length > 0) return;
    const cfg = getAiConfig();
    if (Array.isArray(cfg.cachedModels) && cfg.cachedModels.length > 0) {
        aiRuntime.fetchedModels = cfg.cachedModels.map((m) => String(m || '').trim()).filter(Boolean);
    }
}

function getCurrentLiveCssText() {
    if (editorState.codeEditorInstance) {
        return String(editorState.codeEditorInstance.getValue() || '');
    }
    const $native = getCustomCssTextarea();
    return $native.length ? String($native.val() || '') : '';
}

function writeCssToEditorAndSave(nextCss) {
    const stDoc = getStDoc();
    const $ = getJq();
    const $native = getCustomCssTextarea();
    if ($native.length) {
        $native.val(nextCss);
    }
    if (editorState.codeEditorInstance) {
        const scrollInfo = editorState.codeEditorInstance.getScrollInfo();
        editorState.codeEditorInstance.setValue(nextCss);
        editorState.codeEditorInstance.scrollTo(scrollInfo.left, scrollInfo.top);
        checkBraces(editorState.codeEditorInstance);
    }
    editorState.lastSyncedCss = nextCss;
    editorState.lastEditTime = Date.now();
    if ($ && $('#page-visual', stDoc).hasClass('active')) {
        readAndRenderCSS();
    }
    triggerSave();
}

/**
 * 控制 SillyTavern 原生 <style id="custom-style"> 与临时 AI 预览样式的无损切换
 */
function syncPreviewStyleDom() {
    const stDoc = getStDoc();
    const nativeStyle = stDoc.getElementById('custom-style');
    let previewStyle = stDoc.getElementById(AI_PREVIEW_STYLE_ID);

    if (!aiRuntime.activePreviewMsgId) {
        if (nativeStyle) nativeStyle.disabled = false;
        if (previewStyle && previewStyle.parentNode) previewStyle.parentNode.removeChild(previewStyle);
        removeAllElementsById(stDoc, AI_PREVIEW_BAR_ID);
        return;
    }

    if (!previewStyle) {
        previewStyle = stDoc.createElement('style');
        previewStyle.id = AI_PREVIEW_STYLE_ID;
        if (nativeStyle && nativeStyle.parentNode) {
            nativeStyle.parentNode.insertBefore(previewStyle, nativeStyle.nextSibling);
        } else {
            (stDoc.head || stDoc.documentElement).appendChild(previewStyle);
        }
    }

    previewStyle.textContent = aiRuntime.previewCss || '';
    if (aiRuntime.previewShowingPatched) {
        if (nativeStyle) nativeStyle.disabled = true;
        previewStyle.disabled = false;
    } else {
        if (nativeStyle) nativeStyle.disabled = false;
        previewStyle.disabled = true;
    }

    renderFloatingPreviewBar();
}

export function clearAiLivePreview() {
    aiRuntime.activePreviewMsgId = null;
    aiRuntime.previewShowingPatched = false;
    aiRuntime.previewCss = '';
    syncPreviewStyleDom();
    renderAiChatMessages(false);
}

function startOrTogglePreview(msgId) {
    const msg = aiRuntime.messages.find((m) => m.id === msgId);
    const variant = getActiveVariant(msg);
    if (!variant || !variant.patchResult || !variant.patchResult.ok) return;

    if (aiRuntime.activePreviewMsgId === msgId) {
        aiRuntime.previewShowingPatched = !aiRuntime.previewShowingPatched;
        aiRuntime.previewCss = variant.patchResult.nextCss;
    } else {
        aiRuntime.activePreviewMsgId = msgId;
        aiRuntime.previewCss = variant.patchResult.nextCss;
        aiRuntime.previewShowingPatched = true;
    }
    syncPreviewStyleDom();
    renderAiChatMessages(false);
}

function applyMessagePatch(msgId) {
    const msg = aiRuntime.messages.find((m) => m.id === msgId);
    const variant = getActiveVariant(msg);
    if (!variant || !variant.patchResult || !variant.patchResult.ok) return;

    const prevCss = getCurrentLiveCssText();
    variant.undoCss = prevCss;
    variant.applied = true;

    clearAiLivePreview();
    writeCssToEditorAndSave(variant.patchResult.nextCss);
    renderAiChatMessages(false);
    notify('success', '已写入并保存 AI 修改', 'AI 美化助手');
}

function undoMessagePatch(msgId) {
    const msg = aiRuntime.messages.find((m) => m.id === msgId);
    const variant = getActiveVariant(msg);
    if (!variant || typeof variant.undoCss !== 'string') return;

    clearAiLivePreview();
    writeCssToEditorAndSave(variant.undoCss);
    variant.applied = false;
    variant.undoCss = null;
    renderAiChatMessages(false);
    notify('info', '已撤回该次 AI 修改', 'AI 美化助手');
}

function switchMessageVariant(msgId, delta) {
    if (aiRuntime.isSending) return;
    const msg = aiRuntime.messages.find((m) => m.id === msgId);
    if (!msg || !Array.isArray(msg.variants) || msg.variants.length <= 1) return;

    const nextIdx = Math.max(0, Math.min(msg.variants.length - 1, (msg.variantIndex || 0) + delta));
    if (nextIdx === msg.variantIndex) return;
    msg.variantIndex = nextIdx;

    if (aiRuntime.activePreviewMsgId === msgId) {
        const nextVar = getActiveVariant(msg);
        if (nextVar && nextVar.patchResult && nextVar.patchResult.ok) {
            aiRuntime.previewCss = nextVar.patchResult.nextCss;
            syncPreviewStyleDom();
        } else {
            clearAiLivePreview();
        }
    }
    renderAiChatMessages(false);
}

/**
 * 预览开启且窗口最小化时，底部显示极简 A/B 对比条，直接对照真实酒馆界面
 */
export function renderFloatingPreviewBar() {
    const stDoc = getStDoc();
    const overlay = stDoc.getElementById(OVERLAY_ID);
    const isPanelVisible = overlay && overlay.classList.contains('vce-active');

    if (!aiRuntime.activePreviewMsgId || isPanelVisible) {
        removeAllElementsById(stDoc, AI_PREVIEW_BAR_ID);
        return;
    }

    let bar = stDoc.getElementById(AI_PREVIEW_BAR_ID);
    if (!bar) {
        bar = stDoc.createElement('div');
        bar.id = AI_PREVIEW_BAR_ID;
        (stDoc.body || stDoc.documentElement).appendChild(bar);
    }

    const showingNew = aiRuntime.previewShowingPatched;
    bar.innerHTML = `
        <span class="vce-ai-pbar-tag">${showingNew ? 'AI 预览中' : '当前原版'}</span>
        <button type="button" class="vce-ai-pbar-btn" data-pbar-action="toggle">${showingNew ? '看原版' : '看效果'}</button>
        <button type="button" class="vce-ai-pbar-btn is-primary" data-pbar-action="apply">应用</button>
        <button type="button" class="vce-ai-pbar-btn" data-pbar-action="restore">展开</button>
        <button type="button" class="vce-ai-pbar-close" data-pbar-action="exit" title="退出预览"><i class="fa-solid fa-xmark"></i></button>
    `;

    bar.onclick = (e) => {
        const btn = e.target.closest('[data-pbar-action]');
        if (!btn) return;
        e.stopPropagation();
        const act = btn.getAttribute('data-pbar-action');
        if (act === 'toggle') {
            aiRuntime.previewShowingPatched = !aiRuntime.previewShowingPatched;
            syncPreviewStyleDom();
        } else if (act === 'apply') {
            applyMessagePatch(aiRuntime.activePreviewMsgId);
        } else if (act === 'exit') {
            clearAiLivePreview();
        } else if (act === 'restore') {
            const ball = stDoc.getElementById(FLOATING_BALL_ID);
            if (ball) ball.classList.add('hidden');
            if (overlay) overlay.classList.add('vce-active');
            renderFloatingPreviewBar();
            renderAiChatMessages(false);
        }
    };
}

function formatSafeChatText(text = '') {
    const escaped = escapeHtml(String(text || '').trim());
    return escaped.replace(/\n/g, '<br>');
}

function renderModelDropdown(filterText = '') {
    const stDoc = getStDoc();
    const menu = stDoc.getElementById('vce-ai-model-menu');
    const dropBtn = stDoc.getElementById('vce-ai-model-drop-btn');
    const modelInp = stDoc.getElementById('vce-ai-model');
    if (!menu) return;

    syncCachedModelsFromConfig();
    const allModels = aiRuntime.fetchedModels || [];
    const currentVal = String(modelInp ? modelInp.value : getAiConfig().model || '').trim();
    const q = String(filterText || '').trim().toLowerCase();

    if (dropBtn) {
        dropBtn.classList.toggle('is-open', aiRuntime.modelMenuOpen);
        dropBtn.classList.toggle('has-models', allModels.length > 0);
    }

    if (!aiRuntime.modelMenuOpen) {
        menu.style.display = 'none';
        return;
    }

    menu.style.display = 'block';

    if (allModels.length === 0) {
        menu.innerHTML = `<div class="vce-ai-model-empty">暂无已拉取模型，请先点击右侧「拉取」或手动输入</div>`;
        return;
    }

    const filtered = q ? allModels.filter((id) => id.toLowerCase().includes(q)) : allModels;
    const headLabel = q
        ? `匹配 ${filtered.length} / ${allModels.length} 个模型`
        : `已拉取 ${allModels.length} 个模型（点选切换）`;

    if (filtered.length === 0) {
        menu.innerHTML = `
            <div class="vce-ai-model-menu-head">
                <span>${escapeHtml(headLabel)}</span>
                <button type="button" class="vce-ai-model-showall" data-model-act="show-all">显示全部</button>
            </div>
            <div class="vce-ai-model-empty">未匹配到列表项，可直接点「保存配置」使用自定义模型名</div>
        `;
        return;
    }

    const itemsHtml = filtered
        .map((id) => {
            const selected = id === currentVal;
            return `
                <button type="button" class="vce-ai-model-opt ${selected ? 'is-selected' : ''}" data-model-id="${escapeHtml(id)}">
                    <span class="vce-ai-model-opt-name">${escapeHtml(id)}</span>
                    ${selected ? '<i class="fa-solid fa-check"></i>' : ''}
                </button>
            `;
        })
        .join('');

    menu.innerHTML = `
        <div class="vce-ai-model-menu-head">
            <span>${escapeHtml(headLabel)}</span>
            ${q ? '<button type="button" class="vce-ai-model-showall" data-model-act="show-all">全部</button>' : ''}
        </div>
        <div class="vce-ai-model-opt-list">${itemsHtml}</div>
    `;

    if (!q && currentVal) {
        const activeEl = menu.querySelector('.vce-ai-model-opt.is-selected');
        if (activeEl && typeof activeEl.scrollIntoView === 'function') {
            activeEl.scrollIntoView({ block: 'nearest' });
        }
    }
}

function openModelDropdown(filterText = '') {
    aiRuntime.modelMenuOpen = true;
    renderModelDropdown(filterText);
}

function closeModelDropdown() {
    if (!aiRuntime.modelMenuOpen) return;
    aiRuntime.modelMenuOpen = false;
    renderModelDropdown('');
}

function renderAiHeaderAndConfig() {
    const stDoc = getStDoc();
    syncCachedModelsFromConfig();
    const cfg = getAiConfig();
    const modelPill = stDoc.getElementById('vce-ai-model-pill');
    if (modelPill) {
        const hasReady = Boolean(cfg.baseUrl && cfg.model);
        modelPill.textContent = hasReady ? cfg.model : '点击配置 API';
        modelPill.classList.toggle('is-unconfigured', !hasReady);
    }

    const cfgBox = stDoc.getElementById('vce-ai-config-box');
    if (cfgBox) {
        cfgBox.style.display = aiRuntime.configOpen ? 'flex' : 'none';
    }
    const cfgToggleBtn = stDoc.getElementById('vce-ai-cfg-toggle');
    if (cfgToggleBtn) {
        cfgToggleBtn.classList.toggle('is-active', aiRuntime.configOpen);
    }

    if (!aiRuntime.configOpen) {
        aiRuntime.modelMenuOpen = false;
    }

    const urlInput = stDoc.getElementById('vce-ai-base-url');
    const keyInput = stDoc.getElementById('vce-ai-api-key');
    const modelInput = stDoc.getElementById('vce-ai-model');
    const customInput = stDoc.getElementById('vce-ai-custom-prompt');
    const includeCssCheck = stDoc.getElementById('vce-ai-include-css');

    if (urlInput && urlInput !== stDoc.activeElement) urlInput.value = cfg.baseUrl || '';
    if (keyInput && keyInput !== stDoc.activeElement) keyInput.value = cfg.apiKey || '';
    if (modelInput && modelInput !== stDoc.activeElement) modelInput.value = cfg.model || '';
    if (customInput && customInput !== stDoc.activeElement) customInput.value = cfg.customInstruction || '';
    if (includeCssCheck) includeCssCheck.checked = cfg.includeCurrentCss !== false;

    renderModelDropdown('');
}

function renderPendingImageChip() {
    const stDoc = getStDoc();
    const wrap = stDoc.getElementById('vce-ai-attach-preview');
    if (!wrap) return;
    if (!aiRuntime.pendingImageDataUrl) {
        wrap.style.display = 'none';
        wrap.innerHTML = '';
        return;
    }
    wrap.style.display = 'flex';
    wrap.innerHTML = `
        <img src="${escapeHtml(aiRuntime.pendingImageDataUrl)}" alt="" class="vce-ai-attach-thumb">
        <span class="vce-ai-attach-label">已附带截图</span>
        <button type="button" class="vce-ai-attach-remove" id="vce-ai-attach-remove" title="移除图片"><i class="fa-solid fa-xmark"></i></button>
    `;
    const rmBtn = wrap.querySelector('#vce-ai-attach-remove');
    if (rmBtn) {
        rmBtn.addEventListener('click', () => {
            aiRuntime.pendingImageDataUrl = '';
            renderPendingImageChip();
        });
    }
}

function buildAssistantFooterHtml(msg, isError) {
    const total = Array.isArray(msg.variants) ? msg.variants.length : 1;
    const idx = Math.max(0, Math.min(total - 1, Number(msg.variantIndex) || 0));
    const disabledAttr = aiRuntime.isSending ? 'disabled' : '';

    const swipeHtml = total > 1
        ? `
            <div class="vce-ai-swipe-ctrl">
                <button type="button" class="vce-ai-swipe-btn" data-ai-act="prev-variant" data-msg-id="${escapeHtml(msg.id)}" ${idx <= 0 || aiRuntime.isSending ? 'disabled' : ''} title="上一版"><i class="fa-solid fa-chevron-left"></i></button>
                <span class="vce-ai-swipe-count">${idx + 1}/${total}</span>
                <button type="button" class="vce-ai-swipe-btn" data-ai-act="next-variant" data-msg-id="${escapeHtml(msg.id)}" ${idx >= total - 1 || aiRuntime.isSending ? 'disabled' : ''} title="下一版"><i class="fa-solid fa-chevron-right"></i></button>
            </div>
        `
        : '<span></span>';

    const rerollLabel = isError ? '重试' : '重roll';
    return `
        <div class="vce-ai-msg-foot">
            ${swipeHtml}
            <button type="button" class="vce-ai-foot-btn" data-ai-act="reroll" data-msg-id="${escapeHtml(msg.id)}" ${disabledAttr} title="重新生成本条回复">
                <i class="fa-solid fa-rotate-right"></i> ${rerollLabel}
            </button>
        </div>
    `;
}

function renderAiChatMessages(autoScroll = true) {
    const stDoc = getStDoc();
    const listEl = stDoc.getElementById('vce-ai-chat-list');
    if (!listEl) return;

    const prevScrollTop = listEl.scrollTop;

    if (aiRuntime.messages.length === 0) {
        listEl.innerHTML = `
            <div class="vce-ai-empty">
                <div class="vce-ai-empty-icon"><i class="fa-solid fa-wand-magic-sparkles"></i></div>
                <div class="vce-ai-empty-title">AI 美化助手</div>
                <div class="vce-ai-quick-chips">
                    <button type="button" class="vce-ai-chip" data-prompt="把对话气泡改成柔和的磨砂圆角卡片，稍微留一点呼吸间距">磨砂圆角气泡</button>
                    <button type="button" class="vce-ai-chip" data-prompt="把底部输入框改成更简约的悬浮胶囊样式，边框淡一点">简约悬浮输入框</button>
                    <button type="button" class="vce-ai-chip" data-prompt="帮我检查当前 CSS 在手机端有没有容易溢出的地方并优化">优化手机排版</button>
                </div>
            </div>
        `;
        return;
    }

    const html = aiRuntime.messages
        .map((msg) => {
            if (msg.role === 'user') {
                const imgHtml = msg.imageDataUrl
                    ? `<img class="vce-ai-msg-img" src="${escapeHtml(msg.imageDataUrl)}" alt="">`
                    : '';
                return `
                    <div class="vce-ai-msg is-user">
                        <div class="vce-ai-bubble">
                            ${imgHtml}
                            ${msg.text ? `<div class="vce-ai-msg-text">${formatSafeChatText(msg.text)}</div>` : ''}
                        </div>
                    </div>
                `;
            }

            const variant = getActiveVariant(msg) || createEmptyVariant();

            if (msg.streaming) {
                const previewText = variant.rawText
                    ? formatSafeChatText(variant.rawText.slice(0, 1200) + (variant.rawText.length > 1200 ? '\n...' : ''))
                    : '<span class="vce-ai-typing">正在分析美化代码...</span>';
                const total = Array.isArray(msg.variants) ? msg.variants.length : 1;
                const badge = total > 1
                    ? `<div class="vce-ai-rolling-tag">正在重roll（第 ${msg.variantIndex + 1} 版）...</div>`
                    : '';
                return `
                    <div class="vce-ai-msg is-assistant">
                        <div class="vce-ai-bubble">
                            ${badge}
                            <div class="vce-ai-msg-text">${previewText}</div>
                        </div>
                    </div>
                `;
            }

            if (variant.error) {
                return `
                    <div class="vce-ai-msg is-assistant">
                        <div class="vce-ai-bubble is-error">
                            <div class="vce-ai-msg-text"><i class="fa-solid fa-triangle-exclamation"></i> ${escapeHtml(variant.error)}</div>
                            ${buildAssistantFooterHtml(msg, true)}
                        </div>
                    </div>
                `;
            }

            const parsed = variant.parsed;
            const patchRes = variant.patchResult;
            const bodyText = (parsed && parsed.explanation) || (!patchRes ? variant.rawText : '已生成 CSS 修改方案');

            let patchCardHtml = '';
            if (parsed && parsed.hasCodeChanges && patchRes) {
                const isThisPreview = aiRuntime.activePreviewMsgId === msg.id;
                const showingPatched = isThisPreview && aiRuntime.previewShowingPatched;
                const previewBtnText = isThisPreview
                    ? (showingPatched ? '对比原版' : '查看预览')
                    : '预览效果';
                const previewBtnCls = isThisPreview && showingPatched ? 'is-active' : '';

                const applyBtnsHtml = variant.applied
                    ? `
                        <span class="vce-ai-applied-tag"><i class="fa-solid fa-check"></i> 已应用</span>
                        ${typeof variant.undoCss === 'string' ? `<button type="button" class="vce-ai-act-btn" data-ai-act="undo" data-msg-id="${escapeHtml(msg.id)}">撤回</button>` : ''}
                    `
                    : (patchRes.ok
                        ? `
                            <button type="button" class="vce-ai-act-btn ${previewBtnCls}" data-ai-act="preview" data-msg-id="${escapeHtml(msg.id)}">
                                <i class="fa-regular fa-eye"></i> ${previewBtnText}
                            </button>
                            <button type="button" class="vce-ai-act-btn is-primary" data-ai-act="apply" data-msg-id="${escapeHtml(msg.id)}">
                                <i class="fa-solid fa-check"></i> 应用保存
                            </button>
                        `
                        : '');

                const minimizeTipBtn = isThisPreview && showingPatched
                    ? `<button type="button" class="vce-ai-act-btn" data-ai-act="peek" data-msg-id="${escapeHtml(msg.id)}" title="收起窗口对照酒馆画面"><i class="fa-solid fa-down-left-and-up-right-to-center"></i> 看画面</button>`
                    : '';

                patchCardHtml = `
                    <div class="vce-ai-patch-card ${patchRes.ok ? '' : 'is-warn'}">
                        <div class="vce-ai-patch-head">
                            <span class="vce-ai-patch-status">${escapeHtml(patchRes.summaryLabel)}</span>
                            <button type="button" class="vce-ai-code-toggle" data-ai-act="code" data-msg-id="${escapeHtml(msg.id)}">
                                ${variant.showCode ? '收起代码' : '代码'}
                            </button>
                        </div>
                        <div class="vce-ai-patch-actions">
                            ${applyBtnsHtml}
                            ${minimizeTipBtn}
                        </div>
                        ${variant.showCode ? `<pre class="vce-ai-code-pre">${escapeHtml(parsed.codePreview || '')}</pre>` : ''}
                    </div>
                `;
            }

            return `
                <div class="vce-ai-msg is-assistant">
                    <div class="vce-ai-bubble">
                        <div class="vce-ai-msg-text">${formatSafeChatText(bodyText)}</div>
                        ${patchCardHtml}
                        ${buildAssistantFooterHtml(msg, false)}
                    </div>
                </div>
            `;
        })
        .join('');

    listEl.innerHTML = html;
    if (autoScroll) {
        listEl.scrollTop = listEl.scrollHeight;
    } else {
        listEl.scrollTop = prevScrollTop;
    }
}

function updateSendButtonState() {
    const stDoc = getStDoc();
    const btn = stDoc.getElementById('vce-ai-send-btn');
    if (!btn) return;
    if (aiRuntime.isSending) {
        btn.classList.add('is-stop');
        btn.innerHTML = '<i class="fa-solid fa-stop"></i>';
        btn.title = '停止生成';
    } else {
        btn.classList.remove('is-stop');
        btn.innerHTML = '<i class="fa-solid fa-paper-plane"></i>';
        btn.title = '发送';
    }
}

async function runAssistantStream({
    assistantMsg,
    variant,
    baseCss,
    historyForApi,
    userText,
    imageDataUrl,
    temperature = 0.35,
    autoScroll = true,
}) {
    const cfg = getAiConfig();
    assistantMsg.streaming = true;
    aiRuntime.isSending = true;
    aiRuntime.abortController = new AbortController();
    updateSendButtonState();
    renderAiChatMessages(autoScroll);

    try {
        const apiMessages = buildOpenAiMessages({
            currentCss: baseCss,
            history: historyForApi,
            userText,
            imageDataUrl,
            customInstruction: cfg.customInstruction,
            includeCurrentCss: cfg.includeCurrentCss !== false,
        });

        let lastPaint = 0;
        const fullText = await streamOpenAiCssChat({
            config: cfg,
            messages: apiMessages,
            temperature,
            signal: aiRuntime.abortController.signal,
            onDelta: (partial) => {
                variant.rawText = partial;
                const now = Date.now();
                if (now - lastPaint > 90) {
                    lastPaint = now;
                    renderAiChatMessages(autoScroll);
                }
            },
        });

        assistantMsg.streaming = false;
        variant.rawText = fullText || '';
        const parsed = parseAiCssResponse(variant.rawText);
        variant.parsed = parsed;
        if (parsed.hasCodeChanges) {
            variant.patchResult = applyParsedCssChanges(baseCss, parsed);
        }
    } catch (err) {
        assistantMsg.streaming = false;
        if (err && err.name === 'AbortError') {
            if (!variant.rawText) {
                variant.error = '已取消生成';
            } else {
                const parsed = parseAiCssResponse(variant.rawText);
                variant.parsed = parsed;
                if (parsed.hasCodeChanges) {
                    variant.patchResult = applyParsedCssChanges(baseCss, parsed);
                }
            }
        } else {
            variant.error = err?.message || '请求失败';
        }
    } finally {
        aiRuntime.isSending = false;
        aiRuntime.abortController = null;
        updateSendButtonState();
        renderAiChatMessages(autoScroll);
    }
}

function buildApiHistoryFromMessages(msgList) {
    return (msgList || [])
        .filter((m) => {
            if (!m || m.streaming) return false;
            if (m.role === 'assistant') {
                const v = getActiveVariant(m);
                return Boolean(v && !v.error && v.rawText);
            }
            return m.role === 'user';
        })
        .map((m) => ({
            role: m.role,
            content: m.role === 'user' ? (m.text || '[附带截图]') : (getActiveVariant(m)?.rawText || ''),
        }));
}

async function handleSendPrompt(overridePrompt = '') {
    const stDoc = getStDoc();
    if (aiRuntime.isSending) {
        if (aiRuntime.abortController) {
            try { aiRuntime.abortController.abort(); } catch (e) {}
        }
        return;
    }

    const cfg = getAiConfig();
    if (!cfg.baseUrl || !cfg.model) {
        aiRuntime.configOpen = true;
        renderAiHeaderAndConfig();
        notify('warning', '请先填写 API 地址和模型名', 'AI 美化助手');
        return;
    }

    const inputEl = stDoc.getElementById('vce-ai-input');
    const userText = String(overridePrompt || (inputEl ? inputEl.value : '') || '').trim();
    const imageDataUrl = aiRuntime.pendingImageDataUrl || '';
    if (!userText && !imageDataUrl) return;

    if (inputEl && !overridePrompt) {
        inputEl.value = '';
        inputEl.style.height = 'auto';
    }
    aiRuntime.pendingImageDataUrl = '';
    renderPendingImageChip();

    // 以当前真实 CSS（若正在预览某版，则以当前预览 CSS 为基准以便无缝连续追问）作为基准
    const baseCss = aiRuntime.activePreviewMsgId && aiRuntime.previewShowingPatched && aiRuntime.previewCss
        ? aiRuntime.previewCss
        : getCurrentLiveCssText();

    const historyForApi = buildApiHistoryFromMessages(aiRuntime.messages);

    const userMsgId = 'u_' + Date.now();
    const assistantMsgId = 'a_' + (Date.now() + 1);
    aiRuntime.messages.push({
        id: userMsgId,
        role: 'user',
        text: userText,
        imageDataUrl,
    });
    const firstVariant = createEmptyVariant();
    const assistantMsg = {
        id: assistantMsgId,
        role: 'assistant',
        baseCss,
        streaming: true,
        variants: [firstVariant],
        variantIndex: 0,
    };
    aiRuntime.messages.push(assistantMsg);

    await runAssistantStream({
        assistantMsg,
        variant: firstVariant,
        baseCss,
        historyForApi,
        userText,
        imageDataUrl,
        temperature: 0.35,
        autoScroll: true,
    });
}

async function handleRerollMessage(msgId) {
    if (aiRuntime.isSending) return;

    const cfg = getAiConfig();
    if (!cfg.baseUrl || !cfg.model) {
        aiRuntime.configOpen = true;
        renderAiHeaderAndConfig();
        notify('warning', '请先填写 API 地址和模型名', 'AI 美化助手');
        return;
    }

    const msgIndex = aiRuntime.messages.findIndex((m) => m.id === msgId);
    if (msgIndex === -1) return;
    const assistantMsg = aiRuntime.messages[msgIndex];
    if (assistantMsg.role !== 'assistant') return;

    // 找到紧邻该回复前的用户消息
    let userIndex = -1;
    for (let i = msgIndex - 1; i >= 0; i--) {
        if (aiRuntime.messages[i] && aiRuntime.messages[i].role === 'user') {
            userIndex = i;
            break;
        }
    }
    if (userIndex === -1) {
        notify('warning', '未找到对应的提问内容，无法重roll', 'AI 美化助手');
        return;
    }

    const userMsg = aiRuntime.messages[userIndex];
    const historyForApi = buildApiHistoryFromMessages(aiRuntime.messages.slice(0, userIndex));

    if (aiRuntime.activePreviewMsgId === msgId) {
        clearAiLivePreview();
    }

    const baseCss = typeof assistantMsg.baseCss === 'string'
        ? assistantMsg.baseCss
        : getCurrentLiveCssText();
    assistantMsg.baseCss = baseCss;

    const curVariant = getActiveVariant(assistantMsg);
    let targetVariant;
    if (curVariant && curVariant.error && !curVariant.rawText) {
        // 报错/空白取消槽位原地重试，不留空版本
        targetVariant = createEmptyVariant();
        assistantMsg.variants[assistantMsg.variantIndex] = targetVariant;
    } else {
        targetVariant = createEmptyVariant();
        assistantMsg.variants.push(targetVariant);
        assistantMsg.variantIndex = assistantMsg.variants.length - 1;
    }

    const isLastMessage = msgIndex === aiRuntime.messages.length - 1;
    await runAssistantStream({
        assistantMsg,
        variant: targetVariant,
        baseCss,
        historyForApi,
        userText: userMsg.text || '',
        imageDataUrl: userMsg.imageDataUrl || '',
        temperature: 0.55,
        autoScroll: isLastMessage,
    });
}

function readConfigFormInputs() {
    const stDoc = getStDoc();
    const $ = getJq();
    return {
        baseUrl: String($('#vce-ai-base-url', stDoc).val() || '').trim(),
        apiKey: String($('#vce-ai-api-key', stDoc).val() || '').trim(),
        model: String($('#vce-ai-model', stDoc).val() || '').trim(),
        customInstruction: String($('#vce-ai-custom-prompt', stDoc).val() || '').trim(),
        includeCurrentCss: Boolean($('#vce-ai-include-css', stDoc).prop('checked')),
    };
}

export function buildAiTabPageHtml() {
    return `
        <div id="page-ai" class="tab-page">
            <div class="vce-ai-topbar">
                <button type="button" class="vce-ai-model-pill" id="vce-ai-model-pill" title="配置外部 OpenAI 兼容接口">点击配置 API</button>
                <div class="vce-ai-top-actions">
                    <button type="button" class="vce-ai-mini-btn" id="vce-ai-cfg-toggle" title="API 设置"><i class="fa-solid fa-sliders"></i> 接口</button>
                    <button type="button" class="vce-ai-mini-btn" id="vce-ai-new-chat" title="清空对话"><i class="fa-solid fa-broom"></i> 新对话</button>
                </div>
            </div>

            <div class="vce-ai-config-box" id="vce-ai-config-box" style="display:none;">
                <div class="vce-ai-cfg-row">
                    <label>接口地址</label>
                    <input type="text" id="vce-ai-base-url" class="vce-ai-cfg-input" placeholder="https://api.openai.com/v1" autocomplete="off">
                </div>
                <div class="vce-ai-cfg-row">
                    <label>API Key</label>
                    <div class="vce-ai-key-wrap">
                        <input type="password" id="vce-ai-api-key" class="vce-ai-cfg-input" placeholder="sk-..." autocomplete="off">
                        <button type="button" class="vce-ai-icon-inline" id="vce-ai-key-eye" title="显示/隐藏"><i class="fa-regular fa-eye"></i></button>
                    </div>
                </div>
                <div class="vce-ai-cfg-row">
                    <label>模型名称</label>
                    <div class="vce-ai-key-wrap vce-ai-model-wrap">
                        <div class="vce-ai-model-combo" id="vce-ai-model-combo">
                            <input type="text" id="vce-ai-model" class="vce-ai-cfg-input vce-ai-model-input" placeholder="如 gpt-4o / claude-sonnet-4" autocomplete="off">
                            <button type="button" class="vce-ai-model-drop-btn" id="vce-ai-model-drop-btn" title="展开/收起模型列表">
                                <i class="fa-solid fa-chevron-down"></i>
                            </button>
                            <div class="vce-ai-model-menu" id="vce-ai-model-menu" style="display:none;"></div>
                        </div>
                        <button type="button" class="vce-ai-fetch-btn" id="vce-ai-fetch-models">拉取</button>
                    </div>
                </div>
                <div class="vce-ai-cfg-row">
                    <label>附加要求</label>
                    <input type="text" id="vce-ai-custom-prompt" class="vce-ai-cfg-input" placeholder="选填，如：偏爱柔和圆角、尽量不改字体大小">
                </div>
                <div class="vce-ai-cfg-foot">
                    <label class="vce-ai-check">
                        <input type="checkbox" id="vce-ai-include-css" checked>
                        <span>自动附带当前 CSS</span>
                    </label>
                    <button type="button" class="vce-ai-save-cfg-btn" id="vce-ai-save-cfg">保存配置</button>
                </div>
            </div>

            <div class="vce-ai-chat-list" id="vce-ai-chat-list"></div>

            <div class="vce-ai-composer-wrap">
                <div class="vce-ai-attach-preview" id="vce-ai-attach-preview" style="display:none;"></div>
                <div class="vce-ai-composer">
                    <button type="button" class="vce-ai-tool-icon" id="vce-ai-attach-btn" title="发送截图参考"><i class="fa-regular fa-image"></i></button>
                    <input type="file" id="vce-ai-image-input" accept="image/*" style="display:none;">
                    <textarea id="vce-ai-input" class="vce-ai-input" rows="1" placeholder="描述要改的效果，可粘贴或传截图..."></textarea>
                    <button type="button" class="vce-ai-send-btn" id="vce-ai-send-btn" title="发送"><i class="fa-solid fa-paper-plane"></i></button>
                </div>
            </div>
        </div>
    `;
}

export function onOpenAiTab() {
    syncCachedModelsFromConfig();
    const cfg = getAiConfig();
    if (!cfg.baseUrl || !cfg.model) {
        aiRuntime.configOpen = true;
    }
    renderAiHeaderAndConfig();
    renderPendingImageChip();
    renderAiChatMessages(false);
    updateSendButtonState();
}

export function bindAiAssistantEvents() {
    const stDoc = getStDoc();
    const $ = getJq();
    if (!$) return;
    const $panel = $(`#${PANEL_ID}`, stDoc);

    const toggleConfig = () => {
        aiRuntime.configOpen = !aiRuntime.configOpen;
        if (!aiRuntime.configOpen) aiRuntime.modelMenuOpen = false;
        renderAiHeaderAndConfig();
    };

    $panel.off('click.vceAi', '#vce-ai-model-pill, #vce-ai-cfg-toggle').on('click.vceAi', '#vce-ai-model-pill, #vce-ai-cfg-toggle', (e) => {
        e.stopPropagation();
        toggleConfig();
    });

    $panel.off('click.vceAiKeyEye', '#vce-ai-key-eye').on('click.vceAiKeyEye', '#vce-ai-key-eye', function (e) {
        e.stopPropagation();
        const keyInp = stDoc.getElementById('vce-ai-api-key');
        if (!keyInp) return;
        const show = keyInp.type === 'password';
        keyInp.type = show ? 'text' : 'password';
        $(this).find('i').attr('class', show ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye');
    });

    // 模型下拉箭头的展开/收起（始终展示完整列表，不受当前已填模型名过滤）
    $panel.off('click.vceAiModelDrop', '#vce-ai-model-drop-btn').on('click.vceAiModelDrop', '#vce-ai-model-drop-btn', (e) => {
        e.stopPropagation();
        syncCachedModelsFromConfig();
        if (aiRuntime.modelMenuOpen) {
            closeModelDropdown();
            return;
        }
        if (aiRuntime.fetchedModels.length === 0) {
            const baseUrl = String($('#vce-ai-base-url', stDoc).val() || '').trim();
            if (baseUrl) {
                $('#vce-ai-fetch-models', stDoc).trigger('click');
                return;
            }
        }
        openModelDropdown('');
    });

    // 点击/聚焦模型输入框时自动展开全部已拉取模型，避免原生 datalist 只显示当前匹配 1 条的问题
    $panel.off('focus.vceAiModelInp click.vceAiModelInp', '#vce-ai-model').on('focus.vceAiModelInp click.vceAiModelInp', '#vce-ai-model', (e) => {
        e.stopPropagation();
        syncCachedModelsFromConfig();
        if (aiRuntime.fetchedModels.length > 0 && !aiRuntime.modelMenuOpen) {
            openModelDropdown('');
        }
    });

    // 主动输入关键词时才按输入内容实时过滤
    $panel.off('input.vceAiModelFilter', '#vce-ai-model').on('input.vceAiModelFilter', '#vce-ai-model', function () {
        syncCachedModelsFromConfig();
        if (aiRuntime.fetchedModels.length > 0) {
            openModelDropdown(String(this.value || ''));
        }
    });

    $panel.off('keydown.vceAiModelEsc', '#vce-ai-model').on('keydown.vceAiModelEsc', '#vce-ai-model', (e) => {
        if (e.key === 'Escape' && aiRuntime.modelMenuOpen) {
            e.stopPropagation();
            closeModelDropdown();
        }
    });

    // 点击模型下拉项
    $panel.off('click.vceAiModelMenu', '#vce-ai-model-menu').on('click.vceAiModelMenu', '#vce-ai-model-menu', (e) => {
        e.stopPropagation();
        const showAllBtn = e.target.closest('[data-model-act="show-all"]');
        if (showAllBtn) {
            renderModelDropdown('');
            return;
        }
        const opt = e.target.closest('.vce-ai-model-opt');
        if (!opt) return;
        const modelId = opt.getAttribute('data-model-id') || '';
        const modelInp = stDoc.getElementById('vce-ai-model');
        if (modelInp) modelInp.value = modelId;
        closeModelDropdown();
        // 点选后立即同步保存配置，切换模型即选即用，同时更新顶栏模型徽章
        const formCfg = readConfigFormInputs();
        saveAiConfig({
            ...formCfg,
            model: modelId,
            cachedModels: aiRuntime.fetchedModels.slice(0, 300),
        });
        renderAiHeaderAndConfig();
    });

    // 点击面板其他区域关闭模型下拉框
    $panel.off('click.vceAiModelOutside').on('click.vceAiModelOutside', (e) => {
        if (!aiRuntime.modelMenuOpen) return;
        if (e.target && e.target.closest && e.target.closest('#vce-ai-model-combo, #vce-ai-fetch-models')) return;
        closeModelDropdown();
    });

    $panel.off('click.vceAiModels', '#vce-ai-fetch-models').on('click.vceAiModels', '#vce-ai-fetch-models', async function (e) {
        e.stopPropagation();
        const $btn = $(this);
        const baseUrl = String($('#vce-ai-base-url', stDoc).val() || '').trim();
        const apiKey = String($('#vce-ai-api-key', stDoc).val() || '').trim();
        if (!baseUrl) {
            notify('warning', '请先填写接口地址', 'AI 美化助手');
            return;
        }
        $btn.prop('disabled', true).text('...');
        try {
            const models = await fetchAvailableModels(baseUrl, apiKey);
            aiRuntime.fetchedModels = models;
            saveAiConfig({ cachedModels: models.slice(0, 300) });
            const modelInp = stDoc.getElementById('vce-ai-model');
            if (models.length > 0 && modelInp && !modelInp.value.trim()) {
                modelInp.value = models[0];
            }
            if (models.length > 0) {
                openModelDropdown('');
                notify('success', `已拉取 ${models.length} 个模型，请直接点选`, 'AI 美化助手');
            } else {
                closeModelDropdown();
                notify('warning', '未返回模型列表，请手动输入模型名', 'AI 美化助手');
            }
        } catch (err) {
            notify('warning', err?.message || '拉取模型失败', 'AI 美化助手');
        } finally {
            $btn.prop('disabled', false).text('拉取');
        }
    });

    $panel.off('click.vceAiSaveCfg', '#vce-ai-save-cfg').on('click.vceAiSaveCfg', '#vce-ai-save-cfg', (e) => {
        e.stopPropagation();
        const formCfg = readConfigFormInputs();
        saveAiConfig({
            ...formCfg,
            cachedModels: aiRuntime.fetchedModels.slice(0, 300),
        });
        aiRuntime.configOpen = false;
        aiRuntime.modelMenuOpen = false;
        renderAiHeaderAndConfig();
        notify('success', 'AI 接口配置已保存', 'AI 美化助手');
    });

    $panel.off('click.vceAiNew', '#vce-ai-new-chat').on('click.vceAiNew', '#vce-ai-new-chat', (e) => {
        e.stopPropagation();
        if (aiRuntime.abortController) {
            try { aiRuntime.abortController.abort(); } catch (err) {}
        }
        aiRuntime.messages = [];
        aiRuntime.pendingImageDataUrl = '';
        clearAiLivePreview();
        renderPendingImageChip();
        renderAiChatMessages(true);
    });

    $panel.off('click.vceAiAttach', '#vce-ai-attach-btn').on('click.vceAiAttach', '#vce-ai-attach-btn', (e) => {
        e.stopPropagation();
        $('#vce-ai-image-input', stDoc).click();
    });

    $panel.off('change.vceAiImg', '#vce-ai-image-input').on('change.vceAiImg', '#vce-ai-image-input', async function (e) {
        const file = e.target.files && e.target.files[0];
        $(this).val('');
        if (!file) return;
        try {
            aiRuntime.pendingImageDataUrl = await compressImageFileToDataUrl(file, 1280);
            renderPendingImageChip();
        } catch (err) {
            notify('warning', err?.message || '图片处理失败', 'AI 美化助手');
        }
    });

    $panel.off('paste.vceAiPaste', '#vce-ai-input').on('paste.vceAiPaste', '#vce-ai-input', async (e) => {
        const items = e.originalEvent?.clipboardData?.items;
        if (!items) return;
        for (const item of items) {
            if (item.type && item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) {
                    e.preventDefault();
                    try {
                        aiRuntime.pendingImageDataUrl = await compressImageFileToDataUrl(file, 1280);
                        renderPendingImageChip();
                    } catch (err) {}
                    break;
                }
            }
        }
    });

    $panel.off('input.vceAiGrow', '#vce-ai-input').on('input.vceAiGrow', '#vce-ai-input', function () {
        this.style.height = 'auto';
        this.style.height = Math.min(110, this.scrollHeight) + 'px';
    });

    $panel.off('keydown.vceAiEnter', '#vce-ai-input').on('keydown.vceAiEnter', '#vce-ai-input', (e) => {
        const stWin = getStWin();
        const isDesktop = (stWin.innerWidth || 1024) > 768;
        if (isDesktop && e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSendPrompt();
        }
    });

    $panel.off('click.vceAiSend', '#vce-ai-send-btn').on('click.vceAiSend', '#vce-ai-send-btn', (e) => {
        e.stopPropagation();
        handleSendPrompt();
    });

    $panel.off('click.vceAiList', '#vce-ai-chat-list').on('click.vceAiList', '#vce-ai-chat-list', (e) => {
        const chip = e.target.closest('.vce-ai-chip');
        if (chip) {
            const p = chip.getAttribute('data-prompt') || '';
            if (p) handleSendPrompt(p);
            return;
        }
        const actBtn = e.target.closest('[data-ai-act]');
        if (!actBtn || actBtn.disabled) return;
        e.stopPropagation();
        const act = actBtn.getAttribute('data-ai-act');
        const msgId = actBtn.getAttribute('data-msg-id');
        const msg = aiRuntime.messages.find((m) => m.id === msgId);
        if (!msg) return;
        const variant = getActiveVariant(msg);

        if (act === 'preview') {
            startOrTogglePreview(msgId);
        } else if (act === 'apply') {
            applyMessagePatch(msgId);
        } else if (act === 'undo') {
            undoMessagePatch(msgId);
        } else if (act === 'code') {
            if (variant) variant.showCode = !variant.showCode;
            renderAiChatMessages(false);
        } else if (act === 'reroll') {
            handleRerollMessage(msgId);
        } else if (act === 'prev-variant') {
            switchMessageVariant(msgId, -1);
        } else if (act === 'next-variant') {
            switchMessageVariant(msgId, 1);
        } else if (act === 'peek') {
            // 最小化面板并弹出底部极简预览对比条
            const overlay = stDoc.getElementById(OVERLAY_ID);
            const ball = stDoc.getElementById(FLOATING_BALL_ID);
            if (overlay) overlay.classList.remove('vce-active');
            if (ball) ball.classList.remove('hidden');
            renderFloatingPreviewBar();
        }
    });
}

export function teardownAiAssistantRuntime() {
    if (aiRuntime.abortController) {
        try { aiRuntime.abortController.abort(); } catch (e) {}
    }
    aiRuntime.abortController = null;
    aiRuntime.isSending = false;
    aiRuntime.modelMenuOpen = false;
    clearAiLivePreview();
}
