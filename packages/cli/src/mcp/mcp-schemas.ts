import * as z from 'zod/v4';

import {
  MCP_DEFAULT_MAX_EXAMPLE_KEYS,
  MCP_DEFAULT_MAX_PATTERNS,
  MCP_DEFAULT_SNAPSHOT_LIMIT,
  MCP_MAX_EXAMPLE_KEYS,
  MCP_MAX_PATTERNS,
  MCP_MAX_SNAPSHOT_LIMIT,
  MCP_URL_ARGUMENT_WARNING,
} from './mcp-limits.js';

const snapshotsSubdirSchema = z
  .string()
  .optional()
  .describe('Optional relative subdirectory under the server snapshots directory.');

const urlSchema = z.string().optional().describe(MCP_URL_ARGUMENT_WARNING);

const sampleSizeSchema = z
  .number()
  .int()
  .positive()
  .optional()
  .describe('Keys to sample. Clamped to the sampler ceiling. Default 1000.');

const timeoutMsSchema = z
  .number()
  .int()
  .positive()
  .optional()
  .describe('Wall-clock and reply budget in milliseconds. Clamped to the sampler ceiling.');

const memorySamplesSchema = z
  .number()
  .int()
  .positive()
  .optional()
  .describe('SAMPLES argument for MEMORY USAGE on nested values.');

const databasesSchema = z
  .array(z.number().int().nonnegative())
  .optional()
  .describe('Database indexes to sample. Default [0].');

const redactKeysSchema = z
  .boolean()
  .optional()
  .describe('Replace example key names with a placeholder. Default true in MCP mode.');

const maxPatternsSchema = z
  .number()
  .int()
  .positive()
  .max(MCP_MAX_PATTERNS)
  .optional()
  .describe(`Maximum pattern rows to return. Default ${String(MCP_DEFAULT_MAX_PATTERNS)}, max ${String(MCP_MAX_PATTERNS)}.`);

const maxExampleKeysSchema = z
  .number()
  .int()
  .positive()
  .max(MCP_MAX_EXAMPLE_KEYS)
  .optional()
  .describe(
    `Maximum example keys per pattern. Default ${String(MCP_DEFAULT_MAX_EXAMPLE_KEYS)}, max ${String(MCP_MAX_EXAMPLE_KEYS)}.`,
  );

export const takeSnapshotInputSchema = z.object({
  snapshotsSubdir: snapshotsSubdirSchema,
  url: urlSchema,
  sampleSize: sampleSizeSchema,
  timeoutMs: timeoutMsSchema,
  memorySamples: memorySamplesSchema,
  databases: databasesSchema,
  redactKeys: redactKeysSchema,
  maxPatterns: maxPatternsSchema,
});

export const listSnapshotsInputSchema = z.object({
  snapshotsSubdir: snapshotsSubdirSchema,
  limit: z
    .number()
    .int()
    .positive()
    .max(MCP_MAX_SNAPSHOT_LIMIT)
    .optional()
    .describe(
      `Maximum snapshots to return. Default ${String(MCP_DEFAULT_SNAPSHOT_LIMIT)}, max ${String(MCP_MAX_SNAPSHOT_LIMIT)}.`,
    ),
});

export const compareSnapshotsInputSchema = z.object({
  snapshotsSubdir: snapshotsSubdirSchema,
  maxPatterns: maxPatternsSchema,
  maxExampleKeys: maxExampleKeysSchema,
});

export const checkThresholdsInputSchema = z.object({
  snapshotsSubdir: snapshotsSubdirSchema,
  growthPercent: z
    .number()
    .nonnegative()
    .optional()
    .describe('Estimated-byte growth threshold as a percentage, e.g. 25 for 25%.'),
  growthBytes: z
    .number()
    .nonnegative()
    .optional()
    .describe('Estimated-byte growth threshold in bytes.'),
  ttlDropPoints: z
    .number()
    .nonnegative()
    .optional()
    .describe('TTL coverage drop in percentage points, e.g. 20 for 90% → 70%.'),
  newUntimedPatterns: z
    .boolean()
    .optional()
    .describe('Trip when a pattern first appears with effectively no TTL. Default false.'),
  warnOnly: z
    .boolean()
    .optional()
    .describe('Report crossed thresholds as warn instead of fail. Default false.'),
});

export const inspectPatternsInputSchema = z.object({
  url: urlSchema,
  sampleSize: sampleSizeSchema,
  timeoutMs: timeoutMsSchema,
  memorySamples: memorySamplesSchema,
  databases: databasesSchema,
  redactKeys: redactKeysSchema,
  maxPatterns: maxPatternsSchema,
  maxExampleKeys: maxExampleKeysSchema,
});

const boundedPatternSchema = z.object({
  pattern: z.string(),
  dataType: z.string(),
  sampledKeyCount: z.number(),
  estimatedKeyCount: z.number(),
  estimatedBytes: z.number(),
  bytesMeasured: z.boolean(),
  keysWithTtl: z.number(),
  keysWithoutTtl: z.number(),
  exampleKeys: z.array(z.string()),
  estimateBasis: z.string(),
});

export const takeSnapshotOutputSchema = z.object({
  snapshotId: z.string(),
  capturedAt: z.string(),
  fileName: z.string(),
  target: z.string(),
  usedMemoryBytes: z.number().nullable(),
  sampledKeys: z.number(),
  totalKeysEstimated: z.number(),
  topPatterns: z.array(boundedPatternSchema),
  warnings: z.array(z.string()),
  isEstimate: z.literal(true),
});

export const listSnapshotsOutputSchema = z.object({
  totalCount: z.number(),
  returnedCount: z.number(),
  snapshots: z.array(
    z.object({
      snapshotId: z.string(),
      capturedAt: z.string(),
      fileName: z.string(),
      usedMemoryBytes: z.number().nullable(),
      sampledKeys: z.number(),
      patternCount: z.number(),
      databaseCount: z.number(),
    }),
  ),
});

export const compareSnapshotsOutputSchema = z.object({
  snapshotCount: z.number(),
  headline: z.string(),
  summary: z.string(),
  evidenceStrength: z.enum(['strong', 'moderate', 'unclear']),
  likelyCause: z
    .object({
      pattern: z.string(),
      description: z.string(),
      citations: z.array(
        z.object({
          evidenceId: z.string(),
          kind: z.string(),
          statement: z.string(),
        }),
      ),
    })
    .nullable(),
  memoryDeltaBytes: z.number().nullable(),
  ttlDrifts: z.array(
    z.object({
      pattern: z.string(),
      kind: z.string(),
      ttlCoverageBefore: z.number(),
      ttlCoverageAfter: z.number(),
      evidenceStrength: z.enum(['strong', 'moderate', 'unclear']),
    }),
  ),
  anomalies: z.array(
    z.object({
      kind: z.string(),
      metric: z.string(),
      deltaBytes: z.number().nullable(),
      evidenceStrength: z.enum(['strong', 'moderate', 'unclear']),
    }),
  ),
  recommendedActions: z.array(z.string()),
  unknowns: z.array(z.string()),
  estimateBasis: z.string(),
});

export const checkThresholdsOutputSchema = z.object({
  outcome: z.enum(['pass', 'fail', 'warn', 'skipped']),
  warnOnly: z.boolean(),
  comparedSnapshotCount: z.number(),
  baselineSnapshotId: z.string().nullable(),
  currentSnapshotId: z.string().nullable(),
  findings: z.array(z.unknown()),
  notes: z.array(z.string()),
});

export const inspectPatternsOutputSchema = z.object({
  target: z.string(),
  generatedAt: z.string(),
  usedMemoryBytes: z.number().nullable(),
  sampledKeys: z.number(),
  patterns: z.array(boundedPatternSchema),
  findings: z.array(
    z.object({
      kind: z.string(),
      title: z.string(),
      detail: z.string(),
      evidenceStrength: z.enum(['strong', 'moderate', 'unclear']),
      recommendedAction: z.string().nullable(),
    }),
  ),
  warnings: z.array(z.string()),
  isEstimate: z.literal(true),
});

export type TakeSnapshotInput = z.infer<typeof takeSnapshotInputSchema>;
export type ListSnapshotsInput = z.infer<typeof listSnapshotsInputSchema>;
export type CompareSnapshotsInput = z.infer<typeof compareSnapshotsInputSchema>;
export type CheckThresholdsInput = z.infer<typeof checkThresholdsInputSchema>;
export type InspectPatternsInput = z.infer<typeof inspectPatternsInputSchema>;
export type TakeSnapshotOutput = z.infer<typeof takeSnapshotOutputSchema>;
export type ListSnapshotsOutput = z.infer<typeof listSnapshotsOutputSchema>;
export type CompareSnapshotsOutput = z.infer<typeof compareSnapshotsOutputSchema>;
export type CheckThresholdsOutput = z.infer<typeof checkThresholdsOutputSchema>;
export type InspectPatternsOutput = z.infer<typeof inspectPatternsOutputSchema>;
