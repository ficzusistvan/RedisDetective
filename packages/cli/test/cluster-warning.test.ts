import { describe, expect, it } from 'vitest';

import {
  createMemorySnapshotStore,
  renderJsonDiagnosis,
  renderJsonReport,
  renderMarkdownDiagnosis,
  renderMarkdownReport,
  renderTextDiagnosis,
  renderTextReport,
  runDiagnosis,
} from '@redis-detective/cli';
import type { HealthCheckReport } from '@redis-detective/cli';
import type { RedisDeploymentMode } from '@redis-detective/core';

import { snapshotFixture } from './helpers/snapshot-builder.js';

const WARNING =
  'This is one node of a cluster. Key counts, memory and patterns cover only the slots on this node. Run once per primary and compare, or point at a primary directly.';

function healthReport(mode: RedisDeploymentMode): HealthCheckReport {
  const base = snapshotFixture();
  return {
    generatedAt: '2026-08-25T10:00:00.000Z',
    target: 'redis://redis.example.com:6379',
    snapshot: snapshotFixture({ instance: { ...base.instance, mode } }),
    findings: [],
    caveats: [],
  };
}

async function diagnose(mode: RedisDeploymentMode) {
  const base = snapshotFixture();
  const snapshot = (snapshotId: string, capturedAt: string) =>
    snapshotFixture({
      snapshotId,
      capturedAt,
      instance: { ...base.instance, mode },
    });
  return runDiagnosis({
    store: createMemorySnapshotStore(
      [
        snapshot('snapshot-1', '2026-08-25T10:00:00.000Z'),
        snapshot('snapshot-2', '2026-08-25T11:00:00.000Z'),
      ],
      'memory',
    ),
    generatedAt: '2026-08-25T12:00:00.000Z',
    target: null,
    sampleSize: null,
    timeoutMs: null,
    memorySamples: null,
    databases: null,
    redactKeys: false,
  });
}

describe('cluster and sentinel one-node warning', () => {
  for (const mode of ['cluster', 'sentinel'] as const) {
    it(`names the limit in the ${mode} health check`, () => {
      const report = healthReport(mode);

      expect(renderTextReport(report)).toContain(`! ${WARNING}`);
      expect(renderTextReport(report)).toContain('Instance');
      expect(renderMarkdownReport(report)).toContain(`**Note:** ${WARNING}`);
      expect(JSON.parse(renderJsonReport(report))).toMatchObject({ warnings: [WARNING] });
    });

    it(`names the limit in a ${mode} diagnosis even when nothing grew`, async () => {
      const report = await diagnose(mode);
      const text = renderTextDiagnosis(report);
      const markdown = renderMarkdownDiagnosis(report);
      const json = JSON.parse(renderJsonDiagnosis(report)) as { warnings?: readonly string[] };

      expect(report.graph.anomalies).toEqual([]);
      expect(text).toContain(`! ${WARNING}`);
      expect(markdown).toContain(`**Note:** ${WARNING}`);
      expect(json.warnings).toEqual([WARNING]);
    });
  }

  it('stays quiet for a standalone node', async () => {
    const report = healthReport('standalone');
    expect(renderTextReport(report)).toMatch(/Redis\s+7\.2\.4 \(standalone, master\)/);
    expect(renderTextReport(report)).not.toContain(WARNING);
    expect(renderMarkdownReport(report)).not.toContain(WARNING);
    expect(JSON.parse(renderJsonReport(report))).toMatchObject({ warnings: [] });
    expect(
      (JSON.parse(renderJsonReport(report)) as { snapshot: { instance: object } }).snapshot
        .instance,
    ).not.toHaveProperty('serverName');

    const diagnosis = await diagnose('standalone');
    expect(renderTextDiagnosis(diagnosis)).not.toContain(WARNING);
    expect(JSON.parse(renderJsonDiagnosis(diagnosis))).not.toHaveProperty('warnings');
  });

  it('labels a Valkey cluster node and warns that the sample is one node', async () => {
    const base = snapshotFixture();
    const instance = {
      ...base.instance,
      redisVersion: '8.1.1',
      mode: 'cluster' as const,
      role: 'master' as const,
      serverName: 'valkey' as const,
    };
    const report: HealthCheckReport = {
      generatedAt: '2026-08-25T10:00:00.000Z',
      target: 'redis://valkey.example.com:6379',
      snapshot: snapshotFixture({ instance }),
      findings: [],
      caveats: [],
    };

    const text = renderTextReport(report);
    const markdown = renderMarkdownReport(report);
    const json = JSON.parse(renderJsonReport(report)) as {
      warnings: readonly string[];
      snapshot: { instance: { redisVersion: string; serverName?: string; mode: string } };
    };

    expect(text).toMatch(/Valkey\s+8\.1\.1 \(cluster, master\)/);
    expect(text).toContain(`! ${WARNING}`);
    expect(markdown).toContain('**Valkey:** 8.1.1 (cluster, master)');
    expect(markdown).toContain(`**Note:** ${WARNING}`);
    expect(json.warnings).toEqual([WARNING]);
    expect(json.snapshot.instance.redisVersion).toBe('8.1.1');
    expect(json.snapshot.instance.serverName).toBe('valkey');
    expect(json.snapshot.instance.mode).toBe('cluster');

    const diagnosis = await runDiagnosis({
      store: createMemorySnapshotStore(
        [
          snapshotFixture({
            snapshotId: 'snapshot-1',
            capturedAt: '2026-08-25T10:00:00.000Z',
            instance,
          }),
          snapshotFixture({
            snapshotId: 'snapshot-2',
            capturedAt: '2026-08-25T11:00:00.000Z',
            instance,
          }),
        ],
        'memory',
      ),
      generatedAt: '2026-08-25T12:00:00.000Z',
      target: null,
      sampleSize: null,
      timeoutMs: null,
      memorySamples: null,
      databases: null,
      redactKeys: false,
    });
    const diagnosisJson = JSON.parse(renderJsonDiagnosis(diagnosis)) as {
      warnings?: readonly string[];
      snapshots: readonly { instance: { serverName?: string; mode: string } }[];
    };

    expect(renderTextDiagnosis(diagnosis)).toContain(`! ${WARNING}`);
    expect(renderMarkdownDiagnosis(diagnosis)).toContain(`**Note:** ${WARNING}`);
    expect(diagnosisJson.warnings).toEqual([WARNING]);
    expect(diagnosisJson.snapshots[0]?.instance.serverName).toBe('valkey');
    expect(diagnosisJson.snapshots[0]?.instance.mode).toBe('cluster');
  });
});
