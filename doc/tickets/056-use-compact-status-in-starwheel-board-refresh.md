---
id: 056
status: done
priority: 8
---

# Use Compact Status In Starwheel Board Refresh

## Requirements

Optimize /Users/sirius.chen/.openclaw/workspace/bumblebee-workspace/scripts/refresh-starwheel-board.mjs so it uses ./bin/ralph-loop.mjs status --summary when a queue supports it, falling back to full status for older queues. Requirements: preserve current board output; keep queue discovery and health behavior unchanged; add tests proving compact status is used for ark-autobots-loop when available and fallback still works; do not modify /Users/sirius.chen/Projects/方舟号; mark this ticket done only after npm test passes, the board refresh succeeds, and audit evidence exists.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
