---
id: 052
status: done
priority: 10
---

# Fix Starwheel Board Task Execution Boundaries

## Requirements

- Update `bin/ralph-loop.mjs` so Claude Code prompts distinguish local Starwheel/tooling tasks from Ark project tasks.
- The default target should be this queue repository.
- For Starwheel board/control-plane tickets, explicitly allow the local workspace targets:
  - `/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace/STARWHEEL_BOARD.md`
  - `/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace/scripts/refresh-starwheel-board.mjs`
  - `/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace/tests`
- Only instruct Claude Code to touch `/Users/sirius.chen/Projects/方舟号` when the selected ticket explicitly requires Ark project changes.
- Preserve the safety rules: no push, no deploy, no external sends, no credential work, and no data deletion.
- Add or update tests if an existing test harness covers prompt/safety text; otherwise verify with `./bin/ralph-loop.mjs once --dry-run`.
- Mark this ticket `status: done` only after completion evidence passes.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- Manual verification confirms `./bin/ralph-loop.mjs once --dry-run` includes the local Starwheel board/control-plane targets and no longer treats Ark as the unconditional default target.
- Manual verification confirms the latest audit for ticket `052` used `claude -p <prompt>` and exitCode `0`.
