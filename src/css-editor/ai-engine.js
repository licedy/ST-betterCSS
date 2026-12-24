// CSS 编辑器 - AI 美化助手核心引擎（Base64 剥离还原、精准局部补丁、OpenAI 兼容流式请求与识图压缩）
import { getStDoc, getStWin } from '../shared/env.js';

export const DEFAULT_AI_CONFIG = {
    baseUrl: '',
    apiKey: '',
    model: '',
    customInstruction: '',
    includeCurrentCss: true,
    cachedModels: [],
};

export const DEFAULT_ST_CSS_SYSTEM_PROMPT = `你是 SillyTavern（酒馆）前端界面美化与 CSS 专家助手。用户正在实时调试自己的酒馆自定义 CSS 美化主题。

【SillyTavern 常见核心结构参考】
- 对话区：#chat、.mes（单条消息）、.mes[is_user="true"] / .mes[is_user="false"]、.mes_block、.mes_text、.name_text、.ch_name、.avatar / .avatar img、.mes_buttons、.mes_reasoning（思维链）
- 输入区与顶栏：#send_form、#send_textarea、#form_sheld、#top-bar、#top-settings-holder、#sheld、.drawer-content
- 常用主题变量：--SmartThemeBodyColor、--SmartThemeEmColor、--SmartThemeUnderlineColor、--SmartThemeQuoteColor、--SmartThemeShadowColor、--SmartThemeChatTintColor、--SmartThemeBlurTintColor、--SmartThemeBorderColor、--SmartThemeUserMesBlurTintColor、--SmartThemeBotMesBlurTintColor

【输出规范（非常重要）】
1. 先用 1~3 句简洁中文说明你修改了哪些部位与效果，不要写冗长废话。
2. 优先使用局部补丁格式 \`\`\`css-patch 输出精准替换，减少改动范围、避免破坏原美化其它样式：
\`\`\`css-patch
<<<<<<< SEARCH
原 CSS 中连续完整的片段（保持原文）
=======
修改后的 CSS 片段
>>>>>>> REPLACE
\`\`\`
3. 如果只是新增规则或做局部覆盖（不需要定位原代码），使用 \`\`\`css-append 代码块输出要追加到末尾的 CSS 规则即可；必要时可在同一回复里同时使用多个 SEARCH/REPLACE 块或 css-append 块。
4. 代码中的 /*__STBC_DATA_数字__*/ 是自动折叠的超长图片/字体占位符，严禁修改、删除或编造这类占位符，如出现在替换块中请原样保留。
5. 确保输出合法 CSS，括号完整闭合，移动端与桌面端视觉自然协调。`;

/**
 * 剥离超长 Base64 / SVG Data URI，显著节省 Token 并防止 AI 误改破坏贴图
 */
export function stripLargeDataUris(cssText = '') {
    const src = String(cssText || '');
    const tokenMap = new Map();
    let counter = 0;
    let savedChars = 0;

    const regex = /(data:[a-zA-Z0-9.+/-]+;base64,[A-Za-z0-9+/=]{120,}|data:image\/svg\+xml[^)"'\s]{360,})/g;
    const strippedCss = src.replace(regex, (match) => {
        counter += 1;
        const token = `/*__STBC_DATA_${counter}__*/`;
        tokenMap.set(token, match);
        savedChars += Math.max(0, match.length - token.length);
        return token;
    });

    return {
        strippedCss,
        tokenMap,
        strippedCount: counter,
        savedChars,
    };
}

/**
 * 无损还原被剥离的 Base64 / SVG Data URI 占位符
 */
export function restoreLargeDataUris(cssText = '', tokenMap = new Map()) {
    let out = String(cssText || '');
    if (!tokenMap || tokenMap.size === 0) return out;
    for (const [token, original] of tokenMap.entries()) {
        if (out.includes(token)) {
            out = out.split(token).join(original);
        }
    }
    return out;
}

/**
 * 解析 AI 返回文本中的 css-patch / css-append / 通用 css 代码块
 */
export function parseAiCssResponse(rawText = '') {
    const text = String(rawText || '').replace(/\r\n/g, '\n');
    const patches = [];
    const appends = [];
    const rawCssBlocks = [];
    const codeSections = [];

    const fenceRegex = /```([a-zA-Z0-9_-]*)\s*\n([\s\S]*?)```/g;
    let match;
    while ((match = fenceRegex.exec(text)) !== null) {
        const lang = String(match[1] || '').trim().toLowerCase();
        const body = String(match[2] || '').trim();
        if (!body) continue;

        if (lang === 'css-patch' || body.includes('<<<<<<< SEARCH')) {
            const blockRegex = /<<<<<<<\s*SEARCH\s*\n([\s\S]*?)\n=======\s*\n([\s\S]*?)\n>>>>>>>\s*REPLACE/g;
            let bm;
            while ((bm = blockRegex.exec(body)) !== null) {
                patches.push({ search: bm[1], replace: bm[2] });
            }
            codeSections.push(body);
        } else if (lang === 'css-append') {
            appends.push(body);
            codeSections.push(body);
        } else if (lang === 'css' || lang === 'scss' || lang === '') {
            if (body.includes('{') && body.includes('}')) {
                rawCssBlocks.push(body);
                codeSections.push(body);
            }
        }
    }

    const explanation = text
        .replace(fenceRegex, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    const hasCodeChanges = patches.length > 0 || appends.length > 0 || rawCssBlocks.length > 0;

    return {
        explanation,
        patches,
        appends,
        rawCssBlocks,
        hasCodeChanges,
        codePreview: codeSections.join('\n\n'),
    };
}

function applySinglePatchFlexible(sourceCss, search, replace) {
    const normSrc = sourceCss.replace(/\r\n/g, '\n');
    const normSearch = String(search || '').replace(/\r\n/g, '\n');
    const normReplace = String(replace || '').replace(/\r\n/g, '\n');
    if (!normSearch.trim()) return { matched: false, css: normSrc };

    // 1. 精确命中
    const exactIdx = normSrc.indexOf(normSearch);
    if (exactIdx !== -1) {
        return {
            matched: true,
            css: normSrc.slice(0, exactIdx) + normReplace + normSrc.slice(exactIdx + normSearch.length),
        };
    }

    // 2. 容忍首尾空白/缩进差异的逐行匹配
    const srcLines = normSrc.split('\n');
    const searchLines = normSearch.split('\n').map((l) => l.trim());
    while (searchLines.length > 0 && searchLines[0] === '') searchLines.shift();
    while (searchLines.length > 0 && searchLines[searchLines.length - 1] === '') searchLines.pop();
    if (searchLines.length === 0) return { matched: false, css: normSrc };

    for (let i = 0; i <= srcLines.length - searchLines.length; i++) {
        let allMatch = true;
        for (let j = 0; j < searchLines.length; j++) {
            if (srcLines[i + j].trim() !== searchLines[j]) {
                allMatch = false;
                break;
            }
        }
        if (allMatch) {
            const before = srcLines.slice(0, i);
            const after = srcLines.slice(i + searchLines.length);
            return {
                matched: true,
                css: [...before, normReplace, ...after].join('\n'),
            };
        }
    }

    return { matched: false, css: normSrc };
}

/**
 * 将解析后的 AI CSS 修改方案应用到原 CSS（自动保留并还原所有 Base64 数据）
 */
export function applyParsedCssChanges(originalCss = '', parsed) {
    if (!parsed || !parsed.hasCodeChanges) {
        return {
            ok: false,
            nextCss: originalCss,
            appliedCount: 0,
            failedCount: 0,
            mode: 'none',
            summaryLabel: '未包含可执行 CSS 修改',
        };
    }

    const { strippedCss, tokenMap } = stripLargeDataUris(originalCss);
    let working = strippedCss.replace(/\r\n/g, '\n');
    let appliedCount = 0;
    let failedCount = 0;
    let mode = 'patch';

    if (parsed.patches.length > 0) {
        parsed.patches.forEach((p) => {
            const res = applySinglePatchFlexible(working, p.search, p.replace);
            if (res.matched) {
                working = res.css;
                appliedCount += 1;
            } else {
                failedCount += 1;
            }
        });
    }

    if (parsed.appends.length > 0) {
        const joined = parsed.appends.join('\n\n').trim();
        if (joined) {
            const sep = working.trim() ? '\n\n' : '';
            working = `${working.trimEnd()}${sep}${joined}\n`;
            appliedCount += parsed.appends.length;
            if (parsed.patches.length === 0) mode = 'append';
        }
    }

    if (parsed.patches.length === 0 && parsed.appends.length === 0 && parsed.rawCssBlocks.length > 0) {
        const combined = parsed.rawCssBlocks.join('\n\n').trim();
        const origLen = strippedCss.trim().length;
        if (origLen === 0 || (origLen > 200 && combined.length >= origLen * 0.55)) {
            working = combined;
            mode = 'replace';
            appliedCount = 1;
        } else {
            const sep = working.trim() ? '\n\n' : '';
            working = `${working.trimEnd()}${sep}${combined}\n`;
            mode = 'append';
            appliedCount = parsed.rawCssBlocks.length;
        }
    }

    const restoredCss = restoreLargeDataUris(working, tokenMap);
    const ok = appliedCount > 0;

    let summaryLabel = '';
    if (!ok) {
        summaryLabel = failedCount > 0 ? `${failedCount} 处未定位，可让 AI 改用追加规则` : '未检测到有效改动';
    } else if (mode === 'replace') {
        summaryLabel = '整份样式替换';
    } else if (mode === 'append') {
        summaryLabel = `追加 ${appliedCount} 段样式`;
    } else {
        summaryLabel = failedCount > 0 ? `精准修改 ${appliedCount} 处（${failedCount} 处跳过）` : `精准修改 ${appliedCount} 处`;
    }

    return {
        ok,
        nextCss: restoredCss,
        appliedCount,
        failedCount,
        mode,
        summaryLabel,
    };
}

/**
 * 规范化用户输入的 OpenAI 兼容接口地址
 */
export function buildChatCompletionsUrl(rawBaseUrl = '') {
    const clean = String(rawBaseUrl || '').trim().replace(/\/+$/, '');
    if (!clean) return '';
    if (/\/chat\/completions$/i.test(clean)) return clean;
    if (/\/(v\d+[a-z0-9_-]*|openai)$/i.test(clean) || /\/v\d+[a-z0-9_-]*\/openai$/i.test(clean)) {
        return `${clean}/chat/completions`;
    }
    return `${clean}/v1/chat/completions`;
}

export function buildModelsUrl(rawBaseUrl = '') {
    const chatUrl = buildChatCompletionsUrl(rawBaseUrl);
    if (!chatUrl) return '';
    return chatUrl.replace(/\/chat\/completions$/i, '/models');
}

export async function fetchAvailableModels(baseUrl, apiKey) {
    const url = buildModelsUrl(baseUrl);
    if (!url) throw new Error('请先填写接口地址');

    const headers = { Accept: 'application/json' };
    if (String(apiKey || '').trim()) {
        headers.Authorization = `Bearer ${String(apiKey).trim()}`;
    }

    let resp;
    try {
        resp = await fetch(url, { method: 'GET', headers });
    } catch (err) {
        throw new Error('连接失败，请检查地址或跨域（CORS）设置');
    }

    if (!resp.ok) {
        throw new Error(`拉取模型失败（HTTP ${resp.status}）`);
    }

    const json = await resp.json();
    const list = Array.isArray(json?.data) ? json.data : Array.isArray(json?.models) ? json.models : [];
    const ids = list
        .map((m) => (typeof m === 'string' ? m : String(m?.id || m?.name || '').trim()))
        .filter(Boolean);
    return [...new Set(ids)].sort();
}

/**
 * 构造发给 OpenAI 兼容接口的完整 messages 数组（包含系统提示词、去 Base64 后的当前 CSS 上下文、历史多轮及图片）
 */
export function buildOpenAiMessages({ currentCss = '', history = [], userText = '', imageDataUrl = '', customInstruction = '', includeCurrentCss = true }) {
    const sysParts = [DEFAULT_ST_CSS_SYSTEM_PROMPT];
    if (String(customInstruction || '').trim()) {
        sysParts.push(`【用户附加偏好】\n${String(customInstruction).trim()}`);
    }

    const messages = [{ role: 'system', content: sysParts.join('\n\n') }];

    if (includeCurrentCss) {
        const { strippedCss, strippedCount } = stripLargeDataUris(currentCss);
        const trimmed = strippedCss.trim();
        const maxLen = 65000;
        const cssBody = trimmed.length > maxLen
            ? `${trimmed.slice(0, maxLen)}\n/* ...（原 CSS 过长，后半段已截断，建议用 css-append 输出覆盖规则）... */`
            : trimmed;
        const note = strippedCount > 0 ? `（已自动折叠 ${strippedCount} 处超长 Base64/SVG 占位符）` : '';
        messages.push({
            role: 'system',
            content: cssBody
                ? `以下是用户当前生效的酒馆自定义 CSS${note}：\n\`\`\`css\n${cssBody}\n\`\`\``
                : '用户当前酒馆自定义 CSS 为空，请直接用 ```css-append 输出新规则。',
        });
    }

    // 保留最近 8 轮对话，避免上下文无限膨胀
    const recentHistory = Array.isArray(history) ? history.slice(-16) : [];
    recentHistory.forEach((turn) => {
        if (!turn || (turn.role !== 'user' && turn.role !== 'assistant')) return;
        const textVal = String(turn.content || '').trim();
        if (!textVal) return;
        messages.push({ role: turn.role, content: textVal });
    });

    const cleanPrompt = String(userText || '').trim();
    if (imageDataUrl) {
        messages.push({
            role: 'user',
            content: [
                { type: 'text', text: cleanPrompt || '请参考这张截图帮我优化对应的酒馆 CSS 样式。' },
                { type: 'image_url', image_url: { url: imageDataUrl } },
            ],
        });
    } else {
        messages.push({ role: 'user', content: cleanPrompt });
    }

    return messages;
}

/**
 * 调用 OpenAI 兼容 Chat Completions 接口（支持 SSE 流式输出 + 普通 JSON 回退）
 */
export async function streamOpenAiCssChat({ config, messages, onDelta, signal, temperature = 0.35 }) {
    const endpoint = buildChatCompletionsUrl(config?.baseUrl);
    const apiKey = String(config?.apiKey || '').trim();
    const model = String(config?.model || '').trim();

    if (!endpoint) throw new Error('请先在设置中填写 API 地址');
    if (!model) throw new Error('请先填写或拉取模型名称');

    const headers = {
        'Content-Type': 'application/json',
    };
    if (apiKey) {
        headers.Authorization = `Bearer ${apiKey}`;
    }

    let resp;
    try {
        resp = await fetch(endpoint, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                model,
                messages,
                temperature,
                stream: true,
            }),
            signal,
        });
    } catch (err) {
        if (err && err.name === 'AbortError') throw err;
        throw new Error('请求失败：请检查 API 地址是否正确、网络是否畅通，或该站点是否允许浏览器跨域（CORS）');
    }

    if (!resp.ok) {
        let errDetail = '';
        try {
            const errJson = await resp.json();
            errDetail = errJson?.error?.message || errJson?.message || '';
        } catch (e) {}
        const suffix = errDetail ? `：${errDetail.slice(0, 140)}` : '';
        if (resp.status === 401) throw new Error(`API Key 无效或未授权 (401)${suffix}`);
        if (resp.status === 404) throw new Error(`接口路径或模型不存在 (404)${suffix}`);
        if (resp.status === 429) throw new Error(`请求频率超限或余额不足 (429)${suffix}`);
        throw new Error(`接口返回错误 (HTTP ${resp.status})${suffix}`);
    }

    const contentType = String(resp.headers.get('content-type') || '').toLowerCase();
    if (!resp.body || contentType.includes('application/json')) {
        const json = await resp.json();
        const fullText = String(json?.choices?.[0]?.message?.content || '').trim();
        if (typeof onDelta === 'function') onDelta(fullText);
        return fullText;
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let accumulated = '';

    const processLine = (line) => {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data:')) return;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === '[DONE]') return;
        try {
            const chunk = JSON.parse(payload);
            const delta = chunk?.choices?.[0]?.delta?.content ?? chunk?.choices?.[0]?.message?.content ?? '';
            if (delta) {
                accumulated += delta;
                if (typeof onDelta === 'function') onDelta(accumulated);
            }
        } catch (e) {}
    };

    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        lines.forEach(processLine);
    }
    if (buffer.trim()) processLine(buffer);

    // 兜底：若代理忽略 stream 但没带 application/json 头
    if (!accumulated && buffer.trim().startsWith('{')) {
        try {
            const fallbackJson = JSON.parse(buffer.trim());
            accumulated = String(fallbackJson?.choices?.[0]?.message?.content || '').trim();
            if (accumulated && typeof onDelta === 'function') onDelta(accumulated);
        } catch (e) {}
    }

    return accumulated;
}

/**
 * 将用户上传的截图压缩为适配 OpenAI Vision 接口的轻量 Data URL
 */
export function compressImageFileToDataUrl(file, maxEdge = 1280) {
    return new Promise((resolve, reject) => {
        if (!file) {
            reject(new Error('未选择图片'));
            return;
        }
        const stDoc = getStDoc();
        const stWin = getStWin();
        const ImageCtor = stWin.Image || globalThis.Image;
        const img = new ImageCtor();
        const objUrl = URL.createObjectURL(file);

        img.onload = () => {
            try {
                const nw = img.naturalWidth || img.width || 1;
                const nh = img.naturalHeight || img.height || 1;
                const scale = Math.min(1, maxEdge / Math.max(nw, nh));
                const w = Math.max(2, Math.round(nw * scale));
                const h = Math.max(2, Math.round(nh * scale));
                const canvas = stDoc.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                const ctx = canvas.getContext('2d');
                ctx.imageSmoothingEnabled = true;
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(img, 0, 0, w, h);
                const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
                URL.revokeObjectURL(objUrl);
                resolve(dataUrl);
            } catch (err) {
                URL.revokeObjectURL(objUrl);
                reject(new Error('图片压缩失败'));
            }
        };
        img.onerror = () => {
            URL.revokeObjectURL(objUrl);
            reject(new Error('图片读取失败'));
        };
        img.src = objUrl;
    });
}
