import { realpath } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

export class SnapshotsPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotsPathError';
  }
}

/**
 * Resolves a snapshots directory, optionally under a relative subdirectory, and refuses
 * any path that would escape the configured base.
 *
 * Absolute subdirectories, null bytes, and `..` segments are rejected before touching disk.
 * When the target or an existing parent is present, `realpath` is checked too so a symlink
 * cannot walk out of the base.
 */
export async function resolveSnapshotsDir(baseDir: string, subdir?: string): Promise<string> {
  if (baseDir.includes('\0')) {
    throw new SnapshotsPathError('Snapshots directory must not contain null bytes.');
  }

  const resolvedBase = resolve(baseDir);
  if (subdir === undefined || subdir === '') {
    await assertRealpathInside(resolvedBase, resolvedBase);
    return resolvedBase;
  }

  if (subdir.includes('\0')) {
    throw new SnapshotsPathError('snapshotsSubdir must not contain null bytes.');
  }
  if (isAbsolute(subdir)) {
    throw new SnapshotsPathError(
      'snapshotsSubdir must be a relative path under the snapshots directory.',
    );
  }

  const resolvedTarget = resolve(resolvedBase, subdir);
  assertInside(resolvedBase, resolvedTarget);
  await assertRealpathInside(resolvedBase, resolvedTarget);
  return resolvedTarget;
}

function assertInside(resolvedBase: string, resolvedTarget: string): void {
  if (escapes(resolvedBase, resolvedTarget)) {
    throw new SnapshotsPathError(
      'snapshotsSubdir must stay inside the configured snapshots directory.',
    );
  }
}

async function assertRealpathInside(resolvedBase: string, resolvedTarget: string): Promise<void> {
  const realBase = await realpathIfExists(resolvedBase);
  const realTarget = await realpathOfExistingPrefix(resolvedTarget);
  if (realBase === null || realTarget === null) {
    return;
  }
  if (escapes(realBase, realTarget)) {
    throw new SnapshotsPathError(
      'snapshotsSubdir resolved through a symlink that leaves the configured snapshots directory.',
    );
  }
}

function escapes(resolvedBase: string, resolvedTarget: string): boolean {
  const fromBase = relative(resolvedBase, resolvedTarget);
  return fromBase === '..' || fromBase.startsWith(`..${sep}`) || isAbsolute(fromBase);
}

async function realpathOfExistingPrefix(target: string): Promise<string | null> {
  let current = target;
  for (;;) {
    const real = await realpathIfExists(current);
    if (real !== null) {
      return real;
    }
    const parent = dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

async function realpathIfExists(path: string): Promise<string | null> {
  try {
    return await realpath(path);
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    throw error;
  }
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && (error as { code?: unknown }).code === 'ENOENT';
}
