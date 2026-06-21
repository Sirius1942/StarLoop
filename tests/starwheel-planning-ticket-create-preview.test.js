import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import {
  buildPreview,
  buildPreviewFrontMatter,
  buildPreviewContent,
  renderPreviewText,
  SAFETY_TEXT,
} from '../bin/starwheel-planning-ticket-create-preview.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const FIXTURE_MIXED = join(__dirname, 'fixtures', 'scanner-report-mixed.json');
const FIXTURE_P002  = join(__dirname, 'fixtures', 'scanner-report-with-p002.json');

// ── shared sample drafts ─────────────────────────────────────────────────────

const SAMPLE_DRAFTS = [
  {
    project: 'alpha',
    ticketTitle: 'Audit and improve code quality in alpha',
    rationale: 'Strong candidate.',
    safetyNotes: 'read-only; P002 excluded',
    verificationCommands: ['npm test'],
  },
  {
    project: 'beta',
    ticketTitle: 'Add test coverage to beta',
    rationale: 'Needs tests.',
    safetyNotes: 'read-only; P002 excluded',
    verificationCommands: ['npm test'],
  },
];

// ── temp dir helpers ─────────────────────────────────────────────────────────

const tmpBase = join(root, 'logs', '.test-create-preview');

function makeTmpDir(name, files = []) {
  const dir = join(tmpBase, name);
  mkdirSync(dir, { recursive: true });
  for (const [filename, content] of files) {
    writeFileSync(join(dir, filename), content);
  }
  return dir;
}

// cleanup after all tests
import { after } from 'node:test';
after(() => { if (existsSync(tmpBase)) rmSync(tmpBase, { recursive: true }); });

// ── buildPreviewFrontMatter ──────────────────────────────────────────────────

describe('buildPreviewFrontMatter', () => {
  it('contains id, status: open, and priority', () => {
    const fm = buildPreviewFrontMatter('030', 8);
    assert.ok(fm.includes('id: 030'), 'should include id');
    assert.ok(fm.includes('status: open'), 'should include status: open');
    assert.ok(fm.includes('priority: 8'), 'should include priority');
  });

  it('wraps in --- delimiters', () => {
    const fm = buildPreviewFrontMatter('030', 5);
    assert.ok(fm.startsWith('---'), 'should start with ---');
    assert.ok(fm.endsWith('---'), 'should end with ---');
  });
});

// ── buildPreviewContent ──────────────────────────────────────────────────────

describe('buildPreviewContent', () => {
  const draft = SAMPLE_DRAFTS[0];

  it('includes front matter', () => {
    const content = buildPreviewContent('030', 'My Title', 5, draft);
    assert.ok(content.includes('id: 030'), 'id in front matter');
    assert.ok(content.includes('status: open'), 'status in front matter');
    assert.ok(content.includes('priority: 5'), 'priority in front matter');
  });

  it('includes the title as H1', () => {
    const content = buildPreviewContent('030', 'My Title', 5, draft);
    assert.ok(content.includes('# My Title'), 'H1 title');
  });

  it('includes Requirements section with rationale', () => {
    const content = buildPreviewContent('030', 'T', 5, draft);
    assert.ok(content.includes('## Requirements'), 'Requirements section');
    assert.ok(content.includes(draft.rationale), 'rationale text');
  });

  it('includes Completion Evidence section', () => {
    const content = buildPreviewContent('030', 'T', 5, draft);
    assert.ok(content.includes('## Completion Evidence'), 'Completion Evidence section');
    assert.ok(content.includes('claude-start'), 'mentions claude-start');
    assert.ok(content.includes('claude-finish'), 'mentions claude-finish');
    assert.ok(content.includes('exitCode'), 'mentions exitCode');
    assert.ok(content.includes('npm test'), 'mentions npm test');
  });
});

// ── buildPreview ─────────────────────────────────────────────────────────────

describe('buildPreview', () => {
  it('returns required fields', () => {
    const dir = makeTmpDir('build-preview-base', [['001-existing.md', '---\n---\n']]);
    const preview = buildPreview({ drafts: SAMPLE_DRAFTS, index: 1, priority: 5, ticketsDir: dir });
    const required = ['ticketId', 'targetPath', 'priority', 'title', 'frontMatter', 'markdownContent', 'safetyText'];
    for (const key of required) {
      assert.ok(key in preview, `missing field: ${key}`);
    }
  });

  it('targetPath is under the tickets dir and ends with .md', () => {
    const dir = makeTmpDir('build-preview-path', []);
    const preview = buildPreview({ drafts: SAMPLE_DRAFTS, index: 1, priority: 5, ticketsDir: dir });
    assert.ok(preview.targetPath.startsWith(dir), 'targetPath should be under ticketsDir');
    assert.ok(preview.targetPath.endsWith('.md'), 'targetPath should end with .md');
  });

  it('priority is reflected in the preview', () => {
    const dir = makeTmpDir('build-preview-priority', []);
    const preview = buildPreview({ drafts: SAMPLE_DRAFTS, index: 1, priority: 9, ticketsDir: dir });
    assert.equal(preview.priority, 9, 'priority should be 9');
    assert.ok(preview.frontMatter.includes('priority: 9'), 'front matter should include priority 9');
  });

  it('index=2 selects the second draft', () => {
    const dir = makeTmpDir('build-preview-index2', []);
    const preview = buildPreview({ drafts: SAMPLE_DRAFTS, index: 2, priority: 5, ticketsDir: dir });
    assert.equal(preview.title, SAMPLE_DRAFTS[1].ticketTitle);
  });

  it('index out of range clamps to last draft', () => {
    const dir = makeTmpDir('build-preview-clamp', []);
    const preview = buildPreview({ drafts: SAMPLE_DRAFTS, index: 99, priority: 5, ticketsDir: dir });
    assert.equal(preview.title, SAMPLE_DRAFTS[1].ticketTitle);
  });

  it('throws when drafts is empty', () => {
    const dir = makeTmpDir('build-preview-empty', []);
    assert.throws(
      () => buildPreview({ drafts: [], index: 1, priority: 5, ticketsDir: dir }),
      /No actionable/,
    );
  });

  it('safetyText contains expected safety keywords', () => {
    const dir = makeTmpDir('build-preview-safety', []);
    const preview = buildPreview({ drafts: SAMPLE_DRAFTS, index: 1, priority: 5, ticketsDir: dir });
    assert.ok(/P002/i.test(preview.safetyText) || /commercialisation/i.test(preview.safetyText), 'safety text mentions P002 or commercialisation');
    assert.ok(/read-only/i.test(preview.safetyText), 'safety text mentions read-only');
  });

  it('SAFETY_TEXT constant is a non-empty string', () => {
    assert.equal(typeof SAFETY_TEXT, 'string');
    assert.ok(SAFETY_TEXT.length > 0);
  });
});

// ── renderPreviewText ────────────────────────────────────────────────────────

describe('renderPreviewText', () => {
  let preview;
  before(() => {
    const dir = makeTmpDir('render-preview-text', []);
    preview = buildPreview({ drafts: SAMPLE_DRAFTS, index: 1, priority: 5, ticketsDir: dir });
  });

  it('includes the target path', () => {
    const text = renderPreviewText(preview);
    assert.ok(text.includes(preview.targetPath), 'should include targetPath');
  });

  it('includes front matter', () => {
    const text = renderPreviewText(preview);
    assert.ok(text.includes('id:'), 'should include front matter id field');
    assert.ok(text.includes('status: open'), 'should include status: open');
  });

  it('includes the title', () => {
    const text = renderPreviewText(preview);
    assert.ok(text.includes(preview.title), 'should include title');
  });

  it('includes safety text', () => {
    const text = renderPreviewText(preview);
    assert.ok(text.includes(preview.safetyText), 'should include safetyText');
  });

  it('mentions read-only / dry-run', () => {
    const text = renderPreviewText(preview);
    assert.ok(/read-only|dry-run/i.test(text), 'should mention read-only or dry-run');
  });
});

// ── CLI smoke tests ──────────────────────────────────────────────────────────

describe('starwheel-planning-ticket-create-preview CLI', () => {
  const cliPath = join(root, 'bin', 'starwheel-planning-ticket-create-preview.mjs');

  it('default text mode exits 0 and prints target path', () => {
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('Target path'), `should print target path: ${result.stdout}`);
    assert.ok(result.stdout.includes('Front Matter') || result.stdout.includes('front matter') || result.stdout.includes('id:'), `should include front matter: ${result.stdout}`);
  });

  it('default text mode does NOT create a new ticket file', () => {
    const dir = makeTmpDir('cli-no-write', [['001-existing.md', '---\n---\n']]);
    const before = readdirSync(dir).length;
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`],
      { encoding: 'utf8', cwd: root, env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const after = readdirSync(dir).length;
    assert.equal(after, before, 'default mode must not write any file');
  });

  it('--dry-run exits 0 and does not write a file', () => {
    const dir = makeTmpDir('cli-dry-run', []);
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--dry-run'],
      { encoding: 'utf8', cwd: root, env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.equal(readdirSync(dir).length, 0, '--dry-run must not write any file');
  });

  it('--json exits 0 and emits parseable JSON with required keys', () => {
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `stdout must be JSON: ${result.stdout}`);
    for (const key of ['targetPath', 'ticketId', 'priority', 'markdownContent']) {
      assert.ok(key in parsed, `missing key: ${key}`);
    }
  });

  it('--index=1 --priority=9 --json returns priority 9', () => {
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--index=1', '--priority=9', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.priority, 9, 'priority should be 9');
  });

  it('--index 1 (space form) works', () => {
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--index', '1', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok('ticketId' in parsed, 'should have ticketId');
  });

  it('--priority 9 (space form) works', () => {
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--priority', '9', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.priority, 9);
  });

  it('--json output contains safetyText with safety keywords', () => {
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.ok(typeof parsed.safetyText === 'string' && parsed.safetyText.length > 0, 'safetyText must be a non-empty string');
    assert.ok(/P002|read-only/i.test(parsed.safetyText), 'safetyText must mention P002 or read-only');
  });

  it('--write creates exactly one new ticket file', () => {
    const dir = makeTmpDir('cli-write', [['001-existing.md', '---\n---\n']]);
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--write'],
      { encoding: 'utf8', cwd: root, env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const newFiles = readdirSync(dir).filter((f) => f !== '001-existing.md');
    assert.equal(newFiles.length, 1, 'should create exactly one new ticket file');
    assert.ok(newFiles[0].endsWith('.md'), 'new file should be .md');
  });

  it('--write refuses to overwrite a duplicate', () => {
    // pre-seed the exact filename that would be generated
    const dir = makeTmpDir('cli-write-dup', []);
    // First write succeeds
    const r1 = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--write'],
      { encoding: 'utf8', cwd: root, env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(r1.status, 0, `first write should succeed: ${r1.stderr}`);
    // Second write to same path must fail
    const r2 = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`, '--write'],
      { encoding: 'utf8', cwd: root, env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(r2.status, 1, 'second write (duplicate) should exit 1');
    assert.ok(/Refused|already exists/i.test(r2.stderr), `should mention refusal: ${r2.stderr}`);
  });

  it('text mode output includes requirements/completion evidence', () => {
    const result = spawnSync(
      'node', [cliPath, `--input=${FIXTURE_MIXED}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(
      result.stdout.includes('Requirements') || result.stdout.includes('Completion Evidence') || result.stdout.includes('Rationale'),
      `text output should include requirements or completion evidence: ${result.stdout.slice(0, 300)}`,
    );
  });
});
