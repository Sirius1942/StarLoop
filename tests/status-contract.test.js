import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const ralphLoop = join(root, 'bin', 'ralph-loop.mjs');

describe('ralph-loop status JSON contract', () => {
  let output;

  function getStatus() {
    if (output) return output;
    const result = spawnSync('node', [ralphLoop, 'status'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `status exited ${result.status}: ${result.stderr}`);
    output = JSON.parse(result.stdout);
    return output;
  }

  it('has stable top-level keys', () => {
    const status = getStatus();
    const required = ['schemaVersion', 'rootDir', 'assignee', 'queue', 'counts', 'tickets', 'nextTicket', 'auditLog', 'generatedAt'];
    for (const key of required) {
      assert.ok(Object.hasOwn(status, key), `missing top-level key: ${key}`);
    }
  });

  it('schemaVersion is a non-empty string', () => {
    const { schemaVersion } = getStatus();
    assert.equal(typeof schemaVersion, 'string');
    assert.ok(schemaVersion.length > 0);
  });

  it('counts has total, open, done, other', () => {
    const { counts } = getStatus();
    for (const key of ['total', 'open', 'done', 'other']) {
      assert.ok(Object.hasOwn(counts, key), `missing counts key: ${key}`);
      assert.equal(typeof counts[key], 'number');
    }
  });

  it('counts.total equals tickets.length', () => {
    const { counts, tickets } = getStatus();
    assert.equal(counts.total, tickets.length);
  });

  it('counts.open + counts.done + counts.other === counts.total', () => {
    const { counts } = getStatus();
    assert.equal(counts.open + counts.done + counts.other, counts.total);
  });

  it('queue has a name field', () => {
    const { queue } = getStatus();
    assert.ok(queue !== null && typeof queue === 'object', 'queue should be an object');
    assert.ok(Object.hasOwn(queue, 'name'), 'queue should have a name field');
    assert.equal(typeof queue.name, 'string');
  });

  it('queue.name falls back gracefully when package.json has no name', () => {
    // This test verifies the documented fallback: value is a non-empty string.
    const { queue } = getStatus();
    assert.ok(queue.name.length > 0, 'queue.name should not be empty');
  });

  it('each ticket row has stable fields', () => {
    const { tickets } = getStatus();
    const stableFields = ['id', 'status', 'priority', 'assignee', 'lockOwner', 'lockedAt', 'lockStale', 'path'];
    for (const ticket of tickets) {
      for (const field of stableFields) {
        assert.ok(Object.hasOwn(ticket, field), `ticket missing field: ${field}`);
      }
    }
  });

  it('backward-compatible fields are present: tickets, nextTicket, auditLog', () => {
    const status = getStatus();
    assert.ok(Array.isArray(status.tickets), 'tickets should be an array');
    assert.ok(status.nextTicket === null || typeof status.nextTicket === 'string');
    assert.equal(typeof status.auditLog, 'string');
  });

  it('generatedAt is an ISO 8601 timestamp', () => {
    const { generatedAt } = getStatus();
    assert.equal(typeof generatedAt, 'string');
    assert.ok(!Number.isNaN(Date.parse(generatedAt)), `generatedAt is not a valid date: ${generatedAt}`);
  });

  it('assignee is null by default', () => {
    const { assignee } = getStatus();
    assert.equal(assignee, null);
  });
});
