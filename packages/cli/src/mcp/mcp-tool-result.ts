export interface McpTextContent {
  type: 'text';
  text: string;
}

export type McpToolSuccess<T> = {
  [key: string]: unknown;
  content: McpTextContent[];
  structuredContent: T;
};

export type McpToolFailure = {
  [key: string]: unknown;
  content: McpTextContent[];
  isError: true;
};

export function mcpToolSuccess<T>(structuredContent: T, text: string): McpToolSuccess<T> {
  return {
    content: [{ type: 'text', text }],
    structuredContent,
  };
}

export function mcpToolFailure(text: string): McpToolFailure {
  return {
    content: [{ type: 'text', text }],
    isError: true,
  };
}
