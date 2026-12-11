import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import type { Server, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  EXIT_CODES,
  RedisConnectionError,
  createRedisClient,
  main,
  resolveReplyTimeoutMs,
  runLibraryDiagnosis,
  runLibraryHealthCheck,
  saveLibrarySnapshot,
} from '@redis-detective/cli';
import type { ConnectToRedis, MainContext } from '@redis-detective/cli';
import { SAMPLER_DEFAULTS, SAMPLER_HARD_LIMITS } from '@redis-detective/sampler';
import type { RedisCommandClient } from '@redis-detective/sampler';
import { FakeRedisCommandClient, fakeKeys } from '@redis-detective/sampler/testing';

const PASSWORD = 'sup3rs3cret';
const REPLY_TIMEOUT_MS = 500;
const BOUND_MS = 3_000;

interface CapturedRun {
  readonly exitCode: number;
  readonly out: string;
  readonly err: string;
}

interface LoopbackRedis {
  readonly url: string;
  /** True once every accepted client socket has closed. */
  socketsClosed(): boolean;
  close(): Promise<void>;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Fails the test if `work` is still pending, then the caller closes the server so a regression
 * that really does hang cannot pin the suite on an open socket.
 */
async function withinBound<T>(work: Promise<T>, boundMs = BOUND_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`still waiting after ${String(boundMs)} ms`));
    }, boundMs);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

function listenLoopback(onData: (socket: Socket, chunk: Buffer) => void): Promise<LoopbackRedis> {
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
    socket.on('data', (chunk: Buffer) => {
      onData(socket, chunk);
    });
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

/** Accepts the TCP connection and never writes a byte. */
function silentRedis(): Promise<LoopbackRedis> {
  return listenLoopback(() => undefined);
}

/**
 * Completes node-redis 6.2.1's handshake, then ignores later commands.
 *
 * The driver pipelines HELLO 3, two CLIENT SETINFO commands, and CLIENT MAINT_NOTIFICATIONS.
 * HELLO gets an empty map (what a frozen server that only answers the handshake would send).
 * SETINFO gets +OK. MAINT_NOTIFICATIONS gets an error, which the driver ignores unless that
 * feature was explicitly enabled. Anything after that, including INFO, is left unanswered.
 */
function handshakeThenSilence(): Promise<LoopbackRedis> {
  const buffered = new WeakMap<Socket, string>();
  const sent = new WeakSet<Socket>();
  return listenLoopback((socket, chunk) => {
    if (sent.has(socket)) {
      return;
    }
    const text = (buffered.get(socket) ?? '') + chunk.toString('latin1');
    buffered.set(socket, text);
    if (!text.includes('HELLO') || !text.includes('MAINT_NOTIFICATIONS')) {
      return;
    }
    sent.add(socket);
    socket.write('%0\r\n+OK\r\n+OK\r\n-ERR unknown command\r\n');
  });
}

async function withServer<T>(
  open: () => Promise<LoopbackRedis>,
  run: (server: LoopbackRedis) => Promise<T>,
  boundMs = BOUND_MS,
): Promise<T> {
  const server = await open();
  const pending = run(server);
  try {
    return await withinBound(pending, boundMs);
  } finally {
    await server.close();
    await pending.catch(() => undefined);
  }
}

async function runMain(
  argv: readonly string[],
  options: { readonly connect?: ConnectToRedis; readonly stopSignal?: AbortSignal } = {},
): Promise<CapturedRun> {
  let out = '';
  let err = '';
  const context: MainContext = {
    argv,
    env: {},
    streams: {
      writeOut: (text) => {
        out += text;
      },
      writeError: (text) => {
        err += text;
      },
    },
    now: () => new Date('2026-08-25T11:00:00.000Z'),
    ...(options.connect === undefined ? {} : { connect: options.connect }),
    ...(options.stopSignal === undefined ? {} : { stopSignal: options.stopSignal }),
  };
  const exitCode = await main(context);
  return { exitCode, out, err };
}

function replyMessage(timeoutMs: number): string {
  return `did not reply within ${String(timeoutMs)} ms (--timeout)`;
}

async function expectClosed(server: LoopbackRedis): Promise<void> {
  const started = Date.now();
  while (!server.socketsClosed()) {
    if (Date.now() - started > 1_000) {
      throw new Error('the client socket was still open after the reply deadline');
    }
    await delay(10);
  }
}

describe('Redis reply deadline', () => {
  it('uses the sampler resolution for the reply budget', () => {
    expect(resolveReplyTimeoutMs(null)).toBe(SAMPLER_DEFAULTS.maxDurationMs);
    expect(resolveReplyTimeoutMs(REPLY_TIMEOUT_MS)).toBe(REPLY_TIMEOUT_MS);
    expect(resolveReplyTimeoutMs(90_000)).toBe(SAMPLER_HARD_LIMITS.maxDurationMs);
    expect(resolveReplyTimeoutMs(50)).toBe(100);
  });

  it('mentions a silent Redis in the timeout help', async () => {
    const help = await runMain(['--help']);
    const helpAll = await runMain(['--help-all']);
    expect(help.out).toContain('A Redis that stops replying ends the run after this timeout.');
    expect(helpAll.out).toContain('A Redis that stops replying ends the run after this timeout.');
  });

  it('rejects when a loopback server accepts and never replies', async () => {
    await withServer(silentRedis, async (server) => {
      const url = `redis://:${PASSWORD}@${server.url.slice('redis://'.length)}`;
      const started = Date.now();
      const error = await createRedisClient(url, 5_000, REPLY_TIMEOUT_MS).then(
        () => {
          throw new Error('expected the client to reject');
        },
        (caught: unknown) => caught,
      );
      expect(Date.now() - started).toBeLessThan(BOUND_MS);
      expect(error).toBeInstanceOf(RedisConnectionError);
      expect(error).toBeInstanceOf(Error);
      if (!(error instanceof Error)) {
        throw new Error('expected an Error');
      }
      expect(error.message).toContain(replyMessage(REPLY_TIMEOUT_MS));
      expect(error.message).toContain('127.0.0.1');
      expect(error.message).not.toContain(PASSWORD);
      expect(error.message).toContain('***');
      await expectClosed(server);
    });
  });

  it('rejects when the handshake succeeds and the next command is ignored', async () => {
    await withServer(handshakeThenSilence, async (server) => {
      const started = Date.now();
      const connection = await createRedisClient(server.url, 5_000, REPLY_TIMEOUT_MS);
      try {
        const error = await connection.client.info().then(
          () => {
            throw new Error('expected INFO to reject');
          },
          (caught: unknown) => caught,
        );
        expect(Date.now() - started).toBeLessThan(BOUND_MS);
        expect(error).toBeInstanceOf(Error);
        if (!(error instanceof Error)) {
          throw new Error('expected an Error');
        }
        expect(error.message).toContain(replyMessage(REPLY_TIMEOUT_MS));
        await expectClosed(server);
      } finally {
        await connection.close();
      }
    });
  });

  it('starts a fresh reply budget on the next command after the connection has been idle', async () => {
    await withServer(handshakeThenSilence, async (server) => {
      const connection = await createRedisClient(server.url, 5_000, 400);
      try {
        await delay(600);
        const started = Date.now();
        await expect(connection.client.info()).rejects.toThrow(replyMessage(400));
        const elapsed = Date.now() - started;
        expect(elapsed).toBeGreaterThanOrEqual(300);
        expect(elapsed).toBeLessThan(BOUND_MS);
        await expectClosed(server);
      } finally {
        await connection.close();
      }
    });
  });

  it('exits 3 from the health check when Redis never replies, without printing the password', async () => {
    await withServer(silentRedis, async (server) => {
      const url = `redis://:${PASSWORD}@${server.url.slice('redis://'.length)}`;
      const result = await runMain(['--url', url, '--timeout', String(REPLY_TIMEOUT_MS)]);
      expect(result.exitCode).toBe(EXIT_CODES.connectionError);
      expect(result.err).toContain(replyMessage(REPLY_TIMEOUT_MS));
      expect(result.err).toContain('It may be frozen or overloaded.');
      expect(result.err).not.toContain(PASSWORD);
      expect(result.err).not.toContain('rediss://');
      expect(result.out).toBe('');
      await expectClosed(server);
    });
  });

  it('exits 3 when Redis answers the handshake and then stops replying', async () => {
    await withServer(handshakeThenSilence, async (server) => {
      const result = await runMain(['--url', server.url, '--timeout', String(REPLY_TIMEOUT_MS)]);
      expect(result.exitCode).toBe(EXIT_CODES.connectionError);
      expect(result.err).toContain(replyMessage(REPLY_TIMEOUT_MS));
      await expectClosed(server);
    });
  });

  it('stops watch when a reused connection stops replying', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'rd-reply-watch-'));
    const stopping = new AbortController();
    try {
      await withServer(handshakeThenSilence, async (server) => {
        const result = await runMain(
          [
            'watch',
            '--url',
            server.url,
            '--snapshots',
            directory,
            '--timeout',
            String(REPLY_TIMEOUT_MS),
            '--interval',
            '1h',
          ],
          { stopSignal: stopping.signal },
        );
        expect(result.exitCode).toBe(EXIT_CODES.connectionError);
        expect(result.err).toContain(replyMessage(REPLY_TIMEOUT_MS));
        await expectClosed(server);
      });
    } finally {
      stopping.abort();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('still returns a partial snapshot when a fake Redis answers slowly', async () => {
    const inner = new FakeRedisCommandClient({
      databases: { 0: fakeKeys('session:', 2_000) },
    });
    const delayMs = 60;
    const timeoutMs = 200;
    const wait = async <T>(value: Promise<T>): Promise<T> => {
      await delay(delayMs);
      return value;
    };
    const client: RedisCommandClient = {
      info: (section) => wait(section === undefined ? inner.info() : inner.info(section)),
      select: (db) => wait(inner.select(db)),
      dbSize: () => wait(inner.dbSize()),
      scan: (request) => wait(inner.scan(request)),
      type: (key) => wait(inner.type(key)),
      pttl: (key) => wait(inner.pttl(key)),
      memoryUsage: (key, request) => wait(inner.memoryUsage(key, request)),
      probeKeys: (keys, request) => wait(inner.probeKeys(keys, request)),
    };
    const connect: ConnectToRedis = () =>
      Promise.resolve({ client, close: () => Promise.resolve() });

    const result = await runMain(
      ['--url', 'redis://127.0.0.1:6379', '--timeout', String(timeoutMs)],
      { connect },
    );

    expect(result.exitCode).toBe(EXIT_CODES.ok);
    expect(result.err).toBe('');
    expect(result.out).toContain(`before the ${String(timeoutMs)} ms deadline`);
  });

  it('rejects the library health check, diagnosis, and snapshot save', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'rd-reply-lib-'));
    try {
      await withServer(silentRedis, async (server) => {
        const url = `redis://:${PASSWORD}@${server.url.slice('redis://'.length)}`;
        const rejected = await Promise.all(
          [
            runLibraryHealthCheck({ url, timeoutMs: REPLY_TIMEOUT_MS }),
            runLibraryDiagnosis({ directory, url, timeoutMs: REPLY_TIMEOUT_MS }),
            saveLibrarySnapshot({ directory, url, timeoutMs: REPLY_TIMEOUT_MS }),
          ].map(async (pending) => {
            try {
              await pending;
            } catch (error) {
              return error;
            }
            return new Error('expected the library call to reject');
          }),
        );
        for (const error of rejected) {
          expect(error).toBeInstanceOf(RedisConnectionError);
          if (!(error instanceof Error)) {
            throw new Error('expected an Error');
          }
          expect(error.message).toContain(replyMessage(REPLY_TIMEOUT_MS));
          expect(error.message).toContain('***');
          expect(error.message).not.toContain(PASSWORD);
        }
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe('built CLI process', () => {
  const bin = fileURLToPath(new URL('../dist/bin.js', import.meta.url));

  it.skipIf(!existsSync(bin))(
    'exits when Redis accepts and never replies',
    async () => {
      await withServer(
        silentRedis,
        async (server) => {
          const url = `redis://:${PASSWORD}@${server.url.slice('redis://'.length)}`;
          const env = { ...process.env };
          delete env['REDIS_URL'];
          delete env['REDIS_PASSWORD'];
          const child: ChildProcess = spawn(
            process.execPath,
            [bin, '--url', url, '--timeout', String(REPLY_TIMEOUT_MS)],
            { env, stdio: ['ignore', 'pipe', 'pipe'] },
          );
          let stderr = '';
          child.stderr?.setEncoding('utf8');
          child.stderr?.on('data', (chunk: string) => {
            stderr += chunk;
          });
          const exitCode = await new Promise<number | null>((resolve, reject) => {
            const timer = setTimeout(() => {
              child.kill('SIGKILL');
              reject(new Error('built CLI did not exit'));
            }, 6_000);
            child.once('exit', (code) => {
              clearTimeout(timer);
              resolve(code);
            });
            child.once('error', (error) => {
              clearTimeout(timer);
              reject(error);
            });
          });
          expect(exitCode).toBe(EXIT_CODES.connectionError);
          expect(stderr).toContain(replyMessage(REPLY_TIMEOUT_MS));
          expect(stderr).not.toContain(PASSWORD);
          await expectClosed(server);
        },
        8_000,
      );
    },
    10_000,
  );
});
