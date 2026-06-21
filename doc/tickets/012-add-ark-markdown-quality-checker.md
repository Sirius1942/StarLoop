---
id: 012
status: done
priority: 10
---

# Add Ark Markdown Quality Checker

## Requirements

- Work inside `/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace`.
- Add a local CLI/helper for `ark-autobots-loop` that scans a configurable Markdown directory and reports basic quality findings.
- Default target may be `/Users/sirius.chen/Projects/方舟号`, but tests must use temp fixtures and must not modify Ark files.
- Detect practical issues such as empty H1, duplicate H1 titles, very long lines, missing trailing newline, or unreadable Markdown files.
- Output a concise pass/fail report suitable for cron summaries.
- Add tests for clean and failing Markdown fixtures.
- Do not touch P002 business docs.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
