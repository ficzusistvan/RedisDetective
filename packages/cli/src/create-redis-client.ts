import { createClient } from 'redis';

import type {
  KeyProbeRequest,
  KeyProbeResult,
  MemoryUsageRequest,
  RedisCommandClient,
  ScanRequest,
  ScanResponse,
} from '@redis-detective/sampler';

import { RedisConnectionError, RedisReplyTimeoutError } from './redis-connection-error.js';
import { redactRedisUrl } from './redact-redis-url.js';
import { resolveReplyTimeoutMs } from './resolve-reply-timeout.js';

export { RedisConnectionError, RedisReplyTimeoutError } from './redis-connection-error.js';

export interface RedisConnection {
  readonly client: RedisCommandClient;
  close(): Promise<void>;
}

type NodeRedisClient = ReturnType<typeof createClient>;

/**
 * `PTTL` answers -1 for a key with no expiry and -2 for a key that no longer exists.
 * Both become `null`, because the sampler only needs "has an expiry or not" and a raw negative
 * number would be read as a TTL by anything downstream.
 */
function normalizePttl(reply: number): number | null {
  return reply < 0 ? null : reply;
}

/**
 * Builds a message for a driver error.
 *
 * Socket errors from node-redis routinely arrive with an empty `message` and only a `code`, which
 * would otherwise print as `Could not connect to redis://host:6379: ` and tell the user nothing.
 */
function describeConnectionFailure(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    if (error.message !== '') {
      return error.message;
    }
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code !== '') {
      return `${code} (no further detail from the driver)`;
    }
  }
  return fallback;
}

/** Tearing down a read-only session must never be the thing that fails a run. */
function destroyQuietly(raw: NodeRedisClient): void {
  try {
    raw.destroy();
  } catch {
    // Already closed, or never opened.
  }
}

function redisReplyTimeoutMessage(redisUrl: string, timeoutMs: number): string {
  const target = redactRedisUrl(redisUrl);
  return `Redis at ${target} did not reply within ${String(timeoutMs)} ms (--timeout). It may be frozen or overloaded.`;
}

/**
 * Adapts node-redis to `RedisCommandClient`, exposing only the permitted read commands.
 *
 * The adapter lives here rather than in `packages/sampler` so that package stays free of driver
 * dependencies and every sampler test runs against a fake. This is also the single place a driver
 * is chosen, which keeps the read-only promise auditable: the object returned below has no method
 * that can write, and no generic passthrough that would let a caller route around the sampler's
 * bounds.
 *
 * `connectTimeoutMs` is only the TCP connect budget (5s from the CLI). node-redis removes it as
 * soon as the socket connects, before HELLO, and it never applies to a later command. `replyTimeoutMs`
 * is the sampler's resolved `--timeout` (`maxDurationMs`). Each connect and each command waits at
 * most that long for a reply, then the socket is destroyed so an open handle cannot keep the
 * process alive. The timer starts when the operation is issued, not when the socket was opened:
 * `watch` reuses one connection across ticks, and a slow Redis that does answer is still finished
 * by the sampler between SCAN passes (a partial snapshot), not aborted here.
 */
export async function createRedisClient(
  redisUrl: string,
  connectTimeoutMs: number,
  replyTimeoutMs?: number,
): Promise<RedisConnection> {
  const deadlineMs = resolveReplyTimeoutMs(replyTimeoutMs ?? null);
  let raw: NodeRedisClient;
  try {
    raw = createClient({
      url: redisUrl,
      socket: {
        connectTimeout: connectTimeoutMs,
        // A diagnostic run is a single shot. Reconnect loops would keep hammering an instance
        // that is already unhealthy, which is the last thing it needs.
        reconnectStrategy: false,
      },
    });
  } catch (error) {
    throw new RedisConnectionError(describeConnectionFailure(error, 'invalid Redis URL'), {
      cause: error,
    });
  }

  // node-redis emits 'error' on the client; without a listener Node treats it as unhandled and
  // tears the process down before we can report anything useful.
  raw.on('error', () => undefined);

  let aborted: RedisReplyTimeoutError | null = null;
  const abort = (): RedisReplyTimeoutError => {
    if (aborted === null) {
      aborted = new RedisReplyTimeoutError(redisReplyTimeoutMessage(redisUrl, deadlineMs));
      destroyQuietly(raw);
    }
    return aborted;
  };

  /**
   * Settles both sides so a long `watch` does not accumulate a pending timeout promise per command.
   * Destroying the socket is what makes a command that will never reply reject, and what lets the
   * process exit after `bin.ts` sets `exitCode` instead of calling `process.exit`.
   */
  function withReplyDeadline<T>(start: () => Promise<T>): Promise<T> {
    if (aborted !== null) {
      return Promise.reject(aborted);
    }
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(abort());
      }, deadlineMs);
      Promise.resolve()
        .then(start)
        .then(
          (value) => {
            clearTimeout(timer);
            if (aborted !== null) {
              reject(aborted);
              return;
            }
            resolve(value);
          },
          (error: unknown) => {
            clearTimeout(timer);
            reject(aborted ?? error);
          },
        );
    });
  }

  try {
    await withReplyDeadline(() => raw.connect());
  } catch (error) {
    destroyQuietly(raw);
    if (error instanceof RedisReplyTimeoutError) {
      throw error;
    }
    throw new RedisConnectionError(
      describeConnectionFailure(error, 'the connection attempt failed with no reported reason'),
      { cause: error },
    );
  }

  const client: RedisCommandClient = {
    info: (section?: string): Promise<string> =>
      withReplyDeadline(() => (section === undefined ? raw.info() : raw.info(section))),

    select: (db: number): Promise<void> => withReplyDeadline(() => raw.select(db)),

    dbSize: (): Promise<number> => withReplyDeadline(() => raw.dbSize()),

    scan: (request: ScanRequest): Promise<ScanResponse> =>
      withReplyDeadline(async () => {
        const reply = await raw.scan(request.cursor, { COUNT: request.count });
        return { cursor: String(reply.cursor), keys: reply.keys };
      }),

    type: (key: string): Promise<string> => withReplyDeadline(() => raw.type(key)),

    pttl: (key: string): Promise<number | null> =>
      withReplyDeadline(async () => normalizePttl(await raw.pTTL(key))),

    memoryUsage: (key: string, request: MemoryUsageRequest): Promise<number | null> =>
      withReplyDeadline(() => raw.memoryUsage(key, { SAMPLES: request.samples })),

    // Issued together before the first await so node-redis pipelines them on this connection.
    // MEMORY USAGE failures are caught per key; a blocked command must not drop TYPE and PTTL.
    // The reply deadline wraps the whole batch: that is the one round trip the sampler may overrun.
    probeKeys: (
      keys: readonly string[],
      request: KeyProbeRequest,
    ): Promise<readonly KeyProbeResult[]> =>
      withReplyDeadline(async () => {
        const queued = keys.map((key) => {
          const typePromise = raw.type(key);
          const pttlPromise = raw.pTTL(key);
          const memoryPromise = request.includeMemory
            ? raw.memoryUsage(key, { SAMPLES: request.samples }).then(
                (bytes) => ({ failed: false, bytes }),
                () => ({ failed: true, bytes: null as number | null }),
              )
            : Promise.resolve({ failed: false, bytes: null as number | null });
          return { typePromise, pttlPromise, memoryPromise };
        });

        const results: KeyProbeResult[] = [];
        for (const item of queued) {
          const [type, pttl, memory] = await Promise.all([
            item.typePromise,
            item.pttlPromise,
            item.memoryPromise,
          ]);
          results.push({
            type,
            ttlMs: normalizePttl(pttl),
            serializedBytes: memory.failed ? null : memory.bytes,
            memoryFailed: memory.failed,
          });
        }
        return results;
      }),
  };

  return {
    client,
    // `destroy` rather than `quit`: there is nothing to drain in a read-only session, and a
    // half-open socket should never keep the CLI alive.
    close: (): Promise<void> => {
      destroyQuietly(raw);
      return Promise.resolve();
    },
  };
}
