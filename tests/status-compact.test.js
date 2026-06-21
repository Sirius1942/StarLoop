import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const ralphLoop = join(root, 'bin', 'ralph-loop.mjs');

describe('ralph-loop status --compact / --summary', () => {
  function runStatus(...extraArgs) {
    const result = spawnSync('node', [ralphLoop, 'status', ...extraArgs], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `status exited ${result.status}: ${result.stderr}`);
    return result.stdout.trim();
  }

  describe('default full output', () => {
    let output;
    function getOutput() {
      if (output) return output;
      output = JSON.parse(runStatus());
      return output;
    }

    it('includes the tickets array', () => {
      const status = getOutput();
      assert.ok(Array.isArray(status.tickets), 'full output should have tickets array');
    });

    it('includes rootDir and assignee', () => {
      const status = getOutput();
      assert.ok(Object.hasOwn(status, 'rootDir'), 'full output should have rootDir');
      assert.ok(Object.hasOwn(status, 'assignee'), 'full output should have assignee');
    });

    it('is pretty-printed (multi-line)', () => {
      const raw = runStatus();
      assert.ok(raw.includes('\n'), 'full output should be pretty-printed JSON');
    });
  });

  describe('--summary compact output', () => {
    let output;
    function getOutput() {
      if (output) return output;
      output = JSON.parse(runStatus('--summary'));
      return output;
    }

    it('has required top-level keys', () => {
      const status = getOutput();
      const required = ['schemaVersion', 'queue', 'counts', 'nextTicket', 'auditLog', 'generatedAt'];
      for (const key of required) {
        assert.ok(Object.hasOwn(status, key), `compact output missing key: ${key}`);
      }
    });

    it('omits the tickets array', () => {
      const status = getOutput();
      assert.ok(!Object.hasOwn(status, 'tickets'), 'compact output must not include tickets array');
    });

    it('is a single line of JSON', () => {
      const raw = runStatus('--summary');
      assert.equal(raw.split('\n').length, 1, 'compact output should be a single line');
    });

    it('counts has total, open, done, other', () => {
      const { counts } = getOutput();
      for (const key of ['total', 'open', 'done', 'other']) {
        assert.ok(Object.hasOwn(counts, key), `compact counts missing key: ${key}`);
        assert.equal(typeof counts[key], 'number');
      }
    });

    it('nextTicket is null or string', () => {
      const { nextTicket } = getOutput();
      assert.ok(nextTicket === null || typeof nextTicket === 'string');
    });

    it('generatedAt is an ISO 8601 timestamp', () => {
      const { generatedAt } = getOutput();
      assert.ok(!Number.isNaN(Date.parse(generatedAt)), `generatedAt not valid: ${generatedAt}`);
    });

    it('queue has a name string', () => {
      const { queue } = getOutput();
      assert.ok(queue !== null && typeof queue === 'object', 'queue should be an object');
      assert.equal(typeof queue.name, 'string');
      assert.ok(queue.name.length > 0);
    });
  });

  describe('--compact alias', () => {
    it('produces identical schema to --summary', () => {
      const summaryKeys = Object.keys(JSON.parse(runStatus('--summary'))).sort();
      const compactKeys = Object.keys(JSON.parse(runStatus('--compact'))).sort();
      assert.deepEqual(compactKeys, summaryKeys, '--compact should have same keys as --summary');
    });
  });
});
