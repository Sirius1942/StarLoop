---
id: 040
status: done
priority: 10
---

# Add AI-agent GitHub Task Change Package CLI

## Requirements

- Extend the `ai-agent-github` prototype from a contract/validate demo into a local task/change-package CLI for agents.
- Add read-only commands that can render an active Starwheel ticket as an agent task object and render the current local diff/audit evidence as a change package preview.
- The task object should include: id, title, status, priority, path, scope, required gates, safety boundaries, and audit-log references where available.
- The change package preview should include: changed file list, ticket id, validation evidence placeholders, risk notes, and a machine-readable JSON form suitable for later review gates.
- Default behavior must not write files, push, deploy, delete data, touch credentials, or modify `/Users/sirius.chen/Projects/方舟号`.
- Support at least `task --ticket=<path> --json`, `package --ticket=<path> --json`, and human-readable output.
- Add tests for ticket parsing, JSON task shape, package preview shape, no-write behavior, and invalid ticket handling.
- Update the design doc to show how task/change-package commands simplify GitHub Issues and Pull Requests for AI agents.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification can run `node bin/ai-agent-github.mjs task --ticket=doc/tickets/040-add-ai-agent-github-task-change-package-cli.md --json` and parse a task object.
- Manual verification can run `node bin/ai-agent-github.mjs package --ticket=doc/tickets/040-add-ai-agent-github-task-change-package-cli.md --json` and parse a change package preview without writing files.
