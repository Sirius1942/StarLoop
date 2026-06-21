---
id: 004
status: done
priority: 10
---

# Build P002 G2 Interview List

围绕 P002 海外商业化付款验证 G2，生成一份可执行的访谈对象与问题清单。

## Requirements

- Work in `/Users/sirius.chen/Projects/方舟号` on branch `汽车人`.
- Use existing P002/P004 local materials only; do not invent external facts.
- Prefer adding one small decision-support file under `projects/P002_商业模式与战略/文档/海外商业化/`.
- Output should define: target persona, 5 interview targets profile criteria, 6-10 interview questions, pass/fail signal for G2.
- Preserve existing uncommitted work outside the touched file.
- Run targeted diff inspection and `git diff --check`.
- Mark this ticket `status: done` only after Claude Code execution and validation.

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in `ark-autobots-loop`.
- The Ark repo diff is inspected and `git diff --check` passes for touched files.
