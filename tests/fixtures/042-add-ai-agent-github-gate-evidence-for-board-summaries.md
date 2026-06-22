---
id: 042
status: done
priority: 38
---

# Add AI-Agent GitHub Gate Evidence for Board Summaries

## Requirements

Add an `evidence` command to `bin/ai-agent-github.mjs` that builds a structured
evidence summary from a gate result.

## Completion Evidence

- `evidence --input=<gate-result.json>` exits 0 and emits evidence summary
- `npm test` passes
