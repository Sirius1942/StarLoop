---
id: 060
status: done
priority: 9
---

# Classify Historical Completion Evidence Gaps

## Requirements

Improve batch completion evidence so old queues that predate Claude audit logs are reported with an explicit evidence state instead of a generic failed completion. Requirements: add a machine-readable reason/state for missing audit-start/audit-finish when the ticket is already done and no matching audit exists; preserve pass=true for current audited tickets; preserve true failures for nonzero finishes; expose the state in batch-status --completion JSON and human output if applicable; add tests covering audited pass, missing historical audit, and nonzero finish; do not modify /Users/sirius.chen/Projects/方舟号; mark done only after npm test passes and audit evidence exists.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
