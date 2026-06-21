---
id: 042
status: done
priority: 10
---

# Add AI-agent GitHub Gate Evidence for Board Summaries

## Requirements

- Extend the AI Agent GitHub gate workflow so gate results can be summarized for Starwheel board/report usage without manual copying.
- Add a read-only command or option that turns a gate result into a compact evidence summary suitable for `STARWHEEL_BOARD.md` and cron reports.
- Include at least: ticket id, PASS/FAIL, failed check names, validation evidence keys, changed file count, and risk count.
- Support machine-readable JSON and concise human-readable output.
- Update docs to show the flow: `package -> gate -> evidence summary -> board/report`.
- Add tests for pass summaries, fail summaries, JSON output, invalid input, and stable concise human output.
- Default behavior must not write files, push, deploy, delete data, touch credentials, or modify `/Users/sirius.chen/Projects/方舟号`.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification can pipe `node bin/ai-agent-github.mjs package --ticket=doc/tickets/042-add-ai-agent-github-gate-evidence-for-board-summaries.md --json` into `gate --json`, then into the new evidence summary command or option.
- Manual verification proves the evidence summary includes ticket id, PASS/FAIL, changed file count, validation evidence keys, and risk count.
