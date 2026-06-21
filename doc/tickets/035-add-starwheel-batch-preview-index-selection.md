---
id: 035
status: done
priority: 10
---

# Add Starwheel Batch Preview Index Selection

## Requirements

- Add `--index=<n>` / `--index <n>` support to `bin/starwheel-planning-batch-preview.mjs` so planning can start from a later candidate when the first candidate already exists or is skipped.
- `--index=2 --limit=1 --json` should preview exactly the second actionable candidate, not the first.
- `--index=2 --limit=1 --write --json` should create the second candidate when it is safe and not already present.
- Preserve default behavior when `--index` is omitted.
- Keep safety behavior: write only under this queue repository's `doc/tickets/`, refuse duplicate ids/paths/slugs, exclude P002/commercialisation content, do not modify `/Users/sirius.chen/Projects/方舟号`, push, deploy, delete data, or touch credentials.
- Ensure receipt and safety-check CLIs still work with indexed previews/write results.
- Add tests for index parsing, default behavior, JSON preview, write mode, and duplicate handling.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification shows `--index=2 --limit=1 --json` returns the second candidate, not `browser-use` when browser-use is first.
- Manual verification with `--index=2 --limit=1 --write --json` can create exactly one new open ticket when safe.
