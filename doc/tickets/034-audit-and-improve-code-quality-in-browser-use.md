---
id: 034
status: done
priority: 10
---

# Audit and improve code quality in browser-use

## Requirements

Strong candidate (score 15): has README, has CLAUDE.md, has pyproject.toml.

## Safety Notes

read-only scan — no files written; P002 business/commercialisation work excluded

## Verification Commands

```sh
node /Users/sirius.chen/.openclaw/workspace/bumblebee-workspace/ark-autobots-loop/bin/starwheel-scanner.mjs --root=/Users/sirius.chen/Projects --json
cd /Users/sirius.chen/.openclaw/workspace/bumblebee-workspace/ark-autobots-loop && npm test
```

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.