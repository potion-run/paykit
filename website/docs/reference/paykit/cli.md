---
title: "Cli"
description: "Exports `main`, `connectPostgres`."
---

> **Source:** [`packages/paykit/src/Cli.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/Cli.ts#L208)

## main

> **Kind:** Primitive

Run the `paykit` process: `migrate` applies and converges the billing schema,
`doctor` compares every read model with the event log it was built from.
Both answer a database URL; `migrate --dry-run` prints the DDL and the
shipped files without connecting.

The exit code is the answer: `0` for success, `1` for drift or a failure the
command printed, `2` for a command line it could not read. Nothing throws: a
process that prints its own diagnosis is the whole point of these two
commands.

### Running it against a database

```sh
paykit migrate --url "$POSTGRES_URL"
paykit doctor --url "$POSTGRES_URL"
```

### Reading it dry

```sh
paykit migrate --dry-run --schema billing
```

## connectPostgres

> **Kind:** Primitive

A Postgres connection from a URL, for the `paykit` binary: an
`@effect/sql-pg` pool opened on the command's scope and closed when it ends.

Import it from `@potion.run/paykit/Cli` only in a Node or Bun process. A
Worker uses `Database/Postgres`, where the pool belongs to the request.
