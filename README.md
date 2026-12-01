# Mihomo 掌上控制台 v1.0

中文竖屏 OLED 暗黑控制台，支持 Termux Vite 开发与独立 Android APK。前端使用 React、TypeScript、Tailwind 和 Zustand。[Android 构建与真机验收](docs/APK-MIGRATION.md)包含 GitHub Actions 和 Windows 11 的签名步骤。

## 启动

需要 Node `^20.19.0 || >=22.12.0` 与 npm。本机为 Termux Android ARM64 / Node 24.22.3。

```sh
cd ~/mihomo-console-plan
npm ci
npm run dev
```

本机打开 **http://127.0.0.1:5173/**。Vite 监听 `0.0.0.0:5173` 并启用 strictPort。Windows 11 PowerShell 中进入复制后的项目目录，执行同样的 npm 命令；不要跨平台复制 node_modules。

默认直接连接真实 `/mihomo`，Secret 默认仅在当前会话有效。接口失败保留错误，可主动点击“进入演示模式”，也可在设置切换；不会自动混入演示数据。刷新页面恢复真实模式。

## 本机 API 与鉴权

Vite 把 `/mihomo` 的 HTTP / WS 请求转发到 controller。通用默认上游为 `http://127.0.0.1:9090`；当前设备实际为自签证书 HTTPS，已有被 git 忽略的 `.env.local`：

```dotenv
MIHOMO_CONTROLLER_URL=https://127.0.0.1:9090
MIHOMO_ALLOW_SELF_SIGNED=true
```

自签选项仅允许用于本机 HTTPS 上游，不关闭全局 TLS 校验。其他设备若使用普通 HTTP，则不启用此项。修改上游配置后重启 Vite。浏览器 API Base 保持 `/mihomo`，Secret 在设置页本地输入，不进入环境文件或项目日志。

设置支持完整 API Base URL，由浏览器直连时需要控制接口允许跨域。手机和 Windows 上的 127.0.0.1 分别指各自设备。Vite 代理不包含在 dist 中；`npm run preview` 仅预览静态打包，不自带 `/mihomo` 代理。

Web 设置和场景存入 localStorage，Android 使用 Preferences。勾选「记住 Secret」并保存后，Web 才在本地存储凭据，Android 使用 Keystore 加密保存。

## 功能

- 默认真实模式；版本、流量 WS 与鉴权/网络错误提示；真实和演示会话隔离。
- 四个主入口、三个次级入口、后台底池分层；缺失组自动跳过。`/proxies` 和可选 provider 元数据并发合并，缺少节点详情也不阻止合法成员选择。
- 原始节点名作为 API 标识；Emoji 规范化只用于展示分类，分为链式中转、自建与保底、商业机场、基础与其他，不再按国旗细分。
- 选点抽屉：分类折叠、当前分类自动展开、搜索展开命中分类、默认/延迟排序、全组测速、独立徽标单节点测速、手动清理本组连接。未知延迟灰色，<120ms 绿色，120–300ms 琥珀色，>300ms/超时红色。
- 总览悬浮场景条：四个默认预设及自定义场景，合法映射并发执行、无效项跳过计数、回读核验、一次连接快照与去重清理、结果摘要。
- 场景管理：刷新后快照保存业务入口直接选择；修改名称/目标、增删映射、删除场景、恢复默认。真实/演示场景分别存入 `mihomo.scenes.real.v1` / `mihomo.scenes.mock.v1`，刷新后恢复。快照保存直接成员而非递归叶子，以保持 group.all 合法关系。
- 连接审计：WS 实时流、两秒 REST 降级、不重叠请求、恢复 WS 后停止轮询；暂停/恢复，后台与离页清理；总数/累计流量、策略胶囊与域名/IP 过滤、规则/payload/完整链路、单条流量与断开。
- 当前筛选连接按冻结 ID 批量断开；全部断开有二次确认。并发删除最多 4，按组清理使用 chains 原名交集；没有连接到相关策略组的共享叶子连接不受影响。

全组测速按本轮指定使用 `/group/{name}/delay`，之后回读组状态；该内核 API 可能清除自动组固定选择。切换与清理不是内核原子操作，应用明确呈现失败/待核验结果，不自动重发 PUT 或回滚。

Android 通过显式 CapacitorHttp 请求控制器。速率 WS 不可用时由相邻连接快照估算，恢复后自动切回。

## v0.5 单手交互与体检

- 共用抽屉顶部把手下拉跟手，超过 96px 或快速下滑关闭；短拉回弹、遮罩关闭、内部滚动隔离与 body 锁定，保留焦点管理。
- 前台/网络恢复静默刷新与 WS 立即重连，顶部轻量状态条；总览顶部下拉刷新、OLED 骨架，卡片/胶囊按压缩放、双击当前 Tab 回顶。
- 设置里的触觉反馈默认开，支持时使用 12/18/25ms 轻震；不支持不影响操作，开关即时保存。
- 场景条固定体检按钮；选点抽屉可直接体检当前落地节点。上半区探测浏览器默认分流出口，默认隐藏 IP，展示地区/ASN/ISP、来源、评分规则与缓存时间。
- ipapi.is 失败/限流降级 ipwho.is；外部源可能不允许浏览器 CORS，错误会明确展示。主源匿名响应缺风险字段时显示不可评估，备用仅提供基础信息，不伪造分数。完整数据按启发式规则评分，标签不等于住宅认证或业务解锁。
- 下半区通过 Mihomo 对指定节点并发测试 Google/Gemini、ChatGPT、Claude、GitHub，逐项显示延迟或不可达，不切换策略。目标 URL 可达不代表登录/账号可用。
- 出口缓存与按原始节点名的连通缓存分开存入当前平台的本地存储，按模式和 API Base 隔离，超过 24 小时标记过期；总览只展示叶子节点的连通缓存，不冒称已测该节点的出口 IP。缓存包含供用户主动显示的完整 IP，界面默认脱敏，不写入日志。

外部 HTTP 通过 `externalRequest` 隔离控制器凭据。Android 配置与验收见 [APK-MIGRATION.md](docs/APK-MIGRATION.md)。

## 结构与验证

v0.5 新增 `api/probe.ts`、`store/health.ts`、`features/health/`、`components/PullToRefresh.tsx`、`utils/gestures.ts`、`utils/haptics.ts`；既有抽屉、请求、页面与 store 层原位扩展。

```sh
npm test -- --run
npm run test:proxy
npm run build
```

`build` 先运行 TypeScript strict 检查，再打包到 dist。代理测试使用独立临时上游，验证特殊字符路径、测速 query、traffic/connections WS，结束后关闭测试服务，不修改真实内核。

验证边界见 [PROGRESS.md](docs/PROGRESS.md)，手动验收见 [ACCEPTANCE.md](docs/ACCEPTANCE.md)，完整文件清单见 [FILES.md](docs/FILES.md)。

接口参考：[Mihomo 官方 API](https://wiki.metacubex.one/api/)、[Vite 代理文档](https://vite.dev/config/server-options.html#server-proxy)。

外部数据字段依据：[ipapi.is 文档](https://ipapi.is/developers.html)、[ipwho.is 文档](https://ipwhois.io/documentation)。
