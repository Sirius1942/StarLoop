---
id: 022
status: done
priority: 10
---

# Add Starwheel Queue Draft Markdown Export

## Requirements

- Extend `bin/starwheel-queue-draft.mjs` so a reviewed queue draft can be exported as Markdown for approval/archival.
- Add an option such as `--output=<path>` that writes the human-readable Markdown draft to a file.
- Keep stdout behavior unchanged when `--output` is omitted.
- Ensure `--json` remains machine-readable and does not mix Markdown text.
- The Markdown export should include title, target project path, proposed queue directory name, rationale, safety notes, initial ticket titles, and verification commands.
- Export must be local/reversible and must not create queue directories or modify target projects.
- Add tests for stdout text, JSON output, Markdown file export, no target project mutation, and P002/business exclusion.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
