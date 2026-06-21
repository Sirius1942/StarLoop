---
id: 047
status: done
priority: 10
---

# Add Assignee Lock to Starwheel Next Ticket Selection

## Requirements

- Add production-grade assignee/lock support to Starwheel ticket selection.
- Support optional ticket front matter fields such as `assignee`, `lockOwner`, `lockedAt`, or a clearly documented equivalent.
- Update `ralph-loop.mjs status` / next-ticket selection so locked tickets are handled safely: current owner can select them, other owners skip them, and unlocked tickets still work as before.
- Provide a simple way to set the current worker identity, such as `--assignee=<id>` or an environment variable, without requiring external services.
- Include stale-lock behavior or at least a documented stale-lock policy suitable for local/team use.
- Preserve backward compatibility for existing tickets with no assignee/lock fields.
- Update docs/roadmap notes to connect this to Stage 2 private-team reliability.
- Add tests for: no lock, matching assignee, non-matching assignee skip, priority ordering with locks, stale-lock behavior/policy, and JSON status/nextTicket output.
- Default behavior must not write files except where explicitly needed for tests/docs/ticket status; it must not push, deploy, delete data, touch credentials, or modify `/Users/sirius.chen/Projects/方舟号`.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification confirms `./bin/ralph-loop.mjs status` remains backward compatible with no lock fields.
- Manual verification confirms a non-matching assignee/lock can be skipped or reported safely without executing the locked ticket.
