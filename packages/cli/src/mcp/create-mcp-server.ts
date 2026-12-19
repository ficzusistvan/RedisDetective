import { McpServer } from '@modelcontextprotocol/server';

import { CLI_VERSION } from '../cli-usage.js';
import { handleCheckThresholds } from './handle-check-thresholds.js';
import { handleCompareSnapshots } from './handle-compare-snapshots.js';
import { handleInspectPatterns } from './handle-inspect-patterns.js';
import { handleListSnapshots } from './handle-list-snapshots.js';
import { handleTakeSnapshot } from './handle-take-snapshot.js';
import type { McpServerDeps } from './mcp-server-deps.js';
import {
  checkThresholdsInputSchema,
  checkThresholdsOutputSchema,
  compareSnapshotsInputSchema,
  compareSnapshotsOutputSchema,
  inspectPatternsInputSchema,
  inspectPatternsOutputSchema,
  listSnapshotsInputSchema,
  listSnapshotsOutputSchema,
  takeSnapshotInputSchema,
  takeSnapshotOutputSchema,
} from './mcp-schemas.js';

/**
 * Builds a configured MCP server. Collaborators are injected so tests never open Redis
 * or read `process`.
 */
export function createMcpServer(deps: McpServerDeps): McpServer {
  const server = new McpServer({
    name: 'redis-detective',
    version: CLI_VERSION,
  });

  server.registerTool(
    'take_snapshot',
    {
      title: 'Take snapshot',
      description:
        'Sample Redis with bounded SCAN and save one snapshot JSON file in the configured snapshots directory. Read-only against Redis. Pattern figures are estimates.',
      inputSchema: takeSnapshotInputSchema,
      outputSchema: takeSnapshotOutputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (input) => handleTakeSnapshot(deps, input),
  );

  server.registerTool(
    'list_snapshots',
    {
      title: 'List snapshots',
      description:
        'List snapshot metadata in the configured snapshots directory. Does not dump full snapshot payloads.',
      inputSchema: listSnapshotsInputSchema,
      outputSchema: listSnapshotsOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (input) => handleListSnapshots(deps, input),
  );

  server.registerTool(
    'compare_snapshots',
    {
      title: 'Compare snapshots',
      description:
        'Diagnose memory growth and TTL drift from stored snapshots. Does not open Redis, look up GitHub commits, or call a language model. Figures are estimates.',
      inputSchema: compareSnapshotsInputSchema,
      outputSchema: compareSnapshotsOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (input) => handleCompareSnapshots(deps, input),
  );

  server.registerTool(
    'check_thresholds',
    {
      title: 'Check thresholds',
      description:
        'Compare stored snapshots against CI-gate thresholds and return pass, fail, warn, or skipped as data. Does not exit the process.',
      inputSchema: checkThresholdsInputSchema,
      outputSchema: checkThresholdsOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (input) => handleCheckThresholds(deps, input),
  );

  server.registerTool(
    'inspect_patterns',
    {
      title: 'Inspect patterns',
      description:
        'Sample Redis once with bounded SCAN and report key patterns, TTL coverage, and health findings. Does not write a snapshot. Figures are estimates.',
      inputSchema: inspectPatternsInputSchema,
      outputSchema: inspectPatternsOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (input) => handleInspectPatterns(deps, input),
  );

  return server;
}
