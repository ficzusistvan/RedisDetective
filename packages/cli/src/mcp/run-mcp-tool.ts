import { scrubSecrets } from './scrub-secrets.js';
import { mcpToolFailure } from './mcp-tool-result.js';
import type { McpToolFailure } from './mcp-tool-result.js';

export interface McpToolUrlRef {
  current: string | null;
}

export async function runMcpTool<T>(
  urlRef: McpToolUrlRef,
  writeError: ((text: string) => void) | undefined,
  work: () => Promise<T>,
): Promise<T | McpToolFailure> {
  try {
    return await work();
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    const text = scrubSecrets(raw, urlRef.current);
    writeError?.(`${text}\n`);
    return mcpToolFailure(text);
  }
}
