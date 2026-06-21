---
id: 013
status: done
priority: 10
---

# Add Ark Project File Indexer

## Requirements

- Work inside `/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace`.
- Add a local CLI/helper for `ark-autobots-loop` that scans a configurable project root and builds a concise file index.
- Default target may be `/Users/sirius.chen/Projects/方舟号`, but tests must use temp fixtures and must not modify Ark files.
- Include path, extension, size, modified time, and a simple category for Markdown/docs/config/assets when practical.
- Support filtering by extension or max depth if simple.
- Output a cron-friendly summary and optionally JSON for future automation.
- Add tests for temp fixture directories.
- Do not touch P002 business docs.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
