import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { nextTicketId, slugify, buildFilename, buildTicketContent } from '../bin/ticket-generator.mjs';

const root = process.cwd();
const tmpBase = join(root, 'logs', '.test-ticket-generator');

before(() => mkdirSync(tmpBase, { recursive: true }));
after(() => { if (existsSync(tmpBase)) rmSync(tmpBase, { recursive: true }); });

// ---------------------------------------------------------------------------
// Helper: create a temp tickets directory with given filenames
// ---------------------------------------------------------------------------
function makeTicketsDir(name, files = []) {
  const dir = join(tmpBase, name);
  mkdirSync(dir, { recursive: true });
  for (const f of files) {
    writeFileSync(join(dir, f), '---\nstatus: open\n---\n');
  }
  return dir;
}

// ---------------------------------------------------------------------------
// Unit: nextTicketId
// ---------------------------------------------------------------------------
describe('ticket-generator', () => {
  describe('nextTicketId', () => {
    it('returns 001 for an empty tickets dir', () => {
      const dir = makeTicketsDir('empty');
      assert.equal(nextTicketId(dir), '001');
    });

    it('returns 001 for a non-existent dir', () => {
      assert.equal(nextTicketId(join(tmpBase, 'no-such-dir')), '001');
    });

    it('returns max+1 padded to 3 digits', () => {
      const dir = makeTicketsDir('with-tickets', [
        '001-alpha.md',
        '002-beta.md',
        '005-gamma.md',
      ]);
      assert.equal(nextTicketId(dir), '006');
    });

    it('pads single-digit ids to 3 digits', () => {
      const dir = makeTicketsDir('small-id', ['003-foo.md']);
      assert.equal(nextTicketId(dir), '004');
    });

    it('handles non-numeric md files gracefully', () => {
      const dir = makeTicketsDir('mixed', ['001-a.md', 'README.md']);
      // README.md has no numeric prefix → ignored
      assert.equal(nextTicketId(dir), '002');
    });
  });

  // -------------------------------------------------------------------------
  // Unit: slugify
  // -------------------------------------------------------------------------
  describe('slugify', () => {
    it('lowercases and replaces spaces with dashes', () => {
      assert.equal(slugify('Hello World'), 'hello-world');
    });

    it('collapses multiple separators', () => {
      assert.equal(slugify('Add  Ticket  Generator'), 'add-ticket-generator');
    });

    it('strips leading/trailing dashes', () => {
      assert.equal(slugify('  leading and trailing  '), 'leading-and-trailing');
    });

    it('handles special characters', () => {
      assert.equal(slugify('Fix: auth/login bug (v2)'), 'fix-auth-login-bug-v2');
    });
  });

  // -------------------------------------------------------------------------
  // Unit: buildFilename
  // -------------------------------------------------------------------------
  describe('buildFilename', () => {
    it('combines id and slug', () => {
      assert.equal(buildFilename('012', 'My Feature'), '012-my-feature.md');
    });

    it('zero-padded id is preserved', () => {
      assert.equal(buildFilename('001', 'First'), '001-first.md');
    });
  });

  // -------------------------------------------------------------------------
  // Unit: buildTicketContent
  // -------------------------------------------------------------------------
  describe('buildTicketContent', () => {
    it('includes correct front-matter', () => {
      const content = buildTicketContent('012', 'Test Ticket', 7);
      assert.ok(content.startsWith('---\n'), 'starts with front-matter');
      assert.ok(content.includes('id: 012'), 'id field');
      assert.ok(content.includes('status: open'), 'status open');
      assert.ok(content.includes('priority: 7'), 'priority field');
    });

    it('includes the title as H1', () => {
      const content = buildTicketContent('012', 'My New Feature', 5);
      assert.ok(content.includes('# My New Feature'), 'H1 title');
    });

    it('includes standard completion evidence', () => {
      const content = buildTicketContent('012', 'Ticket', 5);
      assert.ok(content.includes('claude-start'), 'mentions claude-start');
      assert.ok(content.includes('claude-finish'), 'mentions claude-finish');
      assert.ok(content.includes('exitCode'), 'mentions exitCode');
      assert.ok(content.includes('npm test'), 'mentions npm test');
      assert.ok(content.includes('ralph-loop.mjs once'), 'mentions ralph-loop.mjs once');
    });

    it('uses custom requirements text when provided', () => {
      const content = buildTicketContent('013', 'Custom Req', 5, 'Do the thing right.');
      assert.ok(content.includes('Do the thing right.'), 'custom requirements body present');
      assert.ok(!content.includes('<!-- 描述需要做什么。 -->'), 'placeholder absent');
    });

    it('preserves default placeholder when requirements omitted', () => {
      const content = buildTicketContent('014', 'Default Req', 5);
      assert.ok(content.includes('<!-- 描述需要做什么。 -->'), 'default placeholder present');
    });

    // T01-03: requiresApproval must be written as the literal string "true"
    // (not a YAML boolean) — this is what ralph-loop.mjs's readFrontMatter()
    // parses via `fields.requiresApproval === 'true'` (see listTickets()).
    it('omits requiresApproval line by default', () => {
      const content = buildTicketContent('015', 'No Gate', 5);
      assert.ok(!content.includes('requiresApproval'), 'requiresApproval must be absent unless explicitly requested');
    });

    it('adds requiresApproval: true when requested', () => {
      const content = buildTicketContent('015', 'Gated', 5, undefined, true);
      assert.match(content, /^requiresApproval: true$/m, 'requiresApproval: true must appear as its own front-matter line');
    });

    it('does not add requiresApproval when explicitly false', () => {
      const content = buildTicketContent('015', 'Not Gated', 5, undefined, false);
      assert.ok(!content.includes('requiresApproval'));
    });
  });

  // -------------------------------------------------------------------------
  // CLI integration
  // -------------------------------------------------------------------------
  it('CLI exits 2 with no arguments', () => {
    const result = spawnSync('node', [join(root, 'bin', 'ticket-generator.mjs')], { encoding: 'utf8' });
    assert.equal(result.status, 2);
  });

  it('CLI --dry-run prints target path and content without writing', () => {
    const dir = makeTicketsDir('cli-dry-run', ['001-existing.md']);
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'ticket-generator.mjs'), '--title=Dry Run Test', '--priority=3', '--dry-run'],
      { encoding: 'utf8', env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(result.status, 0, `exited ${result.status}: ${result.stderr}`);
    assert.ok(result.stdout.includes('target:'), `should print target path: ${result.stdout}`);
    assert.ok(result.stdout.includes('dry-run'), `should mention dry-run: ${result.stdout}`);
    assert.ok(result.stdout.includes('id: 002'), `content should have id 002: ${result.stdout}`);
    // No file should be written
    const files = readdirSync(dir).filter((f) => f !== '001-existing.md');
    assert.equal(files.length, 0, 'dry-run should not write any file');
  });

  it('CLI writes a new ticket file', () => {
    const dir = makeTicketsDir('cli-write', ['001-a.md', '002-b.md']);
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'ticket-generator.mjs'), '--title=New Ticket', '--priority=8'],
      { encoding: 'utf8', env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(result.status, 0, `exited ${result.status}: ${result.stderr}`);
    const files = readdirSync(dir).filter((f) => f.startsWith('003-'));
    assert.equal(files.length, 1, 'should create one file with id 003');
    assert.ok(files[0].endsWith('.md'), 'file should be a .md file');
    assert.ok(files[0].includes('new-ticket'), `filename should contain slug: ${files[0]}`);
  });

  it('CLI --dry-run with --requirements includes custom text', () => {
    const dir = makeTicketsDir('cli-requirements-dry-run', ['001-existing.md']);
    const result = spawnSync(
      'node',
      [
        join(root, 'bin', 'ticket-generator.mjs'),
        '--title=Demo Requirements',
        '--requirements=Demo body',
        '--dry-run',
      ],
      { encoding: 'utf8', env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(result.status, 0, `exited ${result.status}: ${result.stderr}`);
    assert.ok(result.stdout.includes('Demo body'), `output should contain custom requirements: ${result.stdout}`);
    assert.ok(!result.stdout.includes('<!-- 描述需要做什么。 -->'), 'placeholder should be absent');
  });

  // T01-03: --requires-approval must produce a ticket that ralph-loop.mjs's
  // approval gate actually recognizes — not just a flag that's silently ignored.
  it('CLI --requires-approval writes requiresApproval: true, and the resulting ticket is gated by ralph-loop.mjs next-ticket', () => {
    const dir = makeTicketsDir('cli-requires-approval', []);
    const genResult = spawnSync(
      'node',
      [join(root, 'bin', 'ticket-generator.mjs'), '--title=Risky Change', '--priority=50', '--requires-approval'],
      { encoding: 'utf8', env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(genResult.status, 0, `exited ${genResult.status}: ${genResult.stderr}`);
    const created = readdirSync(dir).find((f) => f.startsWith('001-'));
    assert.ok(created, 'expected a 001-*.md file to be created');

    const fileContent = readFileSync(join(dir, created), 'utf8');
    assert.match(fileContent, /^requiresApproval: true$/m);

    // Add a second, lower-priority, ungated ticket so next-ticket has
    // somewhere to fall through to if (and only if) the gate works.
    writeFileSync(join(dir, '002-normal.md'), '---\nid: 002\nstatus: open\npriority: 5\n---\n# Normal\n');

    const cacheDir = join(tmpBase, 'cli-requires-approval-cache');
    mkdirSync(cacheDir, { recursive: true });
    const missingCachePath = join(cacheDir, 'does-not-exist.json');

    const ralphLoopBin = join(root, 'bin', 'ralph-loop.mjs');
    const nextResult = spawnSync(
      'node',
      [ralphLoopBin, 'next-ticket', '--json'],
      { encoding: 'utf8', env: { ...process.env, RALPH_TICKETS_DIR: dir, STARWATCH_APPROVALS_CACHE: missingCachePath } },
    );
    assert.equal(nextResult.status, 0, `stderr: ${nextResult.stderr}`);
    const parsed = JSON.parse(nextResult.stdout);
    assert.equal(parsed.id, '002', `expected 001 (requires-approval, no cache entry) to be gated, and 002 selected instead; got ${parsed.id}`);
  });

  it('ticket-generator.mjs exists', () => {
    assert.equal(existsSync(join(root, 'bin', 'ticket-generator.mjs')), true);
  });

  it('CLI --dry-run --json emits a single-line JSON object without writing', () => {
    const dir = makeTicketsDir('cli-json-dry-run', ['001-existing.md']);
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'ticket-generator.mjs'), '--title=JSON Dry Run', '--priority=3', '--dry-run', '--json'],
      { encoding: 'utf8', env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(result.status, 0, `exited ${result.status}: ${result.stderr}`);
    const lines = result.stdout.trim().split('\n');
    assert.equal(lines.length, 1, '--json output must be a single line');
    const parsed = JSON.parse(lines[0]);
    assert.equal(parsed.schemaVersion, '1');
    assert.equal(parsed.dryRun, true);
    assert.ok(parsed.target.includes('002-json-dry-run.md'));
    assert.ok(parsed.content.includes('id: 002'));
    const files = readdirSync(dir).filter((f) => f !== '001-existing.md');
    assert.equal(files.length, 0, 'dry-run --json should not write any file');
  });

  it('CLI --json (no dry-run) writes the ticket and reports filename', () => {
    const dir = makeTicketsDir('cli-json-write', ['001-a.md']);
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'ticket-generator.mjs'), '--title=JSON Write', '--priority=8', '--json'],
      { encoding: 'utf8', env: { ...process.env, RALPH_TICKETS_DIR: dir } },
    );
    assert.equal(result.status, 0, `exited ${result.status}: ${result.stderr}`);
    const parsed = JSON.parse(result.stdout.trim());
    assert.equal(parsed.schemaVersion, '1');
    assert.equal(parsed.dryRun, false);
    assert.equal(parsed.filename, '002-json-write.md');
    assert.ok(existsSync(join(dir, parsed.filename)), 'file should have been written');
  });
});
