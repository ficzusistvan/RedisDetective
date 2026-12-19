import { resolveReplyTimeoutMs } from '../resolve-reply-timeout.js';
import { runLibraryHealthCheck } from '../run-library-health-check.js';
import { formatInspectPatternsResult } from './format-mcp-results.js';
import type { McpServerDeps } from './mcp-server-deps.js';
import type { InspectPatternsInput, InspectPatternsOutput } from './mcp-schemas.js';
import { mcpToolSuccess } from './mcp-tool-result.js';
import type { McpToolFailure, McpToolSuccess } from './mcp-tool-result.js';
import { resolveMcpRedisUrl } from './resolve-mcp-redis-url.js';
import { runMcpTool } from './run-mcp-tool.js';

export async function handleInspectPatterns(
  deps: McpServerDeps,
  input: InspectPatternsInput,
): Promise<McpToolSuccess<InspectPatternsOutput> | McpToolFailure> {
  const urlRef = { current: input.url ?? deps.defaultRedisUrl };
  return runMcpTool(urlRef, deps.writeError, async () => {
    const url = resolveMcpRedisUrl(input.url, deps.defaultRedisUrl);
    urlRef.current = url;
    const timeoutMs = resolveReplyTimeoutMs(input.timeoutMs ?? null);
    const report = await runLibraryHealthCheck(
      {
        url,
        redactKeys: input.redactKeys !== false,
        timeoutMs,
        ...(input.sampleSize === undefined ? {} : { sampleSize: input.sampleSize }),
        ...(input.memorySamples === undefined ? {} : { memorySamples: input.memorySamples }),
        ...(input.databases === undefined ? {} : { databases: input.databases }),
        ...(deps.now === undefined ? {} : { generatedAt: deps.now().toISOString() }),
      },
      {
        ...(deps.connect === undefined ? {} : { connect: deps.connect }),
        ...(deps.now === undefined ? {} : { now: deps.now }),
      },
    );
    const formatted = formatInspectPatternsResult(report, {
      ...(input.maxPatterns === undefined ? {} : { maxPatterns: input.maxPatterns }),
      ...(input.maxExampleKeys === undefined ? {} : { maxExampleKeys: input.maxExampleKeys }),
    });
    return mcpToolSuccess(formatted.structured, formatted.text);
  });
}
