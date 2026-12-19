import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import type { Server, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterEach, describe, expect, it } from 'vitest';

import { createFileSnapshotStore, createMcpServer, parseCliArgs } from '@redis-detective/cli';
import type { McpServerDeps } from '@redis-detective/cli';
import { FakeRedisCommandClient, fakeKeys } from '@redis-detective/sampler/testing';

import { leakingSnapshots } from './helpers/leaking-snapshots.js';
import { patternFixture, snapshotFixture } from './helpers/snapshot-builder.js';

const PASSWORD = 'sup3rs3cret';
const TOOL_NAMES = [
  'take_snapshot',
  'list_snapshots',
  'compare_snapshots',
  'check_thresholds',
  'inspect_patterns',
] as const;

interface ConnectedPair {
  readonly client: Client;
  readonly close: () => Promise<void>;
}

async function withTempDir(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'rd-mcp-'));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function fakeConnect(client: FakeRedisCommandClient): NonNullable<McpServerDeps['connect']> {
  return async () => ({
    client,
    close: async () => undefined,
  });
}

async function connectPair(deps: McpServerDeps): Promise<ConnectedPair> {
  const server = createMcpServer(deps);
  const client = new Client({ name: 'redis-detective-test', version: '0.0.1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

function textOf(result: { content?: unknown }): string {
  if (!Array.isArray(result.content)) {
    return '';
  }
  return result.content
    .map((block) =>
      typeof block === 'object' && block !== null && 'text' in block && typeof block.text === 'string'
        ? block.text
        : '',
    )
    .join('\n');
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    throw new Error('expected structuredContent object');
  }
  return value as Record<string, unknown>;
}

function healthyInstance(): FakeRedisCommandClient {
  return new FakeRedisCommandClient({
    databases: {
      0: fakeKeys('session:', 40, { bytes: 128, ttlMs: 3_600_000 }),
    },
  });
}

function leakyInstance(): FakeRedisCommandClient {
  return new FakeRedisCommandClient({
    databases: {
      0: {
        ...fakeKeys('cart:items:', 40, { bytes: 8_192 }),
        ...fakeKeys('session:', 40, { bytes: 128, ttlMs: 3_600_000 }),
      },
    },
  });
}

describe('parseCliArgs mcp', () => {
  it('reads the mcp subcommand and optional snapshots / url flags', () => {
    const options = parseCliArgs(['mcp', '--snapshots', './snaps', '--url', 'redis://a:6379']);
    expect(options.command).toBe('mcp');
    expect(options.snapshotDirectory).toBe('./snaps');
    expect(options.redisUrl).toBe('redis://a:6379');
  });

  it('falls back to REDIS_DETECTIVE_SNAPSHOTS_DIR and REDIS_URL', () => {
    const options = parseCliArgs(['mcp'], {
      REDIS_DETECTIVE_SNAPSHOTS_DIR: './from-env',
      REDIS_URL: 'redis://env:6379',
    });
    expect(options.snapshotDirectory).toBe('./from-env');
    expect(options.redisUrl).toBe('redis://env:6379');
  });

  it('rejects unknown flags and positionals', () => {
    expect(() => parseCliArgs(['mcp', '--json'])).toThrow(/Unknown option/);
    expect(() => parseCliArgs(['mcp', 'redis://a:6379'])).toThrow(/Unexpected argument/);
  });
});

describe('MCP server', () => {
  const pairs: ConnectedPair[] = [];

  afterEach(async () => {
    while (pairs.length > 0) {
      const pair = pairs.pop();
      await pair?.close();
    }
  });

  async function open(deps: McpServerDeps): Promise<Client> {
    const pair = await connectPair(deps);
    pairs.push(pair);
    return pair.client;
  }

  it('lists all five tools with schemas and annotations', async () => {
    await withTempDir(async (directory) => {
      const client = await open({
        snapshotsDir: directory,
        defaultRedisUrl: 'redis://127.0.0.1:6379',
        connect: fakeConnect(healthyInstance()),
      });
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name).sort()).toEqual([...TOOL_NAMES].sort());

      const byName = new Map(tools.map((tool) => [tool.name, tool]));
      expect(byName.get('take_snapshot')?.annotations).toMatchObject({
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      });
      expect(byName.get('list_snapshots')?.annotations).toMatchObject({
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      });
      expect(byName.get('compare_snapshots')?.annotations?.readOnlyHint).toBe(true);
      expect(byName.get('check_thresholds')?.annotations?.idempotentHint).toBe(true);
      expect(byName.get('inspect_patterns')?.annotations?.openWorldHint).toBe(true);

      for (const tool of tools) {
        expect(tool.description?.length ?? 0).toBeGreaterThan(20);
        expect(tool.inputSchema).toBeDefined();
        expect(tool.outputSchema).toBeDefined();
      }

      const takeUrl = byName.get('take_snapshot')?.inputSchema;
      expect(JSON.stringify(takeUrl)).toContain(
        'Prefer configuring REDIS_URL in the MCP client environment',
      );
    });
  });

  it('runs all five tools end-to-end with bounded output', async () => {
    await withTempDir(async (directory) => {
      let generation = 0;
      const client = await open({
        snapshotsDir: directory,
        defaultRedisUrl: 'redis://127.0.0.1:6379',
        now: () => new Date(`2026-08-25T1${String(generation)}:00:00.000Z`),
        connect: async () => {
          const fake = generation === 0 ? healthyInstance() : leakyInstance();
          generation += 1;
          return { client: fake, close: async () => undefined };
        },
      });

      const inspected = await client.callTool({
        name: 'inspect_patterns',
        arguments: { maxPatterns: 1, maxExampleKeys: 1 },
      });
      expect(inspected.isError).not.toBe(true);
      const inspectBody = asRecord(inspected.structuredContent);
      expect(inspectBody['isEstimate']).toBe(true);
      expect(inspectBody['target']).toBe('redis://127.0.0.1:6379');
      expect(Array.isArray(inspectBody['patterns'])).toBe(true);
      expect((inspectBody['patterns'] as unknown[]).length).toBeLessThanOrEqual(1);
      const firstPattern = (inspectBody['patterns'] as Record<string, unknown>[])[0];
      expect((firstPattern?.['exampleKeys'] as unknown[] | undefined)?.length ?? 0).toBeLessThanOrEqual(
        1,
      );
      expect(textOf(inspected).length).toBeGreaterThan(0);

      const first = await client.callTool({
        name: 'take_snapshot',
        arguments: { maxPatterns: 1 },
      });
      expect(first.isError).not.toBe(true);
      const firstBody = asRecord(first.structuredContent);
      expect(firstBody['isEstimate']).toBe(true);
      expect(typeof firstBody['fileName']).toBe('string');
      expect(String(firstBody['fileName']).includes('/')).toBe(false);
      expect((firstBody['topPatterns'] as unknown[]).length).toBeLessThanOrEqual(1);

      const second = await client.callTool({ name: 'take_snapshot', arguments: {} });
      expect(second.isError).not.toBe(true);

      const listed = await client.callTool({ name: 'list_snapshots', arguments: { limit: 20 } });
      expect(listed.isError).not.toBe(true);
      const listBody = asRecord(listed.structuredContent);
      expect(listBody['totalCount']).toBe(2);
      expect(listBody['returnedCount']).toBe(2);
      expect(JSON.stringify(listBody)).not.toContain('exampleKeys');

      const compared = await client.callTool({
        name: 'compare_snapshots',
        arguments: { maxPatterns: 15, maxExampleKeys: 3 },
      });
      expect(compared.isError).not.toBe(true);
      const compareBody = asRecord(compared.structuredContent);
      expect(compareBody['snapshotCount']).toBe(2);
      expect(typeof compareBody['headline']).toBe('string');
      expect(typeof compareBody['estimateBasis']).toBe('string');
      expect(String(compareBody['estimateBasis']).toLowerCase()).toContain('estimate');
      expect(textOf(compared).length).toBeGreaterThan(0);

      const store = createFileSnapshotStore(directory);
      for (const snapshot of leakingSnapshots()) {
        await store.save(snapshot);
      }

      const failed = await client.callTool({
        name: 'check_thresholds',
        arguments: { ttlDropPoints: 20, growthPercent: 25 },
      });
      expect(failed.isError).not.toBe(true);
      expect(asRecord(failed.structuredContent)['outcome']).toBe('fail');

      const warned = await client.callTool({
        name: 'check_thresholds',
        arguments: { ttlDropPoints: 20, growthPercent: 25, warnOnly: true },
      });
      expect(asRecord(warned.structuredContent)['outcome']).toBe('warn');
    });
  });

  it('returns pass when compared snapshots stay within thresholds', async () => {
    await withTempDir(async (directory) => {
      const store = createFileSnapshotStore(directory);
      await store.save(
        snapshotFixture({
          snapshotId: 'baseline',
          capturedAt: '2026-08-25T10:00:00.000Z',
          patterns: [
            patternFixture({
              sampledKeyCount: 100,
              estimatedBytes: 10_000_000,
              keysWithTtl: 100,
              keysWithoutTtl: 0,
            }),
          ],
        }),
      );
      await store.save(
        snapshotFixture({
          snapshotId: 'current',
          capturedAt: '2026-08-25T11:00:00.000Z',
          patterns: [
            patternFixture({
              sampledKeyCount: 100,
              estimatedBytes: 10_100_000,
              keysWithTtl: 100,
              keysWithoutTtl: 0,
            }),
          ],
        }),
      );

      const client = await open({
        snapshotsDir: directory,
        defaultRedisUrl: null,
      });
      const passed = await client.callTool({
        name: 'check_thresholds',
        arguments: { growthPercent: 25, ttlDropPoints: 20 },
      });
      expect(passed.isError).not.toBe(true);
      expect(asRecord(passed.structuredContent)['outcome']).toBe('pass');

      const missing = await client.callTool({ name: 'check_thresholds', arguments: {} });
      expect(missing.isError).toBe(true);
      expect(textOf(missing)).toContain('at least one threshold');
    });
  });

  it('redacts Redis passwords from tool output and stderr', async () => {
    await withTempDir(async (directory) => {
      let stderr = '';
      const url = `redis://default:${PASSWORD}@127.0.0.1:6379`;
      const client = await open({
        snapshotsDir: directory,
        defaultRedisUrl: url,
        connect: fakeConnect(healthyInstance()),
        writeError: (text) => {
          stderr += text;
        },
      });

      const inspected = await client.callTool({ name: 'inspect_patterns', arguments: {} });
      expect(inspected.isError).not.toBe(true);
      const blob = `${textOf(inspected)}\n${JSON.stringify(inspected.structuredContent)}\n${stderr}`;
      expect(blob).not.toContain(PASSWORD);
      expect(asRecord(inspected.structuredContent)['target']).toContain('***');

      const overridden = await client.callTool({
        name: 'inspect_patterns',
        arguments: { url },
      });
      expect(
        `${textOf(overridden)}\n${JSON.stringify(overridden.structuredContent)}\n${stderr}`,
      ).not.toContain(PASSWORD);
    });
  });

  it('redacts passwords when the Redis connection fails', async () => {
    await withTempDir(async (directory) => {
      let stderr = '';
      const url = `redis://default:${PASSWORD}@127.0.0.1:1`;
      const client = await open({
        snapshotsDir: directory,
        defaultRedisUrl: url,
        writeError: (text) => {
          stderr += text;
        },
      });
      const failed = await client.callTool({
        name: 'take_snapshot',
        arguments: { timeoutMs: 300 },
      });
      expect(failed.isError).toBe(true);
      expect(`${textOf(failed)}\n${JSON.stringify(failed.structuredContent ?? {})}\n${stderr}`).not.toContain(
        PASSWORD,
      );
    });
  });

  it('rejects snapshot path traversal and writes nothing outside the base directory', async () => {
    await withTempDir(async (directory) => {
      const outside = await mkdtemp(join(tmpdir(), 'rd-mcp-escape-'));
      try {
        const client = await open({
          snapshotsDir: directory,
          defaultRedisUrl: 'redis://127.0.0.1:6379',
          connect: fakeConnect(healthyInstance()),
        });

        for (const snapshotsSubdir of ['../escape', '/tmp/escape']) {
          for (const name of [
            'take_snapshot',
            'list_snapshots',
            'compare_snapshots',
            'check_thresholds',
          ] as const) {
            const args =
              name === 'check_thresholds'
                ? { snapshotsSubdir, growthPercent: 25 }
                : { snapshotsSubdir };
            const result = await client.callTool({ name, arguments: args });
            expect(result.isError).toBe(true);
          }
        }

        expect(await readdir(outside)).toEqual([]);
        const baseEntries = await readdir(directory);
        expect(baseEntries.every((name) => !name.includes('escape'))).toBe(true);
      } finally {
        await rm(outside, { recursive: true, force: true });
      }
    });
  });

  it('rejects a snapshots subdirectory that escapes through a symlink', async () => {
    await withTempDir(async (directory) => {
      const outside = await mkdtemp(join(tmpdir(), 'rd-mcp-link-'));
      try {
        await writeFile(join(outside, 'marker.txt'), 'nope\n', 'utf8');
        await symlink(outside, join(directory, 'link'));
        const client = await open({
          snapshotsDir: directory,
          defaultRedisUrl: null,
        });
        const result = await client.callTool({
          name: 'list_snapshots',
          arguments: { snapshotsSubdir: 'link' },
        });
        expect(result.isError).toBe(true);
      } finally {
        await rm(outside, { recursive: true, force: true });
      }
    });
  });
});

describe('MCP Redis reply deadline', () => {
  it('fails take_snapshot and inspect_patterns when Redis never replies', async () => {
    await withTempDir(async (directory) => {
      const server = await silentRedis();
      const pair = await connectPair({
        snapshotsDir: directory,
        defaultRedisUrl: server.url,
      });
      try {
        const started = Date.now();
        const snapshot = await pair.client.callTool({
          name: 'take_snapshot',
          arguments: { timeoutMs: 300 },
        });
        const inspect = await pair.client.callTool({
          name: 'inspect_patterns',
          arguments: { timeoutMs: 300 },
        });
        expect(Date.now() - started).toBeLessThan(3_000);
        expect(snapshot.isError).toBe(true);
        expect(inspect.isError).toBe(true);
        await expectClosed(server);
      } finally {
        await pair.close();
        await server.close();
      }
    });
  });
});

describe('built MCP stdio smoke', () => {
  const bin = fileURLToPath(new URL('../dist/bin.js', import.meta.url));

  it.skipIf(!existsSync(bin))(
    'writes a JSON-RPC initialize response as the first stdout line',
    async () => {
      const child: ChildProcess = spawn(process.execPath, [bin, 'mcp', '--snapshots', tmpdir()], {
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      let stdout = '';
      child.stdout?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string) => {
        stdout += chunk;
      });

      const initialize = {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'smoke', version: '0.0.1' },
        },
      };

      try {
        child.stdin?.write(`${JSON.stringify(initialize)}\n`);
        const line = await firstStdoutLine(() => stdout, 3_000);
        const parsed: unknown = JSON.parse(line);
        expect(parsed).toMatchObject({ jsonrpc: '2.0', id: 1 });
        expect(line.startsWith('{')).toBe(true);
      } finally {
        child.kill('SIGTERM');
      }
    },
    8_000,
  );
});

interface LoopbackRedis {
  readonly url: string;
  socketsClosed(): boolean;
  close(): Promise<void>;
}

function silentRedis(): Promise<LoopbackRedis> {
  const sockets: Socket[] = [];
  let accepted = 0;
  let closed = 0;
  const server: Server = createServer((socket) => {
    accepted += 1;
    sockets.push(socket);
    socket.on('error', () => undefined);
    socket.on('close', () => {
      closed += 1;
    });
    // Match redis-reply-timeout.test.ts: a data listener puts the socket in flowing mode
    // so a client destroy is observed as close on this side.
    socket.on('data', () => undefined);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('expected the loopback server to bind a TCP port'));
        return;
      }
      resolve({
        url: `redis://127.0.0.1:${String(address.port)}`,
        socketsClosed: () => accepted > 0 && closed === accepted,
        close: () =>
          new Promise<void>((done, fail) => {
            for (const socket of sockets) {
              socket.destroy();
            }
            server.close((error) => {
              if (error !== undefined) {
                fail(error);
                return;
              }
              done();
            });
          }),
      });
    });
  });
}

async function expectClosed(server: LoopbackRedis): Promise<void> {
  const started = Date.now();
  while (!server.socketsClosed()) {
    if (Date.now() - started > 1_000) {
      throw new Error('the client socket was still open after the reply deadline');
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 10);
    });
  }
}

async function firstStdoutLine(read: () => string, boundMs: number): Promise<string> {
  const started = Date.now();
  for (;;) {
    const text = read();
    const newline = text.indexOf('\n');
    if (newline >= 0) {
      return text.slice(0, newline);
    }
    if (Date.now() - started > boundMs) {
      throw new Error(`no stdout line after ${String(boundMs)} ms: ${JSON.stringify(text)}`);
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 20);
    });
  }
}
