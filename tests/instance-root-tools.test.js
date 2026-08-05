/**
 * instance-root-tools.test.js — framework vs instance: verify that the
 * secondary bin/*.mjs tools (not just ralph-loop.mjs/starwatch-reporter.mjs)
 * resolve tickets/audit/skills from an instance root, not from this
 * framework package's own directory.
 *
 * See .pb/design/starloop-framework-vs-instance.md §8.2/§8.3 — this test
 * file covers the tools listed there as "fixed 2026-07-25". Each case starts
 * the CLI with cwd deliberately set to the framework root, and asserts the
 * result still comes from an explicit --instance-root, not from the
 * framework's own doc/tickets, skills/, or logs/.
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  mkdtempSync,
  readFileSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const __dirname = dirname(fileURLToPath(import.meta.url));
const frameworkRoot = join(__dirname, '..');

let tmpBase;
before(() => { tmpBase = mkdtempSync(join(tmpdir(), 'starloop-tools-instance-')); });
after(() => { if (existsSync(tmpBase)) rmSync(tmpBase, { recursive: true, force: true }); });

function makeInstanceWithTicket(name, { id = '001-instance-only', priority = 10 } = {}) {
  const instance = mkdtempSync(join(tmpBase, `${name}-`));
  const ticketsDir = join(instance, 'doc', 'tickets');
  mkdirSync(ticketsDir, { recursive: true });
  writeFileSync(
    join(ticketsDir, `${id}.md`),
    `---\nid: ${id}\nstatus: open\npriority: ${priority}\n---\n# Instance-only ticket\n`,
    'utf8',
  );
  return { instance, ticketsDir };
}

function resolveTicketId(rawId) {
  // Mirrors check-completion.mjs's own resolveTicketId() for a "plain id"
  // ref (no "/", doesn't end in ".md"): strip only LEADING zeros from the
  // whole string, not the whole non-digit suffix — "001-check" → "1-check".
  return rawId.replace(/^0+/, '') || '0';
}

describe('secondary tools honour --instance-root, not the framework package root', () => {
  it('ticket-generator.mjs writes into <instance-root>/doc/tickets, not the framework repo', () => {
    const instance = mkdtempSync(join(tmpBase, 'ticketgen-'));
    // ticket-generator.mjs does not mkdir its target dir (pre-existing
    // behaviour, unrelated to instanceRoot) — every existing caller/test
    // pre-creates it, so we do the same here.
    mkdirSync(join(instance, 'doc', 'tickets'), { recursive: true });
    const cli = join(frameworkRoot, 'bin', 'ticket-generator.mjs');

    const result = spawnSync(
      'node',
      [cli, '--title=Instance ticket', `--instance-root=${instance}`, '--json'],
      { encoding: 'utf8', cwd: frameworkRoot }, // deliberately start from framework
    );
    assert.equal(result.status, 0, result.stderr);
    const payload = JSON.parse(result.stdout.trim());
    assert.ok(
      payload.target.startsWith(instance),
      `expected ticket written under instance root ${instance}, got ${payload.target}`,
    );
    assert.ok(existsSync(payload.target), 'ticket file should exist at the reported path');
    assert.ok(
      !existsSync(join(frameworkRoot, 'doc', 'tickets', payload.filename)),
      'ticket must NOT also land in the framework repo\'s own doc/tickets',
    );
  });

  it('skill-curator.mjs scans <instance-root>/skills, not the framework repo', () => {
    const instance = mkdtempSync(join(tmpBase, 'skillcurator-'));
    const skillsDir = join(instance, 'skills', 'my-skill');
    mkdirSync(skillsDir, { recursive: true });
    writeFileSync(
      join(skillsDir, 'SKILL.md'),
      '---\nname: my-skill\ndescription: test\nversion: 1\ncreated_from: 001\ncreated_at: 2020-01-01T00:00:00.000Z\nlast_used_at: 2020-01-01T00:00:00.000Z\n---\n\nbody\n',
      'utf8',
    );
    const cli = join(frameworkRoot, 'bin', 'skill-curator.mjs');

    const result = spawnSync(
      'node',
      [cli, '--dry-run', '--json', `--instance-root=${instance}`],
      { encoding: 'utf8', cwd: frameworkRoot },
    );
    assert.equal(result.status, 0, result.stderr);
    const payload = JSON.parse(result.stdout.trim());
    assert.equal(payload.wouldArchive?.length, 1, `expected to find the instance skill as stale: ${result.stdout}`);
    assert.equal(payload.wouldArchive[0].slug, 'my-skill');
  });

  it('check-completion.mjs resolves tickets/audit from --instance-root', () => {
    const { instance } = makeInstanceWithTicket('checkcompletion', { id: '001-check' });
    const cli = join(frameworkRoot, 'bin', 'check-completion.mjs');

    // Ticket exists but is not done — should FAIL (exit 1), not error out
    // looking in the framework's own doc/tickets for a non-existent id.
    const result = spawnSync(
      'node',
      [cli, '001-check', '--json', `--instance-root=${instance}`],
      { encoding: 'utf8', cwd: frameworkRoot },
    );
    const payload = JSON.parse(result.stdout.trim());
    // resolveTicketId("001-check") strips only leading zeros → "1-check";
    // the ticket file is still matched by its numeric prefix (see
    // findTicketPath's parseInt comparison), so the important assertion is
    // that the ticket WAS found in the instance root (status-done check ran
    // against a real file), not that it errored out looking in the wrong repo.
    assert.equal(payload.ticketId, resolveTicketId('001-check'));
    assert.equal(payload.pass, false, 'ticket is open, not done — must FAIL, not error');
    const statusCheck = payload.checks.find((c) => c.name === 'status-done');
    assert.ok(statusCheck, 'status-done check should have run, meaning the ticket file was found');
    assert.ok(statusCheck.detail.includes('open'), `expected to see the instance ticket's real status: ${statusCheck.detail}`);
  });

  it('audit-summary.mjs reads <instance-root>/logs/ralph-loop.audit.jsonl', () => {
    const instance = mkdtempSync(join(tmpBase, 'auditsummary-'));
    const logsDir = join(instance, 'logs');
    mkdirSync(logsDir, { recursive: true });
    writeFileSync(
      join(logsDir, 'ralph-loop.audit.jsonl'),
      `${JSON.stringify({ at: '2020-01-01T00:00:00.000Z', event: 'claude-finish', ticketId: '001', exitCode: 0 })}\n`,
      'utf8',
    );
    const cli = join(frameworkRoot, 'bin', 'audit-summary.mjs');

    const result = spawnSync(
      'node',
      [cli, '--json', `--instance-root=${instance}`],
      { encoding: 'utf8', cwd: frameworkRoot },
    );
    assert.equal(result.status, 0, result.stderr);
    const payload = JSON.parse(result.stdout.trim());
    assert.equal(payload.entries.length, 1);
    assert.equal(payload.entries[0].ticketId, '001');
  });

  it('audit-board-summary.mjs reads <instance-root>/logs/ralph-loop.audit.jsonl', () => {
    const instance = mkdtempSync(join(tmpBase, 'auditboard-'));
    const logsDir = join(instance, 'logs');
    mkdirSync(logsDir, { recursive: true });
    writeFileSync(join(logsDir, 'ralph-loop.audit.jsonl'), '', 'utf8');
    const cli = join(frameworkRoot, 'bin', 'audit-board-summary.mjs');

    const result = spawnSync(
      'node',
      [cli, '--json', `--instance-root=${instance}`],
      { encoding: 'utf8', cwd: frameworkRoot },
    );
    assert.equal(result.status, 0, result.stderr);
    // Empty instance audit log → empty summary, not an error and not the
    // framework's own (non-empty) audit log leaking through.
    const payload = JSON.parse(result.stdout.trim());
    assert.deepEqual(payload.entries ?? payload.summary ?? [], []);
  });

  it('starwheel-run-mode.mjs loads tickets from --instance-root', () => {
    const { instance } = makeInstanceWithTicket('runmode', { id: '001-runmode', priority: 5 });
    const cli = join(frameworkRoot, 'bin', 'starwheel-run-mode.mjs');

    const result = spawnSync(
      'node',
      [cli, 'auto', '--json', `--instance-root=${instance}`],
      { encoding: 'utf8', cwd: frameworkRoot },
    );
    assert.equal(result.status, 0, result.stderr);
    const payload = JSON.parse(result.stdout.trim());
    // Instance has one open ticket → auto mode should resolve to execution.
    assert.equal(payload.mode, 'execution');
  });

  it('skill-review.mjs (invoked as ralph-loop.mjs once\'s post-ticket hook) writes into the SAME instance the ticket came from', () => {
    // Regression test for the bug found 2026-07-25: skill-review.mjs used to
    // hard-code its ticketsDir/skillsDir to the framework package's own
    // directory, so running a real instance's ticket through
    // `ralph-loop.mjs once` would have the post-success hook look up the
    // ticket in the WRONG repo (the framework's doc/tickets, not the
    // instance's) and silently fail to find it.
    const instance = mkdtempSync(join(tmpBase, 'skillreviewhook-'));
    const ticketsDir = join(instance, 'doc', 'tickets');
    mkdirSync(ticketsDir, { recursive: true });
    writeFileSync(
      join(ticketsDir, '001-hook.md'),
      '---\nid: 001-hook\nstatus: open\npriority: 10\n---\n# Hook ticket\n\n## Requirements\n\nTest.\n',
      'utf8',
    );
    const logsDir = join(instance, 'logs');
    mkdirSync(logsDir, { recursive: true });

    // Fake claude: --version succeeds (so resolveEngine treats it as
    // available); the FIRST -p call (ralph-loop's own "do the ticket" prompt)
    // exits 0 with a plain summary; the SECOND -p call (skill-review.mjs's
    // extraction prompt) replies with valid "no skill extracted" JSON so
    // skill-review.mjs itself succeeds (exitCode 0) — the thing under test
    // is whether it found the ticket in the right instance at all, not
    // whether it decided to extract a skill.
    const fakeBinDir = join(instance, 'fake-bin');
    mkdirSync(fakeBinDir, { recursive: true });
    const shimPath = join(fakeBinDir, 'claude');
    const callCounterFile = join(instance, 'claude-call-count');
    writeFileSync(callCounterFile, '0', 'utf8');
    writeFileSync(
      shimPath,
      `#!/bin/sh
if [ "$1" != "-p" ]; then echo "fake-claude 0.0.0"; exit 0; fi
COUNT_FILE="${callCounterFile}"
N=$(cat "$COUNT_FILE")
N=$((N + 1))
echo "$N" > "$COUNT_FILE"
if [ "$N" -eq 1 ]; then
  echo "Done."
  exit 0
fi
echo '{"extract": false, "reason": "test fixture"}'
exit 0
`,
      'utf8',
    );
    spawnSync('chmod', ['+x', shimPath]);

    const cli = join(frameworkRoot, 'bin', 'ralph-loop.mjs');
    const result = spawnSync(
      'node',
      [cli, 'once', `--instance-root=${instance}`, '--engine=claude-code'],
      {
        encoding: 'utf8',
        cwd: frameworkRoot, // deliberately start from framework
        env: { ...process.env, PATH: `${fakeBinDir}:${process.env.PATH}` },
      },
    );
    assert.equal(result.status, 0, `ralph-loop once failed:\n${result.stdout}\n${result.stderr}`);

    const auditPath = join(logsDir, 'ralph-loop.audit.jsonl');
    assert.ok(existsSync(auditPath), 'audit log should exist in the instance, not the framework repo');
    const parsedEntries = readFileSync(auditPath, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const events = parsedEntries.map((e) => e.event);
    assert.ok(events.includes('skill-review-start'), `expected skill-review-start; got: ${events.join(', ')}`);
    assert.ok(events.includes('skill-review-finish'), `expected skill-review-finish; got: ${events.join(', ')}`);
    // The key regression check: skill-review-finish must report exitCode 0
    // (ticket found in the INSTANCE's doc/tickets), not 1 (ticket not found
    // because it looked in the framework's own doc/tickets instead).
    const finishLine = parsedEntries.find((e) => e.event === 'skill-review-finish');
    assert.equal(finishLine.exitCode, 0, `skill-review should find the ticket in the instance root, got exitCode=${finishLine.exitCode}`);
  });
});
