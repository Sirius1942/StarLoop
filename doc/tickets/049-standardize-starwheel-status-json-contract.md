---
id: 049
status: done
priority: 10
---

# Standardize Starwheel Status JSON Contract

## Requirements

- Standardize `./bin/ralph-loop.mjs status` JSON output as a documented control-plane contract for Stage 2 private-team use.
- Include stable top-level keys such as: `schemaVersion`, `rootDir`, `assignee`, `queue`, `counts`, `tickets`, `nextTicket`, `auditLog`, and `generatedAt`.
- `queue` should include readable queue metadata when available, at least `name` or a documented fallback.
- `counts` should include totals for `total`, `open`, `done`, and `blocked`/unknown if applicable.
- Ticket rows should keep stable fields: `id`, `status`, `priority`, `assignee`, `lockOwner`, `lockedAt`, `lockStale`, `path`.
- Preserve backward-compatible fields that current scripts depend on, especially `tickets`, `nextTicket`, and `auditLog`.
- Add docs with one example JSON snippet and a short note on how a future control plane should consume it.
- Add tests for stable top-level keys, counts accuracy, queue metadata fallback, ticket field stability, backward-compatible fields, and assignee-aware output.
- Default behavior must not push, deploy, delete data, touch credentials, or modify `/Users/sirius.chen/Projects/方舟号`.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification confirms `./bin/ralph-loop.mjs status` outputs valid JSON with the stable top-level keys above.
- Manual verification confirms existing consumers can still read `tickets`, `nextTicket`, and `auditLog`.
