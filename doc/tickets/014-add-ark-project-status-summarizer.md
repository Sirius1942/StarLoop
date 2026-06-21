---
id: 014
status: done
priority: 10
---

# Add Ark Project Status Summarizer

## Requirements

- Work inside `/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace`.
- Add a local CLI/helper for `ark-autobots-loop` that summarizes a configurable project root into a concise project status report.
- Default target may be `/Users/sirius.chen/Projects/方舟号`, but tests must use temp fixtures and must not modify Ark files.
- Reuse existing file indexing or Markdown quality helpers when practical.
- Report counts for files/docs/config/assets, recent modified files, and Markdown quality pass/fail if available.
- Output should be cron-friendly text and optionally JSON if simple.
- Add tests using temp fixture directories.
- Do not touch P002 business docs.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
