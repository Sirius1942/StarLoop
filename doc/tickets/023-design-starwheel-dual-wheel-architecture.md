---
id: 023
status: done
priority: 10
---

# Design Starwheel Dual Wheel Architecture

## Requirements

- Design the Starwheel dual-wheel operating model requested by 星玄: a thinking/exploration wheel and a task execution wheel.
- Add a concise architecture document under `doc/` that explains responsibilities, allowed tools, inputs/outputs, state handoff, scheduling, safety boundaries, and completion criteria for both wheels.
- Add or extend a local CLI/check helper that can print the dual-wheel status using existing queue status, scanner/recommendation artifacts, and audit evidence where practical.
- The thinking wheel should emphasize search, read/write planning files, project scanning, strategy, roadmap, and ticket generation; it must not directly modify target project code.
- The execution wheel should emphasize one-ticket execution through `./bin/ralph-loop.mjs once`, Claude Code audit, tests, completion checks, and board refresh.
- Include examples of when the system should run thinking-only, execution-only, or both.
- Add tests for any new helper and keep all changes local/reversible.
- Do not create new external schedules, do not push/deploy, and do not touch P002 business docs.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
