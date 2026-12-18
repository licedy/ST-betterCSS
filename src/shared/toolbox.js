// 美化工具箱轻量级工具注册表：方便模块间一键切换与未来持续合入新美化工具

const toolsMap = new Map();

export function registerToolboxModule(toolDef) {
    if (!toolDef || !toolDef.id) return;
    toolsMap.set(toolDef.id, toolDef);
}

export function getToolboxModules() {
    return Array.from(toolsMap.values());
}

export function getToolboxModule(id) {
    return toolsMap.get(id) || null;
}

export async function switchToToolboxModule(targetId, options = {}) {
    const target = toolsMap.get(targetId);
    if (!target || typeof target.open !== 'function') return;

    // 切换工具时，温和收起/关闭其它已打开的工具窗口，保持桌面与移动端视野清爽
    for (const [id, tool] of toolsMap.entries()) {
        if (id !== targetId && typeof tool.hide === 'function') {
            try {
                tool.hide();
            } catch (e) {}
        }
    }

    await target.open(options);
}
