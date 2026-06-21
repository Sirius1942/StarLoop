---
id: 006
status: done
priority: 6
---

# Extract Starwheel Board Refresh Script

把当前临时刷新 `STARWHEEL_BOARD.md` 的逻辑固化为可复用脚本。

## Requirements

- Work inside `/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace`.
- Add a local script that discovers known loop queues and regenerates `STARWHEEL_BOARD.md`.
- Include `ark-autobots-loop` in the board.
- Add or update minimal tests if appropriate.
- Do not alter unrelated project code.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if executed via `./bin/ralph-loop.mjs once`, with matching `claude-start`/`claude-finish`, `exitCode=0`, and passing validation.
