import { loadLibrarySnapshots } from '../load-library-snapshots.js';
import { clampSnapshotLimit, formatListSnapshotsResult } from './format-mcp-results.js';
import type { McpServerDeps } from './mcp-server-deps.js';
import type { ListSnapshotsInput, ListSnapshotsOutput } from './mcp-schemas.js';
import { mcpToolSuccess } from './mcp-tool-result.js';
import type { McpToolFailure, McpToolSuccess } from './mcp-tool-result.js';
import { resolveSnapshotsDir } from './resolve-snapshots-dir.js';
import { runMcpTool } from './run-mcp-tool.js';

export async function handleListSnapshots(
  deps: McpServerDeps,
  input: ListSnapshotsInput,
): Promise<McpToolSuccess<ListSnapshotsOutput> | McpToolFailure> {
  return runMcpTool({ current: null }, deps.writeError, async () => {
    const directory = await resolveSnapshotsDir(deps.snapshotsDir, input.snapshotsSubdir);
    const loaded = await loadLibrarySnapshots(directory);
    const formatted = formatListSnapshotsResult(loaded, clampSnapshotLimit(input.limit));
    return mcpToolSuccess(formatted.structured, formatted.text);
  });
}
