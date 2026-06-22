# 星轮 v1 工程队列蓝图

> **目标读者：** 星玄及中继工程团队。
> **状态：** 由执行轮为票据 062 生成。
> **说明：** 本文档不涉及 P002/商业化内容（P002 暂停是明确的排除项）。

---

## 1. 目的

本蓝图将星轮 v1 战略分析转化为具体、有序的工程队列计划。它列出未来 3–5 个候选票据，说明选择标准，阐明明确的排除项，并将工作与现有的 ralph-loop / 审计 / 看板工具关联。

---

## 2. 选择标准

候选票据必须满足**所有**以下条件：

| 标准 | 理由 |
|---|---|
| 本地优先且可逆 | 无出站网络请求；每个变更都是小而可审查的 diff |
| 可通过 `npm test` 门控 | 工作可在此队列仓库中通过 `npm test` 退出 0 验证 |
| 基于现有 CLI 构建 | 扩展 `bin/*.mjs` 或 `tests/*.test.js`，不引入新的外部依赖 |
| 与审计/看板证据关联 | 完成状态可在 `logs/ralph-loop.audit.jsonl` 或 `STARWHEEL_BOARD.md` 中观测 |
| 不涉及 P002 | P002 工作明确暂停，从本队列中排除 |

---

## 3. 明确排除项

| 排除项 | 原因 |
|---|---|
| **P002（商业模式与战略）** | 明确暂停；票据 002、004、005 已完成；P002 暂停解除前不添加新 P002 票据 |
| 部署/推广/商业发布票据 | 超出工程队列范围；属于独立的产品/营销轨道 |
| 需要出站网络访问的票据 | 违反本地优先安全边界 |
| 阶段 3（多 Agent 平台）票据 | 过早；阶段 1 MVP 必须稳定后才能开始阶段 3 工作 |

---

## 4. 推荐下一队列 — 候选 T-063 至 T-067

以下 5 个候选票据延续了 `doc/starwheel-production-product-roadmap.md`（第 12–13 节）中定义的阶段 2 路线图。所有票据按顺序排列，每张票据的输出被下一张消费。

### T-063 — 为 `ralph-loop.mjs status` 添加 `--json` 输出

**范围：** `bin/ralph-loop.mjs`、`tests/`
**为何现在：** 机器可读的队列健康状态是所有下游看板和 CI 集成的前置条件。票据 T-064 和 T-065 依赖于此。
**验证：** `npm test` — 新测试断言 JSON 形状 `{ openCount, doneCount, nextTicket, lastAuditEntry }`。

### T-064 — 为非零退出或门控失败的审计看板行添加 `alertFlag`

**范围：** `bin/audit-board-summary.mjs`、`tests/`
**为何现在：** 看板当前展示证据但不突出失败。添加 `alertFlag: true` 使回归无需人工扫描即可发现。
**验证：** `npm test` — 测试确认在植入失败条目上设置 `alertFlag`。

### T-065 — 在 `refresh-starwheel-board.mjs` 中为告警行渲染 `⚠️` 前缀

**范围：** `/path/to/your/workspace/scripts/refresh-starwheel-board.mjs`、`tests/refresh-starwheel-board.test.js`
**为何现在：** 完成 T-064 启动的告警流水线；看板刷新是幂等的，变更安全。
**验证：** `npm test` — 集成测试确认植入失败条目后看板输出中出现 `⚠️`。

### T-066 — 为 `ralph-loop.mjs next-ticket` 添加 `--json` 输出

**范围：** `bin/ralph-loop.mjs`、`tests/`
**为何现在：** 机器可读的 next-ticket 选择让下游脚本（规划、批量预览）无需解析人类文本即可读取队列状态。
**验证：** `npm test` — 测试断言 JSON 形状 `{ ticketPath, id, priority, title }`。

### T-067 — 向 `STARWHEEL_BOARD.md` 添加队列健康摘要行

**范围：** `scripts/refresh-starwheel-board.mjs`、`tests/`
**为何现在：** 在单一看板行中展示 open/done 数量和告警数量；为阶段 1 闭合可观测性循环。
**验证：** 看板刷新产生 `Queue Health:` 行；`npm test` 通过。

---

## 5. 与现有工具的关联

| 工具 | 在本队列中的角色 |
|---|---|
| `ralph-loop.mjs once` | 通过 `claude -p` 执行每张票据；向审计日志追加 `claude-start` + `claude-finish` |
| `logs/ralph-loop.audit.jsonl` | 不可变证据链；`claude-finish.exitCode: 0` 是完成证书 |
| `npm test` | 快速失败门控；无绿色测试运行则票据不能达到 `status: done` |
| `audit-board-summary.mjs` | 产出被看板刷新消费的看板行 |
| `STARWHEEL_BOARD.md` | 人类可读看板；T-065 后告警行可见 |
| `starwheel-run-mode.mjs` | 模式顾问；`--dry-run` 让操作员在提交前验证提示词 |

---

## 6. 验证步骤

确认本蓝图当前有效且已关联：

```sh
# 1. 检查队列状态
node bin/ralph-loop.mjs status

# 2. 确认审计日志有匹配的开始+完成对
node bin/audit-board-summary.mjs --json | head -5

# 3. 运行完整测试套件
npm test

# 4. 检查看板
cat /path/to/your/workspace/STARWHEEL_BOARD.md | head -40
```

第一个候选票据（T-063）开始前，以上四条命令都应退出 0 且无失败。

---

## 7. P002 暂停 — 明确声明

P002 工作**已暂停**。票据 002、004 和 005 已完成。在产品 Owner 明确解除 P002 暂停之前，工程队列不会添加新的 P002 票据。任何涉及 `projects/P002_商业模式与战略` 的票据，无论优先级分数如何，都必须被执行轮拒绝。

---

*本蓝图维护在队列仓库的 `doc/` 下。队列策略变更时更新它。不要添加 P002/商业化内容。*
