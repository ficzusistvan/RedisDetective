import { redactRedisUrl } from '../redact-redis-url.js';

/**
 * Removes a Redis URL and its password from text that may be shown to a model or logged.
 *
 * Connection errors from the driver sometimes echo the URL they were given. The only safe
 * rule is that neither the raw URL nor the password substring leaves this process.
 */
export function scrubSecrets(text: string, rawUrl: string | null): string {
  if (rawUrl === null || rawUrl === '') {
    return text;
  }

  let scrubbed = replaceAll(text, rawUrl, redactRedisUrl(rawUrl));
  const password = redisUrlPassword(rawUrl);
  if (password !== null) {
    scrubbed = replaceAll(scrubbed, password, '***');
    const decoded = decodePassword(password);
    if (decoded !== null && decoded !== password) {
      scrubbed = replaceAll(scrubbed, decoded, '***');
    }
  }
  return scrubbed;
}

function redisUrlPassword(rawUrl: string): string | null {
  try {
    const password = new URL(rawUrl).password;
    return password === '' ? null : password;
  } catch {
    return null;
  }
}

function decodePassword(password: string): string | null {
  try {
    return decodeURIComponent(password);
  } catch {
    return null;
  }
}

function replaceAll(text: string, search: string, replacement: string): string {
  if (search === '') {
    return text;
  }
  return text.split(search).join(replacement);
}
