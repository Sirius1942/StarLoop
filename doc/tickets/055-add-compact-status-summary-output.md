---
id: 055
status: done
priority: 8
---

# Add Compact Status Summary Output

## Requirements

Add a compact machine-readable summary option to ./bin/ralph-loop.mjs status so cron/report scripts can avoid parsing the full tickets array. Requirements: support a flag such as --summary or --compact for status; output JSON with schemaVersion, queue name, counts, nextTicket, auditLog, generatedAt; preserve existing full status output when the flag is omitted; add tests for default full output and compact output; keep changes local and do not touch /Users/sirius.chen/Projects/方舟号; mark this ticket done only after npm test passes and audit evidence exists.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
