import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { indexDirectory, summarise } from '../bin/file-indexer.mjs';

const root = process.cwd();
const TMP = join(root, 'logs', '.test-file-indexer-tmp');

// ── setup / teardown ────────────────────────────────────────────────────────

before(() => {
  mkdirSync(TMP, { recursive: true });
});

after(() => {
  rmSync(TMP, { recursive: true, force: true });
});

// ── indexDirectory unit tests ───────────────────────────────────────────────

describe('file-indexer indexDirectory', () => {
  it('returns empty array for nonexistent directory', () => {
    const result = indexDirectory('/tmp/__nonexistent_indexer_dir__');
    assert.deepEqual(result, []);
  });

  it('returns empty array for empty directory', () => {
    const emptyDir = join(TMP, 'empty');
    mkdirSync(emptyDir, { recursive: true });
    const result = indexDirectory(emptyDir);
    assert.deepEqual(result, []);
  });

  it('indexes a flat directory of files', () => {
    const flatDir = join(TMP, 'flat');
    mkdirSync(flatDir, { recursive: true });
    writeFileSync(join(flatDir, 'readme.md'), '# Hello\n');
    writeFileSync(join(flatDir, 'config.json'), '{"k":1}');
    writeFileSync(join(flatDir, 'script.js'), 'console.log("hi");\n');

    const records = indexDirectory(flatDir);
    assert.equal(records.length, 3);
    const exts = records.map((r) => r.ext).sort();
    assert.deepEqual(exts, ['.js', '.json', '.md']);
  });

  it('each record has required fields', () => {
    const fieldDir = join(TMP, 'fields');
    mkdirSync(fieldDir, { recursive: true });
    writeFileSync(join(fieldDir, 'doc.md'), '# Doc\n\nContent\n');

    const [rec] = indexDirectory(fieldDir);
    assert.ok(typeof rec.path   === 'string',  'path must be string');
    assert.ok(typeof rec.ext    === 'string',  'ext must be string');
    assert.ok(typeof rec.size   === 'number',  'size must be number');
    assert.ok(typeof rec.mtime  === 'string',  'mtime must be ISO string');
    assert.ok(typeof rec.category === 'string','category must be string');
    // mtime should parse as a valid date
    assert.ok(!Number.isNaN(Date.parse(rec.mtime)), 'mtime must be valid ISO date');
  });

  it('assigns correct categories', () => {
    const catDir = join(TMP, 'categories');
    mkdirSync(catDir, { recursive: true });
    writeFileSync(join(catDir, 'a.md'),   '# A\n');
    writeFileSync(join(catDir, 'b.json'), '{}');
    writeFileSync(join(catDir, 'c.png'),  'fake-png');
    writeFileSync(join(catDir, 'd.js'),   '// code\n');
    writeFileSync(join(catDir, 'e.xyz'),  'unknown');

    const records = indexDirectory(catDir);
    const catMap = Object.fromEntries(records.map((r) => [r.ext, r.category]));
    assert.equal(catMap['.md'],   'doc');
    assert.equal(catMap['.json'], 'config');
    assert.equal(catMap['.png'],  'asset');
    assert.equal(catMap['.js'],   'code');
    assert.equal(catMap['.xyz'],  'other');
  });

  it('recurses into subdirectories', () => {
    const recurseDir = join(TMP, 'recurse');
    mkdirSync(join(recurseDir, 'sub'), { recursive: true });
    writeFileSync(join(recurseDir, 'top.md'),      '# Top\n');
    writeFileSync(join(recurseDir, 'sub', 'deep.md'), '# Deep\n');

    const records = indexDirectory(recurseDir);
    assert.equal(records.length, 2);
  });

  it('filters by allowedExts', () => {
    const filterDir = join(TMP, 'filter');
    mkdirSync(filterDir, { recursive: true });
    writeFileSync(join(filterDir, 'a.md'), '# A\n');
    writeFileSync(join(filterDir, 'b.js'), '// b\n');
    writeFileSync(join(filterDir, 'c.ts'), '// c\n');

    const records = indexDirectory(filterDir, { allowedExts: new Set(['.md']) });
    assert.equal(records.length, 1);
    assert.equal(records[0].ext, '.md');
  });

  it('respects maxDepth=0 (top-level only)', () => {
    const depthDir = join(TMP, 'depth');
    mkdirSync(join(depthDir, 'sub'), { recursive: true });
    writeFileSync(join(depthDir, 'top.md'),       '# Top\n');
    writeFileSync(join(depthDir, 'sub', 'deep.md'), '# Deep\n');

    // maxDepth=0 means no recursion into subdirs
    const records = indexDirectory(depthDir, { maxDepth: 0 });
    assert.equal(records.length, 1);
    assert.ok(records[0].path.endsWith('top.md'));
  });

  it('size field reflects file byte length', () => {
    const sizeDir = join(TMP, 'size');
    mkdirSync(sizeDir, { recursive: true });
    const content = 'hello world\n';
    writeFileSync(join(sizeDir, 'sized.txt'), content);

    const [rec] = indexDirectory(sizeDir);
    assert.equal(rec.size, Buffer.byteLength(content, 'utf8'));
  });
});

// ── summarise unit tests ────────────────────────────────────────────────────

describe('file-indexer summarise', () => {
  it('returns zeros for empty array', () => {
    const s = summarise([]);
    assert.equal(s.totalFiles, 0);
    assert.equal(s.totalBytes, 0);
    assert.deepEqual(s.byCategory, {});
  });

  it('counts files and bytes correctly', () => {
    const records = [
      { category: 'doc',    size: 100 },
      { category: 'doc',    size: 200 },
      { category: 'config', size: 50  },
    ];
    const s = summarise(records);
    assert.equal(s.totalFiles, 3);
    assert.equal(s.totalBytes, 350);
    assert.equal(s.byCategory.doc,    2);
    assert.equal(s.byCategory.config, 1);
  });
});

// ── CLI smoke tests ─────────────────────────────────────────────────────────

describe('file-indexer CLI', () => {
  it('file-indexer.mjs exists and is readable', () => {
    assert.ok(existsSync(join(root, 'bin', 'file-indexer.mjs')));
  });

  it('exits 0 and prints summary for a valid directory', () => {
    const cliDir = join(TMP, 'cli-basic');
    mkdirSync(cliDir, { recursive: true });
    writeFileSync(join(cliDir, 'readme.md'), '# Readme\n');

    const result = spawnSync('node', [join(root, 'bin', 'file-indexer.mjs'), `--dir=${cliDir}`], {
      encoding: 'utf8', cwd: root,
    });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('total files'), `stdout: ${result.stdout}`);
  });

  it('exits 1 for nonexistent directory', () => {
    const result = spawnSync('node', [join(root, 'bin', 'file-indexer.mjs'), '--dir=/tmp/__no_such_dir_indexer__'], {
      encoding: 'utf8', cwd: root,
    });
    assert.equal(result.status, 1, `expected exit 1, got ${result.status}`);
  });

  it('--json emits valid JSON array', () => {
    const jsonDir = join(TMP, 'cli-json');
    mkdirSync(jsonDir, { recursive: true });
    writeFileSync(join(jsonDir, 'a.md'),   '# A\n');
    writeFileSync(join(jsonDir, 'b.json'), '{}');

    const result = spawnSync('node', [join(root, 'bin', 'file-indexer.mjs'), `--dir=${jsonDir}`, '--json'], {
      encoding: 'utf8', cwd: root,
    });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); });
    assert.ok(Array.isArray(parsed), 'expected JSON array');
    assert.equal(parsed.length, 2);
    const exts = parsed.map((r) => r.ext).sort();
    assert.deepEqual(exts, ['.json', '.md']);
  });

  it('--ext filter limits output', () => {
    const extDir = join(TMP, 'cli-ext');
    mkdirSync(extDir, { recursive: true });
    writeFileSync(join(extDir, 'x.md'), '# X\n');
    writeFileSync(join(extDir, 'y.js'), '// y\n');

    const result = spawnSync('node', [join(root, 'bin', 'file-indexer.mjs'), `--dir=${extDir}`, '--ext=.md', '--json'], {
      encoding: 'utf8', cwd: root,
    });
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].ext, '.md');
  });

  it('cron summary includes timestamp and root path', () => {
    const cronDir = join(TMP, 'cli-cron');
    mkdirSync(cronDir, { recursive: true });
    writeFileSync(join(cronDir, 'note.md'), '# Note\n');

    const result = spawnSync('node', [join(root, 'bin', 'file-indexer.mjs'), `--dir=${cronDir}`], {
      encoding: 'utf8', cwd: root,
    });
    assert.ok(result.stdout.includes('[file-indexer]'), `stdout: ${result.stdout}`);
    assert.ok(result.stdout.includes('root'), `stdout: ${result.stdout}`);
    assert.ok(result.stdout.includes('by category'), `stdout: ${result.stdout}`);
  });
});
