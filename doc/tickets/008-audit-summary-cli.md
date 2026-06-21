---
id: 008
status: done
priority: 10
---

# Add Audit Summary CLI

为星轮补一个审计摘要命令，快速汇总最近 Claude Code 启动/结束日志变化，支持每轮汇报日志新增情况。

## Requirements

- Work inside `/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace`.
- Add a local CLI/helper that reads `logs/ralph-loop.audit.jsonl` for a loop queue and prints recent audit events with `ticketId`, `selectedTicket`, `event`, `exitCode`, and timestamp.
- It should help answer: this round added which `claude-start`/`claude-finish` logs, for which task number, and whether exitCode is 0.
- Add tests for the CLI/helper if appropriate.
- Do not touch P002 business docs.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
