/** Default and ceiling for pattern rows returned to an MCP client. */
export const MCP_DEFAULT_MAX_PATTERNS = 15;
export const MCP_MAX_PATTERNS = 50;

/** Default and ceiling for example keys listed under one pattern. */
export const MCP_DEFAULT_MAX_EXAMPLE_KEYS = 3;
export const MCP_MAX_EXAMPLE_KEYS = 10;

/** Default and ceiling for `list_snapshots`. */
export const MCP_DEFAULT_SNAPSHOT_LIMIT = 20;
export const MCP_MAX_SNAPSHOT_LIMIT = 50;

export const MCP_URL_ARGUMENT_WARNING =
  'Prefer configuring REDIS_URL in the MCP client environment; passing a URL here exposes it to the model context.';

export const MCP_DEFAULT_SNAPSHOTS_DIR_NAME = 'redis-detective-snapshots';
