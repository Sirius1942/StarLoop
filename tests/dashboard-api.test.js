/**
 * Tests for the ralph-loop CLI contracts consumed by the Dashboard API.
 *
 * All tests run against the real ticket queue (doc/tickets/) using spawnSync.
 * They verify the shape of outputs that the dashboard and tooling depend on,
 * not the values — values vary as tickets are added/completed.
 *
 * Coverage:
 *   1. status --json includes: openCount, doneCount, blockedCount,
 *      awaitingApprovalCount, deniedCount, nextTicket, hasActiveLock,
 *      lastAuditEntry, plus instanceRoot/frameworkRoot/queueName (see
 *      .pb/design/starloop-framework-vs-instance.md)
 *   2. graph (pretty) → valid JSON with nodes[] and edges[] arrays
 *   3. graph --compact → same JSON on a single line
 *   4. Each graph node has: id, status, priority, blocked, cycle, deps,
 *      requiresApproval, awaitingApproval, approvalDenied, title
 *   5. Each graph edge has: from, to
 *   6. All node IDs referenced in edges exist in the nodes array
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root      = join(__dirname, '..');
const cli       = join(root, 'bin', 'ralph-loop.mjs');

function runCLI(args) {
  return spawnSync('node', [cli, ...args], {
    encoding: 'utf8',
    cwd: root,
  });
}

// ── 1. status --json field contract ──────────────────────────────────────────

describe('dashboard-api: status --json', () => {
  let parsed;

  function getStatus() {
    if (parsed) return parsed;
    const result = runCLI(['status', '--json']);
    assert.equal(result.status, 0, `status --json exited ${result.status}: ${result.stderr}`);
    parsed = JSON.parse(result.stdout.trim());
    return parsed;
  }

  it('exits 0 and emits valid JSON', () => {
    const result = runCLI(['status', '--json']);
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const out = JSON.parse(result.stdout.trim());
    assert.ok(out !== null && typeof out === 'object');
  });

  it('includes required status fields plus instance identity', () => {
    // Mirrors tests/status-json-flag.test.js — status --json also carries
    // instanceRoot/frameworkRoot/queueName (framework vs instance, see
    // .pb/design/starloop-framework-vs-instance.md). Checking for presence
    // rather than an exact set keeps this test aligned with that one instead
    // of drifting whenever a new identity field is added there.
    const out = getStatus();
    const keys = Object.keys(out).sort();
    for (const required of [
      'awaitingApprovalCount', 'blockedCount', 'deniedCount', 'doneCount',
      'hasActiveLock', 'lastAuditEntry', 'nextTicket', 'openCount',
      'instanceRoot', 'frameworkRoot', 'queueName',
    ]) {
      assert.ok(keys.includes(required), `missing field: ${required}`);
    }
  });

  it('openCount is a non-negative integer', () => {
    const { openCount } = getStatus();
    assert.equal(typeof openCount, 'number', 'openCount must be a number');
    assert.ok(Number.isInteger(openCount) && openCount >= 0, `openCount must be a non-negative integer, got ${openCount}`);
  });

  it('doneCount is a non-negative integer', () => {
    const { doneCount } = getStatus();
    assert.equal(typeof doneCount, 'number', 'doneCount must be a number');
    assert.ok(Number.isInteger(doneCount) && doneCount >= 0, `doneCount must be a non-negative integer, got ${doneCount}`);
  });

  it('blockedCount is a non-negative integer', () => {
    const { blockedCount } = getStatus();
    assert.equal(typeof blockedCount, 'number', 'blockedCount must be a number');
    assert.ok(Number.isInteger(blockedCount) && blockedCount >= 0, `blockedCount must be a non-negative integer, got ${blockedCount}`);
  });

  it('nextTicket is a string or null', () => {
    const { nextTicket } = getStatus();
    assert.ok(
      nextTicket === null || typeof nextTicket === 'string',
      `nextTicket must be string|null, got ${typeof nextTicket}`,
    );
  });

  it('hasActiveLock is a boolean', () => {
    const { hasActiveLock } = getStatus();
    assert.equal(typeof hasActiveLock, 'boolean', 'hasActiveLock must be a boolean');
  });

  it('lastAuditEntry is an object or null', () => {
    const { lastAuditEntry } = getStatus();
    assert.ok(
      lastAuditEntry === null || (typeof lastAuditEntry === 'object' && !Array.isArray(lastAuditEntry)),
      `lastAuditEntry must be object|null, got ${typeof lastAuditEntry}`,
    );
  });

  it('nextTicket when non-null is a string (path to ticket file)', () => {
    const { nextTicket } = getStatus();
    if (nextTicket !== null) {
      assert.equal(typeof nextTicket, 'string', `nextTicket must be a string, got: ${typeof nextTicket}`);
      assert.ok(nextTicket.endsWith('.md'), `nextTicket should end with .md, got: ${nextTicket}`);
    }
  });
});

// ── 2. graph (pretty-printed) ─────────────────────────────────────────────────

describe('dashboard-api: graph (pretty-printed)', () => {
  let parsed;

  function getGraph() {
    if (parsed) return parsed;
    const result = runCLI(['graph']);
    assert.equal(result.status, 0, `graph exited ${result.status}: ${result.stderr}`);
    parsed = JSON.parse(result.stdout.trim());
    return parsed;
  }

  it('exits 0 and emits valid JSON', () => {
    const result = runCLI(['graph']);
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const out = JSON.parse(result.stdout.trim());
    assert.ok(out !== null && typeof out === 'object');
  });

  it('has nodes array', () => {
    const { nodes } = getGraph();
    assert.ok(Array.isArray(nodes), 'nodes must be an array');
  });

  it('has edges array', () => {
    const { edges } = getGraph();
    assert.ok(Array.isArray(edges), 'edges must be an array');
  });

  it('pretty output is multi-line JSON (not compacted)', () => {
    const result = runCLI(['graph']);
    assert.equal(result.status, 0);
    const lines = result.stdout.trim().split('\n');
    // Pretty-printed JSON always has more than one line for non-trivial output
    // (at minimum: '{', '  "nodes": [...', '  "edges": [...', '}')
    assert.ok(lines.length > 1, 'graph without --compact should emit multi-line JSON');
  });
});

// ── 3. graph --compact ────────────────────────────────────────────────────────

describe('dashboard-api: graph --compact', () => {
  let parsed;

  function getCompact() {
    if (parsed) return parsed;
    const result = runCLI(['graph', '--compact']);
    assert.equal(result.status, 0, `graph --compact exited ${result.status}: ${result.stderr}`);
    parsed = JSON.parse(result.stdout.trim());
    return parsed;
  }

  it('exits 0 and emits valid JSON', () => {
    const result = runCLI(['graph', '--compact']);
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const out = JSON.parse(result.stdout.trim());
    assert.ok(out !== null && typeof out === 'object');
  });

  it('emits a single line of JSON', () => {
    const result = runCLI(['graph', '--compact']);
    assert.equal(result.status, 0);
    const lines = result.stdout.trim().split('\n');
    assert.equal(lines.length, 1, `--compact must emit exactly one line, got ${lines.length}`);
  });

  it('compact and pretty outputs produce the same parsed value', () => {
    const compact = getCompact();
    const pretty  = JSON.parse(runCLI(['graph']).stdout.trim());
    assert.deepEqual(compact, pretty, 'compact and pretty graph outputs must be equal');
  });
});

// ── 4. node shape ─────────────────────────────────────────────────────────────

describe('dashboard-api: graph node shape', () => {
  let graph;

  function getGraph() {
    if (graph) return graph;
    const result = runCLI(['graph', '--compact']);
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    graph = JSON.parse(result.stdout.trim());
    return graph;
  }

  it('every node has id as a non-empty string', () => {
    const { nodes } = getGraph();
    for (const node of nodes) {
      assert.equal(typeof node.id, 'string', `node.id must be a string, got ${typeof node.id}`);
      assert.ok(node.id.length > 0, 'node.id must not be empty');
    }
  });

  it('every node has status as a string', () => {
    const { nodes } = getGraph();
    for (const node of nodes) {
      assert.equal(typeof node.status, 'string', `node.status must be string for ${node.id}`);
    }
  });

  it('every node has priority as a number', () => {
    const { nodes } = getGraph();
    for (const node of nodes) {
      assert.equal(typeof node.priority, 'number', `node.priority must be number for ${node.id}`);
    }
  });

  it('every node has blocked as a boolean', () => {
    const { nodes } = getGraph();
    for (const node of nodes) {
      assert.equal(typeof node.blocked, 'boolean', `node.blocked must be boolean for ${node.id}`);
    }
  });

  it('every node has cycle as a boolean', () => {
    const { nodes } = getGraph();
    for (const node of nodes) {
      assert.equal(typeof node.cycle, 'boolean', `node.cycle must be boolean for ${node.id}`);
    }
  });

  it('every node has deps as an array', () => {
    const { nodes } = getGraph();
    for (const node of nodes) {
      assert.ok(Array.isArray(node.deps), `node.deps must be an array for ${node.id}`);
    }
  });

  it('every node has title as a string or null', () => {
    const { nodes } = getGraph();
    for (const node of nodes) {
      assert.ok(
        node.title === null || typeof node.title === 'string',
        `node.title must be string|null for ${node.id}, got ${typeof node.title}`,
      );
    }
  });

  it('every node has exactly the 10 required fields', () => {
    const { nodes } = getGraph();
    const required = ['approvalDenied', 'awaitingApproval', 'blocked', 'cycle', 'deps', 'id', 'priority', 'requiresApproval', 'status', 'title'];
    for (const node of nodes) {
      const keys = Object.keys(node).sort();
      assert.deepEqual(
        keys,
        required,
        `node ${node.id} has unexpected keys: ${keys.join(', ')}`,
      );
    }
  });
});

// ── 5. edge shape ─────────────────────────────────────────────────────────────

describe('dashboard-api: graph edge shape', () => {
  let graph;

  function getGraph() {
    if (graph) return graph;
    const result = runCLI(['graph', '--compact']);
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    graph = JSON.parse(result.stdout.trim());
    return graph;
  }

  it('every edge has from as a string', () => {
    const { edges } = getGraph();
    for (const edge of edges) {
      assert.equal(typeof edge.from, 'string', `edge.from must be string, got ${typeof edge.from}`);
    }
  });

  it('every edge has to as a string', () => {
    const { edges } = getGraph();
    for (const edge of edges) {
      assert.equal(typeof edge.to, 'string', `edge.to must be string, got ${typeof edge.to}`);
    }
  });

  it('every edge has exactly the 2 required fields (from, to)', () => {
    const { edges } = getGraph();
    for (const edge of edges) {
      const keys = Object.keys(edge).sort();
      assert.deepEqual(keys, ['from', 'to'], `edge has unexpected keys: ${keys.join(', ')}`);
    }
  });
});

// ── 6. all edge node IDs exist in nodes ───────────────────────────────────────

describe('dashboard-api: graph referential integrity', () => {
  it('all node IDs referenced in edges exist in nodes array', () => {
    const result = runCLI(['graph', '--compact']);
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const { nodes, edges } = JSON.parse(result.stdout.trim());
    const nodeIds = new Set(nodes.map((n) => n.id));
    for (const edge of edges) {
      assert.ok(nodeIds.has(edge.from), `edge.from="${edge.from}" not found in nodes`);
      assert.ok(nodeIds.has(edge.to),   `edge.to="${edge.to}" not found in nodes`);
    }
  });
});
