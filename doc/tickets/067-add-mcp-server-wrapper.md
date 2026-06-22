---
id: 067-add-mcp-server-wrapper
status: open
priority: 60
---

# Add MCP Server Wrapper for StarLoop

## Requirements

Create `bin/starloop-mcp-server.mjs` that exposes StarLoop's queue operations as
MCP (Model Context Protocol) tools, allowing any MCP-compatible AI agent to use
StarLoop as a skill without shell access:

- `get_queue_status` → calls `ralph-loop.mjs status --json`
- `get_next_ticket` → calls `ralph-loop.mjs next-ticket --json`
- `execute_next_ticket` → calls `ralph-loop.mjs once --dry-run` (safe default)
- `create_ticket` → calls `ticket-generator.mjs`
- `get_audit_summary` → calls `audit-summary.mjs`

The server should expose a `--dry-run` mode and follow the safety boundaries
documented in `doc/starloop-skill.md`.

## Completion Evidence

- `bin/starloop-mcp-server.mjs` exists
- MCP tools list includes all 5 tool definitions
- Each tool returns JSON matching the corresponding CLI output schema
- `npm test` passes
