import {
  createAlertFetch,
  createFileAlertStateStore,
  createNotifiers,
  hasAlertChannels,
  processAlertTick,
} from '@redis-detective/alerts';
import type { AlertFetch, AlertStateStore, AlertWait } from '@redis-detective/alerts';
import { NotImplementedError } from '@redis-detective/core';
import type { RedisSnapshot } from '@redis-detective/core';
import type { EvidenceOptions } from '@redis-detective/core';
import {
  FindCandidateCommitsError,
  GitHubApiError,
  GitHubAuthConfigError,
  GitHubAuthError,
  GitHubRateLimitError,
  GitHubRepositoryRefError,
  parseRepositoryRef,
} from '@redis-detective/github-integration';
import type {
  GitHubCommitSource,
  GitHubFetch,
  GitHubRepositoryRef,
} from '@redis-detective/github-integration';
import type { LlmClient } from '@redis-detective/core';

import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { CLI_NAME, CLI_VERSION, HELP_ALL_TEXT, HELP_TEXT } from './cli-usage.js';
import {
  TEST_ALERT_DEPRECATION,
  WATCH_CLI_ALERTING_DEPRECATION,
} from './cli-alerting-deprecation.js';
import { DEFAULT_COMMIT_LOOKBACK_HOURS } from './commit-lookup-defaults.js';
import {
  RedisConnectionError,
  RedisReplyTimeoutError,
  createRedisClient,
} from './create-redis-client.js';
import type { RedisConnection } from './create-redis-client.js';
import { createGitHubCommitSource } from './create-github-commit-source.js';
import type { ReadGhAuthToken } from './create-github-commit-source.js';
import { createLlmClientFromEnv } from './create-llm-client-from-env.js';
import { evaluateCiGate, hasCiGateThresholds } from '@redis-detective/core';
import type { CiGateResult } from '@redis-detective/core';
import { EXIT_CODES } from './exit-codes.js';
import type { ExitCode } from './exit-codes.js';
import { formatWatchAlertBanner } from './format-watch-alert-banner.js';
import { CliUsageError, parseCliArgs } from './parse-cli-args.js';
import type { CliOptions } from './parse-cli-args.js';
import { StoredSnapshotError } from '@redis-detective/core';
import { redactRedisUrl } from './redact-redis-url.js';
import { redisFailureHint } from './redis-error-hints.js';
import { applyRedisPassword, readPasswordFromStdin } from './redis-url-password.js';
import { resolveAlertConfig } from './resolve-alert-config.js';
import { runTestAlert } from './run-test-alert.js';
import { renderJsonDiagnosis } from './render-json-diagnosis.js';
import { renderJsonReport } from './render-json-report.js';
import { renderMarkdownDiagnosis } from './render-markdown-diagnosis.js';
import { renderMarkdownReport } from './render-markdown-report.js';
import { renderTextDiagnosis } from './render-text-diagnosis.js';
import { renderTextReport } from './render-text-report.js';
import { renderDiagnosisSummary, renderHealthSummary } from './render-text-summary.js';
import { runDiagnosis } from './run-diagnosis.js';
import type { RunDiagnosisRequest } from './run-diagnosis.js';
import { runHealthCheck } from './run-health-check.js';
import {
  DEFAULT_PUSH_MAX_AGE_MS,
  DEFAULT_PUSH_MAX_BYTES,
  DEFAULT_PUSH_STATE_FILE_NAME,
} from './push-defaults.js';
import { pushCandidateFromSnapshot, pushCandidatesFromStore } from './push-snapshots.js';
import type { FetchLike, PushResult, PushTarget } from './push-snapshots.js';
import { createFilePushStateStore } from './push-state-store.js';
import type { PushStateStore } from './push-state-store.js';
import { runSnapshotPush } from './run-snapshot-push.js';
import type { SnapshotPushReport } from './run-snapshot-push.js';
import { runWatch } from './run-watch.js';
import type { WatchDeps } from './run-watch.js';
import { createFileSnapshotStore } from './snapshot-store.js';
import type { SnapshotStore } from './snapshot-store.js';
import { DEFAULT_WATCH_INTERVAL_MS } from './watch-defaults.js';
import { resolveMcpSnapshotsBase } from './mcp/resolve-mcp-snapshots-base.js';
import { runMcpServer } from './mcp/run-mcp-server.js';

export interface MainStreams {
  writeOut(text: string): void;
  writeError(text: string): void;
}

/** Opens a connection to the target instance. Overridden in tests. */
export type ConnectToRedis = (
  redisUrl: string,
  connectTimeoutMs: number,
  /**
   * Sampling budget passed through to the real driver. Fakes ignore it. `undefined` leaves the
   * sampler default. Clamped inside `createRedisClient` by `resolveSamplerOptions`.
   */
  replyTimeoutMs?: number,
) => Promise<RedisConnection>;

/** Opens the snapshot directory. Overridden in tests with an in-memory store. */
export type OpenSnapshotStore = (directory: string) => SnapshotStore;

/**
 * Builds the GitHub read surface for a repository. Overridden in tests with a fake so the command
 * never reaches the network. Production authenticates via GitHub App (preferred) or personal
 * token / `gh` fallback.
 */
export type CreateCommitSource = (repository: GitHubRepositoryRef) => Promise<GitHubCommitSource>;

export interface MainContext {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly streams: MainStreams;
  readonly now: () => Date;
  /**
   * Injected so the whole command can be exercised against a fake instance. Without this seam a
   * `main` test would have to open a real socket, and no unit test in this repo may reach the
   * network.
   */
  readonly connect?: ConnectToRedis;
  /**
   * Injected so diagnosis can be exercised without touching the filesystem. Production uses a
   * directory of JSON files.
   */
  readonly openSnapshotStore?: OpenSnapshotStore;
  /**
   * Injected so diagnosis can be exercised without GitHub credentials or a live API. Production
   * uses App credentials when complete, otherwise `gh` / `GITHUB_TOKEN` / `GH_TOKEN`.
   */
  readonly createCommitSource?: CreateCommitSource;
  /**
   * Injected so personal-token discovery never shells out to `gh` in tests. Production defaults
   * to `gh auth token`.
   */
  readonly readGhAuthToken?: ReadGhAuthToken;
  /**
   * Injected so `--password-stdin` does not read the test runner's stdin.
   * Production reads stdin once. The password is never written to a stream.
   */
  readonly readStdinPassword?: () => Promise<string>;
  /**
   * Injected so a diagnosis can authenticate to GitHub without reaching the network.
   * Production uses `globalThis.fetch`.
   */
  readonly githubFetch?: GitHubFetch;
  /**
   * Injected so diagnosis can be exercised without a language-model provider. Production
   * constructs one from `LLM_API_KEY` when set.
   */
  readonly llmClient?: LlmClient;
  /**
   * Aborted when the user interrupts the process. Only `watch` consults it; without one, `watch`
   * samples until the process is killed. `bin.ts` is the only place that maps a signal onto this.
   */
  readonly stopSignal?: AbortSignal;
  /** Injected so `watch` can be exercised without real timers. Production waits on the clock. */
  readonly watchDeps?: WatchDeps;
  /**
   * Injected so alerts never reach Slack / PagerDuty from a unit test. Production wraps
   * `globalThis.fetch`.
   */
  readonly alertFetch?: AlertFetch;
  readonly alertWait?: AlertWait;
  readonly openAlertStateStore?: (path: string) => AlertStateStore;
  /** Injected so `push` / `watch --push` never reach the network in tests. */
  readonly fetch?: FetchLike;
  /** Injected so push state can be exercised without a file next to the snapshot directory. */
  readonly openPushStateStore?: (path: string) => PushStateStore;
  /**
   * Working directory used to resolve the MCP snapshots base when `--snapshots` is omitted.
   * Production passes `process.cwd()` from `bin.ts`. Tests may omit it.
   */
  readonly cwd?: string;
}

const DEFAULT_CONNECT_TIMEOUT_MS = 5_000;

function writeCliText(
  command: CliOptions['command'],
  streams: MainStreams,
  text: string,
): void {
  if (command === 'mcp') {
    streams.writeError(text);
    return;
  }
  streams.writeOut(text);
}

async function runMcpCommand(context: MainContext, options: CliOptions): Promise<ExitCode> {
  const snapshotsDir = resolveMcpSnapshotsBase({
    snapshotDirectory: options.snapshotDirectory,
    cwd: context.cwd ?? '.',
  });
  try {
    await runMcpServer({
      snapshotsDir,
      defaultRedisUrl: options.redisUrl,
      writeError: (text) => {
        context.streams.writeError(text);
      },
      now: context.now,
      ...(context.connect === undefined ? {} : { connect: context.connect }),
      ...(context.stopSignal === undefined ? {} : { stopSignal: context.stopSignal }),
    });
    return EXIT_CODES.ok;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    context.streams.writeError(`${message}\n`);
    return EXIT_CODES.unexpectedError;
  }
}

function resolvedLlmClient(context: MainContext): LlmClient | null {
  if (context.llmClient !== undefined) {
    return context.llmClient;
  }
  return createLlmClientFromEnv(context.env, (url, init) => globalThis.fetch(url, init));
}

/**
 * The CLI entry point, as a plain function returning an exit code.
 *
 * Deliberately does not call `process.exit` and does not touch `process.argv` or `process.env`
 * directly — `bin.ts` supplies those. That keeps the whole command testable in-process.
 */
export async function main(context: MainContext): Promise<ExitCode> {
  const { streams } = context;

  let options: CliOptions;
  try {
    options = parseCliArgs(context.argv, context.env);
  } catch (error) {
    if (error instanceof CliUsageError) {
      streams.writeError(`${error.message}\n`);
      return EXIT_CODES.usageError;
    }
    throw error;
  }

  if (options.helpAll) {
    writeCliText(options.command, streams, HELP_ALL_TEXT);
    return EXIT_CODES.ok;
  }

  if (options.help) {
    writeCliText(options.command, streams, HELP_TEXT);
    return EXIT_CODES.ok;
  }

  if (options.version) {
    writeCliText(options.command, streams, `${CLI_NAME} ${CLI_VERSION}\n`);
    return EXIT_CODES.ok;
  }

  const withPassword = await applyRedisPassword(
    options,
    context.env,
    context.readStdinPassword ?? readPasswordFromStdin,
  );
  if (withPassword.ok === false) {
    streams.writeError(withPassword.message);
    return EXIT_CODES.usageError;
  }
  options = withPassword.options;

  if (options.summary && options.outputFormat !== 'text') {
    streams.writeError('--summary applies to text output only.\n');
    return EXIT_CODES.usageError;
  }

  if (options.command === 'mcp') {
    return runMcpCommand(context, options);
  }

  if (options.command === 'watch') {
    return runWatchCommand(context, options);
  }

  if (options.command === 'push') {
    return runPushCommand(context, options);
  }

  if (options.push) {
    streams.writeError(
      `--push requires the watch subcommand, or use ${CLI_NAME} push --snapshots <dir>.\nRun ${CLI_NAME} --help for usage.\n`,
    );
    return EXIT_CODES.usageError;
  }

  if (options.command === 'test-alert') {
    return runTestAlertCommand(context, options);
  }

  if (gateFlagsRequireSnapshots(options) && options.snapshotDirectory === null) {
    context.streams.writeError(
      `CI gate flags (--fail-on-*, --warn-only) require --snapshots so there is a baseline to compare.\nRun ${CLI_NAME} --help for usage.\n`,
    );
    return EXIT_CODES.usageError;
  }

  if (options.intervalMs !== null) {
    streams.writeError(
      `--interval requires the watch subcommand: ${CLI_NAME} watch --url redis://host:port --snapshots <dir>.\nRun ${CLI_NAME} --help for usage.\n`,
    );
    return EXIT_CODES.usageError;
  }

  const snapshotDirectory = options.snapshotDirectory;
  const wantsDiagnosis = snapshotDirectory !== null;

  if (options.repository !== null && !wantsDiagnosis) {
    streams.writeError(
      `--repo requires --snapshots so there is a growth window to search.\nRun ${CLI_NAME} --help for usage.\n`,
    );
    return EXIT_CODES.usageError;
  }

  if (options.lookbackHours !== null && options.repository === null) {
    streams.writeError(`--lookback-hours requires --repo.\nRun ${CLI_NAME} --help for usage.\n`);
    return EXIT_CODES.usageError;
  }

  if (options.redisUrl === null && !wantsDiagnosis) {
    streams.writeError(
      `No Redis URL supplied. Pass --url redis://host:port or set REDIS_URL.\nRun ${CLI_NAME} --help for usage.\n`,
    );
    return EXIT_CODES.usageError;
  }

  if (wantsDiagnosis) {
    return runDiagnosisCommand(context, options, snapshotDirectory);
  }

  if (options.redisUrl === null) {
    streams.writeError(
      `No Redis URL supplied. Pass --url redis://host:port or set REDIS_URL.\nRun ${CLI_NAME} --help for usage.\n`,
    );
    return EXIT_CODES.usageError;
  }

  return runHealthCheckCommand(context, options, options.redisUrl);
}

async function runHealthCheckCommand(
  context: MainContext,
  options: CliOptions,
  redisUrl: string,
): Promise<ExitCode> {
  const { streams } = context;
  const target = redactRedisUrl(redisUrl);
  const connected = await openConnection(context, redisUrl, target, options.timeoutMs);
  if (connected.ok === false) {
    return connected.exitCode;
  }

  try {
    const report = await runHealthCheck({
      client: connected.connection.client,
      target,
      sampleSize: options.sampleSize,
      timeoutMs: options.timeoutMs,
      memorySamples: options.memorySamples,
      databases: options.databases,
      redactKeys: options.redactKeys,
      generatedAt: context.now().toISOString(),
    });

    const rendered =
      options.outputFormat === 'json'
        ? renderJsonReport(report)
        : options.outputFormat === 'markdown'
          ? renderMarkdownReport(report)
          : options.summary
            ? renderHealthSummary(report)
            : renderTextReport(report);
    streams.writeOut(rendered);
    await writeJsonSideChannel(options.writeJsonPath, renderJsonReport(report));
    return EXIT_CODES.ok;
  } catch (error) {
    return reportCaughtError(streams, error, redisUrl);
  } finally {
    await connected.connection.close();
  }
}

/**
 * `watch`: keep sampling into a snapshot directory until interrupted.
 *
 * Both requirements are hard rather than defaulted. Without `--snapshots` every sample would be
 * discarded, which is the one thing watching is for; without `--url` there is nothing to sample,
 * and an offline watch would print the same stored series forever. `--json` is refused rather than
 * ignored, because a caller piping JSON would otherwise silently receive prose.
 */
async function runWatchCommand(context: MainContext, options: CliOptions): Promise<ExitCode> {
  const { streams } = context;
  const snapshotDirectory = options.snapshotDirectory;

  if (snapshotDirectory === null) {
    streams.writeError(
      `watch requires --snapshots <dir> to accumulate samples in.\nRun ${CLI_NAME} --help for usage.\n`,
    );
    return EXIT_CODES.usageError;
  }
  if (options.redisUrl === null) {
    streams.writeError(
      `watch needs a live instance to sample. Pass --url redis://host:port or set REDIS_URL.\nRun ${CLI_NAME} --help for usage.\n`,
    );
    return EXIT_CODES.usageError;
  }
  if (options.outputFormat !== 'text') {
    streams.writeError(
      `watch prints one line per sample, so --format / --json do not apply. Run ${CLI_NAME} --snapshots ${snapshotDirectory} --json for a machine-readable diagnosis.\n`,
    );
    return EXIT_CODES.usageError;
  }
  if (options.writeJsonPath !== null) {
    streams.writeError(
      `watch prints one line per sample, so --write-json does not apply. Run ${CLI_NAME} --snapshots ${snapshotDirectory} --write-json <file> for a one-shot diagnosis.\n`,
    );
    return EXIT_CODES.usageError;
  }
  if (options.warnOnly) {
    streams.writeError(
      `watch does not take --warn-only. Use --alert-severity and channel routing instead.\n`,
    );
    return EXIT_CODES.usageError;
  }

  let pushTarget: PushTarget | null = null;
  if (options.push) {
    const resolved = resolvePushTarget(options);
    if (resolved.ok === false) {
      streams.writeError(resolved.message);
      return EXIT_CODES.usageError;
    }
    pushTarget = resolved.target;
  }

  const openStore = context.openSnapshotStore ?? createFileSnapshotStore;
  const store = openStore(snapshotDirectory);
  const target = redactRedisUrl(options.redisUrl);
  const connected = await openConnection(context, options.redisUrl, target, options.timeoutMs);
  if (connected.ok === false) {
    return connected.exitCode;
  }

  let alertSetup: ReturnType<typeof resolveAlertConfig>;
  try {
    alertSetup = resolveAlertConfig({
      options,
      env: context.env,
      snapshotDirectory,
    });
  } catch (error) {
    if (error instanceof CliUsageError) {
      streams.writeError(`${error.message}\n`);
      return EXIT_CODES.usageError;
    }
    throw error;
  }

  const alertConfig = alertSetup.config;
  if (alertConfig.rules.length > 0 || hasAlertChannels(alertConfig.channels)) {
    streams.writeError(`${WATCH_CLI_ALERTING_DEPRECATION}\n`);
  }
  const alertFetch =
    context.alertFetch ?? createAlertFetch((url, init) => globalThis.fetch(url, init));
  const openAlertStore = context.openAlertStateStore ?? createFileAlertStateStore;
  const alertStateStore =
    alertConfig.stateFile === null ? null : openAlertStore(alertConfig.stateFile);
  const notifiers = createNotifiers({
    config: alertConfig,
    fetchImpl: alertFetch,
    ...(context.alertWait === undefined ? {} : { wait: context.alertWait }),
  });
  const fetchImpl = context.fetch ?? globalThis.fetch.bind(globalThis);
  const activePush = pushTarget;
  const pushState = activePush === null ? null : openPushState(context, snapshotDirectory, options);

  try {
    await runWatch(
      {
        store,
        client: connected.connection.client,
        target,
        intervalMs: options.intervalMs ?? DEFAULT_WATCH_INTERVAL_MS,
        sampleSize: options.sampleSize,
        timeoutMs: options.timeoutMs,
        memorySamples: options.memorySamples,
        databases: options.databases,
        redactKeys: options.redactKeys,
        ...evidenceOptionsField(options),
        repository: options.repository,
        now: context.now,
        stopSignal: context.stopSignal ?? new AbortController().signal,
        writeLine: (line) => {
          streams.writeOut(`${line}\n`);
        },
        extraOpeningLines: formatWatchAlertBanner(alertConfig, alertSetup.configPath),
        ...(activePush === null || pushState === null
          ? {}
          : {
              pushSnapshots: (sampled) =>
                pushOneSnapshot(sampled, activePush, pushState, options, context.now(), fetchImpl),
            }),
        afterTick: async (report) => {
          if (alertConfig.rules.length === 0) {
            return;
          }
          if (alertStateStore === null) {
            return;
          }
          try {
            await processAlertTick({
              host: report.target ?? target,
              occurredAt: report.generatedAt,
              nowMs: Date.parse(report.generatedAt),
              cooldownMs: alertConfig.cooldownMs,
              context: {
                host: report.target ?? target,
                likelyCause:
                  report.explanation.likelyCause === null
                    ? null
                    : {
                        pattern: report.explanation.likelyCause.pattern,
                        description: report.explanation.likelyCause.description,
                      },
                commitHints: report.commitCandidates.map((candidate) => ({
                  sha: candidate.sha,
                  shortSha: candidate.shortSha,
                  message: candidate.message.split('\n')[0] ?? candidate.message,
                })),
              },
              rules: alertConfig.rules,
              snapshots: report.snapshots,
              store: alertStateStore,
              notifiers,
              writeLine: (line) => {
                streams.writeOut(`${line}\n`);
              },
            });
          } catch (error) {
            streams.writeError(
              `alert tick failed; watch continues. ${error instanceof Error ? error.message : String(error)}\n`,
            );
          }
        },
      },
      context.watchDeps,
    );
    return EXIT_CODES.ok;
  } catch (error) {
    return reportCaughtError(streams, error, options.redisUrl);
  } finally {
    await connected.connection.close();
  }
}

async function runPushCommand(context: MainContext, options: CliOptions): Promise<ExitCode> {
  const { streams } = context;
  const snapshotDirectory = options.snapshotDirectory;
  if (snapshotDirectory === null) {
    streams.writeError(`push requires --snapshots <dir>.\nRun ${CLI_NAME} --help for usage.\n`);
    return EXIT_CODES.usageError;
  }
  const resolved = resolvePushTarget(options);
  if (resolved.ok === false) {
    streams.writeError(resolved.message);
    return EXIT_CODES.usageError;
  }
  if (options.outputFormat !== 'text') {
    streams.writeError(`push has no report output, so --format / --json do not apply.\n`);
    return EXIT_CODES.usageError;
  }

  const openStore = context.openSnapshotStore ?? createFileSnapshotStore;
  const store = openStore(snapshotDirectory);
  try {
    const report = await runSnapshotPush({
      target: resolved.target,
      candidates: pushCandidatesFromStore(await store.list(), options.redactKeys),
      stateStore: openPushState(context, snapshotDirectory, options),
      maxBytes: options.pushMaxBytes ?? DEFAULT_PUSH_MAX_BYTES,
      maxAgeMs: options.pushMaxAgeMs ?? DEFAULT_PUSH_MAX_AGE_MS,
      pushAll: options.pushAll,
      now: context.now(),
      fetchImpl: context.fetch ?? globalThis.fetch.bind(globalThis),
    });
    return writePushReport(streams, report);
  } catch (error) {
    return reportCaughtError(streams, error);
  }
}

function resolvePushTarget(
  options: CliOptions,
): { ok: true; target: PushTarget } | { ok: false; message: string } {
  if (options.webUrl === null || options.instanceId === null || options.token === null) {
    return {
      ok: false,
      message: `Push needs --web-url, --instance, and --token (or REDIS_DETECTIVE_WEB_URL, REDIS_DETECTIVE_INSTANCE, and REDIS_DETECTIVE_TOKEN).\nRun ${CLI_NAME} --help for usage.\n`,
    };
  }
  return {
    ok: true,
    target: {
      webUrl: options.webUrl,
      instanceId: options.instanceId,
      token: options.token,
    },
  };
}

function openPushState(
  context: MainContext,
  snapshotDirectory: string,
  options: CliOptions,
): PushStateStore {
  const path = options.pushStateFile ?? join(snapshotDirectory, DEFAULT_PUSH_STATE_FILE_NAME);
  const open = context.openPushStateStore ?? createFilePushStateStore;
  return open(path);
}

async function pushOneSnapshot(
  sampled: RedisSnapshot,
  target: PushTarget,
  stateStore: PushStateStore,
  options: CliOptions,
  now: Date,
  fetchImpl: FetchLike,
): Promise<PushResult> {
  const report = await runSnapshotPush({
    target,
    candidates: [pushCandidateFromSnapshot(sampled, options.redactKeys)],
    stateStore,
    maxBytes: options.pushMaxBytes ?? DEFAULT_PUSH_MAX_BYTES,
    maxAgeMs: options.pushMaxAgeMs ?? DEFAULT_PUSH_MAX_AGE_MS,
    pushAll: options.pushAll,
    now,
    fetchImpl,
  });
  return pushResultFromReport(report);
}

function pushResultFromReport(report: SnapshotPushReport): PushResult {
  const text = [report.summary, ...report.details].filter((line) => line !== '').join('\n');
  if (report.ok) {
    return { ok: true, message: text };
  }
  return { ok: false, status: report.status, message: text };
}

function writePushReport(streams: MainStreams, report: SnapshotPushReport): ExitCode {
  if (report.ok) {
    streams.writeOut(`${report.summary}\n`);
    return EXIT_CODES.ok;
  }
  streams.writeError(`${report.summary}\n`);
  for (const line of report.details) {
    streams.writeError(`${line}\n`);
  }
  return EXIT_CODES.unexpectedError;
}

async function runTestAlertCommand(context: MainContext, options: CliOptions): Promise<ExitCode> {
  const { streams } = context;
  streams.writeError(`${TEST_ALERT_DEPRECATION}\n`);
  if (options.outputFormat !== 'text') {
    streams.writeError(
      `test-alert prints a short confirmation per channel, so --format / --json do not apply.\n`,
    );
    return EXIT_CODES.usageError;
  }

  let alertSetup: ReturnType<typeof resolveAlertConfig>;
  try {
    alertSetup = resolveAlertConfig({ options, env: context.env });
  } catch (error) {
    if (error instanceof CliUsageError) {
      streams.writeError(`${error.message}\n`);
      return EXIT_CODES.usageError;
    }
    throw error;
  }

  if (!hasAlertChannels(alertSetup.config.channels)) {
    streams.writeError(
      `test-alert needs at least one channel. Pass --alert-slack-webhook, --alert-webhook-url, or --alert-pagerduty-routing-key (or set the matching REDIS_DETECTIVE_* env vars).\n`,
    );
    return EXIT_CODES.usageError;
  }

  const host =
    options.redisUrl === null ? 'redis://<redacted-host>' : redactRedisUrl(options.redisUrl);
  const alertFetch =
    context.alertFetch ?? createAlertFetch((url, init) => globalThis.fetch(url, init));

  try {
    const result = await runTestAlert({
      config: alertSetup.config,
      host,
      fetchImpl: alertFetch,
      ...(context.alertWait === undefined ? {} : { wait: context.alertWait }),
      writeLine: (line) => {
        streams.writeOut(`${line}\n`);
      },
      writeError: (line) => {
        streams.writeError(line);
      },
    });
    return result.failed > 0 ? EXIT_CODES.unexpectedError : EXIT_CODES.ok;
  } catch (error) {
    streams.writeError(`${error instanceof Error ? error.message : String(error)}\n`);
    return EXIT_CODES.usageError;
  }
}

function evidenceOptionsField(options: CliOptions): { readonly evidenceOptions?: EvidenceOptions } {
  if (options.minGrowthBytes === null && options.minGrowthRatio === null) {
    return {};
  }
  return {
    evidenceOptions: {
      ...(options.minGrowthBytes === null ? {} : { minGrowthBytes: options.minGrowthBytes }),
      ...(options.minGrowthRatio === null ? {} : { minGrowthRatio: options.minGrowthRatio }),
    },
  };
}

async function runDiagnosisCommand(
  context: MainContext,
  options: CliOptions,
  snapshotDirectory: string,
): Promise<ExitCode> {
  const openStore = context.openSnapshotStore ?? createFileSnapshotStore;
  const store = openStore(snapshotDirectory);
  const redisUrl = options.redisUrl;
  const target = redisUrl === null ? null : redactRedisUrl(redisUrl);

  const repositoryResult = await resolveRepository(context, options);
  if (repositoryResult.ok === false) {
    return repositoryResult.exitCode;
  }

  const llmClient = resolvedLlmClient(context);

  const request: RunDiagnosisRequest = {
    store,
    generatedAt: context.now().toISOString(),
    target,
    sampleSize: options.sampleSize,
    timeoutMs: options.timeoutMs,
    memorySamples: options.memorySamples,
    databases: options.databases,
    redactKeys: options.redactKeys,
    ...evidenceOptionsField(options),
    repository: repositoryResult.repository,
    lookbackMs: (options.lookbackHours ?? DEFAULT_COMMIT_LOOKBACK_HOURS) * 60 * 60 * 1_000,
    ...(repositoryResult.createCommitSource === undefined
      ? {}
      : { createCommitSource: repositoryResult.createCommitSource }),
    ...(llmClient === null ? {} : { llmClient }),
  };

  if (redisUrl === null) {
    if (context.openSnapshotStore === undefined) {
      const state = await snapshotDirectoryState(snapshotDirectory);
      if (state === 'missing') {
        context.streams.writeError(
          `No snapshot directory at ${snapshotDirectory}. Run with --url first to create it.\n`,
        );
        return EXIT_CODES.usageError;
      }
      if (state === 'empty') {
        context.streams.writeError(
          `No snapshot files (*.snapshot.json) in ${snapshotDirectory}.\n`,
        );
        return EXIT_CODES.usageError;
      }
    }
    return writeDiagnosis(context, options, request);
  }

  const connected = await openConnection(context, redisUrl, target ?? redisUrl, options.timeoutMs);
  if (connected.ok === false) {
    return connected.exitCode;
  }

  try {
    return await writeDiagnosis(context, options, {
      ...request,
      client: connected.connection.client,
    });
  } finally {
    await connected.connection.close();
  }
}

type ResolvedRepository =
  | {
      readonly ok: true;
      readonly repository: GitHubRepositoryRef | null;
      /** Lazily builds the commit source; runDiagnosis calls this only when ≥2 snapshots exist. */
      readonly createCommitSource?: () => Promise<GitHubCommitSource>;
    }
  | { readonly ok: false; readonly exitCode: ExitCode };

function writeGitHubFailureStderr(streams: MainStreams, error: unknown, skipGh: boolean): void {
  if (error instanceof GitHubAuthConfigError) {
    const where = skipGh
      ? 'Credentials are read from the environment (including a .env file in this directory or a parent). `gh auth token` is not consulted because --skip-gh is set.'
      : 'Credentials are read from the environment (including a .env file in this directory or a parent), or from `gh auth token`.';
    streams.writeError(
      `${error.message}\n${where} See README for App setup and the solo fallback.\n`,
    );
    return;
  }
  if (
    error instanceof GitHubAuthError ||
    error instanceof GitHubRateLimitError ||
    error instanceof GitHubApiError ||
    error instanceof FindCandidateCommitsError
  ) {
    streams.writeError(`${error.message}\n`);
  }
}

async function resolveRepository(
  context: MainContext,
  options: CliOptions,
): Promise<ResolvedRepository> {
  if (options.repository === null) {
    return { ok: true, repository: null };
  }

  let repository: GitHubRepositoryRef;
  try {
    repository = parseRepositoryRef(options.repository);
  } catch (error) {
    if (error instanceof GitHubRepositoryRefError) {
      context.streams.writeError(`${error.message}\n`);
      return { ok: false, exitCode: EXIT_CODES.usageError };
    }
    throw error;
  }

  const create =
    context.createCommitSource ??
    ((repo: GitHubRepositoryRef) =>
      createGitHubCommitSource({
        env: context.env,
        repository: repo,
        now: context.now,
        fetchImpl: context.githubFetch ?? ((url, init) => globalThis.fetch(url, init)),
        ...(context.readGhAuthToken === undefined
          ? {}
          : { readGhAuthToken: context.readGhAuthToken }),
        ...(options.skipGh ? { skipGh: true } : {}),
      }));

  return {
    ok: true,
    repository,
    createCommitSource: async () => {
      try {
        return await create(repository);
      } catch (error) {
        writeGitHubFailureStderr(context.streams, error, options.skipGh);
        throw error;
      }
    },
  };
}

async function writeDiagnosis(
  context: MainContext,
  options: CliOptions,
  request: RunDiagnosisRequest,
): Promise<ExitCode> {
  const { streams } = context;
  try {
    const report = await runDiagnosis(request);
    const gate = gateFlagsRequireSnapshots(options)
      ? evaluateCiGate({
          snapshots: report.snapshots,
          thresholds: options.gateThresholds,
          warnOnly: options.warnOnly,
        })
      : null;
    streams.writeOut(renderDiagnosis(options.outputFormat, report, gate, options.summary));
    await writeJsonSideChannel(options.writeJsonPath, renderJsonDiagnosis(report, gate));
    if (gate?.outcome === 'fail') {
      return EXIT_CODES.thresholdExceeded;
    }
    if (report.graph.gaps.some((gap) => gap.kind === 'github-unavailable')) {
      return EXIT_CODES.githubError;
    }
    return EXIT_CODES.ok;
  } catch (error) {
    return reportCaughtError(streams, error, request.target);
  }
}

function gateFlagsRequireSnapshots(options: CliOptions): boolean {
  return options.warnOnly || hasCiGateThresholds(options.gateThresholds);
}

function renderDiagnosis(
  format: CliOptions['outputFormat'],
  report: Parameters<typeof renderTextDiagnosis>[0],
  gate: CiGateResult | null,
  summary: boolean,
): string {
  switch (format) {
    case 'json':
      return renderJsonDiagnosis(report, gate);
    case 'markdown':
      return renderMarkdownDiagnosis(report, gate);
    case 'text':
      return summary ? renderDiagnosisSummary(report) : renderTextDiagnosis(report, gate);
  }
}

async function writeJsonSideChannel(path: string | null, contents: string): Promise<void> {
  if (path === null) {
    return;
  }
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, contents, 'utf8');
}

type OpenedConnection =
  | { readonly ok: true; readonly connection: RedisConnection }
  | { readonly ok: false; readonly exitCode: ExitCode };

async function openConnection(
  context: MainContext,
  redisUrl: string,
  target: string,
  timeoutMs: number | null,
): Promise<OpenedConnection> {
  const connect = context.connect ?? createRedisClient;

  try {
    // The third argument is the sampler budget. The real client starts it again on every
    // command, so a watch tick is not charged for the idle time since the socket opened.
    return {
      ok: true,
      connection: await connect(
        redisUrl,
        DEFAULT_CONNECT_TIMEOUT_MS,
        timeoutMs === null ? undefined : timeoutMs,
      ),
    };
  } catch (error) {
    if (error instanceof NotImplementedError) {
      return { ok: false, exitCode: reportNotImplemented(context.streams, error) };
    }
    if (error instanceof RedisReplyTimeoutError) {
      context.streams.writeError(`${error.message}\n`);
      return { ok: false, exitCode: EXIT_CODES.connectionError };
    }
    if (error instanceof RedisConnectionError) {
      context.streams.writeError(`Could not connect to ${target}: ${error.message}\n`);
      const hint = redisFailureHint(error.message, redisUrl);
      if (hint !== null) {
        context.streams.writeError(`${hint.hint}\n`);
      }
      return { ok: false, exitCode: EXIT_CODES.connectionError };
    }
    throw error;
  }
}

function reportCaughtError(
  streams: MainStreams,
  error: unknown,
  redisUrl: string | null = null,
): ExitCode {
  if (error instanceof NotImplementedError) {
    return reportNotImplemented(streams, error);
  }
  if (error instanceof RedisReplyTimeoutError) {
    streams.writeError(`${error.message}\n`);
    return EXIT_CODES.connectionError;
  }
  if (error instanceof StoredSnapshotError) {
    streams.writeError(`${error.message}\n`);
    return EXIT_CODES.snapshotError;
  }
  if (error instanceof GitHubAuthConfigError) {
    streams.writeError(
      `${error.message}\nCredentials are read from the environment (including a .env file in this directory or a parent), or from \`gh auth token\`. See README for App setup and the solo fallback.\n`,
    );
    return EXIT_CODES.usageError;
  }
  if (error instanceof GitHubRepositoryRefError) {
    streams.writeError(`${error.message}\n`);
    return EXIT_CODES.usageError;
  }
  if (
    error instanceof GitHubAuthError ||
    error instanceof GitHubRateLimitError ||
    error instanceof GitHubApiError ||
    error instanceof FindCandidateCommitsError
  ) {
    streams.writeError(`${error.message}\n`);
    return EXIT_CODES.githubError;
  }
  if (error instanceof Error) {
    const hint = redisFailureHint(error.message, redisUrl);
    if (hint !== null) {
      streams.writeError(`${error.message}\n${hint.hint}\n`);
      return hint.exitCode;
    }
  }
  throw error;
}

async function snapshotDirectoryState(directory: string): Promise<'missing' | 'empty' | 'ready'> {
  try {
    const info = await stat(directory);
    if (!info.isDirectory()) {
      return 'missing';
    }
  } catch {
    return 'missing';
  }
  const names = await readdir(directory);
  return names.some((name) => name.endsWith('.snapshot.json')) ? 'ready' : 'empty';
}

/**
 * Scaffolding lands here. Reports the specific missing piece and exits with a dedicated code, so
 * "not built yet" is never mistaken for "your Redis is fine".
 */
function reportNotImplemented(streams: MainStreams, error: NotImplementedError): ExitCode {
  streams.writeError(
    `${error.message}\nRedis Detective is still scaffolding: ${error.feature} has no implementation yet.\nSee docs/mvp-scope.md for the build order.\n`,
  );
  return EXIT_CODES.notImplemented;
}
