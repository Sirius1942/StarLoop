---
id: 040
status: done
priority: 40
---

# Add AI-Agent GitHub Task/Change-Package CLI

## Requirements

Add `bin/ai-agent-github.mjs` with `task` and `package` commands that accept
`--ticket=<path>` and produce structured machine-readable output describing the
change context and safety contract.

## Completion Evidence

- `bin/ai-agent-github.mjs` exists
- `task --ticket=<path>` exits 0 and emits JSON with required fields
- `package --ticket=<path>` exits 0 and emits JSON change-package shape
- `npm test` passes
