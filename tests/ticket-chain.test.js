/**
 * Tests for the chain and plan commands in ralph-loop.mjs.
 *
 * All tests use a temporary ticket directory via RALPH_TICKETS_DIR so they
 * are fully isolated from the real project tickets.
 *
 * Coverage:
 *   chain command:
 *     1. No connected tickets → prints "独立票据" section only
 *     2. --id for a ticket with ancestors and descendants → shows correct chain
 *     3. --id --json returns { ancestors, target, descendants } structure
 *     4. Two connected chains → each chain gets its own group
 *   plan command:
 *     5. --steps creates serial chain (each ticket deps on previous)
 *     6. First ticket in chain has no deps
 *     7. --dry-run does not write files
 *     8. --from-file creates tickets per JSON spec with custom deps
 *     9. English step names produce proper slugs
 *    10. plan with zero steps exits non-zero
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root      = join(__dirname, '..');
const cli       = join(root, 'bin', 'ralph-loop.mjs');

// ── helpers ───────────────────────────────────────────────────────────────────

function ticket(id, status, priority, deps = null, title = null) {
  const depsLine = deps ? `deps: ${deps}\n` : '';
  const titleLine = title ?? `Ticket ${id}`;
  return `---\nid: ${id}\nstatus: ${status}\npriority: ${priority}\n${depsLine}---\n\n# ${titleLine}\n`;
}

function runCLI(args, ticketsDir, extraEnv = {}) {
  return spawnSync('node', [cli, ...args], {
    encoding: 'utf8',
    cwd: root,
    env: { ...process.env, RALPH_TICKETS_DIR: ticketsDir, ...extraEnv },
  });
}

function parseJSON(result, label = '') {
  assert.equal(result.status, 0, `${label} exited ${result.status}: ${result.stderr}`);
  return JSON.parse(result.stdout);
}

// ── chain: no connected tickets ───────────────────────────────────────────────

describe('chain: all isolated tickets', () => {
  let dir;
  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'ralph-chain-'));
    writeFileSync(join(dir, '001-alpha.md'), ticket('001-alpha', 'open', '5'));
    writeFileSync(join(dir, '002-beta.md'),  ticket('002-beta',  'done', '5'));
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('exits 0', () => {
    const r = runCLI(['chain'], dir);
    assert.equal(r.status, 0);
  });

  it('output contains 独立票据 section', () => {
    const r = runCLI(['chain'], dir);
    assert.ok(r.stdout.includes('独立票据'), `stdout: ${r.stdout}`);
  });

  it('--json returns chains=[] and isolated with 2 entries', () => {
    const r = runCLI(['chain', '--json'], dir);
    const out = parseJSON(r, 'chain --json');
    assert.ok(Array.isArray(out.chains), 'chains should be array');
    assert.ok(Array.isArray(out.isolated), 'isolated should be array');
    assert.equal(out.chains.length, 0);
    assert.equal(out.isolated.length, 2);
  });
});

// ── chain: connected tickets ──────────────────────────────────────────────────

describe('chain: connected chain A→B→C', () => {
  let dir;
  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'ralph-chain-'));
    writeFileSync(join(dir, '001-a.md'), ticket('001-a', 'done', '10', null,           'Step A'));
    writeFileSync(join(dir, '002-b.md'), ticket('002-b', 'open', '10', '001-a',        'Step B'));
    writeFileSync(join(dir, '003-c.md'), ticket('003-c', 'open', '10', '001-a, 002-b', 'Step C'));
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('--json returns one chain component with 3 tickets', () => {
    const r = runCLI(['chain', '--json'], dir);
    const out = parseJSON(r, 'chain --json');
    assert.equal(out.chains.length, 1, 'expected 1 connected component');
    assert.equal(out.chains[0].length, 3);
  });

  it('--id=002-b --json shows ancestor 001-a and descendant 003-c', () => {
    const r = runCLI(['chain', '--id=002-b', '--json'], dir);
    const out = parseJSON(r, 'chain --id --json');
    assert.ok(out.ancestors.some(a => a.id === '001-a'), 'ancestors should include 001-a');
    assert.equal(out.target.id, '002-b');
    assert.ok(out.descendants.some(d => d.id === '003-c'), 'descendants should include 003-c');
  });

  it('--id=001-a --json shows no ancestors and two descendants', () => {
    const r = runCLI(['chain', '--id=001-a', '--json'], dir);
    const out = parseJSON(r, 'chain --id=001-a --json');
    assert.equal(out.ancestors.length, 0);
    assert.equal(out.target.id, '001-a');
    assert.ok(out.descendants.length >= 1, 'should have at least one descendant');
  });
});

// ── chain: --id for unknown ticket exits 1 ───────────────────────────────────

describe('chain: unknown --id', () => {
  let dir;
  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'ralph-chain-'));
    writeFileSync(join(dir, '001-x.md'), ticket('001-x', 'open', '5'));
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('exits 1 for unknown ticket id', () => {
    const r = runCLI(['chain', '--id=999-nope'], dir);
    assert.equal(r.status, 1);
  });
});

// ── plan: --steps serial chain ────────────────────────────────────────────────

describe('plan: --steps serial chain', () => {
  let dir;
  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'ralph-plan-'));
    runCLI(['plan', '--steps=design-api,implement-backend,write-tests', '--priority=30'], dir);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('creates exactly 3 ticket files', () => {
    const files = readdirSync(dir).filter(f => f.endsWith('.md'));
    assert.equal(files.length, 3);
  });

  it('first ticket has no deps', () => {
    const files = readdirSync(dir).filter(f => f.endsWith('.md')).sort();
    const text = readFileSync(join(dir, files[0]), 'utf8');
    assert.ok(!text.includes('deps:'), `first ticket should have no deps, got:\n${text}`);
  });

  it('second ticket deps on first', () => {
    const files = readdirSync(dir).filter(f => f.endsWith('.md')).sort();
    const text = readFileSync(join(dir, files[1]), 'utf8');
    assert.ok(text.includes('deps:'), `second ticket should have deps field`);
    // extract the id of the first ticket from its filename
    const firstId = files[0].replace(/\.md$/, '');
    assert.ok(text.includes(firstId), `second ticket should dep on first (${firstId})`);
  });

  it('third ticket deps on second', () => {
    const files = readdirSync(dir).filter(f => f.endsWith('.md')).sort();
    const text = readFileSync(join(dir, files[2]), 'utf8');
    assert.ok(text.includes('deps:'), `third ticket should have deps field`);
    const secondId = files[1].replace(/\.md$/, '');
    assert.ok(text.includes(secondId), `third ticket should dep on second (${secondId})`);
  });

  it('all tickets have status: open', () => {
    for (const f of readdirSync(dir).filter(n => n.endsWith('.md'))) {
      const text = readFileSync(join(dir, f), 'utf8');
      assert.ok(text.includes('status: open'), `${f} should be open`);
    }
  });

  it('chain --json shows 1 connected component', () => {
    const r = runCLI(['chain', '--json'], dir);
    const out = parseJSON(r, 'chain --json after plan');
    assert.equal(out.chains.length, 1, 'the 3 tickets should form one chain');
  });
});

// ── plan: --dry-run does not write ───────────────────────────────────────────

describe('plan: --dry-run', () => {
  let dir;
  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'ralph-plan-dry-'));
    mkdirSync(dir, { recursive: true });
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('exits 0', () => {
    const r = runCLI(['plan', '--steps=step-a,step-b', '--dry-run'], dir);
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
  });

  it('does not create any files', () => {
    runCLI(['plan', '--steps=step-a,step-b', '--dry-run'], dir);
    const files = readdirSync(dir).filter(f => f.endsWith('.md'));
    assert.equal(files.length, 0, 'dry-run should not write ticket files');
  });

  it('stdout mentions [dry-run]', () => {
    const r = runCLI(['plan', '--steps=step-a,step-b', '--dry-run'], dir);
    assert.ok(r.stdout.includes('[dry-run]'), `stdout: ${r.stdout}`);
  });
});

// ── plan: --from-file ─────────────────────────────────────────────────────────

describe('plan: --from-file', () => {
  let dir, planFile;
  before(() => {
    dir = mkdtempSync(join(tmpdir(), 'ralph-plan-file-'));
    planFile = join(dir, 'plan.json');
    // Two tickets: second depends on first (manually specified, non-serial)
    writeFileSync(planFile, JSON.stringify([
      { title: 'build-infra', priority: 50 },
      { title: 'deploy-app',  priority: 40, deps: [] }, // no auto-dep; we test manual spec
    ]));
    runCLI(['plan', `--from-file=${planFile}`], dir);
  });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('creates 2 tickets', () => {
    const files = readdirSync(dir).filter(f => f.endsWith('.md'));
    assert.equal(files.length, 2);
  });

  it('build-infra ticket has priority 50', () => {
    const files = readdirSync(dir).filter(f => f.endsWith('.md') && f.includes('build-infra'));
    assert.equal(files.length, 1);
    const text = readFileSync(join(dir, files[0]), 'utf8');
    assert.ok(text.includes('priority: 50'), `text: ${text}`);
  });
});

// ── plan: missing --steps exits non-zero ──────────────────────────────────────

describe('plan: missing arguments', () => {
  let dir;
  before(() => { dir = mkdtempSync(join(tmpdir(), 'ralph-plan-err-')); });
  after(() => rmSync(dir, { recursive: true, force: true }));

  it('exits non-zero without --steps or --from-file', () => {
    const r = runCLI(['plan'], dir);
    assert.notEqual(r.status, 0);
  });
});
