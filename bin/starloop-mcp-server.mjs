#!/usr/bin/env node
/**
 * starloop-mcp-server.mjs — MCP (Model Context Protocol) server wrapper for StarLoop.
 *
 * Exposes StarLoop queue operations as MCP tools, allowing any MCP-compatible AI
 * agent to use StarLoop as a skill without shell access.
 *
 * Usage:
 *   node bin/starloop-mcp-server.mjs [--dry-run] [--instance-root=<path>]
 *
 * Options:
 *   --dry-run              Run in dry-run mode: execute_next_ticket calls once --dry-run
 *   --instance-root=<p>    StarLoop instance root this server operates on (default:
 *                          STARLOOP_INSTANCE_ROOT / cwd). See
 *                          .pb/design/starloop-framework-vs-instance.md — this server
 *                          calls into the framework's bin/ scripts but must resolve
 *                          tickets/audit/skills from the *instance* the MCP client
 *                          launched it for, not from this framework package's own
 *                          directory.
 *
 * Environment:
 *   STARLOOP_INSTANCE_ROOT  Equivalent to --instance-root=<path>
 *   RALPH_TICKETS_DIR       override tickets directory (passed to underlying commands)
 *   RALPH_AUDIT_LOG         override audit log path (passed to underlying commands)
 *
 * MCP Protocol:
 *   This server implements the Model Context Protocol stdio transport.
 *   It reads JSON-RPC requests from stdin and writes responses to stdout.
 *   All logging goes to stderr to avoid polluting the MCP message stream.
 *
 * Exit codes:
 *   0 — clean shutdown
 *   1 — initialization error
 */
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
/** Framework package root (StarLoop repo) — where bin/*.mjs scripts live. */
const frameworkRoot = resolve(__dirname, '..');

const args = process.argv.slice(2);

function hasFlag(name) {
  return args.includes(`--${name}`);
}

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

const isDryRun = hasFlag('dry-run');

// ── MCP Tool Definitions ──────────────────────────────────────────────────────

const TOOLS = [
  {
    name: 'get_queue_status',
    description: 'Get current StarLoop queue status including open/done counts, next ticket, and lock state',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    name: 'get_next_ticket',
    description: 'Get details of the next open ticket to execute (id, title, priority, lock state)',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    name: 'execute_next_ticket',
    description: 'Execute the next open ticket via ralph-loop.mjs once. Defaults to --dry-run (safe). Set dry_run: false to actually execute.',
    inputSchema: {
      type: 'object',
      properties: {
        dry_run: {
          type: 'boolean',
          description: 'If true (default), print the prompt without executing. Pass false only when authorized.',
          default: true,
        },
        assignee: {
          type: 'string',
          description: 'Optional worker id for lock ownership (e.g. "agent-01")',
        },
      },
      required: [],
    },
  },
  {
    name: 'create_ticket',
    description: 'Create a new task ticket in the StarLoop queue',
    inputSchema: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Ticket title (required)',
        },
        priority: {
          type: 'number',
          description: 'Priority number — higher runs first (default: 5)',
          default: 5,
        },
        requirements: {
          type: 'string',
          description: 'Requirements text to fill in the ticket body',
        },
        requires_approval: {
          type: 'boolean',
          description: 'Gate this ticket behind a human approval before execution',
          default: false,
        },
        dry_run: {
          type: 'boolean',
          description: 'If true, print the ticket path and content without writing',
          default: false,
        },
      },
      required: ['title'],
    },
  },
  {
    name: 'get_audit_summary',
    description: 'Get recent audit log entries summarising past ticket executions',
    inputSchema: {
      type: 'object',
      properties: {
        last: {
          type: 'number',
          description: 'Number of most recent entries to return (default: 20)',
          default: 20,
        },
        event: {
          type: 'string',
          description: 'Filter by event type: claude-start, claude-finish, dry-run',
        },
      },
      required: [],
    },
  },
];

// ── CLI Command Helpers ───────────────────────────────────────────────────────

/**
 * Execute a StarLoop bin command and return { exitCode, stdout, stderr }.
 * The script itself lives in the framework package (frameworkRoot/bin/), but
 * it must operate on this server's *instance* — so we run it with cwd set to
 * instanceRoot and pass --instance-root explicitly (belt-and-suspenders: the
 * underlying scripts read STARLOOP_INSTANCE_ROOT/cwd too, but an explicit
 * flag survives even if a caller launches this server with an unrelated cwd).
 * @param {string} scriptName  e.g. 'ralph-loop.mjs'
 * @param {string[]} scriptArgs  e.g. ['status', '--json']
 */
function runCommand(scriptName, scriptArgs = []) {
  const scriptPath = join(frameworkRoot, 'bin', scriptName);
  const result = spawnSync('node', [scriptPath, ...scriptArgs, `--instance-root=${instanceRoot}`], {
    cwd: instanceRoot,
    encoding: 'utf8',
    env: process.env,
  });
  return {
    exitCode: result.status ?? 1,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
}

// ── Tool Handlers ─────────────────────────────────────────────────────────────

function handleGetQueueStatus() {
  const result = runCommand('ralph-loop.mjs', ['status', '--json']);
  if (result.exitCode !== 0) {
    throw new Error(`ralph-loop status failed: ${result.stderr}`);
  }
  // Parse the single-line JSON output
  return JSON.parse(result.stdout.trim());
}

function handleGetNextTicket() {
  const result = runCommand('ralph-loop.mjs', ['next-ticket', '--json']);
  if (result.exitCode !== 0) {
    throw new Error(`ralph-loop next-ticket failed: ${result.stderr}`);
  }
  return JSON.parse(result.stdout.trim());
}

function handleExecuteNextTicket(params) {
  const dryRunFlag = (params.dry_run ?? true) || isDryRun;
  const assignee = params.assignee;
  const commandArgs = ['once'];
  if (dryRunFlag) commandArgs.push('--dry-run');
  if (assignee) commandArgs.push(`--assignee=${assignee}`);

  const result = runCommand('ralph-loop.mjs', commandArgs);

  return {
    exitCode: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
    success: result.exitCode === 0,
    message: result.exitCode === 0
      ? 'Ticket executed successfully'
      : result.exitCode === 1
      ? 'No executable tickets in queue'
      : result.exitCode === 2
      ? 'Claude subprocess failed'
      : result.exitCode === 3
      ? 'Lock conflict — another worker is active'
      : 'Unknown error',
  };
}

function handleCreateTicket(params) {
  const { title, priority = 5, requirements, requires_approval = false, dry_run = false } = params;
  if (!title) {
    throw new Error('create_ticket requires a title parameter');
  }

  const commandArgs = [`--title=${title}`, `--priority=${priority}`];
  if (requirements) commandArgs.push(`--requirements=${requirements}`);
  if (requires_approval) commandArgs.push('--requires-approval');
  if (dry_run) commandArgs.push('--dry-run');

  const result = runCommand('ticket-generator.mjs', commandArgs);

  return {
    exitCode: result.exitCode,
    stdout: result.stdout,
    stderr: result.stderr,
    success: result.exitCode === 0,
    message: result.exitCode === 0 ? 'Ticket created successfully' : 'Ticket creation failed',
  };
}

function handleGetAuditSummary(params) {
  const { last = 20, event } = params;
  const commandArgs = [`--last=${last}`];
  if (event) commandArgs.push(`--event=${event}`);

  const result = runCommand('audit-summary.mjs', commandArgs);

  if (result.exitCode !== 0) {
    throw new Error(`audit-summary failed: ${result.stderr}`);
  }

  // audit-summary.mjs outputs human-readable lines by default
  // Parse them into structured format (one entry per line)
  const lines = result.stdout.trim().split('\n').filter(Boolean);
  return {
    count: lines.length,
    entries: lines,
    raw: result.stdout,
  };
}

// ── MCP Protocol Implementation ───────────────────────────────────────────────

/**
 * Handle an MCP JSON-RPC request and return the response object.
 * @param {object} request  parsed JSON-RPC request
 * @returns {object}  JSON-RPC response
 */
function handleRequest(request) {
  const { id, method, params } = request;

  try {
    switch (method) {
      case 'initialize':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2024-11-05',
            serverInfo: {
              name: 'starloop-mcp-server',
              version: '1.0.0',
            },
            capabilities: {
              tools: {},
            },
          },
        };

      case 'tools/list':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            tools: TOOLS,
          },
        };

      case 'tools/call': {
        const toolName = params?.name;
        const toolParams = params?.arguments ?? {};

        let result;
        switch (toolName) {
          case 'get_queue_status':
            result = handleGetQueueStatus();
            break;
          case 'get_next_ticket':
            result = handleGetNextTicket();
            break;
          case 'execute_next_ticket':
            result = handleExecuteNextTicket(toolParams);
            break;
          case 'create_ticket':
            result = handleCreateTicket(toolParams);
            break;
          case 'get_audit_summary':
            result = handleGetAuditSummary(toolParams);
            break;
          default:
            throw new Error(`Unknown tool: ${toolName}`);
        }

        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(result, null, 2),
              },
            ],
          },
        };
      }

      default:
        throw new Error(`Unknown method: ${method}`);
    }
  } catch (error) {
    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32603,
        message: error.message,
      },
    };
  }
}

// ── Main Server Loop ──────────────────────────────────────────────────────────

function startServer() {
  process.stderr.write('[starloop-mcp-server] Starting MCP server\n');
  if (isDryRun) {
    process.stderr.write('[starloop-mcp-server] dry-run mode enabled\n');
  }

  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: false,
  });

  rl.on('line', (line) => {
    try {
      const request = JSON.parse(line);
      const response = handleRequest(request);
      process.stdout.write(JSON.stringify(response) + '\n');
    } catch (error) {
      process.stderr.write(`[starloop-mcp-server] Error: ${error.message}\n`);
      const errorResponse = {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: -32700,
          message: 'Parse error',
        },
      };
      process.stdout.write(JSON.stringify(errorResponse) + '\n');
    }
  });

  rl.on('close', () => {
    process.stderr.write('[starloop-mcp-server] Server stopped\n');
    process.exit(0);
  });
}

// ── Entry point ───────────────────────────────────────────────────────────────

// Only start server when run as main script (not when imported in tests)
if (import.meta.url === `file://${resolve(process.argv[1])}`) {
  startServer();
}

// Export for testing
export { TOOLS, handleRequest, runCommand };
