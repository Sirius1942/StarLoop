# Ark Autobots Loop

星轮第二批任务队列：把方舟号上的任务纳入汽车人分支执行。

## Execution Boundary

- Target repo: `/Users/sirius.chen/Projects/方舟号`
- Required branch: `汽车人`
- Each run handles exactly one ticket.
- Preserve existing uncommitted work unless the ticket explicitly scopes it.
- Prefer small documentation / decision-support changes.
- Validate with targeted `git diff --check` and local inspection.

## Completion Rule

A ticket is only considered complete when all conditions are met:

- It was executed through `./bin/ralph-loop.mjs once`, which invokes `claude -p <prompt>`.
- `logs/ralph-loop.audit.jsonl` contains matching `claude-start` and `claude-finish` records for the selected ticket.
- The latest `claude-finish.exitCode` is `0`.
- The ticket status changed from `open` to `done` in the same bounded iteration.
- `npm test` passes for this queue repository.
- Target Ark changes include local verification notes such as `git diff --check` and direct diff inspection.

Manual edits may prepare the queue, but they do not complete a ticket.
