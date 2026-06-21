---
id: 016
status: done
priority: 10
---

# Expand Claude Code Practices Demo with Hooks and Agents

## Requirements

- Work inside `/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace`.
- Extend `claude-code-practices-demo/` into a richer local demo of Claude Code practices:
  - hook-style guardrail simulation for blocking sensitive writes
  - subagent-style role cards for researcher/tester/reviewer that return concise summaries
  - slash-command-style repeatable workflow example
  - a short demo script or README section showing explore → plan → execute → verify
- Keep everything local and safe; do not execute real Claude Code hooks or modify user config.
- Add smoke tests or assertions so `npm test` from `ark-autobots-loop` verifies the demo artifacts.
- Do not touch `/Users/sirius.chen/Projects/方舟号` files or P002 business docs.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
