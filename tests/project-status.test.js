import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildStatusReport } from '../bin/project-status.mjs';

const root = process.cwd();
const TMP  = join(root, 'logs', '.test-project-status-tmp');

// ── setup / teardown ─────────────────────────────────────────────────────────

before(() => {
  mkdirSync(TMP, { recursive: true });
});

after(() => {
  rmSync(TMP, { recursive: true, force: true });
});

// ── buildStatusReport unit tests ─────────────────────────────────────────────

describe('project-status buildStatusReport', () => {
  it('returns correct shape for an empty directory', () => {
    const emptyDir = join(TMP, 'empty');
    mkdirSync(emptyDir, { recursive: true });

    const report = buildStatusReport(emptyDir);
    assert.equal(report.totalFiles, 0);
    assert.equal(report.totalBytes, 0);
    assert.deepEqual(report.byCategory, {});
    assert.deepEqual(report.recentFiles, []);
    assert.equal(report.mdQuality.fileCount, 0);
    assert.equal(report.mdQuality.issueCount, 0);
    assert.equal(report.mdQuality.pass, true);
    assert.ok(typeof report.generatedAt === 'string');
    assert.ok(!Number.isNaN(Date.parse(report.generatedAt)));
  });

  it('counts files and categories correctly', () => {
    const countDir = join(TMP, 'counts');
    mkdirSync(countDir, { recursive: true });
    writeFileSync(join(countDir, 'readme.md'),  '# Readme\n');
    writeFileSync(join(countDir, 'config.json'), '{"k":1}');
    writeFileSync(join(countDir, 'script.js'),  '// code\n');

    const report = buildStatusReport(countDir);
    assert.equal(report.totalFiles, 3);
    assert.equal(report.byCategory.doc,    1);
    assert.equal(report.byCategory.config, 1);
    assert.equal(report.byCategory.code,   1);
  });

  it('recentFiles respects the recentN limit', () => {
    const recentDir = join(TMP, 'recent');
    mkdirSync(recentDir, { recursive: true });
    for (let i = 0; i < 7; i++) {
      writeFileSync(join(recentDir, `file${i}.txt`), `content${i}\n`);
    }

    const report3 = buildStatusReport(recentDir, { recentN: 3 });
    assert.equal(report3.recentFiles.length, 3);

    const report10 = buildStatusReport(recentDir, { recentN: 10 });
    assert.equal(report10.recentFiles.length, 7); // only 7 files exist
  });

  it('recentFiles entries have path and mtime fields', () => {
    const rfDir = join(TMP, 'rf-fields');
    mkdirSync(rfDir, { recursive: true });
    writeFileSync(join(rfDir, 'doc.md'), '# Doc\n');

    const report = buildStatusReport(rfDir, { recentN: 5 });
    assert.equal(report.recentFiles.length, 1);
    const [f] = report.recentFiles;
    assert.ok(typeof f.path  === 'string', 'path must be string');
    assert.ok(typeof f.mtime === 'string', 'mtime must be string');
    assert.ok(!Number.isNaN(Date.parse(f.mtime)), 'mtime must be valid ISO date');
  });

  it('mdQuality detects issues in bad Markdown files', () => {
    const mdDir = join(TMP, 'md-bad');
    mkdirSync(mdDir, { recursive: true });
    // File missing H1 and trailing newline → at least 2 issues
    writeFileSync(join(mdDir, 'bad.md'), 'No heading here.');

    const report = buildStatusReport(mdDir);
    assert.equal(report.mdQuality.fileCount, 1);
    assert.ok(report.mdQuality.issueCount >= 1, 'expected at least one md issue');
    assert.equal(report.mdQuality.pass, false);
  });

  it('mdQuality passes for well-formed Markdown files', () => {
    const mdDir = join(TMP, 'md-good');
    mkdirSync(mdDir, { recursive: true });
    writeFileSync(join(mdDir, 'good.md'), '# Good File\n\nSome content.\n');

    const report = buildStatusReport(mdDir);
    assert.equal(report.mdQuality.pass, true);
    assert.equal(report.mdQuality.issueCount, 0);
  });

  it('dir field matches the input directory', () => {
    const dirField = join(TMP, 'dir-field');
    mkdirSync(dirField, { recursive: true });

    const report = buildStatusReport(dirField);
    assert.equal(report.dir, dirField);
  });
});

// ── CLI smoke tests ──────────────────────────────────────────────────────────

describe('project-status CLI', () => {
  it('project-status.mjs exists', () => {
    assert.ok(existsSync(join(root, 'bin', 'project-status.mjs')));
  });

  it('exits 0 and prints summary for a valid directory', () => {
    const cliDir = join(TMP, 'cli-basic');
    mkdirSync(cliDir, { recursive: true });
    writeFileSync(join(cliDir, 'readme.md'), '# Readme\n');

    const result = spawnSync(
      'node',
      [join(root, 'bin', 'project-status.mjs'), `--dir=${cliDir}`],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    assert.ok(result.stdout.includes('[project-status]'), `stdout: ${result.stdout}`);
    assert.ok(result.stdout.includes('total files'),      `stdout: ${result.stdout}`);
    assert.ok(result.stdout.includes('md-quality'),       `stdout: ${result.stdout}`);
  });

  it('exits 1 for a nonexistent directory', () => {
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'project-status.mjs'), '--dir=/tmp/__no_such_project_status_dir__'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 1, `expected exit 1, got ${result.status}`);
  });

  it('--json emits valid JSON object with expected keys', () => {
    const jsonDir = join(TMP, 'cli-json');
    mkdirSync(jsonDir, { recursive: true });
    writeFileSync(join(jsonDir, 'a.md'),   '# A\n');
    writeFileSync(join(jsonDir, 'b.json'), '{}');

    const result = spawnSync(
      'node',
      [join(root, 'bin', 'project-status.mjs'), `--dir=${jsonDir}`, '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);

    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); });
    assert.ok(typeof parsed === 'object' && parsed !== null, 'expected JSON object');
    for (const key of ['dir', 'generatedAt', 'totalFiles', 'totalBytes', 'byCategory', 'recentFiles', 'mdQuality']) {
      assert.ok(key in parsed, `missing key: ${key}`);
    }
    assert.equal(parsed.totalFiles, 2);
  });

  it('--recent limits the recent file list in JSON output', () => {
    const rDir = join(TMP, 'cli-recent');
    mkdirSync(rDir, { recursive: true });
    for (let i = 0; i < 6; i++) {
      writeFileSync(join(rDir, `f${i}.txt`), `x${i}\n`);
    }

    const result = spawnSync(
      'node',
      [join(root, 'bin', 'project-status.mjs'), `--dir=${rDir}`, '--recent=3', '--json'],
      { encoding: 'utf8', cwd: root },
    );
    assert.equal(result.status, 0, `stderr: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout);
    assert.equal(parsed.recentFiles.length, 3);
  });
});
