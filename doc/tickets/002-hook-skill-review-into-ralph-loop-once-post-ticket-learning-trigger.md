---
id: 002
status: done
priority: 20
---

# Hook skill-review into ralph-loop once — post-ticket learning trigger

## Requirements

在 ralph-loop.mjs 的 runClaude() 执行完成后（ticket 变为 done 之后），自动调用 bin/skill-review.mjs：
1. 在 runClaude() 成功完成（exit code 0）后，追加审计事件 skill-review-start，然后 spawnSync 调用 node bin/skill-review.mjs --ticket-id=<ticketId>
2. skill-review 完成后追加审计事件 skill-review-finish（含 exitCode）
3. skill-review 失败不影响主流程（不抛出错误，只写日志）
4. 在 tests/skill-review-hook.test.js 中添加测试：mock claude 返回 exit 0，验证审计日志包含 skill-review-start 事件
5. npm test 全部通过
依赖：001-add-skills-directory

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in this queue repository.
