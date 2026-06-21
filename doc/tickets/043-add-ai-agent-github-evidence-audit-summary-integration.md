---
id: 043
status: done
priority: 10
---

# Add AI-agent GitHub Evidence Audit Summary Integration

## Requirements

- Integrate AI Agent GitHub evidence summaries with the existing Starwheel audit/board reporting workflow.
- Add a local, read-only command or script that can read recent audit logs and, when AI Agent GitHub evidence is available, produce a compact board-ready summary.
- The summary should include at least: ticket id, Claude exit code, gate verdict, changed file count, risk count, validation evidence keys, and timestamp.
- Support `--json` and concise human-readable output.
- Preserve existing `STARWHEEL_BOARD.md` refresh behavior; do not require writing to the board during the evidence summary command unless an existing board refresh script already does so.
- Update docs to describe how cron reports can use `package -> gate -> evidence -> audit summary -> board`.
- Add tests for: no evidence present, evidence present, JSON output, human output, missing/invalid audit entries, and stable ordering by newest event.
- Default behavior must not write files, push, deploy, delete data, touch credentials, or modify `/Users/sirius.chen/Projects/方舟号`.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification can produce an evidence summary for this ticket and feed or reference it from the new audit/board summary command.
- Manual verification proves the output includes ticket id, Claude exit code, gate verdict, changed file count, risk count, validation evidence keys, and timestamp.
