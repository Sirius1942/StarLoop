# StarLoop

**StarLoop** is an AI-driven task queue execution engine built on a *dual-wheel architecture*:

- 🔭 **Thinking Wheel** — scans your projects, drafts strategy, generates task tickets
- ⚙️ **Execution Wheel** — picks the next open ticket and executes it via `claude -p` (Claude Code CLI)

Queue state is shared between the two wheels through `doc/tickets/` (Markdown files) and `logs/ralph-loop.audit.jsonl` (append-only JSONL audit log).

---

## Quick Start

```sh
# 1. Prerequisites: Node.js ≥ 18, Claude Code CLI installed
#    Install Claude Code: https://docs.anthropic.com/en/docs/claude-code

# 2. Clone and install
git clone <your-fork-or-this-repo>
cd StarLoop
npm install   # no external dependencies — installs nothing, just validates

# 3. Verify everything works
npm test      # should show all tests passing

# 4. Create your first ticket
node bin/ticket-generator.mjs --title="My first task" --priority=10

# 5. Check queue status
node bin/ralph-loop.mjs status --json

# 6. Preview what would happen (no Claude invoked)
node bin/ralph-loop.mjs once --dry-run

# 7. Execute the ticket
node bin/ralph-loop.mjs once
```

For a complete walkthrough, see **[doc/onboarding.md](doc/onboarding.md)**.

---

## Core Concepts

### Tickets (`doc/tickets/NNN-slug.md`)

Each ticket is a Markdown file with YAML front-matter:

```yaml
---
id: 001-my-first-task
status: open          # open | done | skip
priority: 10          # higher number = executed first
assignee: worker-01   # optional — lock a ticket to a specific worker
---

# My First Task

## Requirements
What needs to be done.

## Completion Evidence
How to verify the task is complete.
```

### Execution Flow

```
ralph-loop once
  ├─ read doc/tickets/*.md
  ├─ select highest-priority open ticket
  ├─ build a prompt describing the task and safety rules
  ├─ invoke: claude -p "<prompt>"
  ├─ append claude-start / claude-finish to audit log
  └─ Claude Code marks the ticket done if validation passes
```

### Exit Codes

`ralph-loop.mjs once` and `loop` return exit codes that agents can act on:

| Code | Meaning | Agent action |
|------|---------|--------------|
| `0` | Ticket executed successfully | Continue — pick next ticket |
| `1` | No actionable ticket (queue empty or all locked) | Stop — no work available |
| `2` | Claude sub-process failed | Inspect audit log; retry after delay |
| `3` | Lock conflict | Back off, check `status --json` for `hasActiveLock` |

---

## Configuration

StarLoop works out of the box with zero configuration. For customisation, copy the example config:

```sh
cp starloop.config.example.mjs starloop.config.mjs
# Edit starloop.config.mjs to add extraAllowedPaths, excludePattern, etc.
```

Key environment variables:

| Variable | Purpose | Default |
|----------|---------|---------|
| `STARLOOP_PROJECTS_ROOT` | Root dir for project scanning (thinking wheel) | `cwd` |
| `STARLOOP_EXTRA_PATHS` | Colon-separated paths Claude may also modify | _(none)_ |
| `STARLOOP_EXCLUDE_PATTERN` | Regex to exclude projects from recommendations | _(none)_ |
| `RALPH_ASSIGNEE` | Worker identity for ticket locking | _(none)_ |
| `RALPH_AUDIT_LOG` | Override audit log path | `logs/ralph-loop.audit.jsonl` |
| `RALPH_WORKER_ID` | Machine label recorded on every audit entry | `os.hostname()` |
| `STARWATCH_URL` | StarWatch server URL for multi-machine reporting (see below) — **optional, all variables below only matter if this is set** | _(none — reporter disabled)_ |
| `STARWATCH_WORKER_ID` | Worker identity used when registering/reporting to StarWatch | `RALPH_WORKER_ID` → `os.hostname()` |
| `STARWATCH_STATE_DIR` | Where `starwatch-reporter.mjs` keeps its local state (`state.json`, `approvals-cache.json`) | `.starwatch/` |
| `STARWATCH_APPROVALS_CACHE` | Override path to the approvals cache file `ralph-loop.mjs`'s approval gate reads | `.starwatch/approvals-cache.json` |

---

## CLI Reference

### Execution Wheel

```sh
node bin/ralph-loop.mjs status [--json] [--compact]
node bin/ralph-loop.mjs next-ticket [--json]
node bin/ralph-loop.mjs once [--dry-run] [--assignee=<id>]
node bin/ralph-loop.mjs loop [--max-runs=3] [--sleep=5]
```

### Thinking Wheel (Planning)

```sh
# Scan projects and rank candidates
node bin/starwheel-scanner.mjs --root=<path> [--json]

# Get planning recommendations
node bin/starwheel-recommend.mjs [--input=report.json | --root=<path>] [--json]

# List top planning candidates
node bin/starwheel-planning-candidate.mjs [--limit=3] [--json]

# Auto-select run mode (thinking vs execution)
node bin/starwheel-run-mode.mjs [thinking|execution|auto] [--dry-run] [--json]
```

### Ticket Management

```sh
node bin/ticket-generator.mjs --title="..." [--priority=10] [--requirements="..."]
node bin/check-completion.mjs <ticketId> [--json]
node bin/audit-summary.mjs [--last=20] [--event=claude-finish] [--json]
```

---

## Multi-Machine Monitoring & Approval (StarWatch)

If you run StarLoop on more than one machine, **StarWatch** (a separate,
sibling project) lets every worker report its queue status and audit log to
one place, and lets you approve sensitive tickets from a single browser tab
regardless of which machine raised them. This is entirely optional — every
`ralph-loop.mjs` command still makes zero network calls; only the reporter
below does.

```sh
# Add to a ticket's front-matter to require human sign-off before it runs:
requiresApproval: true

# Report this worker's status/audit log to StarWatch and pull back decisions:
node bin/starwatch-reporter.mjs register   # one-time
node bin/starwatch-reporter.mjs sync       # run on a schedule
```

See **[doc/design-traceability-and-control-center.md](doc/design-traceability-and-control-center.md)** for the full design (traceIds, the worker↔center protocol, the approval gate) and the "Running on Multiple Machines with StarWatch" section of **[doc/onboarding.md](doc/onboarding.md)** for setup steps.

---

## For AI Agents

StarLoop exposes a machine-readable interface for AI agents. See **[doc/starloop-skill.md](doc/starloop-skill.md)** for the full skill reference including:

- Standard 3-step calling flow
- JSON output contracts for all commands
- Exit code semantics and agent actions
- Lock/concurrency behaviour
- Prohibited scenarios

---

## Architecture

The dual-wheel architecture separates **planning** (read-only, strategic) from **execution** (one ticket at a time, targeted changes). See **[doc/starwheel-dual-wheel-architecture.md](doc/starwheel-dual-wheel-architecture.md)** for the full design.

---

## Development

```sh
npm test                    # run all tests (Node.js built-in test runner)
node bin/ralph-loop.mjs help   # show CLI help
```

- No TypeScript, no build step — pure Node.js ESM (`.mjs`)
- Zero runtime dependencies
- Tests use Node.js built-in `--test` runner

---

## Completion Rule

A ticket is **only** considered complete when all conditions are met:

1. Executed via `./bin/ralph-loop.mjs once` (invokes `claude -p <prompt>`)
2. `logs/ralph-loop.audit.jsonl` contains matching `claude-start` and `claude-finish` entries
3. `claude-finish.exitCode` is `0`
4. Ticket `status` changed from `open` to `done`
5. `npm test` passes

Manual edits to a ticket file do not constitute completion.

---

## License

MIT
