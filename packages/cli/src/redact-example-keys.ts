import type { RedisSnapshot } from '@redis-detective/core';

export const REDACTED_KEY = '<redacted>';

/**
 * Replaces every example key with a placeholder.
 *
 * Example keys are real key names, and real key names routinely embed identifiers — user ids,
 * email addresses, tenant names, order references. Redaction is the default so a report, a
 * snapshot file, or a push does not carry those identifiers unless the operator asks for them
 * with `--no-redact-keys`.
 *
 * Applied to the snapshot *before* findings are derived, because finding text quotes example keys
 * too. Redacting the report afterwards would leave them in the prose.
 *
 * Pure: returns a new snapshot and leaves the input untouched.
 */
export function redactExampleKeys(snapshot: RedisSnapshot): RedisSnapshot {
  return {
    ...snapshot,
    patterns: snapshot.patterns.map((pattern) => ({
      ...pattern,
      exampleKeys: pattern.exampleKeys.length === 0 ? [] : [REDACTED_KEY],
    })),
  };
}
