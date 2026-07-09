---
id: 003
status: done
priority: 10
---

# Add skill curator — periodic skill lifecycle management (Hermes curator port)

## Requirements

参考 hermes-agent-main/agent/curator.py，在 StarLoop 中添加 skill 生命周期管理：
1. 新建 bin/skill-curator.mjs：扫描 skills/ 目录，对 stale（30天未引用）的 skill 移动到 skills/.archive/，不删除
2. skill 使用时间从 SKILL.md frontmatter 的 last_used_at 读取（skill-review.mjs 每次生成/更新时写入）
3. bin/skill-curator.mjs 支持 --dry-run（列出会被 archive 的 skill，不实际移动）
4. 在 tests/skill-curator.test.js 中添加测试：--dry-run 不移动文件；stale skill 被正确识别
5. npm test 全部通过
依赖：001（需要 skills/ 目录存在）

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in this queue repository.
