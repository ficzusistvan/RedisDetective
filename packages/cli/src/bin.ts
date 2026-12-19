#!/usr/bin/env node

/**
 * Thin wrapper: the only place that reads `process` and calls `process.exit`. All behaviour lives
 * in `main`, which is a pure-ish function over its context so the CLI can be tested in-process.
 *
 * The Node check runs before any import that needs `globalThis.crypto` (Node 18 crashes later
 * with "Cannot read properties of undefined (reading 'randomUUID')").
 */

import { nodeEngineFailure, readPackageEngines } from './node-engine.js';

const nodeFailure = nodeEngineFailure(process.versions.node, readPackageEngines());
if (nodeFailure !== null) {
  process.stderr.write(`${nodeFailure}\n`);
  process.exit(2);
}

const { commandFromArgv } = await import('./command-from-argv.js');
const { EXIT_CODES } = await import('./exit-codes.js');
const { loadDotenv } = await import('./load-dotenv.js');
const { main } = await import('./main.js');

loadDotenv({ cwd: process.cwd(), env: process.env });

const argv = process.argv.slice(2);
const stopping = new AbortController();

/**
 * Only `watch` and `mcp` take over the interrupt, and only once.
 *
 * A handler installed for every command would swallow the first Ctrl-C of a one-shot run, which
 * must keep dying instantly. `once` leaves the default behaviour in place for a second interrupt,
 * so an impatient user can still kill a watch session mid-sample. The MCP server uses the same
 * abort so a host that sends SIGTERM can shut stdio down without leaving Redis sockets open.
 */
const command = commandFromArgv(argv).command;
if (command === 'watch' || command === 'mcp') {
  process.once('SIGINT', () => stopping.abort());
  process.once('SIGTERM', () => stopping.abort());
}

main({
  argv,
  env: process.env,
  streams: {
    writeOut: (text) => process.stdout.write(text),
    writeError: (text) => process.stderr.write(text),
  },
  now: () => new Date(),
  stopSignal: stopping.signal,
  cwd: process.cwd(),
})
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = EXIT_CODES.unexpectedError;
  });
