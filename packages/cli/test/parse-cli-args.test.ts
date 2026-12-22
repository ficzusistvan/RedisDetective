import { describe, expect, it } from 'vitest';

import { CliUsageError, HELP_TEXT, parseCliArgs } from '@redis-detective/cli';

describe('parseCliArgs --skip-gh', () => {
  it('defaults to consulting gh, and turns that off from the flag or the env', () => {
    expect(parseCliArgs([], {}).skipGh).toBe(false);
    expect(parseCliArgs(['--skip-gh'], {}).skipGh).toBe(true);
    expect(parseCliArgs([], { REDIS_DETECTIVE_SKIP_GH: '1' }).skipGh).toBe(true);
    expect(parseCliArgs([], { REDIS_DETECTIVE_SKIP_GH: 'true' }).skipGh).toBe(true);
    expect(parseCliArgs([], { REDIS_DETECTIVE_SKIP_GH: '0' }).skipGh).toBe(false);
  });
});

describe('parseCliArgs redaction', () => {
  it('defaults to on, stays on with --redact-keys, and turns off with --no-redact-keys', () => {
    expect(parseCliArgs([], {}).redactKeys).toBe(true);
    expect(parseCliArgs(['--redact-keys'], {}).redactKeys).toBe(true);
    expect(parseCliArgs(['--no-redact-keys'], {}).redactKeys).toBe(false);
    expect(parseCliArgs(['--no-redact-keys', '--redact-keys'], {}).redactKeys).toBe(true);
  });
});

describe('parseCliArgs push', () => {
  it('reads the push subcommand and web credentials from flags or env', () => {
    const fromFlags = parseCliArgs([
      'push',
      '--snapshots',
      './snaps',
      '--web-url',
      'https://app.example.com',
      '--instance',
      'inst-1',
      '--token',
      'rdp_secret',
    ]);
    expect(fromFlags.command).toBe('push');
    expect(fromFlags.snapshotDirectory).toBe('./snaps');
    expect(fromFlags.webUrl).toBe('https://app.example.com');
    expect(fromFlags.instanceId).toBe('inst-1');
    expect(fromFlags.token).toBe('rdp_secret');

    const fromEnv = parseCliArgs(['watch', '--push'], {
      REDIS_DETECTIVE_WEB_URL: 'https://app.example.com',
      REDIS_DETECTIVE_INSTANCE: 'inst-1',
      REDIS_DETECTIVE_TOKEN: 'rdp_secret',
    });
    expect(fromEnv.command).toBe('watch');
    expect(fromEnv.push).toBe(true);
    expect(fromEnv.webUrl).toBe('https://app.example.com');
    expect(fromEnv.instanceId).toBe('inst-1');
    expect(fromEnv.token).toBe('rdp_secret');
    expect(fromFlags.pushAll).toBe(false);
    expect(fromFlags.pushMaxBytes).toBeNull();
    expect(fromFlags.pushMaxAgeMs).toBeNull();
    expect(fromFlags.pushStateFile).toBeNull();
  });

  it('reads batch, age, and re-upload flags', () => {
    const options = parseCliArgs([
      'push',
      '--snapshots',
      './snaps',
      '--push-all',
      '--push-max-bytes',
      '1000000',
      '--push-max-age',
      '30d',
      '--push-state-file',
      './snaps/state.json',
    ]);

    expect(options.pushAll).toBe(true);
    expect(options.pushMaxBytes).toBe(1_000_000);
    expect(options.pushMaxAgeMs).toBe(30 * 24 * 60 * 60 * 1_000);
    expect(options.pushStateFile).toBe('./snaps/state.json');
    expect(parseCliArgs(['--push-max-age', '0']).pushMaxAgeMs).toBe(0);
    expect(parseCliArgs(['--push-max-age', '12h']).pushMaxAgeMs).toBe(12 * 60 * 60 * 1_000);
    expect(() => parseCliArgs(['--push-max-bytes', '0'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--push-max-age', '30 days'])).toThrow(CliUsageError);
  });

  it('documents batched push in the help text', () => {
    expect(HELP_TEXT).toContain('--push-max-bytes');
    expect(HELP_TEXT).toContain('--push-max-age');
    expect(HELP_TEXT).toContain('--push-all');
    expect(HELP_TEXT).toContain('--push-state-file');
    expect(HELP_TEXT).toContain('4 MiB');
  });
});

describe('parseCliArgs', () => {
  it('defaults to no URL and text output', () => {
    const options = parseCliArgs([]);

    expect(options.command).toBe('report');
    expect(options.redisUrl).toBeNull();
    expect(options.json).toBe(false);
    expect(options.outputFormat).toBe('text');
    expect(options.writeJsonPath).toBeNull();
    expect(options.warnOnly).toBe(false);
    expect(options.gateThresholds).toEqual({
      growthPercent: null,
      growthBytes: null,
      ttlDropPoints: null,
      newUntimedPatterns: false,
    });
    expect(options.sampleSize).toBeNull();
    expect(options.intervalMs).toBeNull();
    expect(options.help).toBe(false);
  });

  it('reads test-alert and alerts test as the same command', () => {
    expect(parseCliArgs(['test-alert', '--alert-dry-run']).command).toBe('test-alert');
    expect(parseCliArgs(['alerts', 'test', '--alert-dry-run']).command).toBe('test-alert');
    expect(parseCliArgs(['alerts', 'test']).alertDryRun).toBe(false);
  });

  it('reads a leading watch subcommand without losing the flags after it', () => {
    const options = parseCliArgs([
      'watch',
      '--url',
      'redis://a:6379',
      '--snapshots',
      './snaps',
      '--interval',
      '15m',
    ]);

    expect(options.command).toBe('watch');
    expect(options.redisUrl).toBe('redis://a:6379');
    expect(options.snapshotDirectory).toBe('./snaps');
    expect(options.intervalMs).toBe(900_000);
  });

  it('reads an interval as seconds, minutes or hours, and a bare number as seconds', () => {
    expect(parseCliArgs(['--interval', '45s']).intervalMs).toBe(45_000);
    expect(parseCliArgs(['--interval', '15m']).intervalMs).toBe(900_000);
    expect(parseCliArgs(['--interval', '2h']).intervalMs).toBe(7_200_000);
    expect(parseCliArgs(['--interval=900']).intervalMs).toBe(900_000);
  });

  // The interval is the only gap between two bounded scans, so it is not allowed to vanish.
  it('rejects an interval below the floor, and one it cannot read', () => {
    expect(() => parseCliArgs(['--interval', '1'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--interval', '9s'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--interval', 'often'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--interval', '15 minutes'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--interval', '15d'])).toThrow(CliUsageError);
  });

  // Recognised in first position only, so a URL or a value can never be eaten as a command.
  it('treats a later "watch" as an argument rather than a command', () => {
    expect(parseCliArgs(['watch']).command).toBe('watch');
    expect(parseCliArgs(['--url', 'redis://a:6379']).command).toBe('report');
    expect(() => parseCliArgs(['--url', 'redis://a:6379', 'watch'])).toThrow(CliUsageError);
  });

  it('reads the URL from --url, -u, --url=value and a bare positional', () => {
    expect(parseCliArgs(['--url', 'redis://a:6379']).redisUrl).toBe('redis://a:6379');
    expect(parseCliArgs(['-u', 'redis://b:6379']).redisUrl).toBe('redis://b:6379');
    expect(parseCliArgs(['--url=redis://c:6379']).redisUrl).toBe('redis://c:6379');
    expect(parseCliArgs(['redis://d:6379']).redisUrl).toBe('redis://d:6379');
  });

  it('falls back to REDIS_URL only when no URL was passed', () => {
    expect(parseCliArgs([], { REDIS_URL: 'redis://env:6379' }).redisUrl).toBe('redis://env:6379');
    expect(
      parseCliArgs(['--url', 'redis://flag:6379'], { REDIS_URL: 'redis://env:6379' }).redisUrl,
    ).toBe('redis://flag:6379');
  });

  it('parses memory-growth thresholds and rejects values evidence options reject', () => {
    expect(parseCliArgs([]).minGrowthBytes).toBeNull();
    expect(parseCliArgs([]).minGrowthRatio).toBeNull();

    const options = parseCliArgs(['--min-growth-bytes', '1048576', '--min-growth-ratio=0.05']);
    expect(options.minGrowthBytes).toBe(1_048_576);
    expect(options.minGrowthRatio).toBe(0.05);

    expect(() => parseCliArgs(['--min-growth-ratio', '1.5'])).toThrow(/minGrowthRatio/);
    expect(() => parseCliArgs(['--min-growth-bytes', '-1'])).toThrow(/minGrowthBytes/);
    expect(() => parseCliArgs(['--min-growth-bytes', 'nope'])).toThrow(CliUsageError);
  });

  it('parses the sampling flags', () => {
    const options = parseCliArgs([
      '--url',
      'redis://a:6379',
      '--json',
      '--sample-size',
      '500',
      '--timeout',
      '2000',
      '--memory-samples',
      '3',
      '--databases',
      '0,2,1',
    ]);

    expect(options.json).toBe(true);
    expect(options.sampleSize).toBe(500);
    expect(options.timeoutMs).toBe(2_000);
    expect(options.memorySamples).toBe(3);
    expect(options.databases).toEqual([0, 2, 1]);
  });

  it('recognises --snapshots and rejects an empty path', () => {
    expect(parseCliArgs(['--snapshots', './snaps']).snapshotDirectory).toBe('./snaps');
    expect(parseCliArgs(['--snapshots=./snaps']).snapshotDirectory).toBe('./snaps');
    expect(parseCliArgs([]).snapshotDirectory).toBeNull();
    expect(() => parseCliArgs(['--snapshots'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--snapshots='])).toThrow(CliUsageError);
  });

  it('recognises --repo and --lookback-hours', () => {
    expect(parseCliArgs(['--repo', 'acme/checkout']).repository).toBe('acme/checkout');
    expect(parseCliArgs(['--repo=acme/checkout']).repository).toBe('acme/checkout');
    expect(parseCliArgs(['--lookback-hours', '24']).lookbackHours).toBe(24);
    expect(parseCliArgs(['--lookback-hours', '0']).lookbackHours).toBe(0);
    expect(parseCliArgs([]).repository).toBeNull();
    expect(parseCliArgs([]).lookbackHours).toBeNull();
    expect(() => parseCliArgs(['--repo'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--lookback-hours', '-1'])).toThrow(CliUsageError);
  });

  it('falls back to GITHUB_REPOSITORY during diagnosis when a credential signal is present', () => {
    expect(
      parseCliArgs(['--snapshots', './snaps'], {
        GITHUB_REPOSITORY: 'acme/from-env',
        GITHUB_APP_ID: '42',
      }).repository,
    ).toBe('acme/from-env');
    expect(
      parseCliArgs(['--snapshots', './snaps'], {
        GITHUB_REPOSITORY: 'acme/from-env',
        GITHUB_TOKEN: 'ghs_example',
      }).repository,
    ).toBe('acme/from-env');
    expect(
      parseCliArgs(['--snapshots', './snaps'], { GITHUB_REPOSITORY: 'acme/from-env' }).repository,
    ).toBeNull();
    expect(
      parseCliArgs(['--url', 'redis://a:6379'], {
        GITHUB_REPOSITORY: 'acme/from-env',
        GITHUB_APP_ID: '42',
      }).repository,
    ).toBeNull();
    expect(
      parseCliArgs(['--snapshots', './snaps', '--repo', 'acme/flag'], {
        GITHUB_REPOSITORY: 'acme/from-env',
        GITHUB_APP_ID: '42',
      }).repository,
    ).toBe('acme/flag');
  });

  it('reads --format and treats --json as --format json', () => {
    expect(parseCliArgs(['--format', 'markdown']).outputFormat).toBe('markdown');
    expect(parseCliArgs(['--format=json']).outputFormat).toBe('json');
    expect(parseCliArgs(['--format=json']).json).toBe(true);
    expect(parseCliArgs(['--json']).outputFormat).toBe('json');
    expect(() => parseCliArgs(['--format', 'yaml'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--json', '--format', 'markdown'])).toThrow(CliUsageError);
  });

  it('reads --write-json and the CI gate flags', () => {
    const options = parseCliArgs([
      '--snapshots',
      './snaps',
      '--write-json',
      '/tmp/report.json',
      '--fail-on-growth-percent',
      '25',
      '--fail-on-growth-bytes',
      '10485760',
      '--fail-on-ttl-drop',
      '20.5',
      '--fail-on-new-untimed-patterns',
      '--warn-only',
    ]);

    expect(options.writeJsonPath).toBe('/tmp/report.json');
    expect(options.warnOnly).toBe(true);
    expect(options.gateThresholds).toEqual({
      growthPercent: 25,
      growthBytes: 10_485_760,
      ttlDropPoints: 20.5,
      newUntimedPatterns: true,
    });
    expect(() => parseCliArgs(['--fail-on-growth-percent', '-1'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--write-json='])).toThrow(CliUsageError);
  });

  it('reads alert flags and REDIS_DETECTIVE_* env fallbacks', () => {
    const options = parseCliArgs(
      [
        'watch',
        '--alert-dry-run',
        '--alert-cooldown',
        '30m',
        '--alert-severity',
        'critical',
        '--alert-pagerduty-min-severity',
        'warning',
      ],
      {
        REDIS_DETECTIVE_SLACK_WEBHOOK: 'https://hooks.slack.com/services/T/B/x',
        REDIS_DETECTIVE_WEBHOOK_URL: 'https://example.com/hook',
        REDIS_DETECTIVE_WEBHOOK_SECRET: 's3cret',
        REDIS_DETECTIVE_PAGERDUTY_ROUTING_KEY: 'R02EXAMPLE',
      },
    );

    expect(options.alertDryRun).toBe(true);
    expect(options.alertCooldownMs).toBe(30 * 60 * 1_000);
    expect(options.alertSeverity).toBe('critical');
    expect(options.alertPagerdutyMinSeverity).toBe('warning');
    expect(options.alertSlackWebhook).toBe('https://hooks.slack.com/services/T/B/x');
    expect(options.alertWebhookUrl).toBe('https://example.com/hook');
    expect(options.alertWebhookSecret).toBe('s3cret');
    expect(options.alertPagerdutyRoutingKey).toBe('R02EXAMPLE');
    expect(() => parseCliArgs(['--alert-severity', 'loud'])).toThrow(CliUsageError);
  });

  it('recognises help and version in short and long form', () => {
    expect(parseCliArgs(['--help']).help).toBe(true);
    expect(parseCliArgs(['-h']).help).toBe(true);
    expect(parseCliArgs(['--version']).version).toBe(true);
    expect(parseCliArgs(['-V']).version).toBe(true);
  });

  it('rejects malformed input rather than guessing', () => {
    expect(() => parseCliArgs(['--url'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--nope'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--sample-size', 'lots'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--sample-size', '0'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--sample-size', '1.5'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--timeout', '-5'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--memory-samples', '0'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--memory-samples', 'some'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--databases', 'x'])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['--databases', ''])).toThrow(CliUsageError);
    expect(() => parseCliArgs(['redis://a:6379', 'redis://b:6379'])).toThrow(CliUsageError);
  });

  // Range enforcement belongs to resolveSamplerOptions, which clamps. Duplicating the ceiling
  // here would let the two drift apart.
  it('accepts an oversized sample size and leaves clamping to the sampler', () => {
    expect(parseCliArgs(['--sample-size', '5000000']).sampleSize).toBe(5_000_000);
  });
});
