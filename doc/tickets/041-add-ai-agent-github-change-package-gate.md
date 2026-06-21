---
id: 041
status: done
priority: 10
---

# Add AI-agent GitHub Change Package Gate

## Requirements

- Extend `bin/ai-agent-github.mjs` with a read-only gate command for validating agent change-package previews.
- The gate should accept package JSON via stdin or `--input=<path>` and output PASS/FAIL in human-readable text by default.
- Support `--json` for machine-readable gate results.
- Validate at least: ticket id exists, changed file list is present, safety boundaries are present, validation evidence/gates are present, risk notes are present, and no forbidden write/deploy/credential action is implied.
- Gate output should be suitable for a future automated review step and clearly explain failed checks.
- Update the design doc to show how this gate replaces a subset of GitHub PR checks/review status for AI agents.
- Add tests for stdin input, file input, JSON output, pass case, missing changed files, missing validation evidence, unsafe action, invalid JSON, and human-readable output.
- Default behavior must not write files, push, deploy, delete data, touch credentials, or modify `/Users/sirius.chen/Projects/方舟号`.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification can pipe `node bin/ai-agent-github.mjs package --ticket=doc/tickets/041-add-ai-agent-github-change-package-gate.md --json` into the new gate command and see PASS.
- Manual verification can run the same gate with `--json` and parse an object containing `ok: true` and check details.
