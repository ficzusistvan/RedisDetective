import { describe, expect, it } from 'vitest';

import { FALLBACK_NODE_ENGINES, nodeEngineFailure } from '../src/node-engine.js';

describe('nodeEngineFailure', () => {
  it('accepts the engines floor and anything newer', () => {
    expect(nodeEngineFailure('20.11.0', FALLBACK_NODE_ENGINES)).toBeNull();
    expect(nodeEngineFailure('20.11.1', FALLBACK_NODE_ENGINES)).toBeNull();
    expect(nodeEngineFailure('22.14.0', FALLBACK_NODE_ENGINES)).toBeNull();
  });

  it('names Node 18, which crashes on globalThis.crypto', () => {
    const message = nodeEngineFailure('18.20.4', FALLBACK_NODE_ENGINES);

    expect(message).toBe(
      'redis-detective needs Node 20.11 or newer (you have 18.20.4). Use nvm/fnm or run it with npx on a newer Node.',
    );
  });

  it('rejects 20.10', () => {
    expect(nodeEngineFailure('20.10.0', FALLBACK_NODE_ENGINES)).toContain('you have 20.10.0');
  });
});
