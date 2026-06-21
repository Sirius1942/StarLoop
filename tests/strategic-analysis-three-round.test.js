import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root      = join(__dirname, '..');
const ARTIFACT  = join(root, 'doc', 'starwheel-v1-three-round-strategic-analysis.md');

describe('starwheel-v1-three-round-strategic-analysis', () => {
  it('artifact file exists', () => {
    assert.ok(existsSync(ARTIFACT), `missing: ${ARTIFACT}`);
  });

  it('starts with an H1 heading', () => {
    const content = readFileSync(ARTIFACT, 'utf8');
    assert.ok(content.startsWith('# '), `first line must be H1: ${content.slice(0, 80)}`);
  });

  it('ends with a trailing newline', () => {
    const content = readFileSync(ARTIFACT, 'utf8');
    assert.ok(content.endsWith('\n'), 'missing trailing newline');
  });

  it('contains all three round headings', () => {
    const content = readFileSync(ARTIFACT, 'utf8');
    const rounds = [
      'Round 1',
      'Round 2',
      'Round 3',
    ];
    for (const round of rounds) {
      assert.ok(content.includes(round), `missing round heading: ${round}`);
    }
  });

  it('lists 3 to 5 draft ticket headings (### T-NNN)', () => {
    const content = readFileSync(ARTIFACT, 'utf8');
    const matches = content.match(/^### T-\d+/gm) || [];
    assert.ok(
      matches.length >= 3 && matches.length <= 5,
      `expected 3–5 draft tickets, found ${matches.length}`,
    );
  });

  it('every draft ticket has an Acceptance Criteria section', () => {
    const content = readFileSync(ARTIFACT, 'utf8');
    const ticketMatches = content.match(/^### T-\d+/gm) || [];
    const acCount = (content.match(/\*\*Acceptance Criteria:/g) || []).length;
    assert.equal(
      acCount,
      ticketMatches.length,
      `each draft ticket must have Acceptance Criteria (found ${acCount} for ${ticketMatches.length} tickets)`,
    );
  });

  it('every draft ticket has a Verification Command section', () => {
    const content = readFileSync(ARTIFACT, 'utf8');
    const ticketMatches = content.match(/^### T-\d+/gm) || [];
    const vcCount = (content.match(/\*\*Verification Command:/g) || []).length;
    assert.equal(
      vcCount,
      ticketMatches.length,
      `each draft ticket must have a Verification Command (found ${vcCount} for ${ticketMatches.length} tickets)`,
    );
  });

  it('every verification command includes npm test', () => {
    const content = readFileSync(ARTIFACT, 'utf8');
    // Split into ticket sections and verify each contains npm test
    const sections = content.split(/^### T-\d+/m).slice(1); // drop preamble
    for (const section of sections) {
      assert.ok(
        section.includes('npm test'),
        `a draft ticket section is missing "npm test" in its verification:\n${section.slice(0, 200)}`,
      );
    }
  });

  it('explicitly excludes P002 commercialisation', () => {
    const content = readFileSync(ARTIFACT, 'utf8');
    assert.ok(content.includes('P002'), 'P002 exclusion must be named');
    assert.ok(/paused|exclusion|excluded/i.test(content), 'must mention paused, exclusion, or excluded');
  });
});
