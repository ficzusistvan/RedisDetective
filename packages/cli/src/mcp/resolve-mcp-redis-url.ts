export class McpRedisUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'McpRedisUrlError';
  }
}

/**
 * Redis URL for a live MCP tool: explicit argument, then the server `--url` / `REDIS_URL`.
 *
 * Missing URL is a tool error rather than a process exit, so the host can keep the session.
 */
export function resolveMcpRedisUrl(
  argumentUrl: string | undefined,
  defaultRedisUrl: string | null,
): string {
  const chosen = argumentUrl?.trim() || defaultRedisUrl?.trim() || '';
  if (chosen === '') {
    throw new McpRedisUrlError(
      'No Redis URL supplied. Set REDIS_URL in the MCP client environment, pass --url when starting redis-detective mcp, or provide url on this tool call.',
    );
  }
  return chosen;
}
