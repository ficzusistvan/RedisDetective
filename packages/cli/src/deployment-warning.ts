import type { RedisDeploymentMode, RedisSnapshot } from '@redis-detective/core';

/**
 * Shown whenever the sampled node is one member of a cluster or sentinel deployment.
 *
 * Key counts and patterns from one URL are the slots that node owns. The same sentence is used
 * for sentinel: the tool still sampled one node, and it does not follow failovers.
 */
export const ONE_NODE_CLUSTER_WARNING =
  'This is one node of a cluster. Key counts, memory and patterns cover only the slots on this node. Run once per primary and compare, or point at a primary directly.';

export function deploymentWarnings(mode: RedisDeploymentMode): readonly string[] {
  if (mode === 'cluster' || mode === 'sentinel') {
    return [ONE_NODE_CLUSTER_WARNING];
  }
  return [];
}

export function deploymentWarningsFromSnapshots(
  snapshots: readonly RedisSnapshot[],
): readonly string[] {
  for (const snapshot of snapshots) {
    const warnings = deploymentWarnings(snapshot.instance.mode);
    if (warnings.length > 0) {
      return warnings;
    }
  }
  return [];
}
