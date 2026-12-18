# 更新日志（CHANGELOG）

## [1.0.2] - 2026-12-17
- **CSS 编辑器流畅度专项优化（所有原有功能与酒馆实时预览完整保留）**：
  - **移除毛玻璃模糊并开启渲染隔离**：去除 CSS 编辑器主面板与悬浮球的 `backdrop-filter: blur`，改用主题实底配色并添加 `contain` 布局隔离，显著降低移动端与 TauriTavern WebView 滚动和实时预览时的 GPU 重绘负担。
  - **打字与补全提速**：缓存 4 类补全词库及 `:root` 动态变量，候选列表上限优化为前 40 条（前缀匹配优先）并加入防抖触发，避免每敲一字全量拷贝长 CSS 与渲染数百条 DOM 节点。
  - **长短文件自适应渲染缓冲**：450 行以内保持全量挂载，超长 CSS 自动使用 80 行上下大缓冲，兼顾超长文件流畅滚动与跨屏拖选操作；括号未闭合检查合并进单次 `cm.operation` 并延迟到空闲时段执行。
  - **实时预览去重提速**：实时输入同步仅触发 `input` 更新酒馆样式，消除重复触发 `change` 造成的二次重排，失焦、保存、切页与关闭时再做完整同步。
  - **颜色面板秒开与跟手调色**：`parseColor` 改为纯 JS 解析 hex/rgb/hsl、`autoResizeInput` 改为零回流 `ch` 宽计算；颜色卡片改为 `requestAnimationFrame` 分批渲染，拖动拾色器时节流更新酒馆实时预览，隐藏状态下的 CodeMirror 延后至切回代码页或保存时同步。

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
