# Candidate commits

Redis diagnosis stands alone. When the report names a cause with strong or moderate evidence, point a repository at a second pass so you can inspect candidate commits in that window. Commits are candidates, not causes.

## Two-pass workflow

1. Redis only, during the incident:

   ```bash
   redis-detective --url redis://localhost:6379 --snapshots ./snaps
   ```

2. Same snapshots plus a repo. Reuse the same `--snapshots` directory. Prefer no live `--url` on this pass.

   ```bash
   redis-detective --snapshots ./snaps --repo owner/repo
   ```

   Choose the repository that writes the attributed key pattern, not the repo that merely deploys Redis. `--lookback-hours` defaults to 168 (7 days before the growth window).

## Auth

Preferred: a GitHub App. Permissions: Contents: Read, Pull requests: Read. No webhooks and no callback URL. Install it on the repositories that own the write paths. Environment (or a `.env` file; shell variables win):

- `GITHUB_APP_ID`
- `GITHUB_APP_INSTALLATION_ID`
- exactly one of `GITHUB_APP_PRIVATE_KEY_PATH` or `GITHUB_APP_PRIVATE_KEY_BASE64`

Solo fallback, when App env is incomplete: `gh auth token`, or `GITHUB_TOKEN` / `GH_TOKEN`. `--skip-gh` (or `REDIS_DETECTIVE_SKIP_GH=1`) does not call `gh`.

GitHub auth runs only when there are two or more snapshots and the window shows memory growth. A flat series skips GitHub and exits 0. If GitHub fails when candidates were expected, the Redis diagnosis still prints and the process exits 6.

In GitHub Actions, `GITHUB_REPOSITORY` can supply the repo when `--repo` is omitted and a credential signal is present (`GITHUB_APP_ID` and/or `GITHUB_TOKEN` / `GH_TOKEN`).

## Reading the list

A matching key prefix in a path or message is a pattern hint. The list is ordered during the growth first, then before it. That is a timing group, not a ranking. Open the linked commits and search the diffs. That is still not proof.
