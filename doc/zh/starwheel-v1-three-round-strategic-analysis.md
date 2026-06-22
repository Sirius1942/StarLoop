# 星轮 v1 三轮战略分析

> **目标读者：** 星玄及中继工程团队。
> **状态：** 由执行轮为票据 063 生成。
> **说明：** P002/商业化工作明确排除在以下所有建议之外。

---

## 第一轮 — 市场/问题定框

### 1.1 背景

星轮是一个本地优先的 AI Agent 执行平台，让单个操作员通过基于文件的票据队列驱动一系列 Claude Code Agent。系统当前状态（截至票据 063）是一个可用的阶段 1 MVP：票据从 `open` → `done` 流动，每个步骤由 `logs/ralph-loop.audit.jsonl` 记录加密证据，看板通过 `scripts/refresh-starwheel-board.mjs` 刷新。

### 1.2 问题陈述

阶段 1 已验证正确性，但尚未具备可观测性。三个缺口尤为突出：

1. **静默失败。** 非零的 `claude-finish.exitCode` 已记录在审计日志中，但未在看板或状态输出上直观呈现。
2. **不友好于解析的状态。** 下游脚本必须解析 `ralph-loop.mjs status` 的人类文本；机器可读的 JSON 输出不存在。
3. **无法一眼看到队列健康状态。** 操作员打开看板时看到票据行，但没有聚合健康信号（open 数、done 数、告警数）。

### 1.3 市场/机会框架

操作员群体规模小（一位主要操作员、一个中继团队），但周期时间至关重要：每分钟浪费在静默失败或手动扫描日志上，就是少花一分钟在产品工作上。现在修复可观测性，将成倍提升未来每张票据的吞吐量。

---

## 第二轮 — 能力/可行性评审

### 2.1 现有能力清单

| 组件 | 位置 | 相关性 |
|---|---|---|
| 审计日志写入器 | `bin/ralph-loop.mjs` | 真实来源；`claude-finish.exitCode` 已写入 |
| 审计看板摘要 | `bin/audit-board-summary.mjs` | 产出看板行；需要 `alertFlag` 字段 |
| 看板刷新脚本 | `scripts/refresh-starwheel-board.mjs` | 渲染看板；需要告警行渲染 |
| 完成检查器 | `bin/check-completion.mjs` | 验证每张票据的证据；有 `--json` 先例 |
| 测试套件 | `tests/*.test.js`（Node 内建运行器） | 559 通过；快速；模式已确立 |

### 2.2 可行性评估

第一轮的三个缺口都可通过对现有文件的**小而本地可逆的变更**来解决。不需要新依赖。每项变更可独立通过 `npm test` 门控。

工作清晰地分为四张票据：

- JSON 状态输出（机器可读流水线的基础）
- 审计摘要中的告警标志（在数据层检测失败）
- 看板上的告警渲染（向操作员呈现失败）
- 看板上的队列健康行（聚合可观测性）

第五张覆盖 `ralph-loop.mjs next-ticket` 的 `--json` 的票据完善了机器可读流水线，并为未来的批量预览集成提供支持。

### 2.3 风险登记册

| 风险 | 可能性 | 缓解措施 |
|---|---|---|
| 看板刷新脚本在队列仓库之外 | 低 | 允许的目标；现有测试已覆盖 |
| 审计日志格式变更破坏现有测试 | 低 | 仅追加字段；不删除 |
| 无意中包含 P002 内容 | 极低 | 每张票据中都显式排除检查 |

---

## 第三轮 — 优先级排序/权衡决策

### 3.1 排序标准

1. **操作员影响** — 消除多少日常摩擦？
2. **依赖顺序** — 是否解锁其他票据？
3. **变更面** — 更小的 diff = 更低的审查成本。

### 3.2 优先级顺序

| 排名 | 票据 | 操作员影响 | 阻塞 |
|---|---|---|---|
| 1 | T-064：JSON 状态输出 | 高 — 支持脚本化健康检查 | T-066、T-067 |
| 2 | T-065：审计摘要中的 alertFlag | 高 — 使失败机器可检测 | T-066 |
| 3 | T-066：看板上的告警渲染 | 高 — 操作员可见的失败指示器 | — |
| 4 | T-067：看板上的队列健康行 | 中 — 聚合信号；运维加分项 | — |
| 5 | T-068：next-ticket 的 JSON 输出 | 中 — 支持未来规划集成 | — |

### 3.3 权衡决策

按排名顺序执行。T-064 和 T-065 是最高杠杆；T-067 和 T-068 各自有用但不是阻塞项。无论优先级分数如何，P002 工作始终排除。

---

## 草稿票据

### T-064 — 为 `ralph-loop.mjs status` 添加 `--json` 输出

**范围：** `bin/ralph-loop.mjs`、`tests/ralph-loop-status-json.test.js`

**问题：** `ralph-loop.mjs status` 打印人类文本；下游脚本无法可靠解析。

**验收标准：**
- `node bin/ralph-loop.mjs status --json` 退出 0 并向 stdout 打印有效 JSON。
- JSON 形状：`{ openCount: number, doneCount: number, nextTicket: string|null, lastAuditEntry: object|null }`。
- 不加 `--json` 时现有人类文本输出不变。
- 新测试 `tests/ralph-loop-status-json.test.js` 断言所有四个字段存在且类型正确。

**验证命令：**
```sh
npm test
node bin/ralph-loop.mjs status --json | node -e "const d=JSON.parse(require('fs').readFileSync('/dev/stdin','utf8')); console.assert(typeof d.openCount==='number'); console.log('ok')"
```

---

### T-065 — 为审计看板摘要条目添加 `alertFlag` 字段

**范围：** `bin/audit-board-summary.mjs`、`tests/audit-board-summary.test.js`

**问题：** 看板摘要输出中，非零退出码的已完成审计条目与成功的无法区分。

**验收标准：**
- `audit-board-summary.mjs` 对 `claude-finish.exitCode !== 0` 的条目添加 `alertFlag: true`。
- 成功条目 `alertFlag: false`（或缺失）。
- 现有 `--json` 输出形状向后兼容（仅追加字段）。
- 更新的测试植入失败条目并断言结果行中 `alertFlag: true`。

**验证命令：**
```sh
npm test
```

---

### T-066 — 在看板刷新中为告警行渲染 `⚠️` 前缀

**范围：** `/path/to/your/workspace/scripts/refresh-starwheel-board.mjs`、`tests/refresh-starwheel-board.test.js`

**问题：** 即使 T-065 添加了 `alertFlag`，看板刷新也不会在视觉上区分失败行和成功行。

**验收标准：**
- `alertFlag: true` 的行在 `STARWHEEL_BOARD.md` 中渲染时带 `⚠️` 前缀。
- 无 `alertFlag` 的行保持不变。
- 集成测试植入失败条目并断言渲染的看板输出中出现 `⚠️`。

**验证命令：**
```sh
npm test
```

---

### T-067 — 向 `STARWHEEL_BOARD.md` 添加队列健康摘要行

**范围：** `/path/to/your/workspace/scripts/refresh-starwheel-board.mjs`、`tests/refresh-starwheel-board.test.js`

**问题：** 看板显示每张票据的行，但没有聚合健康摘要（open/done/告警数量）。

**验收标准：**
- 看板刷新在看板顶部附近写入一行 `Queue Health:`，包含 `open=N done=N alerts=N`。
- 数量来自队列状态 JSON 输出（T-064）。
- 现有看板行不被移除。
- 测试断言 `Queue Health:` 行存在且包含数字数量。

**验证命令：**
```sh
npm test
cat /path/to/your/workspace/STARWHEEL_BOARD.md | grep "Queue Health"
```

---

### T-068 — 为 `ralph-loop.mjs next-ticket` 添加 `--json` 输出

**范围：** `bin/ralph-loop.mjs`、`tests/ralph-loop-next-ticket-json.test.js`

**问题：** `ralph-loop.mjs next-ticket` 以人类文本打印票据路径；批量预览和规划脚本在不进行脆弱解析的情况下无法消费。

**验收标准：**
- `node bin/ralph-loop.mjs next-ticket --json` 退出 0 并打印有效 JSON。
- JSON 形状：`{ ticketPath: string, id: string, priority: number, title: string }`。
- 不加 `--json` 时人类文本输出不变。
- 新测试断言所有四个字段存在且类型正确。

**验证命令：**
```sh
npm test
node bin/ralph-loop.mjs next-ticket --json | node -e "const d=JSON.parse(require('fs').readFileSync('/dev/stdin','utf8')); console.assert(typeof d.ticketPath==='string'); console.log('ok')"
```

---

## P002 排除 — 明确声明

P002 商业化工作**已暂停**。上述草稿票据均不涉及 P002 内容。任何引用 `projects/P002_商业模式与战略` 的未来票据，必须在产品 Owner 明确解除 P002 暂停之前被执行轮拒绝。

---

## 与现有工具的关联

| 工具 | 角色 |
|---|---|
| `ralph-loop.mjs once` | 通过 `claude -p` 执行每张草稿票据；追加审计条目 |
| `logs/ralph-loop.audit.jsonl` | 完成证据；`claude-finish.exitCode: 0` 为必要条件 |
| `npm test` | 每张票据的快速失败门控 |
| `audit-board-summary.mjs` | 为看板渲染提供 `alertFlag` 数据来源 |
| `STARWHEEL_BOARD.md` | 人类可读看板；T-066/T-067 后添加告警行和健康行 |

---

*由星轮执行轮为票据 063 生成。不要添加 P002/商业化内容。*
