---
title: "Client"
description: "The billing model on a Postgres client the application already opened — an @effect/sql-pg client, which is what drizzle-orm/effect-postgres and Alchemy's SQL.Postgres both hold."
---

> **Source:** [`packages/paykit/src/Database/Client.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/Database/Client.ts#L33)
> **Kind:** Layer · **Product:** Postgres · **Provides:** `paykit/Database` · **Peer dependencies:** `@effect/sql-pg`, `pg`

The billing model on a Postgres client the application already opened — an
`@effect/sql-pg` client, which is what `drizzle-orm/effect-postgres` and
Alchemy's `SQL.Postgres` both hold.

This is the adapter for a host whose client is an Effect `SqlClient` rather
than a raw `pg` Pool: `Drizzle(...)` unwraps a `pg` pool, while an
`EffectPgDatabase` has no `$client` at all. Pass the client itself and every
statement runs on the pool the application already owns — one pool, one
transaction boundary, no second connection string.

The runtime client is not a deploy connection. Migrations open their own pool
from `migrate` (deferred to the deploy, so a Worker bundle never carries the
driver), which is the same split `Postgres(hyperdrive.connectionString, {
migrate })` states for a connection source.

Import it from `@potion.run/paykit/Database/Client`, not the barrel: the
client is an `@effect/sql-pg` value, an optional peer this module only names
in its type.

## The client your application already has

```typescript
import * as SQL from "@alchemy.run/sql/Postgres";
import { Client } from "@potion.run/paykit/Database/Client";

const sql = yield* SQL.Postgres({ url: hyperdrive.connectionString });

Effect.gen(function* () {
  yield* Deploy.BillingStack("Billing", { ...billing, migrate: true });
}).pipe(Effect.provide(Client(sql, {
  schema: "billing",
  migrate: Config.redacted("POSTGRES_URL"),
})));
```

## A client opened inside the effect

```typescript
const Store = Client(pgliteSqlClient, { schema: "billing", migrate: false });
```
