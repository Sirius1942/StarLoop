---
id: 053
status: done
priority: 9
---

# Add Queue Health Column to Starwheel Board

## Requirements

Implement the smallest useful red/yellow/green health view for the Starwheel board.

- Update `/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace/scripts/refresh-starwheel-board.mjs`.
- Add an exported function such as `getQueueHealth(queueDir, stats, lastRun)` or equivalent small helper.
- Health semantics:
  - `🟢 Green`: `stats.open === 0` and there is no latest failed Claude finish.
  - `🟡 Yellow`: `stats.open > 0` or no latest Claude finish is available.
  - `🔴 Red`: latest Claude finish exists and `exitCode !== 0`, or queue status/audit cannot be read.
- Add a `健康` column to the existing `## 总览` table, before `下一任务`.
- Add a compact health count line to the control-plane overview body, for example `Health: 🟢 5 / 🟡 1 / 🔴 0`.
- Preserve existing overview totals, per-queue table data, Claude Code recent output, and evidence sections.
- Repeated refreshes must remain idempotent because `buildBoardMarkdown()` rewrites the board from scratch.
- Add/extend tests in `ark-autobots-loop/tests/refresh-starwheel-board.test.js` for:
  - table header contains `健康`;
  - dry-run output contains at least one `🟢` or `🟡` health marker;
  - repeated dry-runs do not duplicate the `健康` column;
  - helper semantics for green, yellow, and red if the helper is exported.
- Keep implementation local, reversible, and auditable; do not push, deploy, delete data, touch credentials, or modify `/Users/sirius.chen/Projects/方舟号`.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification runs `node scripts/refresh-starwheel-board.mjs` twice from workspace root and confirms `STARWHEEL_BOARD.md` has exactly one `健康` table column and visible `🟢/🟡/🔴` markers.
- Manual verification confirms the latest audit for ticket `053` used `claude -p <prompt>` and exitCode `0`.
