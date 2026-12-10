import type {
  RedisDeploymentMode,
  RedisInstanceIdentity,
  RedisRole,
} from '@redis-detective/core-types';

import type { RedisInfoFields } from './parse-redis-info.js';
import { readNumericField, readStringField } from './parse-redis-info.js';

function readDeploymentMode(raw: string | null): RedisDeploymentMode | null {
  switch (raw) {
    case 'standalone':
      return 'standalone';
    case 'cluster':
      return 'cluster';
    case 'sentinel':
      return 'sentinel';
    case null:
      return null;
    default:
      return 'unknown';
  }
}

function readMode(fields: RedisInfoFields): RedisDeploymentMode {
  const fromRedisMode = readDeploymentMode(readStringField(fields, 'redis_mode'));
  if (fromRedisMode !== null) {
    return fromRedisMode;
  }
  return readDeploymentMode(readStringField(fields, 'server_mode')) ?? 'unknown';
}

function readServerName(fields: RedisInfoFields): 'valkey' | undefined {
  return readStringField(fields, 'server_name') === 'valkey' ? 'valkey' : undefined;
}

function readProductVersion(fields: RedisInfoFields, serverName: 'valkey' | undefined): string {
  if (serverName === 'valkey') {
    const valkeyVersion = readStringField(fields, 'valkey_version');
    if (valkeyVersion !== null) {
      return valkeyVersion;
    }
  }
  return readStringField(fields, 'redis_version') ?? 'unknown';
}

function readRole(fields: RedisInfoFields): RedisRole {
  switch (readStringField(fields, 'role')) {
    case 'master':
      return 'master';
    case 'slave':
    case 'replica':
      return 'replica';
    default:
      return 'unknown';
  }
}

/**
 * Reads instance identity from `INFO`.
 *
 * Unknown values are represented as `'unknown'` or `null` rather than guessed at. Managed Redis
 * providers redact parts of `INFO`, and a snapshot that admits it does not know the role is far
 * more useful than one that quietly claims `master`.
 */
export function readInstanceIdentity(fields: RedisInfoFields): RedisInstanceIdentity {
  const maxmemoryBytes = readNumericField(fields, 'maxmemory');
  const serverName = readServerName(fields);
  const identity: RedisInstanceIdentity = {
    redisVersion: readProductVersion(fields, serverName),
    mode: readMode(fields),
    role: readRole(fields),
    // Redis reports `maxmemory:0` when no ceiling is configured, which is not a real limit.
    maxmemoryBytes: maxmemoryBytes === null || maxmemoryBytes <= 0 ? null : maxmemoryBytes,
    maxmemoryPolicy: readStringField(fields, 'maxmemory_policy') ?? 'unknown',
    uptimeSeconds: readNumericField(fields, 'uptime_in_seconds') ?? 0,
  };

  if (serverName === undefined) {
    return identity;
  }

  return { ...identity, serverName };
}
