# Netcatty File Browser

[![GitHub release](https://img.shields.io/github/v/release/LeeScenic/netcatty-plugin-file-browser?display_name=tag&sort=semver)](https://github.com/LeeScenic/netcatty-plugin-file-browser/releases)
[![License](https://img.shields.io/github/license/LeeScenic/netcatty-plugin-file-browser)](./LICENSE)
![Netcatty](https://img.shields.io/badge/Netcatty-%3E%3D1.2.4-4F46E5)
![Plugin API](https://img.shields.io/badge/Plugin%20API-0.1.x-0EA5E9)
![Node.js](https://img.shields.io/badge/Node.js-%3E%3D22-339933?logo=nodedotjs&logoColor=white)

Netcatty File Browser 是一个面向 Netcatty 桌面端的 SFTP 资源管理器插件。它在终端左侧栏中提供类似 VS Code 的原地文件树，让用户直接浏览已保存 SSH 主机上的文件、图片、Markdown、代码和静态 HTML，并可将完整原始文件另存到本地。

当前版本为 **v0.1.8**，可直接下载安装：

- [下载 netcatty-explorer-0.1.8.ncpkg](https://github.com/LeeScenic/netcatty-plugin-file-browser/releases/download/v0.1.8/netcatty-explorer-0.1.8.ncpkg)
- [下载 SHA256SUMS](https://github.com/LeeScenic/netcatty-plugin-file-browser/releases/download/v0.1.8/SHA256SUMS)
- [查看 v0.1.8 Release](https://github.com/LeeScenic/netcatty-plugin-file-browser/releases/tag/v0.1.8)
- [查看更新日志](./CHANGELOG.md)

## 名称与标识

| 项目 | 名称 |
| --- | --- |
| GitHub 仓库 | `netcatty-plugin-file-browser` |
| 插件显示名 | 资源管理器 / Explorer |
| 插件 ID | `com.netcatty.resource-explorer` |
| 插件包名 | `netcatty-explorer` |
| 当前版本 | `0.1.8` |
| 当前 Git tag | `v0.1.8` |

仓库名与插件包名略有差异，插件 ID 保持不变，以兼容后续版本覆盖升级。

## 目录

- [功能特性](#功能特性)
- [兼容性](#兼容性)
- [安装与升级](#安装与升级)
- [首次使用](#首次使用)
- [使用说明](#使用说明)
- [权限说明](#权限说明)
- [安全与隐私](#安全与隐私)
- [宿主限制](#宿主限制)
- [开发与测试](#开发与测试)
- [项目结构](#项目结构)
- [版本与发布](#版本与发布)
- [常见问题](#常见问题)
- [贡献](#贡献)
- [许可证](#许可证)

## 功能特性

- **终端左侧栏入口**：在 Netcatty 终端页面左侧增加「资源管理器」面板。
- **手动选择 Vault 主机**：通过 Netcatty 的 Vault 选择并授权已保存的 SSH 主机。
- **VS Code 式原地文件树**：点击文件夹后直接在当前树中展开或折叠，逐层浏览远程目录。
- **浏览根控制**：支持输入远程目录并将它设为当前主机的浏览根，同一父目录下的其他项目不会出现在树中。
- **可调整布局**：拖动文件树与预览区之间的分隔线调整宽度，双击分隔线或点击按钮折叠文件树。
- **状态持久化**：分别保存主机选择、每个主机的浏览根、上次使用的主机和分栏布局。
- **多类型安全预览**：支持 Markdown、HTML、文本与代码、PNG、JPEG、GIF 和 BMP。
- **安全预览与源码切换**：Markdown 和 HTML 可在静态安全预览与只读源码编辑器之间切换。
- **受约束的图片预览**：插件在本地解码像素，并使用宿主允许的 CSS 渐变分片显示图片。
- **另存到本地**：未截断的远程图片、Markdown 和 HTML 可保存完整原始字节，再用系统默认程序打开。
- **内置 SFTP 联动**：可将当前主机直接打开到 Netcatty 内置 SFTP 视图，使用完整的远程文件操作。
- **本地单文件预览**：通过宿主文件选择器打开本地文件，单个文件上限为 16 MiB。

## 兼容性

| 项目 | 要求 |
| --- | --- |
| Netcatty | `>=1.2.4` |
| Netcatty Plugin API | `>=0.1.0-internal.1 <0.2.0` |
| 当前插件版本 | `0.1.8` |
| 构建环境 | Node.js `>=22` |
| 依赖管理 | npm，仓库内包含 Netcatty SDK 与 CLI 的本地依赖包 |

当前发布包使用 Netcatty `1.2.4` 和 Plugin API `0.1.0-internal.1` 作为兼容性验证基线。实际兼容性以 `netcatty.plugin.json` 中的 `engines` 声明和官方插件 CLI 的兼容性检查结果为准。

## 安装与升级

### 从 GitHub Release 安装

1. 从 [v0.1.8 Release](https://github.com/LeeScenic/netcatty-plugin-file-browser/releases/tag/v0.1.8) 下载 `netcatty-explorer-0.1.8.ncpkg`。
2. 打开 Netcatty 的「设置 → 插件」。
3. 选择导入本地插件包，并选中下载的 `.ncpkg` 文件。
4. 打开插件详情，核对所需权限后启用插件。
5. 打开终端页面，在左侧插件栏选择文件夹图标和「资源管理器」。

导入后不需要重启 Netcatty。停用、启用或修改权限后，按界面提示重新打开插件视图即可。

### 从 GitHub 仓库安装

如果当前 Netcatty 版本提供「从 GitHub 安装（Install from GitHub）」入口，可在「设置 → 插件」中输入：

```text
LeeScenic/netcatty-plugin-file-browser
```

该安装方式会从仓库最新的稳定 Release 中查找 `.ncpkg` 安装包。每次正式 Release 只发布一个 `.ncpkg` 资产，并附带一个 `SHA256SUMS` 校验文件。

### 校验安装包

Release 中的 `SHA256SUMS` 记录对应 `.ncpkg` 的 SHA-256。Windows PowerShell 可使用：

```powershell
Get-FileHash .\netcatty-explorer-0.1.8.ncpkg -Algorithm SHA256
Get-Content .\SHA256SUMS
```

macOS 或 Linux 可使用：

```bash
sha256sum -c SHA256SUMS
```

比较输出与 `SHA256SUMS` 中的值，一致后再导入 Netcatty。

### 从源码构建

环境要求为 Node.js 22 或更高版本：

```powershell
git clone https://github.com/LeeScenic/netcatty-plugin-file-browser.git
cd netcatty-plugin-file-browser
npm ci
npm run pack
```

打包产物位于 `dist/netcatty-explorer-0.1.8.ncpkg`，对应校验值位于 `dist/SHA256SUMS`。

### 升级

直接导入新版本 `.ncpkg` 即可。Netcatty 会使用相同的插件 ID 替换旧版本，旧版本会停止并保持停用。替换完成后，在插件详情中重新核对权限并启用新版本。

## 首次使用

1. 打开 Netcatty 终端页面，在左侧插件栏点击「资源管理器」。
2. 首次使用时点击「选择主机」，从 Vault 中选择一个或多个已保存的 SSH 主机。
3. 在顶部主机下拉框中切换到要浏览的主机。
4. 在目录输入框填写目标目录，按 Enter 或点击「设根」。
5. 在文件树中展开文件夹，点击文件即可在右侧预览。

资源管理器采用手动选择主机与浏览根的方式。插件不订阅活动终端，也不会在切换终端时自动切换主机或目录。每个主机分别保存自己的浏览根。

## 使用说明

### 主机与浏览根

顶部导航栏提供以下操作：

| 操作 | 说明 |
| --- | --- |
| 选择主机 | 通过 `vault.selectHosts({ durable: true })` 选择并授权 Vault 主机 |
| 主机下拉框 | 手动切换当前浏览主机，并记住上次选择 |
| 目录输入框 | 输入目标目录，按 Enter 或点击「设根」后切换浏览根 |
| `↑` | 前往当前根目录的上级目录 |
| `⌂` | 返回当前主机的 SFTP 主目录 |
| 折叠按钮 | 收起或展开左侧文件树 |
| 内置 SFTP | 调用 `vault.requestConnect`，在 Netcatty 原生 SFTP 界面打开当前主机 |

目录输入支持以下格式：

| 输入 | 解析方式 | 示例 |
| --- | --- | --- |
| `~` | SFTP 主目录 | `~` |
| `~/path` | 主目录下的路径 | `~/projects/app-a` |
| `/path` | 绝对路径 | `/srv/app` |
| 相对路径 | 相对当前浏览根解析 | `src`、`../shared` |
| 反斜杠路径 | 自动转换为 `/` | `src\assets` |

设置新根目录时，插件会先读取并验证目标目录。读取成功后才会替换文件树并保存新的浏览根。读取失败时保留原有文件树，并恢复输入框中的当前有效根目录。

例如，一个父目录下同时存在 `A`、`B`、`C` 三个项目。将浏览根设置为 `A` 后，文件树只展示 `A` 的子树，不展示 `B` 和 `C`。

### 文件树与布局

- 目录通过 `vault.sftp.listDir` 按需读取，展开节点时才加载子目录。
- 文件夹在当前树中原地展开或折叠，已加载节点可以按名称筛选。
- 单个远程目录最多读取 2000 项。
- 界面最多渲染 360 行文件树，以保证宿主视图的 4096 节点限制内仍能保留预览区域。
- 文件树宽度可拖动调整，范围为 180 px 至 640 px。
- 分栏宽度和折叠状态保存在 `explorer.layout.v1`。
- 当前主机保存在 `explorer.last-host.v1`。
- 每个主机的浏览根保存在 `explorer.paths.v1`。
- Vault 主机绑定保存在 `explorer.hosts.v1`。

### 预览能力

| 文件类型 | 扩展名 | 安全预览 | 源码或编辑器 | 说明 |
| --- | --- | --- | --- | --- |
| Markdown | `.md`、`.markdown`、`.mdx` | 支持 | 支持 | 支持标题、列表、任务项、表格、引用、代码块、相对路径图片和 `data:` 图片 |
| HTML | `.html`、`.htm`、`.xhtml` | 支持 | 支持 | 仅保留静态结构、安全属性和白名单 CSS |
| 文本与代码 | 常见源码和文本扩展名、无扩展名文本 | 不适用 | 支持 | 使用宿主只读代码编辑器，并自动识别常见语言 |
| 图片 | `.png`、`.jpg`、`.jpeg`、`.gif`、`.bmp` | 支持 | 不适用 | GIF 仅显示首帧，图片以受预算约束的 CSS 分片显示 |
| SVG | `.svg` | 不适用 | 支持 | 按文本或 XML 源码显示，不作为活动图片渲染 |
| 其他二进制文件 | PDF、Office、压缩包、音视频、WebP、AVIF、TIFF、ICO 等 | 不支持 | 不支持 | 显示文件类型说明，远程场景可跳转到内置 SFTP |

Markdown 安全预览会先将 GFM 语法映射为静态 HTML，再交给统一的安全 HTML 清洗层。原始 HTML 中的脚本、表单、iframe、事件属性和外部资源会被移除，MDX 中的 JSX 与 JavaScript 不会执行。

HTML 和 Markdown 安全预览中的普通链接会转换为不可点击的文本，并在文本后显示目标 URL。`javascript:`、`data:` 等不安全链接不会成为可执行地址。

远程 HTML 和 Markdown 可以加载通过 SFTP 读取的相对路径图片，也可以加载 `data:` 图片。本地单文件模式无法枚举同目录资源，因此本地 HTML 和 Markdown 中的相对图片不可用。

### 保存与系统默认程序

Netcatty 1.2.4 的沙箱插件 API 不提供 `shell.openPath`，`context.ui.openExternalUrl()` 也只允许 HTTPS。因此插件不能直接调用系统默认程序打开远程文件。

远程图片、Markdown 和 HTML 在读取未截断时，可通过标题栏的「另存到本地…」保存完整原始字节，然后在文件管理器中双击，使用系统默认程序打开。HTML 和 Markdown 引用的外部相对资源不会随主文件一起保存。

远程场景还可点击「内置 SFTP」打开 Netcatty 原生 SFTP 视图，并使用其文件操作和系统默认程序入口。

## 权限说明

| 权限 | 类型 | 用途 |
| --- | --- | --- |
| `views` | 必选 | 注册终端左侧栏视图 |
| `storage` | 必选 | 保存主机绑定、浏览根、布局和界面偏好 |
| `vault.metadata` | 可选 | 选择并记住已保存的 SSH 主机 |
| `sftp.read` | 可选 | 列出远程目录并读取文件用于预览 |
| `ui.interact` | 可选 | 打开本地文件选择器、保存文件，并在内置 SFTP 中打开主机 |

可选权限可按需拒绝，但对应的主机选择、文件读取、本地文件打开、另存到本地或内置 SFTP 功能将不可用。

## 安全与隐私

- 插件只保存宿主返回的不透明 `hostBindingToken` 和公开主机元数据。
- 插件不读取 SSH 密码、私钥或 Vault 凭据。
- 插件代码不包含遥测，也不主动向外部网络发起请求。
- 远程文件读取通过用户授权的 Vault 主机和 SFTP 能力完成。
- HTML 和 Markdown 安全预览不执行 JavaScript，不加载外部脚本、样式、字体、媒体或远程图片。
- 图片在本地解码后转换为宿主允许的 CSS 渐变分片，不依赖动态图片 URL、`canvas` 或内联 SVG。
- 所有 HTML、样式和图片输出都经过节点数、文本长度、属性大小、图片数量和传输字节预算约束。

## 宿主限制

资源管理器的能力受 Netcatty 1.2.4 插件契约和宿主视图安全策略约束。

| 限制项 | 当前行为 |
| --- | --- |
| 远程文件读取 | 单文件最多读取 2 MiB |
| 本地文件打开 | 单文件最多读取 16 MiB |
| 远程目录 | 单目录最多 2000 项，单次操作超时 30 秒 |
| 文件树显示 | 最多渲染 360 行，目录树内部深度上限为 64 |
| 视图节点 | 单视图最多 4096 个节点，深度 32 |
| 文本与属性 | 单文本节点和单属性 128 KiB，整棵树累计文本与属性 1 MiB |
| 更新批次 | 单次宿主变更批次约 1 MiB |
| HTML 安全树 | 最多 800 个节点、120,000 个文本字符、4 张图片、约 650,000 字节输出 |
| Markdown 安全预览 | 最多处理前 512,000 个字符 |
| 图片输入 | 最大边长 10,000 像素，最多 1600 万输入像素 |
| 图片输出 | 最多约 400,000 个采样像素、最大边长 1024、最多 12 个 CSS 分片 |
| 编辑器内容 | 根据宿主传输预算截断，并在界面明确提示 |
| 宿主编辑器页签 | 插件 SDK 不能创建宿主文件编辑器页签，文件树和预览位于同一插件视图 |
| 系统默认程序 | 插件不能直接调用 `shell.openPath`，需另存到本地或使用内置 SFTP |

图片预览是宿主安全策略内的降采样显示，不等于原图无损渲染。复杂图片或高噪声图片仍可能低于原始分辨率。为减轻缩放和非整数 DPR 下的横向接缝，每个分片会额外覆盖 1 px。

## 开发与测试

### 环境要求

- Node.js 22 或更高版本
- npm
- Git

### 本地命令

```powershell
npm ci
npm test
npm run build
npm run smoke:ui
npm run pack
npm run validate
```

| 命令 | 作用 |
| --- | --- |
| `npm test` | 运行 `tests/*.test.mjs` 中的单元测试 |
| `npm run build` | 使用 esbuild 生成浏览器端插件包并复制清单与文档 |
| `npm run smoke:ui` | 使用 jsdom 和宿主策略夹具运行插件界面冒烟测试 |
| `npm run pack` | 构建、执行官方兼容性检查、生成 `.ncpkg` 和 `SHA256SUMS` |
| `npm run validate` | 使用 `@netcatty/plugin-cli` 校验当前 `.ncpkg` |

测试使用仓库内的宿主策略夹具，不依赖 `github/Netcatty` 工作树，也不需要修改 Netcatty 桌面应用。

## 项目结构

```text
.
├─ src/
│  ├─ ExplorerApp.jsx          # 左侧栏界面、文件树、连接与预览流程
│  ├─ index.jsx                # 插件入口
│  ├─ renderers/               # 图片解码、分片、Markdown 与安全 HTML
│  ├─ services/                # 路径、文件类型、树状态与预览分派
│  └─ styles.css               # 插件界面样式
├─ tests/                      # 单元测试、图片夹具和宿主策略夹具
├─ scripts/
│  ├─ pack.mjs                 # 兼容性检查、打包与 SHA-256 生成
│  └─ smoke-ui.mjs             # 插件界面冒烟测试
├─ vendor/                     # Netcatty SDK、契约和 CLI 的本地依赖包
├─ dist/
│  ├─ netcatty-explorer-0.1.8.ncpkg
│  └─ SHA256SUMS
├─ build.mjs
├─ netcatty.plugin.json
├─ package.json
├─ CHANGELOG.md
├─ THIRD_PARTY_NOTICES.md
└─ LICENSE
```

## 版本与发布

当前版本为 `0.1.8`，对应 Git tag 为 `v0.1.8`。版本号同时记录在以下文件中，发布前必须保持一致：

- `netcatty.plugin.json`
- `package.json`
- `package-lock.json`

Git tag 使用 `vMAJOR.MINOR.PATCH` 格式，并创建为附注 tag。GitHub Release 资产包含：

- 一个可安装的 `netcatty-explorer-<version>.ncpkg`
- 一个记录安装包 SHA-256 的 `SHA256SUMS`

发布流程如下：

1. 同步更新插件清单、`package.json`、`package-lock.json` 和 `CHANGELOG.md`。
2. 运行 `npm test`、`npm run smoke:ui`、`npm run pack` 和 `npm run validate`。
3. 提交全部变更并创建 `vX.Y.Z` 附注 tag。
4. 推送 `main` 分支和 tag。
5. 创建对应 GitHub Release，上传 `.ncpkg` 与 `SHA256SUMS`。

README 会被打进 `.ncpkg`，因此 README 不内嵌安装包自身的 SHA-256。最终校验值以 Release 资产 `SHA256SUMS` 和 Release 说明为准。

## 常见问题

### 导入后没有看到「资源管理器」

确认插件已启用，权限已确认，然后重新打开终端页面或重新打开插件视图。确认 Netcatty 版本不低于 1.2.4。

### 无法选择主机

确认已授予 `vault.metadata` 权限，并在 Netcatty Vault 中至少保存了一个 SSH 主机。

### 文件树为空或无法读取目录

确认已授予 `sftp.read` 权限，当前主机可连接，且输入的目录存在。设置根目录失败时，界面会保留原文件树并显示错误信息。

### 图片清晰度低于原图

Netcatty 插件视图禁止动态 `data:` 图片、远程图片、`canvas` 和内联 SVG，因此插件只能生成受节点和样式预算约束的 CSS 像素分片。需要查看原图时，可使用「另存到本地…」或「内置 SFTP」。

### 为什么不能直接用系统默认程序打开

Netcatty 1.2.4 的沙箱插件 API 未开放 `shell.openPath`，且 `openExternalUrl` 仅允许 HTTPS。可使用「另存到本地…」后双击文件，或转到内置 SFTP。

### Markdown 或 HTML 中的图片没有显示

远程文档只加载通过 SFTP 可读取的图片路径和 `data:` 图片，外部网络图片会被安全策略阻止。本地单文件模式无法枚举同目录文件，因此本地文档中的相对图片不可用。

### 为什么不会跟随终端切换

插件采用手动主机与浏览根设计，不申请终端控制或终端元数据能力。切换终端不会改变资源管理器当前主机或目录，每个主机分别保存自己的浏览根。

### 从 GitHub 安装时找不到安装包

确认仓库最新稳定 Release 已发布，且包含 `.ncpkg` 资产。也可以直接从 Release 页面下载安装包后手动导入。

## 贡献

欢迎提交 Issue 和 Pull Request。

- 报告问题时请附上 Netcatty 版本、插件版本、复现步骤和脱敏后的错误信息。
- 提交代码前请运行 `npm test`、`npm run smoke:ui`、`npm run pack` 和 `npm run validate`。
- 请保持插件 ID `com.netcatty.resource-explorer` 不变，以免破坏已有安装的升级路径。
- 涉及宿主能力的改动需遵守 Netcatty 插件契约与视图安全预算。

## 许可证

本项目按 GNU General Public License v3.0 or later 发布，详见 [LICENSE](./LICENSE)。

第三方依赖及其许可证说明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
