---
id: 050
status: done
priority: 10
---

# Add Multi-queue Status Summary JSON

## Requirements

- Add a local command/script for Stage 2 control-plane use that summarizes multiple Starwheel queues into one stable JSON document.
- It should discover or accept queue paths for the six known queues and read each queue using its `ralph-loop.mjs status` JSON contract where available.
- Stable top-level output should include: `schemaVersion`, `generatedAt`, `rootDir`, `queues`, `totals`, and `nextActions`.
- Each queue row should include: `name`, `path`, `counts`, `nextTicket`, `latestEvidence` or a documented null value, and a health/status field.
- `totals` should aggregate total/open/done/other counts across queues.
- `nextActions` should list queues with open tickets in priority order and be empty when all queues are clear.
- Support concise human-readable output and `--json` for machine consumption.
- Add docs showing how a future Starwheel control-plane homepage can consume this summary.
- Add tests for: all-clear queues, one queue with nextTicket, missing queue path, JSON shape stability, totals aggregation, and human output.
- Default behavior must be read-only: no push, deploy, delete, credential handling, or modification of `/Users/sirius.chen/Projects/方舟号`.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification confirms the new command/script outputs valid JSON with the stable top-level keys above.
- Manual verification confirms the latest audit for ticket `050` used `claude -p <prompt>` and exitCode `0`.
