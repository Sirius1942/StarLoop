# StarLoop 测试清单

总计：892 个测试用例，883 通过，9 跳过（外部依赖），0 失败

> **说明**：下方模块索引和详细用例表生成于 2026-06-22（696 个用例快照），此后新增的测试文件
> （`tests/trace-id.test.js`、`tests/ticket-approval-gate.test.js`、`tests/starwatch-reporter.test.js`
> 等，参见 `doc/design-traceability-and-control-center.md` Phase 1/2 实现落地记录）尚未逐条录入下表，
> 但已计入本文顶部及末尾统计摘要的总数。

---

## 模块索引

| # | 模块 | 对应源文件 | 测试数 |
|---|------|-----------|--------|
| 1 | audit-summary | bin/audit-summary.mjs | 6 |
| 2 | assignee-lock / ralph-loop 锁机制 | bin/ralph-loop.mjs | 17 |
| 3 | starloop queue 基础队列验证 | bin/ralph-loop.mjs | 6 |
| 4 | ralph-loop status --json 精简输出 | bin/ralph-loop.mjs | 10 |
| 5 | ralph-loop next-ticket --json | bin/ralph-loop.mjs | 11 |
| 6 | check-completion 完成度检查 | bin/check-completion.mjs | 22 |
| 7 | ticket-generator 任务票生成 | bin/ticket-generator.mjs | 19 |
| 8 | file-indexer 文件索引 | bin/file-indexer.mjs | 18 |
| 9 | md-quality Markdown 质量 | bin/md-quality.mjs | 14 |
| 10 | starwheel-scanner 项目扫描 | bin/starwheel-scanner.mjs | 15 |
| 11 | starwheel-recommend 项目推荐 | bin/starwheel-recommend.mjs | 23 |
| 12 | audit-board-summary 审计看板 | bin/audit-board-summary.mjs | ~18 |
| 13 | batch-status 批量队列状态 | bin/batch-status.mjs | ~22 |
| 14 | multi-queue-status 多队列状态 | bin/multi-queue-status.mjs | ~16 |
| 15 | starwheel-run-mode 运行模式决策 | bin/starwheel-run-mode.mjs | ~12 |
| 16 | starwheel-planning-* 规划工具集 | bin/starwheel-planning-*.mjs | ~60 |
| 17 | starwheel-queue-draft 队列草稿 | bin/starwheel-queue-draft.mjs | ~30 |
| 18 | ralph-loop status JSON contract | bin/ralph-loop.mjs | ~20 |
| 19 | ai-agent-github AI 代理工作流 | bin/ai-agent-github.mjs | ~40 |
| 20 | 其他（blueprint/analysis等） | 多个 | ~80 |

---

## 1. audit-summary (`bin/audit-summary.mjs`)

> 读取并汇总 JSONL 审计日志文件，支持按事件类型过滤、按条数截取。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | audit-summary CLI | audit-summary.mjs exists and is readable | 确认 CLI 文件存在 | 检查 bin/audit-summary.mjs 路径 | existsSync 返回 true | ✅ |
| 2 | audit-summary CLI | readAuditLog returns empty array for missing file | 缺失文件时返回空数组 | 调用 readAuditLog 传不存在路径 | 结果为 [] | ✅ |
| 3 | audit-summary CLI | readAuditLog parses JSONL entries | 正确解析 JSONL 日志 | 写入 2 条 JSON 行并读取 | 返回 2 条，event/exitCode 正确 | ✅ |
| 4 | audit-summary CLI | summariseEntries projects only the expected fields | 汇总只保留预期字段 | 传入含多余字段的对象 | 输出键为 [at,event,exitCode,selectedTicket,ticketId] | ✅ |
| 5 | audit-summary CLI | CLI --last=1 prints exactly one line to stdout | --last=1 只输出一行 | 运行 CLI --last=1 | stdout 仅 1 行 | ✅ |
| 6 | audit-summary CLI | CLI --event=claude-finish shows only claude-finish lines | --event 只显示指定事件 | 运行 CLI --event=claude-finish | 所有行含 claude-finish | ✅ |

---

## 2. assignee-lock (`bin/ralph-loop.mjs`)

> 实现任务锁机制：lockOwner/lockedAt 字段控制访问，锁超过 1 小时自动失效。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | next-ticket: no lock fields | status --json exposes lockOwner as null for legacy ticket | 旧票无锁字段时 lockOwner 为 null | 用临时目录运行 status | 每条票含 lockOwner/lockedAt/lockStale | ✅ |
| 2 | isAccessible: no lock | no assignee can see unlocked ticket | 无 assignee 可看无锁票 | isAccessible(t, null) 无锁票 | 返回 true | ✅ |
| 3 | isAccessible: no lock | any assignee can see unlocked ticket | 任意 assignee 可看无锁票 | isAccessible(t, "alice") | 返回 true | ✅ |
| 4 | isAccessible: fresh lock | matching owner can access locked ticket | 锁主可访问自己锁的票 | alice 锁，alice 访问 | 返回 true | ✅ |
| 5 | isAccessible: fresh lock | non-matching owner cannot access locked ticket | 非锁主无法访问 | alice 锁，bob 访问 | 返回 false | ✅ |
| 6 | isAccessible: fresh lock | caller with no assignee cannot access locked ticket | 无 assignee 无法访问锁定票 | alice 锁，null 访问 | 返回 false | ✅ |
| 7 | isAccessible: stale lock | stale lock is accessible to any caller | 过期锁任何人可访问 | 锁定 2h 前，bob/null/alice 各访问 | 均返回 true | ✅ |
| 8 | isAccessible: stale lock | isLockStale returns false for fresh timestamp | 新时间戳不算过期 | 传入当前时间 | 返回 false | ✅ |
| 9 | isAccessible: stale lock | isLockStale returns true for 2h-old timestamp | 2h 前时间戳已过期 | 传入 2h 前 ISO 时间 | 返回 true | ✅ |
| 10 | isAccessible: stale lock | isLockStale returns false for null | null 不算过期 | 传入 null | 返回 false | ✅ |
| 11 | isAccessible: stale lock | isLockStale returns false for invalid date string | 非法日期不算过期 | 传入 "not-a-date" | 返回 false | ✅ |
| 12 | priority ordering with locks | highest-priority accessible ticket is returned first | 优先级排序遵循锁规则 | 两票：001(alice 锁 p10) 002(无锁 p5) | bob->002, alice->001, null->002 | ✅ |
| 13 | status JSON fields | status --json includes assignee field (null when not set) | status 输出含 assignee 字段 | 运行 status 命令 | assignee 存在且默认 null | ✅ |
| 14 | status JSON fields | --assignee flag surfaces in status JSON | --assignee 参数反映在输出 | 运行 status --assignee=alice | parsed.assignee === "alice" | ✅ |
| 15 | status JSON fields | RALPH_ASSIGNEE env var surfaces in status JSON | 环境变量 RALPH_ASSIGNEE 生效 | env RALPH_ASSIGNEE=bob | parsed.assignee === "bob" | ✅ |
| 16 | status JSON fields | --assignee overrides RALPH_ASSIGNEE | CLI 参数优先于环境变量 | --assignee=carol 且 env=bob | parsed.assignee === "carol" | ✅ |
| 17 | dry-run audit record with assignee | dry-run with --assignee writes assignee field to audit log | --assignee dry-run 不崩溃 | 运行 once --dry-run --assignee=tester | 退出码 0 | ✅ |

---

## 3. starloop queue (`bin/ralph-loop.mjs`)

> 验证任务队列基础：执行脚本存在、票格式合法、dry-run 行为及 prompt 安全规则。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | starloop queue | has executable loop runner | 主入口脚本存在 | 检查 bin/ralph-loop.mjs | existsSync | ✅ |
| 2 | starloop queue | has tickets that are either open or done | 票格式合法 | 读取 doc/tickets/ 下所有 .md | 每文件含 status: open 或 done | ✅ |
| 3 | starloop queue | refresh-starwheel-board.mjs exists | 看板刷新脚本存在 | 检查外部脚本路径 | existsSync | ⏭️ 跳过 |
| 4 | starloop queue | refresh-starwheel-board.mjs --dry-run includes starloop | 看板 dry-run 包含 starloop | 运行 --dry-run | 含 "starloop" 和 "星轮任务看板" | ⏭️ 跳过 |
| 5 | starloop queue | ralph-loop.mjs --dry-run audit record includes ticketId field | dry-run 写审计含 ticketId | 运行 once --dry-run，读最后 JSONL 行 | 含 ticketId 字段 | ✅ |
| 6 | starloop queue | ralph-loop.mjs --dry-run prompt has correct structure and safety rules | prompt 含安全规则且无硬编码路径 | 运行 once --dry-run，检查 stdout | 含安全规则；不含 sirius.chen 等硬编码 | ✅ |

---

## 4. ralph-loop status --json (`bin/ralph-loop.mjs`)

> 验证 status --json 精简输出：字段类型、键集合、单行格式及与全量输出的一致性。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | ralph-loop status --json | exits 0 and emits valid JSON | 正确退出且输出合法 JSON | 运行 status --json | 退出码 0，JSON.parse 不抛出 | ✅ |
| 2 | ralph-loop status --json | has openCount as a number | openCount 为数字 | 解析输出 | typeof openCount === "number" | ✅ |
| 3 | ralph-loop status --json | has doneCount as a number | doneCount 为数字 | 解析输出 | typeof doneCount === "number" | ✅ |
| 4 | ralph-loop status --json | has nextTicket as string or null | nextTicket 为字符串或 null | 解析输出 | string 或 null | ✅ |
| 5 | ralph-loop status --json | has lastAuditEntry as object or null | lastAuditEntry 为对象或 null | 解析输出 | object（非数组）或 null | ✅ |
| 6 | ralph-loop status --json | has exactly the five required fields | 恰好 5 个字段 | Object.keys().sort() | [doneCount,hasActiveLock,lastAuditEntry,nextTicket,openCount] | ✅ |
| 7 | ralph-loop status --json | has hasActiveLock as a boolean | hasActiveLock 为布尔值 | 解析输出 | typeof === "boolean" | ✅ |
| 8 | ralph-loop status --json | does not include tickets array or rootDir | 不含冗余字段 | 检查键 | !hasOwn(tickets) && !hasOwn(rootDir) | ✅ |
| 9 | ralph-loop status --json | is emitted as a single line of JSON | 单行 JSON 输出 | stdout.trim().split("\n") | lines.length === 1 | ✅ |
| 10 | ralph-loop status --json | openCount + doneCount <= total tickets | 计数一致性 | 与全量 status 对比 | openCount/doneCount 与 counts.open/done 匹配 | ✅ |

---

## 5. ralph-loop next-ticket --json (`bin/ralph-loop.mjs`)

> 验证 next-ticket --json 输出的字段类型、键完整性和前向兼容性。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | ralph-loop next-ticket --json | exits 0 and emits valid JSON | 正确退出且输出合法 JSON | 运行 next-ticket --json | 退出码 0，JSON.parse 成功 | ✅ |
| 2 | ralph-loop next-ticket --json | has found as a boolean | found 为布尔值 | 解析输出 | typeof found === "boolean" | ✅ |
| 3 | ralph-loop next-ticket --json | has path as string or null | path 为字符串或 null | 解析输出 | string 或 null | ✅ |
| 4 | ralph-loop next-ticket --json | has id as string or null | id 为字符串或 null | 解析输出 | string 或 null | ✅ |
| 5 | ralph-loop next-ticket --json | has priority as number or null | priority 为数字或 null | 解析输出 | number 或 null | ✅ |
| 6 | ralph-loop next-ticket --json | has title as string or null | title 为字符串或 null | 解析输出 | string 或 null | ✅ |
| 7 | ralph-loop next-ticket --json | has hasActiveLock as a boolean | hasActiveLock 为布尔值 | 解析输出 | typeof === "boolean" | ✅ |
| 8 | ralph-loop next-ticket --json | has exactly the six required fields | 恰好 6 个字段 | Object.keys().sort() | [found,hasActiveLock,id,path,priority,title] | ✅ |
| 9 | ralph-loop next-ticket --json | is emitted as a single line of JSON | 单行输出 | split("\n") | lines.length === 1 | ✅ |
| 10 | ralph-loop next-ticket --json | found=true implies path and id are non-null strings | found=true 时 path/id 非 null | 条件判断 | 均为 string | ✅ |
| 11 | ralph-loop next-ticket --json | found=false implies path and id are null | found=false 时 path/id 为 null | 条件判断 | 均为 null | ✅ |
| 12 | ralph-loop next-ticket --json | without --json flag still prints plain path string | 无 --json 时向后兼容 | 运行 next-ticket 无参数 | 不以 { 开头，含 doc/tickets/ | ✅ |

---

## 6. check-completion (`bin/check-completion.mjs`)

> 校验任务票执行完成度：resolveTicketId、findTicketPath、readAuditEntries、checkCompletion 及 evidenceState 分类。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | check-completion CLI | resolveTicketId handles plain id | 纯数字 id 规范化处理 | resolveTicketId("009") 和 "1" | 返回 "9" 和 "1" | ✅ |
| 2 | check-completion CLI | resolveTicketId handles path-like strings | 路径格式 id 提取 | 传入 doc/tickets/009-xxx.md 路径 | 返回 "009" | ✅ |
| 3 | check-completion CLI | resolveTicketId returns null for empty input | 空输入返回 null | 传入 "" 和 null | 返回 null | ✅ |
| 4 | check-completion CLI | findTicketPath finds ticket 009 by id "9" | 按 id 找到票文件路径 | findTicketPath("9", FIXTURES_DIR) | 返回含 "009" 的 .md 路径 | ✅ |
| 5 | check-completion CLI | findTicketPath returns null for nonexistent ticket | 不存在的票返回 null | findTicketPath("999") | 返回 null | ✅ |
| 6 | check-completion CLI | readAuditEntries returns empty array for missing file | 缺失日志返回空数组 | 传入不存在路径 | 返回 [] | ✅ |
| 7 | check-completion CLI | readAuditEntries skips malformed lines | 跳过非法 JSON 行 | 写入含非法行的 JSONL | 返回 2 条（跳过 1 条） | ✅ |
| 8 | check-completion CLI | checkCompletion returns pass when ticket is done and audit matches | 票完成且审计匹配时 pass | 构造 start+finishPass，调用 checkCompletion | pass=true，包含所有检查项 | ✅ |
| 9 | check-completion CLI | checkCompletion fails when claude-finish is missing | 缺 claude-finish 时失败 | 只有 start 无 finish | pass=false，audit-claude-finish=false | ✅ |
| 10 | check-completion CLI | checkCompletion fails when exitCode !== 0 | 非零退出码时失败 | finish.exitCode=1 | pass=false，finish-exit-code-0=false | ✅ |
| 11 | check-completion CLI | checkCompletion fails for unknown ticket id | 未知票 id 时失败 | id="999" | pass=false，ticket-exists=false | ✅ |
| 12 | check-completion CLI | CLI exits 2 with no arguments | 无参数时退出码 2 | 运行 CLI 无参数 | status=2 | ✅ |
| 13 | check-completion CLI | CLI exits 1 and prints FAIL when audit has no matching entries | 审计无匹配记录时 FAIL | --audit 指向无 009 记录的日志 | stdout 含 ticket 9 和 audit-claude-start | ✅ |
| 14 | check-completion CLI | CLI --json outputs JSON with ticketId, pass, checks, auditLog on PASS | --json 输出含必要字段 | 运行 --json 009（审计 pass） | 含 ticketId/pass/checks 数组/auditLog | ✅ |
| 15 | check-completion CLI | CLI --json outputs JSON with pass=false on audit mismatch | 审计不匹配时 pass=false | --json 无匹配审计 | exit 1，parsed.pass=false | ✅ |
| 16 | check-completion CLI | CLI respects RALPH_AUDIT_LOG env override for human output | RALPH_AUDIT_LOG 环境变量生效 | 设置 env 指向临时日志 | stdout 含 ticket 9 和 audit-claude-start | ✅ |
| 17 | check-completion CLI | check-completion.mjs exists and is readable | CLI 文件存在 | existsSync 检查 | 返回 true | ✅ |
| 18 | evidenceState classification | deriveEvidenceState returns audited-pass for done ticket with passing audit | exitCode=0 时返回 audited-pass | deriveEvidenceState(true, true, {exitCode:0}) | 返回 "audited-pass" | ✅ |
| 19 | evidenceState classification | deriveEvidenceState returns historical-no-audit for done ticket with no audit entries | 无审计记录返回 historical-no-audit | deriveEvidenceState(true, false, undefined) | 返回 "historical-no-audit" | ✅ |
| 20 | evidenceState classification | deriveEvidenceState returns audited-fail for done ticket with nonzero exitCode | 非零退出码返回 audited-fail | deriveEvidenceState(true, true, {exitCode:1}) | 返回 "audited-fail" | ✅ |
| 21 | evidenceState classification | checkCompletion evidenceState=audited-pass when ticket done and audit matches | checkCompletion 返回 evidenceState 字段 | 构造 pass 场景调用 | evidenceState 为字符串 | ✅ |
| 22 | evidenceState classification | checkCompletion evidenceState=historical-no-audit for done ticket with no matching audit | done 票无审计记录 | 空审计日志 | pass=false，evidenceState="historical-no-audit" | ✅ |
| 23 | evidenceState classification | checkCompletion evidenceState=audited-fail for done ticket with nonzero exitCode | done 票 exitCode 非零 | exitCode=1 的 finish 记录 | pass=false，evidenceState="audited-fail" | ✅ |

---

## 7. ticket-generator (`bin/ticket-generator.mjs`)

> 生成任务票文件：ID 递增、slug 化、front-matter 构建及 CLI 写入/dry-run 操作。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | ticket-generator | nextTicketId returns 001 for an empty tickets dir | 空目录返回 001 | makeTicketsDir 空目录 | 返回 "001" | ✅ |
| 2 | ticket-generator | nextTicketId returns 001 for a non-existent dir | 不存在目录返回 001 | 传入不存在路径 | 返回 "001" | ✅ |
| 3 | ticket-generator | nextTicketId returns max+1 padded to 3 digits | 返回 max+1 补零 | 目录含 001/002/005 | 返回 "006" | ✅ |
| 4 | ticket-generator | nextTicketId pads single-digit ids to 3 digits | 补零到 3 位 | 目录含 003 | 返回 "004" | ✅ |
| 5 | ticket-generator | nextTicketId handles non-numeric md files gracefully | 忽略无数字前缀文件 | 含 README.md | 只计算 001-a.md，返回 "002" | ✅ |
| 6 | ticket-generator | slugify lowercases and replaces spaces with dashes | 小写并空格转横线 | slugify("Hello World") | 返回 "hello-world" | ✅ |
| 7 | ticket-generator | slugify collapses multiple separators | 合并连续分隔符 | slugify("Add  Ticket  Generator") | 返回 "add-ticket-generator" | ✅ |
| 8 | ticket-generator | slugify strips leading/trailing dashes | 去除首尾横线 | slugify("  leading and trailing  ") | 返回 "leading-and-trailing" | ✅ |
| 9 | ticket-generator | slugify handles special characters | 处理特殊字符 | slugify("Fix: auth/login bug (v2)") | 返回 "fix-auth-login-bug-v2" | ✅ |
| 10 | ticket-generator | buildFilename combines id and slug | 合并 id 与 slug | buildFilename("012", "My Feature") | 返回 "012-my-feature.md" | ✅ |
| 11 | ticket-generator | buildFilename zero-padded id is preserved | 保留补零 id | buildFilename("001", "First") | 返回 "001-first.md" | ✅ |
| 12 | ticket-generator | buildTicketContent includes correct front-matter | front-matter 包含必要字段 | buildTicketContent("012", "Test", 7) | 含 id:012, status:open, priority:7 | ✅ |
| 13 | ticket-generator | buildTicketContent includes the title as H1 | 标题作为 H1 | buildTicketContent("012", "My New Feature", 5) | 含 "# My New Feature" | ✅ |
| 14 | ticket-generator | buildTicketContent includes standard completion evidence | 包含标准完成证据描述 | buildTicketContent("012", "Ticket", 5) | 含 claude-start, claude-finish, exitCode, npm test, ralph-loop.mjs once | ✅ |
| 15 | ticket-generator | buildTicketContent uses custom requirements text when provided | 自定义 requirements 文本生效 | 传入 requirements 参数 | 含自定义文本，不含占位符 | ✅ |
| 16 | ticket-generator | buildTicketContent preserves default placeholder when requirements omitted | 省略时保留默认占位符 | 不传 requirements | 含默认占位符 | ✅ |
| 17 | ticket-generator | CLI exits 2 with no arguments | 无参数退出码 2 | 运行 CLI 无参数 | status=2 | ✅ |
| 18 | ticket-generator | CLI --dry-run prints target path and content without writing | dry-run 显示内容不写文件 | --dry-run --title=xxx | 含 target:，不写文件 | ✅ |
| 19 | ticket-generator | CLI writes a new ticket file | 写入新票文件 | --title=New Ticket --priority=8 | 生成 003-new-ticket.md | ✅ |
| 20 | ticket-generator | CLI --dry-run with --requirements includes custom text | --requirements 在 dry-run 中生效 | --requirements="Demo body" --dry-run | stdout 含 "Demo body" | ✅ |
| 21 | ticket-generator | ticket-generator.mjs exists | CLI 文件存在 | existsSync 检查 | 返回 true | ✅ |

---

## 8. file-indexer (`bin/file-indexer.mjs`)

> 递归索引目录文件，输出路径/扩展名/大小/修改时间/分类，支持过滤和深度限制。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | file-indexer indexDirectory | returns empty array for nonexistent directory | 不存在目录返回空数组 | 传入不存在路径 | 结果为 [] | ✅ |
| 2 | file-indexer indexDirectory | returns empty array for empty directory | 空目录返回空数组 | mkdirSync 空目录 | 结果为 [] | ✅ |
| 3 | file-indexer indexDirectory | indexes a flat directory of files | 平铺目录索引正确 | 写入 .md/.json/.js 各一个 | 返回 3 条，ext 正确 | ✅ |
| 4 | file-indexer indexDirectory | each record has required fields | 每条记录含必要字段 | 写入单文件并索引 | 含 path/ext/size/mtime/category，mtime 可解析 | ✅ |
| 5 | file-indexer indexDirectory | assigns correct categories | 文件分类正确 | 写入 .md/.json/.png/.js/.xyz | catMap 对应 doc/config/asset/code/other | ✅ |
| 6 | file-indexer indexDirectory | recurses into subdirectories | 递归子目录 | 顶层+子目录各一文件 | 返回 2 条 | ✅ |
| 7 | file-indexer indexDirectory | filters by allowedExts | allowedExts 过滤生效 | 3 文件，allowedExts=[".md"] | 返回 1 条 | ✅ |
| 8 | file-indexer indexDirectory | respects maxDepth=0 (top-level only) | maxDepth=0 不递归 | 顶层+子目录各一文件，maxDepth=0 | 返回 1 条（仅顶层） | ✅ |
| 9 | file-indexer indexDirectory | size field reflects file byte length | size 等于文件字节数 | 写入已知内容 | rec.size === Buffer.byteLength(content) | ✅ |
| 10 | file-indexer summarise | returns zeros for empty array | 空数组汇总为 0 | summarise([]) | totalFiles=0, totalBytes=0, byCategory={} | ✅ |
| 11 | file-indexer summarise | counts files and bytes correctly | 正确统计文件数和字节数 | 传入 3 条记录 | totalFiles=3, totalBytes=350, byCategory 正确 | ✅ |
| 12 | file-indexer CLI | file-indexer.mjs exists and is readable | CLI 文件存在 | existsSync 检查 | 返回 true | ✅ |
| 13 | file-indexer CLI | exits 0 and prints summary for a valid directory | 有效目录退出 0 | 运行 CLI --dir=xxx | 含 "total files" | ✅ |
| 14 | file-indexer CLI | exits 1 for nonexistent directory | 不存在目录退出 1 | --dir=/tmp/__no_such__ | status=1 | ✅ |
| 15 | file-indexer CLI | --json emits valid JSON array | --json 输出合法 JSON 数组 | --dir=xxx --json | JSON.parse 成功，返回数组 | ✅ |
| 16 | file-indexer CLI | --ext filter limits output | --ext 过滤扩展名 | --ext=.md，目录含 .md 和 .js | 返回 1 条 | ✅ |
| 17 | file-indexer CLI | cron summary includes timestamp and root path | 摘要含时间戳和路径 | 运行 CLI | 含 [file-indexer]、root、by category | ✅ |

---

## 9. md-quality (`bin/md-quality.mjs`)

> 检测 Markdown 文件质量：缺少 H1、空 H1、缺少末尾换行、超长行、跨文件重复 H1 标题。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | md-quality checkFile | reports no issues for a clean file | 规范文件无问题 | 写入规范 .md，调用 checkFile | issues=[] | ✅ |
| 2 | md-quality checkFile | detects missing trailing newline | 检测缺失末尾换行 | 文件末尾无 \n | issues 含 "missing trailing newline" | ✅ |
| 3 | md-quality checkFile | detects missing H1 | 检测缺少 H1 | 文件无 # 标题 | issues 含 "no H1 heading" | ✅ |
| 4 | md-quality checkFile | detects empty H1 | 检测空 H1 | 文件含 "#  "（空标题） | issues 含 "empty H1" | ✅ |
| 5 | md-quality checkFile | detects line exceeding custom limit | 检测超长行 | 201 字符行，限 200 | issues 含 "exceeds 200" | ✅ |
| 6 | md-quality checkFile | does not flag line at exactly the limit | 精确限制不报错 | 200 字符行，限 200 | 无 "exceeds" 问题 | ✅ |
| 7 | md-quality checkFile | reports unreadable path | 不可读路径报错 | 传入不存在的路径 | issues 含 "unreadable:" | ✅ |
| 8 | md-quality checkDirectory | returns error for missing directory | 目录不存在报错 | 传入不存在目录 | 返回 error 含 "directory not found" | ✅ |
| 9 | md-quality checkDirectory | returns empty results for directory with no .md files | 无 .md 文件返回空结果 | 空目录 | results=[], duplicates=[] | ✅ |
| 10 | md-quality checkDirectory | detects duplicate H1 titles across files | 检测跨文件重复 H1 | 两文件含相同 H1 | duplicates.length > 0，含重复标题 | ✅ |
| 11 | md-quality checkDirectory | clean fixture directory passes with no issues | 规范目录无问题 | 两个独立 H1 文件 | allIssues=[] | ✅ |
| 12 | md-quality CLI | md-quality.mjs exists and is readable | CLI 文件存在 | existsSync 检查 | 返回 true | ✅ |
| 13 | md-quality CLI | exits 0 on a clean directory | 规范目录退出 0 | 运行 CLI --dir=cleanDir | status=0，含 "Result: PASS" | ✅ |
| 14 | md-quality CLI | exits 1 when issues are found | 有问题时退出 1 | 运行 CLI --dir=failDir | status=1，含 "Result: FAIL" | ✅ |
| 15 | md-quality CLI | reports issue count in summary line | 摘要行含问题数 | 运行 CLI | 含 "issue(s) found" | ✅ |

---

## 10. starwheel-scanner (`bin/starwheel-scanner.mjs`)

> 扫描目录下的项目，根据 README/CLAUDE.md/package.json/测试目录等指标打分并分类（good/caution/avoid）。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | starwheel-scanner scanProject | returns correct shape fields | 结果含正确的字段结构 | 创建临时目录，调用 scanProject | 含 project/dir/score/category/signals/warnings/fileCount | ✅ |
| 2 | starwheel-scanner scanProject | empty directory gets avoid category | 空目录归为 avoid | 创建空目录 | category="avoid"，warnings 含 "empty" | ✅ |
| 3 | starwheel-scanner scanProject | project with README, package.json, test dir, and CLAUDE.md scores high | 全配置项目高分 | 写入 README/CLAUDE.md/package.json/tests/ | score>=7，category="good"，signals 覆盖各指标 | ✅ |
| 4 | starwheel-scanner scanProject | project with no readme, no manifest, not a git repo scores low | 缺少配置低分 | 只有 notes.txt | score<7，warnings 含 no README 和 not a git repository | ✅ |
| 5 | starwheel-scanner scanProject | doc-like project name triggers documentation warning | doc 类名称触发文档警告 | 目录名 docs-only | warnings 含 "documentation" | ✅ |
| 6 | starwheel-scanner scanProject | demo-like project name triggers tooling/demo warning | demo 类名称触发工具警告 | 目录名 my-demo-project | warnings 含 "tooling/demo" | ✅ |
| 7 | starwheel-scanner scanProject | fileCount reflects actual files under the directory | fileCount 准确 | 写入 5 个文件 | fileCount=5 | ✅ |
| 8 | starwheel-scanner scanProject | results are sorted: good before caution before avoid | 排序：good > caution > avoid | 两个子目录：good 和 avoid | goodIdx < avoidIdx | ✅ |
| 9 | starwheel-scanner CLI | starwheel-scanner.mjs exists | CLI 文件存在 | existsSync | 返回 true | ✅ |
| 10 | starwheel-scanner CLI | exits 0 and prints summary for a valid root | 有效 root 退出 0 | 运行 CLI --root=xxx | status=0，含 [starwheel-scanner] 和 projects: | ✅ |
| 11 | starwheel-scanner CLI | exits 1 for a nonexistent root | 不存在 root 退出 1 | --root=/tmp/__no_such__ | status=1 | ✅ |
| 12 | starwheel-scanner CLI | --json emits valid JSON object with expected top-level keys | --json 输出含顶层键 | --root=xxx --json | 含 scannedAt/root/projects，projects 为数组 | ✅ |
| 13 | starwheel-scanner CLI | JSON output categories are only good/caution/avoid | 分类值合法 | --json 扫描结果 | 每个 project.category 属于三者之一 | ✅ |
| 14 | starwheel-scanner CLI | --output writes a JSON file and prints a confirmation line to stdout | --output 写文件并输出确认 | --output=report.json | 文件存在，含 projects 数组 | ✅ |
| 15 | starwheel-scanner CLI | JSON output has summary counts and groups with grouped order preserved | JSON 输出含 summary 和 groups | --json 扫描 | summary.total=projects.length，groups 分组正确且按分数降序 | ✅ |
| 16 | starwheel-scanner CLI | --output file also contains summary and groups | --output 文件也含 summary/groups | --output=xxx | 文件 JSON 含 summary/groups/projects | ✅ |
| 17 | starwheel-scanner CLI | --output --json writes file AND prints JSON to stdout | --output --json 同时写文件和输出 | --output=xxx --json | 文件存在，stdout 也是合法 JSON | ✅ |

---

## 11. starwheel-recommend (`bin/starwheel-recommend.mjs`)

> 基于扫描报告生成项目推荐列表，按 good>caution>avoid 排名，排除 P002 等指定项目，生成建议任务票。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | suggestTicket | suggests README when none exists | 无 README 时建议创建 | warnings=[no README] | ticket 含 readme | ✅ |
| 2 | suggestTicket | suggests manifest when none exists (and has README) | 有 README 无 manifest 时建议 | warnings=[no package manifest] | ticket 含 manifest/package | ✅ |
| 3 | suggestTicket | suggests CLAUDE.md when missing but other signals are good | 好项目缺 CLAUDE.md 时建议 | signals 齐全，无 CLAUDE.md | ticket 含 claude | ✅ |
| 4 | suggestTicket | suggests test suite when missing but repo is healthy | 健康项目缺测试时建议 | 有 README/CLAUDE.md/package，无 tests | ticket 含 test | ✅ |
| 5 | suggestTicket | suggests quality audit for fully-equipped projects | 全配置项目建议质量审计 | 所有 signals 齐全 | ticket 含 audit/quality/improve | ✅ |
| 6 | suggestTicket | never suggests P002 work | 不建议 P002 工作 | 任意 good 项目 | ticket 不含 P002/deploy/outreach/business | ✅ |
| 7 | buildRationale | good category mentions score and a positive signal | good 类别描述含分数和正面信号 | category=good, score=11 | 含 "11"，含 strong/candidate | ✅ |
| 8 | buildRationale | caution category mentions score and a warning | caution 类别描述含警告 | category=caution, score=5 | 含 "5"，含 attention/usable | ✅ |
| 9 | buildRationale | avoid category communicates not recommended | avoid 类别说明不推荐 | category=avoid | 含 not recommended/avoid | ✅ |
| 10 | buildRecommendations — mixed fixture | returns an array | 返回数组 | buildRecommendations(mixedReport) | 结果为数组 | ✅ |
| 11 | buildRecommendations — mixed fixture | each recommendation has required fields | 每条推荐含必要字段 | 遍历结果 | 含 rank/project/category/score/rationale/suggestedTicket | ✅ |
| 12 | buildRecommendations — mixed fixture | ranking is sorted: good before caution before avoid | 排序正确 | 检查 ORDER | ORDER[i-1] <= ORDER[i] | ✅ |
| 13 | buildRecommendations — mixed fixture | ranks are sequential starting at 1 | rank 从 1 起连续 | 遍历 ranks | r.rank === i+1 | ✅ |
| 14 | buildRecommendations — mixed fixture | suggested tickets are safe software/tooling suggestions | 建议票安全合法 | 遍历 suggestedTicket | 不含 deploy/outreach/business/launch/P002 | ✅ |
| 15 | buildRecommendations — mixed fixture | throws on invalid report input | 非法输入抛错 | 传 null/{}/ {projects:nope} | 抛出 /invalid/i | ✅ |
| 16 | buildRecommendations — P002 exclusion fixture | P002 project is excluded from recommendations | P002 被排除 | STARLOOP_EXCLUDE_PATTERN=^P002$ | 结果不含 P002 | ✅ |
| 17 | buildRecommendations — P002 exclusion fixture | non-P002 projects still appear | 非 P002 项目保留 | 同上 | 含 alpha 和 beta | ✅ |
| 18 | starwheel-recommend CLI | exits 0 and prints header for --input text mode | 文本模式退出 0 | --input=fixture | status=0，含 [starwheel-recommend] 和 ranked | ✅ |
| 19 | starwheel-recommend CLI | exits 1 for a nonexistent input file | 不存在文件退出 1 | --input=/tmp/__no_such__ | status=1 | ✅ |
| 20 | starwheel-recommend CLI | --json emits a valid JSON array with required keys | --json 输出合法 JSON 数组 | --input=fixture --json | 数组，含 rank/project/category/score/rationale/suggestedTicket | ✅ |
| 21 | starwheel-recommend CLI | --json output excludes P002 | --json 排除 P002 | STARLOOP_EXCLUDE_PATTERN=^P002$ | 结果不含 P002 | ✅ |
| 22 | starwheel-recommend CLI | text output excludes P002 and mentions exclusion | 文本输出排除 P002 并提及 | 同上 | stdout 不含 P002，含 excluded | ✅ |
| 23 | starwheel-recommend CLI | --json output is ranked with good before caution before avoid | JSON 输出按分类排序 | --json | ORDER 不递减 | ✅ |
| 24 | starwheel-recommend CLI | suggested tickets in text output are safe (no deploy/outreach) | 文本输出建议票安全 | --input=fixture | stdout 不含 deploy/outreach/business launch | ✅ |

---

## 12. audit-board-summary (`bin/audit-board-summary.mjs`)

> 将审计日志对（start/finish）聚合为看板行，含执行状态、exitCode、evidenceState 及 assignee 信息。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | readAuditEntries | returns empty array for missing file | 缺失文件返回空数组 | 传入不存在路径 | [] | ✅ |
| 2 | readAuditEntries | parses valid JSONL entries | 解析合法 JSONL | 写入多条记录 | 返回对应条数 | ✅ |
| 3 | readAuditEntries | silently drops invalid JSON lines | 丢弃非法行 | 含非法行的 JSONL | 返回合法条数 | ✅ |
| 4 | pairAuditEntries | returns empty array for empty input | 空输入返回空数组 | 传入 [] | [] | ✅ |
| 5 | pairAuditEntries | pairs start and finish by selectedTicket | 按 selectedTicket 配对 | start+finish 同票 | 配对正确 | ✅ |
| 6 | pairAuditEntries | includes unpaired starts with null finish | 未配对 start 包含，finish 为 null | 只有 start | finish=null | ✅ |
| 7 | pairAuditEntries | orders pairs newest first | 结果按时间倒序 | 多条记录 | 最新在前 | ✅ |
| 8 | buildBoardRow | gateVerdict is PASS for exitCode 0 | exitCode=0 时 PASS | exitCode=0 | gateVerdict="PASS" | ✅ |
| 9 | buildBoardRow | gateVerdict is FAIL for exitCode 1 | exitCode=1 时 FAIL | exitCode=1 | gateVerdict="FAIL" | ✅ |
| 10 | buildBoardRow | gateVerdict is PENDING when no finish entry | 无 finish 时 PENDING | 只有 start | gateVerdict="PENDING" | ✅ |
| 11 | buildBoardRow | ticketId is extracted from ticketId field | ticketId 正确提取 | 含 ticketId 字段 | row.ticketId 正确 | ✅ |
| 12 | buildBoardRow | row has all required stable keys | 行含必要字段 | buildBoardRow 调用 | 含所有稳定字段 | ✅ |
| 13 | buildBoardRow | exitCode is a stable alias equal to claudeExitCode | exitCode 别名一致 | 检查 row.exitCode | 等于 claudeExitCode | ✅ |
| 14 | buildBoardRow | exitCode is null when no finish entry | 无 finish 时 exitCode 为 null | 无 finish | exitCode=null | ✅ |
| 15 | buildBoardRow | selectedTicket is the path from the finish entry | selectedTicket 来自 finish | finish 含路径 | row.selectedTicket 正确 | ✅ |
| 16 | buildBoardRow | selectedTicket falls back to start when no finish | 无 finish 时回退到 start | 只有 start | selectedTicket 来自 start | ✅ |
| 17 | buildBoardRow | summaryText is a non-empty string | summaryText 非空 | buildBoardRow | typeof === string | ✅ |
| 18 | buildBoardRow | summaryText contains ticket id and verdict | summaryText 含票 id 和裁决 | 检查内容 | 含 ticketId 和 PASS/FAIL/PENDING | ✅ |
| 19 | buildBoardRow | summaryText includes state= field | summaryText 含 state= 字段 | 检查内容 | 含 "state=" | ✅ |
| 20 | buildBoardRow | validationEvidenceKeys contains npmTest when preview mentions npm test | npm test 提及时含 npmTest key | preview 含 npm test | validationEvidenceKeys 含 npmTest | ✅ |
| 21 | buildBoardRow | validationEvidenceKeys contains gitDiffCheck when preview mentions git diff --check | git diff 提及时含 gitDiffCheck | preview 含 git diff --check | 含 gitDiffCheck | ✅ |
| 22 | buildBoardRow | timestamp is the finish at when available | 时间戳来自 finish | 含 finish.at | timestamp = finish.at | ✅ |
| 23 | buildBoardRow | alertFlag is true for a failure entry | 失败时 alertFlag 为 true | exitCode 非 0 | alertFlag=true | ✅ |
| 24 | buildBoardRow | alertFlag is false for a successful entry | 成功时 alertFlag 为 false | exitCode=0 | alertFlag=false | ✅ |
| 25 | buildBoardRow | alertFlag is false when no finish entry (PENDING) | PENDING 时 alertFlag 为 false | 无 finish | alertFlag=false | ✅ |
| 26 | buildBoardRow: evidenceState | evidenceState is audited-pass for exitCode 0 | exitCode=0 对应 audited-pass | exitCode=0 | evidenceState="audited-pass" | ✅ |
| 27 | buildBoardRow: evidenceState | evidenceState is audited-fail for non-zero exitCode | 非零 exitCode 对应 audited-fail | exitCode=1 | evidenceState="audited-fail" | ✅ |
| 28 | buildBoardRow: evidenceState | evidenceState is historical-no-audit when finish is absent | 无 finish 时 historical-no-audit | 无 finish | evidenceState="historical-no-audit" | ✅ |
| 29 | buildBoardRow: assignee identity | assignee is null when not set | 无 assignee 时为 null | 无 assignee 字段 | row.assignee=null | ✅ |
| 30 | buildBoardRow: assignee identity | agentId is null when assignee is absent | 无 assignee 时 agentId 为 null | 无 assignee | row.agentId=null | ✅ |
| 31 | buildBoardRow: assignee identity | assignee is preserved from finish entry | assignee 从 finish 取 | finish 含 assignee | row.assignee 正确 | ✅ |
| 32 | buildBoardRow: assignee identity | agentId is a stable alias equal to assignee | agentId 是 assignee 别名 | 检查值 | agentId === assignee | ✅ |
| 33 | buildBoardRow: assignee identity | assignee falls back to start entry when absent from finish | finish 无 assignee 回退到 start | start 含 assignee，finish 无 | row.assignee 来自 start | ✅ |
| 34 | countChangedFiles | returns 0 for empty string | 空字符串返回 0 | 传 "" | 0 | ✅ |
| 35 | countChangedFiles | counts distinct path-like tokens | 计数路径令牌 | 含多个路径 | 正确计数 | ✅ |
| 36 | countRiskNotes | returns 0 for empty string | 空字符串返回 0 | 传 "" | 0 | ✅ |
| 37 | countRiskNotes | counts mentions of the word risk | 计数 risk 出现次数 | 含 risk 的字符串 | 正确计数 | ✅ |
| 38 | extractEvidenceKeys | returns empty array for empty input | 空输入返回空数组 | 传 "" | [] | ✅ |
| 39 | extractEvidenceKeys | extracts npmTest key | 提取 npmTest | 含 npm test | [npmTest] | ✅ |
| 40 | extractEvidenceKeys | extracts gitDiffCheck key | 提取 gitDiffCheck | 含 git diff --check | [gitDiffCheck] | ✅ |
| 41 | extractEvidenceKeys | deduplicates keys | 去重 | 重复 npm test | 只有一个 npmTest | ✅ |
| 42 | audit-board-summary CLI | cli file exists | CLI 文件存在 | existsSync | true | ✅ |
| 43 | audit-board-summary CLI | exits 0 with no args | 无参数退出 0 | 运行 CLI | status=0 | ✅ |
| 44 | audit-board-summary CLI | human output includes [audit-board-summary] header | 人类输出含标题 | 运行 CLI | 含 [audit-board-summary] | ✅ |
| 45 | audit-board-summary CLI | --json emits valid JSON with rows array | --json 含 rows 数组 | --json | JSON 含 rows | ✅ |
| 46 | audit-board-summary CLI | --last=1 --json returns at most 1 row | --last=1 最多返回 1 行 | --last=1 --json | rows.length <= 1 | ✅ |
| 47 | audit-board-summary CLI | orders rows newest first in --json output | --json 行按时间倒序 | --json | 最新在前 | ✅ |

---

## 13. batch-status (`bin/batch-status.mjs`)

> 批量扫描多个 -loop 队列目录，汇总 open/done 票数、下一张票及完成证据（可选）。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | batch-status parseFrontMatter | parses status and priority | 解析 status 和 priority | 传入含 front-matter 的字符串 | status/priority 正确 | ✅ |
| 2 | batch-status parseFrontMatter | returns empty object for no front-matter | 无 front-matter 返回空对象 | 传入普通字符串 | {} | ✅ |
| 3 | batch-status parseFrontMatter | handles malformed unclosed front-matter | 处理未闭合 front-matter | 传入未闭合 --- | 不抛出，返回对象 | ✅ |
| 4 | batch-status scanLoop | counts done and open tickets correctly | 正确统计 done/open 票 | 写入多张票 | done/open 计数正确 | ✅ |
| 5 | batch-status scanLoop | returns null nextTicket when all tickets are done | 全部 done 时 nextTicket 为 null | 所有票 done | nextTicket=null | ✅ |
| 6 | batch-status scanLoop | handles loop with no tickets dir | 无 tickets 目录时不崩溃 | loop 目录无 tickets | 正常返回 | ✅ |
| 7 | batch-status findLoopDirs | finds only directories ending in -loop with doc/tickets | 只找 -loop 目录 | 写入多个目录 | 只返回 -loop 且含 doc/tickets 的 | ✅ |
| 8 | batch-status findLoopDirs | returns empty array for missing workspace | 缺失 workspace 返回空数组 | 传入不存在路径 | [] | ✅ |
| 9 | batch-status buildReport | returns one entry per loop | 每个 loop 一条记录 | 两个 loop 目录 | 返回 2 条 | ✅ |
| 10 | batch-status CLI | CLI --json outputs valid JSON array | --json 输出合法 JSON 数组 | 运行 --json | JSON 数组 | ✅ |
| 11 | batch-status CLI | CLI text output includes queue name, open/done counts, and next | 文本输出含队列名和计数 | 运行 CLI | 含队列名/open/done/next | ✅ |
| 12 | batch-status CLI | CLI exits 1 when no loops found | 无 loop 时退出 1 | 无 -loop 目录 | status=1 | ✅ |
| 13 | batch-status CLI | batch-status.mjs exists | CLI 文件存在 | existsSync | true | ✅ |
| 14 | batch-status getLatestDoneTicketFile | returns the highest-numbered done ticket filename | 返回最高编号的 done 票 | 多张 done 票 | 返回最大编号 | ✅ |
| 15 | batch-status getLatestDoneTicketFile | returns null when no done tickets | 无 done 票返回 null | 无 done | null | ✅ |
| 16 | batch-status getLatestDoneTicketFile | returns null for missing tickets dir | 缺失目录返回 null | 不存在路径 | null | ✅ |
| 17 | batch-status getCompletionEvidence | returns null when no done tickets exist | 无 done 票返回 null | 无 done | null | ✅ |
| 18 | batch-status getCompletionEvidence | returns evidence object with ticketId, pass, failedChecks when done ticket exists | 有 done 票返回证据对象 | 有 done 票 | 含 ticketId/pass/failedChecks | ✅ |
| 19 | batch-status scanLoop with --completion | omits completion field by default | 默认不含 completion 字段 | scanLoop 无选项 | 无 completion 字段 | ✅ |
| 20 | batch-status scanLoop with --completion | includes completion field when includeCompletion=true | includeCompletion=true 时包含 | scanLoop({includeCompletion:true}) | 含 completion 字段 | ✅ |
| 21 | batch-status scanLoop with --completion | sets completion=null when no done tickets | 无 done 票时 completion=null | 无 done | completion=null | ✅ |
| 22 | batch-status CLI | CLI --json --completion includes completion field in JSON output | --completion 标志生效 | --json --completion | JSON 含 completion 字段 | ✅ |
| 23 | cross-queue completion evidence | batch-status --completion returns PASS for a fixture non-ark queue with matching audit | 跨队列完成证据 | 非 ark 队列 + 匹配审计 | 返回 PASS | ✅ |
| 24 | cross-queue completion evidence | getCompletionEvidence uses queue-local tickets dir, not ark-autobots-loop | 使用本地 tickets 目录 | 独立队列 | 不读取 ark-autobots-loop | ✅ |

---

## 14. multi-queue-status (`bin/multi-queue-status.mjs`)

> 跨多个队列汇总状态：健康度检查、总票数聚合、nextActions 优先级排序。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | multi-queue-status parseFrontMatter | parses status and priority | 解析 status 和 priority | front-matter 字符串 | 正确解析 | ✅ |
| 2 | multi-queue-status parseFrontMatter | returns empty object for missing front-matter | 无 front-matter 返回空对象 | 无 --- | {} | ✅ |
| 3 | multi-queue-status readLatestEvidence | returns null for missing audit log | 缺失日志返回 null | 不存在路径 | null | ✅ |
| 4 | multi-queue-status readLatestEvidence | returns last JSONL entry | 返回最后一条 JSONL | 写入多条 | 返回最后一条 | ✅ |
| 5 | multi-queue-status scanQueue | returns health=missing for non-existent path | 不存在路径 health=missing | 不存在目录 | health="missing" | ✅ |
| 6 | multi-queue-status scanQueue | counts open and done tickets | 正确统计票数 | 写入多张票 | open/done 计数正确 | ✅ |
| 7 | multi-queue-status scanQueue | health=ok when all tickets are done | 全 done 时 health=ok | 所有票 done | health="ok" | ✅ |
| 8 | multi-queue-status scanQueue | exposes latestEvidence from audit log | 暴露最新审计证据 | 有审计日志 | latestEvidence 非 null | ✅ |
| 9 | multi-queue-status buildSummary | stable top-level keys are always present | 稳定顶层键存在 | 调用 buildSummary | 含预期键 | ✅ |
| 10 | multi-queue-status buildSummary | totals aggregation across queues | 跨队列聚合总计 | 多个队列 | totals 正确 | ✅ |
| 11 | multi-queue-status buildSummary | nextActions is empty when no open tickets | 无 open 票时 nextActions 为空 | 全部 done | nextActions=[] | ✅ |
| 12 | multi-queue-status buildSummary | nextActions lists queues with open tickets in priority order | 有 open 票的队列按优先级排列 | 多队列含 open | 按优先级排序 | ✅ |
| 13 | multi-queue-status buildSummary | each queue row has required fields | 每行含必要字段 | 遍历 queues | 含预期字段 | ✅ |
| 14 | multi-queue-status buildSummary | missing queue path yields health=missing in queues array | 缺失队列路径标注 health=missing | 传入不存在路径 | health="missing" | ✅ |
| 15 | multi-queue-status buildSummary | JSON shape is stable across two calls (same inputs) | 相同输入输出稳定 | 两次调用 | 结果相同 | ✅ |
| 16 | multi-queue-status CLI --json output | outputs valid JSON with stable top-level keys | --json 输出合法 JSON | 运行 --json | 含稳定顶层键 | ✅ |
| 17 | multi-queue-status CLI --json output | human output (no --json) contains queue name | 人类输出含队列名 | 无 --json | 含队列名 | ✅ |
| 18 | multi-queue-status discoverQueuePaths | finds -loop directories that have doc/tickets | 发现 -loop 目录 | 写入多个目录 | 只返回符合条件的 | ✅ |
| 19 | multi-queue-status discoverQueuePaths | returns empty array for non-existent workspace | 不存在 workspace 返回空 | 不存在路径 | [] | ✅ |

---

## 15. starwheel-run-mode (`bin/starwheel-run-mode.mjs`)

> 自动决策运行模式：队列无 open 票时进入 thinking 模式，有 open 票时进入 execution 模式。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | resolveMode | thinking mode is passed through unchanged | thinking 直传 | 传入 "thinking" | resolvedMode="thinking" | ✅ |
| 2 | resolveMode | execution mode is passed through unchanged | execution 直传 | 传入 "execution" | resolvedMode="execution" | ✅ |
| 3 | resolveMode | auto -> thinking when queue has no open tickets | auto 无 open 票 -> thinking | 无 open 票 | resolvedMode="thinking" | ✅ |
| 4 | resolveMode | auto -> thinking on empty queue | auto 空队列 -> thinking | 空队列 | resolvedMode="thinking" | ✅ |
| 5 | resolveMode | auto -> execution when at least one open ticket exists | auto 有 open 票 -> execution | 有 open 票 | resolvedMode="execution" | ✅ |
| 6 | buildThinkingReport | returns mode="thinking" | 返回 mode=thinking | 调用 buildThinkingReport | mode="thinking" | ✅ |
| 7 | buildThinkingReport | empty queue -> scan-and-generate action | 空队列建议 scan-and-generate | empty queue | action="scan-and-generate" | ✅ |
| 8 | buildThinkingReport | all done -> plan-next-work action | 全 done 建议 plan-next-work | all done | action="plan-next-work" | ✅ |
| 9 | buildThinkingReport | 5+ open tickets -> prioritize-queue action | 5+ open 建议 prioritize-queue | 5+ open | action="prioritize-queue" | ✅ |
| 10 | buildThinkingReport | small open queue -> review-next-ticket action | 少量 open 建议 review-next-ticket | 小 open 队列 | action="review-next-ticket" | ✅ |
| 11 | buildThinkingReport | details mentions the next ticket relPath when queue is small | 小队列 details 含下一张票 | 小队列 | details 含 relPath | ✅ |
| 12 | buildExecutionReport | returns mode="execution" | 返回 mode=execution | 调用 buildExecutionReport | mode="execution" | ✅ |
| 13 | buildExecutionReport | command always contains ralph-loop | command 含 ralph-loop | 调用 | command 含 ralph-loop | ✅ |
| 14 | buildExecutionReport | command contains "once" | command 含 once | 调用 | 含 "once" | ✅ |
| 15 | buildExecutionReport | dry-run appends --dry-run to command | dry-run 追加 --dry-run | dryRun=true | command 含 --dry-run | ✅ |
| 16 | buildExecutionReport | nextTicket is null when queue is empty | 空队列 nextTicket 为 null | empty queue | nextTicket=null | ✅ |
| 17 | buildExecutionReport | nextTicket returns first open ticket relPath | 返回第一张 open 票路径 | 有 open 票 | nextTicket = relPath | ✅ |
| 18 | buildExecutionReport | dryRunOutput is null when dryRun=false | 非 dry-run 时 dryRunOutput 为 null | dryRun=false | null | ✅ |
| 19 | thinking mode safety | buildThinkingReport never invokes spawnSync (pure computation) | thinking 模式不执行系统调用 | 纯函数检验 | 不调用 spawnSync | ✅ |
| 20 | starwheel-run-mode CLI | exits 0 in text mode (no args) | 文本模式退出 0 | 运行 CLI 无参数 | status=0 | ✅ |
| 21 | starwheel-run-mode CLI | text output includes [starwheel-run-mode] header | 文本输出含标题 | 运行 CLI | 含 [starwheel-run-mode] | ✅ |
| 22 | starwheel-run-mode CLI | --json emits valid JSON with resolvedMode field | --json 含 resolvedMode | --json | 含 resolvedMode | ✅ |
| 23 | starwheel-run-mode CLI | --json includes requestedMode | --json 含 requestedMode | --json | 含 requestedMode | ✅ |
| 24 | starwheel-run-mode CLI | thinking mode output includes THINKING MODE label | thinking 模式输出标签 | thinking 模式 | 含 THINKING MODE | ✅ |
| 25 | starwheel-run-mode CLI | execution mode output includes EXECUTION MODE label | execution 模式输出标签 | execution 模式 | 含 EXECUTION MODE | ✅ |
| 26 | starwheel-run-mode CLI | execution --dry-run output contains ralph-loop and --dry-run | execution dry-run 输出正确 | execution --dry-run | 含 ralph-loop 和 --dry-run | ✅ |
| 27 | starwheel-run-mode CLI | thinking mode --json does not include a command field | thinking 模式无 command 字段 | thinking --json | !hasOwn(command) | ✅ |

---

## 16. starwheel-planning-* (`bin/starwheel-planning-*.mjs`)

> 规划工具集：生成批量预览票、单票预览、写入安全检查、写入回执等，全部支持 --dry-run 和 --json。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | buildBatchPreviews | returns an array of length == limit | 按 limit 返回预览数组 | limit=2 | length=2 | ✅ |
| 2 | buildBatchPreviews | each preview has required fields | 每个预览含必要字段 | 遍历结果 | 含 ticketId/targetPath/priority/markdownContent/conflict | ✅ |
| 3 | buildBatchPreviews | conflict is null for new slugs | 新 slug conflict 为 null | 无重复 | conflict=null | ✅ |
| 4 | buildBatchPreviews | conflict is set when a slug already exists | 重复 slug 时 conflict 非 null | 重复票 | conflict 非 null | ✅ |
| 5 | buildBatchPreviews | throws when drafts is empty | 空 drafts 抛错 | drafts=[] | 抛出异常 | ✅ |
| 6 | starwheel-planning-batch-preview CLI | default text mode exits 0 and mentions read-only | 文本模式退出 0 且提及只读 | 运行 CLI | status=0，含 read-only | ✅ |
| 7 | starwheel-planning-batch-preview CLI | --limit=2 default text mode produces 2 preview sections | --limit=2 生成 2 个预览 | --limit=2 | 2 个预览章节 | ✅ |
| 8 | starwheel-planning-batch-preview CLI | default mode does NOT create new ticket files | 默认模式不写文件 | 默认运行 | 无新文件 | ✅ |
| 9 | starwheel-planning-batch-preview CLI | --write creates ticket files and prints a summary | --write 写文件 | --write | 文件存在，含摘要 | ✅ |
| 10 | starwheel-planning-batch-preview CLI | --write refuses duplicates and still prints summary | --write 拒绝重复 | 重复运行 --write | 跳过重复，仍有摘要 | ✅ |
| 11 | starwheel-planning-batch-preview CLI | --write --json emits {items,created,skipped} envelope | --write --json 输出正确 | --write --json | 含 items/created/skipped | ✅ |
| 12 | starwheel-planning-batch-preview CLI | --index=2 --limit=1 --json returns the second candidate | --index=2 返回第二个候选 | --index=2 --limit=1 --json | 返回第 2 个 | ✅ |
| 13 | validateBatchPreview — pass | returns ok:true for a valid single-item array | 合法输入返回 ok:true | 传入合法数组 | ok=true | ✅ |
| 14 | validateBatchPreview — fail | fails on duplicate ticketId | 重复 ticketId 失败 | 重复 ticketId | ok=false | ✅ |
| 15 | validateBatchPreview — fail | fails when targetPath escapes doc/tickets/ | 路径逃逸失败 | ../xxx 路径 | ok=false | ✅ |
| 16 | validateBatchPreview — fail | fails when title contains P002 | 标题含 P002 失败 | title 含 P002 | ok=false | ✅ |
| 17 | starwheel-planning-write-safety-check CLI — stdin | exits 0 and prints PASS for valid JSON array via stdin | stdin 合法 JSON 退出 0 | 管道传入合法 JSON | status=0，含 PASS | ✅ |
| 18 | starwheel-planning-write-safety-check CLI — stdin | exits 1 and prints FAIL for empty array via stdin | 空数组退出 1 | 管道传入 [] | status=1，含 FAIL | ✅ |
| 19 | starwheel-planning-write-receipt CLI stdin | reads JSON from stdin and prints receipt | stdin JSON 输出回执 | 管道传入 JSON | 打印回执 | ✅ |
| 20 | integration: batch-preview --json | write-receipt | piping --limit=2 --json output produces a preview receipt for 2 items | 管道集成测试 | --limit=2 --json 管道到 write-receipt | receipt 含 total=2 | ✅ |
| 21 | buildPreviewFrontMatter | contains id, status: open, and priority | front-matter 含必要字段 | 调用 buildPreviewFrontMatter | 含 id/status:open/priority | ✅ |
| 22 | buildPreviewContent | includes front matter | 预览内容含 front matter | 调用 buildPreviewContent | 含 front matter | ✅ |
| 23 | renderPreviewText | includes the target path | 渲染文本含目标路径 | 调用 renderPreviewText | 含 targetPath | ✅ |
| 24 | starwheel-planning-ticket-create-preview CLI | default text mode exits 0 and prints target path | 默认模式退出 0 并输出路径 | 运行 CLI | status=0，含 targetPath | ✅ |
| 25 | starwheel-planning-ticket-create-preview CLI | --write creates exactly one new ticket file | --write 创建一个票文件 | --write | 创建一个 .md | ✅ |
| 26 | starwheel-planning-ticket-create-preview CLI | --write refuses to overwrite a duplicate | --write 拒绝覆盖重复 | 重复运行 --write | 拒绝覆盖 | ✅ |

---

## 17. starwheel-queue-draft (`bin/starwheel-queue-draft.mjs`)

> 根据推荐报告为新队列生成 Markdown 草稿：队列目录名、初始票列表、安全注意事项及验证命令。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | buildSafetyNotes | good category emits a low-risk note | good 类别输出低风险说明 | category=good | 含低风险说明 | ✅ |
| 2 | buildSafetyNotes | caution category emits an attention note | caution 类别输出注意说明 | category=caution | 含注意说明 | ✅ |
| 3 | buildSafetyNotes | avoid category emits a not-recommended note | avoid 类别输出不推荐 | category=avoid | 含不推荐说明 | ✅ |
| 4 | buildSafetyNotes | always includes a draft-only note | 始终包含草稿说明 | 任意类别 | 含 draft-only 说明 | ✅ |
| 5 | buildInitialTickets | returns 1-3 tickets | 返回 1-3 张初始票 | 调用 | 1<=length<=3 | ✅ |
| 6 | buildInitialTickets | uses suggestedTicket as the first ticket when present | suggestedTicket 作为第一张 | 有 suggestedTicket | 第一张来自 suggestedTicket | ✅ |
| 7 | buildInitialTickets | does not include P002 in ticket titles | 不含 P002 | 任意场景 | 无 P002 | ✅ |
| 8 | buildInitialTickets | does not include deploy/outreach tickets | 不含部署/推广票 | 任意场景 | 无 deploy/outreach | ✅ |
| 9 | buildDraft | returns an object with all required fields | 返回必要字段 | 调用 buildDraft | 含所有必要字段 | ✅ |
| 10 | buildDraft | queueDirectoryName ends with -starwheel | 队列目录名以 -starwheel 结尾 | 检查值 | endsWith("-starwheel") | ✅ |
| 11 | buildDraft | targetProjectPath matches dir from record | 目标路径来自 record.dir | 检查值 | 匹配 dir | ✅ |
| 12 | buildDraft | safetyNotes is a non-empty array | 安全注意事项非空 | 检查 | length>0 | ✅ |
| 13 | buildDraft | initialTickets is 1-3 safe strings | 初始票合法 | 遍历 | 无 P002/deploy | ✅ |
| 14 | loadRecommendations | loads and returns an array | 加载推荐数组 | 从 fixture 文件加载 | 返回数组 | ✅ |
| 15 | selectRecommendation | defaults to highest-ranked safe candidate | 默认最高排名安全候选 | 调用 | 选最高排名 | ✅ |
| 16 | selectRecommendation | selects by explicit project name | 按项目名选择 | 传 project 名 | 返回对应项目 | ✅ |
| 17 | selectRecommendation | returns null for unknown project name | 未知名返回 null | 传不存在名 | null | ✅ |
| 18 | selectRecommendation | excludes P002 from default selection | 默认排除 P002 | 含 P002 推荐 | 不选 P002 | ✅ |
| 19 | selectRecommendation | excludes P002 even when explicitly requested | 显式指定 P002 也排除 | --project=P002 | null | ✅ |
| 20 | selectRecommendation | does not default to avoid projects | 默认不选 avoid | all avoid | 返回 null 或更高级 | ✅ |
| 21 | starwheel-queue-draft CLI | exits 0 and prints header for --input text mode | 文本模式退出 0 | --input=fixture | status=0 | ✅ |
| 22 | starwheel-queue-draft CLI | exits 1 for a nonexistent input file | 不存在文件退出 1 | --input=/tmp/__no__ | status=1 | ✅ |
| 23 | starwheel-queue-draft CLI | --json emits a valid JSON object with required keys | --json 含必要键 | --input --json | 含必要键 | ✅ |
| 24 | starwheel-queue-draft CLI | P002 is excluded from output | P002 排除 | EXCLUDE_PATTERN=P002 | 不含 P002 | ✅ |
| 25 | buildMarkdownExport | returns a string starting with a Markdown H1 | 以 H1 开头 | 调用 | 以 # 开头 | ✅ |
| 26 | buildMarkdownExport | includes all required sections | 含必要章节 | 遍历 | 含目标路径/队列名 | ✅ |
| 27 | starwheel-queue-draft --output flag | writes Markdown to the specified file and exits 0 | --output 写文件退出 0 | --output=file.md | 文件存在，status=0 | ✅ |
| 28 | starwheel-queue-draft --output flag | does not create queue directories or modify target projects | 不创建队列目录 | --output=file.md | 无副作用 | ✅ |

---

## 18. ralph-loop status JSON contract (`bin/ralph-loop.mjs`)

> 验证 ralph-loop status 完整输出格式：schemaVersion、counts 聚合、queue 元数据、票行结构及 --summary/--compact 简洁模式。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | ralph-loop status JSON contract | has stable top-level keys | 顶层键稳定 | 解析 status 输出 | 含预期顶层键 | ✅ |
| 2 | ralph-loop status JSON contract | schemaVersion is a non-empty string | schemaVersion 非空 | 检查值 | string 且 length>0 | ✅ |
| 3 | ralph-loop status JSON contract | counts has total, open, done, other | counts 含 4 计数 | 检查 counts | 含 total/open/done/other | ✅ |
| 4 | ralph-loop status JSON contract | counts.total equals tickets.length | total 等于票数 | 验算 | === tickets.length | ✅ |
| 5 | ralph-loop status JSON contract | counts.open + done + other === total | 计数求和等于 total | 验算 | 三者之和 === total | ✅ |
| 6 | ralph-loop status JSON contract | queue has a name field | queue 含 name | 检查 queue | 含 name | ✅ |
| 7 | ralph-loop status JSON contract | queue.name falls back gracefully when package.json has no name | 无 name 时回退 | 缺少 package name | 不抛出 | ✅ |
| 8 | ralph-loop status JSON contract | each ticket row has stable fields | 每条票行含稳定字段 | 遍历 tickets | 含预期字段 | ✅ |
| 9 | ralph-loop status JSON contract | backward-compatible fields are present | 向后兼容字段存在 | 检查键 | 含 tickets/nextTicket/auditLog | ✅ |
| 10 | ralph-loop status JSON contract | generatedAt is an ISO 8601 timestamp | generatedAt 合法 | Date.parse | 合法日期 | ✅ |
| 11 | ralph-loop status JSON contract | assignee is null by default | 默认 assignee=null | 无 --assignee | null | ✅ |
| 12 | ralph-loop status --compact/--summary | includes the tickets array in full output | 完整输出含 tickets | 无 --summary | 含 tickets | ✅ |
| 13 | ralph-loop status --compact/--summary | is pretty-printed (multi-line) in full output | 完整输出多行 | 无 --summary | 多行 JSON | ✅ |
| 14 | ralph-loop status --compact/--summary | --summary has required top-level keys | --summary 含必要键 | --summary | 含必要键 | ✅ |
| 15 | ralph-loop status --compact/--summary | --summary omits the tickets array | --summary 不含 tickets | --summary | 无 tickets 键 | ✅ |
| 16 | ralph-loop status --compact/--summary | --summary is a single line of JSON | --summary 单行 | --summary | lines.length=1 | ✅ |
| 17 | ralph-loop status --compact/--summary | counts has total, open, done, other in --summary | --summary counts 齐全 | 检查 counts | 含 4 计数 | ✅ |
| 18 | ralph-loop status --compact/--summary | generatedAt is an ISO 8601 timestamp in --summary | generatedAt 合法 | Date.parse | 合法日期 | ✅ |
| 19 | ralph-loop status --compact/--summary | queue has a name string in --summary | queue.name 为字符串 | 检查 | typeof=string | ✅ |
| 20 | ralph-loop status --compact/--summary | --compact alias produces identical schema to --summary | --compact 等价于 --summary | 比较两者 | 键集合相同 | ✅ |

---

## 19. ai-agent-github (`bin/ai-agent-github.mjs`)

> AI 代理 GitHub 工作流工具：CONTRACT 契约、workflow 校验、任务对象构建、变更包生成、门控检查和证据汇总。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | CONTRACT shape | has a name field | CONTRACT 含 name | 检查 CONTRACT.name | typeof=string | ✅ |
| 2 | CONTRACT shape | has a version field | CONTRACT 含 version | 检查 CONTRACT.version | 非空 | ✅ |
| 3 | CONTRACT shape | commands includes contract and validate | commands 含两个命令 | 检查 commands | 含 contract 和 validate | ✅ |
| 4 | CONTRACT shape | safetyBoundaries is a non-empty array | 安全边界非空 | 检查 | length>0 | ✅ |
| 5 | CONTRACT shape | safetyBoundaries mentions no remote pushes | 不含远端推送 | 检查内容 | 含 no remote pushes | ✅ |
| 6 | CONTRACT shape | safetyBoundaries mentions no network requests | 不含网络请求 | 检查内容 | 含 no network requests | ✅ |
| 7 | CONTRACT shape | auditRecord has JSONL format | 审计记录为 JSONL 格式 | 检查 auditRecord | 含 JSONL | ✅ |
| 8 | CONTRACT shape | ticketContract statusValues include open and done | 票状态值包含 open 和 done | 检查 ticketContract | 含 open 和 done | ✅ |
| 9 | SAMPLE_WORKFLOW shape | has a non-empty steps array | workflow 含非空步骤 | 检查 steps | length>0 | ✅ |
| 10 | SAMPLE_WORKFLOW shape | no step has networkRequests: true | 无步骤含网络请求 | 遍历 steps | networkRequests!=true | ✅ |
| 11 | SAMPLE_WORKFLOW shape | no step has remotePushes: true | 无步骤含远端推送 | 遍历 steps | remotePushes!=true | ✅ |
| 12 | SAMPLE_WORKFLOW shape | includes an audit-finish step | 含 audit-finish 步骤 | 遍历 steps | 含 audit-finish | ✅ |
| 13 | SAMPLE_WORKFLOW shape | includes a step with npm test gate | 含 npm test 门控 | 遍历 steps | 含 npm test | ✅ |
| 14 | validateWorkflow | returns valid=true for the built-in sample workflow | 内置 workflow 有效 | validateWorkflow(SAMPLE) | valid=true | ✅ |
| 15 | validateWorkflow | detects networkRequests violation | 检测网络请求违规 | 传入含 networkRequests:true | violations 含相关 | ✅ |
| 16 | validateWorkflow | detects remotePushes violation | 检测远端推送违规 | 含 remotePushes:true | violations 含相关 | ✅ |
| 17 | validateWorkflow | detects missing audit-finish step | 检测缺少 audit-finish | 无 audit-finish 步骤 | 违规列表含相关 | ✅ |
| 18 | validateWorkflow | detects missing test gate | 检测缺少测试门控 | 无 npm test 步骤 | 违规列表含相关 | ✅ |
| 19 | validateWorkflow | rejects empty steps array | 拒绝空步骤 | steps=[] | valid=false | ✅ |
| 20 | validateWorkflow | rejects missing steps field | 拒绝缺少 steps | 无 steps 字段 | valid=false | ✅ |
| 21 | ai-agent-github CLI | cli file exists | CLI 文件存在 | existsSync | true | ✅ |
| 22 | ai-agent-github CLI | exits 0 with no args (summary mode) | 无参数退出 0 | 运行 CLI | status=0 | ✅ |
| 23 | ai-agent-github CLI | contract --json emits valid JSON with name field | contract --json 含 name | --json | 含 name | ✅ |
| 24 | ai-agent-github CLI | validate command exits 0 for built-in sample | validate 内置 workflow 退出 0 | validate 命令 | status=0 | ✅ |
| 25 | parseTicket | parses ticket 040 without throwing | 解析票不抛出 | parseTicket(ticket040) | 不抛出 | ✅ |
| 26 | parseTicket | returns correct id for ticket 040 | 返回正确 id | 检查 id | ==="040" | ✅ |
| 27 | parseTicket | throws on a non-existent file | 不存在文件抛出 | 传不存在路径 | 抛出异常 | ✅ |
| 28 | parseTicket | throws on a file with no front-matter | 无 front-matter 抛出 | 传无 front-matter 文件 | 抛出异常 | ✅ |
| 29 | buildTaskObject | returns an object with all required fields | 任务对象含必要字段 | 调用 buildTaskObject | 含所有字段 | ✅ |
| 30 | buildTaskObject | requiredGates is a non-empty array | requiredGates 非空 | 检查 | length>0 | ✅ |
| 31 | buildTaskObject | safetyBoundaries matches CONTRACT | 安全边界匹配契约 | 对比 | 与 CONTRACT 一致 | ✅ |
| 32 | buildChangePackage | returns an object with all required fields | 变更包含必要字段 | 调用 | 含所有字段 | ✅ |
| 33 | buildChangePackage | machineReadable is true | machineReadable 为 true | 检查 | true | ✅ |
| 34 | buildChangePackage | does not write any files | 不写文件 | 调用 | 无副作用 | ✅ |
| 35 | gateChangePackage | returns ok=true for a valid package | 合法变更包返回 ok | 传入合法包 | ok=true | ✅ |
| 36 | gateChangePackage | checks array has exactly 6 entries | checks 恰好 6 个 | 检查长度 | 6 | ✅ |
| 37 | gateChangePackage | fails when ticketId is missing | 缺 ticketId 失败 | 无 ticketId | ok=false | ✅ |
| 38 | gateChangePackage | fails when changedFiles is empty array | 空文件列表失败 | changedFiles=[] | ok=false | ✅ |
| 39 | gateChangePackage | fails when changedFiles contains a deploy action keyword | 含 deploy 关键字失败 | changedFiles 含 deploy | ok=false | ✅ |
| 40 | buildEvidenceSummary | returns PASS verdict for an ok gate result | ok=true 返回 PASS | gateResult.ok=true | verdict=PASS | ✅ |
| 41 | buildEvidenceSummary | returns FAIL verdict for a failing gate result | ok=false 返回 FAIL | gateResult.ok=false | verdict=FAIL | ✅ |
| 42 | buildEvidenceSummary | failedChecks lists names of checks that did not pass | failedChecks 含失败检查名 | 部分 check 失败 | failedChecks 非空 | ✅ |
| 43 | buildEvidenceSummary | timestamp is an ISO 8601 string | timestamp 合法 | Date.parse | 合法日期 | ✅ |
| 44 | ai-agent-github CLI gate command | gate --input exits 0 for valid package | 合法包门控退出 0 | --input=valid.json | status=0 | ✅ |
| 45 | ai-agent-github CLI gate command | gate --json emits object with ok and checks fields | --json 含 ok 和 checks | --json | 含 ok/checks | ✅ |
| 46 | ai-agent-github CLI gate command | gate exits 1 for a package missing changedFiles | 缺文件列表退出 1 | 传缺字段包 | status=1 | ✅ |
| 47 | ai-agent-github CLI gate command | gate stdin: pipe package --json into gate --json gives ok:true | 管道集成 ok | package --json | gate --json | ok=true | ✅ |
| 48 | ai-agent-github CLI evidence command | evidence --input --json exits 0 | evidence --json 退出 0 | --input --json | status=0 | ✅ |
| 49 | ai-agent-github CLI evidence command | evidence --json PASS summary has all required evidence keys | PASS 证据摘要含必要键 | ok=true 门控结果 | 含所有键 | ✅ |
| 50 | ai-agent-github CLI evidence command | evidence stdin: pipe gate --json into evidence --json gives verdict field | 管道证据集成 | gate --json | evidence --json | 含 verdict | ✅ |

---

## 20. 其他套件（blueprint / analysis / dual-wheel / compactStatus 等）

> 覆盖文档资产（工程队列蓝图、三轮战略分析）、双轮状态集成、看板刷新等辅助功能的正确性。

| # | 套件 | 测试标题 | 测试描述 | 测试步骤 | 验证点 | 预期结果 |
|---|------|----------|----------|----------|--------|----------|
| 1 | starwheel-v1-engineering-queue-blueprint | blueprint file exists | 蓝图文件存在 | existsSync | true | ✅ |
| 2 | starwheel-v1-engineering-queue-blueprint | starts with an H1 heading | 以 H1 开头 | 检查内容 | 以 # 开头 | ✅ |
| 3 | starwheel-v1-engineering-queue-blueprint | ends with a trailing newline | 以换行结尾 | 检查内容 | 末尾有 \n | ✅ |
| 4 | starwheel-v1-engineering-queue-blueprint | contains all required sections | 含必要章节 | 检查内容 | 含预期章节 | ✅ |
| 5 | starwheel-v1-engineering-queue-blueprint | explicitly excludes P002 in the exclusions section | 排除 P002 | 检查内容 | 含 P002 排除说明 | ✅ |
| 6 | starwheel-v1-engineering-queue-blueprint | lists 3 to 5 candidate ticket headings | 列出 3-5 个候选票 | 检查标题 | 3<=count<=5 | ✅ |
| 7 | starwheel-v1-engineering-queue-blueprint | includes verification steps with npm test | 含 npm test 验证 | 检查内容 | 含 npm test | ✅ |
| 8 | starwheel-v1-three-round-strategic-analysis | artifact file exists | 分析文件存在 | existsSync | true | ✅ |
| 9 | starwheel-v1-three-round-strategic-analysis | contains all three round headings | 含三轮标题 | 检查内容 | 含三个轮次标题 | ✅ |
| 10 | starwheel-v1-three-round-strategic-analysis | lists 3 to 5 draft ticket headings | 列出 3-5 个草稿票 | 检查 ### T-NNN | 3<=count<=5 | ✅ |
| 11 | starwheel-v1-three-round-strategic-analysis | every draft ticket has an Acceptance Criteria section | 每张草稿票含验收标准 | 遍历 | 含 Acceptance Criteria | ✅ |
| 12 | starwheel-v1-three-round-strategic-analysis | every verification command includes npm test | 每个验证命令含 npm test | 遍历 | 含 npm test | ✅ |
| 13 | ralph-loop status --compact / board refresh | tryCompactStatus returns compact form | tryCompactStatus 返回精简格式 | 调用 | 返回精简对象 | ✅ |
| 14 | ralph-loop status --compact / board refresh | board refresh with compact status integration | 看板刷新集成精简状态 | 刷新看板 | 含精简状态 | ✅ |
| 15 | buildEvidenceLine | gateVerdict PASS/FAIL/PENDING 输出正确 | 根据 gateVerdict 输出正确行 | 各种 verdict | 输出匹配 | ✅ |
| 16 | buildEvidenceLine alertFlag prefix | alertFlag=true 时输出前缀 | 有 alertFlag 时加前缀 | alertFlag=true | 含前缀标记 | ✅ |
| 17 | refresh-starwheel-board --dry-run | dry-run 输出看板内容 | 运行 --dry-run | status=0，含看板内容 | ✅ | ⏭️ 跳过 |
| 18 | buildOverviewSection | 看板概览章节内容正确 | 构建概览章节 | 含必要字段 | ✅ | ✅ |
| 19 | getQueueHealth | 队列健康度指标正确 | 多种队列状态 | health 值正确 | ✅ | ✅ |
| 20 | claude-code-practices-demo | README.md exists and is non-trivial | README 存在 | existsSync + size | true + 非空 | ✅ |
| 21 | claude-code-practices-demo | hooks/guardrail-simulation exports evaluateHookEvent | 导出 evaluateHookEvent | import 检查 | 函数存在，决策正确 | ✅ |
| 22 | claude-code-practices-demo | agents/role-cards.mjs exports ROLES | 导出 ROLES | import 检查 | 含 researcher/tester/reviewer | ✅ |
| 23 | claude-code-practices-demo | smoke script runs and exits 0 | smoke 脚本退出 0 | 运行 smoke.mjs | status=0 | ✅ |
| 24 | deriveQueueName | appends -starwheel to a simple lowercase name | 队列名追加 -starwheel | 传入简单名 | 以 -starwheel 结尾 | ✅ |
| 25 | deriveQueueName | converts uppercase to lowercase | 大写转小写 | 传入大写名 | 全小写 | ✅ |
| 26 | deriveQueueName | replaces spaces and special chars with hyphens | 特殊字符转横线 | 含空格/特殊字符 | 替换为横线 | ✅ |
| 27 | buildCandidates — mixed fixture | excludes avoid-category projects | 排除 avoid 项目 | 传入混合 fixture | 结果不含 avoid 项目 | ✅ |
| 28 | buildCandidates — mixed fixture | respects --limit=1 | limit=1 生效 | limit=1 | 返回 1 条 | ✅ |
| 29 | buildCandidates — P002 exclusion | P002 project is excluded from candidates | P002 被排除 | EXCLUDE_PATTERN=^P002$ | 不含 P002 | ✅ |
| 30 | starwheel-planning-candidate CLI | exits 0 and prints header for --input text mode | 文本模式退出 0 | --input=fixture | status=0 | ✅ |
| 31 | starwheel-planning-candidate CLI | --limit=3 --json emits exactly 3 candidates | --limit=3 返回 3 个 | --limit=3 --json | length=3 | ✅ |
| 32 | starwheel-planning-candidate CLI | read-only: does not write any files | 只读不写文件 | 运行 CLI | 无新文件 | ✅ |
| 33 | buildTicketDraft | returns an object with all required fields | 草稿票含必要字段 | 调用 | 含必要字段 | ✅ |
| 34 | buildTicketDrafts — mixed fixture | returns an array | 返回数组 | buildTicketDrafts | 数组 | ✅ |
| 35 | buildTicketDrafts — P002 exclusion | P002 project is excluded from drafts | P002 被排除 | EXCLUDE_PATTERN=^P002$ | 不含 P002 | ✅ |
| 36 | renderTicketDraftText | returns a string starting with # Ticket Draft: | 以 # Ticket Draft: 开头 | 调用 | 以该字符串开头 | ✅ |
| 37 | renderTicketDraftText | embeds verification commands in a code block | 验证命令在代码块中 | 检查内容 | 在代码块内 | ✅ |
| 38 | buildReceiptText | classifies plain array as read-only preview | 纯数组归为只读预览 | 传入数组 | mode=preview | ✅ |
| 39 | buildReceiptText | classifies envelope with created/skipped as write mode | 含 created/skipped 归为写入模式 | 传入 envelope | mode=write | ✅ |
| 40 | tests/starwheel-dual-wheel-status.test.js | dual-wheel status test suite | 双轮状态测试套件 | 运行测试文件 | 各测试通过 | ✅ |

---

## 附录：测试统计摘要

| 分类 | 数量 |
|------|------|
| 总测试用例 | 842 |
| 通过 (✅) | 833 |
| 跳过 (⏭️) | 9 |
| 失败 (❌) | 0 |

**跳过的测试（外部依赖，与 2026-06-22 快照一致）：**

- `starloop queue / refresh-starwheel-board.mjs exists` — 需要 `scripts/refresh-starwheel-board.mjs` 存在于上级目录
- `starloop queue / refresh-starwheel-board.mjs --dry-run includes starloop` — 同上
- `refresh-starwheel-board --dry-run` 相关测试（约 7 个）— 依赖外部看板刷新脚本

**新增测试文件（未逐条录入上方模块索引，仅计入总数）：**

- `tests/trace-id.test.js` — traceId 生成、W3C traceparent、engine 适配层
- `tests/ticket-approval-gate.test.js` — `requiresApproval` 调度门禁
- `tests/starwatch-reporter.test.js` — StarWatch reporter，含对真实服务器子进程的端到端验证
- `tests/invoke-engine-env.test.js` — `invokeEngine()` 传给 `claude` 子进程的 TRACEPARENT/OTEL_RESOURCE_ATTRIBUTES 环境变量验证

**统计更新时间：** 2026-07-17（详细用例表仍为 2026-06-22 快照，见文件顶部说明）

**测试运行命令：** `npm test`（Node.js built-in test runner）

