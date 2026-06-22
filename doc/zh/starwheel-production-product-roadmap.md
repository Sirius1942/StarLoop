# 星轮生产产品路线图

> **目标读者：** 星玄及中继工程团队。
> **状态：** 活文档 — 由执行轮为票据 046 生成。
> **说明：** 本文档不涉及商业化（P002）内容。

---

## 1. 产品定位

星轮是一个 **AI Agent 持续交付控制平面** — 不是定时脚本，不是代码生成器。

核心主张：*可审计、安全、持续交付的自主工程工作*，采用与人类 DevOps CD 流水线相同的快速失败门控原则。

标准 CD 流水线在推进制品前先通过单元测试和 Lint 门控；星轮在将票据推进到 `done` 前先通过 `npm test` 退出码 0 和 `git diff --check` 门控。审计日志（`logs/ralph-loop.audit.jsonl`）是不可变的部署日志。

---

## 2. 目标用户

| 用户画像 | 需求 | 星轮提供的价值 |
|---|---|---|
| **独立工程师 / Owner** | 自主完成任务，无需时刻盯守 | 单用户本地循环：扫描 → 规划 → 执行 → 门控 → 完成 |
| **小型中继团队** | 多个 Agent / 贡献者共享队列 | 带结构化前置元数据和只追加审计日志的共享票据队列 |
| **平台团队** | 编排跨项目的多个 Agent 运行 | 多 Agent 控制平面：路由、证据收集、看板汇总 |

---

## 3. 核心工作流

### 3.1 扫描 → 规划 → 执行循环

```
starwheel-scanner   →   starwheel-recommend   →   ticket-generator
      ↓                        ↓                          ↓
  scanner-report.json    recommend-report.json    doc/tickets/*.md
                                                          ↓
                                               ralph-loop.mjs once
                                                          ↓
                                              claude -p <prompt>
                                                          ↓
                                              npm test + git diff --check
                                                          ↓
                                              status: done + 审计日志
```

### 3.2 证据流水线

```sh
ai-agent-github.mjs package --ticket=<path> --json \
  | ai-agent-github.mjs gate --json \
  | ai-agent-github.mjs evidence --json
```

门控裁决与证据键值输入 `audit-board-summary.mjs` 和看板刷新脚本，无需人工签字即可建立连续的证据链。

### 3.3 双轮协调

思考轮负责规划和质量门控；执行轮负责构建-测试-发布。协调完全通过磁盘上的文件进行 — 无共享内存、无 sidecar 进程、无消息总线。

详见 [starwheel-dual-wheel-architecture.md](./starwheel-dual-wheel-architecture.md)。

---

## 4. 架构分层

```
┌─────────────────────────────────────────────────────────────┐
│  控制平面（ralph-loop.mjs + starwheel-run-mode.mjs）          │
│  • next-ticket 选择  • 模式路由  • 审计追加                    │
├─────────────────────────────────────────────────────────────┤
│  执行内核（通过 Claude Code 的 claude -p <prompt>）            │
│  • 写入范围文件  • 运行 npm test  • git diff --check           │
├─────────────────────────────────────────────────────────────┤
│  门控层（ai-agent-github.mjs gate + evidence）                │
│  • 6 项变更包校验  • PASS/FAIL 裁决                           │
├─────────────────────────────────────────────────────────────┤
│  证据/审计层（audit-board-summary.mjs）                        │
│  • JSONL 审计日志配对  • 看板行输出  • 只读                     │
├─────────────────────────────────────────────────────────────┤
│  规划层（scanner + recommend + ticket-generator）             │
│  • 项目评分  • 票据草稿  • 优先级排序                           │
└─────────────────────────────────────────────────────────────┘
```

---

## 5. 控制平面

`bin/ralph-loop.mjs` 是执行轮的入口点，提供：

| 子命令 | 用途 |
|---|---|
| `status` | 展示队列状态和最近审计日志条目 |
| `next-ticket` | 输出优先级最高的 open 票据 |
| `once` | 通过 `claude -p` 端到端运行一张票据 |
| `loop` | 重复 `once` 直到无 open 票据 |

`bin/starwheel-run-mode.mjs` 增加模式路由：有票据时 `auto` 选 `execution`，队列为空时选 `thinking`。`--dry-run` 标志在不调用 Claude 的情况下打印提示词。

---

## 6. 证据/审计层

所有证据只追加、基于文件、机器可读。

| 产物 | 用途 |
|---|---|
| `logs/ralph-loop.audit.jsonl` | 不可变 JSONL 日志：每次运行含 `claude-start` + `claude-finish` |
| `claude-finish.exitCode` | 机器可读完成证书（0 = 成功） |
| `ai-agent-github.mjs evidence --json` | 紧凑证据记录：票据 id、PASS/FAIL、检查名称、文件数 |
| `audit-board-summary.mjs --json` | 看板行：每张票据对一行，含门控裁决和证据键值 |
| `STARWHEEL_BOARD.md` | 人类可读看板，每个队列嵌入 `📊 Evidence:` 行 |

---

## 7. 安全/治理

安全边界在工具层强制执行，不依赖人工审查：

| 边界 | 执行机制 |
|---|---|
| 范围 | Agent 读取活动票据，仅修改其中列出的文件 |
| 门控 | `npm test` 退出码 0 且 `git diff --check` 清洁，才允许 `status: done` |
| 审计 | 每次执行向 JSONL 日志追加 `claude-start` + `claude-finish` |
| 网络 | 无出站请求；所有协调通过本地文件 I/O |
| 仓库 | 仅触碰队列仓库和明确范围内的目标仓库 |
| 单票原子性 | 执行轮每次运行仅处理并完成一张票据 |

---

## 8. 可观测性

| 信号 | 来源 |
|---|---|
| 队列深度/票据状态 | `ralph-loop.mjs status` |
| 运行成功/失败率 | `audit-board-summary.mjs --json`（exitCode 0/非0） |
| 门控通过率 | 每张票据对的证据 `ok` 字段 |
| 看板证据行 | `STARWHEEL_BOARD.md` `📊 Evidence:` 段落 |
| 模式选择理由 | `starwheel-run-mode.mjs --json` |
| 规划候选 | `starwheel-planning-candidate.mjs --json` |

所有可观测性命令均为只读，不向外部服务推送指标。

---

## 9. 可靠性

| 机制 | 作用 |
|---|---|
| 快速失败门控 | `npm test` + `git diff --check` 必须通过才能标记 `done` |
| 只追加审计日志 | 不删除任何条目；历史始终可恢复 |
| 单票原子性 | 每次运行一张票据 — 设计上不可能出现部分完成 |
| 干跑模式 | `--dry-run` 让操作员在提交前验证 Claude 提示词 |
| 可逆变更 | 所有变更均为小 diff，以票据为范围提交 |
| 幂等看板刷新 | `refresh-starwheel-board.mjs` 幂等：重复运行产生稳定输出 |

---

## 10. 可扩展性

| 扩展点 | 方式 |
|---|---|
| 新增项目目标 | 添加扫描器条目；执行轮无需改动 |
| 新增票据类型 | 添加前置元数据字段；门控检查可追加 |
| 自定义门控检查 | 扩展 `ai-agent-github.mjs gate` 的检查函数 |
| 新增证据字段 | 扩展 `ai-agent-github.mjs evidence` 输出 schema |
| 替换执行内核 | 将 `ralph-loop.mjs once` 中的 `claude -p` 替换为任何退出 0/非0 的 CLI |
| 看板集成 | 将 `audit-board-summary.mjs --json` 输出管道到任意下游工具 |

双轮架构使规划面与执行面松耦合：唯一共享的契约是票据前置元数据 schema 和审计日志 JSONL 格式。

---

## 11. 产品包装

星轮以本地 Node.js CLI 工具集形式发布 — 无服务器、无数据库、无云依赖。

| 组件 | 入口点 |
|---|---|
| 控制平面 | `bin/ralph-loop.mjs` |
| 模式顾问 | `bin/starwheel-run-mode.mjs` |
| 规划候选 | `bin/starwheel-planning-candidate.mjs` |
| 票据生成器 | `bin/ticket-generator.mjs` |
| AI Agent GitHub | `bin/ai-agent-github.mjs` |
| 看板摘要 | `bin/audit-board-summary.mjs` |
| 看板刷新 | `scripts/refresh-starwheel-board.mjs`（工作区） |

在队列仓库中运行 `npm install` 即可安装，无需全局安装。

---

## 12. 三阶段路线图

### 阶段 1 — 本地单用户 MVP（当前状态）

**目标：** 一个工程师、一台机器、一个队列、完全自主的中继循环。

**已交付能力：**
- 双轮架构（规划 + 执行），共享票据队列和审计日志
- `ralph-loop.mjs once` / `loop`，带快速失败门控（`npm test` + `git diff --check`）
- AI Agent GitHub 工具：`task` / `package` / `gate` / `evidence` 流水线
- `audit-board-summary.mjs` 看板行，含门控裁决和证据键值
- `STARWHEEL_BOARD.md`，嵌入 `📊 Evidence:` 行
- `starwheel-run-mode.mjs` 模式顾问，含 `--dry-run` 安全阀
- `starwheel-planning-candidate.mjs` 规划候选提取

**成功标准：**
- 票据队列自主排空，每张票据无需人工干预
- 每张已完成票据在审计日志中有匹配的 `claude-start` + `claude-finish`（exitCode 0）
- 每次运行后 `npm test` 为绿

---

### 阶段 2 — 私有团队版（下一个里程碑）

**目标：** 多个工程师或 Agent 共享一个队列，并有按贡献者划分的审计轨迹。

**关键新增：**
- 票据所有权/锁定字段（`assignee:` 前置元数据）防止两个 Agent 抢占同一票据
- 按贡献者的审计日志分段或按 `agentId` 过滤
- 跨多个队列仓库的 `STARWHEEL_BOARD.md` 汇总
- 检入队列仓库的共享扫描器配置（`starwheel-config.json`）
- 看板证据告警：标记 `exitCode !== 0` 或门控 `ok: false` 的票据
- `ralph-loop.mjs status --json` 用于机器可读的队列健康状态

**成功标准：**
- 两个并发 Agent 运行完成，无票据冲突
- 看板汇总展示至少两个队列的按贡献者证据
- 共享配置驱动扫描器范围，无需每台机器单独覆盖

---

### 阶段 3 — 多 Agent 平台版（未来）

**目标：** 编排跨多个项目的异构 Agent，具备路由、证据联邦和治理仪表盘。

**关键新增：**
- Agent 注册表：带能力标签和允许票据类别的具名 Agent
- 路由引擎：思考轮根据能力匹配将票据分配给 Agent
- 联邦证据：`audit-board-summary.mjs` 跨多个队列仓库聚合
- 策略层：治理规则（如无 P002 票据、每次运行最多变更文件数）在队列入口强制执行
- 保留与轮转：按配置年龄归档审计日志；按计划生成看板快照
- 替代执行内核的插件契约（非 Claude Agent）

**成功标准：**
- 路由引擎演示至少两种不同 Agent 类型在同一队列中完成票据
- 联邦看板汇总覆盖至少三个独立队列仓库
- 策略违规以 `gate: FAIL` 条目展示，而非静默跳过

---

## 13. 后续工程待办

以下票据为阶段 2 工作规划范围。每项均本地优先、可逆，并有明确的验证方式。

---

### T-047：为 `ralph-loop.mjs next-ticket` 添加 `assignee` 前置元数据字段和锁定检查

**范围：** `bin/ralph-loop.mjs`、`doc/tickets/*.md` schema 说明、`tests/ralph-loop.test.js`

**变更：** 当票据有 `assignee: <id>` 时，若 `--agent` 标志不匹配则 `next-ticket` 跳过该票据。无 `--agent` 时优先选取未锁定票据。

**验证：** `npm test` — 添加锁定票据跳过行为的单元测试。

---

### T-048：向审计日志条目添加 `agentId` 字段

**范围：** `bin/ralph-loop.mjs`（追加逻辑）、`bin/audit-board-summary.mjs`（解析 + 输出）

**变更：** 将 `--agent=<id>` 传给 `ralph-loop.mjs once`；在 `claude-start` 和 `claude-finish` 条目中包含 `agentId`。看板摘要输出 `agentId` 列。

**验证：** `npm test` — 更新看板摘要测试，断言 `agentId` 字段存在。

---

### T-049：为 `ralph-loop.mjs status` 添加 `--json` 输出

**范围：** `bin/ralph-loop.mjs`

**变更：** `status --json` 以 JSON 形式输出 `{ openCount, doneCount, nextTicket, lastAuditEntry }`。人类可读格式保持不变。

**验证：** `npm test` — 添加断言 JSON 形状的测试；断言审计日志格式错误时非零退出。

---

### T-050：为非零退出或门控失败添加看板证据告警

**范围：** `bin/audit-board-summary.mjs`、`scripts/refresh-starwheel-board.mjs`

**变更：** 对 `claudeExitCode !== 0` 或 `gateVerdict !== "PASS"` 的看板行添加 `alertFlag: true`。看板刷新脚本为告警行渲染 `⚠️` 前缀。

**验证：** `npm test` — 添加告警行检测测试；集成测试确认植入失败条目后看板输出中出现 `⚠️`。

---

*本路线图维护在队列仓库中。将变更与审计日志和 `STARWHEEL_BOARD.md` 证据行关联。避免 P002/商业化内容。*
