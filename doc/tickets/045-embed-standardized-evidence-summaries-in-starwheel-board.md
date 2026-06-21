---
id: 045
status: done
priority: 10
---

# Embed Standardized Evidence Summaries in Starwheel Board

## Requirements

- Extend `scripts/refresh-starwheel-board.mjs` so `STARWHEEL_BOARD.md` includes a concise standardized evidence summary for the latest relevant AI Agent GitHub/Starwheel ticket when available.
- Reuse `bin/audit-board-summary.mjs --json` data or shared helpers instead of duplicating parsing logic.
- Board output should include at least: ticket id, exitCode, gate verdict, changed file count, risk count, and validation evidence keys.
- Keep the board readable; add a compact section or append concise evidence to the existing recent-output section.
- Preserve existing queue table behavior and recent Claude output behavior.
- Add tests for board refresh with evidence present, evidence absent, stable JSON field usage, and no duplicated sections across repeated refreshes.
- Update docs or README notes if needed so cron/report consumers know where to find the evidence line.
- Default behavior must only write `STARWHEEL_BOARD.md` through the existing board refresh flow; it must not push, deploy, delete data, touch credentials, or modify `/Users/sirius.chen/Projects/方舟号`.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification runs `node scripts/refresh-starwheel-board.mjs` from the workspace root and confirms `STARWHEEL_BOARD.md` includes the standardized evidence line/section.
- Manual verification confirms repeated refresh does not duplicate evidence sections.
