# StarLoop — Claude Code Project Guide

## Project Overview

**StarLoop is a framework** (harness / reference CLI), not a business loop instance.
Concrete loops (devloop, testloop, …) are **independent projects** that call
`bin/ralph-loop.mjs` with their own config/tickets/logs. See StarRod
`.pb/design/starloop-framework-vs-instance.md`.

Dual-wheel contract:
- 🔭 **Thinking Wheel**: scans projects, builds strategy, generates task tickets
- ⚙️ **Execution Wheel**: executes one ticket at a time by invoking an engine CLI
  (prefer: `codex exec` → `claude -p` → `codebuddy -p -y`; override via
  `config.engine` / `RALPH_ENGINE` / `--engine=`)

Instance queue state: `<instance>/doc/tickets/` + `<instance>/logs/ralph-loop.audit.jsonl`.

## Project Structure

```
StarLoop/
├── bin/               # CLI tools (.mjs, Node ESM)
│   ├── ralph-loop.mjs             # Main entry: status / next-ticket / once / loop
│   ├── starwheel-*.mjs            # Planning, scanning, preview, dual-wheel mode tools
│   ├── ticket-generator.mjs       # Ticket creation
│   ├── audit-*.mjs                # Audit log CLI tools
│   └── ...
├── doc/
│   ├── tickets/       # Task tickets — Markdown with YAML front-matter
│   ├── onboarding.md  # Getting started guide
│   ├── starloop-skill.md          # AI agent skill reference
│   └── *.md / zh/     # Architecture docs (bilingual)
├── logs/
│   └── ralph-loop.audit.jsonl    # Execution audit log (append-only)
├── tests/             # Node built-in test runner (*.test.js)
├── starloop.config.example.mjs   # Config template (copy to starloop.config.mjs)
└── package.json       # name: starloop, type: module
```

## Common Commands

```sh
# Queue status
npm run ralph:status
node bin/ralph-loop.mjs status --json

# Next open ticket
node bin/ralph-loop.mjs next-ticket --json

# Execute one ticket (invokes claude -p)
npm run ralph:once
node bin/ralph-loop.mjs once --dry-run   # print prompt without executing

# Batch loop execution
npm run ralph:loop
node bin/ralph-loop.mjs loop --max-runs=5

# Run tests
npm test

# Planning tools (thinking wheel)
node bin/starwheel-run-mode.mjs          # auto-decide: thinking / execution
node bin/starwheel-planning-candidate.mjs   # list planning candidates
```

## Ticket Format

Tickets live in `doc/tickets/NNN-slug.md` with YAML front-matter:

```yaml
---
id: NNN-slug
status: open | done | skip
priority: 10          # higher = executed first
assignee: <worker-id> # optional — lock to specific worker
lockOwner: <id>       # optional, auto-expires after 1 hour
lockedAt: <ISO time>
---
```

The execution wheel processes only `status: open` tickets, sorted by priority descending.

## Development Conventions

- **Language**: Node.js ESM (`.mjs`), no TypeScript
- **Tests**: Node built-in `--test`, files in `tests/`, run `npm test`
- **Code style**: match existing files — comment density and naming as in `bin/ralph-loop.mjs`
- **Write targets**: only `doc/`, `bin/`, `tests/` — never write to `logs/` (runtime appends)
- **isMain guard**: all bin files use `fileURLToPath(import.meta.url) === resolve(process.argv[1])` to prevent side-effects on import

## Configuration

Copy `starloop.config.example.mjs` → `starloop.config.mjs` (gitignored) to set:
- `extraAllowedPaths` — additional paths Claude may modify
- `extraSafetyRules` — additional safety bullets appended to the prompt
- `excludePattern` — regex to exclude projects from planning recommendations

Environment variable overrides: `STARLOOP_PROJECTS_ROOT`, `STARLOOP_EXTRA_PATHS`, `STARLOOP_EXCLUDE_PATTERN`.

## Safety Boundaries

- No `git push` to remotes
- No network requests
- No modification of files outside the queue repository (unless `extraAllowedPaths` is set)
- Execution wheel: one ticket per run
- A ticket is only marked `done` after `npm test` passes

## Remote Repository

Update this section after forking:

```
origin: https://your-git-host.example.com/your-org/starloop.git
```
