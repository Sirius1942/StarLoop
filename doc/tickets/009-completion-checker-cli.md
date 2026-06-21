---
id: 009
status: done
priority: 10
---

# Add Completion Checker CLI

为星轮补一个完成标准检查器，快速判断指定 ticket 是否满足完成条件，减少人工核对遗漏。

## Requirements

- Work inside `/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace`.
- Add a local CLI/helper for `ark-autobots-loop` that checks a ticket id/path against completion requirements:
  - ticket status is `done`
  - audit log has matching `claude-start` and `claude-finish`
  - finish `exitCode` is `0`
  - audit entry includes `ticketId` when available
- The command should print a concise pass/fail summary suitable for cron reports.
- Add tests for pass/fail cases using fixture data or isolated temp files.
- Do not touch P002 business docs.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
