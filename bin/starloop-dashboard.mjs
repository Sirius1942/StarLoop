#!/usr/bin/env node
/**
 * starloop-dashboard.mjs — Real-time monitoring dashboard
 *
 * Serves a single-page HTML dashboard on localhost that shows:
 *   - Live queue status (open / blocked / done / skip counts)
 *   - Recent audit log entries
 *   - Ticket dependency DAG (SVG, layered layout)
 *
 * No npm dependencies — uses only Node built-in modules.
 *
 * Usage:
 *   node bin/starloop-dashboard.mjs [options]
 *
 * Options:
 *   --port=<n>         Listen port (default 7272)
 *   --host=<addr>      Listen address (default 127.0.0.1)
 *   --open             Open the browser automatically after start
 *   --audit-tail=<n>   Number of recent audit entries to show (default 20)
 */

import { createServer } from 'node:http';
import { existsSync, readFileSync, readdirSync, watch } from 'node:fs';
import { dirname, join, resolve, normalize } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const ralphLoop = join(rootDir, 'bin', 'ralph-loop.mjs');
const auditLog = join(rootDir, 'logs', 'ralph-loop.audit.jsonl');
const staticDir = join(__dirname, 'dashboard-static');

export const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);

// ── CLI flag helpers ──────────────────────────────────────────────────────────

function parseFlag(argv, name, fallback) {
  const v = argv.find((a) => a.startsWith('--' + name + '='));
  return v ? v.slice(name.length + 3) : fallback;
}

function hasFlag(argv, name) {
  return argv.includes('--' + name);
}

// ── Content-type map ──────────────────────────────────────────────────────────

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
};

function mimeFor(filePath) {
  const ext = filePath.slice(filePath.lastIndexOf('.'));
  return MIME[ext] ?? 'application/octet-stream';
}

// ── Data helpers ──────────────────────────────────────────────────────────────

/**
 * Run a ralph-loop sub-command with --json or --compact and return parsed JSON.
 * Returns null on any error.
 */
function spawnRalph(subCmd, extraArgs = []) {
  const result = spawnSync(
    process.execPath,
    [ralphLoop, subCmd, ...extraArgs],
    { cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  if (result.status !== 0 || !result.stdout) return null;
  try {
    return JSON.parse(result.stdout);
  } catch {
    return null;
  }
}

/**
 * Read the last `n` lines of the audit log, parse each as JSON,
 * and return the array (newest last).
 */
function readAuditTail(n = 20) {
  if (!existsSync(auditLog)) return [];
  let text;
  try {
    text = readFileSync(auditLog, 'utf8');
  } catch {
    return [];
  }
  const lines = text.trimEnd().split('\n').filter(Boolean);
  const tail = lines.slice(-n);
  const entries = [];
  for (const line of tail) {
    try {
      entries.push(JSON.parse(line));
    } catch {
      // skip malformed lines
    }
  }
  return entries;
}

/** Build a full snapshot object to push to SSE clients. */
function buildSnapshot(auditTail = 20) {
  return {
    status: spawnRalph('status', ['--json']),
    graph:  spawnRalph('graph',  ['--compact']),
    audit:  readAuditTail(auditTail),
  };
}

// ── SSE client registry ───────────────────────────────────────────────────────

const sseClients = new Set();

function pushToClients(snapshot) {
  const payload = `data: ${JSON.stringify(snapshot)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(payload);
    } catch {
      sseClients.delete(res);
    }
  }
}

// Watch audit log for changes and push snapshots.
// We start watching lazily on first SSE connection.
let watcherStarted = false;
function ensureWatcher(auditTail) {
  if (watcherStarted) return;
  watcherStarted = true;

  // Heartbeat every 30 seconds to keep connections alive.
  setInterval(() => {
    for (const res of sseClients) {
      try {
        res.write(': heartbeat\n\n');
      } catch {
        sseClients.delete(res);
      }
    }
  }, 30_000);

  // Watch the logs directory (or the file itself once it exists).
  const watchTarget = existsSync(auditLog) ? auditLog : join(rootDir, 'logs');
  try {
    watch(watchTarget, { persistent: false }, () => {
      if (sseClients.size === 0) return;
      const snap = buildSnapshot(auditTail);
      pushToClients(snap);
    });
  } catch {
    // Logs dir may not exist yet — that's fine; clients will still get data on connect.
  }
}

// ── HTTP request handler ──────────────────────────────────────────────────────

function handleRequest(req, res, { auditTail }) {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;

  // ── GET / ─────────────────────────────────────────────────────────────────
  if (pathname === '/') {
    const indexPath = join(staticDir, 'index.html');
    if (!existsSync(indexPath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Dashboard static files not found.');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(readFileSync(indexPath));
    return;
  }

  // ── Friendly short routes for static pages ────────────────────────────────
  // /workbench  or  /workbench.html  → serve workbench.html directly
  if (pathname === '/workbench' || pathname === '/workbench.html') {
    const p = join(staticDir, 'workbench.html');
    if (!existsSync(p)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('workbench.html not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(readFileSync(p));
    return;
  }

  // ── GET /dashboard-static/:file ───────────────────────────────────────────
  if (pathname.startsWith('/dashboard-static/')) {
    const relative = pathname.slice('/dashboard-static/'.length);
    // Security: resolve and verify the path stays inside staticDir.
    const requested = normalize(join(staticDir, relative));
    if (!requested.startsWith(staticDir + '/') && requested !== staticDir) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Forbidden');
      return;
    }
    if (!existsSync(requested)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': mimeFor(requested) });
    res.end(readFileSync(requested));
    return;
  }

  // ── GET /api/status ───────────────────────────────────────────────────────
  if (pathname === '/api/status') {
    const data = spawnRalph('status', ['--json']);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
    return;
  }

  // ── GET /api/graph ────────────────────────────────────────────────────────
  if (pathname === '/api/graph') {
    const data = spawnRalph('graph', ['--compact']);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
    return;
  }

  // ── GET /api/audit ────────────────────────────────────────────────────────
  if (pathname === '/api/audit') {
    const n = parseInt(url.searchParams.get('n') ?? String(auditTail), 10);
    const entries = readAuditTail(Number.isFinite(n) && n > 0 ? n : auditTail);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(entries));
    return;
  }

  // ── GET /events ── Server-Sent Events ─────────────────────────────────────
  if (pathname === '/events') {
    ensureWatcher(auditTail);

    res.writeHead(200, {
      'Content-Type':  'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection':    'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders?.();

    // Send initial snapshot immediately.
    const snap = buildSnapshot(auditTail);
    res.write(`data: ${JSON.stringify(snap)}\n\n`);

    sseClients.add(res);

    req.on('close', () => sseClients.delete(res));
    req.on('error', () => sseClients.delete(res));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
}

// ── Main ──────────────────────────────────────────────────────────────────────

if (isMain) {
  const argv = process.argv.slice(2);

  const port     = parseInt(parseFlag(argv, 'port', '7272'), 10);
  const host     = parseFlag(argv, 'host', '127.0.0.1');
  const auditTail = parseInt(parseFlag(argv, 'audit-tail', '20'), 10);
  const openBrowser = hasFlag(argv, 'open');

  // Security: refuse to bind to all interfaces.
  if (host === '0.0.0.0') {
    console.error('Error: --host 0.0.0.0 not allowed');
    process.exit(1);
  }

  const server = createServer((req, res) =>
    handleRequest(req, res, { auditTail: Number.isFinite(auditTail) && auditTail > 0 ? auditTail : 20 }),
  );

  server.listen(port, host, () => {
    const url = `http://${host}:${port}`;
    console.log(`StarLoop dashboard running at ${url}`);
    if (openBrowser) {
      spawnSync('open', [url], { stdio: 'ignore' });
    }
  });

  server.on('error', (err) => {
    console.error(`Server error: ${err.message}`);
    process.exit(1);
  });
}
