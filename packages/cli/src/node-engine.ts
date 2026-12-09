import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Matches `engines.node` in package.json. Used when that file cannot be read. */
export const FALLBACK_NODE_ENGINES = '>=20.11.0';

interface NodeVersion {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}

/**
 * `null` when `nodeVersion` satisfies `engines` (`>=major.minor.patch`).
 * Otherwise the sentence `bin.ts` prints before exiting 2.
 */
export function nodeEngineFailure(nodeVersion: string, engines: string): string | null {
  const required = parseEngines(engines);
  const current = parseNodeVersion(nodeVersion);
  if (required === null || current === null) {
    return null;
  }
  if (compare(current, required) >= 0) {
    return null;
  }
  return `redis-detective needs Node ${String(required.major)}.${String(required.minor)} or newer (you have ${nodeVersion}). Use nvm/fnm or run it with npx on a newer Node.`;
}

export function readPackageEngines(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [join(here, 'package.json'), join(here, '..', 'package.json')];
  for (const candidate of candidates) {
    const engines = readEngines(candidate);
    if (engines !== null) {
      return engines;
    }
  }
  return FALLBACK_NODE_ENGINES;
}

function readEngines(path: string): string | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
    if (typeof parsed !== 'object' || parsed === null || !('engines' in parsed)) {
      return null;
    }
    const engines = parsed.engines;
    if (typeof engines !== 'object' || engines === null || !('node' in engines)) {
      return null;
    }
    const node = engines.node;
    return typeof node === 'string' && node !== '' ? node : null;
  } catch {
    return null;
  }
}

function parseEngines(engines: string): NodeVersion | null {
  const match = /^>=(\d+)\.(\d+)\.(\d+)$/.exec(engines.trim());
  if (match === null) {
    return null;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

function parseNodeVersion(version: string): NodeVersion | null {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version.trim());
  if (match === null) {
    return null;
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

function compare(left: NodeVersion, right: NodeVersion): number {
  if (left.major !== right.major) {
    return left.major - right.major;
  }
  if (left.minor !== right.minor) {
    return left.minor - right.minor;
  }
  return left.patch - right.patch;
}
