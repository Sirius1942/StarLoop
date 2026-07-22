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
{ "name": "starloop" }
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
  "rootDir": "/path/to/your/workspace/starloop",
  "assignee": null,
  "queue": { "name": "starloop" },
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

## `deniedCount` (additive field)

`status --json` also exposes `deniedCount`: the subset of `awaitingApprovalCount`
whose approval gate was explicitly **denied** (as opposed to simply not yet
decided). A denied ticket keeps `awaitingApproval: true` and stays gated —
denying an approval does not auto-transition the ticket to `skip` or any other
status; it's a signal for a human or the thinking wheel to revisit the ticket.
`deniedCount` exists so a denied ticket doesn't sit silently indistinguishable
from "still pending" — see `.starwatch/approvals-cache.json`'s `status` field
and the `approval-denied` audit event `starwatch-reporter.mjs` appends when it
first observes a denial. This is additive — `schemaVersion: "1"` is unaffected.

## Relationship to the audit log's `traceId` field

`status --json`'s `lastAuditEntry` is a passthrough of whatever the audit log's
last line contains — it is not a separate contract. As of the trace-id work in
`doc/design-traceability-and-control-center.md` Part 1, every `claude-start`/
`claude-finish`/`thinking-start`/`thinking-finish` audit entry additionally
carries `traceId` (a ULID, unique per engine invocation), `engine` (currently
always `"claude-code"`), and `workerId` (machine label, `RALPH_WORKER_ID` or
hostname). These are additive fields — this document's `schemaVersion: "1"`
contract is unaffected; consumers that don't know about `traceId` can keep
ignoring it.

## Control-plane consumption guide

A future control plane should:

1. Parse the JSON from stdout of `./bin/ralph-loop.mjs status [--assignee=<id>]`.
2. Read `schemaVersion` first. If it is not `"1"`, treat the payload as unknown and skip processing.
3. Use `counts` for dashboard aggregations — do not recount from `tickets`.
4. Use `nextTicket` to dispatch work — it already applies assignee-lock filtering.
5. Use `auditLog` to locate the JSONL file for post-run evidence (`claude-finish.exitCode`).
6. Never rely on the order of keys within a ticket row; use field names.
