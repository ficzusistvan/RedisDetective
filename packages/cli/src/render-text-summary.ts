import type { KeyPatternStats, RedisSnapshot } from '@redis-detective/core';
import type { DiagnosisReport } from '@redis-detective/core';

import type { HealthCheckReport } from './health-check-report.js';
import { formatEstimatedBytes, formatPercent, humanizeByteQuantities } from './format-bytes.js';

const MAX_LINES = 15;

/**
 * A short text report for a terminal screenshot or a CI log.
 *
 * At most 15 lines: headline, up to three patterns, a named cause when there is one, and one
 * next step. The default report is unchanged.
 */
export function renderDiagnosisSummary(report: DiagnosisReport): string {
  const lines: string[] = [report.explanation.headline];
  const latest = latestSnapshot(report.snapshots);
  if (latest !== undefined) {
    for (const pattern of latest.patterns.slice(0, 3)) {
      lines.push(patternLine(pattern, latest.patterns));
    }
  }
  const cause = report.explanation.likelyCause;
  if (cause !== null) {
    lines.push(`Cause  ${cause.pattern}`);
  }
  const next = report.explanation.recommendedActions[0];
  if (next !== undefined) {
    lines.push(`Next  ${next}`);
  }
  return `${humanizeByteQuantities(lines.slice(0, MAX_LINES).join('\n'))}\n`;
}

export function renderHealthSummary(report: HealthCheckReport): string {
  const lines: string[] = ['Redis Memory Health Check'];
  const headline = report.findings[0];
  if (headline !== undefined) {
    lines.push(headline.title);
  }
  for (const pattern of report.snapshot.patterns.slice(0, 3)) {
    lines.push(patternLine(pattern, report.snapshot.patterns));
  }
  const next = report.findings.find((finding) => finding.recommendedAction !== null);
  if (next?.recommendedAction !== undefined && next.recommendedAction !== null) {
    lines.push(`Next  ${next.recommendedAction}`);
  }
  return `${lines.slice(0, MAX_LINES).join('\n')}\n`;
}

function patternLine(pattern: KeyPatternStats, patterns: readonly KeyPatternStats[]): string {
  const bytes = patterns.reduce((sum, entry) => sum + entry.estimatedBytes, 0);
  const keys = patterns.reduce((sum, entry) => sum + entry.estimatedKeyCount, 0);
  const useBytes = bytes > 0 && patterns.some((entry) => entry.bytesMeasured);
  const share = useBytes
    ? pattern.estimatedBytes / bytes
    : keys === 0
      ? null
      : pattern.estimatedKeyCount / keys;
  const size = pattern.bytesMeasured
    ? formatEstimatedBytes(pattern.estimatedBytes, pattern.estimateBasis !== 'exact')
    : 'size unknown';
  const ttlTotal = pattern.keysWithTtl + pattern.keysWithoutTtl;
  const ttl =
    ttlTotal === 0 ? 'TTL unknown' : `TTL ${formatPercent(pattern.keysWithTtl / ttlTotal)}`;
  const shareText = share === null ? 'share unknown' : formatPercent(share);
  return `${pattern.pattern}  ${size}, ${shareText}, ${ttl}`;
}

function latestSnapshot(snapshots: readonly RedisSnapshot[]): RedisSnapshot | undefined {
  if (snapshots.length === 0) {
    return undefined;
  }
  return [...snapshots].sort(
    (left, right) => Date.parse(left.capturedAt) - Date.parse(right.capturedAt),
  )[snapshots.length - 1];
}
