import { SAMPLER_DEFAULTS, SAMPLER_HARD_LIMITS } from '@redis-detective/sampler';

import { DEFAULT_COMMIT_LOOKBACK_HOURS } from './commit-lookup-defaults.js';
import { readCliVersion } from './read-cli-version.js';
import { DEFAULT_WATCH_INTERVAL_MS, MIN_WATCH_INTERVAL_MS } from './watch-defaults.js';

export const CLI_NAME = 'redis-detective';

export const CLI_VERSION = readCliVersion();

const HELP_POINTER = 'Deprecated alerting flags: see --help-all (removal planned for 0.8 / 1.0)\n';

export const HELP_TEXT = `${CLI_NAME} — Redis Memory Health Check

Read-only. No signup required. Samples your instance and reports what is using memory.
Pass --snapshots to save each sample and, on later runs, name the pattern responsible
for growth. Pass --repo to list commits in that window (candidates, not causes).

Usage
  ${CLI_NAME} --url redis://localhost:6379
  ${CLI_NAME} --url redis://localhost:6379 --summary
  ${CLI_NAME} --url redis://localhost:6379 --json > report.json
  ${CLI_NAME} --url redis://localhost:6379 --snapshots ./snaps
  ${CLI_NAME} --snapshots ./snaps
  ${CLI_NAME} --snapshots ./snaps --format markdown
  ${CLI_NAME} --snapshots ./snaps --fail-on-ttl-drop 20 --fail-on-growth-percent 25
  ${CLI_NAME} --snapshots ./snaps --repo owner/repo
  ${CLI_NAME} watch --url redis://localhost:6379 --snapshots ./snaps --interval 15m
  ${CLI_NAME} push --snapshots ./snaps --web-url https://app.example.com --instance <id> --token <token>
  ${CLI_NAME} watch --url redis://localhost:6379 --snapshots ./snaps --push --web-url https://app.example.com --instance <id> --token <token>
  ${CLI_NAME} mcp --snapshots ./redis-detective-snapshots

Commands
  (none)       Sample once. With --snapshots, diagnose growth against saved samples.
  watch        Sample on --interval into --snapshots and print one line per sample.
               Requires --url and --snapshots. Ctrl-C stops after the sample in flight.
               Does not look up commits. Sampling and watch --push are not deprecated.
  push         Upload *.snapshot.json files to redis-detective-web. No Redis connection.
  mcp          Local stdio MCP server. stdout is JSON-RPC only. Optional --snapshots
               (or REDIS_DETECTIVE_SNAPSHOTS_DIR) and --url (or REDIS_URL).

Options
  -u, --url <url>         Redis URL. Defaults to $REDIS_URL. A password in the URL wins
                          over $REDIS_PASSWORD and --password-stdin.
      --password-stdin    Read the password from stdin when the URL has none. Never printed.
      --json              JSON report. Same as --format json.
      --summary           Text only, at most 15 lines. Default output is unchanged.
      --format <name>     text (default), json, or markdown. Markdown omits example keys.
      --write-json <file> Also write JSON to a file. Stdout still follows --format.
      --sample-size <n>   Keys to sample (default ${String(SAMPLER_DEFAULTS.maxSampledKeys)}, ceiling ${String(SAMPLER_HARD_LIMITS.maxSampledKeys)}).
      --timeout <ms>      Sampling budget in ms (default ${String(SAMPLER_DEFAULTS.maxDurationMs)}, ceiling ${String(SAMPLER_HARD_LIMITS.maxDurationMs)}).
                          A Redis that stops replying ends the run after this timeout.
      --memory-samples <n>
                          MEMORY USAGE SAMPLES (default ${String(SAMPLER_DEFAULTS.memoryUsageSamples)}, ceiling ${String(SAMPLER_HARD_LIMITS.maxMemoryUsageSamples)}).
      --interval <dur>    Watch interval (45s, 15m, 2h, or seconds). Minimum ${String(MIN_WATCH_INTERVAL_MS / 1_000)}s, default ${String(DEFAULT_WATCH_INTERVAL_MS / 60_000)}m.
      --push              After each watch sample, upload it to redis-detective-web.
      --push-all          Also upload snapshots this instance has already accepted.
      --push-max-bytes <n>
                          Max upload body in bytes. Default 4194304 (4 MiB).
      --push-max-age <dur>
                          Skip snapshots older than this. Default 30d. 0 uploads every age.
      --push-state-file <file>
                          Where accepted snapshot ids are recorded.
      --web-url <url>     redis-detective-web origin (or REDIS_DETECTIVE_WEB_URL).
      --instance <id>     Instance id (or REDIS_DETECTIVE_INSTANCE).
      --token <token>     Push token (or REDIS_DETECTIVE_TOKEN).
      --databases <list>  Database indexes to sample (default 0).
      --no-redact-keys    Print real example key names. Default is redacted.
      --snapshots <dir>   Save this sample and diagnose against previous samples.
      --min-growth-bytes <n>
                          Memory finding floor in bytes. Default 8 MiB. Also needs the ratio.
      --min-growth-ratio <fraction>
                          Memory finding floor as a fraction. Default 0.02.
      --repo <owner/repo> List candidate commits in the growth window. Not causes.
      --skip-gh           Do not consult gh auth token.
      --lookback-hours <n>
                          Hours before the window to search (default ${String(DEFAULT_COMMIT_LOOKBACK_HOURS)}).
      --fail-on-growth-percent <n>
                          Exit 7 when estimated bytes grow by more than n percent.
      --fail-on-growth-bytes <n>
                          Exit 7 when estimated bytes grow by more than n bytes.
      --fail-on-ttl-drop <n>
                          Exit 7 when TTL coverage drops by more than n points.
      --fail-on-new-untimed-patterns
                          Exit 7 when a pattern first appears with no TTL.
      --warn-only         Print crossed thresholds and still exit 0.
  -h, --help              Show this help.
      --help-all          Show deprecated alerting flags as well.
  -V, --version           Show the version.

Safety
  Commands issued: INFO, DBSIZE, SCAN, TYPE, PTTL, MEMORY USAGE, and SELECT, plus HELLO
  and CLIENT SETINFO from the driver. This tool never runs KEYS. Bounds: key count, scan
  passes, sample rate, and a wall-clock deadline. Read-only and bounded; prefer a replica
  for large instances.

${HELP_POINTER}`;

export const HELP_ALL_TEXT = `${CLI_NAME} — Redis Memory Health Check

Read-only. No signup required. Samples your instance and reports what is using memory.
Pass --snapshots to save each sample and, on later runs, name the pattern responsible
for growth. Pass --repo to list commits in that window (GitHub App preferred; gh/token
fallback; optional).
If LLM_API_KEY is set, the diagnosis paragraph is worded by a model from the evidence
only; otherwise a template is used. No API key is required.

Usage
  ${CLI_NAME} [options]
  ${CLI_NAME} --url redis://localhost:6379
  ${CLI_NAME} --url redis://localhost:6379 --json > report.json
  ${CLI_NAME} --url redis://localhost:6379 --snapshots ./snaps
  ${CLI_NAME} --snapshots ./snaps
  ${CLI_NAME} --snapshots ./snaps --format markdown
  ${CLI_NAME} --snapshots ./snaps --fail-on-ttl-drop 20 --fail-on-growth-percent 25
  ${CLI_NAME} --snapshots ./snaps --repo owner/repo
  ${CLI_NAME} watch --url redis://localhost:6379 --snapshots ./snaps --interval 15m
  ${CLI_NAME} watch --url redis://localhost:6379 --snapshots ./snaps --fail-on-ttl-drop 20 --alert-slack-webhook "$REDIS_DETECTIVE_SLACK_WEBHOOK"
  ${CLI_NAME} test-alert --alert-slack-webhook "$REDIS_DETECTIVE_SLACK_WEBHOOK"   # deprecated
  ${CLI_NAME} push --snapshots ./snaps --web-url https://app.example.com --instance <id> --token <token>
  ${CLI_NAME} watch --url redis://localhost:6379 --snapshots ./snaps --push --web-url https://app.example.com --instance <id> --token <token>
  ${CLI_NAME} mcp --snapshots ./redis-detective-snapshots

Commands
  (none)                  Sample once, and with --snapshots diagnose growth against the samples
                          already in the directory. The command that prints a full report.
  watch                   Keep sampling on --interval, saving each sample to --snapshots and
                          printing one line per sample rather than the report, which would
                          flood a terminal over a long session. Requires --url and --snapshots.
                          Ctrl-C stops after the sample in flight and prints a short summary.
                          Coverage of a large key space grows by accumulating bounded samples
                          over time; it is not a reason to raise --timeout.
                          Candidate commits are never looked up while watching, even with
                          --repo, so a session makes no GitHub requests. Run the plain command
                          afterwards on the same --snapshots directory for the full diagnosis
                          and for candidate commits.
                          When --fail-on-* (or an alert config file) is set, each tick reuses
                          the same threshold comparison as the CI gate. A breach notifies the
                          configured channels once, then stays quiet until --alert-cooldown
                          elapses or the condition clears (resolve). CLI channel delivery
                          (Slack / webhook / PagerDuty) is deprecated in 0.7.x and planned for
                          removal in 0.8 / 1.0; prefer redis-detective-web for hosted alerting.
                          Sampling and watch --push are not deprecated.
                          With --push, upload the snapshot just taken to redis-detective-web
                          after each sample (private Redis path). A failed upload is reported
                          and the next sample still runs; redis-detective push sends anything
                          that was not accepted.
  push                    Upload *.snapshot.json files in --snapshots that this web instance
                          has not already accepted. Each request stays within --push-max-bytes
                          (default 4 MiB, including multipart overhead). Snapshots older than
                          --push-max-age (default 30d) are skipped, because the hosted app
                          drops them. Requires --web-url, --instance, and --token (or
                          REDIS_DETECTIVE_WEB_URL / REDIS_DETECTIVE_INSTANCE /
                          REDIS_DETECTIVE_TOKEN). No Redis connection is opened.
  test-alert              Deprecated in 0.7.x (removal planned for 0.8 / 1.0). Prefer the
  alerts test             redis-detective-web test-alert. Still sends one sample notification
                          per configured channel so a webhook can be verified without waiting
                          for a real breach. Same flags as watch for channels. Does not
                          sample Redis.
  mcp                     Local stdio MCP server for the same read-only sample, snapshot,
                          diagnosis, and CI-gate checks. stdout is reserved for JSON-RPC;
                          diagnostics go to stderr. Optional --snapshots <dir> (falls back
                          to REDIS_DETECTIVE_SNAPSHOTS_DIR, then ./redis-detective-snapshots)
                          and --url (falls back to REDIS_URL). Prefer REDIS_URL in the MCP
                          client environment rather than pasting a URL into chat.

Options
  -u, --url <url>         Redis connection URL. Defaults to $REDIS_URL.
                          A password in the URL wins over $REDIS_PASSWORD and --password-stdin.
      --password-stdin    Read the password from stdin when the URL has none. Never printed.
                          REDIS_PASSWORD is used first when it is set.
      --json              Emit a machine-readable JSON report instead of text.
                          Same as --format json.
      --summary           Text only, at most 15 lines: headline, top 3 patterns,
                          a named cause when there is one, and one next step.
                          The default report is unchanged.
      --format <name>     text (default), json, or markdown. Markdown is for GitHub
                          job summaries and PR comments; it never prints example keys.
      --write-json <file> Also write the JSON report to a file. Stdout still follows
                          --format, so CI can keep Markdown on stdout and JSON on disk
                          from a single sample.
      --sample-size <n>   Keys to sample. Clamped to a safe ceiling (default 1000).
      --timeout <ms>      Wall-clock budget for sampling, in milliseconds. Clamped to a safe
                          ceiling of ${String(SAMPLER_HARD_LIMITS.maxDurationMs)} (default 10000).
                          A Redis that stops replying ends the run after this timeout.
      --memory-samples <n>
                          SAMPLES for MEMORY USAGE on nested values. Clamped to a safe ceiling
                          of ${String(SAMPLER_HARD_LIMITS.maxMemoryUsageSamples)} (default ${String(SAMPLER_DEFAULTS.memoryUsageSamples)}). Lower is cheaper per key but gives less precise
                          byte estimates on large hashes, lists and sorted sets — worth lowering
                          when big values are exhausting the --timeout budget on few keys.
      --interval <dur>    Time between watch samples: 45s, 15m, 2h, or a plain number of
                          seconds. At least ${String(MIN_WATCH_INTERVAL_MS / 1_000)}s, default ${String(DEFAULT_WATCH_INTERVAL_MS / 60_000)}m. Requires the watch command.
      --push              After each watch sample, upload that snapshot to
                          redis-detective-web. A failed upload does not stop the watch.
                          Requires --web-url, --instance, and --token (or their env vars).
      --push-all          With push, also upload snapshots this web instance has already
                          accepted. Snapshots older than --push-max-age are still skipped.
      --push-max-bytes <n>
                          Largest body, in bytes, of one upload request, including multipart
                          overhead. Default 4194304 (4 MiB), under the 4.5 MiB limit of a
                          hosted redis-detective-web function. A single snapshot larger than
                          this is named and not sent.
      --push-max-age <dur>
                          Skip snapshots older than this. Default 30d, matching hosted
                          retention. 0 uploads every age. Accepts 30d, 12h, 45m, or a bare
                          number of seconds.
      --push-state-file <file>
                          Where accepted snapshot ids are recorded, per web URL and instance,
                          so a later push does not send them again. Default:
                          <snapshots>/.redis-detective-push.json.
      --web-url <url>     Origin of redis-detective-web (or REDIS_DETECTIVE_WEB_URL).
      --instance <id>     Instance id on the web app (or REDIS_DETECTIVE_INSTANCE).
      --token <token>     Instance push token from the web app (or REDIS_DETECTIVE_TOKEN).
      --databases <list>  Comma-separated database indexes to sample (default 0).
      --no-redact-keys    Print real example key names. By default they are replaced with a
                          placeholder, because key names often embed user ids or email
                          addresses. \`--redact-keys\` is accepted and is the default.
      --snapshots <dir>   Save this sample and diagnose growth against previous samples in the
                          directory. With no --url, diagnose from stored snapshots only — no
                          Redis connection is opened.
      --min-growth-bytes <n>
                          Absolute floor for a memory finding, in bytes. Default 8 MiB.
                          A finding must also clear --min-growth-ratio.
      --min-growth-ratio <fraction>
                          Relative floor for a memory finding, as a fraction of the starting
                          stored size. Default 0.02 (2%). The same pair qualifies a one-interval
                          step and a sustained rise.
      --repo <owner/repo> GitHub repository to search for candidate commits in the growth
                          window (recommended second step after a Redis Cause). Requires
                          --snapshots; reuse the same snapshot directory as the Redis-only pass.
                          Prefer the repo that writes the attributed key pattern. Defaults to
                          $GITHUB_REPOSITORY when a GitHub credential signal is also present
                          (GITHUB_APP_ID and/or GITHUB_TOKEN / GH_TOKEN; CI footnote).
                          Preferred auth is a GitHub App (GITHUB_APP_ID,
                          GITHUB_APP_INSTALLATION_ID, and a private key). Solo fallback: gh auth
                          token, or GITHUB_TOKEN / GH_TOKEN. Credentials come from the environment
                          (including a .env file) or from gh. Install an App with Contents: Read
                          and Pull requests: Read; no webhooks needed. Commits listed are
                          candidates, not causes. Lookup runs only with two or more snapshots and
                          when the window shows memory growth; a flat series skips GitHub (exit 0).
                          If GitHub fails when candidates were expected, the Redis diagnosis still
                          prints (exit 6).
      --skip-gh           Do not consult \`gh auth token\`. Personal credentials are then
                          GITHUB_TOKEN / GH_TOKEN only. REDIS_DETECTIVE_SKIP_GH=1 is the
                          same switch. A complete GitHub App environment is unchanged.
      --lookback-hours <n>
                          Hours before the growth window to include in the commit search
                          (default ${String(DEFAULT_COMMIT_LOOKBACK_HOURS)}, i.e. ${String(DEFAULT_COMMIT_LOOKBACK_HOURS / 24)} days). Widen when deploys are rarer. Requires --repo.
      --fail-on-growth-percent <n>
                          Exit 7 when a compared pattern's estimated bytes grow by more
                          than n percent. Requires --snapshots. When --fail-on-growth-bytes
                          is also set, both must be exceeded (a 2 KB pattern doubling is
                          not a memory incident).
      --fail-on-growth-bytes <n>
                          Exit 7 when a compared pattern's estimated bytes grow by more
                          than n bytes. Requires --snapshots. Combined with
                          --fail-on-growth-percent as a pair; either flag alone trips on
                          that number by itself.
      --fail-on-ttl-drop <n>
                          Exit 7 when a compared pattern's TTL coverage drops by more
                          than n percentage points (20 means 90% → 70%). Requires
                          --snapshots.
      --fail-on-new-untimed-patterns
                          Exit 7 when a pattern first appears with effectively no TTL.
                          Requires --snapshots.
      --warn-only         Report crossed thresholds but still exit 0. Requires --snapshots.
                          Not used by watch (alerts have their own severity).
      --alert-slack-webhook <url>
                          Deprecated in 0.7.x (removal planned for 0.8 / 1.0). Slack
                          incoming webhook. Env: REDIS_DETECTIVE_SLACK_WEBHOOK.
      --alert-webhook-url <url>
                          Deprecated in 0.7.x. Generic webhook. POST a versioned JSON
                          payload (schemaVersion 1). Env: REDIS_DETECTIVE_WEBHOOK_URL.
      --alert-webhook-secret <secret>
                          Deprecated in 0.7.x. HMAC-SHA256 of the generic webhook body,
                          sent as X-Redis-Detective-Signature: sha256=<hex>.
                          Env: REDIS_DETECTIVE_WEBHOOK_SECRET.
      --alert-pagerduty-routing-key <key>
                          Deprecated in 0.7.x. PagerDuty Events API v2 routing key. Env:
                          REDIS_DETECTIVE_PAGERDUTY_ROUTING_KEY. By default only critical
                          rules are sent (see --alert-pagerduty-min-severity).
      --alert-severity <level>
                          Deprecated in 0.7.x for watch channel delivery. Severity of the
                          implicit CLI rule built from --fail-on-* (info, warning,
                          critical). Default warning. File rules set their own. Env:
                          REDIS_DETECTIVE_ALERT_SEVERITY. One-shot --fail-on-* CI gate is
                          not deprecated.
      --alert-pagerduty-min-severity <level>
                          Deprecated in 0.7.x. Lowest severity that pages. Default
                          critical. Env: REDIS_DETECTIVE_PAGERDUTY_MIN_SEVERITY.
      --alert-cooldown <dur>
                          Deprecated in 0.7.x. Re-notify interval for a persistent breach
                          (45s, 15m, 2h, or seconds). Default 1h. 0 disables the cooldown.
                          Env: REDIS_DETECTIVE_ALERT_COOLDOWN.
      --alert-config <file>
                          Deprecated in 0.7.x. JSON or YAML rules file
                          (.redis-detective.json / .yaml). Env: REDIS_DETECTIVE_ALERT_CONFIG.
                          Searched in the current directory when omitted.
      --alert-state-file <file>
                          Deprecated in 0.7.x. Where watch persists firing/resolved state
                          so a restart does not re-page. Default:
                          <snapshots>/.redis-detective-alerts.json.
      --alert-dry-run     Deprecated in 0.7.x. Print alert payloads instead of sending them.
      --alert-pagerduty-events-url <url>
                          Deprecated in 0.7.x. Override the PagerDuty Events API URL
                          (tests / mock servers). Env: REDIS_DETECTIVE_PAGERDUTY_EVENTS_URL.
  -h, --help              Show the short help.
      --help-all          Show this help, including deprecated alerting flags.
  -V, --version           Show the version.

Safety
  Only INFO, DBSIZE, bounded SCAN, and TYPE/PTTL/MEMORY USAGE on individually sampled keys are
  issued, plus HELLO and CLIENT SETINFO from the driver. This tool never runs KEYS.
  Read-only and bounded; prefer a replica for large instances. A --sample-size above the
  ceiling is reduced and reported, not honoured.

  Every figure derived from the sample is an estimate and is labelled as one.
`;
