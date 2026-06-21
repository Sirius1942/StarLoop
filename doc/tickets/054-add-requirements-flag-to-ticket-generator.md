---
id: 054
status: done
priority: 8
---

# Add Requirements Flag To Ticket Generator

## Requirements

Improve `bin/ticket-generator.mjs` so future software-development tickets can be created with useful Requirements content without manually editing placeholder text afterward.

- Add a `--requirements=<text>` option.
- When provided, replace the placeholder under `## Requirements` with the supplied text.
- Preserve current behavior when `--requirements` is omitted.
- Preserve `--dry-run`, `RALPH_TICKETS_DIR`, id generation, filename generation, and exported helper behavior.
- Update usage/help text to mention `--requirements`.
- Add or extend tests for:
  - generated content includes custom requirements;
  - default placeholder is preserved when omitted;
  - dry-run output includes custom requirements.
- Keep implementation local, reversible, and auditable; do not push, deploy, delete data, touch credentials, or modify `/Users/sirius.chen/Projects/方舟号`.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification runs `node bin/ticket-generator.mjs --title="Demo Requirements" --requirements="Demo body" --dry-run` and confirms the output contains `Demo body`.
