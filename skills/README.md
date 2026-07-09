# skills/

This directory contains extracted skills from completed StarLoop tickets.
Each skill is stored in `skills/<slug>/SKILL.md` using agentskills.io format.

## Directory Layout

```
skills/
├── README.md               ← this file
└── <slug>/
    └── SKILL.md            ← skill definition (YAML front-matter + body)
```

## SKILL.md Format

```markdown
---
name: <short name, ≤64 chars>
description: <one-sentence summary, ≤1024 chars>
version: 1
created_from: <ticket-id>
created_at: <ISO 8601 timestamp>
---

## Context

When to apply this skill and what problem it solves.

## Steps

1. ...
2. ...

## Verification

How to confirm the skill was applied correctly.
```

## How Skills Are Created

Run `bin/skill-review.mjs` after a ticket is completed.
It reads the most recent audit log entry + ticket body, asks Claude to judge
whether a reusable skill can be extracted, and writes `skills/<slug>/SKILL.md`
if the answer is yes.

```sh
# Review the most recently completed ticket
node bin/skill-review.mjs

# Review a specific ticket
node bin/skill-review.mjs --ticket-id=001-add-skills-directory

# Dry-run: print the prompt without invoking Claude
node bin/skill-review.mjs --dry-run
```
