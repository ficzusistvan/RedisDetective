import type { RedisInstanceIdentity } from '@redis-detective/core';

/**
 * Column label for the instance line.
 *
 * Redis stays `Redis`. Valkey is named only when the snapshot recorded `serverName: valkey`.
 */
export function instanceProductLabel(
  instance: Pick<RedisInstanceIdentity, 'serverName'>,
): 'Redis' | 'Valkey' {
  return instance.serverName === 'valkey' ? 'Valkey' : 'Redis';
}
