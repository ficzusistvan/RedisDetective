import { resolveSamplerOptions } from '@redis-detective/sampler';

/**
 * The reply budget for one Redis operation, in milliseconds.
 *
 * `null` leaves the sampler default. Out-of-range values are clamped by `resolveSamplerOptions`,
 * the same function the sampler uses for `--timeout`, so this cannot drift from `maxDurationMs`.
 */
export function resolveReplyTimeoutMs(timeoutMs: number | null): number {
  return resolveSamplerOptions(timeoutMs === null ? {} : { maxDurationMs: timeoutMs })
    .maxDurationMs;
}
