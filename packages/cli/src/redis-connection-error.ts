export class RedisConnectionError extends Error {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'RedisConnectionError';
  }
}

/**
 * A connect or command received no reply before the sampling budget elapsed.
 *
 * Distinct from a refused TCP connection so the CLI can print this message on its own,
 * without the TLS hint that a generic "timeout" string would otherwise attract.
 */
export class RedisReplyTimeoutError extends RedisConnectionError {
  constructor(message: string) {
    super(message);
    this.name = 'RedisReplyTimeoutError';
  }
}
