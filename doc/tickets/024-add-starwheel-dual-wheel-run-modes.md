---
id: 024
status: done
priority: 10
---

# Add Starwheel Dual Wheel Run Modes

## Requirements

- Add a local CLI/helper that exposes Starwheel dual-wheel run modes: `thinking`, `execution`, and `auto`.
- `thinking` mode should be read/write planning only: inspect queue status and produce a recommended next planning action or ticket draft command; it must not call Claude Code or modify target projects.
- `execution` mode should report the exact execution command for the next open ticket and optionally support a safe dry-run; it must preserve the existing `./bin/ralph-loop.mjs once` execution path rather than bypassing it.
- `auto` mode should choose thinking when all queues are done and execution when an open ticket exists.
- The CLI should print clear human text by default and support `--json` for automation.
- Add tests covering mode selection, dry-run safety, JSON output, and that thinking mode does not execute `ralph-loop.mjs once`.
- Update docs to explain how this mode helper fits the dual-wheel architecture.
- Keep all changes local/reversible; do not create schedules, push/deploy, or touch P002 business docs.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
