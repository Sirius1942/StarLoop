import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import {
  validateBatchPreview,
  renderValidationText,
} from '../bin/starwheel-planning-write-safety-check.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const cliPath = join(root, 'bin', 'starwheel-planning-write-safety-check.mjs');

// ── shared fixtures ───────────────────────────────────────────────────────────

const TICKETS_DIR = join(root, 'doc', 'tickets');

function makeItem(overrides = {}) {
  return {
    ticketId: '042',
    targetPath: join(TICKETS_DIR, '042-some-ticket.md'),
    priority: 5,
    title: 'Some ticket title',
    frontMatter: '---\nid: 042\nstatus: open\n---\n',
    markdownContent: '# Some ticket title\n\nBody text.',
    safetyText: 'read-only; P002 excluded',
    conflict: null,
    ...overrides,
  };
}

// ── validateBatchPreview — pass cases ─────────────────────────────────────────

describe('validateBatchPreview — pass', () => {
  it('returns ok:true for a valid single-item array', () => {
    const result = validateBatchPreview([makeItem()]);
    assert.equal(result.ok, true, JSON.stringify(result.checks));
  });

  it('returns ok:true for multiple valid items', () => {
    const result = validateBatchPreview([
      makeItem({ ticketId: '042', targetPath: join(TICKETS_DIR, '042-a.md'), title: 'A' }),
      makeItem({ ticketId: '043', targetPath: join(TICKETS_DIR, '043-b.md'), title: 'B' }),
    ]);
    assert.equal(result.ok, true, JSON.stringify(result.checks));
  });

  it('exposes itemCount equal to array length', () => {
    const result = validateBatchPreview([makeItem(), makeItem({ ticketId: '043', targetPath: join(TICKETS_DIR, '043-b.md') })]);
    assert.equal(result.itemCount, 2);
  });

  it('accepts write-envelope shape with ok metadata', () => {
    const result = validateBatchPreview({
      items: [makeItem()],
      created: 1,
      skipped: 0,
    });
    assert.equal(result.ok, true, JSON.stringify(result.checks));
    assert.equal(result.hasWriteMetadata, true);
    assert.equal(result.created, 1);
    assert.equal(result.skipped, 0);
  });
});

// ── validateBatchPreview — fail cases ─────────────────────────────────────────

describe('validateBatchPreview — fail', () => {
  it('fails on duplicate ticketId', () => {
    const result = validateBatchPreview([
      makeItem({ ticketId: '042', targetPath: join(TICKETS_DIR, '042-a.md') }),
      makeItem({ ticketId: '042', targetPath: join(TICKETS_DIR, '042-b.md') }),
    ]);
    assert.equal(result.ok, false);
    const check = result.checks.find((c) => c.name === 'unique-ids');
    assert.ok(check && !check.ok, 'unique-ids check should fail');
  });

  it('fails on duplicate targetPath', () => {
    const path = join(TICKETS_DIR, '042-dup.md');
    const result = validateBatchPreview([
      makeItem({ ticketId: '042', targetPath: path }),
      makeItem({ ticketId: '043', targetPath: path }),
    ]);
    assert.equal(result.ok, false);
    const check = result.checks.find((c) => c.name === 'unique-paths');
    assert.ok(check && !check.ok, 'unique-paths check should fail');
  });

  it('fails when targetPath escapes doc/tickets/', () => {
    const result = validateBatchPreview([
      makeItem({ targetPath: '/tmp/evil.md' }),
    ]);
    assert.equal(result.ok, false);
    const check = result.checks.find((c) => c.name === 'safe-paths');
    assert.ok(check && !check.ok, 'safe-paths check should fail');
  });

  it('fails when title contains P002', () => {
    process.env.STARLOOP_EXCLUDE_PATTERN = 'P002';
    try {
      const result = validateBatchPreview([
        makeItem({ title: 'P002 commercialisation plan' }),
      ]);
      assert.equal(result.ok, false);
      const check = result.checks.find((c) => c.name === 'no-excluded-content');
      assert.ok(check && !check.ok, 'no-excluded-content check should fail for P002 title');
    } finally {
      delete process.env.STARLOOP_EXCLUDE_PATTERN;
    }
  });

  it('fails when title contains commercialisation', () => {
    process.env.STARLOOP_EXCLUDE_PATTERN = 'commercialisation';
    try {
      const result = validateBatchPreview([
        makeItem({ title: 'commercialisation strategy' }),
      ]);
      assert.equal(result.ok, false);
      const check = result.checks.find((c) => c.name === 'no-excluded-content');
      assert.ok(check && !check.ok, 'no-excluded-content check should fail for commercialisation');
    } finally {
      delete process.env.STARLOOP_EXCLUDE_PATTERN;
    }
  });

  it('fails when markdownContent is missing', () => {
    const result = validateBatchPreview([
      makeItem({ markdownContent: '' }),
    ]);
    assert.equal(result.ok, false);
    const check = result.checks.find((c) => c.name === 'has-content');
    assert.ok(check && !check.ok, 'has-content check should fail');
  });

  it('fails when markdownContent is absent', () => {
    const item = makeItem();
    delete item.markdownContent;
    const result = validateBatchPreview([item]);
    assert.equal(result.ok, false);
  });

  it('fails on empty array', () => {
    const result = validateBatchPreview([]);
    assert.equal(result.ok, false);
    const check = result.checks.find((c) => c.name === 'non-empty');
    assert.ok(check && !check.ok, 'non-empty check should fail');
  });

  it('fails on non-array/non-envelope input', () => {
    const result = validateBatchPreview('just a string');
    assert.equal(result.ok, false);
    const check = result.checks.find((c) => c.name === 'valid-shape');
    assert.ok(check && !check.ok, 'valid-shape check should fail');
  });
});

// ── renderValidationText ──────────────────────────────────────────────────────

describe('renderValidationText', () => {
  it('includes PASS for valid payload', () => {
    const result = validateBatchPreview([makeItem()]);
    const text = renderValidationText(result);
    assert.ok(text.includes('PASS'), 'should contain PASS');
  });

  it('includes FAIL for invalid payload', () => {
    const result = validateBatchPreview([makeItem({ markdownContent: '' })]);
    const text = renderValidationText(result);
    assert.ok(text.includes('FAIL'), 'should contain FAIL');
  });

  it('includes item count', () => {
    const result = validateBatchPreview([makeItem()]);
    const text = renderValidationText(result);
    assert.ok(text.includes('1'), 'should include item count');
  });

  it('mentions write metadata when present', () => {
    const result = validateBatchPreview({ items: [makeItem()], created: 1, skipped: 0 });
    const text = renderValidationText(result);
    assert.ok(/created/i.test(text), 'should mention created');
    assert.ok(/skipped/i.test(text), 'should mention skipped');
  });

  it('includes [starwheel-planning-write-safety-check] header', () => {
    const result = validateBatchPreview([makeItem()]);
    const text = renderValidationText(result);
    assert.ok(text.includes('[starwheel-planning-write-safety-check]'), 'should include module header');
  });
});

// ── CLI — stdin input ─────────────────────────────────────────────────────────

describe('starwheel-planning-write-safety-check CLI — stdin', () => {
  it('exits 0 and prints PASS for valid JSON array via stdin', () => {
    const input = JSON.stringify([makeItem()]);
    const result = spawnSync('node', [cliPath], {
      input,
      encoding: 'utf8',
      cwd: root,
    });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('PASS'), `stdout: ${result.stdout}`);
  });

  it('exits 1 and prints FAIL for empty array via stdin', () => {
    const result = spawnSync('node', [cliPath], {
      input: '[]',
      encoding: 'utf8',
      cwd: root,
    });
    assert.equal(result.status, 1);
    assert.ok(result.stdout.includes('FAIL'), `stdout: ${result.stdout}`);
  });

  it('exits 1 for invalid JSON via stdin', () => {
    const result = spawnSync('node', [cliPath], {
      input: 'not valid json{{{',
      encoding: 'utf8',
      cwd: root,
    });
    assert.equal(result.status, 1);
  });
});

// ── CLI — file input ──────────────────────────────────────────────────────────

describe('starwheel-planning-write-safety-check CLI — file input', () => {
  const tmpDir = join(root, 'logs', '.test-safety-check');

  it('exits 0 and prints PASS via --input=<path>', () => {
    mkdirSync(tmpDir, { recursive: true });
    const f = join(tmpDir, 'valid.json');
    writeFileSync(f, JSON.stringify([makeItem()]), 'utf8');
    const result = spawnSync('node', [cliPath, `--input=${f}`], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('PASS'), `stdout: ${result.stdout}`);
    rmSync(tmpDir, { recursive: true });
  });

  it('exits 1 via --input for invalid JSON file', () => {
    mkdirSync(tmpDir, { recursive: true });
    const f = join(tmpDir, 'bad.json');
    writeFileSync(f, '{ broken json', 'utf8');
    const result = spawnSync('node', [cliPath, `--input=${f}`], { encoding: 'utf8', cwd: root });
    assert.equal(result.status, 1);
    rmSync(tmpDir, { recursive: true });
  });
});

// ── CLI — --json output ───────────────────────────────────────────────────────

describe('starwheel-planning-write-safety-check CLI — --json output', () => {
  it('emits parseable JSON with ok:true for valid input', () => {
    const input = JSON.stringify([makeItem()]);
    const result = spawnSync('node', [cliPath, '--json'], {
      input,
      encoding: 'utf8',
      cwd: root,
    });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `stdout: ${result.stdout}`);
    assert.equal(parsed.ok, true, 'ok should be true');
    assert.ok(typeof parsed.itemCount === 'number', 'itemCount should be present');
    assert.ok(Array.isArray(parsed.checks), 'checks should be an array');
  });

  it('emits ok:false for invalid input with --json', () => {
    const input = JSON.stringify([makeItem({ markdownContent: '' })]);
    const result = spawnSync('node', [cliPath, '--json'], {
      input,
      encoding: 'utf8',
      cwd: root,
    });
    assert.equal(result.status, 1);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.ok, false);
  });

  it('emits error object for invalid JSON with --json', () => {
    const result = spawnSync('node', [cliPath, '--json'], {
      input: 'not json',
      encoding: 'utf8',
      cwd: root,
    });
    assert.equal(result.status, 1);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.ok, false);
    assert.ok(typeof parsed.error === 'string', 'error field should be present');
  });

  it('--json output contains itemCount and checks fields', () => {
    const items = [
      makeItem({ ticketId: '042', targetPath: join(TICKETS_DIR, '042-a.md') }),
      makeItem({ ticketId: '043', targetPath: join(TICKETS_DIR, '043-b.md') }),
    ];
    const result = spawnSync('node', [cliPath, '--json'], {
      input: JSON.stringify(items),
      encoding: 'utf8',
      cwd: root,
    });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.itemCount, 2);
    assert.ok(parsed.checks.length > 0, 'should have at least one check');
  });
});

// ── CLI pipe smoke test ───────────────────────────────────────────────────────

describe('starwheel-planning-write-safety-check CLI — batch-preview pipe', () => {
  const batchPreviewCli = join(root, 'bin', 'starwheel-planning-batch-preview.mjs');
  const FIXTURE_MIXED = join(__dirname, 'fixtures', 'scanner-report-mixed.json');

  it('piping batch-preview --json into safety-check exits 0', () => {
    const batchResult = spawnSync(
      'node', [batchPreviewCli, `--input=${FIXTURE_MIXED}`, '--limit=2', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(batchResult.status, 0, `batch-preview stderr: ${batchResult.stderr}`);

    const checkResult = spawnSync('node', [cliPath, '--json'], {
      input: batchResult.stdout,
      encoding: 'utf8',
      cwd: root,
    });
    assert.equal(checkResult.status, 0, `safety-check stderr: ${checkResult.stderr}`);
    const parsed = JSON.parse(checkResult.stdout);
    assert.equal(parsed.ok, true, `checks: ${JSON.stringify(parsed.checks)}`);
    assert.ok(typeof parsed.itemCount === 'number');
  });
});
