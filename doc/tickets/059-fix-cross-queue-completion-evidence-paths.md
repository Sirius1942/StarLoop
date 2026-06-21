---
id: 059
status: done
priority: 9
---

# Fix Cross Queue Completion Evidence Paths

## Requirements

Fix batch completion evidence so non-ark queues are checked against their own ticket directory and audit log, not ark-autobots-loop defaults. Requirements: update check-completion helpers or batch-status integration so completion evidence for each discovered queue resolves tickets and audit logs relative to that queue; preserve existing single-queue check-completion CLI behavior; add tests proving batch-status --completion returns pass for a fixture non-ark queue with matching audit; keep unavailable/missing audit cases explicit; do not modify /Users/sirius.chen/Projects/方舟号; mark done only after npm test passes and audit evidence exists.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
