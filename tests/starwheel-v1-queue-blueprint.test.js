import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root      = join(__dirname, '..');
const BLUEPRINT = join(root, 'doc', 'starwheel-v1-engineering-queue-blueprint.md');

describe('starwheel-v1-engineering-queue-blueprint', () => {
  it('blueprint file exists', () => {
    assert.ok(existsSync(BLUEPRINT), `missing: ${BLUEPRINT}`);
  });

  it('starts with an H1 heading', () => {
    const content = readFileSync(BLUEPRINT, 'utf8');
    assert.ok(content.startsWith('# '), `first line must be H1: ${content.slice(0, 80)}`);
  });

  it('ends with a trailing newline', () => {
    const content = readFileSync(BLUEPRINT, 'utf8');
    assert.ok(content.endsWith('\n'), 'missing trailing newline');
  });

  it('contains all required sections', () => {
    const content = readFileSync(BLUEPRINT, 'utf8');
    const required = [
      '## 1. Purpose',
      '## 2. Selection Criteria',
      '## 3. Explicit Exclusions',
      '## 4. Recommended Next Queue',
      '## 5. Connection to Existing Tooling',
      '## 6. Verification Steps',
      '## 7. P002 Pause',
    ];
    for (const section of required) {
      assert.ok(content.includes(section), `missing section: ${section}`);
    }
  });

  it('explicitly excludes P002 in the exclusions section', () => {
    const content = readFileSync(BLUEPRINT, 'utf8');
    assert.ok(content.includes('P002'), 'P002 exclusion must be named');
    assert.ok(/paused|exclusion/i.test(content), 'must mention paused or exclusion');
  });

  it('lists 3 to 5 candidate ticket headings', () => {
    const content = readFileSync(BLUEPRINT, 'utf8');
    // Count lines that look like candidate ticket headings: ### T-NNN
    const matches = content.match(/^### T-\d+/gm) || [];
    assert.ok(
      matches.length >= 3 && matches.length <= 5,
      `expected 3–5 candidate tickets, found ${matches.length}`,
    );
  });

  it('names ralph-loop audit log as connection to existing tooling', () => {
    const content = readFileSync(BLUEPRINT, 'utf8');
    assert.ok(content.includes('ralph-loop.audit.jsonl'), 'must reference audit log');
  });

  it('includes verification steps with npm test', () => {
    const content = readFileSync(BLUEPRINT, 'utf8');
    assert.ok(content.includes('npm test'), 'verification section must include npm test');
  });
});
