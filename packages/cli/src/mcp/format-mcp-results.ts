import type { KeyPatternStats, RedisSnapshot } from '@redis-detective/core';
import type { CiGateResult, DiagnosisJson } from '@redis-detective/core';
import { basename } from 'node:path';

import { formatBytes } from '../format-bytes.js';
import type { HealthCheckJson } from '../health-check-json.js';
import type { LoadedSnapshot } from '../loaded-snapshot.js';
import {
  MCP_DEFAULT_MAX_EXAMPLE_KEYS,
  MCP_DEFAULT_MAX_PATTERNS,
  MCP_DEFAULT_SNAPSHOT_LIMIT,
  MCP_MAX_EXAMPLE_KEYS,
  MCP_MAX_PATTERNS,
  MCP_MAX_SNAPSHOT_LIMIT,
} from './mcp-limits.js';
import type {
  CheckThresholdsOutput,
  CompareSnapshotsOutput,
  InspectPatternsOutput,
  ListSnapshotsOutput,
  TakeSnapshotOutput,
} from './mcp-schemas.js';

export interface FormatMcpResultsRequest {
  readonly maxPatterns?: number;
  readonly maxExampleKeys?: number;
}

export function clampMaxPatterns(value: number | undefined): number {
  return clamp(value, MCP_DEFAULT_MAX_PATTERNS, MCP_MAX_PATTERNS);
}

export function clampMaxExampleKeys(value: number | undefined): number {
  return clamp(value, MCP_DEFAULT_MAX_EXAMPLE_KEYS, MCP_MAX_EXAMPLE_KEYS);
}

export function clampSnapshotLimit(value: number | undefined): number {
  return clamp(value, MCP_DEFAULT_SNAPSHOT_LIMIT, MCP_MAX_SNAPSHOT_LIMIT);
}

export function formatTakeSnapshotResult(
  snapshot: RedisSnapshot,
  location: string,
  target: string,
  request: FormatMcpResultsRequest = {},
): { readonly structured: TakeSnapshotOutput; readonly text: string } {
  const maxPatterns = clampMaxPatterns(request.maxPatterns);
  const structured: TakeSnapshotOutput = {
    snapshotId: snapshot.snapshotId,
    capturedAt: snapshot.capturedAt,
    fileName: basename(location),
    target,
    usedMemoryBytes: snapshot.memory.usedMemoryBytes,
    sampledKeys: snapshot.sampling.observedSampleSize,
    totalKeysEstimated: totalKeys(snapshot),
    topPatterns: boundPatterns(snapshot.patterns, maxPatterns, MCP_DEFAULT_MAX_EXAMPLE_KEYS),
    warnings: [...snapshot.sampling.warnings],
    isEstimate: true,
  };
  const text = [
    `Saved snapshot ${structured.fileName} from ${target}.`,
    `Used memory ${formatBytes(structured.usedMemoryBytes)}; sampled ${String(structured.sampledKeys)} keys.`,
    `Top patterns (estimates): ${patternLine(structured.topPatterns)}.`,
    'Figures derived from the sample are estimates.',
  ].join(' ');
  return { structured, text };
}

export function formatListSnapshotsResult(
  loaded: readonly LoadedSnapshot[],
  limit: number,
): { readonly structured: ListSnapshotsOutput; readonly text: string } {
  const newestFirst = [...loaded].sort(
    (left, right) =>
      right.snapshot.capturedAt.localeCompare(left.snapshot.capturedAt) ||
      right.snapshot.snapshotId.localeCompare(left.snapshot.snapshotId),
  );
  const sliced = newestFirst.slice(0, limit);
  const structured: ListSnapshotsOutput = {
    totalCount: loaded.length,
    returnedCount: sliced.length,
    snapshots: sliced.map((entry) => ({
      snapshotId: entry.snapshot.snapshotId,
      capturedAt: entry.snapshot.capturedAt,
      fileName: basename(entry.location),
      usedMemoryBytes: entry.snapshot.memory.usedMemoryBytes,
      sampledKeys: entry.snapshot.sampling.observedSampleSize,
      patternCount: entry.snapshot.patterns.length,
      databaseCount: entry.snapshot.keyspace.length,
    })),
  };
  const text =
    structured.totalCount === 0
      ? 'No snapshots in this directory.'
      : `Listed ${String(structured.returnedCount)} of ${String(structured.totalCount)} snapshots.`;
  return { structured, text };
}

export function formatCompareSnapshotsResult(
  diagnosis: DiagnosisJson,
  request: FormatMcpResultsRequest = {},
): { readonly structured: CompareSnapshotsOutput; readonly text: string } {
  const maxPatterns = clampMaxPatterns(request.maxPatterns);
  const first = diagnosis.snapshots[0];
  const last = diagnosis.snapshots[diagnosis.snapshots.length - 1];
  const memoryDeltaBytes =
    first === undefined || last === undefined
      ? null
      : delta(first.memory.usedMemoryBytes, last.memory.usedMemoryBytes);

  const likelyCause =
    diagnosis.explanation.likelyCause === null
      ? null
      : {
          pattern: diagnosis.explanation.likelyCause.pattern,
          description: diagnosis.explanation.likelyCause.description,
          citations: diagnosis.explanation.likelyCause.citations.slice(0, maxPatterns).map((citation) => ({
            evidenceId: citation.evidenceId,
            kind: citation.kind,
            statement: citation.statement,
          })),
        };

  const structured: CompareSnapshotsOutput = {
    snapshotCount: diagnosis.snapshots.length,
    headline: diagnosis.explanation.headline,
    summary: diagnosis.explanation.summary,
    evidenceStrength: diagnosis.explanation.evidenceStrength,
    likelyCause,
    memoryDeltaBytes,
    ttlDrifts: diagnosis.graph.ttlDrift.slice(0, maxPatterns).map((event) => ({
      pattern: event.pattern,
      kind: event.kind,
      ttlCoverageBefore: event.ttlCoverageBefore,
      ttlCoverageAfter: event.ttlCoverageAfter,
      evidenceStrength: event.evidenceStrength,
    })),
    anomalies: diagnosis.graph.anomalies.slice(0, maxPatterns).map((anomaly) => ({
      kind: anomaly.kind,
      metric: anomaly.metric,
      deltaBytes: anomaly.deltaBytes,
      evidenceStrength: anomaly.evidenceStrength,
    })),
    recommendedActions: [...diagnosis.explanation.recommendedActions],
    unknowns: [...diagnosis.explanation.unknowns],
    estimateBasis:
      'Pattern byte counts, key counts, and shares of growth are sampled estimates (sampled-extrapolation), not a full key-space measurement.',
  };

  const cause =
    structured.likelyCause === null
      ? 'No likely cause named.'
      : `Likely cause ${structured.likelyCause.pattern} [${structured.evidenceStrength} evidence].`;
  const text = `${structured.headline} ${cause} Compared ${String(structured.snapshotCount)} snapshots. ${structured.estimateBasis}`;
  return { structured, text };
}

export function formatCheckThresholdsResult(
  gate: CiGateResult,
): { readonly structured: CheckThresholdsOutput; readonly text: string } {
  const structured: CheckThresholdsOutput = {
    outcome: gate.outcome,
    warnOnly: gate.warnOnly,
    comparedSnapshotCount: gate.comparedSnapshotCount,
    baselineSnapshotId: gate.baselineSnapshotId,
    currentSnapshotId: gate.currentSnapshotId,
    findings: [...gate.findings],
    notes: [...gate.notes],
  };
  const text = `Threshold check outcome: ${structured.outcome}. Compared ${String(structured.comparedSnapshotCount)} snapshots.`;
  return { structured, text };
}

export function formatInspectPatternsResult(
  report: HealthCheckJson,
  request: FormatMcpResultsRequest = {},
): { readonly structured: InspectPatternsOutput; readonly text: string } {
  const maxPatterns = clampMaxPatterns(request.maxPatterns);
  const maxExampleKeys = clampMaxExampleKeys(request.maxExampleKeys);
  const structured: InspectPatternsOutput = {
    target: report.target,
    generatedAt: report.generatedAt,
    usedMemoryBytes: report.snapshot.memory.usedMemoryBytes,
    sampledKeys: report.snapshot.sampling.observedSampleSize,
    patterns: boundPatterns(report.snapshot.patterns, maxPatterns, maxExampleKeys),
    findings: report.findings.map((finding) => ({
      kind: finding.kind,
      title: finding.title,
      detail: finding.detail,
      evidenceStrength: finding.evidenceStrength,
      recommendedAction: finding.recommendedAction,
    })),
    warnings: [...report.warnings, ...report.caveats],
    isEstimate: true,
  };
  const text = [
    `Inspected ${structured.target}.`,
    `Used memory ${formatBytes(structured.usedMemoryBytes)}; sampled ${String(structured.sampledKeys)} keys.`,
    `Patterns (estimates): ${patternLine(structured.patterns)}.`,
    'Figures derived from the sample are estimates.',
  ].join(' ');
  return { structured, text };
}

function boundPatterns(
  patterns: readonly KeyPatternStats[],
  maxPatterns: number,
  maxExampleKeys: number,
): TakeSnapshotOutput['topPatterns'] {
  return [...patterns]
    .sort((left, right) => right.estimatedBytes - left.estimatedBytes)
    .slice(0, maxPatterns)
    .map((pattern) => ({
      pattern: pattern.pattern,
      dataType: pattern.dataType,
      sampledKeyCount: pattern.sampledKeyCount,
      estimatedKeyCount: pattern.estimatedKeyCount,
      estimatedBytes: pattern.estimatedBytes,
      bytesMeasured: pattern.bytesMeasured,
      keysWithTtl: pattern.keysWithTtl,
      keysWithoutTtl: pattern.keysWithoutTtl,
      exampleKeys: pattern.exampleKeys.slice(0, maxExampleKeys),
      estimateBasis: pattern.estimateBasis,
    }));
}

function patternLine(patterns: TakeSnapshotOutput['topPatterns']): string {
  if (patterns.length === 0) {
    return 'none';
  }
  return patterns
    .slice(0, 3)
    .map((pattern) => `${pattern.pattern} ~${formatBytes(pattern.estimatedBytes)}`)
    .join(', ');
}

function totalKeys(snapshot: RedisSnapshot): number {
  return snapshot.keyspace.reduce((sum, keyspace) => sum + keyspace.keyCount, 0);
}

function delta(before: number | null, after: number | null): number | null {
  if (before === null || after === null) {
    return null;
  }
  return after - before;
}

function clamp(value: number | undefined, fallback: number, ceiling: number): number {
  if (value === undefined) {
    return fallback;
  }
  if (!Number.isInteger(value) || value <= 0) {
    return fallback;
  }
  return Math.min(value, ceiling);
}
