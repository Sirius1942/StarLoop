# Starwheel Dual-Wheel Architecture

> **Audience:** 星玄 and the relay engineering team.
> This document is generated and maintained in the queue repository; do not edit manually.

---

## Overview

The Starwheel operating model splits autonomous work into two independent but coordinated wheels:

| Wheel | Name | Focus |
|---|---|---|
| 🔭 Thinking Wheel | `think` | Exploration, strategy, ticket generation |
| ⚙️ Execution Wheel | `exec` | One-ticket-at-a-time implementation via Claude Code |

The two wheels share state through the ticket queue (`doc/tickets/`) and the audit log (`logs/ralph-loop.audit.jsonl`). Neither wheel is aware of the other at runtime; coordination is entirely through files on disk.

---

## Thinking Wheel

### Responsibilities

- Scan target project(s) with `starwheel-scanner.mjs` and `starwheel-recommend.mjs`
- Read existing tickets, audit logs, and scanner/recommendation artifacts
- Write planning files (`doc/`, not target project code)
- Generate or update tickets in `doc/tickets/`
- Maintain the project roadmap and strategy notes
- Decide ticket priority by setting the `priority:` field in ticket front-matter

### Allowed Tools

| Category | Examples |
|---|---|
| Search & read | Glob, Grep, Read, starwheel-scanner, starwheel-recommend |
| Queue inspection | `ralph-loop.mjs status`, `ralph-loop.mjs next-ticket` |
| Planning writes | Write/Edit files under `doc/` in the queue repo |
| Ticket generation | `bin/ticket-generator.mjs`, direct `.md` creation |

### Explicitly Prohibited

- Editing files in the target project (`/Users/sirius.chen/Projects/方舟号` or any other work repo)
- Running `ralph-loop.mjs once` / `ralph-loop.mjs loop`
- Pushing to remotes or sending network requests
- Modifying audit logs or ticket statuses (only the execution wheel does that)

### Inputs

- Scanner report JSON (`artifacts/scanner-report*.json` or live `--root`)
- Recommendation report (`artifacts/recommend-report*.json`)
- Current ticket queue state (from `doc/tickets/`)
- Audit log (read-only for analysis)

### Outputs

- New or updated ticket `.md` files under `doc/tickets/`
- Planning / architecture documents under `doc/`
- Optional: updated `starwheel-queue-draft.mjs` recommendation artifacts

### State Handoff to Execution Wheel

The thinking wheel signals readiness by writing a ticket with `status: open` and a numeric `priority:`. The execution wheel picks up the highest-priority open ticket automatically on the next `ralph-loop.mjs once` invocation.

---

## Execution Wheel

### Responsibilities

- Select the highest-priority open ticket via `ralph-loop.mjs next-ticket`
- Implement exactly one ticket end-to-end through `claude -p <prompt>` (Claude Code)
- Run targeted validation (`npm test`, `git diff --check`)
- Update only the completed ticket's `status:` to `done`
- Append `claude-start` and `claude-finish` entries to the audit log

### Allowed Tools

| Category | Examples |
|---|---|
| Read anything | Glob, Grep, Read, git status |
| Edit target files | Files scoped by the active ticket only |
| Run tests | `npm test`, `node --test` |
| Queue updates | Edit the completed ticket `.md` front-matter |
| Audit append | `appendFileSync` to `logs/ralph-loop.audit.jsonl` |

### Explicitly Prohibited

- Starting a second ticket in the same run
- Pushing to remotes
- Modifying files outside the queue repo and the target work repo
- Marking tickets done without passing validation

### Inputs

- Active ticket (from `ralph-loop.mjs next-ticket`)
- Claude Code prompt (built by `ralph-loop.mjs buildPrompt`)
- Audit log (append-only)

### Outputs

- Changed files in the target project and/or queue repo (scoped to the ticket)
- `status: done` in the completed ticket front-matter
- `claude-start` + `claude-finish` entries in the audit log (exitCode 0 = success)

### Completion Criteria

A ticket is complete only when:
1. `claude-finish.exitCode === 0` in the audit log
2. `npm test` passes in the queue repo
3. The ticket's `status:` front-matter field is `done`

---

## Scheduling / Mode Decision

| Situation | Recommended Mode |
|---|---|
| No open tickets remain | **Thinking-only** — scan, plan, generate new tickets |
| Open tickets exist, last exec passed | **Execution-only** — run `ralph-loop.mjs once` |
| Open tickets exist but are stale / poorly scoped | **Think first, then exec** — refine tickets before executing |
| New project added to `/Users/sirius.chen/Projects` | **Thinking-only** — scan and draft initial tickets |
| Audit log shows consecutive exec failures | **Thinking-only** — diagnose, update or close failing ticket |
| Batch catch-up after a pause | **Both** — run thinking first, then `ralph-loop.mjs loop` |

### When to run thinking-only

- After adding or removing projects
- When the ticket queue is empty
- When roadmap priorities need re-evaluation
- Diagnosis mode after execution failures

### When to run execution-only

- Regular relay loop cadence (happy path)
- CI-style automated runs
- When the thinking wheel has already produced a verified, prioritized ticket queue

### When to run both in sequence

- Weekly or milestone reviews: think → exec → think (audit) → exec
- After a long pause where the project state has drifted

---

## Safety Boundaries

| Constraint | Applies To |
|---|---|
| No remote pushes | Both wheels |
| No network requests | Both wheels |
| No touching P002 business docs | Both wheels |
| No editing target project code | Thinking wheel only |
| No starting a second ticket per run | Execution wheel only |
| All changes must be reversible (small diffs) | Both wheels |
| Ticket status update only after passing tests | Execution wheel only |

---

## Diagram

```
┌─────────────────────────────────────────────────────────┐
│                  Queue Repository                        │
│                                                          │
│  ┌──────────────────────┐    ┌────────────────────────┐  │
│  │   🔭 THINKING WHEEL  │    │  ⚙️ EXECUTION WHEEL    │  │
│  │                      │    │                        │  │
│  │  scan → recommend    │    │  next-ticket →         │  │
│  │  analyse → plan      │    │  claude -p <prompt>    │  │
│  │  write doc/tickets/  │    │  npm test              │  │
│  │                      │    │  update ticket status  │  │
│  └──────────┬───────────┘    └───────────┬────────────┘  │
│             │  writes tickets             │ reads tickets  │
│             ▼                            ▼               │
│         doc/tickets/           logs/ralph-loop.audit.jsonl│
└─────────────────────────────────────────────────────────┘
         │                                 │
         │ (thinking: read-only)           │ (exec: writes target files)
         ▼                                 ▼
  /Users/sirius.chen/Projects/方舟号  (target work repo)
```

---

## Run-Mode Helper (`starwheel-run-mode.mjs`)

`bin/starwheel-run-mode.mjs` is a local CLI that surfaces the dual-wheel mode
selection as a human-readable or machine-readable report. It reads queue state
and the audit log locally — no network or Claude Code invocation occurs unless
you explicitly request an execution dry-run.

### Modes

| Mode | Behaviour |
|---|---|
| `thinking` | Read/write planning only. Inspects the queue and prints the recommended planning action. **Never** calls `ralph-loop.mjs once` or touches target project files. |
| `execution` | Reports the exact command to run the next open ticket via `ralph-loop.mjs once`. Supports `--dry-run` to print the Claude prompt without executing. |
| `auto` _(default)_ | Picks `execution` when an open ticket exists; falls back to `thinking` when the queue is empty or fully done. |

### Usage

```sh
# Default (auto mode, human text)
node bin/starwheel-run-mode.mjs

# Explicit modes
node bin/starwheel-run-mode.mjs thinking
node bin/starwheel-run-mode.mjs execution

# Machine-readable JSON
node bin/starwheel-run-mode.mjs --json

# Execution dry-run: print the ralph-loop prompt without invoking Claude
node bin/starwheel-run-mode.mjs execution --dry-run
```

### Relationship to the dual-wheel architecture

The run-mode helper is a **read-only advisor** for the thinking wheel and a
**safe entry point** for the execution wheel. It does not replace
`ralph-loop.mjs once`; it wraps it so operators can inspect mode decisions
before committing to a full execution run.

---

## Planning Candidate Helper (`starwheel-planning-candidate.mjs`)

When the queue is empty (or before starting a new planning cycle), use
`bin/starwheel-planning-candidate.mjs` to surface 1–3 concrete next-ticket
candidates for the thinking wheel.

The helper is **read-only**: it inspects local project signals via the
existing scanner/recommend pipeline and prints candidate titles, rationale,
safety notes, and suggested verification commands. It never creates tickets or
writes files.

### Usage

```sh
# Human-readable output (default, up to 3 candidates)
node bin/starwheel-planning-candidate.mjs

# Limit to 1–3 candidates
node bin/starwheel-planning-candidate.mjs --limit=1

# Read from a previously-generated scanner report instead of a live scan
node bin/starwheel-planning-candidate.mjs --input=artifacts/scanner-report.json

# Machine-readable JSON (useful for automation)
node bin/starwheel-planning-candidate.mjs --json

# Full example: live scan of a custom root in JSON mode
node bin/starwheel-planning-candidate.mjs --root=/Users/sirius.chen/Projects --json
```

### What it skips

- **P002** projects are always excluded (business/commercialisation work).
- **Avoid-category** projects (too small, no structure, doc-only) are skipped.
- The `--limit` flag is clamped to 1–3 so output stays focused.

### Output fields

| Field | Description |
|---|---|
| `rank` | Candidate position (1-based) |
| `project` | Project directory name |
| `category` | `good` or `caution` |
| `score` | Scanner score |
| `rationale` | One-sentence suitability summary |
| `candidateTitle` | Suggested next-ticket title |
| `safetyNote` | Read-only / P002-exclusion / gap reminders |
| `verifyCommands` | Shell commands to validate before creating a ticket |

### When to use this helper

Use it at the start of a thinking-wheel run whenever the queue is empty or
you need fresh planning candidates. Pass its `candidateTitle` suggestions to
`bin/ticket-generator.mjs` or create a ticket file manually after reviewing
the rationale and safety notes.

---

*This document is maintained in the queue repository. Do not modify the target project directly from the thinking wheel.*
