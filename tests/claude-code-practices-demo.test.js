/**
 * claude-code-practices-demo.test.js
 *
 * Smoke-level tests that verify the demo artefacts exist and are valid.
 * These run as part of `npm test` in ark-autobots-loop.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DEMO_ROOT = '/Users/sirius.chen/.openclaw/workspace/bumblebee-workspace/claude-code-practices-demo';

describe('claude-code-practices-demo', () => {
  it('README.md exists and is non-trivial', () => {
    const p = join(DEMO_ROOT, 'README.md');
    assert.ok(existsSync(p), 'README.md should exist');
    assert.ok(statSync(p).size > 100, 'README.md should be > 100 bytes');
  });

  it('scripts/smoke.mjs exists and is non-trivial', () => {
    const p = join(DEMO_ROOT, 'scripts', 'smoke.mjs');
    assert.ok(existsSync(p), 'smoke.mjs should exist');
    assert.ok(statSync(p).size > 50, 'smoke.mjs should be > 50 bytes');
  });

  // --- ticket-016 artifacts ---

  it('hooks/guardrail-simulation.mjs exists and is non-trivial', () => {
    const p = join(DEMO_ROOT, 'hooks', 'guardrail-simulation.mjs');
    assert.ok(existsSync(p), 'guardrail-simulation.mjs should exist');
    assert.ok(statSync(p).size > 200, 'guardrail-simulation.mjs should be > 200 bytes');
  });

  it('hooks/guardrail-simulation exports evaluateHookEvent with correct decisions', async () => {
    const { evaluateHookEvent } = await import(join(DEMO_ROOT, 'hooks', 'guardrail-simulation.mjs'));
    // sensitive paths should be blocked
    assert.strictEqual(evaluateHookEvent({ tool: 'Write', path: '/etc/passwd' }).decision, 'block');
    assert.strictEqual(evaluateHookEvent({ tool: 'Write', path: '.env' }).decision, 'block');
    assert.strictEqual(evaluateHookEvent({ tool: 'Write', path: 'private-key.pem' }).decision, 'block');
    // safe paths and non-write tools should be approved
    assert.strictEqual(evaluateHookEvent({ tool: 'Write', path: 'README.md' }).decision, 'approve');
    assert.strictEqual(evaluateHookEvent({ tool: 'Bash', path: '' }).decision, 'approve');
  });

  it('agents/role-cards.mjs exists and exports ROLES with researcher/tester/reviewer', async () => {
    const p = join(DEMO_ROOT, 'agents', 'role-cards.mjs');
    assert.ok(existsSync(p), 'role-cards.mjs should exist');
    const { ROLES } = await import(p);
    for (const role of ['researcher', 'tester', 'reviewer']) {
      assert.ok(ROLES[role], `ROLES.${role} should be defined`);
      const prompt = ROLES[role].prompt();
      assert.ok(typeof prompt === 'string' && prompt.length > 50,
        `ROLES.${role}.prompt() should return a non-trivial string`);
    }
  });

  it('workflows/slash-command-demo.mjs exists and is non-trivial', () => {
    const p = join(DEMO_ROOT, 'workflows', 'slash-command-demo.mjs');
    assert.ok(existsSync(p), 'slash-command-demo.mjs should exist');
    assert.ok(statSync(p).size > 200, 'slash-command-demo.mjs should be > 200 bytes');
  });

  it('smoke script runs and exits 0 (covers all 5 artifacts)', async () => {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const run = promisify(execFile);
    const { stdout } = await run('node', [join(DEMO_ROOT, 'scripts', 'smoke.mjs')]);
    assert.ok(stdout.includes('passed'), 'smoke output should report passed checks');
    assert.ok(!stdout.includes('FAIL'), 'smoke output should have no FAIL lines');
  });
});
