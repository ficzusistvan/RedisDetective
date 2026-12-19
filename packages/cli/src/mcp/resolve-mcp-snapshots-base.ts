import { resolve } from 'node:path';

import { MCP_DEFAULT_SNAPSHOTS_DIR_NAME } from './mcp-limits.js';

export interface ResolveMcpSnapshotsBaseRequest {
  readonly snapshotDirectory: string | null;
  readonly cwd: string;
}

/**
 * Base directory the MCP server is allowed to read and write snapshot files in.
 *
 * `--snapshots` wins, then `REDIS_DETECTIVE_SNAPSHOTS_DIR` (already folded into
 * `snapshotDirectory` by the parser), then `./redis-detective-snapshots` under `cwd`.
 */
export function resolveMcpSnapshotsBase(request: ResolveMcpSnapshotsBaseRequest): string {
  const chosen = request.snapshotDirectory ?? MCP_DEFAULT_SNAPSHOTS_DIR_NAME;
  return resolve(request.cwd, chosen);
}
