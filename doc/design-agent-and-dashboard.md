# StarLoop — 直接调用 Claude 的循环执行工具与任务链设计文档

版本 2.0 · 2026-06-25

> **设计方向纠正说明**：v1.x 版本误导性地引入了 `starwheel-agent.mjs`（多步 agent 编排层），增加了不必要的复杂度。v2.0 回归核心目标：StarLoop 本身就是 claude 的循环调用壳，不需要 agent 中间层。

---

## 零、实现状态（当前快照）

| 组件 | 文件 | 状态 | 说明 |
|------|------|------|------|
| 核心循环引擎 | `bin/ralph-loop.mjs` | ✅ 基础完成 | 需扩展：deps 调度、任务链感知提示词 |
| 票据依赖系统 | `bin/ralph-loop.mjs` | ✅ 已完成 | `parseDeps`、`annotateBlocked`、`buildGraph` |
| 监控看板 | `bin/starloop-dashboard.mjs` | ✅ 已完成 | HTTP + SSE + DAG SVG |
| starwheel-agent | `bin/starwheel-agent.mjs` | ⚠️ 方向错误 | 多步 agent 编排，与设计目标相悖，不再维护 |
| 任务链 CLI | — | ❌ 未开始 | `ralph-loop chain` 命令，展示完整任务链 |
| 任务规划工具 | — | ❌ 未开始 | `ralph-loop plan` 命令，创建带前后关系的票据 |

---

## 一、背景与核心目标

### 1.1 核心洞察

StarLoop 的本质是：**让 claude 成为一个可以循环运行的任务执行引擎**。

```
用户规划任务
    ↓
创建带依赖关系的票据（DAG）
    ↓
ralph-loop 按依赖顺序选票
    ↓
直接调用 claude -p <ticket-prompt>
    ↓
claude 执行、验证、标记 done
    ↓
ralph-loop 选下一张可调度票
    ↓（循环）
```

不需要 agent 层，不需要 orchestrator，ralph-loop 本身就是循环调度器，claude 本身就是执行引擎。

### 1.2 "不需要 agent"的具体含义

| 去掉什么 | 为什么去掉 | 替代方案 |
|---------|-----------|---------|
| `starwheel-agent.mjs` 多步调用链 | 每步调用 claude 增加 token 消耗和失败点，职责混乱 | ralph-loop 直接选票 → 单次 `claude -p` 执行 |
| Agent 编排层（scan→recommend→plan→create）| 这是规划逻辑，不应在运行时由 agent 动态决定 | 由用户/工具提前规划，写入 tickets，再执行 |
| 步骤间中间文件传递状态 | 增加复杂度，破坏原子性 | 单次 claude 调用，完整上下文一次给出 |

### 1.3 两项新功能

1. **任务链（deps DAG）**：票据间可以有前置/后置关系，连接的票据构成可见的任务链；系统用 DAG 确保按正确顺序执行，监控看板展示完整链路。
2. **监控看板**：实时展示队列状态和任务链 DAG，帮助用户了解整体进展。

---

## 二、直接调用 Claude 的循环架构

### 2.1 当前架构（已正确）

ralph-loop.mjs 的核心循环已经是正确的模式：

```
loop 命令
  └─ for run in 1..maxRuns:
       ticket = nextTicket()          # 选优先级最高且未 blocked 的票
       prompt = buildPrompt(ticket)   # 构建单次完整提示词
       claude -p <prompt>             # 直接调用，同步等待
       → claude 读票据、执行、标记 done、运行 npm test
       → ralph-loop 记录 audit log
       sleep(N)
       → 下一轮
```

**关键点**：一次调用 = 一张票 = 一个完整的 claude 会话。claude 拿到的提示词包含所有必要信息，不依赖前次调用。

### 2.2 需要增强的部分

**当前 buildPrompt 不感知任务链**。当一张票有前置票时，claude 不知道上下文（为什么要做这张票，前面做了什么）。

**改进**：在 buildPrompt 中注入任务链上下文：

```js
function buildPrompt(ticket, allTickets) {
  // 找出当前票的前置链（所有已完成的直接依赖）
  const chain = buildChainContext(ticket, allTickets);
  const chainClause = chain.length > 0
    ? `\nTask chain context (completed prerequisites):\n${chain.map(t => `- [done] ${t.id}: ${t.title}`).join('\n')}`
    : '';

  return `You are one engineer in a relay team. Do exactly one small reversible change, then stop.

Goal:
- Prioritize this ticket: ${ticket.relPath}${chainClause}
- Implement exactly one open ticket end-to-end.
...（其余不变）`;
}
```

### 2.3 thinking wheel 同样直接调用

thinking wheel（`--auto-think`）也是直接 `claude -p`，提示词要求 claude：
1. 检查现有票据
2. 决定下一步工作
3. 调用 `ticket-generator.mjs` 创建新票据

不需要分步，不需要 scan→recommend→plan 流水线。如果用户想要更智能的规划，应该在**调用前**提供更好的提示词模板，而不是拆分成多次 claude 调用。

### 2.4 为什么必须是 `claude -p`（headless），而不是直接用 `claude`

StarLoop 选 `claude -p "<prompt>"`（headless 模式）而非直接跑 `claude`（交互模式），不是随意的实现细节，而是由 ralph-loop 的"无人值守循环"这个定位直接决定的。两种模式的差异会反过来约束整个架构的设计取舍：

**会话/上下文**：headless 模式下每次 `-p` 调用默认都是全新会话，不记得上一次调用说过什么（`--continue`/`--resume` 可以接续会话，但查找范围限定在当前项目目录内，且 StarLoop 目前没有用它们）。这正是为什么 `buildPrompt()`（`bin/ralph-loop.mjs`）必须把任务链上下文（`buildChainContext`）、安全规则、额外允许路径全部显式塞进每一次 prompt——不能指望 Claude"记得"上一张票做了什么。

**权限处理——最本质的区别**：交互模式下 Claude 每次用新工具都会弹出确认对话框，人在终端里按 Yes/No；headless 模式下**没有 TTY，弹不出对话框**。遇到没被预先允许的工具，默认权限模式下会**直接中止（abort）**，不是静默放行也不是等你确认。这也是为什么 StarLoop 的 prompt 里必须把"Do not push to remotes / Do not send network requests"这类规则写死在 Safety 段落——headless 模式下没人能实时按确认键，只能靠 prompt 文本和权限配置提前把边界画清楚。

**能不能现场问人**：交互模式下 Claude 遇到含糊之处可以用 `AskUserQuestion` 停下来问人，等答案回来再继续。headless 模式下这个机制本质上也只是受权限规则约束的一个"工具"，而且**没有任何通道能真正等到人的输入**（没有 stdin 交互）；社区反馈显示模型往往是"基于假设直接往下做"而不是真正停下来等。这直接解释了 `requiresApproval` 门禁为什么设计成"票据级跳过 + StarWatch 异步批准"（见 `doc/design-traceability-and-control-center.md` §2.6），而不是让 Claude 在 `-p` 执行中途弹窗问人——headless 模式根本没有"弹窗问人"这条路，审批必须挪到 loop 循环之外去做。

**单次调用内部仍是完整的 agentic loop**：容易误解为"`-p` 是一次问一次答"，但实际上单次 `-p` 调用内部 Claude 依然可以连续多次调用工具（读文件→改代码→跑测试→再读结果→再改），直到它自己判断任务完成才返回——这正是`buildPrompt()`里"Implement exactly one open ticket end-to-end...Run targeted validation, including npm test"这句话能生效的基础。外部（`ralph-loop.mjs`）只能等它整体跑完拿到一个退出码，中途看不到、也管不着。

**可以改进的点**：StarLoop 目前用纯文本输出捕获 `stdoutPreview`/`stderrPreview`，没有用 `--output-format json`。如果切换过去，能直接拿到 Claude Code 官方的 `session_id`、`total_cost_usd`、逐模型成本明细，比现在自己生成 traceId 更进一步（见 `doc/design-traceability-and-control-center.md` §1）。另外官方推荐 headless 场景用 `--bare`（跳过 CLAUDE.md/hooks/skills/plugins/MCP 自动加载，官方文档说未来会成为 `-p` 的默认行为），StarLoop 目前**没有**用 `--bare`——这是刻意的取舍：`buildPrompt()` 依赖 CLAUDE.md 自动生效省去重复书写规则的麻烦，换成 `--bare` 会更"干净可复现"（不同机器跑同样 prompt 结果更一致），但需要把 CLAUDE.md 里的规则显式复制进每次 prompt。

---

## 三、任务链与票据依赖系统

### 3.1 票据前后关系设计

票据 frontmatter 新增可选字段：

```yaml
---
id: 070-implement-api
status: open
priority: 50
deps: 067-add-mcp-server-wrapper, 068-add-unified-json-mode
---
```

- `deps`：本票执行前必须完成的前置票 ID（逗号分隔）
- 所有 deps 的 status 均为 `done` → 本票变为可调度（unblocked）
- 构成有向无环图（DAG）

### 3.2 任务链可见性

用户创建相互关联的票据后，可以：

```sh
# 查看某票的完整任务链（前置链 + 后续链）
node bin/ralph-loop.mjs chain --id=070-implement-api

# 输出示例：
# ── 任务链：070-implement-api ──
# [done] 067-add-mcp-server-wrapper  ← 直接前置
# [done] 068-add-unified-json-mode   ← 直接前置
#   └─► [open] 070-implement-api     ← 当前
#         └─► [open] 071-write-api-docs  ← 后续
```

### 3.3 DAG 约束

- **单层 blocked 语义**：`blocked = deps.some(dep => dep.status !== 'done')`（不递归，调度器自然迭代解决）
- **环路检测**：三色 DFS，检测到环路时 stderr 警告，环路节点不参与调度
- **DAG 保证**：ticket 创建工具（`ralph-loop plan`）应检测是否会引入环路，有则报错拒绝

### 3.4 nextTicket 调度规则

```
选票优先级规则（按顺序）：
1. status === 'open'
2. blocked === false（所有 deps 均 done）
3. 无活跃锁（lockOwner 为空或已过期）
4. priority 值最高
5. 文件名字典序（平局决定）
```

---

## 四、新增 CLI 命令

### 4.1 `ralph-loop plan` — 规划任务并创建票据

**用途**：用户在开发前规划一组有前后关系的任务，统一创建。

```sh
node bin/ralph-loop.mjs plan --title="实现登录功能" \
  --steps="设计 API 接口, 实现后端路由, 编写前端页面, 补充集成测试" \
  --dry-run

# 输出：将创建以下票据（串行依赖链）：
# 071-设计-api-接口        priority=40  deps=（无）
# 072-实现后端路由          priority=40  deps=071-设计-api-接口
# 073-编写前端页面          priority=40  deps=072-实现后端路由
# 074-补充集成测试          priority=40  deps=073-编写前端页面
```

也支持手动指定依赖（非串行）：

```sh
node bin/ralph-loop.mjs plan --from-file=plan.json
```

`plan.json` 格式：
```json
[
  { "title": "设计 API 接口", "priority": 40 },
  { "title": "实现后端路由", "priority": 40, "deps": ["071-设计-api-接口"] },
  { "title": "编写前端页面", "priority": 35, "deps": ["072-实现后端路由"] }
]
```

### 4.2 `ralph-loop chain` — 查看任务链

```sh
node bin/ralph-loop.mjs chain [--id=<ticket-id>] [--json]

# 无 --id：输出全部连通任务链（各条链分组显示）
# 有 --id：输出该票的完整前置链和后续链
```

### 4.3 `ralph-loop graph` — 已实现

```sh
node bin/ralph-loop.mjs graph [--compact]
# 输出 { nodes, edges } DAG JSON，监控看板使用
```

---

## 五、监控看板

### 5.1 架构

```
starloop-dashboard.mjs（localhost:3000）
├── GET /                  → bin/dashboard-static/index.html
├── GET /dashboard-static/ → CSS / JS 静态资源
├── GET /api/status        → ralph-loop status --json
├── GET /api/graph         → ralph-loop graph --compact
├── GET /api/audit         → audit.jsonl 最近 N 行
└── GET /events            → SSE，fs.watch audit.jsonl，有变化时推送快照
```

数据读取通过 `spawnSync('node', [ralphLoop, 'status', '--json'])` 消费 CLI，无需 import 私有函数。

### 5.2 看板信息层级

```
┌─────────────────────────────────────────────────────────┐
│  StarLoop 监控看板                    ● 已连接 08:00:05  │
├─────────────────────────────────────────────────────────┤
│  ▶ 执行中：069-write-onboarding        ⏱ 运行中…        │
│  ▷ 下一张：067-add-mcp-server          优先级 60         │
├───────────────┬─────────────────────────────────────────┤
│  队列统计      │      任务链 DAG（拓扑分层列布局）          │
│               │                                         │
│  待执行:  2   │  [层0]  [069✓]  [070○]                 │
│  阻塞中:  1   │           │                             │
│  已完成: 60   │  [层1]   [068○]                         │
│  跳过:    0   │           │                             │
│               │  [层2]   [067⊘ blocked]                 │
├───────────────┴─────────────────────────────────────────┤
│  最近执行记录                                             │
│  08:00  ✓ exit 0   069-onboarding  45s                  │
│  07:55  ✓ exit 0   065-fix         32s                  │
└─────────────────────────────────────────────────────────┘
```

### 5.3 DAG 渲染：拓扑分层列布局

BFS 分层 + 同层按 priority 排列 + SVG 贝塞尔曲线。约 120 行，无外部依赖。

节点颜色：`done`=#4caf50（绿）、`open`=#2196f3（蓝）、`blocked`=#ff9800（橙）、`skip`=#9e9e9e（灰）、`cycle`=#e53935（红）。

---

## 六、安全边界

与现有架构一致，新增：

- `ralph-loop plan` 创建票据前检测是否引入 DAG 环路，有则拒绝并报错
- Dashboard 只绑 `127.0.0.1`，拒绝 `--host 0.0.0.0`
- deps ID 格式校验：`/^\d{3}-[a-z0-9-]+$/`，非法 ID 打 stderr 警告后忽略

---

## 七、测试策略

| 测试文件 | 覆盖内容 |
|---------|---------|
| `tests/ticket-deps.test.js` | parseDeps、blocked 调度、单层语义、环路检测 |
| `tests/dashboard-api.test.js` | graph/status CLI 输出 schema 校验 |
| `tests/ticket-chain.test.js` | chain 命令输出、前后链遍历、plan 命令创建带依赖票据 |

---

## 八、文件变更清单

| 文件 | 操作 | 优先级 | 说明 |
|------|------|--------|------|
| `bin/ralph-loop.mjs` | 修改 | P1 | 新增 `plan`、`chain` 命令；buildPrompt 注入任务链上下文 |
| `bin/starloop-dashboard.mjs` | 已完成 | — | HTTP + SSE + DAG，无需改动 |
| `bin/dashboard-static/` | 已完成 | — | 三个静态文件，无需改动 |
| `bin/starwheel-agent.mjs` | 废弃 | — | 与设计目标相悖，不再维护 |
| `tests/ticket-chain.test.js` | 新建 | P2 | chain/plan 命令测试 |

---

## 九、推荐实现顺序

1. ✅ **已完成**：deps/blocked/graph 核心逻辑（ralph-loop.mjs）
2. ✅ **已完成**：监控看板（dashboard + 静态文件）
3. ✅ **已完成**：ticket-deps.test.js、dashboard-api.test.js
4. **下一步**：`ralph-loop plan` 命令（创建带依赖关系的票据组）
5. **下一步**：`ralph-loop chain` 命令（查看完整任务链）
6. **下一步**：buildPrompt 注入前置链上下文
7. **下一步**：`tests/ticket-chain.test.js`
