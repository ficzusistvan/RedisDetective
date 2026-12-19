import {
  evaluateCiGate,
  hasCiGateThresholds,
  serializeCiGate,
} from '@redis-detective/core';
import type { CiGateThresholds } from '@redis-detective/core';

import { loadLibrarySnapshots } from '../load-library-snapshots.js';
import { formatCheckThresholdsResult } from './format-mcp-results.js';
import type { McpServerDeps } from './mcp-server-deps.js';
import type { CheckThresholdsInput, CheckThresholdsOutput } from './mcp-schemas.js';
import { mcpToolFailure, mcpToolSuccess } from './mcp-tool-result.js';
import type { McpToolFailure, McpToolSuccess } from './mcp-tool-result.js';
import { resolveSnapshotsDir } from './resolve-snapshots-dir.js';
import { runMcpTool } from './run-mcp-tool.js';

export async function handleCheckThresholds(
  deps: McpServerDeps,
  input: CheckThresholdsInput,
): Promise<McpToolSuccess<CheckThresholdsOutput> | McpToolFailure> {
  return runMcpTool({ current: null }, deps.writeError, async () => {
    const thresholds: CiGateThresholds = {
      growthPercent: input.growthPercent ?? null,
      growthBytes: input.growthBytes ?? null,
      ttlDropPoints: input.ttlDropPoints ?? null,
      newUntimedPatterns: input.newUntimedPatterns === true,
    };
    if (!hasCiGateThresholds(thresholds)) {
      return mcpToolFailure(
        'Set at least one threshold: growthPercent, growthBytes, ttlDropPoints, or newUntimedPatterns.',
      );
    }

    const directory = await resolveSnapshotsDir(deps.snapshotsDir, input.snapshotsSubdir);
    const loaded = await loadLibrarySnapshots(directory);
    const gate = evaluateCiGate({
      snapshots: loaded.map((entry) => entry.snapshot),
      thresholds,
      warnOnly: input.warnOnly === true,
    });
    serializeCiGate(gate);
    const formatted = formatCheckThresholdsResult(gate);
    return mcpToolSuccess(formatted.structured, formatted.text);
  });
}
