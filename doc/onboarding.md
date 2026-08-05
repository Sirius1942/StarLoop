# StarLoop Onboarding Guide

This guide takes you from a fresh clone to your first ticket executing successfully.

---

## Prerequisites

| Requirement | Check |
|-------------|-------|
| Node.js ≥ 18 | `node --version` |
| Claude Code CLI | `claude --version` |
| Git | `git --version` |

Install Claude Code if you haven't: [docs.anthropic.com/en/docs/claude-code](https://docs.anthropic.com/en/docs/claude-code)

---

## Step 1 — Clone and Verify

```sh
git clone <repo-url>
cd StarLoop
```

There are no runtime dependencies, so no `npm install` is needed. Just verify the tests pass:

```sh
npm test
# Expected: all tests pass, 0 fail
```

If tests fail, check your Node.js version (`node --version` should be ≥ 18).

---

## Step 2 — Understand the Folder Structure

```
doc/tickets/    ← task queue (Markdown files you read/write)
logs/           ← audit log written by ralph-loop (gitignored)
bin/            ← CLI tools
```

The queue starts empty. You'll add tickets in Step 3.

---

## Step 3 — Create Your First Ticket

```sh
node bin/ticket-generator.mjs \
  --title="Add README to my project" \
  --priority=10 \
  --requirements="Create a clear README.md for the project."
```

This creates `doc/tickets/001-add-readme-to-my-project.md`. Open it and review:

```yaml
---
id: 001-add-readme-to-my-project
status: open
priority: 10
---

# Add README to my project

## Requirements
Create a clear README.md for the project.

## Completion Evidence
...
```

You can edit the ticket freely — add more context, change priority, add a `## Completion Evidence` section explaining how Claude should verify success.

**Ticket language convention**: new tickets default to Chinese for the title and requirements body — `bin/ticket-generator.mjs`'s built-in section headings are `## 需求` / `## 完成证据`, and `bin/starwheel-recommend.mjs`'s auto-suggested titles are in Chinese too. This example uses English only to keep the walkthrough readable for this guide; existing English tickets are not required to be rewritten.

---

## Step 4 — Check Queue Status

```sh
node bin/ralph-loop.mjs status --json
```

Output:
```json
{
  "openCount": 1,
  "doneCount": 0,
  "nextTicket": "doc/tickets/001-add-readme-to-my-project.md",
  "hasActiveLock": false,
  "lastAuditEntry": null
}
```

- `openCount > 0` and `hasActiveLock: false` means you're ready to execute.
- `nextTicket` shows which ticket will be picked next (highest priority).

---

## Step 5 — Preview Without Executing

Before running for real, preview the prompt that will be sent to Claude:

```sh
node bin/ralph-loop.mjs once --dry-run
```

This prints the full prompt without invoking Claude. Review it to make sure it describes your intent correctly.

---

## Step 6 — Execute the Ticket

```sh
node bin/ralph-loop.mjs once
```

StarLoop will:
1. Select the highest-priority open ticket
2. Build a prompt with your task and safety rules
3. Invoke `claude -p "<prompt>"`
4. Stream Claude's output to your terminal
5. Append `claude-start` and `claude-finish` entries to `logs/ralph-loop.audit.jsonl`
6. Claude Code should mark the ticket `status: done` and run `npm test`

Exit code `0` = success. See the [exit code table](../README.md#exit-codes) for other codes.

---

## Step 7 — Check the Audit Log

```sh
node bin/audit-summary.mjs --last=5
```

Shows the last 5 audit entries:
```
[2026-06-22T12:00:00Z] claude-start  ticket=001-add-readme-to-my-project
[2026-06-22T12:01:30Z] claude-finish  ticket=001-add-readme-to-my-project  exitCode=0
```

Or in JSON:
```sh
node bin/audit-summary.mjs --last=5 --json
```

---

## Step 8 — Check Ticket Completion

```sh
node bin/check-completion.mjs 001 --json
```

Returns a structured pass/fail result showing which criteria were met.

---

## Adding Your Own Project as a Target

By default, Claude Code is limited to modifying files inside this queue repository. To allow it to also edit files in another project:

**Option A — Config file (recommended):**

```sh
cp starloop.config.example.mjs starloop.config.mjs
```

Edit `starloop.config.mjs`:
```js
export default {
  extraAllowedPaths: [
    '/path/to/your/project',
  ],
};
```

**Option B — Environment variable:**
```sh
STARLOOP_EXTRA_PATHS=/path/to/your/project node bin/ralph-loop.mjs once
```

After setting this, your tickets can include instructions like:
```markdown
## Requirements
In /path/to/your/project, create a README.md with...
```

---

## Running Multiple Tickets in Sequence

```sh
# Run up to 5 tickets, pausing 10 seconds between each
node bin/ralph-loop.mjs loop --max-runs=5 --sleep=10
```

The loop stops early if any ticket fails (exit code ≠ 0).

---

## Running on Multiple Machines with StarWatch (Optional)

If you run StarLoop on more than one machine, **StarWatch** (a separate,
sibling project — see `doc/design-traceability-and-control-center.md` Part 2
for the design, and StarWatch's own README for setup) lets every machine
report its queue status and audit log to one place, and
lets you approve sensitive tickets from a single browser tab regardless of
which machine raised them. This is entirely optional — StarLoop works fully
offline without it.

**On the StarWatch machine** (run once, anywhere on your network):
```sh
npm start --prefix path/to/StarWatch
# or directly: node path/to/StarWatch/server/bin/starwatch-server.mjs --port=4173
# same-machine only by default; to accept other machines on your LAN see
# StarWatch's README for the --host/--admin-token requirement
```

**On each StarLoop worker:**
```sh
cp starloop.config.example.mjs starloop.config.mjs
# edit starloop.config.mjs: starwatch: { url: 'http://<starwatch-host>:4173' }

node bin/starwatch-reporter.mjs register
node bin/starwatch-reporter.mjs sync
```

Run `sync` on a schedule (e.g. from the same cron/loop wrapper that calls
`ralph-loop.mjs loop`) to keep status current and to pick up approval
decisions.

**Gating a ticket on human approval**, add to its front-matter:
```yaml
requiresApproval: true
```
The scheduler skips this ticket (leaving the rest of the queue running
normally) until `sync` reports back an `approved` decision made through
StarWatch's `/approvals` page. If StarWatch is never configured, a
`requiresApproval: true` ticket stays skipped forever — this is a deliberate
fail-closed default, not a bug.

**If a ticket is denied** instead of approved, it also stays skipped (denying
never auto-executes anything), but the denial is surfaced rather than looking
like an ordinary pending approval: `status --json` reports it separately via
`deniedCount`, and `starwatch-reporter.mjs sync` appends an `approval-denied`
entry to `logs/ralph-loop.audit.jsonl` the first time it observes the
decision. Revise or `skip` the ticket by hand once you see it denied — nothing
retries it automatically.

---

## Common Failure Modes

**Exit code 1 — no ticket found**
- Check `status --json`: is `openCount` > 0?
- Is there an active lock? (`hasActiveLock: true` means a worker holds the queue)
- All tickets may already be `done` or `skip`

**Exit code 2 — Claude sub-process failed**
- Run `node bin/audit-summary.mjs --last=1 --json` to see the stderr preview
- Check if `claude --version` works in your terminal
- The ticket is still `open`; fix the issue and run `once` again

**Ticket not marked done after execution**
- Claude Code marks tickets done — if it didn't, the task may not have passed `npm test`
- Check the audit log for the `claude-finish.exitCode`
- Review Claude's output for errors

---

## Using the Thinking Wheel (Planning)

The thinking wheel helps you discover *what* to work on. It scans your projects and suggests ticket titles.

```sh
# Scan a directory of projects and rank them
node bin/starwheel-scanner.mjs --root=/path/to/projects --json > /tmp/scan.json

# Generate recommendations from the scan
node bin/starwheel-recommend.mjs --input=/tmp/scan.json --json

# Get the top 3 planning candidates
node bin/starwheel-planning-candidate.mjs --input=/tmp/scan.json --limit=3

# Auto-generate ticket files from recommendations
node bin/starwheel-planning-batch-preview.mjs --input=/tmp/scan.json --write
```

After generating tickets, go back to Step 5 and execute them with the execution wheel.

---

## For AI Agents

See [doc/starloop-skill.md](starloop-skill.md) for the machine-readable skill reference. It contains:
- JSON output contracts for all commands
- The recommended 3-step calling flow
- Exit code semantics and recovery actions
- Prohibited scenarios
