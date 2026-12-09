import type { AnomalyEvent, EvidenceStrength, PatternAttribution } from '@redis-detective/core';
import { ANOMALY_METRIC_PHRASE } from '@redis-detective/core';

import { EVIDENCE_VOCABULARY, STRENGTH_LABEL } from './evidence-vocabulary.js';
import { formatCount, formatEstimatedBytes, formatPercent } from './format-bytes.js';

const STRENGTH_RANK: Record<EvidenceStrength, number> = {
  unclear: 0,
  moderate: 1,
  strong: 2,
};

export interface RenderedCause {
  readonly pattern: string;
  readonly strength: EvidenceStrength;
  readonly shareLine: string;
  readonly mechanism: string;
  readonly growth: string | null;
  readonly observations: readonly string[];
  readonly action: string | null;
}

/**
 * One heading per pattern and mechanism.
 *
 * The evidence graph keeps a separate attribution for key-count growth and for memory growth.
 * Text and markdown show both share lines once, with one mechanism and one piece of advice.
 * JSON `causes` / graph attributions are not grouped here.
 */
export function groupRenderedCauses(
  attributions: readonly PatternAttribution[],
  anomalies: readonly AnomalyEvent[],
): readonly RenderedCause[] {
  const groups: PatternAttribution[][] = [];
  const index = new Map<string, PatternAttribution[]>();

  for (const attribution of attributions) {
    const key = `${attribution.pattern}\0${attribution.mechanism}`;
    const existing = index.get(key);
    if (existing === undefined) {
      const created = [attribution];
      index.set(key, created);
      groups.push(created);
      continue;
    }
    existing.push(attribution);
  }

  return groups.map((group) => renderGroup(group, anomalies));
}

function renderGroup(
  group: readonly PatternAttribution[],
  anomalies: readonly AnomalyEvent[],
): RenderedCause {
  const first = group[0];
  if (first === undefined) {
    throw new Error('cause group was empty');
  }

  const shares = group.map((attribution) => {
    const anomaly = anomalies.find((event) => event.eventId === attribution.anomalyId);
    const metric = anomaly === undefined ? 'growth' : ANOMALY_METRIC_PHRASE[anomaly.metric];
    return `${formatPercent(attribution.shareOfAnomalyGrowth)} of the ${metric} growth`;
  });

  const growthBits = unique(
    group.flatMap((attribution) => {
      const bits = [
        attribution.bytesGrowth !== 0 ? formatEstimatedBytes(attribution.bytesGrowth, true) : null,
        attribution.keyCountGrowth !== 0
          ? `${attribution.keyCountGrowth > 0 ? '+' : ''}${formatCount(attribution.keyCountGrowth, true)} keys`
          : null,
      ];
      const line = bits.filter((bit): bit is string => bit !== null).join(', ');
      return line === '' ? [] : [line];
    }),
  );

  let strength = first.evidenceStrength;
  for (const attribution of group) {
    if (STRENGTH_RANK[attribution.evidenceStrength] < STRENGTH_RANK[strength]) {
      strength = attribution.evidenceStrength;
    }
  }

  return {
    pattern: first.pattern,
    strength,
    shareLine: shares.join(' and '),
    mechanism: EVIDENCE_VOCABULARY.mechanism[first.mechanism].summary,
    growth: growthBits.length === 0 ? null : growthBits.join('\n'),
    observations: unique(group.flatMap((attribution) => [...attribution.observations])),
    action: EVIDENCE_VOCABULARY.mechanism[first.mechanism].action,
  };
}

function unique(values: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    if (seen.has(value)) {
      continue;
    }
    seen.add(value);
    result.push(value);
  }
  return result;
}

export function strengthLabel(strength: EvidenceStrength): string {
  return STRENGTH_LABEL[strength];
}
