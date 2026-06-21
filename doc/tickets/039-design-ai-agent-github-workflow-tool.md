---
id: 039
status: done
priority: 10
---

# Design AI-agent GitHub Workflow Tool

## Requirements

- Extend the Starwheel dual-wheel design with a DevOps continuous-delivery model as an explicit reference sample.
- Explain how the thinking wheel maps to planning/backlog/quality gates, and how the execution wheel maps to build/test/release-style delivery loops.
- Design an "AI Agent GitHub" concept that is clearly different from current GitHub: agent-first, task/intent-first, local/auditable by default, minimal UI/API surface, and optimized for autonomous workers rather than human social coding.
- Identify which GitHub concepts should be simplified or replaced for agents, such as issues, pull requests, branches, reviews, CI status, labels, notifications, and permissions.
- Propose a minimal local tool shape for agents, including commands, JSON contracts, safety boundaries, audit records, and how it interoperates with Starwheel tickets and audit logs.
- Add a concise design document under `doc/` and, where useful, a read-only prototype CLI that prints the proposed contract or validates a sample workflow.
- Add tests if a prototype CLI is implemented.
- Preserve safety constraints: do not modify `/Users/sirius.chen/Projects/方舟号`, do not push/deploy/delete data/touch credentials, and keep all work local to this queue repository unless explicitly scoped.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- The design explicitly references DevOps continuous delivery as a sample model for dual-wheel operation.
- The design clearly states how an AI-agent GitHub differs from current GitHub and what is simplified/replaced.
- Any prototype CLI has a manual verification command and does not write files by default.
