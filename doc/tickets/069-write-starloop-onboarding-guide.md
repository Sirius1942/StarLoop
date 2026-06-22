---
id: 069-write-starloop-onboarding-guide
status: done
priority: 40
---

# Write StarLoop Onboarding Guide

## Requirements

Create `doc/onboarding.md` that helps a new developer or AI agent get started
with StarLoop on a fresh machine:

1. Prerequisites (Node.js version, git)
2. Initial setup (`npm install`, verify `npm test` passes)
3. Queue initialization (how to create the first tickets)
4. Running the first ticket (`ralph-loop.mjs once --dry-run`)
5. Understanding the audit log output
6. Common failure modes and how to recover

The guide should reference `doc/starloop-skill.md` for the agent-facing interface
and link to the architecture docs in `doc/`.

## Completion Evidence

- `doc/onboarding.md` exists and is > 1KB
- All command examples are tested with `--dry-run` or safe variants
- `npm test` passes
