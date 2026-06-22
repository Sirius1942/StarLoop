# 星轮双轮架构

> **目标读者：** 星玄及中继工程团队。
> 本文档在队列仓库中生成和维护，请勿手动编辑。

---

## 概述

星轮的运行模型将自主工作拆分为两个相互独立、协调配合的轮子：

| 轮子 | 名称 | 职责 |
|---|---|---|
| 🔭 思考轮 | `think` | 探索、策略规划、生成票据 |
| ⚙️ 执行轮 | `exec` | 通过 Claude Code 逐票实现 |

两个轮子通过票据队列（`doc/tickets/`）和审计日志（`logs/ralph-loop.audit.jsonl`）共享状态。两轮在运行时互不感知，协调完全依赖磁盘上的文件。

---

## 思考轮

### 职责

- 使用 `starwheel-scanner.mjs` 和 `starwheel-recommend.mjs` 扫描目标项目
- 读取已有票据、审计日志及扫描/推荐产物
- 向 `doc/` 目录写入规划文件（不涉及目标项目代码）
- 在 `doc/tickets/` 中创建或更新票据
- 维护项目路线图和策略说明
- 通过设置票据前置元数据中的 `priority:` 字段决定优先级

### 允许使用的工具

| 分类 | 示例 |
|---|---|
| 搜索与读取 | Glob、Grep、Read、starwheel-scanner、starwheel-recommend |
| 队列检查 | `ralph-loop.mjs status`、`ralph-loop.mjs next-ticket` |
| 规划写入 | 在队列仓库 `doc/` 目录下写入/编辑文件 |
| 票据生成 | `bin/ticket-generator.mjs`、直接创建 `.md` 文件 |

### 明确禁止的操作

- 编辑目标项目文件（`/path/to/your/project` 或其他工作仓库）
- 运行 `ralph-loop.mjs once` / `ralph-loop.mjs loop`
- 推送到远端或发送网络请求
- 修改审计日志或票据状态（仅执行轮可以操作）

### 输入

- 扫描器报告 JSON（`artifacts/scanner-report*.json` 或在线 `--root`）
- 推荐报告（`artifacts/recommend-report*.json`）
- 当前票据队列状态（来自 `doc/tickets/`）
- 审计日志（只读，用于分析）

### 输出

- `doc/tickets/` 下新建或更新的票据 `.md` 文件
- `doc/` 下的规划/架构文档
- 可选：更新 `starwheel-queue-draft.mjs` 推荐产物

### 向执行轮交接状态

思考轮通过写入 `status: open` 且带有数字 `priority:` 的票据来表示就绪。执行轮在下一次 `ralph-loop.mjs once` 调用时自动选取优先级最高的 open 票据。

---

## 执行轮

### 职责

- 通过 `ralph-loop.mjs next-ticket` 选取优先级最高的 open 票据
- 通过 `claude -p <prompt>`（Claude Code）将一张票据端到端实现
- 运行针对性验证（`npm test`、`git diff --check`）
- 仅将已完成票据的 `status:` 更新为 `done`
- 向审计日志追加 `claude-start` 和 `claude-finish` 条目

### 允许使用的工具

| 分类 | 示例 |
|---|---|
| 读取任意内容 | Glob、Grep、Read、git status |
| 编辑目标文件 | 仅限当前活动票据所规定的文件 |
| 运行测试 | `npm test`、`node --test` |
| 队列更新 | 编辑已完成票据 `.md` 的前置元数据 |
| 审计追加 | `appendFileSync` 到 `logs/ralph-loop.audit.jsonl` |

### 明确禁止的操作

- 在同一次运行中处理第二张票据
- 推送到远端
- 修改队列仓库和目标工作仓库之外的文件
- 未通过验证就将票据标记为 done

### 输入

- 活动票据（来自 `ralph-loop.mjs next-ticket`）
- Claude Code 提示词（由 `ralph-loop.mjs buildPrompt` 构建）
- 审计日志（只追加）

### 输出

- 目标项目和/或队列仓库中已修改的文件（受票据范围约束）
- 已完成票据前置元数据中的 `status: done`
- 审计日志中的 `claude-start` + `claude-finish` 条目（exitCode 0 = 成功）

### 完成判定条件

满足以下全部条件，票据才算完成：
1. 审计日志中 `claude-finish.exitCode === 0`
2. 队列仓库中 `npm test` 通过
3. 票据的 `status:` 前置元数据字段为 `done`

---

## 调度 / 模式选择

| 情形 | 推荐模式 |
|---|---|
| 无 open 票据 | **仅思考** — 扫描、规划、生成新票据 |
| 有 open 票据，上次执行成功 | **仅执行** — 运行 `ralph-loop.mjs once` |
| 有 open 票据但过时/范围不清 | **先思考再执行** — 先完善票据再执行 |
| 新增项目到 `/path/to/your/projects` | **仅思考** — 扫描并起草初始票据 |
| 审计日志显示连续执行失败 | **仅思考** — 诊断、更新或关闭失败票据 |
| 暂停后批量追赶 | **两者兼用** — 先思考再执行 `ralph-loop.mjs loop` |

### 何时仅运行思考轮

- 新增或移除项目后
- 票据队列为空时
- 路线图优先级需要重新评估时
- 执行失败后的诊断模式

### 何时仅运行执行轮

- 常规中继循环节奏（顺利路径）
- CI 风格的自动化运行
- 思考轮已产出已验证、已排优先级的票据队列时

### 何时顺序运行两者

- 每周或里程碑评审：思考 → 执行 → 思考（审计）→ 执行
- 长时间暂停后项目状态已漂移

---

## 安全边界

| 约束 | 适用范围 |
|---|---|
| 禁止推送到远端 | 两个轮子 |
| 禁止发送网络请求 | 两个轮子 |
| 禁止触碰 P002 业务文档 | 两个轮子 |
| 禁止编辑目标项目代码 | 仅思考轮 |
| 每次运行禁止处理第二张票据 | 仅执行轮 |
| 所有变更必须可逆（小 diff） | 两个轮子 |
| 仅在测试通过后更新票据状态 | 仅执行轮 |

---

## 架构图

```
┌─────────────────────────────────────────────────────────┐
│                    队列仓库                               │
│                                                          │
│  ┌──────────────────────┐    ┌────────────────────────┐  │
│  │   🔭 思考轮           │    │  ⚙️ 执行轮              │  │
│  │                      │    │                        │  │
│  │  扫描 → 推荐          │    │  next-ticket →         │  │
│  │  分析 → 规划          │    │  claude -p <prompt>    │  │
│  │  写入 doc/tickets/   │    │  npm test              │  │
│  │                      │    │  更新票据状态            │  │
│  └──────────┬───────────┘    └───────────┬────────────┘  │
│             │  写入票据                   │  读取票据       │
│             ▼                            ▼               │
│         doc/tickets/           logs/ralph-loop.audit.jsonl│
└─────────────────────────────────────────────────────────┘
         │                                 │
         │ （思考：只读）                    │ （执行：写入目标文件）
         ▼                                 ▼
  /path/to/your/project（目标工作仓库）
```

---

## 运行模式辅助工具（`starwheel-run-mode.mjs`）

`bin/starwheel-run-mode.mjs` 是一个本地 CLI，将双轮模式决策以人类可读或机器可读的方式呈现。它从本地读取队列状态和审计日志，不会发生网络调用或 Claude Code 调用（除非你明确请求执行干跑）。

### 模式

| 模式 | 行为 |
|---|---|
| `thinking` | 仅读写规划内容。检查队列并打印推荐的规划操作。**绝不**调用 `ralph-loop.mjs once` 或修改目标项目文件。 |
| `execution` | 报告通过 `ralph-loop.mjs once` 运行下一张 open 票据所需的确切命令。支持 `--dry-run` 以打印 Claude 提示词而不实际执行。 |
| `auto`（默认）| 有 open 票据时选 `execution`；队列为空或全部完成时回退到 `thinking`。 |

### 用法

```sh
# 默认（auto 模式，人类可读文本）
node bin/starwheel-run-mode.mjs

# 显式指定模式
node bin/starwheel-run-mode.mjs thinking
node bin/starwheel-run-mode.mjs execution

# 机器可读 JSON
node bin/starwheel-run-mode.mjs --json

# 执行干跑：打印 ralph-loop 提示词，不调用 Claude
node bin/starwheel-run-mode.mjs execution --dry-run
```

---

## 规划候选辅助工具（`starwheel-planning-candidate.mjs`）

当队列为空（或开始新的规划周期之前），使用 `bin/starwheel-planning-candidate.mjs` 为思考轮提取 1–3 个具体的下一票候选。

该工具是**只读的**：通过现有的扫描/推荐流水线检查本地项目信号，打印候选标题、理由、安全说明和建议的验证命令。不会创建票据或写入文件。

### 用法

```sh
# 人类可读输出（默认，最多 3 个候选）
node bin/starwheel-planning-candidate.mjs

# 限制为 1–3 个候选
node bin/starwheel-planning-candidate.mjs --limit=1

# 从之前生成的扫描报告读取，而非在线扫描
node bin/starwheel-planning-candidate.mjs --input=artifacts/scanner-report.json

# 机器可读 JSON（适合自动化）
node bin/starwheel-planning-candidate.mjs --json

# 完整示例：在线扫描自定义根目录，输出 JSON
node bin/starwheel-planning-candidate.mjs --root=/path/to/your/projects --json
```

### 跳过规则

- **P002** 项目始终排除（商业/商业化工作）。
- **avoid 类别**的项目（太小、无结构、仅文档）跳过。
- `--limit` 限制在 1–3，保持输出聚焦。

### 输出字段

| 字段 | 说明 |
|---|---|
| `rank` | 候选位置（从 1 开始） |
| `project` | 项目目录名称 |
| `category` | `good` 或 `caution` |
| `score` | 扫描器评分 |
| `rationale` | 一句话适用性概要 |
| `candidateTitle` | 建议的下一张票据标题 |
| `safetyNote` | 只读/P002 排除/缺口提示 |
| `verifyCommands` | 创建票据前的验证 Shell 命令 |

---

*本文档维护在队列仓库中。请勿从思考轮直接修改目标项目。*
