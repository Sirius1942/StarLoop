#!/usr/bin/env node
/**
 * ai-agent-github.mjs — read-only CLI for the AI Agent GitHub contract.
 *
 * Commands:
 *   contract                          Print the JSON contract shape.
 *   validate                          Validate a built-in sample workflow.
 *   task    --ticket=<path>           Render an active ticket as an agent task object.
 *   package --ticket=<path>           Render the current diff as a change-package preview.
 *   gate    [--input=<path>]          Validate a change-package; reads stdin if no --input.
 *
 * Options:
 *   --json       Emit machine-readable JSON instead of human-readable text.
 *   --input=     Path to a JSON file containing a change-package (used by gate).
 *
 * This CLI never writes files, pushes to remotes, or makes network requests.
 * It is a reference implementation only.
 *
 * Usage:
 *   node bin/ai-agent-github.mjs                                                # summary
 *   node bin/ai-agent-github.mjs contract --json                                # contract JSON
 *   node bin/ai-agent-github.mjs validate --json                                # validate JSON
 *   node bin/ai-agent-github.mjs task    --ticket=doc/tickets/040-....md --json # task object
 *   node bin/ai-agent-github.mjs package --ticket=doc/tickets/040-....md --json # change pkg
 *   node bin/ai-agent-github.mjs package --ticket=doc/tickets/041-....md --json \
 *     | node bin/ai-agent-github.mjs gate --json                                # pipe gate
 *   node bin/ai-agent-github.mjs gate --input=pkg.json --json                   # file gate
 *
 * Exits 0 on success, 1 on validation failure, 2 on unknown command.
 */

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

// ── contract definition ───────────────────────────────────────────────────────

export const CONTRACT = {
  name: 'ai-agent-github',
  version: '0.1.0',
  description: 'Local auditable coordination layer for AI agents',
  commands: ['contract', 'validate', 'task', 'package', 'gate', 'evidence'],
  safetyBoundaries: [
    'Never push to remotes',
    'Never send network requests',
    'Never modify files outside the active ticket scope',
    'Never mark a ticket done without passing tests',
  ],
  auditRecord: {
    format: 'JSONL',
    path: 'logs/ralph-loop.audit.jsonl',
    requiredFields: ['event', 'ticketId', 'timestamp'],
    events: ['claude-start', 'claude-finish'],
  },
  ticketContract: {
    requiredFrontMatter: ['id', 'status', 'priority'],
    statusValues: ['open', 'done'],
    priorityType: 'integer',
  },
  interop: {
    starwheelTickets: 'doc/tickets/*.md',
    auditLog: 'logs/ralph-loop.audit.jsonl',
    executionEntrypoint: 'bin/ralph-loop.mjs once',
  },
};

// ── sample workflow ───────────────────────────────────────────────────────────

export const SAMPLE_WORKFLOW = {
  steps: [
    {
      step: 1,
      action: 'thinking-wheel-generates-ticket',
      writes: 'doc/tickets/039-design-ai-agent-github-workflow-tool.md',
      reads: [],
      networkRequests: false,
      remotePushes: false,
    },
    {
      step: 2,
      action: 'execution-wheel-picks-ticket',
      writes: 'logs/ralph-loop.audit.jsonl (claude-start)',
      reads: ['doc/tickets/039-design-ai-agent-github-workflow-tool.md'],
      networkRequests: false,
      remotePushes: false,
    },
    {
      step: 3,
      action: 'claude-code-implements-ticket',
      writes: 'doc/ai-agent-github-workflow-tool.md, bin/ai-agent-github.mjs',
      reads: ['doc/tickets/039-design-ai-agent-github-workflow-tool.md'],
      networkRequests: false,
      remotePushes: false,
    },
    {
      step: 4,
      action: 'execution-wheel-runs-tests',
      writes: null,
      reads: ['tests/*.test.js'],
      networkRequests: false,
      remotePushes: false,
      gate: 'npm test must exit 0',
    },
    {
      step: 5,
      action: 'execution-wheel-marks-ticket-done',
      writes: 'doc/tickets/039-design-ai-agent-github-workflow-tool.md (status: done)',
      reads: [],
      networkRequests: false,
      remotePushes: false,
    },
    {
      step: 6,
      action: 'execution-wheel-appends-audit-finish',
      writes: 'logs/ralph-loop.audit.jsonl (claude-finish, exitCode: 0)',
      reads: [],
      networkRequests: false,
      remotePushes: false,
    },
  ],
};

// ── validation ────────────────────────────────────────────────────────────────

/**
 * Validate a workflow object against the contract.
 * Returns { valid: boolean, violations: string[] }.
 */
export function validateWorkflow(workflow) {
  const violations = [];

  if (!Array.isArray(workflow.steps) || workflow.steps.length === 0) {
    violations.push('workflow.steps must be a non-empty array');
    return { valid: false, violations };
  }

  for (const step of workflow.steps) {
    if (step.networkRequests === true) {
      violations.push(`step ${step.step} (${step.action}): networkRequests must be false`);
    }
    if (step.remotePushes === true) {
      violations.push(`step ${step.step} (${step.action}): remotePushes must be false`);
    }
  }

  // Every workflow must have an audit-finish step
  const hasAuditFinish = workflow.steps.some(
    (s) => typeof s.action === 'string' && s.action.includes('audit-finish'),
  );
  if (!hasAuditFinish) {
    violations.push('workflow must include an audit-finish step (claude-finish event)');
  }

  // Every workflow must have a test-gate step
  const hasTestGate = workflow.steps.some(
    (s) => typeof s.gate === 'string' && s.gate.includes('npm test'),
  );
  if (!hasTestGate) {
    violations.push('workflow must include a test gate (npm test must exit 0)');
  }

  return { valid: violations.length === 0, violations };
}

// ── ticket parsing ────────────────────────────────────────────────────────────

/**
 * Parse YAML-style front-matter from a markdown file.
 * Returns { id, status, priority, title, path, raw } on success,
 * or throws if the file is missing or required fields are absent.
 *
 * @param {string} ticketPath  Absolute or cwd-relative path to the ticket file.
 * @returns {{ id: string, status: string, priority: number, title: string, path: string, raw: string }}
 */
export function parseTicket(ticketPath) {
  let raw;
  try {
    raw = readFileSync(ticketPath, 'utf8');
  } catch (err) {
    throw new Error(`Cannot read ticket: ${ticketPath} — ${err.message}`);
  }

  // Front-matter sits between the first and second '---' fence
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fmMatch) {
    throw new Error(`Ticket has no valid front-matter fence: ${ticketPath}`);
  }
  const fm = fmMatch[1];

  const get = (key) => {
    const m = fm.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'));
    return m ? m[1].trim() : undefined;
  };

  const id = get('id');
  const status = get('status');
  const priorityRaw = get('priority');

  for (const [k, v] of [['id', id], ['status', status], ['priority', priorityRaw]]) {
    if (v === undefined) throw new Error(`Ticket missing required front-matter field: ${k}`);
  }

  const priority = Number(priorityRaw);
  if (!Number.isInteger(priority)) {
    throw new Error(`Ticket priority must be an integer, got: ${priorityRaw}`);
  }

  // Extract the first H1 heading as the title
  const titleMatch = raw.match(/^#\s+(.+)$/m);
  const title = titleMatch ? titleMatch[1].trim() : `Ticket ${id}`;

  return { id, status, priority, title, path: ticketPath, raw };
}

// ── task object ───────────────────────────────────────────────────────────────

/**
 * Build an agent task object from a parsed ticket.
 * The task object is read-only and never written to disk.
 *
 * @param {ReturnType<typeof parseTicket>} ticket
 * @returns {object}
 */
export function buildTaskObject(ticket) {
  // Derive scope from ticket body: look for '## Scope' or list items under 'scope'
  const scopeMatch = ticket.raw.match(/##\s+Scope\s*\n([\s\S]*?)(?=\n##|\s*$)/i);
  const scope = scopeMatch
    ? scopeMatch[1].trim().split('\n').map((l) => l.replace(/^[-*]\s*/, '').trim()).filter(Boolean)
    : [];

  // Required gates from any 'gate' or 'Gates' section
  const gatesMatch = ticket.raw.match(/##\s+(?:Required\s+)?Gates?\s*\n([\s\S]*?)(?=\n##|\s*$)/i);
  const requiredGates = gatesMatch
    ? gatesMatch[1].trim().split('\n').map((l) => l.replace(/^[-*]\s*/, '').trim()).filter(Boolean)
    : ['npm test must exit 0', 'git diff --check must be clean'];

  // Safety boundaries from contract defaults
  const safetyBoundaries = CONTRACT.safetyBoundaries;

  // Audit-log references — presence only, no path traversal
  const auditLogRef = CONTRACT.auditRecord.path;

  return {
    id: ticket.id,
    title: ticket.title,
    status: ticket.status,
    priority: ticket.priority,
    path: ticket.path,
    scope,
    requiredGates,
    safetyBoundaries,
    auditLogRef,
  };
}

// ── change-package preview ────────────────────────────────────────────────────

/**
 * Build a change-package preview for the current local diff.
 * Never writes files or pushes; uses `git diff --name-only` read-only.
 *
 * @param {ReturnType<typeof parseTicket>} ticket
 * @returns {object}
 */
export function buildChangePackage(ticket) {
  // Read the local diff non-destructively
  const diffResult = spawnSync('git', ['diff', '--name-only', 'HEAD'], {
    encoding: 'utf8',
    cwd: process.cwd(),
  });

  const changedFiles = diffResult.status === 0
    ? diffResult.stdout.trim().split('\n').filter(Boolean)
    : ['(git diff unavailable)'];

  const unstagedResult = spawnSync('git', ['diff', '--name-only'], {
    encoding: 'utf8',
    cwd: process.cwd(),
  });
  const unstagedFiles = unstagedResult.status === 0
    ? unstagedResult.stdout.trim().split('\n').filter(Boolean)
    : [];

  const allChanged = [...new Set([...changedFiles, ...unstagedFiles])].filter(Boolean);

  // Cap at 50 entries to keep JSON output predictable
  const MAX_FILES = 50;
  const cappedFiles = allChanged.slice(0, MAX_FILES);
  if (allChanged.length > MAX_FILES) {
    cappedFiles.push(`... and ${allChanged.length - MAX_FILES} more (omitted for readability)`);
  }

  return {
    ticketId: ticket.id,
    ticketTitle: ticket.title,
    ticketPath: ticket.path,
    changedFiles: cappedFiles.length > 0 ? cappedFiles : ['(no local changes)'],
    validationEvidence: {
      npmTest: '(pending — run npm test to populate)',
      gitDiffCheck: '(pending — run git diff --check to populate)',
    },
    riskNotes: [
      'All changes are local; no remote push has occurred.',
      'Ticket safety boundaries apply: no writes outside scoped files.',
      'Review changedFiles against ticket scope before marking done.',
    ],
    safetyBoundaries: CONTRACT.safetyBoundaries,
    machineReadable: true,
  };
}

// ── gate: validate a change-package ──────────────────────────────────────────

/**
 * Forbidden action keywords that must not appear in a change-package.
 * Any write/deploy/credential action that could cause irreversible side-effects.
 */
const FORBIDDEN_KEYWORDS = [
  'push', 'deploy', 'delete', 'drop', 'credential', 'secret', 'password',
  'token', 'api_key', 'apikey', 'overwrite', 'truncate',
];

/**
 * Validate a change-package object against the AI-agent safety contract.
 *
 * Checks:
 *   1. ticketId exists (non-empty string)
 *   2. changedFiles is present and non-empty
 *   3. safetyBoundaries is present and non-empty
 *   4. validationEvidence has npmTest and gitDiffCheck keys
 *   5. riskNotes is present and non-empty
 *   6. No forbidden write/deploy/credential action is implied in changedFiles
 *
 * @param {object} pkg  A change-package object (parsed from JSON or built by buildChangePackage).
 * @returns {{ ok: boolean, checks: Array<{name: string, pass: boolean, detail: string}> }}
 */
export function gateChangePackage(pkg) {
  const checks = [];

  // 1. ticketId exists
  const hasTicketId = typeof pkg.ticketId === 'string' && pkg.ticketId.trim().length > 0;
  checks.push({
    name: 'ticketId exists',
    pass: hasTicketId,
    detail: hasTicketId ? `ticketId: "${pkg.ticketId}"` : 'ticketId is missing or empty',
  });

  // 2. changedFiles present and non-empty
  const hasChangedFiles =
    Array.isArray(pkg.changedFiles) &&
    pkg.changedFiles.length > 0 &&
    !(pkg.changedFiles.length === 1 && pkg.changedFiles[0].startsWith('(no local changes)'));
  checks.push({
    name: 'changedFiles present',
    pass: hasChangedFiles,
    detail: hasChangedFiles
      ? `${pkg.changedFiles.length} file(s) listed`
      : 'changedFiles is absent, empty, or "(no local changes)"',
  });

  // 3. safetyBoundaries present and non-empty
  const hasSafety = Array.isArray(pkg.safetyBoundaries) && pkg.safetyBoundaries.length > 0;
  checks.push({
    name: 'safetyBoundaries present',
    pass: hasSafety,
    detail: hasSafety
      ? `${pkg.safetyBoundaries.length} boundary/boundaries listed`
      : 'safetyBoundaries is absent or empty',
  });

  // 4. validationEvidence has required keys
  const evidence = pkg.validationEvidence;
  const hasEvidence =
    evidence !== null &&
    typeof evidence === 'object' &&
    'npmTest' in evidence &&
    'gitDiffCheck' in evidence;
  checks.push({
    name: 'validationEvidence present',
    pass: hasEvidence,
    detail: hasEvidence
      ? 'npmTest and gitDiffCheck keys found'
      : 'validationEvidence is absent or missing npmTest/gitDiffCheck keys',
  });

  // 5. riskNotes present and non-empty
  const hasRiskNotes = Array.isArray(pkg.riskNotes) && pkg.riskNotes.length > 0;
  checks.push({
    name: 'riskNotes present',
    pass: hasRiskNotes,
    detail: hasRiskNotes
      ? `${pkg.riskNotes.length} risk note(s) listed`
      : 'riskNotes is absent or empty',
  });

  // 6. No forbidden action implied by file names or other string fields
  const candidateStrings = [
    ...(Array.isArray(pkg.changedFiles) ? pkg.changedFiles : []),
    ...(Array.isArray(pkg.riskNotes) ? pkg.riskNotes : []),
    typeof pkg.ticketTitle === 'string' ? pkg.ticketTitle : '',
  ].join(' ').toLowerCase();

  const forbiddenHits = FORBIDDEN_KEYWORDS.filter((kw) => {
    // Check only for dangerous patterns: the word "push" alone in a path is not dangerous.
    // We look for action-like phrases: 'push to', 'deploy to', bare 'delete', etc.
    // To keep the gate practical, we check for standalone occurrences outside expected phrases.
    const safePatterns = [
      /never push/i,        // safety boundary phrasing
      /no remote push/i,    // safety boundary phrasing
      /remote push/i,       // expected in safetyBoundaries
    ];
    const rawText = candidateStrings;
    // If the keyword only appears inside a known-safe phrase, skip it
    if (kw === 'push' && safePatterns.some((p) => p.test(rawText))) return false;
    // For other keywords, flag if they appear at all
    if (kw !== 'push') return rawText.includes(kw);
    // For 'push': flag if it appears outside safe patterns (e.g., bare "push to remote")
    const withoutSafe = rawText.replace(/never push|no remote push|remote push/gi, '');
    return withoutSafe.includes('push');
  });

  const noForbidden = forbiddenHits.length === 0;
  checks.push({
    name: 'no forbidden action implied',
    pass: noForbidden,
    detail: noForbidden
      ? 'no forbidden write/deploy/credential keywords detected'
      : `forbidden keyword(s) detected: ${forbiddenHits.join(', ')}`,
  });

  const ok = checks.every((c) => c.pass);
  return { ok, checks };
}

// ── evidence summary ──────────────────────────────────────────────────────────

/**
 * Build a compact evidence summary from a gate result and an optional change-package.
 *
 * The summary is suitable for appending to STARWHEEL_BOARD.md or cron reports.
 * It is read-only and never writes files, pushes, or deploys.
 *
 * @param {ReturnType<typeof gateChangePackage>} gateResult  Output of gateChangePackage.
 * @param {object} [pkg]  Optional change-package used to enrich the summary.
 * @returns {{
 *   ticketId: string,
 *   verdict: 'PASS' | 'FAIL',
 *   failedChecks: string[],
 *   validationEvidenceKeys: string[],
 *   changedFileCount: number,
 *   riskCount: number,
 *   timestamp: string,
 * }}
 */
export function buildEvidenceSummary(gateResult, pkg) {
  if (!gateResult || typeof gateResult !== 'object' || !Array.isArray(gateResult.checks)) {
    throw new Error('buildEvidenceSummary: gateResult must have a checks array');
  }

  const verdict = gateResult.ok ? 'PASS' : 'FAIL';
  const failedChecks = gateResult.checks
    .filter((c) => !c.pass)
    .map((c) => c.name);

  const validationEvidenceKeys =
    pkg && pkg.validationEvidence && typeof pkg.validationEvidence === 'object'
      ? Object.keys(pkg.validationEvidence)
      : [];

  const changedFileCount =
    pkg && Array.isArray(pkg.changedFiles)
      ? pkg.changedFiles.filter((f) => !f.startsWith('(')).length
      : 0;

  const riskCount =
    pkg && Array.isArray(pkg.riskNotes) ? pkg.riskNotes.length : 0;

  const ticketId =
    (pkg && typeof pkg.ticketId === 'string' ? pkg.ticketId : '') ||
    '';

  return {
    ticketId,
    verdict,
    failedChecks,
    validationEvidenceKeys,
    changedFileCount,
    riskCount,
    timestamp: new Date().toISOString(),
  };
}

// ── CLI entry point ───────────────────────────────────────────────────────────

const IS_MAIN = process.argv[1] && process.argv[1].endsWith('ai-agent-github.mjs');

if (IS_MAIN) {
  const args = process.argv.slice(2);
  const command = args.find((a) => ['contract', 'validate', 'task', 'package', 'gate', 'evidence'].includes(a)) ?? 'summary';
  const jsonMode = args.includes('--json');
  const ticketArg = args.find((a) => a.startsWith('--ticket='));
  const ticketPath = ticketArg ? ticketArg.replace('--ticket=', '') : null;
  const inputArg = args.find((a) => a.startsWith('--input='));
  const inputPath = inputArg ? inputArg.replace('--input=', '') : null;

  if (command === 'contract') {
    if (jsonMode) {
      process.stdout.write(JSON.stringify(CONTRACT, null, 2) + '\n');
    } else {
      process.stdout.write('[ai-agent-github] Contract\n\n');
      process.stdout.write(`  name:     ${CONTRACT.name}\n`);
      process.stdout.write(`  version:  ${CONTRACT.version}\n`);
      process.stdout.write(`  commands: ${CONTRACT.commands.join(', ')}\n\n`);
      process.stdout.write('  Safety Boundaries:\n');
      for (const b of CONTRACT.safetyBoundaries) {
        process.stdout.write(`    - ${b}\n`);
      }
      process.stdout.write('\n');
    }
    process.exit(0);
  }

  if (command === 'validate') {
    const result = validateWorkflow(SAMPLE_WORKFLOW);
    if (jsonMode) {
      process.stdout.write(JSON.stringify({ ...result, stepsChecked: SAMPLE_WORKFLOW.steps.length }, null, 2) + '\n');
    } else {
      process.stdout.write('[ai-agent-github] Workflow Validation\n\n');
      process.stdout.write(`  Steps checked: ${SAMPLE_WORKFLOW.steps.length}\n`);
      process.stdout.write(`  Result: ${result.valid ? 'PASS' : 'FAIL'}\n`);
      if (!result.valid) {
        for (const v of result.violations) {
          process.stdout.write(`  VIOLATION: ${v}\n`);
        }
      }
      process.stdout.write('\n');
    }
    process.exit(result.valid ? 0 : 1);
  }

  if (command === 'task') {
    if (!ticketPath) {
      process.stderr.write('[ai-agent-github] task: --ticket=<path> is required\n');
      process.exit(2);
    }
    let ticket;
    try {
      ticket = parseTicket(ticketPath);
    } catch (err) {
      process.stderr.write(`[ai-agent-github] task: ${err.message}\n`);
      process.exit(1);
    }
    const taskObj = buildTaskObject(ticket);
    if (jsonMode) {
      process.stdout.write(JSON.stringify(taskObj, null, 2) + '\n');
    } else {
      process.stdout.write('[ai-agent-github] Task Object\n\n');
      process.stdout.write(`  id:       ${taskObj.id}\n`);
      process.stdout.write(`  title:    ${taskObj.title}\n`);
      process.stdout.write(`  status:   ${taskObj.status}\n`);
      process.stdout.write(`  priority: ${taskObj.priority}\n`);
      process.stdout.write(`  path:     ${taskObj.path}\n`);
      process.stdout.write(`  gates:    ${taskObj.requiredGates.join('; ')}\n`);
      process.stdout.write('\n');
    }
    process.exit(0);
  }

  if (command === 'package') {
    if (!ticketPath) {
      process.stderr.write('[ai-agent-github] package: --ticket=<path> is required\n');
      process.exit(2);
    }
    let ticket;
    try {
      ticket = parseTicket(ticketPath);
    } catch (err) {
      process.stderr.write(`[ai-agent-github] package: ${err.message}\n`);
      process.exit(1);
    }
    const pkg = buildChangePackage(ticket);
    if (jsonMode) {
      process.stdout.write(JSON.stringify(pkg, null, 2) + '\n');
    } else {
      process.stdout.write('[ai-agent-github] Change Package Preview\n\n');
      process.stdout.write(`  ticket:   ${pkg.ticketId} — ${pkg.ticketTitle}\n`);
      process.stdout.write(`  changed files (${pkg.changedFiles.length}):\n`);
      for (const f of pkg.changedFiles) {
        process.stdout.write(`    ${f}\n`);
      }
      process.stdout.write('\n  Risk notes:\n');
      for (const r of pkg.riskNotes) {
        process.stdout.write(`    - ${r}\n`);
      }
      process.stdout.write('\n');
    }
    process.exit(0);
  }

  if (command === 'gate') {
    // Read input: --input=<path> takes precedence; otherwise read stdin.
    let rawInput;
    if (inputPath) {
      try {
        rawInput = readFileSync(inputPath, 'utf8');
      } catch (err) {
        process.stderr.write(`[ai-agent-github] gate: cannot read --input file: ${err.message}\n`);
        process.exit(1);
      }
    } else {
      try {
        rawInput = readFileSync('/dev/stdin', 'utf8');
      } catch (err) {
        process.stderr.write(`[ai-agent-github] gate: failed to read stdin: ${err.message}\n`);
        process.exit(1);
      }
    }

    // Parse JSON
    let pkg;
    try {
      pkg = JSON.parse(rawInput);
    } catch (err) {
      const detail = `invalid JSON: ${err.message}`;
      if (jsonMode) {
        process.stdout.write(JSON.stringify({ ok: false, checks: [{ name: 'json parse', pass: false, detail }] }, null, 2) + '\n');
      } else {
        process.stdout.write('[ai-agent-github] Gate: FAIL\n\n');
        process.stdout.write(`  FAIL  json parse — ${detail}\n\n`);
      }
      process.exit(1);
    }

    const gateResult = gateChangePackage(pkg);

    if (jsonMode) {
      process.stdout.write(JSON.stringify(gateResult, null, 2) + '\n');
    } else {
      const verdict = gateResult.ok ? 'PASS' : 'FAIL';
      process.stdout.write(`[ai-agent-github] Gate: ${verdict}\n\n`);
      for (const check of gateResult.checks) {
        const mark = check.pass ? 'PASS' : 'FAIL';
        process.stdout.write(`  ${mark}  ${check.name} — ${check.detail}\n`);
      }
      process.stdout.write('\n');
    }
    process.exit(gateResult.ok ? 0 : 1);
  }

  if (command === 'evidence') {
    // Read gate-result JSON from --input=<path> or stdin.
    // Optionally accepts a compound envelope { gateResult, pkg } or a bare gate result.
    let rawInput;
    if (inputPath) {
      try {
        rawInput = readFileSync(inputPath, 'utf8');
      } catch (err) {
        process.stderr.write(`[ai-agent-github] evidence: cannot read --input file: ${err.message}\n`);
        process.exit(1);
      }
    } else {
      try {
        rawInput = readFileSync('/dev/stdin', 'utf8');
      } catch (err) {
        process.stderr.write(`[ai-agent-github] evidence: failed to read stdin: ${err.message}\n`);
        process.exit(1);
      }
    }

    let parsed;
    try {
      parsed = JSON.parse(rawInput);
    } catch (err) {
      if (jsonMode) {
        process.stdout.write(JSON.stringify({ error: `invalid JSON: ${err.message}` }, null, 2) + '\n');
      } else {
        process.stdout.write(`[ai-agent-github] evidence: invalid JSON — ${err.message}\n`);
      }
      process.exit(1);
    }

    // Support two input shapes:
    //   1. { gateResult: {...}, pkg: {...} }  — compound envelope
    //   2. Bare gate result { ok, checks }    — pkg will be absent
    let gateResult, pkg;
    if (parsed && typeof parsed.ok === 'boolean' && Array.isArray(parsed.checks)) {
      // Bare gate result (e.g. piped directly from gate --json)
      gateResult = parsed;
      pkg = parsed._pkg ?? undefined;  // allow optional embedded pkg for testing
    } else if (parsed && parsed.gateResult) {
      gateResult = parsed.gateResult;
      pkg = parsed.pkg ?? undefined;
    } else {
      const detail = 'input must be a gate result { ok, checks } or envelope { gateResult, pkg }';
      if (jsonMode) {
        process.stdout.write(JSON.stringify({ error: detail }, null, 2) + '\n');
      } else {
        process.stdout.write(`[ai-agent-github] evidence: ${detail}\n`);
      }
      process.exit(1);
    }

    let summary;
    try {
      summary = buildEvidenceSummary(gateResult, pkg);
    } catch (err) {
      if (jsonMode) {
        process.stdout.write(JSON.stringify({ error: err.message }, null, 2) + '\n');
      } else {
        process.stdout.write(`[ai-agent-github] evidence: ${err.message}\n`);
      }
      process.exit(1);
    }

    if (jsonMode) {
      process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
    } else {
      process.stdout.write('[ai-agent-github] Evidence Summary\n\n');
      process.stdout.write(`  ticket:      ${summary.ticketId || '(unknown)'}\n`);
      process.stdout.write(`  verdict:     ${summary.verdict}\n`);
      process.stdout.write(`  changed:     ${summary.changedFileCount} file(s)\n`);
      process.stdout.write(`  risks:       ${summary.riskCount}\n`);
      process.stdout.write(`  evidence:    ${summary.validationEvidenceKeys.join(', ') || '(none)'}\n`);
      if (summary.failedChecks.length > 0) {
        process.stdout.write(`  failed:      ${summary.failedChecks.join(', ')}\n`);
      }
      process.stdout.write(`  timestamp:   ${summary.timestamp}\n`);
      process.stdout.write('\n');
    }
    process.exit(0);
  }

  // Default: summary of both
  process.stdout.write('[ai-agent-github] AI Agent GitHub Workflow Tool\n\n');
  process.stdout.write(`  Contract: ${CONTRACT.name} v${CONTRACT.version}\n`);
  process.stdout.write(`  Commands: ${CONTRACT.commands.join(', ')}\n\n`);
  process.stdout.write('  Verify with:\n');
  process.stdout.write('    node bin/ai-agent-github.mjs contract --json\n');
  process.stdout.write('    node bin/ai-agent-github.mjs validate --json\n');
  process.stdout.write('    node bin/ai-agent-github.mjs task    --ticket=<path> --json\n');
  process.stdout.write('    node bin/ai-agent-github.mjs package --ticket=<path> --json\n');
  process.stdout.write('    node bin/ai-agent-github.mjs package --ticket=<path> --json | node bin/ai-agent-github.mjs gate --json\n');
  process.stdout.write('    node bin/ai-agent-github.mjs package --ticket=<path> --json | node bin/ai-agent-github.mjs gate --json | node bin/ai-agent-github.mjs evidence --json\n\n');
  const result = validateWorkflow(SAMPLE_WORKFLOW);
  process.stdout.write(`  Sample workflow: ${result.valid ? 'VALID' : 'INVALID'}\n`);
  process.exit(0);
}
