# Security

Report a vulnerability privately. Do not open a public issue for it.

1. [GitHub private vulnerability reporting](https://github.com/ficzusistvan/RedisDetective/security/advisories/new) on this repository.
2. Email: TODO: replace with the maintainer's email.

Response target: 7 days to acknowledge.

Supported versions: the latest minor line. Older minors are not maintained.

The CLI is read-only against Redis (`INFO`, `DBSIZE`, `SCAN`, `TYPE`, `PTTL`, `MEMORY USAGE`, `SELECT`, plus `HELLO` and `CLIENT SETINFO` from the driver). It does not run `KEYS`. A password in the URL, in `REDIS_PASSWORD`, or on stdin is not printed.
