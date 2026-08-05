import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import {
  readAuditEntries,
  lastAuditEntry,
  findTicketFile,
  readTicketBody,
  slugifySkillName,
  buildSkillContent,
  buildSkillReviewPrompt,
  runSkillReview,
} from '../bin/skill-review.mjs';

const root = process.cwd();
const tmpBase = join(root, 'logs', '.test-skill-review');

// ── Fixtures ──────────────────────────────────────────────────────────────────

function makeDir(name) {
  const p = join(tmpBase, name);
  mkdirSync(p, { recursive: true });
  return p;
}

function writeAuditLog(dir, entries) {
  const p = join(dir, 'audit.jsonl');
  writeFileSync(p, entries.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8');
  return p;
}

function writeTicket(dir, filename, content) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, filename), content, 'utf8');
}

before(() => mkdirSync(tmpBase, { recursive: true }));
after(() => { if (existsSync(tmpBase)) rmSync(tmpBase, { recursive: true }); });

// ── Unit: readAuditEntries ────────────────────────────────────────────────────

describe('skill-review', () => {
  describe('readAuditEntries', () => {
    it('returns [] for a missing file', () => {
      assert.deepEqual(readAuditEntries(join(tmpBase, 'no-such.jsonl')), []);
    });

    it('parses valid JSONL entries', () => {
      const dir = makeDir('audit-parse');
      const path = writeAuditLog(dir, [
        { at: '2026-01-01T00:00:00Z', event: 'claude-start', ticketId: '001' },
        { at: '2026-01-01T00:01:00Z', event: 'claude-finish', ticketId: '001', exitCode: 0 },
      ]);
      const entries = readAuditEntries(path);
      assert.equal(entries.length, 2);
      assert.equal(entries[0].event, 'claude-start');
      assert.equal(entries[1].exitCode, 0);
    });

    it('skips malformed lines', () => {
      const dir = makeDir('audit-malformed');
      const p = join(dir, 'bad.jsonl');
      writeFileSync(p, '{"event":"ok"}\nnot-json\n{"event":"also-ok"}\n', 'utf8');
      const entries = readAuditEntries(p);
      assert.equal(entries.length, 2);
    });
  });

  // ── Unit: lastAuditEntry ────────────────────────────────────────────────────

  describe('lastAuditEntry', () => {
    it('returns null when file is missing', () => {
      assert.equal(lastAuditEntry(['claude-finish'], join(tmpBase, 'nope.jsonl')), null);
    });

    it('returns the last matching entry', () => {
      const dir = makeDir('audit-last');
      const path = writeAuditLog(dir, [
        { at: 'T1', event: 'claude-finish', ticketId: 'a' },
        { at: 'T2', event: 'claude-finish', ticketId: 'b' },
      ]);
      const entry = lastAuditEntry(['claude-finish'], path);
      assert.equal(entry.ticketId, 'b');
    });

    it('returns null when no entry matches', () => {
      const dir = makeDir('audit-nomatch');
      const path = writeAuditLog(dir, [{ at: 'T', event: 'dry-run' }]);
      assert.equal(lastAuditEntry(['claude-finish'], path), null);
    });
  });

  // ── Unit: findTicketFile ────────────────────────────────────────────────────

  describe('findTicketFile', () => {
    it('returns null for a missing dir', () => {
      assert.equal(findTicketFile('001', join(tmpBase, 'no-dir')), null);
    });

    it('finds a ticket by numeric prefix', () => {
      const dir = makeDir('tickets-find');
      writeTicket(dir, '001-my-task.md', '---\nstatus: open\n---\n# Title\n');
      const result = findTicketFile('001', dir);
      assert.ok(result && result.endsWith('001-my-task.md'));
    });

    it('returns null when no match', () => {
      const dir = makeDir('tickets-nomatch');
      writeTicket(dir, '002-other.md', '---\nstatus: open\n---\n');
      assert.equal(findTicketFile('001', dir), null);
    });
  });

  // ── Unit: readTicketBody ────────────────────────────────────────────────────

  describe('readTicketBody', () => {
    it('strips YAML front-matter', () => {
      const dir = makeDir('ticket-body');
      const p = join(dir, 'ticket.md');
      writeFileSync(p, '---\nstatus: open\n---\n# Title\n\nBody text.\n', 'utf8');
      const body = readTicketBody(p);
      assert.ok(!body.includes('status: open'), 'front-matter stripped');
      assert.ok(body.includes('# Title'), 'body preserved');
    });

    it('returns full text when no front-matter', () => {
      const dir = makeDir('ticket-no-fm');
      const p = join(dir, 'plain.md');
      writeFileSync(p, '# Just a title\nNo front-matter.\n', 'utf8');
      const body = readTicketBody(p);
      assert.ok(body.includes('No front-matter.'));
    });
  });

  // ── Unit: slugifySkillName ──────────────────────────────────────────────────

  describe('slugifySkillName', () => {
    it('lowercases and replaces spaces', () => {
      assert.equal(slugifySkillName('My Skill'), 'my-skill');
    });

    it('strips non-ASCII', () => {
      // CJK chars stripped, leaving remaining ASCII
      assert.equal(slugifySkillName('技术 skill'), 'skill');
    });

    it('falls back to "skill" on empty input', () => {
      assert.equal(slugifySkillName('   '), 'skill');
    });
  });

  // ── Unit: buildSkillContent ─────────────────────────────────────────────────

  describe('buildSkillContent', () => {
    it('generates correct YAML front-matter', () => {
      const content = buildSkillContent(
        {
          name: 'Test Skill',
          description: 'Does a thing',
          version: 1,
          created_from: '001-test',
          created_at: '2026-01-01T00:00:00.000Z',
        },
        '## Context\n\nSome context.\n',
      );
      assert.ok(content.startsWith('---\n'), 'starts with front-matter');
      assert.ok(content.includes('name: Test Skill'));
      assert.ok(content.includes('description: Does a thing'));
      assert.ok(content.includes('version: 1'));
      assert.ok(content.includes('created_from: 001-test'));
      assert.ok(content.includes('created_at: 2026-01-01T00:00:00.000Z'));
      assert.ok(content.includes('## Context'));
    });
  });

  // ── Unit: buildSkillReviewPrompt ────────────────────────────────────────────

  describe('buildSkillReviewPrompt', () => {
    it('includes ticketId and body', () => {
      const prompt = buildSkillReviewPrompt({
        ticketId: '001-foo',
        ticketBody: '# Foo\n\nDo the thing.',
        auditEntry: null,
      });
      assert.ok(prompt.includes('001-foo'));
      assert.ok(prompt.includes('Do the thing.'));
      assert.ok(prompt.includes('No audit entry available'));
    });

    it('includes audit summary when provided', () => {
      const prompt = buildSkillReviewPrompt({
        ticketId: '002',
        ticketBody: 'body',
        auditEntry: { event: 'claude-finish', ticketId: '002', exitCode: 0 },
      });
      assert.ok(prompt.includes('claude-finish'));
      assert.ok(prompt.includes('"exitCode":0'));
    });
  });

  // ── Unit: runSkillReview --dry-run ──────────────────────────────────────────

  describe('runSkillReview --dry-run', () => {
    it('returns 0 without writing any files', () => {
      const dir    = makeDir('run-dry');
      const tDir   = join(dir, 'tickets');
      const sDir   = join(dir, 'skills');
      const logDir = join(dir, 'logs');
      mkdirSync(tDir, { recursive: true });
      mkdirSync(logDir, { recursive: true });
      writeTicket(tDir, '001-demo.md', '---\nid: 001\nstatus: done\npriority: 10\n---\n# Demo\n\nBody.\n');
      const logPath = writeAuditLog(logDir, [
        { at: 'T', event: 'claude-finish', ticketId: '001', exitCode: 0 },
      ]);

      const code = runSkillReview({ dryRun: true, ticketId: '001', logPath, tDir, sDir });
      assert.equal(code, 0);
      // skills dir should NOT have been created during dry-run
      assert.equal(existsSync(sDir), false, 'skills dir must not be written in dry-run');
    });
  });

  // ── Unit: runSkillReview error paths ────────────────────────────────────────

  describe('runSkillReview error handling', () => {
    it('returns 1 when no ticketId and audit log is empty', () => {
      const dir = makeDir('run-noticket');
      const logPath = writeAuditLog(dir, [{ event: 'dry-run' }]);
      const code = runSkillReview({ dryRun: true, ticketId: null, logPath, tDir: dir, sDir: dir });
      assert.equal(code, 1);
    });

    it('returns 1 when ticket file not found', () => {
      const dir    = makeDir('run-nofile');
      const tDir   = join(dir, 'tickets');
      mkdirSync(tDir, { recursive: true });
      const logPath = writeAuditLog(dir, [
        { event: 'claude-finish', ticketId: '999', exitCode: 0 },
      ]);
      const code = runSkillReview({ dryRun: true, ticketId: '999', logPath, tDir, sDir: dir });
      assert.equal(code, 1);
    });
  });

  // ── Integration: skills/ directory structure ────────────────────────────────

  describe('skills/ directory', () => {
    it('skills/README.md exists', () => {
      assert.ok(existsSync(join(root, 'skills', 'README.md')), 'skills/README.md must exist');
    });

    it('skills/README.md mentions SKILL.md format', () => {
      const text = readFileSync(join(root, 'skills', 'README.md'), 'utf8');
      assert.ok(text.includes('SKILL.md'), 'README must describe SKILL.md');
      assert.ok(text.includes('name'), 'README must mention the name field');
      assert.ok(text.includes('description'), 'README must mention the description field');
    });
  });

  // ── CLI: --dry-run must not write files ─────────────────────────────────────

  describe('CLI --dry-run', () => {
    it('exits 0 and prints prompt without creating any skill file', () => {
      const dir    = makeDir('cli-dry');
      const tDir   = join(dir, 'tickets');
      const sDir   = join(dir, 'skills');
      const logDir = join(dir, 'logs');
      mkdirSync(tDir, { recursive: true });
      mkdirSync(logDir, { recursive: true });
      writeTicket(tDir, '001-cli-demo.md', '---\nid: 001\nstatus: done\npriority: 5\n---\n# CLI Demo\n\nBody.\n');
      const logPath = writeAuditLog(logDir, [
        { at: 'T', event: 'claude-finish', ticketId: '001', exitCode: 0 },
      ]);

      const result = spawnSync(
        'node',
        [
          join(root, 'bin', 'skill-review.mjs'),
          '--dry-run',
          '--ticket-id=001',
        ],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            // Point the CLI at the temp audit log and ticket dir via env
            // (skill-review reads env vars when they are set for test overrides)
            RALPH_AUDIT_LOG: logPath,
            RALPH_TICKETS_DIR: tDir,
            RALPH_SKILLS_DIR: sDir,
          },
        },
      );

      assert.equal(result.status, 0, `CLI exited ${result.status}:\n${result.stderr}`);
      assert.ok(result.stdout.includes('dry-run'), `stdout should mention dry-run: ${result.stdout}`);
      assert.equal(existsSync(sDir), false, 'no skills dir created during dry-run');
    });
  });

  // ── CLI: --json --dry-run emits a single-line schemaVersion'd object ───────

  describe('CLI --json --dry-run', () => {
    it('emits schemaVersion, ok, dryRun, ticketId, ticketPath, prompt', () => {
      const dir    = makeDir('cli-json-dry');
      const tDir   = join(dir, 'tickets');
      const sDir   = join(dir, 'skills');
      const logDir = join(dir, 'logs');
      mkdirSync(tDir, { recursive: true });
      mkdirSync(logDir, { recursive: true });
      writeTicket(tDir, '001-json-demo.md', '---\nid: 001\nstatus: done\npriority: 5\n---\n# JSON Demo\n\nBody.\n');
      const logPath = writeAuditLog(logDir, [
        { at: 'T', event: 'claude-finish', ticketId: '001', exitCode: 0 },
      ]);

      const result = spawnSync(
        'node',
        [join(root, 'bin', 'skill-review.mjs'), '--dry-run', '--json', '--ticket-id=001'],
        {
          encoding: 'utf8',
          env: {
            ...process.env,
            RALPH_AUDIT_LOG: logPath,
            RALPH_TICKETS_DIR: tDir,
            RALPH_SKILLS_DIR: sDir,
          },
        },
      );

      assert.equal(result.status, 0, `CLI exited ${result.status}:\n${result.stderr}`);
      const lines = result.stdout.trim().split('\n');
      assert.equal(lines.length, 1, '--json output must be a single line');
      const parsed = JSON.parse(lines[0]);
      assert.equal(parsed.schemaVersion, '1');
      assert.equal(parsed.ok, true);
      assert.equal(parsed.dryRun, true);
      assert.equal(parsed.ticketId, '001');
      assert.ok(typeof parsed.prompt === 'string' && parsed.prompt.length > 0);
      assert.equal(existsSync(sDir), false, 'no skills dir created during dry-run');
    });

    it('emits an error object when ticket is not found', () => {
      const dir    = makeDir('cli-json-error');
      const tDir   = join(dir, 'tickets');
      mkdirSync(tDir, { recursive: true });
      const logPath = writeAuditLog(dir, [{ event: 'claude-finish', ticketId: '999', exitCode: 0 }]);

      const result = spawnSync(
        'node',
        [join(root, 'bin', 'skill-review.mjs'), '--dry-run', '--json', '--ticket-id=999'],
        { encoding: 'utf8', env: { ...process.env, RALPH_AUDIT_LOG: logPath, RALPH_TICKETS_DIR: tDir } },
      );

      assert.equal(result.status, 1);
      const parsed = JSON.parse(result.stdout.trim());
      assert.equal(parsed.schemaVersion, '1');
      assert.equal(parsed.ok, false);
      assert.ok(typeof parsed.error === 'string' && parsed.error.length > 0);
    });
  });
});
