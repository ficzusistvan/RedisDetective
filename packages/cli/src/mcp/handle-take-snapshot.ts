import { redactRedisUrl } from '../redact-redis-url.js';
import { resolveReplyTimeoutMs } from '../resolve-reply-timeout.js';
import { saveLibrarySnapshot } from '../save-library-snapshot.js';
import { formatTakeSnapshotResult } from './format-mcp-results.js';
import type { McpServerDeps } from './mcp-server-deps.js';
import type { TakeSnapshotInput, TakeSnapshotOutput } from './mcp-schemas.js';
import { mcpToolSuccess } from './mcp-tool-result.js';
import type { McpToolFailure, McpToolSuccess } from './mcp-tool-result.js';
import { resolveMcpRedisUrl } from './resolve-mcp-redis-url.js';
import { resolveSnapshotsDir } from './resolve-snapshots-dir.js';
import { runMcpTool } from './run-mcp-tool.js';

export async function handleTakeSnapshot(
  deps: McpServerDeps,
  input: TakeSnapshotInput,
): Promise<McpToolSuccess<TakeSnapshotOutput> | McpToolFailure> {
  const urlRef = { current: input.url ?? deps.defaultRedisUrl };
  return runMcpTool(urlRef, deps.writeError, async () => {
    const url = resolveMcpRedisUrl(input.url, deps.defaultRedisUrl);
    urlRef.current = url;
    const directory = await resolveSnapshotsDir(deps.snapshotsDir, input.snapshotsSubdir);
    const timeoutMs = resolveReplyTimeoutMs(input.timeoutMs ?? null);
    const saved = await saveLibrarySnapshot(
      {
        url,
        directory,
        redactKeys: input.redactKeys !== false,
        timeoutMs,
        ...(input.sampleSize === undefined ? {} : { sampleSize: input.sampleSize }),
        ...(input.memorySamples === undefined ? {} : { memorySamples: input.memorySamples }),
        ...(input.databases === undefined ? {} : { databases: input.databases }),
      },
      {
        ...(deps.connect === undefined ? {} : { connect: deps.connect }),
        ...(deps.now === undefined ? {} : { now: deps.now }),
      },
    );
    const formatted = formatTakeSnapshotResult(saved.snapshot, saved.location, redactRedisUrl(url), {
      ...(input.maxPatterns === undefined ? {} : { maxPatterns: input.maxPatterns }),
    });
    return mcpToolSuccess(formatted.structured, formatted.text);
  });
}
