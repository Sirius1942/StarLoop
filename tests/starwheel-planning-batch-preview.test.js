import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import {
  buildBatchPreviews,
  renderBatchPreviewText,
} from '../bin/starwheel-planning-batch-preview.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const FIXTURE_MIXED = join(__dirname, 'fixtures', 'scanner-report-mixed.json');

// ── shared sample drafts ─────────────────────────────────────────────────────

const SAMPLE_DRAFTS = [
  {
    project: 'alpha',
    ticketTitle: 'Batch audit alpha code quality',
    rationale: 'Alpha needs an audit.',
    safetyNotes: 'read-only; P002 excluded',
    verificationCommands: ['npm test'],
  },
  {
    project: 'beta',
    ticketTitle: 'Batch add test coverage to beta',
    rationale: 'Beta needs tests.',
    safetyNotes: 'read-only; P002 excluded',
    verificationCommands: ['npm test'],
  },
  {
    project: 'gamma',
    ticketTitle: 'Batch improve gamma documentation',
    rationale: 'Gamma needs docs.',
    safetyNotes: 'read-only; P002 excluded',
    verificationCommands: ['npm test'],
  },
];

// ── temp dir helpers ─────────────────────────────────────────────────────────

const tmpBase = join(root, 'logs', '.test-batch-preview');

function makeTmpDir(name, files = []) {
  const dir = join(tmpBase, name);
  mkdirSync(dir, { recursive: true });
  for (const [filename, content] of files) {
    writeFileSync(join(dir, filename), content);
  }
  return dir;
}

after(() => { if (existsSync(tmpBase)) rmSync(tmpBase, { recursive: true }); });

// ── buildBatchPreviews ───────────────────────────────────────────────────────

describe('buildBatchPreviews', () => {
  it('returns an array of length == limit', () => {
    const dir = makeTmpDir('batch-len', []);
    const previews = buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 2, priority: 5, ticketsDir: dir });
    assert.equal(previews.length, 2, 'should return 2 previews for limit=2');
  });

  it('returns all drafts when limit > drafts.length', () => {
    const dir = makeTmpDir('batch-clamp', []);
    const previews = buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 99, priority: 5, ticketsDir: dir });
    assert.equal(previews.length, SAMPLE_DRAFTS.length, 'should cap at drafts.length');
  });

  it('each preview has required fields', () => {
    const dir = makeTmpDir('batch-fields', []);
    const previews = buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 3, priority: 7, ticketsDir: dir });
    const required = ['ticketId', 'targetPath', 'priority', 'title', 'frontMatter', 'markdownContent', 'safetyText', 'conflict'];
    for (const preview of previews) {
      for (const key of required) {
        assert.ok(key in preview, `missing field: ${key}`);
      }
    }
  });

  it('priority is applied to all previews', () => {
    const dir = makeTmpDir('batch-priority', []);
    const previews = buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 3, priority: 9, ticketsDir: dir });
    for (const p of previews) {
      assert.equal(p.priority, 9, 'each preview should have priority 9');
      assert.ok(p.frontMatter.includes('priority: 9'), 'front matter should include priority: 9');
    }
  });

  it('each preview has a unique ticketId', () => {
    const dir = makeTmpDir('batch-unique-ids', []);
    const previews = buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 3, priority: 5, ticketsDir: dir });
    const ids = previews.map((p) => p.ticketId);
    assert.equal(new Set(ids).size, ids.length, 'all ticketIds should be unique');
  });

  it('each preview targetPath ends with .md and is under ticketsDir', () => {
    const dir = makeTmpDir('batch-paths', []);
    const previews = buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 3, priority: 5, ticketsDir: dir });
    for (const p of previews) {
      assert.ok(p.targetPath.startsWith(dir), 'targetPath should be under ticketsDir');
      assert.ok(p.targetPath.endsWith('.md'), 'targetPath should end with .md');
    }
  });

  it('conflict is null for new slugs', () => {
    const dir = makeTmpDir('batch-no-conflict', []);
    const previews = buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 3, priority: 5, ticketsDir: dir });
    for (const p of previews) {
      assert.equal(p.conflict, null, 'conflict should be null for fresh tickets');
    }
  });

  it('conflict is set when a slug already exists', () => {
    const dir = makeTmpDir('batch-conflict', [['001-batch-audit-alpha-code-quality.md', '---\n---\n']]);
    const previews = buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 3, priority: 5, ticketsDir: dir });
    const conflicted = previews.find((p) => p.title === SAMPLE_DRAFTS[0].ticketTitle);
    assert.ok(conflicted, 'first draft preview should exist');
    assert.ok(conflicted.conflict !== null, 'conflict field should be set');
  });

  it('intra-batch duplicates are detected', () => {
    const dir = makeTmpDir('batch-intra-dup', []);
    const draftsWithDup = [
      SAMPLE_DRAFTS[0],
      { ...SAMPLE_DRAFTS[0] }, // same title → same slug
    ];
    const previews = buildBatchPreviews({ drafts: draftsWithDup, limit: 2, priority: 5, ticketsDir: dir });
    assert.equal(previews[0].conflict, null, 'first occurrence should have no conflict');
    assert.ok(previews[1].conflict !== null, 'second occurrence should have a conflict');
  });

  it('throws when drafts is empty', () => {
    const dir = makeTmpDir('batch-empty', []);
    assert.throws(
      () => buildBatchPreviews({ drafts: [], limit: 3, priority: 5, ticketsDir: dir }),
      /No actionable/,
    );
  });

  it('markdownContent contains the ticket title', () => {
    const dir = makeTmpDir('batch-content', []);
    const previews = buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 2, priority: 5, ticketsDir: dir });
    for (const p of previews) {
      assert.ok(p.markdownContent.includes(p.title), 'markdownContent should include the title');
    }
  });

  // ── index tests ──────────────────────────────────────────────────────────────

  it('index defaults to 1 (returns first draft)', () => {
    const dir = makeTmpDir('batch-index-default', []);
    const previews = buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 1, priority: 5, ticketsDir: dir });
    assert.equal(previews.length, 1, 'should return 1 preview');
    assert.equal(previews[0].title, SAMPLE_DRAFTS[0].ticketTitle, 'default index=1 should return first draft');
  });

  it('index=2 skips the first draft and returns the second', () => {
    const dir = makeTmpDir('batch-index-2', []);
    const previews = buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 1, index: 2, priority: 5, ticketsDir: dir });
    assert.equal(previews.length, 1, 'should return 1 preview');
    assert.equal(previews[0].title, SAMPLE_DRAFTS[1].ticketTitle, 'index=2 should return second draft');
  });

  it('index=3 returns the third draft', () => {
    const dir = makeTmpDir('batch-index-3', []);
    const previews = buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 1, index: 3, priority: 5, ticketsDir: dir });
    assert.equal(previews.length, 1, 'should return 1 preview');
    assert.equal(previews[0].title, SAMPLE_DRAFTS[2].ticketTitle, 'index=3 should return third draft');
  });

  it('index=2 limit=2 returns the second and third drafts', () => {
    const dir = makeTmpDir('batch-index-2-limit-2', []);
    const previews = buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 2, index: 2, priority: 5, ticketsDir: dir });
    assert.equal(previews.length, 2, 'should return 2 previews');
    assert.equal(previews[0].title, SAMPLE_DRAFTS[1].ticketTitle, 'first result should be second draft');
    assert.equal(previews[1].title, SAMPLE_DRAFTS[2].ticketTitle, 'second result should be third draft');
  });

  it('index beyond drafts.length throws', () => {
    const dir = makeTmpDir('batch-index-oob', []);
    assert.throws(
      () => buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 1, index: 99, priority: 5, ticketsDir: dir }),
      /No actionable/,
    );
  });

  it('index=2 does not return the same title as index=1', () => {
    const dir1 = makeTmpDir('batch-index-diff-1', []);
    const dir2 = makeTmpDir('batch-index-diff-2', []);
    const p1 = buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 1, index: 1, priority: 5, ticketsDir: dir1 });
    const p2 = buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 1, index: 2, priority: 5, ticketsDir: dir2 });
    assert.notEqual(p1[0].title, p2[0].title, 'index=1 and index=2 should return different titles');
  });
});

// ── renderBatchPreviewText ───────────────────────────────────────────────────

describe('renderBatchPreviewText', () => {
  let previews;
  before(() => {
    const dir = makeTmpDir('render-batch', []);
    previews = buildBatchPreviews({ drafts: SAMPLE_DRAFTS, limit: 2, priority: 5, ticketsDir: dir });
  });

  it('includes [starwheel-planning-batch-preview] header', () => {
    const text = renderBatchPreviewText(previews);
    assert.ok(text.includes('[starwheel-planning-batch-preview]'), 'should include module name header');
  });

  it('mentions the count of previews', () => {
    const text = renderBatchPreviewText(previews);
    assert.ok(text.includes('2'), 'should mention 2 previews');
  });

  it('mentions read-only', () => {
    const text = renderBatchPreviewText(previews);
    assert.ok(/read-only/i.test(text), 'should mention read-only');
  });

  it('mentions --write flag', () => {
    const text = renderBatchPreviewText(previews);
    assert.ok(text.includes('--write'), 'should mention --write');
  });

  it('includes each preview targetPath', () => {
    const text = renderBatchPreviewText(previews);
    for (const p of previews) {
      assert.ok(text.includes(p.targetPath), `should include targetPath: ${p.targetPath}`);
    }
  });
});

// ── CLI smoke tests ──────────────────────────────────────────────────────────

describe('starwheel-planning-batch-preview CLI', () => {
  const cliPath = join(root, 'bin', 'starwheel-planning-batch-preview.mjs');

  it('default text mode exits 0 and mentions read-only', () => {
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(/read-only/i.test(result.stdout), `should mention read-only: ${result.stdout.slice(0, 200)}`);
  });

  it('--limit=2 default text mode produces 2 preview sections', () => {
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--limit=2'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    // Expect "Preview 1 of 2" and "Preview 2 of 2"
    assert.ok(result.stdout.includes('Preview 1 of'), 'should have Preview 1 of N');
    assert.ok(result.stdout.includes('Preview 2 of'), 'should have Preview 2 of N');
  });

  it('default mode does NOT create new ticket files', () => {
    const dir = makeTmpDir('cli-no-write', [['001-existing.md', '---\n---\n']]);
    const before = readdirSync(dir).length;
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--limit=2'],
      { encoding: 'utf8', cwd: root, env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const after = readdirSync(dir).length;
    assert.equal(after, before, 'default mode must not write any file');
  });

  it('--dry-run exits 0 and does not write files', () => {
    const dir = makeTmpDir('cli-dry-run', []);
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--limit=2', '--dry-run'],
      { encoding: 'utf8', cwd: root, env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.equal(readdirSync(dir).length, 0, '--dry-run must not write any file');
  });

  it('--limit=2 --priority=9 --json emits parseable JSON array with 2 entries', () => {
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--limit=2', '--priority=9', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `stdout must be JSON: ${result.stdout}`);
    assert.ok(Array.isArray(parsed), 'JSON output should be an array');
    assert.equal(parsed.length, 2, 'should have exactly 2 entries');
    for (const entry of parsed) {
      for (const key of ['targetPath', 'ticketId', 'priority', 'markdownContent']) {
        assert.ok(key in entry, `missing key: ${key}`);
      }
      assert.equal(entry.priority, 9, 'each entry should have priority 9');
    }
  });

  it('--limit 2 (space form) works', () => {
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--limit', '2', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.length, 2, 'should produce 2 entries with --limit space form');
  });

  it('--priority 9 (space form) works', () => {
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--priority', '9', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    for (const e of parsed) {
      assert.equal(e.priority, 9, 'priority should be 9 with space form');
    }
  });

  it('--json output entries contain safetyText with safety keywords', () => {
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    for (const entry of parsed) {
      assert.ok(typeof entry.safetyText === 'string' && entry.safetyText.length > 0, 'safetyText should be a non-empty string');
      assert.ok(/excluded|read-only/i.test(entry.safetyText), 'safetyText must mention excluded or read-only');
    }
  });

  it('--write creates ticket files and prints a summary', () => {
    const dir = makeTmpDir('cli-write', [['001-existing.md', '---\n---\n']]);
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--limit=2', '--write'],
      { encoding: 'utf8', cwd: root, env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const newFiles = readdirSync(dir).filter((f) => f !== '001-existing.md');
    assert.ok(newFiles.length > 0, 'should create at least one new ticket file');
    for (const f of newFiles) {
      assert.ok(f.endsWith('.md'), 'created file should be .md');
    }
    assert.ok(/Summary:/i.test(result.stdout), 'should print a summary line');
    assert.ok(/created/i.test(result.stdout), 'summary should mention created count');
  });

  it('--write refuses duplicates and still prints summary', () => {
    const dir = makeTmpDir('cli-write-dup', []);
    // first write
    const r1 = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--limit=1', '--write'],
      { encoding: 'utf8', cwd: root, env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(r1.status, 0, `first write stderr: ${r1.stderr}`);
    const afterFirst = readdirSync(dir).length;
    // second write same candidate — should skip duplicate
    const r2 = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--limit=1', '--write'],
      { encoding: 'utf8', cwd: root, env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(r2.status, 0, `second write should still exit 0: ${r2.stderr}`);
    const afterSecond = readdirSync(dir).length;
    assert.equal(afterSecond, afterFirst, 'second write should not create additional files');
    assert.ok(/skipped/i.test(r2.stdout + r2.stderr), 'should mention skipped');
  });

  it('--write --json emits {items,created,skipped} envelope classified as mode:write by receipt', () => {
    const receiptPath = join(root, 'bin', 'starwheel-planning-write-receipt.mjs');
    const dir = makeTmpDir('cli-write-json-receipt', []);
    // Run --write --json; stdout should be the envelope JSON
    const writeResult = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--limit=1', '--write', '--json'],
      { encoding: 'utf8', cwd: root, env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(writeResult.status, 0, `--write --json stderr: ${writeResult.stderr}`);
    // stdout must be valid JSON envelope
    let envelope;
    assert.doesNotThrow(
      () => { envelope = JSON.parse(writeResult.stdout); },
      `stdout must be JSON: ${writeResult.stdout.slice(0, 200)}`,
    );
    assert.ok('items' in envelope, 'envelope must have items key');
    assert.ok('created' in envelope, 'envelope must have created key');
    assert.ok('skipped' in envelope, 'envelope must have skipped key');
    // Ticket file must have been created
    const newFiles = readdirSync(dir);
    assert.ok(newFiles.length > 0, 'should create at least one ticket file');
    // Pipe envelope through write-receipt; it should classify mode as 'write'
    const receiptResult = spawnSync(
      'node', [receiptPath, '--json'],
      { input: writeResult.stdout, encoding: 'utf8', cwd: root },
    );
    assert.equal(receiptResult.status, 0, `receipt stderr: ${receiptResult.stderr}`);
    const receipt = JSON.parse(receiptResult.stdout);
    assert.equal(receipt.mode, 'write', `receipt should classify as write mode, got: ${receipt.mode}`);
    assert.equal(receipt.created, envelope.created, 'receipt created count should match envelope');
  });

  // ── --index CLI tests ─────────────────────────────────────────────────────

  it('--index=2 --limit=1 --json returns the second candidate, not the first', () => {
    // Get index=1 result for comparison
    const r1 = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--index=1', '--limit=1', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(r1.status, 0, `index=1 stderr: ${r1.stderr}`);
    const first = JSON.parse(r1.stdout);

    // Get index=2 result
    const r2 = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--index=2', '--limit=1', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(r2.status, 0, `index=2 stderr: ${r2.stderr}`);
    const second = JSON.parse(r2.stdout);

    assert.equal(first.length, 1, 'index=1 should return 1 entry');
    assert.equal(second.length, 1, 'index=2 should return 1 entry');
    assert.notEqual(second[0].title, first[0].title, '--index=2 should return a different candidate than --index=1');
  });

  it('--index=2 --limit=1 --write --json creates the second candidate only', () => {
    const dir = makeTmpDir('cli-index-write', []);
    // Write index=2 candidate
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--index=2', '--limit=1', '--write', '--json'],
      { encoding: 'utf8', cwd: root, env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const envelope = JSON.parse(result.stdout);
    assert.equal(envelope.created, 1, 'should create exactly 1 ticket');
    assert.equal(envelope.skipped, 0, 'should skip 0 tickets');
    assert.equal(readdirSync(dir).length, 1, 'exactly one file should be on disk');
  });

  it('--index 2 (space form) works like --index=2', () => {
    const r1 = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--index=2', '--limit=1', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    const r2 = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--index', '2', '--limit=1', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(r1.status, 0);
    assert.equal(r2.status, 0);
    const p1 = JSON.parse(r1.stdout);
    const p2 = JSON.parse(r2.stdout);
    assert.equal(p1[0].title, p2[0].title, 'space form and = form should produce the same candidate');
  });

  it('omitting --index produces same result as --index=1', () => {
    const rDefault = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--limit=1', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    const rIndex1 = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--index=1', '--limit=1', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(rDefault.status, 0);
    assert.equal(rIndex1.status, 0);
    const pDefault = JSON.parse(rDefault.stdout);
    const pIndex1 = JSON.parse(rIndex1.stdout);
    assert.equal(pDefault[0].title, pIndex1[0].title, 'default (no --index) should match --index=1');
  });

  it('--index=2 --limit=1 --write duplicate is refused on second run', () => {
    const dir = makeTmpDir('cli-index-write-dup', []);
    // First write
    const r1 = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--index=2', '--limit=1', '--write', '--json'],
      { encoding: 'utf8', cwd: root, env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(r1.status, 0, `first write stderr: ${r1.stderr}`);
    const e1 = JSON.parse(r1.stdout);
    assert.equal(e1.created, 1, 'first write should create 1');
    // Second write same index — duplicate should be refused
    const r2 = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--index=2', '--limit=1', '--write', '--json'],
      { encoding: 'utf8', cwd: root, env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(r2.status, 0, `second write should still exit 0: ${r2.stderr}`);
    const e2 = JSON.parse(r2.stdout);
    assert.equal(e2.created, 0, 'second write should create 0 (duplicate)');
    assert.equal(e2.skipped, 1, 'second write should skip 1');
    assert.equal(readdirSync(dir).length, 1, 'still exactly one file on disk');
  });
});
