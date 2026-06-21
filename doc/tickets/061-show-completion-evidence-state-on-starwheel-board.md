---
id: 061
status: done
priority: 9
---

# Show Completion Evidence State On Starwheel Board

## Requirements

Surface completion evidenceState in STARWHEEL_BOARD.md so readers can distinguish audited pass from historical no-audit without running batch-status JSON. Requirements: update the board refresh path or audit summary formatting so recent-output evidence lines include state=<evidenceState> when available; preserve existing verdict/exit/evidence format; add or update tests proving audited-pass and historical-no-audit states render in board/evidence summaries; do not modify /Users/sirius.chen/Projects/方舟号; mark done only after npm test passes and audit evidence exists.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
