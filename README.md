# Redis Detective

Find out which key pattern made your Redis memory grow, and whether keys stopped expiring — from a read-only, bounded sample. No signup.

Source-available ([FSL-1.1-Apache-2.0](LICENSE)), not OSI open source: free to use, including in production; you may not sell a competing hosted service; each version becomes Apache-2.0 two years after release. See [LICENSE](LICENSE) and [fsl.software](https://fsl.software/).

[![CI](https://github.com/ficzusistvan/RedisDetective/actions/workflows/ci.yml/badge.svg)](https://github.com/ficzusistvan/RedisDetective/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/redis-detective)](https://www.npmjs.com/package/redis-detective)
[![licence](https://img.shields.io/badge/license-FSL--1.1--Apache--2.0-blue)](LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D20.11-blue)](package.json)

## Try it in 60 seconds

Start Redis, seed a write path that sets TTLs, sample, drop the TTLs, sample again.

The seed script lives in this repository, so start by cloning it. Docker and Node 20.11 or newer are required.

```bash
git clone https://github.com/ficzusistvan/RedisDetective && cd RedisDetective
docker run --rm -d --name redis-detective-demo -p 6379:6379 redis:7-alpine
node examples/ttl-drift-demo/write-keys.mjs --mode good --url redis://127.0.0.1:6379
npx redis-detective --url redis://127.0.0.1:6379 --snapshots ./snaps
node examples/ttl-drift-demo/write-keys.mjs --mode buggy --url redis://127.0.0.1:6379
npx redis-detective --url redis://127.0.0.1:6379 --snapshots ./snaps
```

Output below: Redis 8.4.0, standalone.

After the good write (250 `session:*` keys with `EX`, 80 `cache:page:*` keys), one snapshot:

```text
Latest snapshot
---------------
Used memory    1.2 MB
Keys           330
Top pattern    session:*  (15.9 KB, TTL 100.0%)
Sample         330 keys (100.0% of key space)
```

After the buggy write (the same script drops `EX` on `session:*` and adds larger keys), the second run:

```text
Why
---
session:* stopped expiring and accounts for most of the memory growth.

Between 2026-12-09 13:55:56 UTC and 2026-12-09 13:55:57 UTC, used memory moved by +11.3 MB. session:* accounts for 100% of that growth (keys stopped expiring). See limitations for what this sample could not establish.

Named cause  session:*  [moderate evidence]
   session:* grew by +11.3 MB (100% of the anomaly) by keys stopped expiring. TTL coverage on that pattern moved from 100% to 0%.
```

`--summary` on that same second run printed five lines:

```text
session:* stopped expiring and accounts for most of the memory growth.
session:*  11.3 MB, 100.0%, TTL 0.0%
cache:page:*  5.0 KB, 0.0%, TTL 100.0%
Cause  session:*
Next  Find what writes this pattern and compare it against a working version. A SET that lost its EX argument, or an EXPIRE call that is no longer reached, grows memory forever and shows up in no error log.
```

## Example output

First lines of a health check on that same Redis 8.4.0 instance after the buggy write. Example key names are redacted by default. 650 keys, every key measured:

```text
Redis Memory Health Check
Generated 2026-12-09T13:56:13.563Z

Instance
--------
Target             redis://127.0.0.1:6379
Redis              8.4.0 (standalone, master)
Used memory        12.5 MB
RSS                13.4 MB (fragmentation 1.07)
Limit              none configured (policy noeviction)
Keys               650
Evicted / expired  0 / 0

Findings
--------
1. session:* never expires  [strong evidence]
   None of the 570 sampled keys under session:* carry a TTL, covering 570 keys and 11.3 MB. If this data is meant to be a cache, nothing is reclaiming it.
   → Check the write path for session:*: a SET without EX, or an EXPIRE that is no longer called, grows memory indefinitely.
```

## Why not redis-cli --bigkeys / RedisInsight?

From the docs, not from a side-by-side run in those apps.

|           | [`redis-cli --bigkeys` / `--memkeys` / `--keystats`](https://redis.io/docs/latest/develop/tools/cli/)                                                  | [RedisInsight Database Analysis](https://redis.io/docs/latest/develop/tools/insight/)                                                                                                                | Redis Detective                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Question  | What is big now. `--bigkeys` and `--memkeys` scan for the biggest keys and average size per type. `--keystats` adds distribution. Per key, via `SCAN`. | A GUI report: type distribution, memory allocation, expiration summary, top keys and namespaces. Up to 10,000 keys; the docs say it extrapolates past that. Historical analysis reports can be kept. | Which pattern grew between snapshots, and whether keys stopped expiring. |
| Over time | One scan.                                                                                                                                              | Historical analysis reports, from the docs.                                                                                                                                                          | Compares `*.snapshot.json` files you keep.                               |
| CI        | A CLI scan.                                                                                                                                            | A GUI.                                                                                                                                                                                               | Exit 7 when a threshold on that change is crossed.                       |

## Safety and impact

Read-only and bounded; prefer a replica for large instances. Example key names are replaced with `<redacted>` by default, because those names often embed identifiers. Pass `--no-redact-keys` to print the sampled names.

A default run (1,000 keys, one database) issues about 5 `INFO`, 1 `DBSIZE`, 2 `SELECT`, about 10 `SCAN`, and 1,000 each of `TYPE`, `PTTL`, and `MEMORY USAGE`. The driver may also send `HELLO` and `CLIENT SETINFO`. The tool never issues `KEYS`. Bounds: default 1,000 keys, ceiling 10,000; default deadline 10 seconds, ceiling 30 seconds. Counts and the reason for each command: [docs/impact.md](docs/impact.md). `scripts/measure-impact.mjs` prints p50/p99 of a PING loop with and without a run. This README does not state a latency number.

If `MEMORY USAGE` is denied, the run continues and reports key-count shares. Checked on Redis 8.4.0: the user below can `INFO`, `MEMORY USAGE`, `HELLO`, and `CLIENT SETINFO`; removing `+memory|usage` makes `MEMORY USAGE` return `NOPERM`.

```text
ACL SETUSER detective on >PASSWORD ~* +info +dbsize +scan +type +pttl +memory|usage +select +hello +client|setinfo
```

A URL that is `cluster` or `sentinel` is one node. Key counts, memory, and patterns cover only the slots on that node. Run once per primary and compare, or point at a primary directly.

## Limitations

- One node only. There is no cluster discovery.
- Figures from a sample are estimates, and the report says so. A keyspace smaller than the sample size is measured in full (the 650-key run above sampled 100.0% in 48 ms).
- TLS: pass a `rediss://` URL. There is no CA-file flag.
- Tested: Redis 8.4.0 and 8.12.2 standalone, Redis 7 in CI (`redis:7-alpine`), and Valkey 8.1.1 (standalone and cluster node). Not yet tested: Dragonfly, KeyDB, ElastiCache, MemoryDB, Upstash, and TLS with a custom CA. Table: [docs/compatibility.md](docs/compatibility.md).

## How it works

One run reports the patterns holding memory, which of them have little or no TTL coverage, `maxmemory` headroom, fragmentation, and how thin the sample was. A single snapshot is what is in there, not a growth cause.

Save each sample and compare:

```bash
redis-detective --url redis://localhost:6379 --snapshots ./snaps
redis-detective --url redis://localhost:6379 --snapshots ./snaps
```

The second run names the key pattern that grew and the mechanism (more keys, larger values, or TTL drift). `--snapshots ./snaps` with no `--url` diagnoses from the files and does not open a Redis connection. A missing directory with no `--url` exits 2.

`watch` takes bounded samples on an interval (minimum 10 seconds, default 15 minutes) and prints one line per sample. Candidate commits are not looked up while watching.

```bash
redis-detective watch --url redis://localhost:6379 --snapshots ./snaps --interval 15m
```

## CI gate

Exit 7 when a compared pattern crosses a threshold. `--warn-only` reports and still exits 0. The gate compares stored snapshots; it does not score confidence.

```bash
redis-detective --snapshots ./snaps --fail-on-ttl-drop 20 --fail-on-growth-percent 25
```

The composite action in `action.yml` writes Markdown to the job summary and can update one sticky PR comment. Copy [examples/github-action/workflow.yml](examples/github-action/workflow.yml). `@v0` tracks the latest 0.x release. `@v0.8.0` stays on this release.

```yaml
- uses: ficzusistvan/RedisDetective@v0
  with:
    redis-url: ${{ secrets.REDIS_URL }}
    snapshots-dir: .redis-detective/snapshots
    baseline-path: .redis-detective/baseline
```

`examples/ttl-drift-demo/run-demo.sh` seeds, snapshots, applies the bug, and is supposed to exit 7. `.github/workflows/ttl-drift-demo.yml` runs that scenario on Redis 7.

## Programmatic API

`redis-detective` is an ESM library as well as a CLI. The same sampling bounds, and the same objects `--json` prints. It does not write to stdout, does not load `.env`, and does not read `LLM_API_KEY`.

```bash
npm install redis-detective
```

```ts
import { loadSnapshots, runDiagnosis, runHealthCheck, saveSnapshot } from 'redis-detective';

const health = await runHealthCheck({
  url: 'redis://localhost:6379',
});

await saveSnapshot({ url: 'redis://localhost:6379', directory: './snaps' });
const snapshots = await loadSnapshots('./snaps');
const diagnosis = await runDiagnosis({ directory: './snaps' });
```

`runHealthCheck` returns a `HealthCheckJson`; `runDiagnosis` returns a `DiagnosisJson`. Connection failures throw `RedisConnectionError`. Example key names are redacted unless you pass `redactKeys: false`.

`@redis-detective/core` is the side-effect-free analysis for callers that already have snapshots. No Redis client and no filesystem.

```bash
npm install @redis-detective/core
```

```ts
import { diagnoseSnapshots, parseStoredSnapshot } from '@redis-detective/core';

const diagnosis = await diagnoseSnapshots({
  snapshots: rawFiles.map((raw, i) => parseStoredSnapshot(JSON.parse(raw), `snapshot-${i}`)),
  generatedAt: new Date().toISOString(),
  storeLocation: './snaps',
});
```

## MCP Server

`redis-detective mcp` is a local stdio [Model Context Protocol](https://modelcontextprotocol.io) server. It exposes the same read-only, bounded sampling, snapshot comparison, TTL-drift diagnosis, and CI-gate threshold checks as the CLI. One Redis URL is one node. Source-available under [FSL-1.1-Apache-2.0](LICENSE).

Set `REDIS_URL` in the MCP client's `env` block rather than pasting a URL into chat. On a large instance, point the URL at a replica.

Cursor (`.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "redis-detective": {
      "command": "npx",
      "args": ["-y", "redis-detective", "mcp", "--snapshots", "./redis-detective-snapshots"],
      "env": {
        "REDIS_URL": "redis://127.0.0.1:6379"
      }
    }
  }
}
```

Claude Code:

```bash
claude mcp add redis-detective -e REDIS_URL=redis://127.0.0.1:6379 -- npx -y redis-detective mcp --snapshots ./redis-detective-snapshots
```

Claude Desktop (`claude_desktop_config.json`) uses the same `mcpServers` JSON as Cursor, with an absolute path for `--snapshots`.

VS Code (`.vscode/mcp.json`):

```json
{
  "servers": {
    "redis-detective": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "redis-detective", "mcp", "--snapshots", "./redis-detective-snapshots"],
      "env": {
        "REDIS_URL": "redis://127.0.0.1:6379"
      }
    }
  }
}
```

## Alerting, GitHub, push

CLI Slack, webhook, and PagerDuty delivery from `watch` still works and is deprecated. Removal is planned for 0.8 / 1.0. Flags are in `--help-all`. [docs/alerts.md](docs/alerts.md).

A second pass can list candidate commits for a named Redis cause. Commits are candidates, not causes. [docs/github-app.md](docs/github-app.md).

When Redis is not reachable from a hosted app, `push` and `watch --push` upload snapshot files. [docs/push.md](docs/push.md).

## License

[FSL-1.1-Apache-2.0](LICENSE). Releases through 0.2.x remain available under MIT.
