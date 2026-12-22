# Push snapshots

When Redis is not reachable from a hosted app, sample locally and upload with a push token from the instance page.

```bash
redis-detective push \
  --snapshots ./snaps \
  --web-url https://your-app.example.com \
  --instance <instance-id> \
  --token <push-token>
```

`push` sends snapshots this web URL and instance have not already accepted. Accepted ids are recorded in `<snapshots>/.redis-detective-push.json` (override with `--push-state-file`). A later `push` skips those ids. `--push-all` uploads them again.

Requests are split so each body stays within `--push-max-bytes` (default 4 MiB, including multipart overhead). That sits under the 4.5 MiB limit of a hosted function. A snapshot file that cannot fit in one request is named and left unsent.

Snapshots older than `--push-max-age` (default 30 days) are not uploaded. `0` uploads every age.

If the server answers HTTP 413, the error names the batch and the size that was attempted. A partial upload reports how many snapshots were accepted and how many failed, and exits non-zero when anything failed. Snapshots the server accepted are not sent again.

Or upload each new sample while watching:

```bash
redis-detective watch \
  --url redis://localhost:6379 \
  --snapshots ./snaps \
  --push \
  --web-url https://your-app.example.com \
  --instance <instance-id> \
  --token <push-token>
```

`watch --push` uploads the snapshot that tick just took. A failed upload is printed and the watch keeps sampling. Run `push` afterwards to send any snapshot that was not accepted.

`--web-url`, `--instance`, and `--token` also read `REDIS_DETECTIVE_WEB_URL`, `REDIS_DETECTIVE_INSTANCE`, and `REDIS_DETECTIVE_TOKEN`. Uploaded snapshots redact example key names unless you pass `--no-redact-keys`.

Sampling and `watch --push` are not part of the deprecated alerting removal.
