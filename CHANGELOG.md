# 更新日志（CHANGELOG）

## [1.0.1] - 2026-12-17
- **全局主题跟随与统一视觉**：抽离共享主题同步模块 `src/shared/theme-sync.js`，让 CSS 编辑器面板、侧边栏、工具栏、颜色卡片、笔记、弹窗、悬浮球、纯文本放大窗与自动补全菜单全面跟随当前酒馆与「主题一键换图与配色」的配色风格；处于浅色主题时自动切换高对比度浅色代码高亮。
- **修复 CSS 编辑器选区、删除与替换卡手问题**：
  - 开启 CodeMirror `viewportMargin: Infinity` 并移除与 `contenteditable` 冲突的自定义 `deleteContentBackward` 监听，修复跨屏从上往下拖选删除时只删掉视口后半段的问题。
  - 移除无样式却频繁改动 DOM 的 `vce-active-line` 行类切换，增加指针/触摸拖选状态保护，避免拖选期间被括号检查、1 秒同步轮询或移动端 `visualViewport` 强制滚动取消选区。
  - 在存在选区或替换选区时暂停自动补全与符号自动配对抢焦点；将酒馆实时预览防抖微调为 500ms，并在保存、切页、切换工具、失焦、关闭时立即刷新同步，兼顾流畅手感与实时预览。
- **统一美化工具箱联动体验**：新增可扩展工具箱注册器 `src/shared/toolbox.js`，在两个模块标题栏与 CSS 编辑器侧边栏中加入一键互切按钮，编辑 CSS 后切回换图配色会自动刷新最新图片列表，调色时也会实时联动 CSS 编辑器界面配色。

## [1.0.0] - 2026-12-17
- 初始化 **美化工具箱（ST-betterCSS）** 原生第三方扩展插件，建立 `DEV_RULES.md`、`README.md` 与 `/preview/` 极简静态发布说明页。
- 将《主题一键换图与配色 v10.2》与《美化编辑脚本》整合为模块化纯原生 ES Module 插件结构（`manifest.json` + `index.js` + `src/shared/` + `src/bgm/` + `src/css-editor/`）。
- 完整保留原脚本的持久化存储标识（IndexedDB `ST_BGM_Theme_DB`、同步清单 `ST_BGM_Sync_Manifest_v8.json`、`quickCssSettings_ST`、`quickCssMemoData_ST`），实现旧设置与数据无感继承。
- 统一自定义 CSS 文本框选择器兼容（`#customCSS` / `#CustomCSS`），并在酒馆扩展设置面板提供子模块独立开关与快捷打开入口。
