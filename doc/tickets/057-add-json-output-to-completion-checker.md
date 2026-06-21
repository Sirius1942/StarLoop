---
id: 057
status: done
priority: 8
---

# Add JSON Output To Completion Checker

## Requirements

Improve bin/check-completion.mjs so cron/report scripts can consume completion evidence without parsing human text. Requirements: add --json flag; JSON output includes ticketId, pass, checks array with name/pass/detail, and auditLog path used; preserve existing human output and exit codes when --json is omitted; honor RALPH_AUDIT_LOG env override if present; add tests for JSON pass/fail shape and env audit log override; keep changes local and do not modify /Users/sirius.chen/Projects/方舟号; mark this ticket done only after npm test passes and audit evidence exists.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
