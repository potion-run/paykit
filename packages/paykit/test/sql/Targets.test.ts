// The bug this property reproduces: `Database/Drizzle` unwraps `db.$client`,
// and the database `drizzle-orm/effect-postgres` builds has no `$client` at
// all, so the Effect-native driver had no adapter — and the refusal sent the
// reader to `Database/Sqlite`, which is the wrong fix.
//
// The property is over the adapters: every Postgres target answers one
// `DatabaseService` contract, and the one shape that cannot be adopted is
// refused with the name of the layer that can.
import { describe, expect, it } from "@alchemy.run/test";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import type * as SqlClient from "effect/sql/SqlClient";
import { Client } from "../../src/Database/Client.ts";
import { Database, type DatabaseService } from "../../src/Database/Database.ts";
import { Drizzle } from "../../src/Database/Drizzle.ts";
import { Postgres } from "../../src/Database/Postgres.ts";
import type { PgClientLike, PgPoolLike } from "../../src/Store/PostgresDriver.ts";
import { asyncOf } from "../../src/Store/Sql.ts";

/** A pool that records every statement the adapter sends it. */
const fakePool = () => {
  const statements: string[] = [];

  const client: PgClientLike = {
    query: (sql) => {
      statements.push(sql);

      return Promise.resolve({ rows: [] });
    },
    release: () => undefined,
  };

  const pool: PgPoolLike = {
    query: (sql) => {
      statements.push(sql);

      return Promise.resolve({ rows: [] });
    },
    connect: () => Promise.resolve(client),
  };

  return { pool, statements };
};

/** The smallest client `postgresExecutor` uses, recording the statement. */
const fakeClient = () => {
  const statements: string[] = [];

  const client = {
    unsafe: (statement: string) =>
      Effect.sync(() => {
        statements.push(statement);

        return [] as ReadonlyArray<Record<string, unknown>>;
      }),
    withTransaction: (effect: Effect.Effect<unknown, unknown, unknown>) => effect,
  } as unknown as SqlClient.SqlClient;

  return { client, statements };
};

const targets = [
  { name: "Postgres", layer: () => Postgres(Redacted.make("postgres://u:p@localhost:5432/db")) },
  { name: "Drizzle", layer: () => Drizzle({ $client: fakePool().pool }) },
  { name: "Client", layer: () => Client(fakeClient().client, { migrate: false }) },
] as const;

describe("every Postgres target answers one contract", () => {
  for (const target of targets) {
    it.effect(`${target.name} states the dialect, the schema and a migrate shape`, () =>
      Effect.gen(function* () {
        const database = yield* Database;

        expect(database.dialect).toBe("postgres");
        expect(database.schema).toBe("billing");
        expect(database.migrate === "external" || typeof database.migrate === "object").toBe(true);
      }).pipe(Effect.provide(target.layer()), Effect.scoped),
    );
  }

  it.effect("hosts statements through the executor the adapter hands out", () => {
    const calls = fakeClient();

    return Effect.gen(function* () {
      const database = yield* Database;
      const sql = yield* database.runtime;

      yield* asyncOf(sql).query("SELECT * FROM t WHERE a = ?", [1]);

      expect(calls.statements).toEqual(["SELECT * FROM t WHERE a = $1"]);
    }).pipe(
      Effect.provide(Client(calls.client, { migrate: false })),
      Effect.scoped,
      Effect.provide(RuntimeContext.phantom),
    );
  });
});

describe("the database a Drizzle effect client holds", () => {
  it.effect("is refused with the layer that adopts it", () =>
    Effect.gen(function* () {
      // `EffectPgDatabase` carries no `$client`; the one `pg`-shaped property
      // it does not have is the whole reason `Database/Client` exists.
      const exit = yield* Effect.exit(
        Effect.service(Database).pipe(Effect.provide(Drizzle({ $client: undefined }))),
      );

      expect(exit._tag).toBe("Failure");
      expect(String(exit)).toContain("Database/Client");
      expect(String(exit)).not.toContain("Database/Sqlite");
    }),
  );
});

describe("the migrate shape", () => {
  it.effect("is explicit: a target either states a connection, opts out, or refuses", () =>
    Effect.gen(function* () {
      const database = yield* Database;
      const migrate: DatabaseService["migrate"] = database.migrate;

      expect(migrate === "external" || (typeof migrate === "object" && migrate !== null)).toBe(
        true,
      );
    }).pipe(Effect.provide(Client(fakeClient().client, { migrate: false })), Effect.scoped),
  );
});
