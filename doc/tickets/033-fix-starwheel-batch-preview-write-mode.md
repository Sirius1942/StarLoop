---
id: 033
status: done
priority: 10
---

# Fix Starwheel Batch Preview Write Mode

## Requirements

- Fix `bin/starwheel-planning-batch-preview.mjs --write` so it actually creates planned ticket files under this repository's `doc/tickets/` when safety checks pass.
- Preserve default read-only behavior: without `--write`, file count must not change.
- In write mode, write only under `ark-autobots-loop/doc/tickets/`, refuse duplicate target paths/ids, and return created/skipped metadata that `starwheel-planning-write-receipt.mjs` can classify as write mode.
- Ensure `starwheel-planning-write-safety-check.mjs` still passes for generated previews before writing.
- Do not modify `/Users/sirius.chen/Projects/方舟号`, push, deploy, delete data, or touch credentials.
- Add tests that prove `--write` increases ticket count when safe and default mode does not.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification without `--write` leaves ticket file count unchanged.
- Manual verification with `--write --limit=1` creates exactly one new open ticket file and receipt/check tooling recognises the write result.
