# AI Agent GitHub 工作流工具设计

> **目标读者：** 星玄及中继工程团队。
> **状态：** 设计草案 — 由执行轮为票据 039 生成。

---

## 1. 背景动机

当前 GitHub 为人类社交编码而优化：丰富的 UI、评审线程、通知、标签，以及假设人类阅读 diff、撰写评论、点击合并按钮的 PR 工作流。而 Agent 优先的工作流工具需要不同的形态：任务导向、默认可审计、接口极简，且在无需每步人工干预的情况下可安全自主执行。

---

## 2. DevOps 持续交付作为双轮参考模型

星轮双轮架构直接对应 **DevOps 持续交付流水线**：

| DevOps CD 阶段 | 星轮轮子 | 具体活动 |
|---|---|---|
| 待办 / 规划 | 🔭 思考轮 | 扫描项目、生成票据、设置优先级 |
| 质量门控（构建前） | 🔭 思考轮 | 验证票据范围、安全检查、前置条件审查 |
| 构建 / 实现 | ⚙️ 执行轮 | `claude -p <prompt>` 编写代码或文档 |
| 测试 | ⚙️ 执行轮 | `npm test`、`git diff --check` |
| 发布 / 集成 | ⚙️ 执行轮 | 将票据标记为 `status: done`，向审计日志追加 `claude-finish` |
| 监控 / 反馈 | 🔭 思考轮（下一周期） | 读取审计日志、调整路线图、创建后续票据 |

**关键洞察：** CD 流水线中，没有通过门控的制品不会进入下一阶段。星轮中，只有 `npm test` 通过且 `exitCode === 0`，票据才能变为 `done`。这正是让 CD 流水线可靠的"快速失败门控"原则。

思考轮负责*规划和质量门控*阶段；执行轮负责*构建-测试-发布*循环。共享状态（票据文件 + 审计日志）等同于 CD 制品存储和部署日志。

---

## 3. AI Agent GitHub：核心概念

### 是什么

**AI Agent GitHub** 是一个本地、可审计、基于文件的自主 Agent 协调层。它用面向机器的极简命令契约替代了 GitHub 中社交化和 UI 繁重的部分。

### 定义属性

| 属性 | 说明 |
|---|---|
| **Agent 优先** | 每项操作都设计为由 Agent 调用，而非人类点击 UI |
| **任务/意图优先** | 工作以带明确范围的结构化票据表达，而非自由格式的 Issue |
| **本地/默认可审计** | 所有状态存于磁盘文件；每项操作追加到只追加审计日志 |
| **极简 API 接口** | 少量命令，契约稳定；无 webhook、无 OAuth、无 Web UI |
| **为自主工作者优化** | 安全边界和验证内置于工具，不依赖人工审查员 |

---

## 4. GitHub 概念：简化或替代

| GitHub 概念 | 对 Agent 的问题 | AI Agent GitHub 替代方案 |
|---|---|---|
| **Issues** | 非结构化、叙事性、难以可靠解析 | 带 YAML 前置元数据的结构化票据 `.md` 文件（`id`、`status`、`priority`） |
| **Pull Requests** | 需要分支、审查批准、合并队列；以人为中心 | 已审计的文件 diff：`git diff --check` + 审计日志条目；通过票据无需批准门控 |
| **分支** | 分支泛滥；Agent 很少需要并行历史 | 每次 Agent 运行使用单一工作分支；通过审计日志时间戳快照，而非分支树 |
| **评审** | 人类读取 diff 并批准 | 自动质量门控：测试必须通过，diff 必须干净；无需人工批准步骤 |
| **CI 状态** | 外部服务、异步、webhook 驱动 | 嵌入执行轮的同步门控（`npm test` 必须退出 0 才能标记 `done`） |
| **标签** | 附加在 Issue 上的自由字符串 | 结构化前置元数据字段（`priority`、`status`、`scope`），带 schema 验证 |
| **通知** | 向人类推送通知 | 审计日志事件；思考轮在下一次规划周期读取 |
| **权限** | 仓库、分支、文件的 ACL | 工具中的文件边界安全规则：Agent 只能修改活动票据所规定的文件 |

---

## 5. 极简本地工具形态

### 命令

| 命令 | 说明 | 是否写文件？ |
|---|---|---|
| `contract` | 打印本工具的 JSON 契约 | 否 |
| `validate` | 对契约验证示例工作流 | 否 |
| `task    --ticket=<path>` | 将活动星轮票据渲染为结构化 Agent 任务对象 | 否 |
| `package --ticket=<path>` | 将当前本地 diff 渲染为变更包预览 | 否 |
| `gate    [--input=<path>]` | 验证变更包 JSON（stdin 或文件）；输出 PASS/FAIL | 否 |
| `evidence [--input=<path>]` | 将门控结果转换为适合 STARWHEEL_BOARD.md/定时报告的紧凑证据摘要 | 否 |

所有命令**默认只读**。加 `--json` 输出机器可读结果。

### `task` 和 `package` 如何简化 AI Agent 的 GitHub Issue 与 PR

| GitHub 概念 | AI Agent GitHub 替代方案 |
|---|---|
| **GitHub Issue** | `task --ticket=<path> --json` — 输出结构化任务对象，含 id、标题、状态、优先级、范围、必要门控、安全边界和审计日志引用。Agent 可直接消费，无需 HTML 解析或 API 认证。 |
| **Pull Request diff** | `package --ticket=<path> --json` — 输出变更包预览：变更文件列表、票据 id、验证证据占位符、风险说明和 `machineReadable: true` 标志。可直接用于下游审查门控或审计追加。 |
| **GitHub PR 状态检查** | `gate [--input=<path>] [--json]` — 对变更包执行六项安全检查：票据 id、变更文件列表、安全边界、验证证据、风险说明和禁止操作关键词。替代合并前验证完整性和安全性的 PR 状态检查子集。退出 0（PASS）或 1（FAIL）；`--json` 输出 `{ ok, checks[] }` 供机器消费。 |
| **看板 / 发布摘要** | `evidence [--input=<path>] [--json]` — 将门控结果（裸 `{ ok, checks[] }` 或信封 `{ gateResult, pkg }`）转换为紧凑证据记录：票据 id、PASS/FAIL 裁决、失败检查名称、验证证据键值、变更文件数和风险数。适合追加到 `STARWHEEL_BOARD.md` 或定时报告。不写文件，不推送。 |

完整证据流水线为：

```sh
package --ticket=<path> --json | gate --json | evidence --json
```

### JSON 契约

```json
{
  "name": "ai-agent-github",
  "version": "0.1.0",
  "description": "面向 AI Agent 的本地可审计协调层",
  "commands": ["contract", "validate"],
  "safetyBoundaries": [
    "绝不推送到远端",
    "绝不发送网络请求",
    "绝不修改活动票据范围之外的文件",
    "未通过测试绝不将票据标记为 done"
  ],
  "auditRecord": {
    "format": "JSONL",
    "path": "logs/ralph-loop.audit.jsonl",
    "requiredFields": ["event", "ticketId", "timestamp"],
    "events": ["claude-start", "claude-finish"]
  },
  "ticketContract": {
    "requiredFrontMatter": ["id", "status", "priority"],
    "statusValues": ["open", "done"],
    "priorityType": "integer"
  },
  "interop": {
    "starwheelTickets": "doc/tickets/*.md",
    "auditLog": "logs/ralph-loop.audit.jsonl",
    "executionEntrypoint": "bin/ralph-loop.mjs once"
  }
}
```

### 安全边界

1. **范围边界**：Agent 读取活动票据，仅修改其中列出的文件。
2. **门控边界**：`npm test` 退出 0 且 `git diff --check` 干净，才允许 `status: done` 转换。
3. **审计边界**：每次执行向 JSONL 日志追加 `claude-start` 和 `claude-finish`。
4. **网络边界**：无出站请求；所有协调通过本地文件 I/O。
5. **仓库边界**：仅触碰队列仓库和明确范围内的目标仓库。

### 审计记录

每次执行产生两条 JSONL 条目：

```jsonc
// claude-start
{"event":"claude-start","ticketId":"039","timestamp":"2026-06-21T00:00:00.000Z","exitCode":null}

// claude-finish
{"event":"claude-finish","ticketId":"039","timestamp":"2026-06-21T00:05:00.000Z","exitCode":0}
```

`claude-finish.exitCode === 0` 检查是机器可读的完成证书。

---

## 6. 手动验证命令

```sh
# 打印 JSON 契约
node bin/ai-agent-github.mjs contract --json

# 验证内置示例工作流
node bin/ai-agent-github.mjs validate --json

# 将活动票据渲染为 Agent 任务对象
node bin/ai-agent-github.mjs task --ticket=doc/tickets/040-add-ai-agent-github-task-change-package-cli.md --json

# 将当前 diff 渲染为变更包预览
node bin/ai-agent-github.mjs package --ticket=doc/tickets/040-add-ai-agent-github-task-change-package-cli.md --json

# 对变更包进行门控：将 package 输出直接管道到 gate（人类可读）
node bin/ai-agent-github.mjs package --ticket=doc/tickets/041-add-ai-agent-github-change-package-gate.md --json \
  | node bin/ai-agent-github.mjs gate

# 对变更包进行门控：带 ok:true 和检查详情的机器可读裁决
node bin/ai-agent-github.mjs package --ticket=doc/tickets/041-add-ai-agent-github-change-package-gate.md --json \
  | node bin/ai-agent-github.mjs gate --json

# 完整证据流水线：package -> gate -> evidence 摘要（机器可读）
node bin/ai-agent-github.mjs package --ticket=doc/tickets/042-add-ai-agent-github-gate-evidence-for-board-summaries.md --json \
  | node bin/ai-agent-github.mjs gate --json \
  | node bin/ai-agent-github.mjs evidence --json

# 审计/看板摘要：一条命令读取近期审计日志 + AI Agent GitHub 证据
node bin/audit-board-summary.mjs --json          # 机器可读行数组
node bin/audit-board-summary.mjs                 # 人类可读看板视图
node bin/audit-board-summary.mjs --last=5        # 限制为最近 5 对
node bin/audit-board-summary.mjs --ticket=043    # 过滤特定票据 id
```

所有命令退出 0 且不写入任何文件。

---

## 7. 定时报告流水线：package → gate → evidence → audit summary → board

`bin/audit-board-summary.mjs` 衔接执行轮和看板。每次 `claude -p` 运行向审计日志追加 `claude-finish` 条目后，定时任务或看板刷新脚本可调用：

```sh
# 1. 为最后一张票据构建并门控变更包
node bin/ai-agent-github.mjs package --ticket=<path> --json \
  | node bin/ai-agent-github.mjs gate --json \
  | node bin/ai-agent-github.mjs evidence --json > /tmp/evidence.json

# 2. 读取看板就绪摘要（最新对优先）
node bin/audit-board-summary.mjs --json
```

`audit-board-summary.mjs` 读取 `logs/ralph-loop.audit.jsonl`，配对 `claude-start` / `claude-finish` 条目，每张票据输出一行紧凑记录。

---

## 8. 与星轮架构的关系

```
  🔭 思考轮                    ⚙️ 执行轮
  ┌──────────────────┐         ┌────────────────────────┐
  │ 扫描 → 规划      │         │ next-ticket            │
  │ 生成票据         │──写──▶  │ claude -p <prompt>     │
  │ 质量门控         │         │ npm test（门控）         │
  │ 检查清单         │         │ git diff --check（门控）│
  └──────────────────┘         │ status: done           │
  （DevOps：待办 +              │ 审计日志条目            │
   构建前门控）                  └────────────────────────┘
                               （DevOps：构建 + 测试 +
                                发布 + 监控）
```

AI Agent GitHub 工具提供位于两轮之间的**契约层**：票据是待办事项，审计日志是部署日志，安全边界是让持续交付在无人工干预下可靠运行的自动化质量门控。

---

*本文档在队列仓库中生成和维护。*
