---
id: 007
status: done
priority: 10
---

# Add Explicit Ticket IDs and Log Summary Support

增强星轮执行日志，让每次 Claude Code 启动/结束都明确记录任务编号，并支持每轮汇报日志变化。

## Requirements

- Work inside `/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace`.
- Update the active loop runner used by `ark-autobots-loop` so `claude-start` and `claude-finish` audit records include explicit `ticketId` in addition to `selectedTicket`.
- Add or update tests that prove audit records can identify the ticket id/path.
- Prefer adding a small helper or command if useful for summarizing recent audit log changes.
- Do not touch P002 business docs.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
