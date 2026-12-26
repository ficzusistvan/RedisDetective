# Changelog

## 0.8.1

### MCP

- **Published npm package includes `mcpName`.** The official MCP Registry can verify
  ownership of `redis-detective` against `server.json`. Registry metadata now
  includes a display title, `npx` as the runtime hint, and the default snapshots
  directory.

### GitHub Action

- **Shorter Marketplace description.** `action.yml` uses a single-line description
  under GitHub's 125-character limit.

## 0.8.0

### MCP

- **Local stdio MCP server.** `redis-detective mcp` samples Redis, saves snapshots, compares
  them, and runs the same CI-gate thresholds as the CLI. stdout is JSON-RPC only. Prefer
  `REDIS_URL` in the client environment rather than pasting a URL into chat.

### Reports

- **Example key names are redacted by default.** Reports, saved snapshots, and pushes replace
  sampled key names with `<redacted>`, because those names often embed user ids or email
  addresses. Pass `--no-redact-keys` (or `redactKeys: false` in the library) to keep the real
  names. `--redact-keys` is still accepted and is the default.

## 0.7.4

### Sampling

- **A silent Redis no longer hangs the CLI.** `--timeout` is the reply budget for the TCP
  connect, the handshake, and each later command (default 10s, ceiling 30s). If the server
  accepts the connection and then sends nothing, the socket is closed, the error names the
  redacted URL and the timeout, and the process exits 3. `watch` restarts that budget on every
  sample. A Redis that keeps answering still finishes with a partial snapshot and the existing
  deadline warning. The 5-second TCP connect timeout is unchanged.

### Push

- **Push batches hold at most 500 files**, matching redis-detective-web's per-request file
  limit, and still stay within the 4 MiB byte cap. A backlog of small snapshots is sent as
  several requests instead of one that the web app rejects with 400.

## 0.7.3

### Reports

- **Valkey in the instance line.** `server_name:valkey` sets optional `serverName`, and
  `valkey_version` is stored in `redisVersion` when that field is present. Text and markdown
  say `Valkey 8.1.1 (cluster, master)`. When `redis_mode` is missing, `server_mode` supplies
  the mode, so a Valkey cluster node gets the same one-node warning as Redis. Snapshot files
  without `serverName` still load. Schema version stays 1.

## 0.7.2

Launch polish for the public CLI.

### Sampling

- Pipeline `TYPE`, `PTTL`, and `MEMORY USAGE` for each SCAN batch (at most 100 keys) so a latent server stays inside the deadline. The deadline is checked between batches. When it stops the run, the warning says how many keys were sampled versus the target.

### Reports

- A cluster or sentinel URL always warns that the sample is one node, in text, markdown, JSON, and diagnosis.
- Text and markdown merge repeated pattern-and-mechanism causes into one entry. The JSON `causes` array is unchanged.
- Human reports use one byte family (`B` / `KB` / `MB` / `GB`). JSON stays in raw bytes.
- `--summary` prints at most 15 lines of text.

### Errors

- `NOAUTH`, `WRONGPASS`, `ECONNREFUSED`, TLS and plaintext timeouts, and `NOPERM` append a short hint. `NOPERM` exits 3. A database index the server rejects exits 2. A missing snapshot directory with no `--url` exits 2, and an empty directory says so.
- Node older than 20.11 exits 2 before the process reads `crypto`.

### Help

- Default `--help` omits deprecated `--alert-*` flags, `test-alert`, and the alert examples. They are in `--help-all` and still work.
- `--password-stdin` and `REDIS_PASSWORD` supply a password when the URL has none. A password already in the URL wins. The password is not printed.

## 0.7.1

Deprecate CLI-hosted alerting UX while keeping it working through 0.7.x.

### Deprecations

- **`watch` Slack / webhook / PagerDuty delivery** and **`test-alert` / `alerts test`** print a
  one-time stderr warning toward redis-detective-web. Removal is planned for 0.8 / 1.0; behaviour
  and payloads are unchanged in 0.7.1.
- Sampling, `watch --push` / `push`, and the one-shot CI `--fail-on-*` gate (exit 7) are **not**
  deprecated.
- `packages/alerts` remains in the workspace. `docs/alerts.md` and `packages/alerts/AGENTS.md`
  list what a later major should delete.

## 0.7.0

Move alert decision math into `@redis-detective/core` (`evaluateAlertTick`, fingerprints,
state transitions). Notifiers, HMAC, config, and state I/O stay in `packages/alerts`.

## 0.6.3

Small wording fix for `@redis-detective/core` and `redis-detective`.

### Diagnosis wording

- **No snake_case metric ids in human output.** Explanation citations, evidence
  observations, and text/markdown reports say “the key count” / “dataset memory”
  instead of interpolating `key_count` or `used_memory_dataset`. Machine `metric`
  fields on the JSON graph are unchanged. Golden prose checks also reject
  camelCase identifiers and leftover template markers.

## 0.6.2

Small wording and release-timing fixes for `@redis-detective/core` and `redis-detective`.

### Diagnosis wording

- **Readable durations.** Gap explanations and other duration prose use human units (`9 h`,
  `6 h`, `45 min`, `1 h 30 min`) via `formatDuration(ms)`. Machine-readable graph fields still
  keep millisecond numbers.
- **No internal kind ids in explanations.** TTL-drift (and anomaly) summaries use plain phrases
  instead of kebab-case kind names such as `ttl-coverage-declining`. The `kind` field on the JSON
  graph is unchanged.

### Packaging

- After each `npm publish`, the release workflow polls until `npm pack <pkg>@<version>` (or the
  `dist.tarball` URL) actually downloads, with a ~15 minute timeout. `redis-detective` publishes
  only after the core tarball is downloadable, and the job ends only after the CLI tarball is
  downloadable — avoiding the 0.6.1 window where `npm view` listed the version but the tarball
  still 404'd.

## 0.6.1

Fixes found while verifying the 0.6.0 publish of `@redis-detective/core` and `redis-detective`.

### Diagnosis wording

- **Snapshot gap above thresholds.** When memory growth clears both anomaly bars but a long gap
  between snapshots blocks analysis, the report no longer claims the rise was “below anomaly
  thresholds”. It states the growth and that the gap prevents attribution.
- **TTL drift without a memory anomaly.** Deterministic explanations now report established TTL
  drift events (pattern + coverage change) instead of saying no TTL drift was found when the
  evidence graph already contains one.

### Packaging

- Golden text/markdown fixtures no longer embed a local absolute store path; they use
  `<fixtures>/<case>/snapshots`. Pack fails if any published file contains `/Users/`, `/home/`,
  or a Windows drive path.
- `SNAPSHOT_FORMAT.md` ships in the published `@redis-detective/core` package.
- Release workflow publishes core with a normal `npm publish`, then waits until
  `npm view @redis-detective/core@<version>` resolves and the tarball downloads before publishing
  `redis-detective`.

## 0.6.0

Initial public `@redis-detective/core` package and matching `redis-detective` CLI release.

## 0.5.0

Subjects from `v0.4.6..v0.5.0`:

- Add a URL-based programmatic API facade for in-process callers.
- Ship library exports, types, and a bundled index.js in the npm package.
- Add consumer-import tests for the programmatic API.
- Document the programmatic API and bump to 0.5.0.
- Keep snapshot pushes under the hosted function body limit.

## 0.4.6

Subjects from `v0.4.5..v0.4.6`:

- Report real memory growth on large instances instead of a no-growth headline.

## 0.4.5

Subjects from `v0.4.4..v0.4.5`:

- Add a reusable GitHub Action CI gate and a TTL-drift demo.
- Add watch-loop alerting with Slack, webhook, and PagerDuty.
- Persist the last finding so resolve payloads keep real numbers.
- Add push and watch --push for uploading snapshots to redis-detective-web.

## 0.4.4

Subjects from `v0.4.3..v0.4.4`:

- Keep a missing used_memory distinct from a resident zero so a quiet database is not recorded as empty.

## 0.4.3

Subjects from `v0.4.2..v0.4.3`:

- Add --skip-gh so hosted callers can use GITHUB_TOKEN without consulting gh.

## 0.4.2

Subjects from `v0.4.1..v0.4.2`:

- Skip GitHub commit lookup when the snapshot window has no memory growth.

## 0.4.1

Subjects from `v0.4.0..v0.4.1`:

- version bump

## 0.4.0

Subjects from `v0.3.0..v0.4.0`:

- Add solo GitHub auth fallback and defer lookup until candidates are useful.
- Tighten commit candidates so Git never smuggles Cause ownership.

## 0.3.0

- Initial commit: Redis Detective CLI for safe sampled memory diagnosis and growth attribution.
