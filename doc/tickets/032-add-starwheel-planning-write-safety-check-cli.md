---
id: 032
status: done
priority: 10
---

# Add Starwheel Planning Write Safety Check CLI

## Requirements

- Add a local CLI that validates Starwheel planning batch preview/write JSON before any `--write` operation is trusted.
- The CLI should accept JSON via stdin or `--input=<path>` and report PASS/FAIL in human-readable text by default.
- Support `--json` for machine-readable validation output.
- Validate at least: every target path stays under this repository's `doc/tickets/`, ticket ids are unique, target paths are unique, no P002/commercialisation wording appears in titles or paths, every item has Markdown content, and default/preview mode is read-only.
- If created/skipped write metadata is present, summarise it without writing files.
- Default behavior must never create, modify, delete, push, deploy, or touch credentials.
- Add tests for stdin input, file input, JSON output, pass case, duplicate id/path failure, unsafe path failure, P002/commercialisation failure, missing content failure, and invalid JSON handling.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification can pipe `node bin/starwheel-planning-batch-preview.mjs --limit=2 --json` into the new CLI and see PASS without creating files.
- Manual verification can pipe the same input with `--json` and parse a validation object containing `ok: true`, item count, and checks.
