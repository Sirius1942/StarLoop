import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

const root = process.cwd();

// ── Static shape tests (no shell, no Claude) ──────────────────────────────────

describe('starloop-mcp-server.mjs', () => {
  it('server file exists', () => {
    assert.ok(existsSync(join(root, 'bin', 'starloop-mcp-server.mjs')));
  });

  it('exports TOOLS with all 5 tools', async () => {
    const { TOOLS } = await import('../bin/starloop-mcp-server.mjs');
    assert.equal(TOOLS.length, 5);
    const names = TOOLS.map((t) => t.name);
    assert.ok(names.includes('get_queue_status'));
    assert.ok(names.includes('get_next_ticket'));
    assert.ok(names.includes('execute_next_ticket'));
    assert.ok(names.includes('create_ticket'));
    assert.ok(names.includes('get_audit_summary'));
  });

  it('each tool has required MCP fields', async () => {
    const { TOOLS } = await import('../bin/starloop-mcp-server.mjs');
    for (const tool of TOOLS) {
      assert.ok(typeof tool.name === 'string', `tool.name must be string: ${JSON.stringify(tool)}`);
      assert.ok(typeof tool.description === 'string', `tool.description must be string: ${tool.name}`);
      assert.ok(typeof tool.inputSchema === 'object', `tool.inputSchema must be object: ${tool.name}`);
      assert.equal(tool.inputSchema.type, 'object', `tool.inputSchema.type must be 'object': ${tool.name}`);
    }
  });

  it('handleRequest responds to initialize', async () => {
    const { handleRequest } = await import('../bin/starloop-mcp-server.mjs');
    const resp = handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    assert.equal(resp.jsonrpc, '2.0');
    assert.equal(resp.id, 1);
    assert.ok(resp.result?.serverInfo?.name === 'starloop-mcp-server');
    assert.ok(Array.isArray(resp.result?.capabilities ? Object.keys(resp.result.capabilities) : null) ||
              resp.result?.capabilities !== undefined);
  });

  it('handleRequest tools/list returns all 5 tools', async () => {
    const { handleRequest } = await import('../bin/starloop-mcp-server.mjs');
    const resp = handleRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
    assert.equal(resp.id, 2);
    assert.ok(Array.isArray(resp.result?.tools));
    assert.equal(resp.result.tools.length, 5);
  });

  it('handleRequest unknown method returns JSON-RPC error', async () => {
    const { handleRequest } = await import('../bin/starloop-mcp-server.mjs');
    const resp = handleRequest({ jsonrpc: '2.0', id: 3, method: 'unknown/method', params: {} });
    assert.equal(resp.id, 3);
    assert.ok(resp.error, 'should have error field');
    assert.ok(typeof resp.error.code === 'number');
    assert.ok(typeof resp.error.message === 'string');
  });

  it('handleRequest tools/call unknown tool returns error', async () => {
    const { handleRequest } = await import('../bin/starloop-mcp-server.mjs');
    const resp = handleRequest({
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: { name: 'not_a_real_tool', arguments: {} },
    });
    assert.equal(resp.id, 4);
    assert.ok(resp.error, 'should have error field for unknown tool');
    assert.ok(resp.error.message.includes('not_a_real_tool'));
  });

  it('--dry-run flag is accepted without error', () => {
    // Running the server with --dry-run and then immediately closing stdin
    // should log and exit cleanly (exit 0) rather than crashing on startup.
    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starloop-mcp-server.mjs'), '--dry-run'],
      {
        input: '',  // empty stdin → immediate close
        encoding: 'utf8',
        cwd: root,
        timeout: 5000,
      },
    );
    assert.equal(result.status, 0, `expected exit 0, got ${result.status}: ${result.stderr}`);
    assert.ok(result.stderr.includes('dry-run'), 'stderr should mention dry-run mode');
  });

  it('create_ticket requires title param', async () => {
    const { handleRequest } = await import('../bin/starloop-mcp-server.mjs');
    const resp = handleRequest({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'create_ticket', arguments: {} },
    });
    assert.equal(resp.id, 5);
    assert.ok(resp.error, 'missing title should produce an error');
    assert.ok(resp.error.message.includes('title'));
  });

  it('--instance-root: get_queue_status reads the instance root\'s tickets, not the framework\'s own', () => {
    // Regression test for .pb/design/starloop-framework-vs-instance.md §8.2 —
    // runCommand() used to always cwd into the framework package root, so an
    // MCP client launching this server for a business instance would get
    // queue status for the WRONG repo. Spawn the server with an explicit
    // --instance-root, send one JSON-RPC request over stdio, and confirm the
    // status reflects that instance's queue.
    const instance = mkdtempSync(join(tmpdir(), 'starloop-mcp-instance-'));
    const ticketsDir = join(instance, 'doc', 'tickets');
    mkdirSync(ticketsDir, { recursive: true });
    writeFileSync(
      join(ticketsDir, '001-mcp-instance.md'),
      '---\nid: 001-mcp-instance\nstatus: open\npriority: 10\n---\n# MCP instance ticket\n',
      'utf8',
    );

    const request = JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'get_queue_status', arguments: {} },
    });

    const result = spawnSync(
      'node',
      [join(root, 'bin', 'starloop-mcp-server.mjs'), `--instance-root=${instance}`],
      {
        input: `${request}\n`,
        encoding: 'utf8',
        cwd: root, // deliberately start from the framework, not the instance
        timeout: 5000,
      },
    );

    assert.equal(result.status, 0, `server exited ${result.status}: ${result.stderr}`);
    const responseLine = result.stdout.trim().split('\n')[0];
    const resp = JSON.parse(responseLine);
    assert.equal(resp.id, 1);
    assert.ok(!resp.error, `expected no error, got: ${JSON.stringify(resp.error)}`);
    const statusJson = JSON.parse(resp.result.content[0].text);
    assert.equal(statusJson.openCount, 1, `expected the instance's 1 open ticket, got: ${JSON.stringify(statusJson)}`);

    rmSync(instance, { recursive: true, force: true });
  });
});
