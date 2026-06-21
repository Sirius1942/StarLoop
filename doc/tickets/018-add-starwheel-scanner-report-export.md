---
id: 018
status: done
priority: 10
---

# Add Starwheel Scanner Report Export

## Requirements

- Extend `bin/starwheel-scanner.mjs` so the project suitability scan can be exported for later automation.
- Add a CLI option such as `--json` and/or `--output=<path>` that writes the scan report without modifying any scanned project.
- The exported report should include root path, scanned project count, grouped candidate categories, score, file count, git cleanliness signal, and reasons/warnings.
- Keep default text output human-readable.
- Add/extend tests with temporary fixture projects to verify text output, JSON output, and file export behavior.
- This is a local, reversible software-tooling task only; do not touch `/Users/sirius.chen/Projects` except read-only scan when manually verifying.
- Do not touch P002 business docs.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
