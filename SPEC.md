# Mihomo 单手控制台 SPEC

> 最新交付 v0.5.0：在 v0.4 上追加抽屉拖拽、静默恢复、下拉刷新、触觉反馈和出口/指定节点体检。当前执行合同见 [V0.5-SCOPE.md](docs/V0.5-SCOPE.md)；原始路线与历史范围继续保留，不覆盖已实现的代理与编码规范。

> 当前交付为 v0.4.0：用户已授权将真机修复、v0.2 场景引擎、v0.3 测速/折叠选点、v0.4 连接审计合并实现。最新合同见 [V0.4-SCOPE.md](docs/V0.4-SCOPE.md)，优先于本文下方原始阶段限制，包括并发场景切换、失效映射跳过、group delay 接口、两秒连接轮询及确认后的全量断开。个人分层与四个场景已录入；默认真实模式。

> 执行补充：用户在后续开发指令中调整了本轮 v0.1 范围，包括三 Tab、0.0.0.0:5173、指定 OLED 配色、localStorage 设置，以及轻量节点切换/定向连接清理/连接列表/流量 WS。冲突处以该指令和 [V0.1-SCOPE.md](docs/V0.1-SCOPE.md) 为准；以下原始阶段规划保留供后续参考。没有新增真实个人策略组或场景资料。

状态：可开工；个人配置待补齐。本文是产品、架构、交互和分阶段验收依据。
规划日期：2026-12-01。代码由 Termux / Windows 11 上的 Codex 执行。

## 1. 目标与范围

制作一个自用、中文、竖屏暗色的 Mihomo 控制台。底层继续运行现有 Mihomo；应用通过 external-controller REST / WebSocket API 展示状态、选择策略组成员、执行场景，并清理受影响的活跃连接。

- v0.1–v0.5：Termux 本地 Vite Web 原型，在同一部手机浏览器中调试真实接口和单手手感。
- v1.0：Windows 11 构建 Capacitor Android APK，使用个人签名，可离线打开本地页面。
- 本项目负责控制界面。Mihomo 的运行、代理流量接管、VPN/TUN 权限、订阅管理仍由现有运行环境负责。
- 不纳入 v0.x：内核下载/启动/停止、Android VPNService、订阅编辑、YAML 写回、规则编辑、内核更新、云同步、多用户、全量日志中心。
- 首页的“已连接”仅表示控制 API 可访问；不得据此宣称设备流量已被接管或外网可用。

## 2. 未填写信息与默认决策

原始需求里的 proxy-groups、节点名、场景、端口、secret 状态、功能排序均为占位文本，不能当作真实配置。

| 信息 | 当前状态 | 开工方式 |
| --- | --- | --- |
| proxy-groups | 未提供 | 运行时从 `/proxies` 发现，类型与引用关系以真实响应为准 |
| 节点命名 | 未提供 | 保留原名；不按地区、旗帜、编号猜含义 |
| 2–4 个高频场景 | 未提供 | 真实场景初始为空，提供绑定入口；演示场景仅属于 mock |
| controller 地址 | 未提供 | 开发示例为 `http://127.0.0.1:9090`，标注“示例，待验证” |
| secret | 是否启用未知 | 设置页选择“无 secret”或“输入 secret”；在手机本地输入 |
| 优先级 | 未提供 | 暂按连通 → 切换与清理 → 场景 → 测速与连接 → 稳定性推进 |

首次打开进入明确标注的 mock 演示。进入真实模式必须主动点击“连接本机”，只进行当前阶段允许的请求。真实连接失败保留错误状态，不能自动用 mock 数据伪装成功。

这些默认值允许开工，不代表用户已经确认了真实分组、场景或端口。后续补充信息时只调整配置和必要映射。

## 3. 技术与分层

默认采用：React + TypeScript strict + Vite + Tailwind CSS 3.4/PostCSS + npm。选择 Tailwind 3.4 是本项目的 Termux 兼容性决策；不混用 v4 的安装方式。Vite、React、TypeScript 的具体兼容版本由执行端依据已安装 Node 和包的 engines 选择，并提交 lockfile。

- React Router 使用 HashRouter，页面为首页、策略、连接、设置。
- 应用会话、展示偏好、动作状态用 Zustand；API 和动作编排写在独立模块。v0.x 不同时引入另一套请求状态框架。
- REST 使用原生 fetch 适配器；WebSocket 使用独立流适配器；mock 实现同一业务接口。
- Vitest 用于 URL、解析、切换与清理、场景等关键逻辑。浏览器自动化工具仅在环境支持时使用。
- v0.x 不安装 Capacitor、不创建 Android 工程，只预留接口。

```mermaid
flowchart TD
  UI[React 页面 / 底部抽屉] --> State[会话与动作状态]
  State --> Actions[切换与场景编排服务]
  Actions --> Client[Mihomo 业务接口]
  State --> Client
  Client --> Mock[Mock 实现]
  Client --> Rest[HTTP Transport]
  Client --> Streams[Stream Transport]
  Rest --> Web[Vite 开发代理 /mihomo]
  Streams --> Web
  Web --> Core[本机现有 Mihomo]
  Rest -. v1.0 .-> Native[CapacitorHttp]
  Native --> Core
  Streams -. v1.0 .-> WS[原生 WebView WebSocket / REST 降级]
  WS --> Core
```

业务组件禁止直接 fetch、拼 API 路径或创建 WebSocket。单组选择与多组场景必须共用动作编排服务，保证清理语义一致。

建议目录按阶段逐步建立，不创建空壳占位文件：

```text
src/
  app/                    # 路由、布局、会话生命周期
  components/             # BottomNav、BottomSheet、状态条、列表行
  features/
    home/
    proxies/
    connections/
    scenes/
    settings/
  domain/                 # 领域类型、分组图、绑定校验、清理匹配
  services/               # 切换/场景串行编排
  api/
    contracts.ts          # 业务接口与 Transport 契约
    paths.ts              # 路径段、查询参数唯一构造入口
    decode.ts             # 不可信响应的运行时检查与标准化
    mihomo-client.ts
    transports/           # web-fetch，v1.0 再增加 capacitor-http
    streams/              # 浏览器 WS，后续增加 REST 降级
  store/
  mocks/                  # 独立数据、可控错误、同接口实现
  styles/
docs/
  ACCEPTANCE.md           # 人工验收步骤与实测记录
  PROGRESS.md             # 已完成、验证方式、下一阶段
  APK-MIGRATION.md        # v0.5 产出
```

## 4. Termux 开发连接规范

### 4.1 地址与代理

- Vite 默认 `host: '127.0.0.1'`、`port: 5173`、`strictPort: true`。
- 手机浏览器访问 `http://127.0.0.1:5173`。
- Web 客户端 REST 基址固定 `/mihomo`，不从浏览器直接访问 controller。
- Vite 服务端读取 `.env.local` 中的 `MIHOMO_CONTROLLER_URL`；默认示例为 `http://127.0.0.1:9090`。
- 代理只匹配 `/mihomo` 路径边界，去掉此前缀，保留后续原始百分号编码和查询字符串；设置 `changeOrigin: true`、`ws: true`。
- `/mihomo/proxies` 转发为 controller 的 `/proxies`；WS 同理。Vite HMR 的连接不得转发到 Mihomo。
- 地址必须是 http/https origin，不接受账号密码、路径、query、fragment。不得拿 mixed-port / socks-port 充当 controller 端口。
- 开发设置页明确显示“开发代理：/mihomo；目标来自 .env.local”。目标是只读信息，改端口需修改文件并重启 Vite；不能做一个不影响代理的假地址编辑框。
- 将已校验的非敏感目标地址显式暴露给 UI 用于展示；不要将整份环境变量暴露给前端。
- `.env.example` 可提交，`.env.local` 和 `.env.*.local` 忽略。secret 不使用 `VITE_*`，不写进构建产物。

环境示例仅包含非敏感地址：

```dotenv
MIHOMO_CONTROLLER_URL=http://127.0.0.1:9090
```

Vite 代理是开发服务能力；`npm run build` 生成的 dist 不包含代理服务器。v0.x 真实 API 联调按 `npm run dev` 进行，不能把 dist 单独打开当作真实连接验收。

依据：[Vite server.proxy](https://vite.dev/config/server-options.html#server-proxy)。

### 4.2 鉴权与会话

- REST：secret 非空时发送 `Authorization: Bearer <secret>`，空时省略。
- 浏览器 WebSocket 无法设置任意 Authorization 请求头；secret 非空时用查询参数 `token`，通过 URLSearchParams 编码；空时省略。
- 开发 WS URL 由当前页面 origin 构造，把 http/https 替换成 ws/wss，路径使用 `/mihomo/...`。
- token 只出现在必要的 WS 连接 URL 中；应用输出、诊断、截图说明与自定义代理错误日志必须隐藏 Authorization 和 token。
- secret 仅存内存，刷新后重输；密码框默认掩码。v0.x 不把它写到 localStorage、sessionStorage、导出 JSON 或进度文件。
- 模式、非敏感偏好和场景绑定可以持久化；mock 与真实绑定使用不同存储命名空间。
- 切换 mock/真实、更新凭据或断开连接时递增 `sessionEpoch`，取消旧请求、关闭旧 WS，丢弃旧会话迟到响应。
- 正在进行写动作时锁定会话切换；网络中断仍由动作服务完成状态核验与结果记录。

鉴权依据：[Mihomo authentication 源码](https://github.com/MetaCubeX/mihomo/blob/Meta/hub/route/server.go)。

## 5. API 契约与数据处理

### 5.1 最小接口集

| 能力 | REST / WS | 阶段 |
| --- | --- | --- |
| 内核版本 | `GET /version` | v0.1 |
| 节点和策略组快照 | `GET /proxies` | v0.1 |
| 某组/节点详情 | `GET /proxies/{name}` | v0.2 |
| 切换成员 | `PUT /proxies/{group}`，JSON `{ "name": 原始成员名 }` | v0.2 |
| 活跃连接快照 | `GET /connections` | v0.2 清理；v0.4 展示 |
| 关闭指定连接 | `DELETE /connections/{id}` | v0.2 |
| 单节点延迟 | `GET /proxies/{name}/delay?url=...&timeout=5000` | v0.4 |
| 连接实时流 | `WS /connections?interval=1000` | v0.4 |
| 上传/下载速率 | `WS /traffic` | v0.4 |

v0.x 不调用 `DELETE /connections`（全部断开），不调用配置重载、重启、更新或规则写接口。

接口参考：[Mihomo API](https://wiki.metacubex.one/api/)、[代理路由实现](https://github.com/MetaCubeX/mihomo/blob/Meta/hub/route/proxies.go)、[连接路由实现](https://github.com/MetaCubeX/mihomo/blob/Meta/hub/route/connections.go)。以实际内核响应验证兼容性，不仅凭版本字符串判断。

### 5.2 路径与响应硬约束

1. 所有动态路径段统一经过一次 `encodeURIComponent(rawNameOrId)`。不编码整条路径，不预先 decode 用户原名，不对已生成路径再次编码。
2. 请求体里的成员名保持原始字符串；查询参数一律用 URLSearchParams。
3. 原始名称作为标识，展示别名只能影响 UI。不能删除 emoji、trim 节点原名、按 `/` 拆节点名，或把空格替换后用于 API。
4. 测试至少包含 `🚀 总出口 / A&B #1? 50%`、`香港/01`、`literal%2Fname`、中文、空格、`+`、`&`。验证客户端与实际 Vite 转发都不发生路径误拆、query 注入或双重编码。
5. 204 无响应体，直接作为 void 成功；禁止统一 `response.json()`。
6. 响应数据从 unknown 开始校验。未知附加字段忽略，必需字段异常显示“响应格式不兼容”，不让页面白屏。
7. 常规 REST 超时默认 8 秒；测速接口内核 timeout 为 5 秒，客户端超时为 8 秒。支持取消；不要叠加重试造成并发。
8. GET 可由用户重试。PUT 超时或断网不得自动重发，必须回读判断实际状态；DELETE 的重试仅针对冻结的连接 ID。
9. 401 显示“鉴权失败，请检查 secret”，暂停自动重连；网络不可达与响应结构错误分别展示。

### 5.3 节点、组和链路

- `/proxies` 返回对象按原名索引；对外只暴露标准化领域对象。
- 依据响应的组类型和 `all` 区分组与节点；未知类型保留展示，不擅自允许写操作。
- v0.x 仅对 `Selector` 开放手动选择。URLTest / Fallback / LoadBalance 等展示状态和成员，标明自动策略，不做固定选择或解除固定。
- 展示“直接选择项”与“解析后的当前出口”两个概念。例如 `业务组 → 地区组 → 节点`，不能把叶子节点冒充业务组的直接 `now`。
- 逐层解析需要 visited 集合和深度上限（例如 16）；缺失引用、环、LoadBalance 多出口显示实际限制，不编造单一出口。
- 收藏/置顶仅为本地显示配置；默认尊重内核 hidden 标志，设置页可选择显示隐藏组。
- 名称在 `chains` 中的匹配使用原始字符串完全相等，不依赖链路顺序。
- delay 缺失、0、请求失败均不显示为“0 ms 极快”；分别显示“未测速”或“超时/不可达”。展示历史值时附上时间或“历史”。

## 6. 切换与受影响连接清理

这是 v0.2 起所有写操作必须经过的公共服务，不能由各页面分别实现。

### 6.1 范围

- 默认每次由本应用发起、实际改变选择的 Selector 都视为关键组，执行联动清理，无需先填写关键组列表。
- 选择与 `now` 相同的成员是 no-op，不 PUT、不清理。
- 不支持把应用内清理关闭后继续切换的默认路径。
- 外部面板写入或自动策略自身漂移只刷新展示，v0.x 不后台追踪并自动断连接。
- Mihomo 负责后续新连接的路由；本应用关闭旧连接以促使客户端重建，不承诺业务应用一定立即重连。

### 6.2 单组切换流程

1. 获取应用级写锁；阻止重复点击和其他场景写入，生成 actionId。
2. 刷新相关组，确认它是可写 Selector、目标仍在 `all`、选择确实不同；记录旧 `now`。
3. 发送一次 PUT。204 表示写入被接受；回读实际选择确认。UI 只显示待处理态，不提前把目标标成已完成。
4. PUT 超时或响应丢失时，回读相关组：若实际已变为目标，记为已核实切换；仍是旧值则报告未生效；读不到则报告“结果待核验”，停止后续写入。
5. 对得到 204 或已通过回读证实发生改变的组，加入 `changedGroups`。即使随后发现外部竞争或回读失败，也为已经接受的改动尝试清理。
6. 获取一份新的 `/connections` 快照。筛选 `chains` 包含任一 changedGroups 原名的连接，按 ID 去重并冻结待清理集合。
7. 只对该集合逐个 `DELETE /connections/{encodeURIComponent(id)}`，并发上限 4。没有匹配连接即视为清理完成。
8. 刷新相关组与连接快照，记录切换结果、清理请求成功数/失败数，释放锁。

清理匹配纯函数语义：

```text
affected(c, changedGroups) =
  c.id 有效 AND c.chains 为字符串数组
  AND c.chains.some(name => changedGroups.has(name))
```

不能只按旧叶子节点名断开：多个不相关策略组可能共用该节点。不能使用域名包含、组名子串、地区名称或递归图的所有潜在分支扩大清理范围。

示例（仅算法演示）：

| 活跃连接 chains | 改动组：`地区选择` | 结果 |
| --- | --- | --- |
| `["香港/01", "地区选择", "视频"]` | 名称精确命中 | 关闭 |
| `["香港/01", "独立下载"]` | 只共用叶子 | 保留 |
| `["DIRECT"]` | 未命中 | 保留 |
| 缺失或非法 | 无法判定 | 保留并报告无法判断 |

### 6.3 时序边界与部分成功

- Mihomo 不提供“切换并断开受影响连接”的原子 API。单次切换后快照之前，新建且经过该组的少量连接也可能被关闭；这是本原型的明确取舍。
- 每次动作只冻结一次清理集合，不持续扫断后来重建的连接；待重试列表只保存首次集合中的失败 ID。
- 连接已自然结束时按幂等结果处理；当前内核对不存在 ID 的删除返回 204，兼容实现返回 404 时也视为无需再清理。
- 返回 204 代表关闭请求已完成，不代表能证明该连接一定由本次动作实际关闭；UI 使用“已处理 N 条连接”。
- 清理失败不伪报切换失败，也不自动回滚选项。显示“已切换，连接清理未完成”，提供只重试失败 ID 的按钮。
- 获取连接快照失败时显示“已切换，尚未清理”，提供重试。重试成功拿到首次有效快照后冻结 ID；提示重试时该组现存连接将被处理。
- 有连接缺少有效 chains 时显示“部分连接无法判断影响”，不降级为全断。
- 结果待核验时禁用新的写操作，提供刷新核验；已明确接受的变更仍尝试完成对应清理。
- 只有选择已回读确认、清理完成且没有未判定项时，才显示完整成功。

建议动作状态：`idle → validating → applying → verifying → cleaning → success | partial | failed | uncertain`。`partial` 必须附上已生效项和未完成项，`uncertain` 必须支持再次核验。

## 7. 场景模型与执行

场景是明确的“策略组 → 直接成员”映射，不是按节点名猜地区的规则。以下是领域结构示意，不代表用户真实配置：

```ts
type Scene = {
  id: string;
  label: string;
  bindings: Array<{ groupName: string; memberName: string }>;
};
```

- v0.3 提供精简的场景新增/编辑底部抽屉：名称、组选择、该组成员选择，可增加映射行；支持 2–4 个常用场景，也允许为空。
- 同一场景每组只能出现一次；所有名称均从当前 API 数据选择，输入校验后保存。
- mock 可使用“日常”“视频”“工作”示例，真实空间初始不预置这些映射。
- 应用前刷新快照，整体预校验所有映射：组存在、为 Selector、成员属于该组、无重复、目标选择路径不形成环。
- 按目标依赖关系先改内层组，再改引用它的外层组；无依赖项使用稳定顺序。跳过已经满足的项。
- 整个场景占用同一写锁，PUT 串行执行。全部成功或首次失败后停止写入，汇总已接受/已核实的 changedGroups，统一清理一次。
- API 无事务；中途失败报告部分完成，不自动回滚。剩余项需重新基于最新快照预校验后再应用。
- 当前场景高亮必须由全部直接 `now` 与全部 bindings 一致推导；多个场景都匹配时允许显示多个匹配态，不用“最后点击的场景”伪装当前状态。
- 配置更新导致组或成员失效时，场景保留但显示“需要重新绑定”，禁止执行。

## 8. 单手竖屏交互规范

### 8.1 布局与视觉

- 以 CSS 像素 390×844 为主设计，兼容 360×640、412×915；窄屏无水平滚动，桌面居中限制内容宽度约 480px。
- 拇指热区是主要内容区下方约 40%；切换、场景、刷新/应用操作优先在下方。顶部只放只读摘要与低频入口。
- 底部固定四项导航：首页、策略、连接、设置；v0.1 连接页展示真实说明占位，v0.4 才开放列表能力。
- 基础色建议：背景 `#0B0F14`，卡片 `#151C25`，主文字 `#E6EDF3`，次文字 `#9AA9BA`，强调 `#5AA9FF`，成功 `#4CC38A`，警告 `#F0BA55`，错误 `#FF6B7A`。
- 色彩通过 Tailwind token/样式变量集中管理；状态有文字和图标，不能只靠红绿区分。正文建议 15–16px，辅助说明不小于 12px。
- 所有常用点击热区至少 48×48px，列表行高至少 56px；列表间距 8–12px，页面水平内边距 16px。
- 使用 `viewport-fit=cover`、`100dvh` 和 safe-area-inset；页面底部 padding 包含导航高度与安全区，不能遮住最后一行。
- 点击反馈即时，过渡约 120–180ms；尊重 reduced-motion；不依赖 hover、横滑或长按才能执行核心功能。

### 8.2 首页

- 顶部：mock/真实模式、控制 API 状态、版本。v0.4 前不放虚假实时速率。
- 中部：收藏/置顶策略组，展示直接选择项及可解析出口。
- 下部：v0.3 起显示常用场景按钮；真实场景为空时显示“添加场景”。
- v0.2 起点击关键组打开选择抽屉，最多“打开抽屉 → 点选目标”两次点击完成正常切换。
- 不提供含义模糊的电源总开关。API 连接状态与代理实际运行状态必须用准确标签区分。

### 8.3 策略页与选择抽屉

- 组卡片：原始组名、类型、当前直接成员、叶子摘要；收藏入口可在行尾。
- 选择抽屉从底部展开，建议最大 85dvh；标题、关闭按钮、搜索框固定，成员区独立滚动。
- 搜索按显示文本过滤，不改变节点标识。长名称允许两行，能查看完整原名。
- 节点行：完整名称、选中态、历史延迟；v0.4 前只显示已有 history，不生成假测速。
- v0.2 起点击目标立即进入动作状态并锁定该动作；抽屉保留至结果可见。常规切换不弹二次确认。
- 手动选择、延迟测试按钮的事件不得互相触发。
- 键盘弹出时搜索和结果可见；关闭按钮可点击；v1.0 Android 返回键优先关闭抽屉，再处理页面导航。
- 抽屉包含可访问名称、焦点管理、Esc 关闭，关闭后焦点回到触发元素。

### 8.4 反馈与异常

- 加载：骨架或明确状态，不把空白当作“无节点”。
- 断开：保留上次快照并标注“数据已过期”和更新时间，禁用写操作。
- toast 位于底部导航上方，普通成功约 2–3 秒；部分成功与错误还需有可再次打开的结果条。
- 文案示例：“已切换，已处理 3 条连接”“已切换，2 条连接待重试”“切换结果待核验”“控制接口不可达”。
- 禁用按钮给出原因；不得用没有反馈的点击吞掉动作。

## 9. 实时数据、测速与性能

v0.4 实现；v0.1 仅手动刷新只读快照。

- 连接页可见时订阅连接 WS（1000ms）；首页可见时订阅 traffic WS。避免每个组件各建连接。
- 明确区分业务 WS 与 Vite HMR；路由离开、切换会话、页面隐藏和组件卸载时清理订阅与定时器。
- WS 首帧等待超过 5 秒或连续失败 3 次时降级；退避可用 1/2/4/8/15 秒并加少量抖动；401 不进行无限重连。
- 浏览器 WS 错误不能可靠提供 HTTP 状态；鉴权诊断用一次普通 REST 读取辅助判断。
- 连接流不可用时使用每 3 秒一次的 REST 快照，不允许重叠请求；恢复 WS 后停止轮询。
- traffic REST 为持续流，不能当普通一次性 JSON 轮询。traffic WS 不可用时，可从连接快照总字节差/实际时间差估算速率，标记“估算”；首个样本、内核重启或计数回退时显示 `—`。
- 页面隐藏时暂停实时订阅与定时轮询；已发起写操作按既定流程收尾。恢复前台后先重取快照，再恢复订阅。
- `/proxies` 在相关页前台可每 10 秒刷新一次，动作后立即刷新；避免过期回包覆盖动作后的更新。
- 单节点测速使用 `/proxies/{name}/delay`；测试目标 URL 为可配置的非敏感设置，提供明确的示例默认值和 5000ms 超时。
- 批量测速仅对当前组的具体节点去重后排队，最多并发 4；取消时停止发出新任务。测延迟不触发节点选择。
- v0.x 不使用 `/group/{name}/delay` 批量接口，以避免其清除自动策略固定选择的副作用。参考：[Mihomo 策略组测速说明](https://wiki.metacubex.one/en/api/#groupgroup_namedelay)。
- 连接页首批最多渲染 100 行，提供加载更多；支持域名/进程/链路文本过滤，单条关闭。展示字段缺失时用 `—`，不记录全量连接快照到持久化存储。

## 10. 分阶段执行任务与验收

执行原则：一次只完成当前指令明确指定的阶段；阶段内自行解决常规实现问题，完成后汇报结果，不提前跨阶段。缺少个人配置时保留未配置态，继续完成不依赖该信息的工作。

### v0.1：可运行外壳与真实 API 只读连通

交给 Codex 的任务：

1. 检查现有目录、AGENTS.md、Node/npm 和平台；在独立项目目录初始化兼容的 React/TS/Vite/Tailwind 工程。
2. 建立四页导航、暗色布局、safe area、只读组列表/详情抽屉、设置页与明确的 mock 标识。
3. 实现路径构造、最小响应校验、WebFetchTransport、mock client、会话失效机制。
4. 配置 Vite 的 `/mihomo` REST/WS 代理；此阶段仅验证配置，不创建业务 WS 订阅。
5. 实现真实模式的 `/version`、`/proxies` 读取与手动刷新，secret 在本机 UI 输入。
6. 测试 URL 编码、200/204 响应处理、401/超时/格式错误、会话过期响应隔离；通过本地测试服务器验证 Vite 的编码路径转发。
7. 编写 README、人工验收步骤、进度记录，提供实际启动地址。

验收：

- `npm install`、`npm run dev`、`npm run typecheck`、`npm test -- --run`、`npm run build` 有清晰结果；已经有 lockfile 时使用合适的 npm ci。
- mock 无外部依赖可完整浏览；真实模式不混入 mock 项目；长名/特殊字符不破坏布局。
- 真实 API 可用且无需未知凭据时，实际读取版本与组列表；无法读取时记录“未验证真实连通”和具体原因，不伪称通过。
- 应用真实路径没有 PUT/DELETE，也不显示可用的切换按钮。只读详情明确说明切换将在 v0.2 开放。
- 若执行环境没有浏览器工具，完成源码、构建和 HTTP 代理验证，并把触屏/视觉项标记为待人工确认。

### v0.2：单组切换与连接清理

交给 Codex 的任务：只实现第 6 节公共编排服务并接入选择抽屉；保持自动组只读；增加动作结果条和失败清理重试；使用可写 mock 测试，真实修改仅在用户本地操作或明确指定目标后进行。

验收：同名 no-op；特殊字符组切换成功；只精确清理链路中含改动组的连接；共享叶子但不经该组的连接保留；重复点击不重发；204 不解析 JSON；清理失败呈 partial；PUT 响应丢失先回读；任何分支都不调用全量 DELETE。必须用行为测试覆盖这些风险。

### v0.3：高频场景

交给 Codex 的任务：实现第 7 节精简编辑器、真实绑定校验、依赖排序、串行应用、合并清理、部分完成和匹配态。没有个人场景时保留空态，演示映射仅用于 mock。

验收：缺失组/非法成员/重复映射/环在 PUT 前阻止；已满足项跳过；内层先于外层；第二步失败时第一步真实状态被呈现且被清理；没有静默自动回滚；场景高亮随外部手动切换正确变化。

### v0.4：测速、连接页与实时状态

交给 Codex 的任务：实现第 9 节流管理、REST 降级、节点测速与并发控制、连接过滤和单条关闭；首页接入真实速率或明确标注的估算速率。

验收：断网和恢复不创建重复 WS；secret 错误不无限重连；后台暂停；测速不改变选择；取消停止新请求；连接 ID 编码；流不兼容时界面仍可操作；缺失数据不会显示 0ms 或虚假 0B/s。

### v0.5：手机实测收敛与 APK 迁移准备

交给 Codex 的任务：修复真机触控、滚动、键盘、安全区、超长名称和失败恢复问题；整理设置与非敏感备份导入导出；生成 APK-MIGRATION.md；本阶段仍交付 Web，不进行 Android 构建。

验收：至少覆盖 360×640、390×844、412×915；人工记录单手两次点击切换体验；连续使用并切页 10 分钟观察无持续增长的订阅/定时器；备份不含 secret/连接明细；已有核心测试与构建通过。无真机数据时如实保留待测项。

每阶段结束在 PROGRESS.md 记录：实现范围、验证命令与结果、真实/API/mock 的覆盖边界、待人工验证项、下一阶段建议。不要记录 secret 或完整含 token 的 URL。

## 11. v1.0 Windows 11 / Capacitor 迁移约束

本节为后续实现合同，v0.1 不提前安装相关依赖。迁移时依据选定 Capacitor 主版本复核 Node、JDK、Android SDK、Gradle 要求，固定依赖与签名流程。

1. 将 dist 作为本地 Web 资源打包；使用 `webDir: 'dist'`、`server.androidScheme: 'http'`。正式 APK 不依赖 Termux Vite，也不使用 `server.url` 指向开发服务器。
2. 原生模式以用户配置的真实 controller origin 为基址，不能继续使用相对 `/mihomo`；手机上的 127.0.0.1 指手机本身，Windows 的 127.0.0.1 不指向手机。
3. 实现 CapacitorHttpTransport，通过显式 `CapacitorHttp.request()` 发送 REST；状态码检查、JSON/空响应处理和业务错误形状与 Web 适配器一致。该调用方式不要求开启全局 fetch patch；若改用 patch，必须显式启用并验证。
4. `CapacitorHttp` 只解决 HTTP 传输，不会代理 WebSocket。WS 仍走单独适配器，验证鉴权、WebView Origin 和 controller 接受行为；不可用时连接流退回原生 REST 快照，速率按第 9 节估算。
5. 显式适配 Android cleartextTraffic：清单申请 INTERNET，并按选定 Android/Capacitor 版本配置 `android:usesCleartextTraffic="true"` 或 network security config 的 `cleartextTrafficPermitted="true"`。若有 networkSecurityConfig，以其有效规则为准，不能只看清单属性。
6. 对自用的固定回环 controller 优先配置所需地址范围；若要支持可编辑局域网地址，按产品设置范围验证明文规则。`server.cleartext` 是 Capacitor 的另一项配置，不等于 androidScheme，也不能代替检查最终原生规则。
7. 原生 REST 通常避开浏览器 CORS，但 WS Origin、设备本地网络权限、控制器监听范围仍需分别实测；按所选 target SDK / Android 版本补齐适用的本地网络权限。
8. 适配状态栏、edge-to-edge、安全区、软键盘和 Android 返回键。返回键优先关闭抽屉，次级页面返回首页，再由平台处理退出。
9. 本期沿用 secret 内存保存策略；只有明确增加“记住 secret”时再引入 Android Keystore 支持的存储，不用 Preferences 冒充加密存储。
10. 用个人 release keystore 签名，密钥与密码不进仓库；提供 PowerShell 构建步骤、APK 路径、包名/versionCode、SHA-256、签名验证和可重复升级说明。自签名 APK 仍需系统允许从对应来源安装。
11. 安装 APK 后停止 Vite 验收：首页离线可打开；连接现有 Mihomo；真实切换与清理、断网恢复、后台/前台、中文/emoji/斜杠名称均通过。
12. 若现有 Mihomo 所在 Android 容器或客户端未向其他进程开放 controller，准确报告环境限制；不能把“打了 APK”视为已具备内核运行和 VPN 能力。

依据：[Capacitor 配置](https://capacitorjs.com/docs/config)、[CapacitorHttp](https://capacitorjs.com/docs/apis/http)、[Android Network Security Configuration](https://developer.android.com/privacy-and-security/security-config)。以上为迁移要求，当前没有声称已经验证任何 APK 行为。

## 12. 执行边界

- 仅在用户指定项目目录内修改；不覆盖其他项目或 Mihomo 配置，不读取/输出订阅及 secret，不安装或重启内核。
- 在 Termux 的 home 文件系统中开发，不默认放共享存储；先检查现有 Node/npm，不默认使用 sudo、桌面包管理命令或全局安装。
- 若依赖因 Android/ARM64 不兼容而失败，先定位平台与原生包问题，再选兼容版本；记录依据，不能靠强制忽略错误宣布成功。
- 当前阶段必要的可逆实现、测试、文档工作自主完成；不因缺少场景名称或真实凭据反复打断。
- 真实接口默认只做只读验证；涉及改变真实代理状态的验收，提供可操作步骤，由用户在界面完成，除非本轮明确指定了真实修改目标。
- 不创建远程仓库、不推送、不发布、不自动提交；若后续用户明确要求，再按其指令执行。
