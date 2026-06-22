---
id: 068-add-unified-json-mode-to-all-cli-tools
status: open
priority: 50
---

# Add Unified --json Mode to All CLI Tools

## Requirements

Ensure every `bin/*.mjs` tool that currently lacks a `--json` flag gets one,
with consistent output format:

- `starwheel-run-mode.mjs` → `{ mode, reason, timestamp }`
- `starwheel-planning-candidate.mjs` → `{ candidates: [...] }`
- `audit-board-summary.mjs` → already has JSON; verify schema matches contract

All JSON outputs should include a `schemaVersion` field for forward compatibility.
No existing CLI behavior should change.

## Completion Evidence

- All listed tools accept `--json` and exit 0
- Output is valid single-line JSON with the documented shape
- `npm test` passes (including new schema tests)
