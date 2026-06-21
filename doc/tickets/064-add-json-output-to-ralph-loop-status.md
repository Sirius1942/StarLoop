---
id: 064
status: done
priority: 10
---

# Add JSON Output To Ralph Loop Status

## Requirements

Implement T-064 from doc/starwheel-v1-three-round-strategic-analysis.md. Scope only this queue repo: bin/ralph-loop.mjs and tests. Add node bin/ralph-loop.mjs status --json that exits 0 and prints valid JSON with openCount:number, doneCount:number, nextTicket:string|null, lastAuditEntry:object|null. Keep existing human output unchanged when --json is omitted. Add tests that assert all four fields are present and correctly typed. Include a verification command in the ticket notes or summary. Do not modify /Users/sirius.chen/Projects/方舟号. Mark done only after npm test passes and audit evidence exists.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
