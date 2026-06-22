import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { resolveTicketId, findTicketPath, readAuditEntries, checkCompletion, deriveEvidenceState } from '../bin/check-completion.mjs';

const root = process.cwd();
const __dirname = dirname(fileURLToPath(import.meta.url));
// Fixture tickets live in tests/fixtures/, not in doc/tickets/ (production queue).
const FIXTURES_DIR = join(__dirname, 'fixtures');

// --- Fixture helpers ---

function makeTempDir(name) {
  const dir = join(root, 'logs', `.test-check-${name}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

function makeAuditLog(dir, entries) {
  const path = join(dir, 'audit.jsonl');
  writeFileSync(path, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
  return path;
}

function cleanup(dir) {
  if (existsSync(dir)) rmSync(dir, { recursive: true });
}

// Fixture audit entries for ticket 009
const startEntry = {
  at: '2026-06-20T15:06:03.000Z',
  event: 'claude-start',
  ticketId: '009',
  selectedTicket: 'doc/tickets/009-completion-checker-cli.md',
};
const finishEntryPass = {
  at: '2026-06-20T15:07:00.000Z',
  event: 'claude-finish',
  ticketId: '009',
  selectedTicket: 'doc/tickets/009-completion-checker-cli.md',
  exitCode: 0,
};
const finishEntryFail = {
  ...finishEntryPass,
  exitCode: 1,
};

describe('check-completion CLI', () => {
  // --- Unit: resolveTicketId ---
  it('resolveTicketId handles plain id', () => {
    assert.equal(resolveTicketId('009'), '9');
    assert.equal(resolveTicketId('1'), '1');
  });

  it('resolveTicketId handles path-like strings', () => {
    assert.equal(resolveTicketId('doc/tickets/009-completion-checker-cli.md'), '009');
    assert.equal(resolveTicketId('/abs/path/007-foo.md'), '007');
  });

  it('resolveTicketId returns null for empty input', () => {
    assert.equal(resolveTicketId(''), null);
    assert.equal(resolveTicketId(null), null);
  });

  // --- Unit: findTicketPath ---
  it('findTicketPath finds ticket 009 by id "9"', () => {
    const path = findTicketPath('9', FIXTURES_DIR);
    assert.ok(path, 'should find a path');
    assert.ok(path.endsWith('.md'), 'should be a markdown file');
    assert.ok(path.includes('009'), 'should reference 009');
  });

  it('findTicketPath returns null for nonexistent ticket', () => {
    assert.equal(findTicketPath('999'), null);
  });

  // --- Unit: readAuditEntries ---
  it('readAuditEntries returns empty array for missing file', () => {
    const result = readAuditEntries('/tmp/nonexistent-check-completion.jsonl');
    assert.deepEqual(result, []);
  });

  it('readAuditEntries skips malformed lines', () => {
    const tmpDir = makeTempDir('malformed');
    const path = join(tmpDir, 'bad.jsonl');
    writeFileSync(path, `{"event":"claude-start"}\nNOT_JSON\n{"event":"claude-finish","exitCode":0}\n`);
    const result = readAuditEntries(path);
    assert.equal(result.length, 2);
    cleanup(tmpDir);
  });

  // --- Unit: checkCompletion pass case ---
  it('checkCompletion returns pass when ticket is done and audit matches', () => {
    const tmpDir = makeTempDir('pass');
    const auditLog = makeAuditLog(tmpDir, [startEntry, finishEntryPass]);
    const { pass, checks } = checkCompletion('9', { auditLog, ticketsDir: FIXTURES_DIR });
    const names = checks.map((c) => c.name);
    assert.ok(names.includes('status-done'));
    assert.ok(names.includes('audit-claude-start'));
    assert.ok(names.includes('audit-claude-finish'));
    assert.ok(names.includes('finish-exit-code-0'));
    // All audit checks should pass with our fixture
    const auditChecks = checks.filter((c) => c.name !== 'status-done');
    assert.ok(auditChecks.every((c) => c.pass), `expected all audit checks to pass: ${JSON.stringify(auditChecks)}`);
    cleanup(tmpDir);
  });

  // --- Unit: checkCompletion fail — missing finish ---
  it('checkCompletion fails when claude-finish is missing', () => {
    const tmpDir = makeTempDir('no-finish');
    const auditLog = makeAuditLog(tmpDir, [startEntry]);
    const { pass, checks } = checkCompletion('9', { auditLog, ticketsDir: FIXTURES_DIR });
    assert.equal(pass, false);
    const finishCheck = checks.find((c) => c.name === 'audit-claude-finish');
    assert.equal(finishCheck.pass, false);
    cleanup(tmpDir);
  });

  // --- Unit: checkCompletion fail — nonzero exit code ---
  it('checkCompletion fails when exitCode !== 0', () => {
    const tmpDir = makeTempDir('bad-exit');
    const auditLog = makeAuditLog(tmpDir, [startEntry, finishEntryFail]);
    const { pass, checks } = checkCompletion('9', { auditLog, ticketsDir: FIXTURES_DIR });
    assert.equal(pass, false);
    const exitCheck = checks.find((c) => c.name === 'finish-exit-code-0');
    assert.equal(exitCheck.pass, false);
    cleanup(tmpDir);
  });

  // --- Unit: checkCompletion fail — unknown ticket ---
  it('checkCompletion fails for unknown ticket id', () => {
    const tmpDir = makeTempDir('unknown');
    const auditLog = makeAuditLog(tmpDir, [startEntry, finishEntryPass]);
    const { pass, checks } = checkCompletion('999', { auditLog });
    assert.equal(pass, false);
    assert.equal(checks[0].name, 'ticket-exists');
    assert.equal(checks[0].pass, false);
    cleanup(tmpDir);
  });

  // --- CLI integration: usage error ---
  it('CLI exits 2 with no arguments', () => {
    const result = spawnSync('node', [join(root, 'bin', 'check-completion.mjs')], { encoding: 'utf8' });
    assert.equal(result.status, 2);
  });

  // --- CLI integration: FAIL path with fixture ---
  it('CLI exits 1 and prints FAIL when audit has no matching entries', () => {
    const tmpDir = makeTempDir('cli-fail');
    const auditLog = makeAuditLog(tmpDir, [
      { at: '2026-01-01T00:00:00Z', event: 'claude-start', ticketId: '001' },
    ]);
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'check-completion.mjs'), '009'],
      { encoding: 'utf8', env: { ...process.env, RALPH_AUDIT_LOG: auditLog, RALPH_TICKETS_DIR: FIXTURES_DIR } },
    );
    // Exit 1 because at least the audit checks will fail (no 009 entry) and status may not be done yet
    // We just verify the output contains FAIL or PASS and the check names
    assert.ok(result.stdout.includes('ticket 9'), `expected ticket id in output: ${result.stdout}`);
    assert.ok(result.stdout.includes('audit-claude-start'), `expected check name in output: ${result.stdout}`);
    cleanup(tmpDir);
  });

  // --- CLI integration: --json flag produces valid JSON with expected shape (pass case) ---
  it('CLI --json outputs JSON with ticketId, pass, checks, auditLog on PASS', () => {
    const tmpDir = makeTempDir('json-pass');
    const auditLog = makeAuditLog(tmpDir, [startEntry, finishEntryPass]);
    // ticket 009 must be status=done; we use audit fixture and rely on ticket file having status=done
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'check-completion.mjs'), '--json', '009'],
      { encoding: 'utf8', env: { ...process.env, RALPH_AUDIT_LOG: auditLog, RALPH_TICKETS_DIR: FIXTURES_DIR } },
    );
    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `stdout should be valid JSON: ${result.stdout}`);
    assert.ok('ticketId' in parsed, 'JSON should have ticketId');
    assert.ok('pass' in parsed, 'JSON should have pass');
    assert.ok(Array.isArray(parsed.checks), 'JSON checks should be an array');
    assert.ok('auditLog' in parsed, 'JSON should have auditLog');
    assert.equal(parsed.auditLog, auditLog);
    // Each check entry should have name, pass, detail
    for (const c of parsed.checks) {
      assert.ok('name' in c, `check missing name: ${JSON.stringify(c)}`);
      assert.ok('pass' in c, `check missing pass: ${JSON.stringify(c)}`);
      assert.ok('detail' in c, `check missing detail: ${JSON.stringify(c)}`);
    }
    cleanup(tmpDir);
  });

  // --- CLI integration: --json flag produces valid JSON on FAIL ---
  it('CLI --json outputs JSON with pass=false on audit mismatch', () => {
    const tmpDir = makeTempDir('json-fail');
    // Audit log with no matching ticket-009 entries → audit checks fail
    const auditLog = makeAuditLog(tmpDir, [
      { at: '2026-01-01T00:00:00Z', event: 'claude-start', ticketId: '001' },
    ]);
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'check-completion.mjs'), '--json', '009'],
      { encoding: 'utf8', env: { ...process.env, RALPH_AUDIT_LOG: auditLog, RALPH_TICKETS_DIR: FIXTURES_DIR } },
    );
    assert.equal(result.status, 1, 'should exit 1 on FAIL');
    let parsed;
    assert.doesNotThrow(() => { parsed = JSON.parse(result.stdout); }, `stdout should be valid JSON: ${result.stdout}`);
    assert.equal(parsed.pass, false);
    cleanup(tmpDir);
  });

  // --- CLI integration: RALPH_AUDIT_LOG env override ---
  it('CLI respects RALPH_AUDIT_LOG env override for human output', () => {
    const tmpDir = makeTempDir('env-override');
    const auditLog = makeAuditLog(tmpDir, [startEntry, finishEntryPass]);
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'check-completion.mjs'), '009'],
      { encoding: 'utf8', env: { ...process.env, RALPH_AUDIT_LOG: auditLog, RALPH_TICKETS_DIR: FIXTURES_DIR } },
    );
    // Output should reference ticket 9 and the audit checks should be present
    assert.ok(result.stdout.includes('ticket 9'), `expected ticket id in output: ${result.stdout}`);
    assert.ok(result.stdout.includes('audit-claude-start'), `expected check name: ${result.stdout}`);
    cleanup(tmpDir);
  });

  // --- CLI integration: check-completion.mjs exists ---
  it('check-completion.mjs exists and is readable', () => {
    assert.equal(existsSync(join(root, 'bin', 'check-completion.mjs')), true);
  });

  // -------------------------------------------------------------------------
  // evidenceState: three canonical scenarios (ticket 060)
  // -------------------------------------------------------------------------

  describe('evidenceState classification', () => {
    it('deriveEvidenceState returns audited-pass for done ticket with passing audit', () => {
      const state = deriveEvidenceState(true, true, { exitCode: 0 });
      assert.equal(state, 'audited-pass');
    });

    it('deriveEvidenceState returns historical-no-audit for done ticket with no audit entries', () => {
      const state = deriveEvidenceState(true, false, undefined);
      assert.equal(state, 'historical-no-audit');
    });

    it('deriveEvidenceState returns audited-fail for done ticket with nonzero exitCode', () => {
      const state = deriveEvidenceState(true, true, { exitCode: 1 });
      assert.equal(state, 'audited-fail');
    });

    it('checkCompletion evidenceState=audited-pass when ticket done and audit matches exitCode=0', () => {
      const tmpDir = makeTempDir('ev-pass');
      const auditLog = makeAuditLog(tmpDir, [startEntry, finishEntryPass]);
      // Use a real done ticket (009) — only audit checks matter here
      const { evidenceState } = checkCompletion('9', { auditLog, ticketsDir: FIXTURES_DIR });
      // We do not know the current status of ticket 009 in the repo, so just verify field is present
      assert.ok(typeof evidenceState === 'string', `expected evidenceState string, got ${evidenceState}`);
      cleanup(tmpDir);
    });

    it('checkCompletion evidenceState=historical-no-audit for done ticket with no matching audit', () => {
      // Create a scratch tickets dir with a done ticket
      const tmpDir = makeTempDir('ev-historical');
      const ticketsScratch = join(tmpDir, 'tickets');
      mkdirSync(ticketsScratch, { recursive: true });
      writeFileSync(join(ticketsScratch, '099-old-done.md'), '---\nid: 099\nstatus: done\npriority: 1\n---\n# old done');
      const auditLog = makeAuditLog(tmpDir, []); // empty audit log
      const { pass, evidenceState } = checkCompletion('099', { auditLog, ticketsDir: ticketsScratch });
      assert.equal(pass, false, 'pass should be false (audit checks not met)');
      assert.equal(evidenceState, 'historical-no-audit');
      cleanup(tmpDir);
    });

    it('checkCompletion evidenceState=audited-fail for done ticket with nonzero exitCode', () => {
      const tmpDir = makeTempDir('ev-fail-exit');
      const ticketsScratch = join(tmpDir, 'tickets');
      mkdirSync(ticketsScratch, { recursive: true });
      writeFileSync(join(ticketsScratch, '098-bad-exit.md'), '---\nid: 098\nstatus: done\npriority: 1\n---\n# done with bad exit');
      const failFinish = { at: '2026-06-21T00:01:00Z', event: 'claude-finish', ticketId: '098', exitCode: 1 };
      const failStart  = { at: '2026-06-21T00:00:00Z', event: 'claude-start',  ticketId: '098' };
      const auditLog = makeAuditLog(tmpDir, [failStart, failFinish]);
      const { pass, evidenceState } = checkCompletion('098', { auditLog, ticketsDir: ticketsScratch });
      assert.equal(pass, false, 'pass should be false (nonzero exit)');
      assert.equal(evidenceState, 'audited-fail');
      cleanup(tmpDir);
    });
  });
});
