# Netcatty Resource Explorer

一个可导入安装版 Netcatty 1.2.4 的浏览器型插件。它在终端左侧栏增加「资源管理器」入口，通过已保存的 Vault SSH 主机连接 SFTP，以 VS Code 式原地文件树浏览目录，并预览 Markdown、文本、代码、图片和静态 HTML。

## 版本信息

- 当前版本 `0.1.8`
- Git tag `v0.1.8`，版本号采用 `vMAJOR.MINOR.PATCH` 格式
- 发布日期 `2026-12-31`
- GitHub Release [v0.1.8](https://github.com/LeeScenic/netcatty-plugin-file-browser/releases/tag/v0.1.8)
- 安装包下载 [netcatty-explorer-0.1.8.ncpkg](https://github.com/LeeScenic/netcatty-plugin-file-browser/releases/download/v0.1.8/netcatty-explorer-0.1.8.ncpkg)
- 校验文件下载 [SHA256SUMS](https://github.com/LeeScenic/netcatty-plugin-file-browser/releases/download/v0.1.8/SHA256SUMS)
- 适用 Netcatty `>=1.2.4`，插件 API `>=0.1.0-internal.1 <0.2.0`

## 安装

1. 从 GitHub Release 下载 `netcatty-explorer-0.1.8.ncpkg`，或使用仓库内的 `dist/netcatty-explorer-0.1.8.ncpkg`。
2. 打开 Netcatty 的「设置 → 插件」，选择导入本地插件包并导入上述文件。
3. 导入后的插件默认处于停用状态。打开插件详情，核对权限后启用。
4. 允许下列可选权限
   - `vault.metadata`，选择并记住已保存的 SSH 主机。
   - `sftp.read`，列出目录并读取远程文件。
   - `ui.interact`，打开本地单文件选择器和 Netcatty 内置 SFTP。
5. 打开 Netcatty 的终端页面。左侧插件栏会出现文件夹图标和「资源管理器」。
6. 首次打开点击「选择主机」，从 Vault 中选择至少一个已保存的 SSH 主机。

插件导入后不需要重启。停用、启用或修改权限后，按界面提示重新打开视图即可。

如果已经导入过旧版，请先在插件详情中卸载旧版，再导入 `0.1.8` 并重新启用。

## 版本记录

### v0.1.8

首个公开版本，包含以下主要能力。

- 在 Netcatty 终端左侧栏提供 SFTP 资源管理器。
- 支持手动选择 Vault 主机、输入目录并设为浏览根，每个主机独立保存浏览根。
- 支持原地展开文件树、可拖动分栏、文件树折叠和布局持久化。
- 支持 Markdown、文本与代码、PNG/JPEG/GIF/BMP 图片以及静态 HTML 安全预览。
- Markdown 和 HTML 支持「安全预览 / 源码」切换。
- 支持将未截断的远程图片、Markdown 和 HTML 另存到本地。
- 支持在 Netcatty 内置 SFTP 中打开当前主机。

## 主机与浏览根

资源管理器采用手动选择主机与浏览根的方式，不读取活动终端，也不在切换终端时自动切换主机或目录。

1. 用户首次通过 `vault.selectHosts({ durable: true })` 授权一个或多个 Vault 主机。
2. 插件保存不透明的 `hostBindingToken`，后续启动通过 `vault.resolveHostBindings()` 刷新主机元数据。
3. 顶部主机下拉框用于手动切换当前浏览的 Vault 主机，选择结果保存在 `explorer.last-host.v1`。
4. 每个主机上次使用的浏览根保存在 `explorer.paths.v1`；在导航栏输入目录并按 Enter 或点击「设根」即可切换浏览根。
5. 插件不申请终端控制或终端元数据能力，不调用任何终端 API，也不在切换终端时自动切换主机或目录。
6. 「内置 SFTP」按钮调用 `vault.requestConnect({ hostBindingToken, mode: "sftp" })`，在 Netcatty 原生 SFTP 界面打开完整文件操作。

插件只保存宿主返回的主机绑定令牌和公开元数据，不读取密码、私钥或 Vault 凭据。

## 文件浏览与预览

- 手动目录与浏览根：顶部输入框支持 `~`、`~/path`、绝对路径（如 `/srv/app`）、相对当前根的路径（如 `src` 或 `../shared`）以及反斜杠。按 Enter 或点击「设根」会先严格读取目标目录，成功后才替换文件树并把该目录保存为当前主机的浏览根；同一父目录下同时有 `A`、`B`、`C` 三个项目时，设根到 `A` 后只展示 `A` 的子树，不展示 `B`、`C`。失败时保留旧树并恢复输入框为当前有效根。`↑` 前往上级，`⌂` 返回 SFTP 主目录。
- 原地文件树：通过 `vault.sftp.listDir` 懒加载目录。点击文件夹会在树中原位展开或折叠，子目录和文件显示在父节点下方并带缩进，不需要进入单独的目录页。已加载节点可按名称筛选；单个目录最多读取 2000 项，界面最多显示 360 行，以保证宿主 4096 节点限制以内。
- 可调整分栏与折叠：文件树和预览区使用 Netcatty 宿主原生的分栏控件，拖动中间分隔线即可调整左右宽度，双击分隔线或点击导航栏的折叠按钮可收起/展开文件树。宽度与折叠状态保存在 `explorer.layout.v1`，重新打开后恢复。
- 重复打开：再次点击当前文件不会重复读取；重新加载失败后可以重试。Netcatty 1.2.4 的 `workspace.listTabs()` 不返回普通文件编辑器页签，插件 SDK 也不能创建宿主编辑器文件标签，因此文件树和预览位于同一个插件视图中。
- 文本与代码：单文件最多读取 2 MiB，使用宿主 `PluginCodeEditor` 只读展示，并自动撑满预览区剩余高度。为满足宿主视图批次和节点限制，编辑器内容会按实际传输预算截断并明确提示。
- Markdown：支持 `.md`、`.mdx` 与 `.markdown`，提供与 HTML 一致的「安全预览 / 源码」切换。安全预览支持标题、列表、任务项、表格、引用、代码块、链接、同目录相对图片和 `data:` 图片，并继续复用 HTML 安全清洗与宿主预算。原始 HTML 中的脚本、表单、iframe、事件属性和外部资源会被清理，MDX 中的 JSX 与 JavaScript 不会执行。为避免本地大文件解析开销，安全预览最多处理前 512,000 个字符，源码模式仍使用同一个只读编辑器。
- 图片：支持 PNG、JPEG、GIF 首帧和未压缩 24/32 位 BMP。插件在本地用 JavaScript 解码像素，再按视图预算拆成最多 12 个 CSS 渐变分片，以最多约 400,000 个采样像素提升清晰度。所有分片放在一个固定宽高比的裁剪容器中绝对定位，每个分片向下额外覆盖 1px，既消除缩放或非整数 DPR 下的横向黑色接缝，也不会压缩或裁掉图片底部。该预览仍是宿主安全策略内的降采样，不代表原图无损显示。
- HTML：支持「安全预览」与「源码」切换。安全预览解析静态结构，清洗简单 CSS 规则和内联样式，移除脚本、表单、iframe、事件处理器、外链样式和外部资源。同目录相对图片和 `data:` 图片会按像素预览策略处理，单页图片数量与全页文本、属性、样式预算受限，超限内容会被截短或省略。
- 系统默认程序：Netcatty 1.2.4 的沙箱插件 API 不允许调用 `shell.openPath`，`context.ui.openExternalUrl()` 也只允许 HTTPS，因此插件无法一键把远程图片、Markdown 或 HTML 交给系统默认程序。对未截断的图片、Markdown 和 HTML，预览标题栏提供「另存到本地…」，保存完整原始字节后可在文件管理器中双击，用系统默认程序打开。HTML 或 Markdown 引用的外部相对资源不会随主文件一起保存。
- 本地单文件：通过 `context.ui.openFile()` 打开一个文件，上限 16 MiB。普通安装版没有向插件开放本地目录枚举。
- 其他文件：PDF、Office、压缩包、音视频、WebP、AVIF、TIFF、ICO 等会显示类型说明，并可在远端场景跳转到内置 SFTP；Netcatty 内置 SFTP 的右键菜单可以把远程文件交给系统默认程序。

## 宿主限制

资源管理器的能力受 Netcatty 1.2.4 插件契约和视图安全策略约束。

- SFTP 单文件读取上限为 2 MiB，单目录条目上限为 2000，单次操作超时 30 秒。
- 插件宿主禁止动态 `data:` 图片地址、远程图片、`iframe`、`canvas` 与内联 SVG，因此图片显示为分片 CSS 像素预览；复杂或高噪声图片仍可能明显低于原图分辨率。
- 插件宿主以可信数据树承载界面。单个视图最多 4096 个节点、深度 32、单文本节点和单属性 128 KiB、整棵树累计文本与属性 1 MiB、单次变更批次约 1 MiB。界面中的分页、文本预算、HTML 节点与传输字节预算都按这些上限设计，并按 JSON 转义和 UTF-8 后的传输体积计算。
- 安全 HTML 预览不执行 JavaScript，不加载外部样式、字体、脚本、媒体或远程图片，也不还原依赖脚本的动态页面。

## 开发与验证

环境要求为 Node.js 22 或更高版本。

```powershell
npm install
npm test
npm run build
npm run smoke:ui
npm run pack
npm run validate
```

产物位于 `dist/netcatty-explorer-0.1.8.ncpkg`，校验值位于 `dist/SHA256SUMS`。

`npm run smoke:ui` 使用插件自带的宿主策略夹具和 `jsdom`，在隔离 DOM 中启动真实插件入口并验证宿主变更批次、可拖动分栏与折叠持久化、原地文件树、手动主机切换、手动设根、文本、绝对定位分片图片、安全 HTML 与 Markdown 安全预览/源码切换；测试上下文不提供终端接口，用于确认插件不再依赖终端跟随能力，不依赖 `github/Netcatty` 工作树。

主要目录

- `src/ExplorerApp.jsx`，左侧栏界面、原地文件树、状态与连接流程。
- `src/services/treeState.js`，已加载目录到可见文件树行的展开、折叠与筛选。
- `src/services/`，路径、文件类型与预览分派。
- `src/renderers/imageDecoder.js`，PNG、JPEG、GIF、BMP 纯 JavaScript 解码。
- `src/renderers/imageMosaic.js` 与 `ImageMosaicView.jsx`，受策略约束的分片 CSS 像素预览。
- `src/renderers/markdown.js`，GFM Markdown 到 HTML 的解析与任务列表适配，输出统一交给安全 HTML 清洗层。
- `src/renderers/safeHtml.js` 与 `styleSafety.js`，静态 HTML、CSS 白名单清洗。
- `scripts/pack.mjs`，调用官方 `@netcatty/plugin-cli` 校验、兼容性检查与打包。

## 许可

插件整体按 GNU General Public License v3.0 or later 发布，详见 `LICENSE` 与 `THIRD_PARTY_NOTICES.md`。
