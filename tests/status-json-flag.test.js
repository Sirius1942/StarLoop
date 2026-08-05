import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const ralphLoop = join(root, 'bin', 'ralph-loop.mjs');

describe('ralph-loop status --json', () => {
  let output;

  function getOutput() {
    if (output) return output;
    const result = spawnSync('node', [ralphLoop, 'status', '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `status --json exited ${result.status}: ${result.stderr}`);
    output = JSON.parse(result.stdout.trim());
    return output;
  }

  it('exits 0 and emits valid JSON', () => {
    // getOutput() already asserts exit 0 and parse succeeds
    const status = getOutput();
    assert.ok(status !== null && typeof status === 'object');
  });

  it('has openCount as a number', () => {
    const { openCount } = getOutput();
    assert.equal(typeof openCount, 'number', 'openCount must be a number');
  });

  it('has doneCount as a number', () => {
    const { doneCount } = getOutput();
    assert.equal(typeof doneCount, 'number', 'doneCount must be a number');
  });

  it('has nextTicket as string or null', () => {
    const { nextTicket } = getOutput();
    assert.ok(
      nextTicket === null || typeof nextTicket === 'string',
      `nextTicket must be string|null, got ${typeof nextTicket}`,
    );
  });

  it('has lastAuditEntry as object or null', () => {
    const { lastAuditEntry } = getOutput();
    assert.ok(
      lastAuditEntry === null || (typeof lastAuditEntry === 'object' && !Array.isArray(lastAuditEntry)),
      `lastAuditEntry must be object|null, got ${typeof lastAuditEntry}`,
    );
  });

  it('includes required status fields plus instance identity', () => {
    const status = getOutput();
    const keys = Object.keys(status).sort();
    // Core compact fields (T01-01) plus instanceRoot/frameworkRoot/queueName
    // for framework-vs-instance (see .pb/design/starloop-framework-vs-instance.md).
    for (const required of [
      'awaitingApprovalCount', 'blockedCount', 'deniedCount', 'doneCount',
      'hasActiveLock', 'lastAuditEntry', 'nextTicket', 'openCount',
      'instanceRoot', 'frameworkRoot', 'queueName',
    ]) {
      assert.ok(keys.includes(required), `missing field: ${required}`);
    }
    assert.equal(typeof status.instanceRoot, 'string');
    assert.equal(typeof status.frameworkRoot, 'string');
  });

  it('has awaitingApprovalCount as a number', () => {
    const { awaitingApprovalCount } = getOutput();
    assert.equal(typeof awaitingApprovalCount, 'number', 'awaitingApprovalCount must be a number');
  });

  it('has deniedCount as a number', () => {
    const { deniedCount } = getOutput();
    assert.equal(typeof deniedCount, 'number', 'deniedCount must be a number');
  });

  it('has blockedCount as a number', () => {
    const { blockedCount } = getOutput();
    assert.equal(typeof blockedCount, 'number', 'blockedCount must be a number');
  });

  it('has hasActiveLock as a boolean', () => {
    const { hasActiveLock } = getOutput();
    assert.equal(typeof hasActiveLock, 'boolean', 'hasActiveLock must be a boolean');
  });

  it('does not include tickets array or rootDir (minimal output)', () => {
    const status = getOutput();
    assert.ok(!Object.hasOwn(status, 'tickets'), 'should not include tickets array');
    assert.ok(!Object.hasOwn(status, 'rootDir'), 'should not include rootDir');
  });

  it('is emitted as a single line of JSON', () => {
    const result = spawnSync('node', [ralphLoop, 'status', '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0);
    const lines = result.stdout.trim().split('\n');
    assert.equal(lines.length, 1, '--json output must be a single line');
  });

  it('openCount + doneCount is less than or equal to total tickets', () => {
    // Sanity: totals from --json should make sense vs full output
    const jsonOut = getOutput();
    const fullResult = spawnSync('node', [ralphLoop, 'status'], { encoding: 'utf8', cwd: root });
    const fullOut = JSON.parse(fullResult.stdout);
    assert.ok(jsonOut.openCount <= fullOut.counts.total, 'openCount should not exceed total');
    assert.ok(jsonOut.doneCount <= fullOut.counts.total, 'doneCount should not exceed total');
    assert.equal(jsonOut.openCount, fullOut.counts.open, 'openCount should match counts.open');
    assert.equal(jsonOut.doneCount, fullOut.counts.done, 'doneCount should match counts.done');
  });
});
