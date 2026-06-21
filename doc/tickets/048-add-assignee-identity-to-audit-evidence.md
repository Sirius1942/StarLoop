---
id: 048
status: done
priority: 10
---

# Add Assignee Identity to Audit Evidence

## Requirements

- Extend Starwheel audit and evidence reporting so the active assignee/agent identity is preserved end-to-end.
- Ensure `ralph-loop.mjs once --assignee=<id>` and `RALPH_ASSIGNEE=<id>` include the identity in `claude-start`, `dry-run`, and `claude-finish` audit entries where applicable.
- Ensure `audit-board-summary.mjs` exposes stable identity fields, such as `assignee` and/or `agentId`, in JSON rows and concise human output.
- Ensure `STARWHEEL_BOARD.md` evidence lines include the assignee/agent identity when present, while staying compact and readable.
- Preserve backward compatibility when no assignee is provided.
- Update docs/roadmap notes to connect this to Stage 2 private-team traceability.
- Add tests for CLI flag identity, env identity, flag-over-env precedence, audit rows with identity, audit rows without identity, board evidence with identity, and backward-compatible output.
- Default behavior must not push, deploy, delete data, touch credentials, or modify `/Users/sirius.chen/Projects/方舟号`.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification confirms `./bin/ralph-loop.mjs once --dry-run --assignee=tester` produces an audit entry with the assignee identity.
- Manual verification confirms `node bin/audit-board-summary.mjs --audit=logs/ralph-loop.audit.jsonl --json` exposes the identity field when present.
- Manual verification confirms board evidence remains readable and omits identity cleanly when absent.
