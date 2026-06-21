# Starwheel Status JSON Contract

`./bin/ralph-loop.mjs status` emits a single JSON object to stdout. This document
is the stable control-plane contract for Stage 2 private-team consumers.

## Top-level keys

| Key             | Type            | Notes                                              |
|-----------------|----------------|----------------------------------------------------|
| `schemaVersion` | `string`        | Incremented on breaking changes. Currently `"1"`.  |
| `rootDir`       | `string`        | Absolute path to the queue repository root.        |
| `assignee`      | `string\|null`  | Value of `--assignee` flag; `null` when absent.    |
| `queue`         | `object`        | Queue metadata (see below).                        |
| `counts`        | `object`        | Ticket totals (see below).                         |
| `tickets`       | `array`         | Stable ticket rows (see below). *(backward-compat)*|
| `nextTicket`    | `string\|null`  | Relative path of next actionable ticket, or null.  *(backward-compat)*|
| `auditLog`      | `string`        | Relative path to the JSONL audit log. *(backward-compat)*|
| `generatedAt`   | `string`        | ISO 8601 timestamp of when the output was produced.|

### `queue` object

```json
{ "name": "ark-autobots-loop" }
```

`name` is read from `package.json`. Falls back to `"unknown"` if unavailable.

### `counts` object

```json
{ "total": 49, "open": 1, "done": 47, "other": 1 }
```

`other` captures any status that is neither `open` nor `done` (e.g. `blocked`).

### Ticket row fields

Each entry in `tickets` has stable fields:
`id`, `status`, `priority`, `assignee`, `lockOwner`, `lockedAt`, `lockStale`, `path`.

## Example output

```json
{
  "schemaVersion": "1",
  "rootDir": "/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace/ark-autobots-loop",
  "assignee": null,
  "queue": { "name": "ark-autobots-loop" },
  "counts": { "total": 49, "open": 1, "done": 47, "other": 1 },
  "tickets": [
    {
      "id": "049",
      "status": "open",
      "priority": 10,
      "assignee": null,
      "lockOwner": null,
      "lockedAt": null,
      "lockStale": false,
      "path": "doc/tickets/049-standardize-starwheel-status-json-contract.md"
    }
  ],
  "nextTicket": "doc/tickets/049-standardize-starwheel-status-json-contract.md",
  "auditLog": "logs/ralph-loop.audit.jsonl",
  "generatedAt": "2026-06-21T12:00:00.000Z"
}
```

## Control-plane consumption guide

A future control plane should:

1. Parse the JSON from stdout of `./bin/ralph-loop.mjs status [--assignee=<id>]`.
2. Read `schemaVersion` first. If it is not `"1"`, treat the payload as unknown and skip processing.
3. Use `counts` for dashboard aggregations — do not recount from `tickets`.
4. Use `nextTicket` to dispatch work — it already applies assignee-lock filtering.
5. Use `auditLog` to locate the JSONL file for post-run evidence (`claude-finish.exitCode`).
6. Never rely on the order of keys within a ticket row; use field names.
