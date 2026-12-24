# MarkDown

一款受 **Typora** 启发、基于 **Tauri 2 + Rust + React + TypeScript** 构建的轻量级极速实时 Markdown 桌面编辑器。  
Windows 标准安装包仅 **~4 MB**，针对**大型 Markdown 文件**与**极速全文检索**做了深度优化。

## 核心特性

### 1. Typora 风格实时编辑与双模无缝切换
- **所见即所得（WYSIWYG）**：基于 TipTap / ProseMirror，输入 `#`、`**粗体**`、`==高亮==`、`- [ ]`、`$公式$`、` ```mermaid ` 等语法即刻实时渲染。
- **光标处实时显露并直接编辑语法符号**：光标移入或按方向键进入高亮（`==...==`）、加粗（`**...**`）、斜体（`*...*`）、删除线（`~~...~~`）、行内代码（`` `...` ``）、下标（`~...~`）、上标（`^...^`）、按键（`<kbd>`）、链接（`[text](url)`）或标题时，保持排版样式的同时就地展开真实可编辑符号，光标可直接移动到符号上进行增删改，移开后自动收起。
- **源码模式无缝切换（`Ctrl + /`）**：基于 CodeMirror 6，支持**双向精准位置与光标同步**，来回切换源码与实时排版始终停留在同一行，不会跳回开头。

### 2. 大型 Markdown 文件专项优化
- **懒序列化机制**：编辑过程不随按键全量序列化整篇文档，仅在保存、切换模式或导出时触发。
- **视口按需渲染**：正文块级启用 `content-visibility: auto`，Mermaid 图表采用串行队列与 SVG 内容哈希缓存。
- **自动极速大文件模式**：打开超过 `300 KB` 或 `5,000` 行的大型文档时，自动启用 CodeMirror 6 虚拟滚动极速模式（支持随时手动切换实时排版）。

### 3. 双引擎极速搜索
- **工作区全文件夹极速搜索（`Ctrl + Shift + F`）**：由 Rust 后端使用 `rayon` 多核并行 + `regex` 引擎驱动，毫秒级检索整个本地文件夹，支持区分大小写、全词匹配、正则表达式、耗时统计与点击直达对应行。
- **当前文档极速查找替换（`Ctrl + F` / `Ctrl + H`）**：在所见即所得与源码模式下提供统一浮层，支持实时计数、上一个/下一个、单条替换与全部替换。

### 4. 丰富的 Markdown 扩展与安全 HTML 支持
- **数学公式（KaTeX）**：支持 `$...$`、`$$...$$`、`\(...\)`、`\[...\]`、GitHub `` $`...`$ `` 与 ` ```math ` 代码块，内置全字体预加载与货币 `$5` 防误判保护，点击即可就地编辑。
- **Mermaid 图表**：支持流程图、时序图、饼图、类图、状态图、甘特图、ER 图实时渲染与深浅主题自动适配，双击可编辑源码。
- **扩展语法**：YAML Front Matter 卡片、GitHub / Obsidian Callout 提示块（支持折叠/展开状态）、脚注（含多段落缩进定义）、定义列表（`<dl>`）、嵌套任务列表、表格列对齐与 `<br>` 换行、下标 `H~2~O`、上标 `x^2^`、高亮 `==...==`。
- **表格增强与待办模版**：所见即所得表格支持类 Excel 快捷键导航（`Enter` 换行/自动增行、`Tab` 切列、方向键跨格与自由跳出）与顶部上下文增删行列/列对齐工具条；内置「待办事项」模版，支持交互式优先级徽章（`[P0]`–`[P3]` 点击切换）与智能倒计时截止日期（`@ddl(YYYY-MM-DD)` 点击选日期）。
- **Obsidian 语法兼容**：支持 `![[本地图片]]` 嵌入、`[[Wiki 双链]]`、`#行内标签`、`^块ID` 与 `%%注释%%` 隐藏保留。
- **安全原生 HTML**：支持 `<details><summary>` 折叠块、`<kbd>`、`<mark>`、`<img>`、`<table>`、`<br>`，同时自动拦截 `<script>` 等不安全脚本，隐藏 `<!-- 注释 -->` 并在源码中无损保留。

### 5. 本地图片管理、主题、写作辅助与导出
- **本地图片自动管理**：截图粘贴（`Ctrl + V`）、拖拽图片或工具栏插入均自动保存到文档同级 `./assets/` 目录，支持中文路径与 `%20` 空格解码。
- **双击图片调整尺寸与对齐**：支持**缩放滑块（10%–100%）**、**百分比直接输入（5%–200%）**、快捷比例（`25%`/`50%`/`75%`/`100%`/`原始`）以及**左对齐 / 居中 / 右对齐**，自动持久化到 Markdown。
- **工作区与多标签页**：左侧栏支持目录树、文档大纲（Outline）与全局搜索切换，支持拖拽调宽、多标签页记忆阅读位置、自动保存开关与实时字数/字符/阅读时长统计。
- **4 套内置主题 & 写作模式**：GitHub 浅色、Newsprint 纸张、Sepia 护眼暖色、Night 深色，内置专注模式与打字机模式。
- **高质量导出**：支持导出独立 **HTML**（内嵌主题样式、本地图片 Base64、公式与 Mermaid SVG）以及 **PDF 打印导出**（打印前自动预加载全部字体、图表与本地图片并保留背景配色）。

---

## 常用快捷键

| 快捷键 | 功能 |
| --- | --- |
| `Ctrl + /` | 切换「实时排版」/「源码模式」（保持当前位置） |
| `Ctrl + F` / `Ctrl + H` | 当前文档查找 / 替换（按 `Esc` 取消搜索高亮） |
| `Ctrl + Shift + F` | 工作区跨文件极速全文搜索 |
| `Ctrl + S` / `Ctrl + Shift + S` | 保存 / 另存为 |
| `Ctrl + N` / `Ctrl + O` | 新建 / 打开 Markdown 文档 |
| `Ctrl + W` | 关闭当前标签页 |
| `Ctrl + Shift + B` | 显示 / 隐藏左侧边栏 |

---

## 下载安装

前往本仓库的 [Releases](https://github.com/bitptd/Markdown-/releases) 页面下载最新的 Windows 安装包（如 `MarkDown_0.2.0_x64-setup.exe`），双击即可完成安装，支持 `.md` / `.markdown` / `.mdown` / `.mkd` 文件双击直接关联打开。

---

## 本地开发与构建

### 环境要求
- [Node.js](https://nodejs.org/) >= 20
- [Rust](https://www.rust-lang.org/)（含 MSVC Visual Studio Build Tools，Windows 平台）

### 启动开发模式
```bash
npm install
npm run tauri:dev
```

### 构建生产安装包（Windows NSIS `.exe`）
```bash
npm run tauri:build
```

打包完成后，安装包位于：`src-tauri/target/release/bundle/nsis/MarkDown_0.2.0_x64-setup.exe`。

---

## 技术栈

- **桌面端框架**：[Tauri 2](https://v2.tauri.app/)（Rust + WebView2）
- **前端界面**：React 19 + TypeScript + Tailwind CSS v4 + Lucide Icons
- **双模编辑内核**：[TipTap](https://tiptap.dev/) (ProseMirror) + [CodeMirror 6](https://codemirror.net/)
- **渲染与高亮**：`markdown-it` + `KaTeX` + `Mermaid` + `lowlight` (`highlight.js`)
- **Rust 后端检索**：`rayon` + `regex` + `walkdir`
