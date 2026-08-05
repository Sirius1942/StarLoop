# StarLoop — 调用可追溯性与多机任务监控/审批中心设计文档

版本 1.0 · 2026-07-17

> **背景**：StarLoop 目前是单机、单队列的 `claude -p` 循环执行壳（见 `doc/design-agent-and-dashboard.md` v2.0）。roadmap（`doc/starwheel-production-product-roadmap.md` §12 Stage 3）已经提出"Agent registry"与"Federated evidence"作为远期方向，但只有一句话的占位，没有具体设计。本文档把这两项落地为**两个独立但配套的能力**：① 每次大模型调用的可追溯 traceId；② 一个独立的"任务监控执行与审批中心"项目，支撑多台机器各自跑 loop、集中查看状态与日志、以及不阻塞循环的人工审批。

---

## 零、场景与目标

用户原始场景（照实抽象，不做美化）：

- 3 台电脑，各自按自己的任务需要跑 StarLoop（各自的 loop、各自的 skills，配置各不相同）。
- 希望每台机器的 loop 能**注册**到一个统一的任务管理/审批中心，中心大概率跑在本地网络（不是公网 SaaS）。
- 中心要能看到：谁在跑（worker）、跑了几轮（loop 执行次数）、每一轮的状态、甚至远程拉取详细日志。
- 中心和 worker 之间的消息，推或拉都可以，**不需要长连接**（因为大概率在同一局域网）。
- 审批中心：以"每个 loop 产生的需要人类审批的事项"为维度统一收敛，**统一用 HTML 形式发送、可以直接点击审批**，这样人在一台电脑上就能处理所有机器来源的审批。
- 硬约束：审批过程**不能耽误各个任务循环**——某个 loop 在等审批时，不该让整机的循环停摆。

对应到设计上拆成两块：

| 部分 | 目标 | 影响范围 |
|---|---|---|
| **Part 1：调用级 TraceID** | StarLoop 每次调用大模型（`claude -p`，未来 `codex`）都产生一个唯一、可与审计日志/远程中心对账的 ID | 修改 `bin/ralph-loop.mjs`，审计日志 schema 升级 |
| **Part 2：任务监控执行与审批中心** | 独立项目（下称 **StarWatch**，名字可改），多台 StarLoop worker 向它注册、上报状态、提交审批；人类通过 HTML 页面/邮件处理审批 | 新建独立仓库，StarLoop 侧新增一个轻量上报客户端 |

两部分可以分开实施：Part 1 单机就有价值（哪怕永远不接中心，traceId 也让本地审计日志更好排查）；Part 2 依赖 Part 1 提供的 traceId 做跨机对账，但不依赖 Part 2 的存在，StarLoop 在没有中心时必须**完全正常工作**（离线优先）。

---

## 一、Part 1：调用级 TraceID

### 1.1 现状

`ralph-loop.mjs` 的 `runClaude()`（约 L409-482）用 `spawnSync('claude', ['-p', prompt], ...)` 直接调用，审计日志（`appendAudit`，L404-407）记录的字段是 `{at, event, claudeVersion, assignee, ticketId, selectedTicket, exitCode, durationMs, stdoutPreview, stderrPreview}`——**没有任何字段能把这一次调用和"某一次具体的大模型会话"唯一对应起来**。如果同一张票重试了 3 次，3 条 `claude-finish` 记录之间没有调用维度的关联键；如果以后接入远程中心，中心侧也没法用一个 ID 去精确定位"是哪一次调用"。

### 1.2 设计：本地生成 + 官方协议传递

Claude Code 官方文档（[monitoring-usage](https://code.claude.com/docs/en/monitoring-usage)）已经定义了标准做法：headless 模式下 Claude Code 会读取宿主进程传入的 **W3C `TRACEPARENT`/`TRACESTATE` 环境变量**，把自己的 `claude_code.interaction` span 挂到调用方的 trace 下面；同时可选用 `OTEL_RESOURCE_ATTRIBUTES` 附加自定义标签（如 `worker.id=xxx`）。这意味着 StarLoop **不需要自己发明一套追踪协议**，只要遵守这个约定，将来如果打开 Claude Code 的 OTel 导出，两边的 trace 是天然对得上的。

具体做法：

1. **每次调用生成一个 traceId**（建议用 [ULID](https://github.com/ulid/spec)，26 字符、按时间排序、比 UUID 更适合日志场景；零依赖实现约 30 行，不需要引入 npm 包）。
2. 生成对应的 W3C `traceparent` 值：`00-<32位hex trace-id>-<16位hex span-id>-01`（ULID 不是 hex，需要额外映射一次，或者直接用 128bit 随机数生成 trace-id 部分，traceId 本身仍以 ULID 形式记入审计日志，两者不冲突——**审计日志里存 ULID（人类好读、可排序），传给子进程的环境变量里存标准 hex trace-id**，两者在 `appendAudit` 里都记一遍，靠一次性生成的映射表在同一进程内对应）。
3. 调用子进程时设置环境变量：
   ```js
   const traceId = generateTraceId(); // ULID
   const traceparent = toW3CTraceparent(traceId); // 00-<hex>-<hex>-01
   spawnSync('claude', ['-p', prompt], {
     cwd: rootDir,
     encoding: 'utf8',
     stdio: ['ignore', 'pipe', 'pipe'],
     env: {
       ...process.env,
       TRACEPARENT: traceparent,
       OTEL_RESOURCE_ATTRIBUTES: `starloop.trace_id=${traceId},starloop.ticket_id=${ticket.id},starloop.worker_id=${workerId}`,
     },
   });
   ```
4. 审计日志新增字段（详见 1.3），`claude-start`/`claude-finish` 一定成对携带同一个 `traceId`。

### 1.3 审计日志 schema 变更

当前隐式 schema（无版本号，字段是加出来的）。建议顺手补上版本号，方便以后再变更：

| 事件 | 新增字段 | 说明 |
|---|---|---|
| `claude-start` / `dry-run` | `traceId`（ULID）、`engine`（`"claude-code"`，为未来 `codex` 预留）、`workerId`（可选，来自配置或 hostname） | `traceId` 是本次调用的主键 |
| `claude-finish` | `traceId`（与 start 对应） | 用于把 start/finish 两条记录关联；exitCode 非 0 时也必须写，不能因失败而丢 traceId |
| `thinking-start`/`thinking-finish` | 同上 | thinking wheel 的调用同样纳入追踪，不特殊化 |
| 全部事件（顶层） | `schemaVersion: "1"` | 新增字段是纯增量，不破坏现有消费者（`starwheel-status-json-contract.md` 的兼容性原则同样适用于 audit log），但仍建议显式标一个版本号，方便 Part 2 的中心侧做兼容判断 |

`engine` 字段是关键的前瞻设计：今天只有 `claude-code` 一种执行引擎，但 CLAUDE.md 已经把"以后 codex 调用"写进了项目定位。建议把 `runClaude()` 里"拼 spawnSync 参数"这一段抽成一个 `invokeEngine(engineName, prompt, opts)` 的小适配层（不是重新引入 agent 编排层，只是把"选哪个 CLI 二进制、传什么参数"这件事参数化），`ralph-loop.mjs` 目前只注册 `claude-code` 一个适配器，接口保持最小。

### 1.4 traceId 的用途（现在就有价值，不依赖 Part 2）

- 同一张票重试多次时，可以用 `grep traceId` 精确拉出某一次调用的 start/finish 两行，而不是靠时间戳估算。
- 如果用户手动打开 Claude Code 的 OTel 导出（`CLAUDE_CODE_ENABLE_TELEMETRY=1`），StarLoop 生成的 trace 会自动和 Claude Code 自己产生的 `claude_code.llm_request`、`claude_code.tool` 等 span 对上，不用额外埋点。
- Part 2 的监控中心用 `traceId` 作为跨机器、跨时间的唯一对账键。

### 1.5 落地范围

| 文件 | 改动 |
|---|---|
| `bin/ralph-loop.mjs` | `generateTraceId()`、`toW3CTraceparent()`、`runClaude`/`runThinking` 传环境变量、`appendAudit` 调用点补字段 |
| `doc/starwheel-status-json-contract.md` | 补充 `traceId` 出现的位置说明（status 命令本身不需要暴露 traceId，但文档要提一句"审计日志的 traceId 字段与 status 输出无关，见 design-traceability 文档"） |
| `tests/` 新增 `trace-id.test.js` | 断言 `claude-start`/`claude-finish` 的 `traceId` 一致、格式合法 |

这一部分**不需要任何网络请求**，符合现有"无网络请求"的安全边界，可以独立于 Part 2 先落地。

---

## 二、Part 2：任务监控执行与审批中心（StarWatch）

### 2.1 定位：为什么要独立成一个项目

- StarLoop worker 的职责是"跑循环、改代码、跑测试"，中心的职责是"收状态、存审批、渲染 HTML、发通知"——两者的运行环境、依赖、发布节奏完全不同（中心可能需要常驻、需要暴露 HTTP 端口，worker 完全不需要）。
- 中心天然是**单点**（用户说"大概率在本地"，比如常驻的一台 Mac mini / NAS / 家庭服务器），把它和某一台干活的机器耦合在一起不合理。
- **StarLoop 必须在没有中心的情况下完全正常工作**（离线优先）。这是硬性约束：注册/上报失败时，loop 本身绝不能因此卡住或退出非零，最多在 stdout/审计日志里留一条 warning。

建议命名 **StarWatch**（星哨）：与 StarLoop 是姊妹项目，不共享代码，只共享一份 HTTP 协议约定（下文 §2.4）。这只是一个建议名，不影响架构，用户可以随时改。

### 2.2 总体架构

```
┌───────────────── 机器 A ─────────────────┐   ┌───────────────── 机器 B ─────────────────┐
│  StarLoop worker A                      │   │  StarLoop worker B                      │
│  ralph-loop.mjs loop  (自己的 skills)   │   │  ralph-loop.mjs loop  (自己的 skills)   │
│  logs/ralph-loop.audit.jsonl            │   │  logs/ralph-loop.audit.jsonl            │
│         │ starwatch-reporter.mjs        │   │         │ starwatch-reporter.mjs        │
└─────────┼────────────────────────────────┘   └─────────┼────────────────────────────────┘
          │  HTTP POST（心跳 + 审计增量 + 审批申请）          │
          ▼                                              ▼
┌────────────────────────── StarWatch（本地网络内某台常驻机器）──────────────────────────┐
│  starwatch-server（HTTP API + 存储 + Web UI）                                         │
│  ├─ /api/v1/workers/*        worker 注册与心跳                                        │
│  ├─ /api/v1/approvals/*      审批的创建 / 轮询 / 决定                                  │
│  ├─ /console                 人类看板：所有 worker 的状态、DAG、日志                    │
│  └─ /approvals                人类审批页：所有待批事项，HTML 一键批准/拒绝              │
│  存储：本地文件/SQLite（不依赖外部数据库）                                              │
│  通知：邮件(SMTP) / Webhook(Bark、ntfy、企业微信…) 推 HTML 审批卡片给人类                │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

关键点：worker → 中心是**单向发起**（worker 主动连中心），中心从不主动连 worker。这是刻意选择（见 §2.3），也天然适配"3 台电脑可能不在同一网络/有 NAT"的现实。

### 2.3 通信模式：push 为默认，pull 为可选

用户明确说"推或拉都可以，不一定是长连接"。两种都设计出来，但给一个明确的默认推荐：

| 模式 | 发起方 | 适用场景 | 缺点 |
|---|---|---|---|
| **Push（默认推荐）** | worker 主动 POST 到中心 | worker 可能换网络、在笔记本上、不保证中心能连到它 | 中心必须一直可达（但用户说"大概率在本地"，这个前提通常成立） |
| **Pull（可选）** | 中心主动轮询 worker 暴露的本地 API（复用现有 `bin/starloop-dashboard.mjs` 的 `/api/status`、`/api/graph`、`/api/audit`） | 所有机器固定在同一局域网、中心想要"随时能看任意 worker 实时状态"而不等 worker 主动上报 | worker 必须常驻监听端口，且中心要维护一份 worker 地址列表 |

推荐默认 push 的原因：worker（尤其是笔记本）连出去总是可行的，而中心连进来要求 worker 一直开着端口、IP 稳定——这在"3 台电脑，可能不总是在同一网络"的场景下更脆弱。Pull 作为**补充**保留：比如用户想在中心界面里直接看某个 worker 当前的 DAG 快照，可以让中心按需（用户点了才发）去 pull worker 的 dashboard API，而不是无脑轮询所有 worker——这样能兼顾"实时性"和"不建立长连接"。

**不用 WebSocket/SSE 做跨机通信**：worker→中心用普通短连接 HTTP POST 就够，SSE 只在中心自己的 Web UI（中心↔浏览器，同机）内部使用，这是中心内部的实现细节，和"worker↔中心"协议无关，`bin/starloop-dashboard.mjs` 已经证明了这个模式在同机场景下够用。

### 2.4 HTTP 协议（worker ↔ 中心）

StarLoop 侧新增一个独立、可选的小工具 `bin/starwatch-reporter.mjs`（零依赖，不依赖中心存在也能跑，中心不可达时静默重试/丢弃，绝不影响 `ralph-loop.mjs` 本体退出码）。

**Worker 注册**
```
POST /api/v1/workers/register
{
  "workerId": "mac-mini-home",       // 用户在 starloop.config.mjs 里配置的固定 ID
  "hostname": "sirius-mbp.local",
  "queueName": "starloop",           // package.json name，多队列场景区分
  "capabilities": ["ts", "go"],      // 可选，用于中心展示这台机器擅长什么
  "registeredAt": "2026-07-17T08:00:00.000Z"
}
→ 201 { "token": "<one-time-use registration token>" }
```

**心跳 / 状态上报**（携带增量审计条目，复用 §1.3 的 traceId 字段，不需要重新设计 schema）
```
POST /api/v1/workers/mac-mini-home/heartbeat
Authorization: Bearer <token>
{
  "at": "2026-07-17T08:05:00.000Z",
  "status": { ... },          // 直接是 ralph-loop status --json 的输出（已有稳定契约，见 starwheel-status-json-contract.md）
  "auditDelta": [ {...}, {...} ],  // 自上次心跳以来新增的 audit 行（按文件行号/traceId 去重）
  "loopRun": { "loopId": "...", "runIndex": 3, "maxRuns": 5 }
}
→ 200 { "ack": true, "pendingApprovals": [ "<approvalId>", ... ] }
```
心跳的 `pendingApprovals` 字段是关键：worker 借着每次心跳"顺便"问一句"我提交的审批有结果了吗"——不需要单独开一个轮询循环，也不需要长连接。

**创建审批请求**（worker 发现某张票 `requiresApproval: true` 且尚未获批时提交）
```
POST /api/v1/approvals
{
  "traceId": "<对应本次尝试的 traceId，如果还没真正调用 claude 就先占位>",
  "workerId": "mac-mini-home",
  "ticketId": "071-deploy-prod-config",
  "kind": "ticket-gate",           // 或 "tool-permission"（见 §2.6 方案 B）
  "summary": "该票涉及修改 config.prod.yml，需要人工确认",
  "payload": { "diffPreview": "...", "ticketPath": "doc/tickets/071-...md" },
  "createdAt": "..."
}
→ 201 { "approvalId": "apv_xxx", "status": "pending" }
```

**查询审批结果**（worker 轮询，或从心跳的 `pendingApprovals` 顺带拿到）
```
GET /api/v1/approvals/apv_xxx
→ 200 { "status": "pending" | "approved" | "denied" | "expired", "decidedBy": "...", "decidedAt": "..." }
```

**鉴权**：注册时发一个 token（一次性、可撤销），后续请求带 `Authorization: Bearer`；中心默认只监听内网地址（沿用 `starloop-dashboard.mjs` 的 `127.0.0.1`/拒绝 `0.0.0.0` 的思路，但中心需要接受**其他机器**的连接，所以要监听局域网 IP——这是本设计里**唯一**需要放宽"仅本机"限制的地方，必须在文档里显式标出，见 §2.8）。

### 2.5 数据模型（中心侧存储）

不引入外部数据库，优先用 SQLite 单文件（比纯 JSONL 好在"按 workerId/approvalId 查询"不用扫全表，又不需要装数据库服务）；如果想保持"零依赖"哲学，也可以先用按 workerId 分文件的 JSONL + 内存索引，等体量上来再换 SQLite——两种都留作实现阶段的选择，不在设计文档里锁死。

| 实体 | 关键字段 |
|---|---|
| `Worker` | `workerId`, `hostname`, `queueName`, `registeredAt`, `lastSeenAt`, `tokenHash` |
| `LoopRun` | `loopId`, `workerId`, `mode`(`once`/`loop`), `startedAt`, `endedAt`, `runIndex`, `maxRuns` |
| `AuditEntry`（镜像自 worker 的审计行） | 原样字段 + `workerId`（补充来源） + `traceId`（主键之一） |
| `ApprovalRequest` | `approvalId`, `traceId`, `workerId`, `ticketId`, `kind`, `summary`, `payload`, `status`, `createdAt`, `decidedAt`, `decidedBy` |

`traceId` 贯穿 `AuditEntry` 和 `ApprovalRequest`，这就是 Part 1 和 Part 2 的接口——**中心侧的"某次调用详情页"本质上就是按 traceId 把审计条目和（如果有）关联的审批请求拼在一起展示**。

### 2.6 审批不阻塞循环：核心设计

这是用户提的硬约束，也是最容易设计错的地方。有两种候选方案，明确取舍：

**方案 A（默认，推荐）：票据级异步审批**

- 票据 front-matter 新增可选字段 `requiresApproval: true`。
- `ralph-loop.mjs` 的选票逻辑（`nextTicket`）在现有 `blocked`（deps 未完成）判断之外，加一个 `awaitingApproval` 判断：`requiresApproval === true` 且中心未返回 `approved`，视为**暂不可调度**，selector 直接跳过它去选下一张可执行的票，不占用当前这一轮循环。
- worker 在跳过时顺带向中心 POST 一次审批请求（如果还没提过），然后**继续处理队列里其他票**或按正常节奏 `sleep(N)` 进入下一轮——循环本身完全不停。
- 一旦中心侧人类点击"批准"，下一次心跳/轮询会把 `approved` 状态带回来，这张票在下一轮循环里自然变得可调度。
- 代价：这张特定票会"晚做"，但**不影响队列里其他票的推进速度**，完全符合"不耽误各个任务循环"的要求。

**方案 B（可选，细粒度）：Claude Code 的 `PermissionRequest`/`PreToolUse` HTTP Hook**

- Claude Code 官方支持配置 HTTP 类型的 hook（[hooks 参考](https://docs.claude.com/en/docs/claude-code/hooks)），在 Claude 即将执行某个工具调用时，同步 POST 到一个 URL，等待返回的 JSON 决定放行还是拒绝。
- 这可以做到"某一条具体的 bash 命令/文件修改"级别的人工把关，比方案 A 的"整张票"粒度更细。
- **但这是同步阻塞**：那一次 `claude -p` 调用会真正卡在等待人类点击上，直到 hook 超时（Claude Code 默认超时较长，约 600s）。如果这台机器只有一个 loop 进程（常见情况），这张票被阻塞就等于**整机的循环节奏被阻塞**，与用户的硬约束冲突。
- 结论：方案 B 保留作为**可选的高精度工具**，用于真正需要"这一步操作必须有人现场确认"的场景（比如即将执行一次有风险的 shell 命令），但**不作为默认审批机制**，文档里要明确写清楚它的阻塞语义，让用户自己决定要不要开。

**默认组合**：StarWatch 主打方案 A；方案 B 作为 Claude Code hook 配置示例附在文档末尾（§2.9），不写进 StarLoop 的默认行为。

### 2.7 人类审批体验：统一 HTML

- 中心提供一个 `/approvals` 页面：列出所有 worker 提交的 pending 审批，每条卡片显示 `workerId`、`ticketId`、`summary`、`payload` 里的 diff 预览，以及"批准/拒绝"两个按钮（表单 POST，不需要 JS 框架，和现有 `dashboard-static/` 的"零依赖静态页"风格一致）。
- 同时支持把同样的 HTML 卡片**推送**出去，而不是只能等人主动打开页面：
  - 邮件（SMTP）：HTML 邮件里嵌入两个链接，分别指向"一次性 token 批准/拒绝"的 GET 端点，点开链接即完成决定，不需要先登录一个完整后台。
  - Webhook 转发（可选，按用户已有的通知渠道接：Bark、ntfy、企业微信机器人等），文本降级为"有 N 条待审批，点此打开 /approvals"。
- 这满足用户"我可以在一台电脑上处理各种不同电脑来源的需要我审批的"——因为审批状态存在中心（不是分散在各 worker 本地），人在任意一台能访问中心的设备上都能看到全部。

### 2.8 安全边界（新增，需要显式声明）

StarLoop 现有的安全边界是"无网络请求"（CLAUDE.md）。Part 2 是对这条规则的一个**受控例外**，必须在文档和实现里都显式标出，不能悄悄绕过：

| 约束 | 说明 |
|---|---|
| 例外范围 | 仅 `starwatch-reporter.mjs` 允许发起网络请求（对中心的 register/heartbeat/approvals API），`ralph-loop.mjs` 本体的执行逻辑（选票、调用 claude、跑测试）不受影响，继续保持无网络 |
| 中心监听范围 | 中心必须监听局域网地址而非仅 `127.0.0.1`（否则收不到别的机器的请求），但**默认拒绝监听公网可达的 `0.0.0.0` 且无鉴权**的组合——要求配置里显式打开鉴权（token）才允许监听非 loopback 地址，这是对 `starloop-dashboard.mjs` 现有"拒绝 `--host 0.0.0.0`"规则的收紧版本，不是放宽 |
| 鉴权 | worker 注册后拿到 token，后续请求必须带；审批的一次性链接必须是不可预测的随机 token，用过一次即失效（防重放/防邮件被转发后被冒用） |
| 离线降级 | 中心不可达时，`starwatch-reporter.mjs` 的任何失败都必须是"记录一条 warning 然后继续"，绝不能让 `ralph-loop.mjs` 的退出码或选票逻辑因为网络问题受影响 |
| 数据最小化 | 心跳默认只上报 `status --json` 的结构化字段和审计条目的结构化摘要（不含 `stdoutPreview`/`stderrPreview` 全文），详细日志按需从中心侧发起一次 pull（见 §2.3）再展示，减少敏感内容常驻中心存储的面积 |

### 2.9 与现有 Claude Code Hook 机制的关系（附录，方案 B 的落地示例）

如果之后要启用方案 B，配置示例（`.claude/settings.json` 或项目级 hook 配置）：

```jsonc
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": { "tool": "Bash" },
        "hooks": [
          { "type": "http", "url": "http://starwatch.local:4173/api/v1/hooks/pre-tool-use", "timeout": 300 }
        ]
      }
    ]
  }
}
```

中心侧对应实现一个 `/api/v1/hooks/pre-tool-use` 端点，把这次工具调用包装成一条 `ApprovalRequest`（`kind: "tool-permission"`），推送 HTML 卡片给人类，**同步 hold 住 HTTP 响应**直到人类做出决定或超时（超时按 Claude Code 的 fail-open 规则会放行——所以这个端点必须显式返回 `decision: "block"`/`"allow"`，不能靠超时兜底拒绝）。这一节只是留一个可执行的落地示例，不代表默认要实现。

---

## 三、实施顺序建议

| 阶段 | 内容 | 依赖 | 网络 | 状态 |
|---|---|---|---|---|
| **Phase 1** | Part 1：`traceId` 生成、W3C 环境变量传递、审计日志 schema 升级、`invokeEngine` 适配层（只注册 `claude-code`） | 无 | 无 | ✅ 已完成 |
| **Phase 2** | StarWatch MVP：单机自测（中心和一个 worker 在同一台机器上跑），验证 register/heartbeat/approval 的 HTTP 协议和方案 A 的"票据级异步审批"闭环 | Phase 1 | 本机 loopback | ✅ 已完成 |
| **Phase 3** | 多机联调：真正的 3 台机器注册到同一个局域网中心，验证心跳增量去重、离线降级、鉴权 | Phase 2 | 局域网 | ❌ 未开始（需要真实多机环境，见下方"仍待验证"） |
| **Phase 4** | 通知渠道（邮件/Webhook）接入 HTML 审批卡片；`/console` 看板补充跨机 DAG 展示（可以复用 `starloop-dashboard.mjs` 现有的拓扑分层布局算法） | Phase 3 | 局域网 + 出网（发邮件/webhook 时） | 🟡 部分完成（邮件 HTML 渲染已完成，SMTP 发信未接） |
| **Phase 5（可选）** | 方案 B 的 Claude Code HTTP hook 集成，供有更细粒度需求的用户按需开启 | Phase 3 | 局域网 | ❌ 未开始 |

Phase 1 可以独立于其余部分立刻排成 StarLoop 的普通票据（走现有 `ralph-loop plan`）；Phase 2 起是 StarWatch 的工作，属于新仓库，不占用 StarLoop 自己的 `doc/tickets/` 队列。

### Phase 1 实现落地（2026-07-17）

| 文件 | 改动 |
|---|---|
| `bin/ralph-loop.mjs` | 新增 `generateTraceId()`（ULID）、`toW3CTraceparent()`、`ENGINES` 注册表 + `invokeEngine()`/`getEngineVersion()` 适配层；`runClaude`/`runThinking` 改为调用 `invokeEngine`，`appendAudit` 调用点补 `traceId`/`engine`/`workerId` 三个字段；新增 `workerId`（取 `RALPH_WORKER_ID` env var → `starloop.config.mjs` 的 `workerId` → `os.hostname()`） |
| `starloop.config.example.mjs` | 新增 `workerId` 配置项说明 |
| `tests/trace-id.test.js` | 新建，覆盖：dry-run 的 traceId 格式校验、claude-start/finish 的 traceId 一致性、两次独立 `once` 运行的 traceId 不同、`RALPH_WORKER_ID` 覆盖生效、thinking-start/finish 的 traceId 一致性 |
| `doc/starwheel-status-json-contract.md` | 补充说明：新增字段是 additive，不影响现有 `schemaVersion: "1"` 契约 |

验证：`npm test` 全量 824 个测试通过（较改动前的 819 个新增 5 个，0 fail，9 skip 与改动前一致，未破坏任何既有测试）。

`engine` 字段目前只注册了 `claude-code` 一个适配器 — 为 CLAUDE.md 提到的"未来 codex 调用"预留了扩展点（`ENGINES` 对象新增一项即可），但**没有**引入任何 agent 编排层，`invokeEngine` 只是把"选哪个二进制、传什么参数"参数化，符合 `doc/design-agent-and-dashboard.md` 中"不需要 agent 层"的方向。

### Phase 2 实现落地（2026-07-17）

新建独立仓库 **`../StarWatch`**（与 StarLoop 同级目录），零依赖 Node ESM，风格与 StarLoop 一致。

**StarWatch 侧（新仓库）：**

| 文件 | 内容 |
|---|---|
| `server/lib/store.mjs` | 文件存储层：`workers.json`/`approvals.json`/`audit.jsonl`。`registerWorker`/`verifyWorkerToken`/`recordHeartbeat`/`createApproval`/`decideApproval` 等。审批 token 一次性，注册 token 每次重新注册即失效旧的。审计条目按 `workerId:traceId:event` 去重镜像 |
| `server/lib/html.mjs` | 零依赖 HTML 渲染（`page()`/`approvalCard()`），风格对齐 StarLoop `bin/dashboard-static/` |
| `server/lib/notify.mjs` | `renderApprovalEmail()`/`renderApprovalDigest()` — 生成可发送的 HTML 审批卡片，内嵌一次性批准/拒绝链接（§2.7）。不含 SMTP/webhook 发信客户端，留给部署时按需接入 |
| `server/bin/starwatch-server.mjs` | HTTP API（`/api/v1/workers/register`、`/api/v1/workers/:id/heartbeat`、`/api/v1/approvals`、`/api/v1/approvals/:id`）+ Web UI（`/ui`，React+Vite，构建产物由本进程托管，见 StarRod `.pb/design/starwatch-frontend-backend-split.md`）+ 兼容重定向（`/console`→`/ui`、`/approvals`→`/ui/approvals`）。**安全边界（§2.8）落地**：非 loopback host 若未配置 `--admin-token`，直接拒绝启动 |
| `web/` | Web UI 源码（React+Vite+TS，独立 workspace，构建到 `web/dist` 由 server 挂载） |
| `server/tests/store.test.js`、`server/tests/server-api.test.js` | 41 个测试，含真实起服务器进程的端到端测试：register → heartbeat → 创建审批 → 心跳带回 pendingApprovals → JSON approvals list/decide → 决定后心跳不再列出 → 重复决定返回 409 → 非 loopback 无 token 拒绝启动 / 有 token 允许 → `/ui` shell 与 testid |
| `README.md` | 使用说明、暴露到局域网的方法、HTTP API 表、配置项 |

**StarLoop 侧（本仓库，新增）：**

| 文件 | 改动 |
|---|---|
| `bin/ralph-loop.mjs` | 票据 front-matter 新增 `requiresApproval: true`；`listTickets()` 计算 `awaitingApproval`（读取本地只读缓存 `.starwatch/approvals-cache.json`，路径可用 `STARWATCH_APPROVALS_CACHE` 覆盖；缓存不存在或状态非 `approved` 均视为仍在等待——fail-closed）；`nextTicket()`/`runClaude()` 的选票逻辑排除 `awaitingApproval` 的票；`status --json` 新增 `awaitingApprovalCount`；完整 status/graph 输出新增 `requiresApproval`/`awaitingApproval` 字段；`plan --from-file` 的 spec 项支持 `requiresApproval: true` |
| `bin/starwatch-reporter.mjs` | 新建。`register`/`sync` 两个子命令，用内置 `fetch`，无任何依赖。`STARWATCH_URL` 未配置时任何命令都是静默空操作；服务器不可达时 `sync` 记录 warning 后退出 0，绝不影响调用方退出码。`sync` 做的事：读本地 `status`、读审计日志增量（按字节偏移量去重）、为新出现的 `requiresApproval` 票提交审批请求、心跳、把不再 pending 的审批结果写回本地缓存 |
| `starloop.config.example.mjs` | 新增 `starwatch.url` 配置项 |
| `.gitignore` | 新增 `.starwatch/`（本地注册 token 与审批缓存，不入库） |
| `tests/ticket-approval-gate.test.js` | 7 个测试：无缓存/fail-closed、approved 后可调度、denied 仍阻塞、无关票据不受影响、`status --json`/`graph` 字段暴露、`once --dry-run` 选票验证 |
| `tests/starwatch-reporter.test.js` | 9 个测试，其中 5 个是对**真实启动的 StarWatch 服务器子进程**的端到端验证（若 `../StarWatch` 未 checkout 则自动 skip，保证本仓库仍可独立测试）：无配置空操作、`--dry-run` 不发网络请求、服务器不可达时非致命退出、以及完整闭环——register → sync 提交审批 → 服务器批准 → 下次 sync 写入本地缓存 → `next-ticket` 反映出该票已可调度 |
| `tests/dashboard-api.test.js`、`tests/status-json-flag.test.js` | 更新原有"精确字段数"契约测试，纳入新增字段（7 个 status 字段、9 个 graph 节点字段） |

验证：StarLoop `npm test` 全量 **842** 个测试通过（833 pass / 0 fail / 9 skip，与改动前基线一致，无回归）；StarWatch `npm test` 全量 **38** 个测试通过。此外做了一次纯手工的端到端验证（真实启动两个进程、真实 HTTP 请求，非测试断言）：起 StarWatch 服务器 → `starwatch-reporter register` → 创建 `requiresApproval` 票据 → `sync` 提交审批 → 通过 `/approvals` 页面表单批准 → 再次 `sync` → 本地缓存写入 `approved` → `next-ticket` 选中该票。同时验证了 `--host=0.0.0.0` 无 `--admin-token` 时启动被拒绝（退出码非 0），有 token 时可正常绑定并要求鉴权。

### 完成后自查修复（2026-07-17，二轮）

Phase 1/2 落地后做了一次独立复查，发现并修复了以下问题（均非设计缺陷，属于实现细节遗漏）：

| 问题 | 修复 |
|---|---|
| `starwatch-reporter.mjs` 的 `printHelp()` 未提及它实现的 `STARWATCH_APPROVALS_CACHE` 环境变量 | 补充说明，并注明需要与 `ralph-loop.mjs` 侧的同名变量保持一致（两者独立读取，默认路径本就一致） |
| StarLoop 根 `README.md` 完全没提到 StarWatch/`requiresApproval` 功能，只有 `doc/onboarding.md` 和本设计文档提及 | 新增"Multi-Machine Monitoring & Approval (StarWatch)"一节，并在 Configuration 表格补充 `RALPH_WORKER_ID`/`STARWATCH_URL` |
| `doc/test-catalog.md` 的测试总数快照停留在 2026-06-22（696 个），与当前 842 个不一致 | 更新顶部统计和附录统计摘要，标注详细用例表仍为旧快照、新增测试文件仅计入总数未逐条录入 |
| `lib/notify.mjs` 的 `renderApprovalDigest()` 零测试覆盖 | 新增 `tests/notify.test.js`（5 个测试，含 `renderApprovalEmail` 的 XSS 转义、已决定审批不渲染操作链接等） |
| `GET /approvals`（管理员审批列表页）没有直接测试覆盖 | `tests/server-api.test.js` 新增 2 个测试：渲染已决定卡片的状态、无 admin token 时 401 |
| `invokeEngine()` 实际传给 `claude` 子进程的 `TRACEPARENT`/`OTEL_RESOURCE_ATTRIBUTES` 环境变量未被任何测试验证到达子进程（此前只验证了审计日志里的 traceId） | 新增 `tests/invoke-engine-env.test.js`，用一个"转储自己环境变量"的 shim 验证 W3C traceparent 格式合法且与审计日志的 traceId 一致 |

同时做了一次非正式的并发探测（非自动化测试）：20 个并发心跳请求打向同一个 worker，`recentLoopRuns` 最终长度正确为 20，没有观察到 JSON 文件损坏或丢失写入——但这只是一次性观察，**不构成并发安全保证**，见下方"仍待验证"条目。

### 仍待验证 / 尚未做的部分（诚实说明）

- **真实多机环境（Phase 3）**：以上所有验证都在同一台机器上完成（两个进程互相通过 `127.0.0.1` 通信）。**没有**在真正的 3 台不同物理机器、真实局域网环境下验证过。局域网 NAT/防火墙/mDNS 主机名解析等现实问题未触碰。
- **通知渠道发信（Phase 4 的一半）**：`lib/notify.mjs` 只生成 HTML 内容，**没有**接入任何真实的 SMTP 服务器或 Bark/ntfy/企业微信 webhook——没有真的发过一封邮件或一条推送。
- **方案 B（Phase 5）**：Claude Code 的 `PermissionRequest`/`PreToolUse` HTTP hook 集成完全没有实现，设计文档 §2.9 的配置示例未经验证。
- **StarWatch 数据规模与并发安全**：`lib/store.mjs` 用 JSON 文件同步读写，**没有**文件锁或原子写入机制。上面的一次性 20 并发心跳观察没出问题，但这是同进程内 Node 事件循环串行执行 `fs.writeFileSync` 的结果，不代表多个 StarWatch 服务器进程或真正的多机高并发场景是安全的——真实生产使用前需要补充并发写入测试，或迁移到 SQLite（设计文档 §2.5 中已预留此选项）。

---

## 四、与现有 roadmap 的关系

`doc/starwheel-production-product-roadmap.md` §12 Stage 3（Multi-Agent Platform Edition）里的两个占位条目，本文档给出了具体化：

| roadmap 占位 | 本文档对应部分 |
|---|---|
| "Agent registry: named agents with capability tags and allowed ticket categories" | §2.4 Worker 注册协议、§2.5 `Worker` 实体 |
| "Federated evidence" / "Federated board roll-up" | §2.5 `AuditEntry` 镜像存储、§2.7 中心侧统一看板 |

建议在 roadmap 落地 Phase 2 之后，把这两条占位替换为指向本文档的引用，而不是重复描述。

---

## 五、待确认事项（不阻塞文档，供实现前拍板）

- **命名**：`StarWatch` 只是建议，是否要换一个和 StarLoop 更统一的家族名。
- **存储选型**：中心侧用 SQLite 单文件还是纯 JSONL + 内存索引，取决于预期的 worker 数量和审计条目量级，两种都不需要额外的数据库服务，可以先上线简单的再迁移。
- **通知渠道优先级**：先做邮件（SMTP，几乎人人都有）还是先做某个特定 Webhook（如果用户已经在用 Bark/ntfy）。
- **`requiresApproval` 的触发方式**：是纯手工在票据 front-matter 里写，还是允许 thinking wheel 依据某些规则（比如票据涉及 `extraSafetyRules` 里点名的路径）自动打上这个标记——后者属于策略层，建议先手工，观察一段时间使用模式后再考虑自动化。
