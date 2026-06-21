---
id: 011
status: done
priority: 10
---

# Add Ticket Generator CLI

为星轮补一个本地 ticket 生成器，规范创建软件开发类 ticket，减少手工复制 front-matter 和完成标准遗漏。

## Requirements

- Work inside `/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace`.
- Add a local CLI/helper for `ark-autobots-loop` that creates a new ticket file under `doc/tickets/` with:
  - next numeric id
  - `status: open`
  - configurable title/priority
  - standard Completion Evidence requiring `./bin/ralph-loop.mjs once`, `claude-start`, `claude-finish`, `exitCode=0`, and `npm test`
- It should have a dry-run mode or print the target path before writing.
- Add tests for id generation/template behavior using temp data.
- Do not touch P002 business docs.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
