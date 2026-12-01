# 给 Termux / Windows 11 Codex 的第一轮提示词

使用方式：把 SPEC.md 和本文件放入准备开发的独立项目目录；将下面代码块内文字发给执行代码的 Codex。第一轮只交付 v0.1。

```text
请阅读当前项目的 SPEC.md 和适用的 AGENTS.md，直接实现 SPEC 中的 v0.1，不只给计划。你是执行代码的 Codex；SPEC 已确定架构、交互和后续阶段，本轮只做可运行的 Web 外壳、mock 演示、Vite 代理、真实 Mihomo API 只读连通。

先检查当前目录、已有文件、操作系统、Node/npm 和依赖兼容性。沿用合理的现有工程；空目录则初始化 React + TypeScript strict + Vite + Tailwind CSS 3.4/PostCSS + HashRouter + Zustand，使用 npm 并保留 lockfile。只修改本项目，不覆盖其他项目，不修改或重启 Mihomo。Termux 不默认使用 sudo 或安装全局工具。

本轮必须完成：
1. 中文暗色手机布局，底部四页导航：首页、策略、连接、设置；支持 360px 窄屏、安全区、48px 点击区。首页/策略展示分组、直接成员和可解析出口，详情从底部抽屉打开。连接页说明该功能将在 v0.4 开放。
2. 默认进入明确标注的 mock 演示，至少有嵌套组、自动组、超长名称、中文/emoji/斜杠/空格/百分号等数据。真实数据和演示数据严格隔离。
3. 独立 API 契约、URL 构造、响应校验、WebFetchTransport 和 mock client；UI 不直接请求接口。secret 只在本机设置页输入并保存在内存，不能写入文档、日志或构建环境变量。
4. Vite 只监听 127.0.0.1:5173，strictPort；服务端通过 MIHOMO_CONTROLLER_URL 配置目标，提供 .env.example 并忽略 .env.local。/mihomo 代理同时支持 HTTP/WS，移除前缀并保留原始编码和 query；不转发 HMR。首轮不创建业务 WS 订阅。
5. 设置页主动连接真实模式，只 GET /version 和 /proxies，支持手动刷新、401、超时、格式错误和断开状态。默认 9090 只是示例；目标来自服务端配置，不做无效的地址编辑框。真实失败不自动回落成 mock 成功。
6. 动态路径段统一只 encodeURIComponent 一次，query 用 URLSearchParams，JSON 成员名保留原文；统一请求层正确处理空响应 204。会话切换取消旧请求，丢弃迟到数据。
7. 对关键 URL/响应/会话逻辑添加有意义的 Vitest 测试，使用本地临时测试服务验证 Vite 转发特殊字符路径。完成 npm run typecheck、npm test -- --run、npm run build，并实际启动开发服务验证能返回页面。
8. README 写出 Termux 和 Windows PowerShell 的安装、启动、修改非敏感端口配置和重启步骤。生成 docs/ACCEPTANCE.md 与 docs/PROGRESS.md，记录已测/未测及下一阶段边界。

本轮不实现选择节点的 PUT、连接 DELETE、可执行场景、主动测速、实时流、Capacitor 或 Android 工程。组详情为只读，明确说明 v0.2 才开放切换。

当前尚未提供真实 proxy-groups、节点名、高频场景、端口和是否启用 secret。不要猜测个人配置，不要扫描其他端口或配置文件，不要索要明文 secret。先完成 mock 和全部不依赖这些信息的实现；仅在默认/已配置地址可用且不需要未知凭据时验证真实只读 API。缺少凭据或 controller 未运行时，准确记录未验证项，并保留可在手机本地连接的入口。

正常实现选择自行决定，不需要反复确认。若没有浏览器工具，不宣称触屏和视觉验收已完成，提供具体人工验收步骤。不要为了通过测试削弱 SPEC 约束；不要自动提交、推送或发布。

结束时简要汇报：实际完成范围、关键文件、验证命令与结果、真实连通是否验证、启动命令和访问地址、还需人工确认的项目。完成 v0.1 后停在阶段边界，不自动实现 v0.2。
```
