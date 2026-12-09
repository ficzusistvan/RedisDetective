# Contributing

Contributions are under [FSL-1.1-Apache-2.0](LICENSE), the same licence as the repo. A Developer Certificate of Origin sign-off is not required. The maintainer can require one later.

## Setup

- Node `>=20.11.0`
- pnpm `10.15.0` (`packageManager` in the root `package.json`)

```bash
pnpm install
pnpm verify
```

`pnpm verify` is lint, typecheck, test, and the core and CLI pack steps.

## Changes

Branch from `main` and open a pull request. Do not push to `main`. The maintainer tags and publishes after merge.

`pnpm verify` should pass. If golden text or markdown fixtures change, say so in the pull request and confirm the change is deliberate. Update docs when behaviour that a reader sees has changed.

Do not add a runtime dependency to the published CLI. It depends on `redis` only.
