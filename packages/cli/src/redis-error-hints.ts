import type { ExitCode } from './exit-codes.js';
import { EXIT_CODES } from './exit-codes.js';

/**
 * Commands a run issues, plus the two the driver sends while connecting.
 * `CONFIG GET` is intentionally absent: it is not part of the read-only set.
 */
export const REQUIRED_REDIS_COMMANDS =
  'INFO, DBSIZE, SCAN, TYPE, PTTL, MEMORY USAGE, SELECT (plus HELLO and CLIENT SETINFO used by the driver)';

export const WORKING_ACL_LINE =
  'ACL SETUSER detective on >PASSWORD ~* +info +dbsize +scan +type +pttl +memory|usage +select +hello +client|setinfo';

export interface RedisFailureHint {
  readonly hint: string;
  readonly exitCode: ExitCode;
}

/**
 * A short hint to print after the existing error line.
 *
 * Returns null when the message is not one of the mapped cases. Never includes a password.
 */
export function redisFailureHint(
  message: string,
  redisUrl: string | null,
): RedisFailureHint | null {
  const text = message.trim();

  if (startsWithCode(text, 'NOAUTH')) {
    return {
      exitCode: EXIT_CODES.connectionError,
      hint: 'The server requires a password. Put it in the URL: redis://:PASSWORD@host:6379 (or redis://user:PASSWORD@host:6379), or set REDIS_URL.',
    };
  }

  if (startsWithCode(text, 'WRONGPASS')) {
    return {
      exitCode: EXIT_CODES.connectionError,
      hint: 'Wrong username or password. Check the URL; for ACL users the form is redis://user:password@host:port.',
    };
  }

  if (hasCode(text, 'NOPERM')) {
    return {
      exitCode: EXIT_CODES.connectionError,
      hint: `Redis Detective needs ${REQUIRED_REDIS_COMMANDS}.\n${WORKING_ACL_LINE}`,
    };
  }

  if (/DB index is out of range/i.test(text)) {
    return {
      exitCode: EXIT_CODES.usageError,
      hint: 'That database index does not exist on this server.',
    };
  }

  const scheme = urlScheme(redisUrl);
  const refused = hasCode(text, 'ECONNREFUSED');
  const reset = hasCode(text, 'ECONNRESET');
  const timedOut = hasCode(text, 'ETIMEDOUT') || /timed out|timeout/i.test(text);

  if (refused) {
    return {
      exitCode: EXIT_CODES.connectionError,
      hint: `Nothing is listening at ${hostPort(redisUrl)}. Check the host, port, and that Redis is running.`,
    };
  }

  if ((reset || timedOut) && scheme === 'rediss') {
    return {
      exitCode: EXIT_CODES.connectionError,
      hint: 'TLS connection failed. Check that the server uses TLS on this port, and the certificate (see --help for TLS options)',
    };
  }

  if (timedOut && scheme === 'redis') {
    return {
      exitCode: EXIT_CODES.connectionError,
      hint: 'Connection timed out. If this server requires TLS, use rediss://.',
    };
  }

  return null;
}

function startsWithCode(message: string, code: string): boolean {
  return new RegExp(`(?:^|\\bError:\\s*)${code}\\b`).test(message);
}

function hasCode(message: string, code: string): boolean {
  return new RegExp(`\\b${code}\\b`).test(message);
}

function urlScheme(redisUrl: string | null): 'redis' | 'rediss' | null {
  if (redisUrl === null) {
    return null;
  }
  if (redisUrl.toLowerCase().startsWith('rediss://')) {
    return 'rediss';
  }
  if (redisUrl.toLowerCase().startsWith('redis://')) {
    return 'redis';
  }
  return null;
}

/** Host and port only. Username and password are never copied into a hint. */
function hostPort(redisUrl: string | null): string {
  if (redisUrl === null) {
    return 'host:port';
  }
  try {
    const parsed = new URL(redisUrl);
    const port = parsed.port === '' ? '6379' : parsed.port;
    return `${parsed.hostname}:${port}`;
  } catch {
    return 'host:port';
  }
}
