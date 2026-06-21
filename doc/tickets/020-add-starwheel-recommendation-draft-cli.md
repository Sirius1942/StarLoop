---
id: 020
status: done
priority: 10
---

# Add Starwheel Recommendation Draft CLI

## Requirements

- Add a local CLI/helper that converts `bin/starwheel-scanner.mjs` structured output into actionable next-step recommendations for 星轮.
- It should read scanner JSON from a file or run the scanner against a configurable root.
- Output a concise ranked recommendation list with: project name, category, score, why it is suitable/risky, and a suggested first ticket title.
- Prefer safe software/tooling tickets such as README/test/audit/indexer/quality-check improvements; do not suggest P002 or external deployment/business outreach work.
- Support `--json` for automation and default human-readable text output.
- Add tests with fixture scanner reports to verify ranking, ticket-title suggestions, P002 exclusion, and JSON/text output.
- Do not modify any project under `/Users/sirius.chen/Projects`; read-only analysis only.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
