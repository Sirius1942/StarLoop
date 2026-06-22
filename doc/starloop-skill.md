# StarLoop — AI Agent Skill Reference

> 本文件面向本机 CLI agent（如 Claude Code、OpenClaw 等）。
> 将此文件的内容作为 system prompt 片段加载，agent 即可可靠地把 StarLoop 当作一个 skill 调用。

---

## 能做什么

StarLoop 是一个**文件驱动的 AI 任务队列执行引擎**。它维护一组 Markdown 任务票，并通过 `claude -p` 调用 Claude Code 逐票执行。

核心能力：

- 查询当前队列状态（票数、下一张待执行票、是否有锁）
- 取出并执行优先级最高的 open 票
- 创建新任务票
- 查询历史执行记录（审计日志）
- 规划候选票（思考轮）

---

## 核心命令速查

所有命令在 StarLoop 根目录下执行（`cwd: <starloop-root>`）。

### 查队列状态

```bash
node bin/ralph-loop.mjs status --json
```

输出（单行 JSON）：

```json
{
  "openCount": 3,
  "doneCount": 60,
  "nextTicket": "doc/tickets/066-some-slug.md",
  "hasActiveLock": false,
  "lastAuditEntry": { "event": "claude-finish", "exitCode": 0, ... }
}
```

- `hasActiveLock: true` → 有票被其他 worker 锁住，**不要立即执行**，等锁释放（最长 1 小时）或使用 `--assignee` 声明身份。
- `nextTicket: null` → 队列为空或全部 done，无需执行。

---

### 查下一张票详情

```bash
node bin/ralph-loop.mjs next-ticket --json
```

输出（单行 JSON）：

```json
{
  "found": true,
  "path": "doc/tickets/066-some-slug.md",
  "id": "066-some-slug",
  "priority": 50,
  "title": "Render alert prefix in Starwheel board",
  "hasActiveLock": false
}
```

- `found: false` → 无可执行票，直接停止，**不要调用 once**。
- 此命令始终 exit 0，用 `found` 字段判断队列是否有工作。

---

### 执行一张票

```bash
node bin/ralph-loop.mjs once [--assignee=<worker-id>]
```

- 自动选取优先级最高的 open 票，调用 `claude -p <prompt>` 执行。
- 完成后审计日志追加 `claude-finish` 记录。
- **执行前必须检查** `hasActiveLock` 为 `false`，否则可能与其他 worker 冲突。

**退出码语义（关键）：**

| 退出码 | 含义 | Agent 应做的事 |
|--------|------|---------------|
| `0` | 执行成功 | 可继续取下一票 |
| `1` | 无可执行票（队列空/全锁/全 done）| 停止，不要重试 |
| `2` | claude 子进程失败 | 查看审计日志，延迟后重试或上报 |
| `3` | 锁冲突 | 退避后重试，先 `status --json` 确认 `hasActiveLock` |

---

### 预演（不真正执行）

```bash
node bin/ralph-loop.mjs once --dry-run
```

打印将要发送给 claude 的完整 prompt，不调用 claude，不消耗 token。
用于调试或确认选票逻辑是否正确。

---

### 批量执行

```bash
node bin/ralph-loop.mjs loop --max-runs=3 [--sleep=5]
```

顺序执行最多 N 张票，每张之间等待 `--sleep` 秒（默认 5）。
任一票失败即停止整个 loop 并透传退出码。

---

### 创建新票

```bash
node bin/ticket-generator.mjs --title="做某件事" --priority=50
```

在 `doc/tickets/` 创建新票，自动分配 ID。
成功 exit 0，失败 exit 1。

---

### 查审计日志摘要

```bash
node bin/audit-summary.mjs [--json]
```

汇总 `logs/ralph-loop.audit.jsonl` 中的执行历史，包括成功/失败次数和最近的 ticket。

---

## 标准调用流程（agent 推荐步骤）

```
1. status --json          → 检查 openCount 和 hasActiveLock
   - openCount == 0       → 停止（无工作）
   - hasActiveLock == true → 等待或带 --assignee 重试

2. next-ticket --json     → 确认下一票 id 和 title，记录日志

3. once [--assignee=<id>] → 执行
   - exit 0 → 成功，可回到步骤 1 继续
   - exit 1 → 停止
   - exit 2 → 查 audit-summary --json，决定是否重试
   - exit 3 → 退避 30s 后回到步骤 1
```

---

## 并发与锁

- **同一时间只能有一个 once 在运行**（文件锁通过 `lockOwner` + `lockedAt` 实现）。
- 锁超过 **1 小时**自动失效（`lockStale: true`），无需手动清除。
- 如果需要多 worker 协作，每个 worker 使用不同的 `--assignee=<id>`。
- `status --json` 的 `hasActiveLock` 反映当前是否有未过期的锁。

---

## 禁止调用的场景

- `hasActiveLock: true` 时**不要**调用 `once`（除非使用对应 assignee）。
- exit 1 后**不要**立即重试 `once`（队列为空，重试无意义）。
- **不要并发**运行多个 `once`（会造成锁冲突）。
- **不要**直接写 `logs/` 目录（审计日志由程序追加，人工写入会破坏格式）。
- **不要** `git push`（安全边界，StarLoop 不推送远端）。

---

## 文件路径速查

| 路径 | 说明 |
|------|------|
| `doc/tickets/*.md` | 任务票（YAML front-matter + Markdown 正文）|
| `logs/ralph-loop.audit.jsonl` | 执行审计日志（追加写入，JSONL）|
| `bin/ralph-loop.mjs` | 主入口 CLI |
| `bin/ticket-generator.mjs` | 创建票工具 |
| `bin/audit-summary.mjs` | 审计日志摘要工具 |

---

## 任务票格式参考

```yaml
---
id: 066-some-slug
status: open          # open | done | skip
priority: 50          # 数字越大优先级越高
assignee: worker-01   # 可选，锁定执行者
lockOwner: worker-01  # 可选，配合 lockedAt 使用
lockedAt: 2026-06-22T10:00:00.000Z
---

# 标题

## Requirements
任务描述

## Completion Evidence
验证完成的方式
```
