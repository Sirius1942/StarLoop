---
id: 015
status: done
priority: 10
---

# Build Claude Code Practices Demo

## Requirements

- Work inside `/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace`.
- Build a small local demo that explains and demonstrates Claude Code latest practical patterns:
  - give Claude runnable verification checks
  - keep context focused with concise project instructions
  - use scripts/CLI for repeatable workflows
  - preserve audit evidence for start/finish and exit code
  - separate exploration/demo docs from implementation artifacts
- Place demo artifacts under a safe local folder, e.g. `claude-code-practices-demo/`, not inside the Ark business repo.
- Include a README or demo guide, a minimal sample project/script, and at least one test or verification command.
- The demo should be useful for future 星轮/方舟工具 development and avoid P002 business content.
- Add tests or a smoke script that can be run by `npm test` from `ark-autobots-loop` if practical.
- Do not touch `/Users/sirius.chen/Projects/方舟号` files.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
