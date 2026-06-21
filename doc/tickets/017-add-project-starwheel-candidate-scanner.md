---
id: 017
status: done
priority: 10
---

# Add Project Starwheel Candidate Scanner

## Requirements

- Work inside `/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace`.
- Add a local CLI/helper for `ark-autobots-loop` that scans `/Users/sirius.chen/Projects` or a configurable root and ranks projects by suitability for 星轮.
- Inputs/signals should include git cleanliness, presence of README/CLAUDE/package manifests, apparent test/build markers, file count, and whether the project is likely documentation/tooling/demo work.
- Output a concise text report and optionally JSON with recommended categories: good candidate, caution, avoid for now.
- Avoid modifying any project under `/Users/sirius.chen/Projects`; read-only scan only.
- Add tests using temporary fixture repositories/directories.
- Do not touch P002 business docs or user project files.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
