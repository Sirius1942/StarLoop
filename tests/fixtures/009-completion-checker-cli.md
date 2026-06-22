---
id: 009-completion-checker-cli
status: done
priority: 30
---

# Completion Checker CLI

## Requirements

Add `bin/check-completion.mjs` that verifies a ticket is complete via audit log.

## Completion Evidence

- `bin/check-completion.mjs` exists
- CLI exits 0 on PASS, 1 on FAIL, 2 on usage error
- `npm test` passes
