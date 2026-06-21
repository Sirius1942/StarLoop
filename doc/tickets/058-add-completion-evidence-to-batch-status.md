---
id: 058
status: done
priority: 8
---

# Add Completion Evidence To Batch Status

## Requirements

Enhance bin/batch-status.mjs so cron/report scripts can include latest completion evidence per queue without separate manual checks. Requirements: add optional --completion flag for JSON and text output; for each queue with a latest done ticket, include completion object with ticketId, pass, and failedChecks from check-completion.mjs --json semantics or equivalent helper; if no done ticket/audit is available, include null or a clear unavailable status; preserve existing output when --completion is omitted; add tests for JSON shape, text output, and fallback when evidence is unavailable; keep local/reversible and do not modify /Users/sirius.chen/Projects/方舟号; mark done only after npm test passes and audit evidence exists.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
