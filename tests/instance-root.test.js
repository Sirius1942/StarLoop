/**
 * instance-root.test.js — framework vs instance: config/tickets resolve from instance root.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  writeFileSync,
  rmSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const frameworkRoot = join(__dirname, '..');
const cli = join(frameworkRoot, 'bin', 'ralph-loop.mjs');

let tmpBase;
before(() => { tmpBase = mkdtempSync(join(tmpdir(), 'starloop-instance-')); });
after(() => { if (existsSync(tmpBase)) rmSync(tmpBase, { recursive: true, force: true }); });

describe('instance root', () => {
  it('loads tickets from --instance-root, not from the framework package', () => {
    const instance = mkdtempSync(join(tmpBase, 'inst-'));
    const tickets = join(instance, 'doc', 'tickets');
    mkdirSync(tickets, { recursive: true });
    writeFileSync(
      join(tickets, '001-from-instance.md'),
      '---\nid: 001-from-instance\nstatus: open\npriority: 10\n---\n# From instance\n',
      'utf8',
    );
    writeFileSync(
      join(instance, 'starloop.config.mjs'),
      "export default { queueName: 'inst-test', engine: 'claude-code' };\n",
      'utf8',
    );

    const result = spawnSync(
      'node',
      [cli, 'status', '--json', `--instance-root=${instance}`],
      {
        encoding: 'utf8',
        cwd: frameworkRoot, // deliberately start from framework; instance-root must win
        env: { ...process.env },
      },
    );
    assert.equal(result.status, 0, result.stderr);
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.instanceRoot, instance);
    assert.equal(payload.frameworkRoot, frameworkRoot);
    assert.equal(payload.openCount, 1);
    assert.equal(payload.queueName, 'inst-test');
    assert.match(String(payload.nextTicket), /001-from-instance/);
  });

  it('dry-run once uses instance tickets when cwd is the instance', () => {
    const instance = mkdtempSync(join(tmpBase, 'cwd-'));
    const tickets = join(instance, 'doc', 'tickets');
    mkdirSync(tickets, { recursive: true });
    writeFileSync(
      join(tickets, '002-cwd.md'),
      '---\nid: 002-cwd\nstatus: open\npriority: 5\n---\n# Cwd ticket\n',
      'utf8',
    );
    // Provide a fake claude so resolveEngine succeeds if needed; dry-run still selects ticket
    const binDir = join(instance, 'bin');
    mkdirSync(binDir, { recursive: true });
    writeFileSync(join(binDir, 'claude'), '#!/bin/sh\necho ok\nexit 0\n');
    spawnSync('chmod', ['+x', join(binDir, 'claude')]);

    const result = spawnSync(
      'node',
      [cli, 'once', '--dry-run', '--engine=claude-code'],
      {
        encoding: 'utf8',
        cwd: instance,
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH}`,
          STARLOOP_INSTANCE_ROOT: instance,
        },
      },
    );
    assert.equal(result.status, 0, `${result.stderr}\n${result.stdout}`);
    assert.match(result.stdout, /002-cwd/);
    assert.match(result.stdout, /instance|Selected ticket/i);
  });
});
