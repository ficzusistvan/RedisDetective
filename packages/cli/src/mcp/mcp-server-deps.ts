import type { LibraryEngineDeps } from '../library-engine-deps.js';

/**
 * Injected collaborators for the MCP server. No `process` globals: tests pass a fake
 * Redis connect, a temp snapshots directory, and a captured stderr writer.
 */
export interface McpServerDeps {
  readonly snapshotsDir: string;
  readonly defaultRedisUrl: string | null;
  readonly connect?: LibraryEngineDeps['connect'];
  readonly now?: () => Date;
  readonly writeError?: (text: string) => void;
}
