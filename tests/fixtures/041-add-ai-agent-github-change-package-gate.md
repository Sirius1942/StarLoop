---
id: 041
status: done
priority: 39
---

# Add AI-Agent GitHub Change Package Gate

## Requirements

Add a `gate` command to `bin/ai-agent-github.mjs` that validates a change-package
JSON and exits 0 if all checks pass, 1 if any fail.

## Completion Evidence

- `gate --input=<file>` exits 0 for a valid package, 1 for an invalid one
- `gate --json` emits `{ ok, checks }` shape
- `npm test` passes
