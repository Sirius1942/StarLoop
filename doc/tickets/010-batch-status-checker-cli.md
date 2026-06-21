---
id: 010
status: done
priority: 10
---

# Add Batch Status Checker CLI

为星轮补一个批量状态检查器，一次性扫描所有 loop 队列，输出 nextTicket、open/done 数量和审计日志位置，减少每轮人工逐个运行 status 的成本。

## Requirements

- Work inside `/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace`.
- Add a local CLI/helper that can scan the known loop directories from the Bumblebee workspace.
- Output a concise report suitable for cron: queue name, done/open counts, nextTicket, and audit log path.
- Prefer JSON output option if simple, so future scripts can consume it.
- Add tests for the parser/reporter using fixture or temp data.
- Do not touch P002 business docs.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
