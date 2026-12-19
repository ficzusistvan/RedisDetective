import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';

import { createMcpServer } from './create-mcp-server.js';
import type { McpServerDeps } from './mcp-server-deps.js';

export interface RunMcpServerRequest extends McpServerDeps {
  readonly stopSignal?: AbortSignal;
}

/**
 * Serves the MCP tools over local stdio until the client closes stdin or `stopSignal` aborts.
 *
 * stdout is the JSON-RPC channel. Callers must send diagnostics to stderr only.
 */
export async function runMcpServer(request: RunMcpServerRequest): Promise<void> {
  const server = createMcpServer(request);
  const transport = new StdioServerTransport();

  await server.connect(transport);

  // `connect` takes ownership of the transport and replaces callbacks, so the close
  // listener has to be installed afterwards.
  const closed = new Promise<void>((resolve) => {
    const previous = transport.onclose;
    transport.onclose = () => {
      previous?.();
      resolve();
    };
  });

  const aborted = abortPromise(request.stopSignal);
  await Promise.race([closed, aborted]);
  await server.close();
}

function abortPromise(signal: AbortSignal | undefined): Promise<void> {
  if (signal === undefined) {
    return new Promise(() => undefined);
  }
  if (signal.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    signal.addEventListener('abort', () => resolve(), { once: true });
  });
}
