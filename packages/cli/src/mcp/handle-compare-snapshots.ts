import { runLibraryDiagnosis } from '../run-library-diagnosis.js';
import { formatCompareSnapshotsResult } from './format-mcp-results.js';
import type { McpServerDeps } from './mcp-server-deps.js';
import type { CompareSnapshotsInput, CompareSnapshotsOutput } from './mcp-schemas.js';
import { mcpToolSuccess } from './mcp-tool-result.js';
import type { McpToolFailure, McpToolSuccess } from './mcp-tool-result.js';
import { resolveSnapshotsDir } from './resolve-snapshots-dir.js';
import { runMcpTool } from './run-mcp-tool.js';

export async function handleCompareSnapshots(
  deps: McpServerDeps,
  input: CompareSnapshotsInput,
): Promise<McpToolSuccess<CompareSnapshotsOutput> | McpToolFailure> {
  return runMcpTool({ current: null }, deps.writeError, async () => {
    const directory = await resolveSnapshotsDir(deps.snapshotsDir, input.snapshotsSubdir);
    const diagnosis = await runLibraryDiagnosis(
      {
        directory,
        ...(deps.now === undefined ? {} : { generatedAt: deps.now().toISOString() }),
      },
      {
        ...(deps.now === undefined ? {} : { now: deps.now }),
      },
    );
    const formatted = formatCompareSnapshotsResult(diagnosis, {
      ...(input.maxPatterns === undefined ? {} : { maxPatterns: input.maxPatterns }),
      ...(input.maxExampleKeys === undefined ? {} : { maxExampleKeys: input.maxExampleKeys }),
    });
    return mcpToolSuccess(formatted.structured, formatted.text);
  });
}
