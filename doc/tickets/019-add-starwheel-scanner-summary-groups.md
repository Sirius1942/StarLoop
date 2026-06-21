---
id: 019
status: done
priority: 10
---

# Add Starwheel Scanner Summary Groups

## Requirements

- Extend `bin/starwheel-scanner.mjs` JSON export so downstream tools do not need to regroup raw project rows manually.
- Add top-level `summary` counts for total projects and categories (`good`, `caution`, `avoid`).
- Add top-level `groups` with arrays for `good`, `caution`, and `avoid`, preserving project ranking order within each group.
- Keep the existing `projects` array for backward compatibility.
- Ensure `--json` stdout and `--output=<path>` file export use the same structured report.
- Add tests for summary counts, grouped order, and backward-compatible `projects` output.
- This is local tooling only; do not modify scanned projects or P002 business docs.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
