#!/usr/bin/env node
/**
 * ticket-generator.mjs — create a new ticket file under doc/tickets/.
 *
 * Usage:
 *   node bin/ticket-generator.mjs --title="My feature" [--priority=5] [--requirements="text"] [--requires-approval] [--dry-run] [--json]
 *
 * Options:
 *   --title=<text>        (required) ticket title
 *   --priority=<n>        priority number (default: 5)
 *   --requirements=<text> replace the ## Requirements placeholder with this text
 *   --requires-approval   gate this ticket behind a human approval (StarWatch or a
 *                         local .starwatch/approvals-cache.json entry) before the
 *                         scheduler will pick it up — see
 *                         doc/design-traceability-and-control-center.md §2.6
 *   --dry-run             print the target path and content without writing
 *   --json                emit a single-line JSON object instead of text
 *
 * Environment:
 *   RALPH_TICKETS_DIR       override the tickets directory (useful in tests)
 *   STARLOOP_INSTANCE_ROOT  equivalent to --instance-root=<path>
 *
 * Options:
 *   --instance-root=<p>  StarLoop instance root (default: STARLOOP_INSTANCE_ROOT /
 *                        cwd). See .pb/design/starloop-framework-vs-instance.md —
 *                        tickets default under <instance-root>/doc/tickets, not
 *                        under this framework package's own directory.
 *
 * Exit codes:
 *   0 — success (or dry-run)
 *   1 — error
 *   2 — usage error
 */
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
/** Framework package root (StarLoop repo). Never treat this as a business instance. */
const frameworkRoot = resolve(__dirname, '..');

const args = process.argv.slice(2);

function parseFlag(name, fallback) {
  const prefix = `--${name}=`;
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

/** Instance root — same rules as ralph-loop.mjs (framework vs instance). */
const instanceRoot = resolve(
  parseFlag('instance-root', null)
  ?? process.env.STARLOOP_INSTANCE_ROOT
  ?? process.cwd(),
);
const defaultTicketsDir = join(instanceRoot, 'doc', 'tickets');

function hasFlag(name) {
  return args.includes(`--${name}`);
}

/**
 * Compute the next ticket id (zero-padded to 3 digits).
 * Scans dir for existing numeric prefixes and returns max+1.
 * @param {string} dir  absolute path to tickets directory
 * @returns {string}  e.g. "012"
 */
export function nextTicketId(dir) {
  if (!existsSync(dir)) return '001';
  const nums = readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => Number.parseInt(f.split('-')[0], 10))
    .filter((n) => !Number.isNaN(n));
  const max = nums.length > 0 ? Math.max(...nums) : 0;
  return String(max + 1).padStart(3, '0');
}

/**
 * Slugify a title for use in a filename.
 * @param {string} title
 * @returns {string}
 */
export function slugify(title) {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Build the ticket filename from id and title.
 * @param {string} id   e.g. "012"
 * @param {string} title
 * @returns {string}   e.g. "012-my-feature.md"
 */
export function buildFilename(id, title) {
  return `${id}-${slugify(title)}.md`;
}

/**
 * Build the ticket file content with front-matter and standard completion evidence.
 * @param {string} id            e.g. "012"
 * @param {string} title         human-readable title
 * @param {number} priority      integer priority
 * @param {string} [requirements] custom requirements text; defaults to placeholder comment
 * @param {boolean} [requiresApproval] when true, adds `requiresApproval: true` to the
 *   front-matter (T01-03: kept as the literal string "true" — matching how
 *   ralph-loop.mjs's readFrontMatter()/listTickets() parses it via
 *   `fields.requiresApproval === 'true'`, and how createPlanTickets() in
 *   ralph-loop.mjs already writes it — not a YAML boolean).
 * @returns {string}
 */
export function buildTicketContent(id, title, priority, requirements, requiresApproval = false) {
  const requirementsBody = requirements ?? '<!-- 描述需要做什么。 -->';
  const requiresApprovalLine = requiresApproval === true ? 'requiresApproval: true\n' : '';
  return `---
id: ${id}
status: open
priority: ${priority}
${requiresApprovalLine}---

# ${title}

## 需求

${requirementsBody}

## 完成证据

只有满足以下条件，这张票才算完成：

- 通过 \`./bin/ralph-loop.mjs once\` 使用 Claude Code（\`claude -p <prompt>\`）执行。
- \`logs/ralph-loop.audit.jsonl\` 中有匹配的 \`claude-start\` 和 \`claude-finish\` 记录。
- \`claude-finish.exitCode\` 为 \`0\`。
- 本队列仓库的 \`npm test\` 通过。
`;
}

// --- CLI entry point (only runs when this file is the entry script) ---

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (!isMain) { /* imported as a module — skip CLI */ }
else {

const title = parseFlag('title', null);
if (!title) {
  console.error('Usage: ticket-generator.mjs --title="My ticket" [--priority=5] [--requirements="text"] [--requires-approval] [--dry-run]');
  process.exit(2);
}

const priority = Number.parseInt(parseFlag('priority', '5'), 10);
const requirements = parseFlag('requirements', undefined);
const requiresApproval = hasFlag('requires-approval');
const dryRun = hasFlag('dry-run');
const jsonMode = hasFlag('json');

const ticketsDir = process.env.RALPH_TICKETS_DIR ?? defaultTicketsDir;
const id = nextTicketId(ticketsDir);
const filename = buildFilename(id, title);
const targetPath = join(ticketsDir, filename);
const content = buildTicketContent(id, title, priority, requirements, requiresApproval);

if (dryRun) {
  if (jsonMode) {
    console.log(JSON.stringify({ schemaVersion: '1', dryRun: true, target: targetPath, content }));
  } else {
    console.log(`target: ${targetPath}`);
    console.log('\n--- dry-run: file content ---\n');
    process.stdout.write(content);
    console.log('\n--- end ---');
  }
} else {
  writeFileSync(targetPath, content, 'utf8');
  if (jsonMode) {
    console.log(JSON.stringify({ schemaVersion: '1', dryRun: false, target: targetPath, filename }));
  } else {
    console.log(`target: ${targetPath}`);
    console.log(`created: ${filename}`);
  }
}

}
