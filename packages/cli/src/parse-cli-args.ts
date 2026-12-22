import {
  ALERT_ENV_VARS,
  AlertConfigError,
  isAlertSeverity,
  parseAlertDurationMs,
} from '@redis-detective/alerts';
import type { AlertSeverity } from '@redis-detective/alerts';
import { EvidenceOptionsError, resolveEvidenceOptions } from '@redis-detective/core';
import {
  GITHUB_APP_ENV_VARS,
  GITHUB_PERSONAL_TOKEN_ENV_VARS,
} from '@redis-detective/github-integration';

import { commandFromArgv } from './command-from-argv.js';
import type { CliCommand } from './command-from-argv.js';
import type { CiGateThresholds } from '@redis-detective/core';
import { isCliOutputFormat } from './output-format.js';
import type { CliOutputFormat } from './output-format.js';
import { MIN_WATCH_INTERVAL_MS } from './watch-defaults.js';

export interface CliOptions {
  /**
   * `report` runs once; `watch` keeps sampling on an interval; `push` uploads snapshots;
   * `mcp` serves the same sampling and diagnosis tools over local stdio.
   */
  readonly command: CliCommand;
  /** `null` when `--help` or `--version` was requested, or when no URL was supplied. */
  readonly redisUrl: string | null;
  /** `--json` is an alias for `--format json`. */
  readonly json: boolean;
  readonly outputFormat: CliOutputFormat;
  readonly sampleSize: number | null;
  readonly timeoutMs: number | null;
  /** `SAMPLES` for `MEMORY USAGE` on nested values. `null` leaves the sampler's default. */
  readonly memorySamples: number | null;
  readonly databases: readonly number[] | null;
  /**
   * Absolute floor for a memory finding, in bytes. `null` leaves the evidence default (8 MiB).
   */
  readonly minGrowthBytes: number | null;
  /**
   * Relative floor for a memory finding, as a fraction of starting stored size. `null` leaves the
   * evidence default (0.02). The same pair qualifies a step and a sustained rise.
   */
  readonly minGrowthRatio: number | null;
  /**
   * Replace example key names with a placeholder. True unless `--no-redact-keys`.
   * `--redact-keys` is accepted and is the default.
   */
  readonly redactKeys: boolean;
  /**
   * When true, personal GitHub credentials are `GITHUB_TOKEN` / `GH_TOKEN` only.
   * `gh auth token` is not consulted. A complete GitHub App environment is unchanged.
   */
  readonly skipGh: boolean;
  /**
   * Directory of snapshot files. When set, this run is a diagnosis: the sample is saved (if a URL
   * was given) and compared against whatever is already in the directory. `null` keeps the
   * single-snapshot health check.
   */
  readonly snapshotDirectory: string | null;
  /**
   * `owner/repo` to search for candidate commits. `null` when the user did not pass `--repo` and
   * no Connected-repository env fallback applied. Parsed later; this is the raw string.
   */
  readonly repository: string | null;
  /** Hours before the growth window to search. `null` means the seven-day default. */
  readonly lookbackHours: number | null;
  /** Milliseconds between `watch` samples. `null` means the watch default. */
  readonly intervalMs: number | null;
  /**
   * Optional side-channel JSON path. Stdout still follows `--format`, so a CI job can keep
   * Markdown on stdout and a machine-readable report on disk from one sample.
   */
  readonly writeJsonPath: string | null;
  readonly gateThresholds: CiGateThresholds;
  /** Crossed thresholds become warnings and the process still exits 0. */
  readonly warnOnly: boolean;
  readonly alertSlackWebhook: string | null;
  readonly alertWebhookUrl: string | null;
  readonly alertWebhookSecret: string | null;
  readonly alertPagerdutyRoutingKey: string | null;
  readonly alertPagerdutyEventsUrl: string | null;
  readonly alertCooldownMs: number | null;
  readonly alertSeverity: AlertSeverity | null;
  readonly alertPagerdutyMinSeverity: AlertSeverity | null;
  readonly alertConfigPath: string | null;
  readonly alertStateFile: string | null;
  readonly alertDryRun: boolean;
  /** Origin of redis-detective-web. `null` until `--web-url` or `REDIS_DETECTIVE_WEB_URL`. */
  readonly webUrl: string | null;
  /** Instance id on the web app. `null` until `--instance` or `REDIS_DETECTIVE_INSTANCE`. */
  readonly instanceId: string | null;
  /** Push token for the web app. `null` until `--token` or `REDIS_DETECTIVE_TOKEN`. */
  readonly token: string | null;
  /** When true on `watch`, push the snapshot just taken after each sample. */
  readonly push: boolean;
  /**
   * Largest upload body in bytes, including multipart overhead. `null` uses the 4 MiB default.
   */
  readonly pushMaxBytes: number | null;
  /**
   * Skip snapshots older than this. `null` uses 30 days. `0` uploads every age.
   */
  readonly pushMaxAgeMs: number | null;
  /** Re-upload snapshots the state file already lists as accepted. */
  readonly pushAll: boolean;
  /** Override for the push-state file. `null` uses `<snapshots>/.redis-detective-push.json`. */
  readonly pushStateFile: string | null;
  readonly help: boolean;
  readonly helpAll: boolean;
  readonly version: boolean;
  /** Read the Redis password from stdin when the URL has none. */
  readonly passwordStdin: boolean;
  /** Text report shortened to at most 15 lines. Ignored unless output is text. */
  readonly summary: boolean;
}

export class CliUsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUsageError';
  }
}

interface MutableCliOptions {
  redisUrl: string | null;
  outputFormat: CliOutputFormat;
  formatFlagSeen: boolean;
  jsonFlagSeen: boolean;
  sampleSize: number | null;
  timeoutMs: number | null;
  memorySamples: number | null;
  databases: readonly number[] | null;
  minGrowthBytes: number | null;
  minGrowthRatio: number | null;
  redactKeys: boolean;
  skipGh: boolean;
  snapshotDirectory: string | null;
  repository: string | null;
  lookbackHours: number | null;
  intervalMs: number | null;
  writeJsonPath: string | null;
  gateThresholds: {
    growthPercent: number | null;
    growthBytes: number | null;
    ttlDropPoints: number | null;
    newUntimedPatterns: boolean;
  };
  warnOnly: boolean;
  alertSlackWebhook: string | null;
  alertWebhookUrl: string | null;
  alertWebhookSecret: string | null;
  alertPagerdutyRoutingKey: string | null;
  alertPagerdutyEventsUrl: string | null;
  alertCooldownMs: number | null;
  alertSeverity: AlertSeverity | null;
  alertPagerdutyMinSeverity: AlertSeverity | null;
  alertConfigPath: string | null;
  alertStateFile: string | null;
  alertDryRun: boolean;
  webUrl: string | null;
  instanceId: string | null;
  token: string | null;
  push: boolean;
  pushMaxBytes: number | null;
  pushMaxAgeMs: number | null;
  pushAll: boolean;
  pushStateFile: string | null;
  help: boolean;
  helpAll: boolean;
  version: boolean;
  passwordStdin: boolean;
  summary: boolean;
}

function parsePositiveInteger(flag: string, raw: string): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new CliUsageError(`${flag} expects a positive integer, received "${raw}".`);
  }
  return value;
}

function parseNonNegativeInteger(flag: string, raw: string): number {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new CliUsageError(`${flag} expects a non-negative integer, received "${raw}".`);
  }
  return value;
}

function parseNonNegativeNumber(flag: string, raw: string): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new CliUsageError(`${flag} expects a non-negative number, received "${raw}".`);
  }
  return value;
}

function unitToMs(unit: string): number {
  switch (unit) {
    case 'h':
      return 60 * 60 * 1_000;
    case 'm':
      return 60 * 1_000;
    default:
      return 1_000;
  }
}

/**
 * `45s`, `15m`, `2h`, or a bare number read as seconds.
 *
 * Seconds is the bare unit because that is what a number in a CLI duration most often means, and
 * a wrong guess here is cheap to correct: `--interval 900` and `--interval 15m` are the same
 * thing, while a misread of minutes-as-seconds would sample 60 times too often.
 */
function parseDurationMs(flag: string, raw: string): number {
  const match = /^(\d+)(s|m|h)?$/.exec(raw.trim());
  const digits = match?.[1];
  if (digits === undefined) {
    throw new CliUsageError(
      `${flag} expects a duration such as 45s, 15m or 2h, or a plain number of seconds, received "${raw}".`,
    );
  }
  return Number(digits) * unitToMs(match?.[2] ?? 's');
}

/**
 * Same shapes as a watch interval, plus days, because retention is measured in days.
 * A bare number is seconds, matching `--interval`. `0` keeps every age.
 */
function parsePushMaxAgeMs(flag: string, raw: string): number {
  const match = /^(\d+)(s|m|h|d)?$/.exec(raw.trim());
  const digits = match?.[1];
  if (digits === undefined) {
    throw new CliUsageError(
      `${flag} expects a duration such as 30d, 12h or 45m, or 0 to upload every age, received "${raw}".`,
    );
  }
  return Number(digits) * pushAgeUnitMs(match?.[2] ?? 's');
}

function pushAgeUnitMs(unit: string): number {
  switch (unit) {
    case 'd':
      return 24 * 60 * 60 * 1_000;
    case 'h':
      return 60 * 60 * 1_000;
    case 'm':
      return 60 * 1_000;
    default:
      return 1_000;
  }
}

function parseWatchInterval(flag: string, raw: string): number {
  const intervalMs = parseDurationMs(flag, raw);
  if (intervalMs < MIN_WATCH_INTERVAL_MS) {
    throw new CliUsageError(
      `${flag} must be at least ${String(MIN_WATCH_INTERVAL_MS / 1_000)}s, so each bounded sample is followed by an idle gap. Received "${raw}".`,
    );
  }
  return intervalMs;
}

function parseDatabaseList(raw: string): readonly number[] {
  const parts = raw
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '');

  if (parts.length === 0) {
    throw new CliUsageError('--databases expects a comma-separated list of database indexes.');
  }

  return parts.map((part) => {
    const value = Number(part);
    if (!Number.isInteger(value) || value < 0) {
      throw new CliUsageError(`--databases expects non-negative integers, received "${part}".`);
    }
    return value;
  });
}

/**
 * Parses argv into `CliOptions`, without touching the network or the environment beyond `env`.
 *
 * Hand-rolled rather than pulled from a dependency: the flag surface is tiny, and a CLI people are
 * asked to run against production should have as few third-party packages in it as possible.
 *
 * A leading subcommand is split off by `commandFromArgv` before any flag is read, so every flag
 * means the same thing whichever command it follows.
 *
 * Note that `--sample-size` is only range-checked here as "a positive integer". Whether it is
 * *safe* is decided by `resolveSamplerOptions`, which clamps it. Duplicating the ceiling here would
 * risk the two drifting apart, and the sampler is the one that must not be bypassed.
 */
export function parseCliArgs(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>> = {},
): CliOptions {
  const { command, flags } = commandFromArgv(argv);
  const options: MutableCliOptions = {
    redisUrl: null,
    outputFormat: 'text',
    formatFlagSeen: false,
    jsonFlagSeen: false,
    sampleSize: null,
    timeoutMs: null,
    memorySamples: null,
    databases: null,
    minGrowthBytes: null,
    minGrowthRatio: null,
    redactKeys: true,
    skipGh: false,
    snapshotDirectory: null,
    repository: null,
    lookbackHours: null,
    intervalMs: null,
    writeJsonPath: null,
    gateThresholds: {
      growthPercent: null,
      growthBytes: null,
      ttlDropPoints: null,
      newUntimedPatterns: false,
    },
    warnOnly: false,
    alertSlackWebhook: null,
    alertWebhookUrl: null,
    alertWebhookSecret: null,
    alertPagerdutyRoutingKey: null,
    alertPagerdutyEventsUrl: null,
    alertCooldownMs: null,
    alertSeverity: null,
    alertPagerdutyMinSeverity: null,
    alertConfigPath: null,
    alertStateFile: null,
    alertDryRun: false,
    webUrl: null,
    instanceId: null,
    token: null,
    push: false,
    pushMaxBytes: null,
    pushMaxAgeMs: null,
    pushAll: false,
    pushStateFile: null,
    help: false,
    helpAll: false,
    version: false,
    passwordStdin: false,
    summary: false,
  };

  const takeValue = (
    flag: string,
    inlineValue: string | undefined,
    index: number,
  ): [string, number] => {
    if (inlineValue !== undefined) {
      return [inlineValue, index];
    }
    const next = flags[index + 1];
    // A negative number is a value (`--min-growth-bytes -1`), not another flag. Anything else
    // that starts with `-` is a missing value, so the error names the flag rather than the token.
    if (next === undefined || (next.startsWith('-') && !/^-[\d.]/.test(next))) {
      throw new CliUsageError(`${flag} expects a value.`);
    }
    return [next, index + 1];
  };

  for (let index = 0; index < flags.length; index += 1) {
    const argument = flags[index];
    if (argument === undefined) {
      continue;
    }

    const separator = argument.indexOf('=');
    const flag =
      argument.startsWith('--') && separator > -1 ? argument.slice(0, separator) : argument;
    const inlineValue =
      argument.startsWith('--') && separator > -1 ? argument.slice(separator + 1) : undefined;

    switch (flag) {
      case '-h':
      case '--help':
        options.help = true;
        break;

      case '--help-all':
        options.helpAll = true;
        break;

      case '--password-stdin':
        options.passwordStdin = true;
        break;

      case '-V':
      case '--version':
        options.version = true;
        break;

      case '--json':
        options.jsonFlagSeen = true;
        options.outputFormat = 'json';
        break;

      case '--summary':
        options.summary = true;
        break;

      case '--format': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        if (!isCliOutputFormat(value)) {
          throw new CliUsageError(`--format expects text, json or markdown, received "${value}".`);
        }
        options.formatFlagSeen = true;
        options.outputFormat = value;
        index = nextIndex;
        break;
      }

      case '--write-json': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        if (value === '') {
          throw new CliUsageError('--write-json expects a file path.');
        }
        options.writeJsonPath = value;
        index = nextIndex;
        break;
      }

      case '--fail-on-growth-percent': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.gateThresholds.growthPercent = parseNonNegativeNumber(flag, value);
        index = nextIndex;
        break;
      }

      case '--fail-on-growth-bytes': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.gateThresholds.growthBytes = parseNonNegativeNumber(flag, value);
        index = nextIndex;
        break;
      }

      case '--fail-on-ttl-drop': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.gateThresholds.ttlDropPoints = parseNonNegativeNumber(flag, value);
        index = nextIndex;
        break;
      }

      case '--fail-on-new-untimed-patterns':
        options.gateThresholds.newUntimedPatterns = true;
        break;

      case '--warn-only':
        options.warnOnly = true;
        break;

      case '--alert-slack-webhook': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.alertSlackWebhook = requireNonEmpty(flag, value);
        index = nextIndex;
        break;
      }

      case '--alert-webhook-url': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.alertWebhookUrl = requireNonEmpty(flag, value);
        index = nextIndex;
        break;
      }

      case '--alert-webhook-secret': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.alertWebhookSecret = requireNonEmpty(flag, value);
        index = nextIndex;
        break;
      }

      case '--alert-pagerduty-routing-key': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.alertPagerdutyRoutingKey = requireNonEmpty(flag, value);
        index = nextIndex;
        break;
      }

      case '--alert-pagerduty-events-url': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.alertPagerdutyEventsUrl = requireNonEmpty(flag, value);
        index = nextIndex;
        break;
      }

      case '--alert-cooldown': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.alertCooldownMs = parseAlertCooldown(flag, value);
        index = nextIndex;
        break;
      }

      case '--alert-severity': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.alertSeverity = parseSeverityFlag(flag, value);
        index = nextIndex;
        break;
      }

      case '--alert-pagerduty-min-severity': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.alertPagerdutyMinSeverity = parseSeverityFlag(flag, value);
        index = nextIndex;
        break;
      }

      case '--alert-config': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.alertConfigPath = requireNonEmpty(flag, value);
        index = nextIndex;
        break;
      }

      case '--alert-state-file': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.alertStateFile = requireNonEmpty(flag, value);
        index = nextIndex;
        break;
      }

      case '--alert-dry-run':
        options.alertDryRun = true;
        break;

      case '--redact-keys':
        options.redactKeys = true;
        break;

      case '--no-redact-keys':
        options.redactKeys = false;
        break;

      case '--skip-gh':
        options.skipGh = true;
        break;

      case '--push':
        options.push = true;
        break;

      case '--push-all':
        options.pushAll = true;
        break;

      case '--push-max-bytes': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.pushMaxBytes = parsePositiveInteger(flag, value);
        index = nextIndex;
        break;
      }

      case '--push-max-age': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.pushMaxAgeMs = parsePushMaxAgeMs(flag, value);
        index = nextIndex;
        break;
      }

      case '--push-state-file': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.pushStateFile = requireNonEmpty(flag, value);
        index = nextIndex;
        break;
      }

      case '--web-url': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        if (value === '') {
          throw new CliUsageError('--web-url expects the redis-detective-web origin.');
        }
        options.webUrl = value;
        index = nextIndex;
        break;
      }

      case '--instance': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        if (value === '') {
          throw new CliUsageError('--instance expects an instance id.');
        }
        options.instanceId = value;
        index = nextIndex;
        break;
      }

      case '--token': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        if (value === '') {
          throw new CliUsageError('--token expects a push token.');
        }
        options.token = value;
        index = nextIndex;
        break;
      }

      case '--snapshots': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        if (value === '') {
          throw new CliUsageError('--snapshots expects a directory path.');
        }
        options.snapshotDirectory = value;
        index = nextIndex;
        break;
      }

      case '--repo': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        if (value === '') {
          throw new CliUsageError('--repo expects a repository as owner/repo.');
        }
        options.repository = value;
        index = nextIndex;
        break;
      }

      case '--lookback-hours': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.lookbackHours = parseNonNegativeInteger(flag, value);
        index = nextIndex;
        break;
      }

      case '--interval': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.intervalMs = parseWatchInterval(flag, value);
        index = nextIndex;
        break;
      }

      case '-u':
      case '--url': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.redisUrl = value;
        index = nextIndex;
        break;
      }

      case '--sample-size': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.sampleSize = parsePositiveInteger(flag, value);
        index = nextIndex;
        break;
      }

      case '--timeout': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.timeoutMs = parsePositiveInteger(flag, value);
        index = nextIndex;
        break;
      }

      case '--memory-samples': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.memorySamples = parsePositiveInteger(flag, value);
        index = nextIndex;
        break;
      }

      case '--min-growth-bytes': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.minGrowthBytes = parseEvidenceThreshold(flag, value, 'minGrowthBytes');
        index = nextIndex;
        break;
      }

      case '--min-growth-ratio': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.minGrowthRatio = parseEvidenceThreshold(flag, value, 'minGrowthRatio');
        index = nextIndex;
        break;
      }

      case '--databases': {
        const [value, nextIndex] = takeValue(flag, inlineValue, index);
        options.databases = parseDatabaseList(value);
        index = nextIndex;
        break;
      }

      default: {
        if (argument.startsWith('-')) {
          throw new CliUsageError(`Unknown option "${argument}". Run with --help for usage.`);
        }
        if (options.redisUrl !== null) {
          throw new CliUsageError(`Unexpected argument "${argument}".`);
        }
        options.redisUrl = argument;
      }
    }
  }

  if (command === 'mcp') {
    assertMcpFlags(flags);
    if (options.snapshotDirectory === null) {
      options.snapshotDirectory = firstEnv(env, 'REDIS_DETECTIVE_SNAPSHOTS_DIR');
    }
  }

  if (options.redisUrl === null) {
    options.redisUrl = env['REDIS_URL'] ?? null;
  }

  if (options.webUrl === null) {
    options.webUrl = firstEnv(env, 'REDIS_DETECTIVE_WEB_URL');
  }
  if (options.instanceId === null) {
    options.instanceId = firstEnv(env, 'REDIS_DETECTIVE_INSTANCE');
  }
  if (options.token === null) {
    options.token = firstEnv(env, 'REDIS_DETECTIVE_TOKEN');
  }

  applyAlertEnvFallbacks(options, env);

  if (!options.skipGh) {
    const skipGh = env['REDIS_DETECTIVE_SKIP_GH']?.trim().toLowerCase();
    options.skipGh = skipGh === '1' || skipGh === 'true';
  }

  if (command !== 'mcp' && options.repository === null && options.snapshotDirectory !== null) {
    options.repository = repositoryFallbackFromEnv(env);
  }

  if (options.formatFlagSeen && options.jsonFlagSeen && options.outputFormat !== 'json') {
    throw new CliUsageError('--json and --format disagree. Use one of them.');
  }

  const { formatFlagSeen: _formatFlagSeen, jsonFlagSeen: _jsonFlagSeen, ...parsed } = options;

  return {
    command,
    ...parsed,
    json: parsed.outputFormat === 'json',
    gateThresholds: {
      growthPercent: parsed.gateThresholds.growthPercent,
      growthBytes: parsed.gateThresholds.growthBytes,
      ttlDropPoints: parsed.gateThresholds.ttlDropPoints,
      newUntimedPatterns: parsed.gateThresholds.newUntimedPatterns,
    } satisfies CiGateThresholds,
  };
}

/**
 * `GITHUB_REPOSITORY` is treated as a Connected repository only when some GitHub credential
 * signal is also present (App id, or a personal token env var). GitHub Actions sets
 * `GITHUB_REPOSITORY` on every job; using it alone would turn a Redis diagnosis into a failed
 * GitHub auth. `gh auth token` is not checked here — parsing is sync.
 */
function requireNonEmpty(flag: string, value: string): string {
  if (value === '') {
    throw new CliUsageError(`${flag} expects a value.`);
  }
  return value;
}

function parseEvidenceThreshold(
  flag: string,
  raw: string,
  field: 'minGrowthBytes' | 'minGrowthRatio',
): number {
  const value = Number(raw);
  try {
    resolveEvidenceOptions({ [field]: value });
  } catch (error) {
    if (error instanceof EvidenceOptionsError) {
      throw new CliUsageError(`${flag}: ${error.message}`);
    }
    throw error;
  }
  return value;
}

function parseAlertCooldown(flag: string, raw: string): number {
  try {
    return parseAlertDurationMs(raw, flag);
  } catch (error) {
    if (error instanceof AlertConfigError) {
      throw new CliUsageError(error.message);
    }
    throw error;
  }
}

function parseSeverityFlag(flag: string, raw: string): AlertSeverity {
  if (!isAlertSeverity(raw)) {
    throw new CliUsageError(`${flag} expects info, warning, or critical, received "${raw}".`);
  }
  return raw;
}

const MCP_ALLOWED_FLAGS = new Set([
  '-h',
  '--help',
  '--help-all',
  '-V',
  '--version',
  '-u',
  '--url',
  '--snapshots',
]);

/**
 * The MCP server owns stdout for JSON-RPC, so its flag surface is deliberately tiny.
 * Sampling knobs belong on the tool arguments, not on the process command line.
 */
function assertMcpFlags(flags: readonly string[]): void {
  const valueFlags = new Set(['-u', '--url', '--snapshots']);
  for (let index = 0; index < flags.length; index += 1) {
    const argument = flags[index];
    if (argument === undefined) {
      continue;
    }
    if (!argument.startsWith('-')) {
      throw new CliUsageError(
        `Unexpected argument "${argument}". redis-detective mcp accepts --snapshots and --url only.`,
      );
    }
    const separator = argument.indexOf('=');
    const flag =
      argument.startsWith('--') && separator > -1 ? argument.slice(0, separator) : argument;
    if (!MCP_ALLOWED_FLAGS.has(flag)) {
      throw new CliUsageError(`Unknown option "${argument}". Run with --help for usage.`);
    }
    if (valueFlags.has(flag) && separator === -1) {
      index += 1;
    }
  }
}

function firstEnv(env: Readonly<Record<string, string | undefined>>, name: string): string | null {
  const value = env[name]?.trim();
  return value === undefined || value === '' ? null : value;
}

function applyAlertEnvFallbacks(
  options: MutableCliOptions,
  env: Readonly<Record<string, string | undefined>>,
): void {
  options.alertSlackWebhook ??= firstEnv(env, ALERT_ENV_VARS.slackWebhook);
  options.alertWebhookUrl ??= firstEnv(env, ALERT_ENV_VARS.webhookUrl);
  options.alertWebhookSecret ??= firstEnv(env, ALERT_ENV_VARS.webhookSecret);
  options.alertPagerdutyRoutingKey ??= firstEnv(env, ALERT_ENV_VARS.pagerdutyRoutingKey);
  options.alertPagerdutyEventsUrl ??= firstEnv(env, ALERT_ENV_VARS.pagerdutyEventsUrl);
  options.alertConfigPath ??= firstEnv(env, ALERT_ENV_VARS.config);

  if (options.alertCooldownMs === null) {
    const raw = firstEnv(env, ALERT_ENV_VARS.cooldown);
    if (raw !== null) {
      options.alertCooldownMs = parseAlertCooldown(`$${ALERT_ENV_VARS.cooldown}`, raw);
    }
  }
  if (options.alertSeverity === null) {
    const raw = firstEnv(env, ALERT_ENV_VARS.severity);
    if (raw !== null) {
      options.alertSeverity = parseSeverityFlag(`$${ALERT_ENV_VARS.severity}`, raw);
    }
  }
  if (options.alertPagerdutyMinSeverity === null) {
    const raw = firstEnv(env, ALERT_ENV_VARS.pagerdutyMinSeverity);
    if (raw !== null) {
      options.alertPagerdutyMinSeverity = parseSeverityFlag(
        `$${ALERT_ENV_VARS.pagerdutyMinSeverity}`,
        raw,
      );
    }
  }
}

function repositoryFallbackFromEnv(
  env: Readonly<Record<string, string | undefined>>,
): string | null {
  const fromEnv = env['GITHUB_REPOSITORY']?.trim();
  if (fromEnv === undefined || fromEnv === '') {
    return null;
  }

  const appId = env[GITHUB_APP_ENV_VARS.appId]?.trim();
  const githubToken = env[GITHUB_PERSONAL_TOKEN_ENV_VARS.githubToken]?.trim();
  const ghToken = env[GITHUB_PERSONAL_TOKEN_ENV_VARS.ghToken]?.trim();
  const hasCredentialSignal =
    (appId !== undefined && appId !== '') ||
    (githubToken !== undefined && githubToken !== '') ||
    (ghToken !== undefined && ghToken !== '');

  return hasCredentialSignal ? fromEnv : null;
}
