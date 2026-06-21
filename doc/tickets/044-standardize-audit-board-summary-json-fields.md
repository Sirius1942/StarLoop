---
id: 044
status: done
priority: 10
---

# Standardize Audit Board Summary JSON Fields

## Requirements

- Standardize `bin/audit-board-summary.mjs --json` output so downstream agents can consume it without guessing field names.
- Each row should expose stable keys at minimum: `ticketId`, `selectedTicket`, `timestamp`, `exitCode`, `gateVerdict`, `changedFileCount`, `riskCount`, `validationEvidenceKeys`, and `summaryText`.
- Preserve or clearly document any backward-compatible aliases if existing tests/users rely on them.
- Human-readable output should remain concise and useful.
- Update docs with the stable JSON contract and one example command for cron/report consumers.
- Add tests for stable JSON keys, newest-first ordering, missing evidence defaults, evidence-present rows, and human output remaining unchanged enough for reports.
- Default behavior must not write files, push, deploy, delete data, touch credentials, or modify `/Users/sirius.chen/Projects/方舟号`.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification of `node bin/audit-board-summary.mjs --audit=logs/ralph-loop.audit.jsonl --json` shows the latest row has the stable keys listed above.
- Manual verification confirms the command is read-only and does not touch `/Users/sirius.chen/Projects/方舟号`.
