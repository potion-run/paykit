---
title: "Cli"
description: "Exports `main`, `apiMain`, `connectPostgres`."
---

> **Source:** [`packages/paykit/src/Cli.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/Cli.ts#L287)

## main

> **Kind:** Primitive

Run the local half of the `paykit` process: `migrate` applies and converges
the billing schema, `doctor` compares every read model with the event log it
was built from, and `tools` lists the agent surfaces' tools. The first two
answer a database URL; `migrate --dry-run` prints the DDL and the shipped
files without connecting.

The exit code is the answer: `0` for success, `1` for drift or a failure the
command printed, `2` for a command line it could not read. Nothing throws: a
process that prints its own diagnosis is the whole point of these commands.

`--json` prints one JSON object instead of prose, for a pipeline that would
otherwise parse it. The operator commands live in `apiMain`.

### Running it against a database

```sh
paykit migrate --url "$POSTGRES_URL"
paykit doctor --url "$POSTGRES_URL"
```

### Reading it dry

```sh
paykit migrate --dry-run --schema billing
```

## apiMain

> **Kind:** Primitive

Run the operator half of the `paykit` process: every command the admin Api
serves, over the deployment at `PAYKIT_URL`, with the session `BillingCli`
reads from the environment.

The command line is `effect/cli`'s own derived command, so `--help`, `--json`
and the flag names are the ones the Api declares. It needs the platform
services `@effect/platform-node` provides, which is why the binary provides
them and this function only states the requirement.

### Reaching a deployment

```sh
PAYKIT_URL=https://billing.example.com/api PAYKIT_ACTOR=ops_1 \\
  paykit grant-credits acct_123 --amount 250
```

## connectPostgres

> **Kind:** Primitive

A Postgres connection from a URL, for the `paykit` binary: an
`@effect/sql-pg` pool opened on the command's scope and closed when it ends.

Import it from `@potion.run/paykit/Cli` only in a Node or Bun process. A
Worker uses `Database/Postgres`, where the pool belongs to the request.
