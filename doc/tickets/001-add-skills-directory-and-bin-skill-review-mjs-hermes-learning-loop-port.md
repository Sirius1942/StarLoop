---
id: 001
status: done
priority: 30
---

# Add skills/ directory and bin/skill-review.mjs — Hermes learning loop port

## Requirements

参考 hermes-agent-main 的 background_review.py 和 skills_tool.py，在 StarLoop 中实现学习闭环基础设施：
1. 创建 skills/ 目录（与 doc/ 同级）及 README.md 说明规范
2. 新建 bin/skill-review.mjs：读取最近一次审计日志条目 + ticket 内容，用 claude -p 判断是否应提取 skill，如果是则写入 skills/<slug>/SKILL.md（agentskills.io 格式：YAML frontmatter name/description/version + 正文）
3. SKILL.md frontmatter 字段：name（≤64字符）、description（≤1024字符）、version、created_from（ticket id）、created_at
4. bin/skill-review.mjs 支持 --dry-run 标志（打印 prompt 不执行）、--ticket-id=<id> 参数（指定关联 ticket）
5. 在 tests/skill-review.test.js 中添加测试：--dry-run 能运行且不写文件；skills/ 目录结构校验
6. npm test 全部通过

## Completion Evidence

This ticket is complete only if:

- It is executed via `./bin/ralph-loop.mjs once` using Claude Code (`claude -p <prompt>`).
- `logs/ralph-loop.audit.jsonl` has matching `claude-start` and `claude-finish` entries for this ticket.
- `claude-finish.exitCode` is `0`.
- `npm test` passes in this queue repository.
