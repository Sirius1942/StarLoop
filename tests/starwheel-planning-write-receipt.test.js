import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import {
  buildReceipt,
  renderReceiptText,
} from '../bin/starwheel-planning-write-receipt.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const cliPath = join(root, 'bin', 'starwheel-planning-write-receipt.mjs');
const batchPreviewCli = join(root, 'bin', 'starwheel-planning-batch-preview.mjs');
const FIXTURE_MIXED = join(__dirname, 'fixtures', 'scanner-report-mixed.json');

// ── sample data ───────────────────────────────────────────────────────────────

const PREVIEW_ITEMS = [
  { ticketId: '010', targetPath: 'doc/tickets/010-foo.md', priority: 5, conflict: null },
  { ticketId: '011', targetPath: 'doc/tickets/011-bar.md', priority: 7, conflict: null },
];

const PREVIEW_ITEMS_WITH_CONFLICT = [
  { ticketId: '010', targetPath: 'doc/tickets/010-foo.md', priority: 5, conflict: null },
  { ticketId: '011', targetPath: 'doc/tickets/011-bar.md', priority: 7, conflict: 'slug already exists' },
];

const WRITE_ENVELOPE = {
  items:   PREVIEW_ITEMS,
  created: 2,
  skipped: 0,
};

// ── tmp dir ───────────────────────────────────────────────────────────────────

const tmpBase = join(root, 'logs', '.test-write-receipt');
after(() => { if (existsSync(tmpBase)) rmSync(tmpBase, { recursive: true }); });

function makeTmpFile(name, content) {
  mkdirSync(tmpBase, { recursive: true });
  const p = join(tmpBase, name);
  writeFileSync(p, content, 'utf8');
  return p;
}

// ── buildReceipt ──────────────────────────────────────────────────────────────

describe('buildReceipt', () => {
  it('classifies plain array (no created/skipped) as read-only preview', () => {
    const r = buildReceipt(JSON.stringify(PREVIEW_ITEMS));
    assert.equal(r.mode, 'preview');
    assert.equal(r.created, null);
    assert.equal(r.skipped, null);
  });

  it('total equals the number of items in the array', () => {
    const r = buildReceipt(PREVIEW_ITEMS);
    assert.equal(r.total, 2);
  });

  it('maps each item: ticketId, targetPath, priority, safe, conflict', () => {
    const r = buildReceipt(PREVIEW_ITEMS);
    assert.equal(r.items.length, 2);
    const keys = Object.keys(r.items[0]).sort();
    assert.deepEqual(keys, ['conflict', 'priority', 'safe', 'targetPath', 'ticketId']);
  });

  it('safe=true when conflict is null', () => {
    const r = buildReceipt(PREVIEW_ITEMS);
    for (const i of r.items) assert.equal(i.safe, true);
  });

  it('safe=false when conflict is set', () => {
    const r = buildReceipt(PREVIEW_ITEMS_WITH_CONFLICT);
    assert.equal(r.items[1].safe, false);
    assert.ok(r.items[1].conflict, 'conflict string should be non-empty');
  });

  it('classifies envelope { items, created, skipped } as write mode', () => {
    const r = buildReceipt(WRITE_ENVELOPE);
    assert.equal(r.mode, 'write');
    assert.equal(r.created, 2);
    assert.equal(r.skipped, 0);
    assert.equal(r.total, 2);
  });

  it('accepts already-parsed objects (not just strings)', () => {
    const r = buildReceipt(PREVIEW_ITEMS);
    assert.equal(r.total, 2);
  });

  it('throws on invalid JSON string', () => {
    assert.throws(() => buildReceipt('not json'), /JSON/i);
  });

  it('throws on non-array, non-object input', () => {
    assert.throws(() => buildReceipt(42));
  });
});

// ── renderReceiptText ─────────────────────────────────────────────────────────

describe('renderReceiptText', () => {
  it('contains [starwheel-planning-write-receipt] header', () => {
    const r = buildReceipt(PREVIEW_ITEMS);
    const text = renderReceiptText(r);
    assert.ok(text.includes('[starwheel-planning-write-receipt]'));
  });

  it('mentions "read-only preview" for preview mode', () => {
    const r = buildReceipt(PREVIEW_ITEMS);
    const text = renderReceiptText(r);
    assert.ok(/read-only/i.test(text), `expected read-only in: ${text}`);
  });

  it('mentions "write" mode label for write envelopes', () => {
    const r = buildReceipt(WRITE_ENVELOPE);
    const text = renderReceiptText(r);
    assert.ok(/write/i.test(text));
  });

  it('includes total count', () => {
    const r = buildReceipt(PREVIEW_ITEMS);
    const text = renderReceiptText(r);
    assert.ok(text.includes('2'));
  });

  it('includes created and skipped counts when present', () => {
    const r = buildReceipt(WRITE_ENVELOPE);
    const text = renderReceiptText(r);
    assert.ok(/created/i.test(text));
    assert.ok(/skipped/i.test(text));
  });

  it('includes target paths', () => {
    const r = buildReceipt(PREVIEW_ITEMS);
    const text = renderReceiptText(r);
    for (const item of PREVIEW_ITEMS) {
      assert.ok(text.includes(item.targetPath), `missing path: ${item.targetPath}`);
    }
  });

  it('includes ticket IDs', () => {
    const r = buildReceipt(PREVIEW_ITEMS);
    const text = renderReceiptText(r);
    for (const item of PREVIEW_ITEMS) {
      assert.ok(text.includes(item.ticketId), `missing ticketId: ${item.ticketId}`);
    }
  });

  it('includes priorities', () => {
    const r = buildReceipt(PREVIEW_ITEMS);
    const text = renderReceiptText(r);
    for (const item of PREVIEW_ITEMS) {
      assert.ok(text.includes(String(item.priority)), `missing priority: ${item.priority}`);
    }
  });

  it('does not imply files were written for preview mode, says no files were written', () => {
    const r = buildReceipt(PREVIEW_ITEMS);
    const text = renderReceiptText(r);
    // Must explicitly state that no files were written
    assert.ok(/no files were written/i.test(text), `expected "no files were written" in: ${text}`);
    // Must not contain a positive claim like "1 file was written" or "written: 2"
    assert.ok(!/\d+\s+files?\s+were\s+written/i.test(text), `must not imply files were written: ${text}`);
  });
});

// ── CLI: --input=<path> ───────────────────────────────────────────────────────

describe('starwheel-planning-write-receipt CLI --input', () => {
  it('exits 0 and prints human-readable receipt for preview JSON input file', () => {
    const f = makeTmpFile('preview.json', JSON.stringify(PREVIEW_ITEMS));
    const r = spawnSync('node', [cliPath, `--input=${f}`], { encoding: 'utf8', cwd: root });
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    assert.ok(r.stdout.includes('[starwheel-planning-write-receipt]'));
    assert.ok(/read-only/i.test(r.stdout));
  });

  it('exits 1 with error for non-existent file', () => {
    const r = spawnSync('node', [cliPath, '--input=/tmp/does-not-exist.json'], { encoding: 'utf8', cwd: root });
    assert.equal(r.status, 1);
    assert.ok(/not found/i.test(r.stderr));
  });

  it('exits 1 with error for invalid JSON file', () => {
    const f = makeTmpFile('bad.json', 'NOT JSON');
    const r = spawnSync('node', [cliPath, `--input=${f}`], { encoding: 'utf8', cwd: root });
    assert.equal(r.status, 1);
    assert.ok(/invalid json/i.test(r.stderr));
  });

  it('--json flag emits parseable receipt object with total, mode, items', () => {
    const f = makeTmpFile('preview2.json', JSON.stringify(PREVIEW_ITEMS));
    const r = spawnSync('node', [cliPath, `--input=${f}`, '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(r.stdout); });
    assert.equal(typeof parsed.total, 'number');
    assert.ok(['preview', 'write'].includes(parsed.mode));
    assert.ok(Array.isArray(parsed.items));
  });

  it('write envelope classifies as write mode with created/skipped', () => {
    const f = makeTmpFile('write-envelope.json', JSON.stringify(WRITE_ENVELOPE));
    const r = spawnSync('node', [cliPath, `--input=${f}`, '--json'], { encoding: 'utf8', cwd: root });
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    const parsed = JSON.parse(r.stdout);
    assert.equal(parsed.mode, 'write');
    assert.equal(parsed.created, 2);
    assert.equal(parsed.skipped, 0);
  });
});

// ── CLI: stdin input ──────────────────────────────────────────────────────────

describe('starwheel-planning-write-receipt CLI stdin', () => {
  it('reads JSON from stdin and prints receipt', () => {
    const r = spawnSync(
      'node', [cliPath],
      { input: JSON.stringify(PREVIEW_ITEMS), encoding: 'utf8', cwd: root },
    );
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    assert.ok(r.stdout.includes('[starwheel-planning-write-receipt]'));
  });

  it('--json flag via stdin emits parseable JSON', () => {
    const r = spawnSync(
      'node', [cliPath, '--json'],
      { input: JSON.stringify(PREVIEW_ITEMS), encoding: 'utf8', cwd: root },
    );
    assert.equal(r.status, 0, `stderr: ${r.stderr}`);
    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(r.stdout); });
    assert.equal(parsed.mode, 'preview');
  });

  it('invalid JSON via stdin exits 1', () => {
    const r = spawnSync(
      'node', [cliPath],
      { input: 'this is not json', encoding: 'utf8', cwd: root },
    );
    assert.equal(r.status, 1);
    assert.ok(/invalid json/i.test(r.stderr));
  });
});

// ── integration: pipe from starwheel-planning-batch-preview --json ────────────

describe('integration: batch-preview --json | write-receipt', () => {
  it('piping --limit=2 --json output produces a preview receipt for 2 items', () => {
    const batch = spawnSync(
      'node', [batchPreviewCli, `--input=${FIXTURE_MIXED}`, '--limit=2', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(batch.status, 0, `batch-preview stderr: ${batch.stderr}`);

    const receipt = spawnSync(
      'node', [cliPath],
      { input: batch.stdout, encoding: 'utf8', cwd: root },
    );
    assert.equal(receipt.status, 0, `write-receipt stderr: ${receipt.stderr}`);
    assert.ok(/read-only/i.test(receipt.stdout));
    assert.ok(receipt.stdout.includes('2'));
  });

  it('piping with --json flag emits parseable receipt with total=2 and mode=preview', () => {
    const batch = spawnSync(
      'node', [batchPreviewCli, `--input=${FIXTURE_MIXED}`, '--limit=2', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(batch.status, 0, `batch-preview stderr: ${batch.stderr}`);

    const receipt = spawnSync(
      'node', [cliPath, '--json'],
      { input: batch.stdout, encoding: 'utf8', cwd: root },
    );
    assert.equal(receipt.status, 0, `write-receipt stderr: ${receipt.stderr}`);
    const parsed = JSON.parse(receipt.stdout);
    assert.equal(parsed.total, 2);
    assert.equal(parsed.mode, 'preview');
    assert.ok(Array.isArray(parsed.items));
  });
});
