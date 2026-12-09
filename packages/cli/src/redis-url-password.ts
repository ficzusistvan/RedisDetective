import { readFileSync } from 'node:fs';

import type { CliOptions } from './parse-cli-args.js';

export function readPasswordFromStdin(): Promise<string> {
  return Promise.resolve(readFileSync(0, 'utf8'));
}

/**
 * Puts a password into a Redis URL when the URL does not already have one.
 *
 * A password already in `--url` / `REDIS_URL` wins. The password is never included in an error.
 */
export function redisUrlWithPassword(url: string, password: string): string {
  const parsed = new URL(url);
  if (parsed.password !== '') {
    return url;
  }
  parsed.password = password;
  return parsed.href;
}

export function urlHasPassword(url: string): boolean {
  try {
    return new URL(url).password !== '';
  } catch {
    return false;
  }
}

export async function applyRedisPassword(
  options: CliOptions,
  env: Readonly<Record<string, string | undefined>>,
  readStdin: () => Promise<string>,
): Promise<
  | { readonly ok: true; readonly options: CliOptions }
  | { readonly ok: false; readonly message: string }
> {
  const url = options.redisUrl;
  if (url === null || urlHasPassword(url)) {
    return { ok: true, options };
  }

  const fromEnv = env['REDIS_PASSWORD'];
  if (fromEnv !== undefined && fromEnv !== '') {
    return { ok: true, options: { ...options, redisUrl: redisUrlWithPassword(url, fromEnv) } };
  }

  if (!options.passwordStdin) {
    return { ok: true, options };
  }

  const password = (await readStdin()).replace(/\r?\n$/, '');
  if (password === '') {
    return { ok: false, message: '--password-stdin read an empty password.\n' };
  }
  return { ok: true, options: { ...options, redisUrl: redisUrlWithPassword(url, password) } };
}
