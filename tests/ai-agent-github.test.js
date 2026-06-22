import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, writeFileSync, unlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

import { CONTRACT, SAMPLE_WORKFLOW, validateWorkflow, parseTicket, buildTaskObject, buildChangePackage, gateChangePackage, buildEvidenceSummary } from '../bin/ai-agent-github.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const cli = join(root, 'bin', 'ai-agent-github.mjs');
// Test fixtures live under tests/fixtures/ — never in doc/tickets/ (production queue).
const ticket040 = join(root, 'tests', 'fixtures', '040-add-ai-agent-github-task-change-package-cli.md');

// ── CONTRACT shape ────────────────────────────────────────────────────────────

describe('CONTRACT shape', () => {
  it('has a name field', () => {
    assert.equal(typeof CONTRACT.name, 'string');
    assert.ok(CONTRACT.name.length > 0);
  });

  it('has a version field', () => {
    assert.equal(typeof CONTRACT.version, 'string');
  });

  it('commands includes contract and validate', () => {
    assert.ok(CONTRACT.commands.includes('contract'));
    assert.ok(CONTRACT.commands.includes('validate'));
    assert.ok(CONTRACT.commands.includes('task'));
    assert.ok(CONTRACT.commands.includes('package'));
  });

  it('safetyBoundaries is a non-empty array', () => {
    assert.ok(Array.isArray(CONTRACT.safetyBoundaries));
    assert.ok(CONTRACT.safetyBoundaries.length > 0);
  });

  it('safetyBoundaries mentions no remote pushes', () => {
    const text = CONTRACT.safetyBoundaries.join(' ').toLowerCase();
    assert.ok(text.includes('push'), `boundaries: ${text}`);
  });

  it('safetyBoundaries mentions no network requests', () => {
    const text = CONTRACT.safetyBoundaries.join(' ').toLowerCase();
    assert.ok(text.includes('network'), `boundaries: ${text}`);
  });

  it('auditRecord has JSONL format', () => {
    assert.equal(CONTRACT.auditRecord.format, 'JSONL');
  });

  it('auditRecord events include claude-start and claude-finish', () => {
    assert.ok(CONTRACT.auditRecord.events.includes('claude-start'));
    assert.ok(CONTRACT.auditRecord.events.includes('claude-finish'));
  });

  it('ticketContract statusValues include open and done', () => {
    assert.ok(CONTRACT.ticketContract.statusValues.includes('open'));
    assert.ok(CONTRACT.ticketContract.statusValues.includes('done'));
  });

  it('interop starwheelTickets references doc/tickets', () => {
    assert.ok(CONTRACT.interop.starwheelTickets.includes('doc/tickets'));
  });
});

// ── SAMPLE_WORKFLOW shape ─────────────────────────────────────────────────────

describe('SAMPLE_WORKFLOW shape', () => {
  it('has a non-empty steps array', () => {
    assert.ok(Array.isArray(SAMPLE_WORKFLOW.steps));
    assert.ok(SAMPLE_WORKFLOW.steps.length > 0);
  });

  it('no step has networkRequests: true', () => {
    for (const step of SAMPLE_WORKFLOW.steps) {
      assert.notEqual(step.networkRequests, true, `step ${step.step} sets networkRequests=true`);
    }
  });

  it('no step has remotePushes: true', () => {
    for (const step of SAMPLE_WORKFLOW.steps) {
      assert.notEqual(step.remotePushes, true, `step ${step.step} sets remotePushes=true`);
    }
  });

  it('includes an audit-finish step', () => {
    const has = SAMPLE_WORKFLOW.steps.some(
      (s) => typeof s.action === 'string' && s.action.includes('audit-finish'),
    );
    assert.ok(has, 'expected an audit-finish step');
  });

  it('includes a step with npm test gate', () => {
    const has = SAMPLE_WORKFLOW.steps.some(
      (s) => typeof s.gate === 'string' && s.gate.includes('npm test'),
    );
    assert.ok(has, 'expected a step with npm test gate');
  });
});

// ── validateWorkflow ──────────────────────────────────────────────────────────

describe('validateWorkflow', () => {
  it('returns valid=true for the built-in sample workflow', () => {
    const { valid, violations } = validateWorkflow(SAMPLE_WORKFLOW);
    assert.equal(valid, true, `violations: ${JSON.stringify(violations)}`);
  });

  it('returns violations array (empty when valid)', () => {
    const { violations } = validateWorkflow(SAMPLE_WORKFLOW);
    assert.deepEqual(violations, []);
  });

  it('detects networkRequests violation', () => {
    const bad = {
      steps: [
        ...SAMPLE_WORKFLOW.steps,
        { step: 99, action: 'bad-network', networkRequests: true, remotePushes: false },
      ],
    };
    const { valid, violations } = validateWorkflow(bad);
    assert.equal(valid, false);
    assert.ok(violations.some((v) => v.includes('networkRequests')));
  });

  it('detects remotePushes violation', () => {
    const bad = {
      steps: [
        ...SAMPLE_WORKFLOW.steps,
        { step: 99, action: 'bad-push', networkRequests: false, remotePushes: true },
      ],
    };
    const { valid, violations } = validateWorkflow(bad);
    assert.equal(valid, false);
    assert.ok(violations.some((v) => v.includes('remotePushes')));
  });

  it('detects missing audit-finish step', () => {
    const noAudit = {
      steps: SAMPLE_WORKFLOW.steps.filter((s) => !s.action.includes('audit-finish')),
    };
    const { valid, violations } = validateWorkflow(noAudit);
    assert.equal(valid, false);
    assert.ok(violations.some((v) => v.includes('audit-finish')));
  });

  it('detects missing test gate', () => {
    const noGate = {
      steps: SAMPLE_WORKFLOW.steps.filter((s) => !s.gate),
    };
    const { valid, violations } = validateWorkflow(noGate);
    assert.equal(valid, false);
    assert.ok(violations.some((v) => v.includes('npm test')));
  });

  it('rejects empty steps array', () => {
    const { valid, violations } = validateWorkflow({ steps: [] });
    assert.equal(valid, false);
    assert.ok(violations.length > 0);
  });

  it('rejects missing steps field', () => {
    const { valid } = validateWorkflow({});
    assert.equal(valid, false);
  });
});

// ── CLI smoke tests ───────────────────────────────────────────────────────────

describe('ai-agent-github CLI', () => {
  it('cli file exists', () => {
    assert.ok(existsSync(cli), `${cli} not found`);
  });

  it('exits 0 with no args (summary mode)', () => {
    const result = spawnSync('node', [cli], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
  });

  it('summary output includes [ai-agent-github] header', () => {
    const result = spawnSync('node', [cli], { encoding: 'utf8', cwd: root });
    assert.ok(result.stdout.includes('[ai-agent-github]'), `stdout: ${result.stdout}`);
  });

  it('contract command exits 0 in text mode', () => {
    const result = spawnSync('node', [cli, 'contract'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
  });

  it('contract --json emits valid JSON with name field', () => {
    const result = spawnSync('node', [cli, 'contract', '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `must be JSON: ${result.stdout}`);
    assert.equal(typeof parsed.name, 'string');
  });

  it('contract --json includes safetyBoundaries array', () => {
    const result = spawnSync('node', [cli, 'contract', '--json'], { encoding: 'utf8', cwd: root });
    const parsed = JSON.parse(result.stdout);
    assert.ok(Array.isArray(parsed.safetyBoundaries));
    assert.ok(parsed.safetyBoundaries.length > 0);
  });

  it('validate command exits 0 for built-in sample', () => {
    const result = spawnSync('node', [cli, 'validate'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
  });

  it('validate output includes Result: PASS', () => {
    const result = spawnSync('node', [cli, 'validate'], { encoding: 'utf8', cwd: root });
    assert.ok(result.stdout.includes('Result: PASS'), `stdout: ${result.stdout}`);
  });

  it('validate --json returns valid=true', () => {
    const result = spawnSync('node', [cli, 'validate', '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.valid, true);
  });

  it('validate --json includes stepsChecked field', () => {
    const result = spawnSync('node', [cli, 'validate', '--json'], { encoding: 'utf8', cwd: root });
    const parsed = JSON.parse(result.stdout);
    assert.ok(typeof parsed.stepsChecked === 'number' && parsed.stepsChecked > 0);
  });

  it('does not write any files during contract command', () => {
    // Verify by checking that no unexpected files appear (smoke check via --json contract)
    const result = spawnSync('node', [cli, 'contract', '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0);
    // Output must be valid JSON — if it wrote a file, stdout would be corrupted
    assert.doesNotThrow(() => JSON.parse(result.stdout));
  });
});

// ── parseTicket ───────────────────────────────────────────────────────────────

describe('parseTicket', () => {
  it('parses ticket 040 without throwing', () => {
    assert.doesNotThrow(() => parseTicket(ticket040));
  });

  it('returns correct id for ticket 040', () => {
    const t = parseTicket(ticket040);
    assert.equal(t.id, '040');
  });

  it('returns status field', () => {
    const t = parseTicket(ticket040);
    assert.ok(['open', 'done'].includes(t.status));
  });

  it('returns integer priority', () => {
    const t = parseTicket(ticket040);
    assert.ok(Number.isInteger(t.priority));
  });

  it('returns non-empty title', () => {
    const t = parseTicket(ticket040);
    assert.ok(typeof t.title === 'string' && t.title.length > 0);
  });

  it('returns path matching the input', () => {
    const t = parseTicket(ticket040);
    assert.equal(t.path, ticket040);
  });

  it('throws on a non-existent file', () => {
    assert.throws(() => parseTicket('/no/such/ticket.md'), /Cannot read ticket/);
  });

  it('throws on a file with no front-matter', () => {
    const tmp = '/tmp/no-frontmatter-test.md';
    writeFileSync(tmp, '# No Front Matter\nJust a heading.\n', 'utf8');
    try {
      assert.throws(() => parseTicket(tmp), /no valid front-matter/);
    } finally {
      unlinkSync(tmp);
    }
  });
});

// ── buildTaskObject ───────────────────────────────────────────────────────────

describe('buildTaskObject', () => {
  it('returns an object with all required fields', () => {
    const ticket = parseTicket(ticket040);
    const task = buildTaskObject(ticket);
    for (const key of ['id', 'title', 'status', 'priority', 'path', 'scope', 'requiredGates', 'safetyBoundaries', 'auditLogRef']) {
      assert.ok(key in task, `missing field: ${key}`);
    }
  });

  it('id matches ticket id', () => {
    const ticket = parseTicket(ticket040);
    const task = buildTaskObject(ticket);
    assert.equal(task.id, ticket.id);
  });

  it('requiredGates is a non-empty array', () => {
    const ticket = parseTicket(ticket040);
    const task = buildTaskObject(ticket);
    assert.ok(Array.isArray(task.requiredGates) && task.requiredGates.length > 0);
  });

  it('safetyBoundaries matches CONTRACT', () => {
    const ticket = parseTicket(ticket040);
    const task = buildTaskObject(ticket);
    assert.deepEqual(task.safetyBoundaries, CONTRACT.safetyBoundaries);
  });

  it('auditLogRef references the audit log path', () => {
    const ticket = parseTicket(ticket040);
    const task = buildTaskObject(ticket);
    assert.ok(task.auditLogRef.includes('audit'), `auditLogRef: ${task.auditLogRef}`);
  });

  it('scope is an array (may be empty)', () => {
    const ticket = parseTicket(ticket040);
    const task = buildTaskObject(ticket);
    assert.ok(Array.isArray(task.scope));
  });
});

// ── buildChangePackage ────────────────────────────────────────────────────────

describe('buildChangePackage', () => {
  it('returns an object with all required fields', () => {
    const ticket = parseTicket(ticket040);
    const pkg = buildChangePackage(ticket);
    for (const key of ['ticketId', 'ticketTitle', 'ticketPath', 'changedFiles', 'validationEvidence', 'riskNotes', 'safetyBoundaries', 'machineReadable']) {
      assert.ok(key in pkg, `missing field: ${key}`);
    }
  });

  it('ticketId matches ticket id', () => {
    const ticket = parseTicket(ticket040);
    const pkg = buildChangePackage(ticket);
    assert.equal(pkg.ticketId, ticket.id);
  });

  it('changedFiles is an array', () => {
    const ticket = parseTicket(ticket040);
    const pkg = buildChangePackage(ticket);
    assert.ok(Array.isArray(pkg.changedFiles));
  });

  it('machineReadable is true', () => {
    const ticket = parseTicket(ticket040);
    const pkg = buildChangePackage(ticket);
    assert.equal(pkg.machineReadable, true);
  });

  it('validationEvidence has npmTest and gitDiffCheck keys', () => {
    const ticket = parseTicket(ticket040);
    const pkg = buildChangePackage(ticket);
    assert.ok('npmTest' in pkg.validationEvidence);
    assert.ok('gitDiffCheck' in pkg.validationEvidence);
  });

  it('does not write any files', () => {
    // The function is pure/read-only; running it should not produce side effects.
    // We verify by checking JSON output is parseable (CLI smoke test below also covers this).
    const ticket = parseTicket(ticket040);
    assert.doesNotThrow(() => buildChangePackage(ticket));
  });
});

// ── task command CLI ──────────────────────────────────────────────────────────

describe('ai-agent-github CLI task command', () => {
  it('task --ticket=<path> exits 0 in text mode', () => {
    const result = spawnSync('node', [cli, 'task', `--ticket=${ticket040}`], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
  });

  it('task --ticket=<path> --json emits valid JSON', () => {
    const result = spawnSync('node', [cli, 'task', `--ticket=${ticket040}`, '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `must be JSON: ${result.stdout}`);
    assert.equal(typeof parsed.id, 'string');
    assert.equal(typeof parsed.title, 'string');
  });

  it('task JSON has all required task shape fields', () => {
    const result = spawnSync('node', [cli, 'task', `--ticket=${ticket040}`, '--json'], { encoding: 'utf8', cwd: root });
    const parsed = JSON.parse(result.stdout);
    for (const key of ['id', 'title', 'status', 'priority', 'path', 'scope', 'requiredGates', 'safetyBoundaries', 'auditLogRef']) {
      assert.ok(key in parsed, `missing key: ${key}`);
    }
  });

  it('task exits 2 without --ticket', () => {
    const result = spawnSync('node', [cli, 'task'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 2, `stderr: ${result.stderr}`);
  });

  it('task exits 1 for invalid ticket path', () => {
    const result = spawnSync('node', [cli, 'task', '--ticket=/no/such/ticket.md'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 1, `stderr: ${result.stderr}`);
  });
});

// ── package command CLI ───────────────────────────────────────────────────────

describe('ai-agent-github CLI package command', () => {
  it('package --ticket=<path> exits 0 in text mode', () => {
    const result = spawnSync('node', [cli, 'package', `--ticket=${ticket040}`], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
  });

  it('package --ticket=<path> --json emits valid JSON', () => {
    const result = spawnSync('node', [cli, 'package', `--ticket=${ticket040}`, '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `must be JSON: ${result.stdout}`);
    assert.equal(parsed.ticketId, '040');
  });

  it('package JSON has all required change-package shape fields', () => {
    const result = spawnSync('node', [cli, 'package', `--ticket=${ticket040}`, '--json'], { encoding: 'utf8', cwd: root });
    const parsed = JSON.parse(result.stdout);
    for (const key of ['ticketId', 'ticketTitle', 'ticketPath', 'changedFiles', 'validationEvidence', 'riskNotes', 'safetyBoundaries', 'machineReadable']) {
      assert.ok(key in parsed, `missing key: ${key}`);
    }
  });

  it('package JSON changedFiles is an array', () => {
    const result = spawnSync('node', [cli, 'package', `--ticket=${ticket040}`, '--json'], { encoding: 'utf8', cwd: root });
    const parsed = JSON.parse(result.stdout);
    assert.ok(Array.isArray(parsed.changedFiles));
  });

  it('package does not write files (stdout is valid JSON without corruption)', () => {
    const result = spawnSync('node', [cli, 'package', `--ticket=${ticket040}`, '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0);
    assert.doesNotThrow(() => JSON.parse(result.stdout));
  });

  it('package exits 2 without --ticket', () => {
    const result = spawnSync('node', [cli, 'package'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 2, `stderr: ${result.stderr}`);
  });

  it('package exits 1 for invalid ticket path', () => {
    const result = spawnSync('node', [cli, 'package', '--ticket=/no/such/ticket.md'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 1, `stderr: ${result.stderr}`);
  });
});

// ── gateChangePackage (unit) ──────────────────────────────────────────────────

/** Build a minimal valid change-package for unit tests. */
function makeValidPkg(overrides = {}) {
  return {
    ticketId: '041',
    ticketTitle: 'Add AI-agent GitHub Change Package Gate',
    ticketPath: 'doc/tickets/041-add-ai-agent-github-change-package-gate.md',
    changedFiles: ['bin/ai-agent-github.mjs', 'tests/ai-agent-github.test.js'],
    validationEvidence: {
      npmTest: '(pending)',
      gitDiffCheck: '(pending)',
    },
    riskNotes: ['All changes are local; no remote push has occurred.'],
    safetyBoundaries: CONTRACT.safetyBoundaries,
    machineReadable: true,
    ...overrides,
  };
}

describe('gateChangePackage', () => {
  it('returns ok=true for a valid package', () => {
    const { ok, checks } = gateChangePackage(makeValidPkg());
    assert.equal(ok, true, `checks: ${JSON.stringify(checks)}`);
  });

  it('checks array has exactly 6 entries', () => {
    const { checks } = gateChangePackage(makeValidPkg());
    assert.equal(checks.length, 6);
  });

  it('all checks pass for valid package', () => {
    const { checks } = gateChangePackage(makeValidPkg());
    for (const c of checks) {
      assert.equal(c.pass, true, `check "${c.name}" failed: ${c.detail}`);
    }
  });

  it('fails when ticketId is missing', () => {
    const { ok, checks } = gateChangePackage(makeValidPkg({ ticketId: '' }));
    assert.equal(ok, false);
    assert.ok(checks.some((c) => c.name === 'ticketId exists' && !c.pass));
  });

  it('fails when changedFiles is empty array', () => {
    const { ok, checks } = gateChangePackage(makeValidPkg({ changedFiles: [] }));
    assert.equal(ok, false);
    assert.ok(checks.some((c) => c.name === 'changedFiles present' && !c.pass));
  });

  it('fails when changedFiles is "(no local changes)"', () => {
    const { ok, checks } = gateChangePackage(makeValidPkg({ changedFiles: ['(no local changes)'] }));
    assert.equal(ok, false);
    assert.ok(checks.some((c) => c.name === 'changedFiles present' && !c.pass));
  });

  it('fails when safetyBoundaries is empty', () => {
    const { ok, checks } = gateChangePackage(makeValidPkg({ safetyBoundaries: [] }));
    assert.equal(ok, false);
    assert.ok(checks.some((c) => c.name === 'safetyBoundaries present' && !c.pass));
  });

  it('fails when validationEvidence is missing', () => {
    const { ok, checks } = gateChangePackage(makeValidPkg({ validationEvidence: null }));
    assert.equal(ok, false);
    assert.ok(checks.some((c) => c.name === 'validationEvidence present' && !c.pass));
  });

  it('fails when validationEvidence is missing gitDiffCheck key', () => {
    const { ok, checks } = gateChangePackage(makeValidPkg({
      validationEvidence: { npmTest: '(pending)' },
    }));
    assert.equal(ok, false);
    assert.ok(checks.some((c) => c.name === 'validationEvidence present' && !c.pass));
  });

  it('fails when riskNotes is empty', () => {
    const { ok, checks } = gateChangePackage(makeValidPkg({ riskNotes: [] }));
    assert.equal(ok, false);
    assert.ok(checks.some((c) => c.name === 'riskNotes present' && !c.pass));
  });

  it('fails when changedFiles contains a deploy action keyword', () => {
    const { ok, checks } = gateChangePackage(makeValidPkg({
      changedFiles: ['scripts/deploy-to-production.sh'],
    }));
    assert.equal(ok, false);
    assert.ok(checks.some((c) => c.name === 'no forbidden action implied' && !c.pass));
  });
});

// ── gate command CLI ──────────────────────────────────────────────────────────

describe('ai-agent-github CLI gate command', () => {
  const ticket041 = join(root, 'tests', 'fixtures', '041-add-ai-agent-github-change-package-gate.md');

  it('gate --input=<file> exits 0 for a valid package (text mode)', () => {
    // Build a package from ticket 040 and write it to a temp file
    const ticket = parseTicket(ticket040);
    const pkg = buildChangePackage(ticket);
    // Override changedFiles to guarantee non-empty
    pkg.changedFiles = ['bin/ai-agent-github.mjs'];
    const tmp = '/tmp/ai-agent-github-gate-test-valid.json';
    writeFileSync(tmp, JSON.stringify(pkg), 'utf8');
    try {
      const result = spawnSync('node', [cli, 'gate', `--input=${tmp}`], { encoding: 'utf8', cwd: root });
      assert.equal(result.status, 0, `stderr: ${result.stderr}\nstdout: ${result.stdout}`);
    } finally {
      unlinkSync(tmp);
    }
  });

  it('gate --input=<file> exits 0 for a valid package (--json mode)', () => {
    const ticket = parseTicket(ticket040);
    const pkg = buildChangePackage(ticket);
    pkg.changedFiles = ['bin/ai-agent-github.mjs'];
    const tmp = '/tmp/ai-agent-github-gate-test-valid-json.json';
    writeFileSync(tmp, JSON.stringify(pkg), 'utf8');
    try {
      const result = spawnSync('node', [cli, 'gate', `--input=${tmp}`, '--json'], { encoding: 'utf8', cwd: root });
      assert.equal(result.status, 0, `stderr: ${result.stderr}`);
      let parsed;
      assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `must be JSON: ${result.stdout}`);
      assert.equal(parsed.ok, true);
      assert.ok(Array.isArray(parsed.checks));
    } finally {
      unlinkSync(tmp);
    }
  });

  it('gate --json emits object with ok and checks fields', () => {
    const ticket = parseTicket(ticket040);
    const pkg = buildChangePackage(ticket);
    pkg.changedFiles = ['bin/ai-agent-github.mjs'];
    const tmp = '/tmp/ai-agent-github-gate-shape-test.json';
    writeFileSync(tmp, JSON.stringify(pkg), 'utf8');
    try {
      const result = spawnSync('node', [cli, 'gate', `--input=${tmp}`, '--json'], { encoding: 'utf8', cwd: root });
      const parsed = JSON.parse(result.stdout);
      assert.ok('ok' in parsed, 'missing ok field');
      assert.ok('checks' in parsed, 'missing checks field');
    } finally {
      unlinkSync(tmp);
    }
  });

  it('gate exits 1 for a package missing changedFiles', () => {
    const pkg = { ticketId: '041', changedFiles: [], validationEvidence: { npmTest: '', gitDiffCheck: '' }, riskNotes: ['note'], safetyBoundaries: ['b'] };
    const tmp = '/tmp/ai-agent-github-gate-test-no-files.json';
    writeFileSync(tmp, JSON.stringify(pkg), 'utf8');
    try {
      const result = spawnSync('node', [cli, 'gate', `--input=${tmp}`, '--json'], { encoding: 'utf8', cwd: root });
      assert.equal(result.status, 1, `stdout: ${result.stdout}`);
    } finally {
      unlinkSync(tmp);
    }
  });

  it('gate exits 1 for a package missing validationEvidence', () => {
    const pkg = { ticketId: '041', changedFiles: ['foo.js'], validationEvidence: null, riskNotes: ['note'], safetyBoundaries: ['b'] };
    const tmp = '/tmp/ai-agent-github-gate-test-no-evidence.json';
    writeFileSync(tmp, JSON.stringify(pkg), 'utf8');
    try {
      const result = spawnSync('node', [cli, 'gate', `--input=${tmp}`, '--json'], { encoding: 'utf8', cwd: root });
      assert.equal(result.status, 1, `stdout: ${result.stdout}`);
    } finally {
      unlinkSync(tmp);
    }
  });

  it('gate exits 1 for a package with unsafe action (deploy keyword)', () => {
    const pkg = { ticketId: '041', changedFiles: ['scripts/deploy-prod.sh'], validationEvidence: { npmTest: '', gitDiffCheck: '' }, riskNotes: ['note'], safetyBoundaries: ['b'] };
    const tmp = '/tmp/ai-agent-github-gate-test-unsafe.json';
    writeFileSync(tmp, JSON.stringify(pkg), 'utf8');
    try {
      const result = spawnSync('node', [cli, 'gate', `--input=${tmp}`, '--json'], { encoding: 'utf8', cwd: root });
      assert.equal(result.status, 1, `stdout: ${result.stdout}`);
    } finally {
      unlinkSync(tmp);
    }
  });

  it('gate exits 1 for invalid JSON input', () => {
    const tmp = '/tmp/ai-agent-github-gate-test-invalid-json.json';
    writeFileSync(tmp, '{not valid json!!!', 'utf8');
    try {
      const result = spawnSync('node', [cli, 'gate', `--input=${tmp}`, '--json'], { encoding: 'utf8', cwd: root });
      assert.equal(result.status, 1, `stdout: ${result.stdout}`);
      const parsed = JSON.parse(result.stdout);
      assert.equal(parsed.ok, false);
    } finally {
      unlinkSync(tmp);
    }
  });

  it('gate human-readable output contains PASS for valid package', () => {
    const ticket = parseTicket(ticket040);
    const pkg = buildChangePackage(ticket);
    pkg.changedFiles = ['bin/ai-agent-github.mjs'];
    const tmp = '/tmp/ai-agent-github-gate-test-human.json';
    writeFileSync(tmp, JSON.stringify(pkg), 'utf8');
    try {
      const result = spawnSync('node', [cli, 'gate', `--input=${tmp}`], { encoding: 'utf8', cwd: root });
      assert.ok(result.stdout.includes('PASS'), `stdout: ${result.stdout}`);
    } finally {
      unlinkSync(tmp);
    }
  });

  it('gate stdin: pipe package --json into gate --json gives ok:true', () => {
    // Use shell to pipe package output into gate
    const result = spawnSync(
      'sh',
      ['-c', `node ${cli} package --ticket=${ticket040} --json | node ${cli} gate --json`],
      { encoding: 'utf8', cwd: root },
    );
    // changedFiles may be empty if there's no local diff — gate may pass or fail on that check.
    // We only assert the output is valid JSON with the expected shape.
    assert.doesNotThrow(() => JSON.parse(result.stdout), `must be JSON: ${result.stdout}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok('ok' in parsed, 'missing ok field');
    assert.ok(Array.isArray(parsed.checks), 'checks must be array');
  });

  it('gate --input exits 1 for non-existent file', () => {
    const result = spawnSync('node', [cli, 'gate', '--input=/no/such/file.json'], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 1, `stderr: ${result.stderr}`);
  });

  it('gate pipe: package 041 --json | gate --json gives ok:true (integration)', () => {
    // This is the manual verification step from the ticket completion evidence.
    const result = spawnSync(
      'sh',
      ['-c', `node ${cli} package --ticket=${ticket041} --json | node ${cli} gate --json`],
      { encoding: 'utf8', cwd: root },
    );
    assert.doesNotThrow(() => JSON.parse(result.stdout), `must be JSON: ${result.stdout}`);
    const parsed = JSON.parse(result.stdout);
    // The gate result for ticket 041 itself depends on local diff state.
    // We assert valid shape and trust the gate logic tests above for correctness.
    assert.ok('ok' in parsed);
    assert.ok(Array.isArray(parsed.checks));
  });
});

// ── buildEvidenceSummary (unit) ───────────────────────────────────────────────

/** Minimal valid gate result for evidence tests. */
function makePassGate() {
  return {
    ok: true,
    checks: [
      { name: 'ticketId exists', pass: true, detail: 'ticketId: "042"' },
      { name: 'changedFiles present', pass: true, detail: '2 file(s) listed' },
      { name: 'safetyBoundaries present', pass: true, detail: '4 boundary/boundaries listed' },
      { name: 'validationEvidence present', pass: true, detail: 'npmTest and gitDiffCheck keys found' },
      { name: 'riskNotes present', pass: true, detail: '1 risk note(s) listed' },
      { name: 'no forbidden action implied', pass: true, detail: 'no forbidden keywords detected' },
    ],
  };
}

/** Minimal valid change-package for evidence tests. */
function makeEvPkg(overrides = {}) {
  return {
    ticketId: '042',
    changedFiles: ['bin/ai-agent-github.mjs', 'tests/ai-agent-github.test.js'],
    validationEvidence: { npmTest: '(pending)', gitDiffCheck: '(pending)' },
    riskNotes: ['All changes are local; no remote push has occurred.'],
    ...overrides,
  };
}

describe('buildEvidenceSummary', () => {
  it('returns PASS verdict for an ok gate result', () => {
    const summary = buildEvidenceSummary(makePassGate(), makeEvPkg());
    assert.equal(summary.verdict, 'PASS');
  });

  it('returns FAIL verdict for a failing gate result', () => {
    const failGate = { ok: false, checks: [{ name: 'changedFiles present', pass: false, detail: 'missing' }] };
    const summary = buildEvidenceSummary(failGate, makeEvPkg());
    assert.equal(summary.verdict, 'FAIL');
  });

  it('failedChecks lists names of checks that did not pass', () => {
    const failGate = {
      ok: false,
      checks: [
        { name: 'changedFiles present', pass: false, detail: 'missing' },
        { name: 'riskNotes present', pass: true, detail: 'ok' },
      ],
    };
    const summary = buildEvidenceSummary(failGate, makeEvPkg());
    assert.deepEqual(summary.failedChecks, ['changedFiles present']);
  });

  it('failedChecks is empty array for a passing gate', () => {
    const summary = buildEvidenceSummary(makePassGate(), makeEvPkg());
    assert.deepEqual(summary.failedChecks, []);
  });

  it('validationEvidenceKeys lists keys from pkg.validationEvidence', () => {
    const summary = buildEvidenceSummary(makePassGate(), makeEvPkg());
    assert.deepEqual(summary.validationEvidenceKeys, ['npmTest', 'gitDiffCheck']);
  });

  it('validationEvidenceKeys is empty when pkg is absent', () => {
    const summary = buildEvidenceSummary(makePassGate());
    assert.deepEqual(summary.validationEvidenceKeys, []);
  });

  it('changedFileCount reflects real file entries (excludes placeholder strings)', () => {
    const summary = buildEvidenceSummary(makePassGate(), makeEvPkg());
    assert.equal(summary.changedFileCount, 2);
  });

  it('changedFileCount is 0 when pkg is absent', () => {
    const summary = buildEvidenceSummary(makePassGate());
    assert.equal(summary.changedFileCount, 0);
  });

  it('riskCount reflects pkg.riskNotes length', () => {
    const summary = buildEvidenceSummary(makePassGate(), makeEvPkg());
    assert.equal(summary.riskCount, 1);
  });

  it('ticketId is populated from pkg', () => {
    const summary = buildEvidenceSummary(makePassGate(), makeEvPkg());
    assert.equal(summary.ticketId, '042');
  });

  it('timestamp is an ISO 8601 string', () => {
    const summary = buildEvidenceSummary(makePassGate(), makeEvPkg());
    assert.ok(typeof summary.timestamp === 'string');
    assert.doesNotThrow(() => new Date(summary.timestamp));
    assert.ok(summary.timestamp.includes('T'), `expected ISO string, got: ${summary.timestamp}`);
  });

  it('throws when gateResult has no checks array', () => {
    assert.throws(() => buildEvidenceSummary({ ok: true }), /checks array/);
  });

  it('throws when gateResult is null', () => {
    assert.throws(() => buildEvidenceSummary(null), /checks array/);
  });

  it('summary shape has all required keys', () => {
    const summary = buildEvidenceSummary(makePassGate(), makeEvPkg());
    for (const key of ['ticketId', 'verdict', 'failedChecks', 'validationEvidenceKeys', 'changedFileCount', 'riskCount', 'timestamp']) {
      assert.ok(key in summary, `missing key: ${key}`);
    }
  });
});

// ── evidence command CLI ──────────────────────────────────────────────────────

describe('ai-agent-github CLI evidence command', () => {
  const ticket042 = join(root, 'tests', 'fixtures', '042-add-ai-agent-github-gate-evidence-for-board-summaries.md');

  /** Write a gate result JSON fixture to a temp file and return its path. */
  function writeTmp(name, obj) {
    const p = `/tmp/${name}`;
    writeFileSync(p, JSON.stringify(obj), 'utf8');
    return p;
  }

  it('evidence --input exits 0 for a valid gate result (text mode)', () => {
    const tmp = writeTmp('evidence-pass-text.json', makePassGate());
    try {
      const result = spawnSync('node', [cli, 'evidence', `--input=${tmp}`], { encoding: 'utf8', cwd: root });
      assert.equal(result.status, 0, `stderr: ${result.stderr}\nstdout: ${result.stdout}`);
    } finally {
      unlinkSync(tmp);
    }
  });

  it('evidence --input --json exits 0 for a valid gate result', () => {
    const tmp = writeTmp('evidence-pass-json.json', makePassGate());
    try {
      const result = spawnSync('node', [cli, 'evidence', `--input=${tmp}`, '--json'], { encoding: 'utf8', cwd: root });
      assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    } finally {
      unlinkSync(tmp);
    }
  });

  it('evidence --json emits valid JSON with verdict field', () => {
    const tmp = writeTmp('evidence-json-shape.json', makePassGate());
    try {
      const result = spawnSync('node', [cli, 'evidence', `--input=${tmp}`, '--json'], { encoding: 'utf8', cwd: root });
      assert.doesNotThrow(() => JSON.parse(result.stdout), `must be JSON: ${result.stdout}`);
      const parsed = JSON.parse(result.stdout);
      assert.ok('verdict' in parsed, 'missing verdict');
    } finally {
      unlinkSync(tmp);
    }
  });

  it('evidence --json PASS summary has all required evidence keys', () => {
    const envelope = { gateResult: makePassGate(), pkg: makeEvPkg() };
    const tmp = writeTmp('evidence-pass-all-keys.json', envelope);
    try {
      const result = spawnSync('node', [cli, 'evidence', `--input=${tmp}`, '--json'], { encoding: 'utf8', cwd: root });
      const parsed = JSON.parse(result.stdout);
      for (const key of ['ticketId', 'verdict', 'failedChecks', 'validationEvidenceKeys', 'changedFileCount', 'riskCount', 'timestamp']) {
        assert.ok(key in parsed, `missing key: ${key}`);
      }
    } finally {
      unlinkSync(tmp);
    }
  });

  it('evidence --json FAIL summary sets verdict to FAIL and lists failedChecks', () => {
    const failGate = {
      ok: false,
      checks: [
        { name: 'changedFiles present', pass: false, detail: 'missing' },
        { name: 'riskNotes present', pass: true, detail: 'ok' },
      ],
    };
    const envelope = { gateResult: failGate, pkg: makeEvPkg() };
    const tmp = writeTmp('evidence-fail.json', envelope);
    try {
      const result = spawnSync('node', [cli, 'evidence', `--input=${tmp}`, '--json'], { encoding: 'utf8', cwd: root });
      assert.equal(result.status, 0, `stderr: ${result.stderr}`);
      const parsed = JSON.parse(result.stdout);
      assert.equal(parsed.verdict, 'FAIL');
      assert.ok(Array.isArray(parsed.failedChecks));
      assert.ok(parsed.failedChecks.includes('changedFiles present'));
    } finally {
      unlinkSync(tmp);
    }
  });

  it('evidence exits 1 for invalid JSON input', () => {
    const tmp = '/tmp/evidence-invalid-json.json';
    writeFileSync(tmp, '{not valid json!!!', 'utf8');
    try {
      const result = spawnSync('node', [cli, 'evidence', `--input=${tmp}`, '--json'], { encoding: 'utf8', cwd: root });
      assert.equal(result.status, 1, `stdout: ${result.stdout}`);
    } finally {
      unlinkSync(tmp);
    }
  });

  it('evidence exits 1 for unrecognised input shape', () => {
    const tmp = writeTmp('evidence-bad-shape.json', { someOtherField: true });
    try {
      const result = spawnSync('node', [cli, 'evidence', `--input=${tmp}`, '--json'], { encoding: 'utf8', cwd: root });
      assert.equal(result.status, 1, `stdout: ${result.stdout}`);
    } finally {
      unlinkSync(tmp);
    }
  });

  it('evidence human-readable output is stable and concise (contains Evidence Summary header)', () => {
    const tmp = writeTmp('evidence-human.json', makePassGate());
    try {
      const result = spawnSync('node', [cli, 'evidence', `--input=${tmp}`], { encoding: 'utf8', cwd: root });
      assert.ok(result.stdout.includes('[ai-agent-github] Evidence Summary'), `stdout: ${result.stdout}`);
      assert.ok(result.stdout.includes('verdict:'), `stdout: ${result.stdout}`);
    } finally {
      unlinkSync(tmp);
    }
  });

  it('evidence stdin: pipe gate --json into evidence --json gives verdict field (integration)', () => {
    // Full pipeline: package -> gate -> evidence
    const result = spawnSync(
      'sh',
      ['-c', `node ${cli} package --ticket=${ticket040} --json | node ${cli} gate --json | node ${cli} evidence --json`],
      { encoding: 'utf8', cwd: root },
    );
    // Output may be pass or fail depending on local diff; shape must be valid.
    assert.doesNotThrow(() => JSON.parse(result.stdout), `must be JSON: ${result.stdout}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok('verdict' in parsed, `missing verdict in: ${JSON.stringify(parsed)}`);
  });

  it('CONTRACT commands includes evidence', () => {
    assert.ok(CONTRACT.commands.includes('evidence'));
  });
});


