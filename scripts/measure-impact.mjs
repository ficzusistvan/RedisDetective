#!/usr/bin/env node

/**
 * Measures PING latency on a local Redis with and without a Redis Detective sample.
 *
 * Start a background load yourself (for example `redis-benchmark -t set,get -d 64 -q`) against the
 * same URL, then run:
 *
 *   node scripts/measure-impact.mjs redis://127.0.0.1:6379
 *
 * Requires a built CLI (`pnpm build`). Prints p50 and p99 of a sequential PING loop. It does not
 * write a number into the README; paste a result only after you have run it.
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const redisUrl = process.argv[2];
const pingCount = 200;

if (redisUrl === undefined || redisUrl === '') {
  process.stderr.write('Usage: node scripts/measure-impact.mjs <redis-url>\n');
  process.exit(2);
}

const cliBin = join(repoRoot, 'packages', 'cli', 'dist', 'bin.js');
if (!existsSync(cliBin)) {
  process.stderr.write(`Missing ${cliBin}. Run pnpm build first.\n`);
  process.exit(2);
}

const redisEntry = new URL('../packages/cli/node_modules/redis/dist/index.js', import.meta.url)
  .href;

const { createClient } = await import(redisEntry);

function percentile(samples, p) {
  const sorted = [...samples].sort((left, right) => left - right);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index] ?? 0;
}

function formatMs(value) {
  return `${value.toFixed(2)} ms`;
}

async function pingLoop(client, count) {
  const samples = [];
  for (let index = 0; index < count; index += 1) {
    const started = performance.now();
    await client.ping();
    samples.push(performance.now() - started);
  }
  return { p50: percentile(samples, 50), p99: percentile(samples, 99), samples: samples.length };
}

function runDetective() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cliBin, '--url', redisUrl, '--sample-size', '1000'], {
      cwd: repoRoot,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += String(chunk);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(`redis-detective exited ${String(code)}: ${stderr.trim()}`));
    });
  });
}

const client = createClient({ url: redisUrl, socket: { reconnectStrategy: false } });
client.on('error', () => undefined);
await client.connect();

const idle = await pingLoop(client, pingCount);
const duringPromise = pingLoop(client, pingCount);
const detectivePromise = runDetective();
const [during] = await Promise.all([duringPromise, detectivePromise]);
await client.destroy();

process.stdout.write(
  `PING x${String(pingCount)} without Redis Detective: p50 ${formatMs(idle.p50)}, p99 ${formatMs(idle.p99)}\n`,
);
process.stdout.write(
  `PING x${String(pingCount)} during Redis Detective:  p50 ${formatMs(during.p50)}, p99 ${formatMs(during.p99)}\n`,
);
