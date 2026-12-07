// `Database/Client` is the adapter for the Postgres client an application
// already holds — an `@effect/sql-pg` pool, which is what
// `drizzle-orm/effect-postgres` keeps inside an `EffectPgDatabase`. The Drizzle
// layer unwraps a `pg` pool, and an effect database has no `$client` at all, so
// this is the path for the Effect-native driver.
import { describe, expect, it } from "@alchemy.run/test";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";
import { Client } from "../../src/Database/Client.ts";
import { Database } from "../../src/Database/Database.ts";
import { asyncOf } from "../../src/Store/Sql.ts";

/** The two methods `postgresExecutor` uses, recording what it asked for. */
const fakeClient = () => {
  const calls: string[] = [];
  let transactions = 0;

  const client = {
    unsafe: (statement: string) =>
      Effect.sync(() => {
        calls.push(statement);

        return [] as ReadonlyArray<Record<string, unknown>>;
      }),
    withTransaction: (effect: Effect.Effect<unknown, unknown, unknown>) =>
      Effect.sync(() => {
        transactions++;
      }).pipe(Effect.andThen(effect)),
  } as unknown as SqlClient.SqlClient;

  return { client, calls, transactions: () => transactions };
};

describe("the client layer", () => {
  it.live("runs on the pool the application already owns", () => {
    const { client, calls } = fakeClient();

    return Effect.gen(function* () {
      const database = yield* Database;

      expect(database.dialect).toBe("postgres");
      expect(database.schema).toBe("billing");
      // The runtime client is not a deploy connection: the opt-out is explicit.
      expect(database.migrate).toBe("external");

      const sql = yield* database.runtime;
      yield* asyncOf(sql).query("SELECT * FROM t WHERE a = ?", [1]);

      expect(calls).toEqual(["SELECT * FROM t WHERE a = $1"]);
    }).pipe(
      Effect.provide(Client(client, { migrate: false })),
      Effect.provide(RuntimeContext.phantom),
    );
  });

  it.live("takes a client the layer opens", () => {
    const { client } = fakeClient();

    return Effect.gen(function* () {
      const database = yield* Database;

      expect(database.dialect).toBe("postgres");
      expect(database.schema).toBe("billing");
    }).pipe(
      Effect.provide(Client(Effect.succeed(client), { migrate: false })),
      Effect.provide(RuntimeContext.phantom),
    );
  });

  it.live("keeps the runtime client as the executor", () => {
    const { client } = fakeClient();

    return Effect.gen(function* () {
      const database = yield* Database;
      const first = yield* database.runtime;
      const second = yield* database.runtime;

      // The pool belongs to the caller, so the layer hands out the same
      // executor every acquisition and never opens or closes one itself.
      expect(first).toBe(second);
    }).pipe(
      Effect.provide(Client(client, { migrate: false })),
      Effect.provide(RuntimeContext.phantom),
    );
  });
});
