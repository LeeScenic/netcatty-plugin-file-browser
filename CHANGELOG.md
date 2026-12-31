# 更新日志

本文件记录 Netcatty File Browser 的公开版本变化。版本号遵循 [语义化版本](https://semver.org/lang/zh-CN/)，Git tag 使用 `vMAJOR.MINOR.PATCH` 格式。

## [未发布]

暂无。

## [0.1.8] - 2026-12-31

首个公开版本。

### 新增

- 在 Netcatty 终端左侧栏提供 SFTP 资源管理器视图。
- 支持手动选择并记住一个或多个 Vault SSH 主机。
- 支持输入远程目录并设为浏览根，每个主机独立保存浏览根。
- 支持 VS Code 式原地文件树、懒加载目录、名称筛选、拖动分栏和文件树折叠。
- 支持 Markdown、HTML、文本与代码、PNG、JPEG、GIF 和 BMP 预览。
- Markdown 与 HTML 支持「安全预览 / 源码」切换。
- 支持将未截断的远程图片、Markdown 和 HTML 另存到本地。
- 支持从资源管理器跳转到 Netcatty 内置 SFTP。
- 支持通过宿主文件选择器打开本地单文件，单文件上限为 16 MiB。

### 安全

- HTML 与 Markdown 统一经过安全 HTML 清洗和宿主预算控制。
- 安全预览禁止执行 JavaScript，并阻止表单、iframe、事件属性、外链资源和远程图片。
- 图片通过本地像素解码和 CSS 渐变分片显示，不依赖动态图片 URL、`canvas` 或内联 SVG。
- 插件只保存不透明主机绑定令牌和公开元数据，不读取 Vault 凭据。

### 已知限制

- Netcatty 1.2.4 插件 API 不允许直接调用系统默认程序，需另存到本地或使用内置 SFTP。
- 远程单文件读取上限为 2 MiB，本地单文件打开上限为 16 MiB。
- 图片预览受宿主视图预算约束，属于降采样显示。
- 插件不支持自动跟随活动终端，主机与浏览根由用户手动选择。

[0.1.8]: https://github.com/LeeScenic/netcatty-plugin-file-browser/releases/tag/v0.1.8
