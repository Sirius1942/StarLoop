---
id: 021
status: done
priority: 10
---

# Add Starwheel Queue Draft Generator

## Requirements

- Add a local CLI/helper that turns `bin/starwheel-recommend.mjs` recommendations into a draft plan for creating a new 星轮 queue for one selected project.
- The CLI should accept either a scanner/recommendation JSON file or run read-only against `/Users/sirius.chen/Projects` by default.
- It should select a project by `--project=<name>` or default to the highest-ranked safe candidate.
- Output should be a human-readable draft with: proposed queue directory name, target project path, safety notes, 1-3 initial software/tooling ticket titles, and verification commands.
- Support `--json` for automation.
- Do not create the queue directory or modify any target project; this ticket is draft-only and reversible.
- Exclude P002/business outreach/deployment suggestions.
- Add tests with fixture reports/recommendations for default selection, explicit project selection, safety notes, JSON output, and P002 exclusion.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
