import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const ralphLoop = join(root, 'bin', 'ralph-loop.mjs');

describe('ralph-loop next-ticket --json', () => {
  let output;

  function getOutput() {
    if (output) return output;
    const result = spawnSync('node', [ralphLoop, 'next-ticket', '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `next-ticket --json exited ${result.status}: ${result.stderr}`);
    output = JSON.parse(result.stdout.trim());
    return output;
  }

  it('exits 0 and emits valid JSON', () => {
    const out = getOutput();
    assert.ok(out !== null && typeof out === 'object');
  });

  it('has found as a boolean', () => {
    const { found } = getOutput();
    assert.equal(typeof found, 'boolean', 'found must be a boolean');
  });

  it('has path as string or null', () => {
    const { path } = getOutput();
    assert.ok(
      path === null || typeof path === 'string',
      `path must be string|null, got ${typeof path}`,
    );
  });

  it('has id as string or null', () => {
    const { id } = getOutput();
    assert.ok(
      id === null || typeof id === 'string',
      `id must be string|null, got ${typeof id}`,
    );
  });

  it('has priority as number or null', () => {
    const { priority } = getOutput();
    assert.ok(
      priority === null || typeof priority === 'number',
      `priority must be number|null, got ${typeof priority}`,
    );
  });

  it('has title as string or null', () => {
    const { title } = getOutput();
    assert.ok(
      title === null || typeof title === 'string',
      `title must be string|null, got ${typeof title}`,
    );
  });

  it('has hasActiveLock as a boolean', () => {
    const { hasActiveLock } = getOutput();
    assert.equal(typeof hasActiveLock, 'boolean', 'hasActiveLock must be a boolean');
  });

  it('has exactly the six required fields', () => {
    const out = getOutput();
    const keys = Object.keys(out).sort();
    assert.deepEqual(keys, ['found', 'hasActiveLock', 'id', 'path', 'priority', 'title']);
  });

  it('is emitted as a single line of JSON', () => {
    const result = spawnSync('node', [ralphLoop, 'next-ticket', '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0);
    const lines = result.stdout.trim().split('\n');
    assert.equal(lines.length, 1, '--json output must be a single line');
  });

  it('found=true implies path and id are non-null strings', () => {
    const { found, path, id } = getOutput();
    if (found) {
      assert.equal(typeof path, 'string', 'path must be string when found=true');
      assert.equal(typeof id, 'string', 'id must be string when found=true');
    }
  });

  it('found=false implies path and id are null', () => {
    const { found, path, id } = getOutput();
    if (!found) {
      assert.equal(path, null, 'path must be null when found=false');
      assert.equal(id, null, 'id must be null when found=false');
    }
  });

  it('without --json flag still prints plain path string (backward compat)', () => {
    const result = spawnSync('node', [ralphLoop, 'next-ticket'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `next-ticket exited ${result.status}: ${result.stderr}`);
    // output is either empty (no open tickets) or a plain path, not JSON
    const out = result.stdout.trim();
    if (out) {
      assert.ok(!out.startsWith('{'), 'plain output must not be JSON');
      assert.ok(out.endsWith('.md'), `plain output should be a path to a .md file, got: ${out}`);
    }
  });
});
