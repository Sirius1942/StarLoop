---
id: 051
status: done
priority: 10
---

# Embed Multi-queue Summary in Starwheel Board Overview

## Requirements

- Extend `scripts/refresh-starwheel-board.mjs` so the top of `STARWHEEL_BOARD.md` includes a compact multi-queue control-plane overview.
- Reuse `bin/multi-queue-status.mjs` JSON or shared helpers instead of duplicating queue summary parsing logic.
- Overview should include at least: schema/version marker or generated time, queue count, total/open/done/other ticket totals, next action count, and a concise all-clear vs action-needed status.
- Preserve the existing per-queue table, Claude Code recent output sections, and evidence lines.
- Repeated refreshes must update the overview without duplicating sections.
- Add tests for all-clear overview, action-needed overview, repeated refresh idempotency, and preservation of existing evidence/per-queue sections.
- Update docs or board notes if needed so a future control-plane homepage can reuse the same summary fields.
- Default behavior must only write `STARWHEEL_BOARD.md` through the existing board refresh flow; it must not push, deploy, delete data, touch credentials, or modify `/Users/sirius.chen/Projects/方舟号`.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification runs `node scripts/refresh-starwheel-board.mjs` twice and confirms the board has exactly one multi-queue overview section.
- Manual verification confirms the latest audit for ticket `051` used `claude -p <prompt>` and exitCode `0`.
