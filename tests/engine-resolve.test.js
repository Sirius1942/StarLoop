/**
 * engine-resolve.test.js — Codex-preferred engine selection for ralph-loop.
 *
 * Verifies:
 * - default preference picks `codex` when a working `codex` is on PATH
 * - falls back to `claude-code` when codex is missing/broken
 * - falls back to `codebuddy` when codex and claude-code are unavailable
 * - `--engine=` / RALPH_ENGINE force a specific engine (incl. codebuddy)
 * - audit `command` / `engine` fields match the selected engine
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  readFileSync,
  chmodSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const cli = join(root, 'bin', 'ralph-loop.mjs');

function makeTicketsDir(base) {
  const dir = join(base, 'tickets');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, '001-engine-test.md'),
    '---\nid: 001-engine-test\nstatus: open\npriority: 10\n---\n# Engine test ticket\n',
    'utf8',
  );
  return dir;
}

function writeShim(binDir, name, body) {
  mkdirSync(binDir, { recursive: true });
  const shimPath = join(binDir, name);
  writeFileSync(shimPath, body, 'utf8');
  chmodSync(shimPath, 0o755);
  return shimPath;
}

/**
 * Working fake engines that accept --version and the invoke args, then exit 0.
 * Pass `false` to omit a binary, or `'broken'` to leave a non-zero --version shim.
 */
function makeFakeEngines(base, { codexOk = true, claudeOk = true, codebuddyOk = false } = {}) {
  const binDir = join(base, 'fake-bin');
  if (codexOk === true) {
    writeShim(
      binDir,
      'codex',
      `#!/bin/sh\n`
      + `if [ "$1" = "--version" ]; then echo "codex-fake 0.0.0"; exit 0; fi\n`
      + `if [ "$1" = "exec" ]; then exit 0; fi\n`
      + `exit 1\n`,
    );
  } else if (codexOk === 'broken') {
    // Present on PATH but broken (non-zero --version) — mimics a damaged install.
    writeShim(
      binDir,
      'codex',
      `#!/bin/sh\necho "broken codex" >&2\nexit 1\n`,
    );
  }
  if (claudeOk === true) {
    writeShim(
      binDir,
      'claude',
      `#!/bin/sh\n`
      + `if [ "$1" = "--version" ]; then echo "claude-fake 0.0.0"; exit 0; fi\n`
      + `if [ "$1" = "-p" ]; then exit 0; fi\n`
      + `exit 1\n`,
    );
  } else if (claudeOk === 'broken') {
    writeShim(
      binDir,
      'claude',
      `#!/bin/sh\necho "broken claude" >&2\nexit 1\n`,
    );
  }
  if (codebuddyOk === true) {
    writeShim(
      binDir,
      'codebuddy',
      `#!/bin/sh\n`
      + `if [ "$1" = "--version" ]; then echo "codebuddy-fake 0.0.0"; exit 0; fi\n`
      + `if [ "$1" = "-p" ]; then exit 0; fi\n`
      + `exit 1\n`,
    );
  } else if (codebuddyOk === 'broken') {
    writeShim(
      binDir,
      'codebuddy',
      `#!/bin/sh\necho "broken codebuddy" >&2\nexit 1\n`,
    );
  }
  return binDir;
}

function runOnce(base, binDir, extraEnv = {}, extraArgs = ['--dry-run']) {
  const tDir = makeTicketsDir(base);
  const auditLog = join(base, 'audit.jsonl');
  const env = {
    ...process.env,
    RALPH_TICKETS_DIR: tDir,
    RALPH_AUDIT_LOG: auditLog,
    RALPH_SKILLS_DIR: join(base, 'skills'),
    PATH: `${binDir}:${process.env.PATH}`,
    ...extraEnv,
  };
  // Clear host preference unless a test explicitly sets RALPH_ENGINE.
  if (!Object.prototype.hasOwnProperty.call(extraEnv, 'RALPH_ENGINE')) {
    delete env.RALPH_ENGINE;
  }
  const result = spawnSync('node', [cli, 'once', ...extraArgs], {
    encoding: 'utf8',
    cwd: root,
    env,
  });
  return { result, auditLog };
}

function readDryRun(auditLog) {
  const entries = readFileSync(auditLog, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  return entries.find((e) => e.event === 'dry-run');
}

let tmpBase;
before(() => { tmpBase = mkdtempSync(join(tmpdir(), 'ralph-engine-')); });
after(() => { if (existsSync(tmpBase)) rmSync(tmpBase, { recursive: true, force: true }); });

describe('engine selection: prefer codex', () => {
  it('selects codex when a working codex is on PATH', () => {
    const base = mkdtempSync(join(tmpBase, 'prefer-codex-'));
    const binDir = makeFakeEngines(base, { codexOk: true, claudeOk: true });
    const { result, auditLog } = runOnce(base, binDir);
    assert.equal(result.status, 0, `stderr: ${result.stderr}\nstdout: ${result.stdout}`);
    const dry = readDryRun(auditLog);
    assert.equal(dry.engine, 'codex');
    assert.equal(dry.command, 'codex exec <prompt>');
    assert.match(result.stdout, /engine: codex/);
    assert.match(result.stdout, /Codex CLI/);
  });

  it('falls back to claude-code when codex --version fails', () => {
    const base = mkdtempSync(join(tmpBase, 'fallback-claude-'));
    const binDir = makeFakeEngines(base, { codexOk: 'broken', claudeOk: true });
    const { result, auditLog } = runOnce(base, binDir);
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const dry = readDryRun(auditLog);
    assert.equal(dry.engine, 'claude-code');
    assert.equal(dry.command, 'claude -p <prompt>');
  });

  it('falls back to codebuddy when codex and claude-code are unavailable', () => {
    const base = mkdtempSync(join(tmpBase, 'fallback-codebuddy-'));
    // Broken shims must shadow host `codex`/`claude` on PATH; omitting them
    // would let the real binaries win and skip the codebuddy fallback.
    const binDir = makeFakeEngines(base, { codexOk: 'broken', claudeOk: 'broken', codebuddyOk: true });
    const { result, auditLog } = runOnce(base, binDir);
    assert.equal(result.status, 0, `stderr: ${result.stderr}\nstdout: ${result.stdout}`);
    const dry = readDryRun(auditLog);
    assert.equal(dry.engine, 'codebuddy');
    assert.equal(dry.command, 'codebuddy -p -y <prompt>');
    assert.match(result.stdout, /engine: codebuddy/);
    assert.match(result.stdout, /CodeBuddy Code/);
  });

  it('honours --engine=claude-code even when codex is available', () => {
    const base = mkdtempSync(join(tmpBase, 'force-claude-'));
    const binDir = makeFakeEngines(base, { codexOk: true, claudeOk: true });
    const { result, auditLog } = runOnce(base, binDir, {}, ['--dry-run', '--engine=claude-code']);
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.equal(readDryRun(auditLog).engine, 'claude-code');
  });

  it('honours --engine=codebuddy even when codex is available', () => {
    const base = mkdtempSync(join(tmpBase, 'force-codebuddy-'));
    const binDir = makeFakeEngines(base, { codexOk: true, claudeOk: true, codebuddyOk: true });
    const { result, auditLog } = runOnce(base, binDir, {}, ['--dry-run', '--engine=codebuddy']);
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.equal(readDryRun(auditLog).engine, 'codebuddy');
  });

  it('honours RALPH_ENGINE=codex', () => {
    const base = mkdtempSync(join(tmpBase, 'env-codex-'));
    const binDir = makeFakeEngines(base, { codexOk: true, claudeOk: true });
    const { result, auditLog } = runOnce(base, binDir, { RALPH_ENGINE: 'codex' });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.equal(readDryRun(auditLog).engine, 'codex');
  });

  it('honours RALPH_ENGINE=codebuddy', () => {
    const base = mkdtempSync(join(tmpBase, 'env-codebuddy-'));
    const binDir = makeFakeEngines(base, { codexOk: true, claudeOk: true, codebuddyOk: true });
    const { result, auditLog } = runOnce(base, binDir, { RALPH_ENGINE: 'codebuddy' });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.equal(readDryRun(auditLog).engine, 'codebuddy');
  });

  it('fails fast when --engine=codex but codex is broken', () => {
    const base = mkdtempSync(join(tmpBase, 'force-broken-'));
    const binDir = makeFakeEngines(base, { codexOk: 'broken', claudeOk: true });
    const { result } = runOnce(base, binDir, {}, ['--dry-run', '--engine=codex']);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /not available/);
  });

  it('invokes codex exec --full-auto (not dry-run)', () => {
    const base = mkdtempSync(join(tmpBase, 'invoke-codex-'));
    const binDir = makeFakeEngines(base, { codexOk: true, claudeOk: true });
    // Record argv of the first `codex exec` call.
    const argvDump = join(base, 'codex-argv.txt');
    writeShim(
      binDir,
      'codex',
      `#!/bin/sh\n`
      + `if [ "$1" = "--version" ]; then echo "codex-fake 0.0.0"; exit 0; fi\n`
      + `printf '%s\\n' "$@" > "${argvDump}"\n`
      + `exit 0\n`,
    );
    const { result, auditLog } = runOnce(base, binDir, { RALPH_ENGINE: 'codex' }, []);
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const argv = readFileSync(argvDump, 'utf8').trim().split('\n');
    assert.equal(argv[0], 'exec');
    assert.equal(argv[1], '--full-auto');
    assert.ok(argv[2]?.length > 0, 'expected a prompt argument');
    const start = readFileSync(auditLog, 'utf8').trim().split('\n')
      .map((l) => JSON.parse(l))
      .find((e) => e.event === 'claude-start');
    assert.equal(start.engine, 'codex');
    assert.equal(start.command, 'codex exec <prompt>');
  });

  it('invokes codebuddy -p -y (not dry-run)', () => {
    const base = mkdtempSync(join(tmpBase, 'invoke-codebuddy-'));
    const binDir = makeFakeEngines(base, { codexOk: true, claudeOk: true, codebuddyOk: true });
    const argvDump = join(base, 'codebuddy-argv.txt');
    writeShim(
      binDir,
      'codebuddy',
      `#!/bin/sh\n`
      + `if [ "$1" = "--version" ]; then echo "codebuddy-fake 0.0.0"; exit 0; fi\n`
      + `printf '%s\\n' "$@" > "${argvDump}"\n`
      + `exit 0\n`,
    );
    const { result, auditLog } = runOnce(base, binDir, { RALPH_ENGINE: 'codebuddy' }, []);
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const argv = readFileSync(argvDump, 'utf8').trim().split('\n');
    assert.equal(argv[0], '-p');
    assert.equal(argv[1], '-y');
    assert.ok(argv[2]?.length > 0, 'expected a prompt argument');
    const start = readFileSync(auditLog, 'utf8').trim().split('\n')
      .map((l) => JSON.parse(l))
      .find((e) => e.event === 'claude-start');
    assert.equal(start.engine, 'codebuddy');
    assert.equal(start.command, 'codebuddy -p -y <prompt>');
  });
});
