---
id: 065
status: done
priority: 9
---

# Add Alert Flag To Audit Board Summary

## Requirements

Implement T-065 from doc/starwheel-v1-three-round-strategic-analysis.md. Scope only this queue repo: bin/audit-board-summary.mjs and tests/audit-board-summary.test.js. Add alertFlag:true to rows derived from claude-finish entries where exitCode is non-zero; successful entries should have alertFlag:false or omit it. Keep existing --json shape backward-compatible by adding only this field. Update or add tests that seed a failure entry and assert alertFlag:true, and assert a successful entry is not alerting. Do not modify /Users/sirius.chen/Projects/方舟号. Mark done only after npm test passes and audit evidence exists.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
