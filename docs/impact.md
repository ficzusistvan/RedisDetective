# Impact on your Redis

Redis Detective is read-only. A default run (1,000 keys, one database) issues:

| Command        | Count    | Why                                                    |
| -------------- | -------- | ------------------------------------------------------ |
| `INFO`         | 5        | `server`, `memory`, `stats`, `keyspace`, `replication` |
| `DBSIZE`       | 1        | scale the sample up to the key space                   |
| `SELECT`       | 2        | once to read `DBSIZE`, once before `SCAN`              |
| `SCAN`         | about 10 | `COUNT` 100, so 1,000 keys take about 10 passes        |
| `TYPE`         | 1,000    | one per sampled key                                    |
| `PTTL`         | 1,000    | one per sampled key                                    |
| `MEMORY USAGE` | 1,000    | one per sampled key, `SAMPLES` 5                       |

`TYPE`, `PTTL`, and `MEMORY USAGE` for a batch of at most 100 keys are pipelined on one connection (one round trip per batch, not three round trips per key). The driver may also send `HELLO` and `CLIENT SETINFO` while connecting.

The tool never issues `KEYS`.

Hard bounds, clamped rather than trusted:

- default 1,000 keys, ceiling 10,000
- default wall-clock deadline 10 seconds, ceiling 30 seconds
- scan passes and sample rate are capped as well

If `MEMORY USAGE` is denied, the run continues and reports key-count shares without byte figures.

`scripts/measure-impact.mjs` prints p50/p99 of a PING loop with and without a run, so a latency figure can be measured on a loaded server before it is written down. This page does not state a latency number.
