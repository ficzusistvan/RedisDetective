import { describe, expect, it } from 'vitest';

import { EXIT_CODES } from '@redis-detective/cli';

import { redisFailureHint } from '../src/redis-error-hints.js';

const SECRET = 'sup3rs3cret';
const URL_WITH_PASSWORD = `redis://:${SECRET}@127.0.0.1:6379`;

describe('redisFailureHint', () => {
  it('hints NOAUTH without echoing a password', () => {
    const hint = redisFailureHint('NOAUTH Authentication required.', URL_WITH_PASSWORD);

    expect(hint?.exitCode).toBe(EXIT_CODES.connectionError);
    expect(hint?.hint).toContain('redis://:PASSWORD@host:6379');
    expect(hint?.hint).toContain('REDIS_URL');
    expect(hint?.hint).not.toContain(SECRET);
  });

  it('hints WRONGPASS', () => {
    const hint = redisFailureHint('WRONGPASS invalid username-password pair', URL_WITH_PASSWORD);

    expect(hint?.exitCode).toBe(EXIT_CODES.connectionError);
    expect(hint?.hint).toContain('redis://user:password@host:port');
    expect(hint?.hint).not.toContain(SECRET);
  });

  it('hints ECONNREFUSED with host and port only', () => {
    const hint = redisFailureHint('connect ECONNREFUSED 127.0.0.1:6379', URL_WITH_PASSWORD);

    expect(hint?.exitCode).toBe(EXIT_CODES.connectionError);
    expect(hint?.hint).toContain('Nothing is listening at 127.0.0.1:6379');
    expect(hint?.hint).not.toContain(SECRET);
  });

  it('hints a TLS failure for rediss timeout and ECONNRESET', () => {
    const url = 'rediss://127.0.0.1:6380';
    const timeout = redisFailureHint('Connection timeout', url);
    const reset = redisFailureHint('ECONNRESET', url);

    expect(timeout?.hint).toContain('TLS connection failed');
    expect(reset?.hint).toContain('certificate');
    expect(timeout?.exitCode).toBe(EXIT_CODES.connectionError);
  });

  it('hints a plain timeout to try rediss://', () => {
    const hint = redisFailureHint('ETIMEDOUT', 'redis://127.0.0.1:6379');

    expect(hint?.exitCode).toBe(EXIT_CODES.connectionError);
    expect(hint?.hint).toContain('use rediss://');
  });

  it('maps NOPERM, including select, to exit 3 and lists the commands', () => {
    const hint = redisFailureHint(
      "NOPERM this user has no permissions to run the 'select' command",
      'redis://127.0.0.1:6379',
    );

    expect(hint?.exitCode).toBe(EXIT_CODES.connectionError);
    expect(hint?.hint).toContain('INFO, DBSIZE, SCAN, TYPE, PTTL, MEMORY USAGE, SELECT');
    expect(hint?.hint).toContain('HELLO');
    expect(hint?.hint).toContain('CLIENT SETINFO');
    expect(hint?.hint).toContain('+memory|usage');
    expect(hint?.hint).toContain('+client|setinfo');
  });

  it('maps a database index error to exit 2', () => {
    const hint = redisFailureHint('ERR DB index is out of range', 'redis://127.0.0.1:6379');

    expect(hint?.exitCode).toBe(EXIT_CODES.usageError);
    expect(hint?.hint).toContain('does not exist on this server');
  });

  it('leaves unrelated errors unmapped', () => {
    expect(redisFailureHint('INFO is disabled on this instance', 'redis://127.0.0.1:6379')).toBe(
      null,
    );
  });
});
