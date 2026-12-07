import {
  connectionSourceDigest,
  resolveConnectionSource,
  type StaticConnectionSource,
} from "@alchemy.run/sql/ConnectionSource";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as SqlClient from "effect/sql/SqlClient";
import { postgresExecutor } from "../Store/PostgresDriver.ts";
import { DEFAULT_SCHEMA } from "../Store/Tables.ts";
import { Database, type DatabaseMigrate, type DatabaseService } from "./Database.ts";
import { sqlPostgres } from "./Drivers.ts";

/** How to run paykit on a Postgres client the application already opened. */
export interface ClientOptions {
  /** The Postgres schema every `billing_*` table lives in. Defaults to `billing`. */
  readonly schema?: string;
  /**
   * Non-secret identity of the target, recorded in the migration Action's
   * input. Defaults to a digest of the deploy connection; pass your own when
   * two databases in one deploy share a schema and a name.
   */
  readonly identity?: Record<string, unknown>;
  /**
   * The deploy's own connection: a literal URL, a `Redacted`, a resource Output
   * or `Config`. A runtime client is not a deploy connection, so a Worker's
   * Hyperdrive string cannot stand in for it — pass the origin URL, or `false`
   * when another pipeline applies paykit's DDL.
   */
  readonly migrate?: StaticConnectionSource | false;
}

/**
 * The billing model on a Postgres client the application already opened — an
 * `@effect/sql-pg` client, which is what `drizzle-orm/effect-postgres` and
 * Alchemy's `SQL.Postgres` both hold.
 *
 * This is the adapter for a host whose client is an Effect `SqlClient` rather
 * than a raw `pg` Pool: `Drizzle(...)` unwraps a `pg` pool, while an
 * `EffectPgDatabase` has no `$client` at all. Pass the client itself and every
 * statement runs on the pool the application already owns — one pool, one
 * transaction boundary, no second connection string.
 *
 * The runtime client is not a deploy connection. Migrations open their own pool
 * from `migrate` (deferred to the deploy, so a Worker bundle never carries the
 * driver), which is the same split `Postgres(hyperdrive.connectionString, {
 * migrate })` states for a connection source.
 *
 * Import it from `@potion.run/paykit/Database/Client`, not the barrel: the
 * client is an `@effect/sql-pg` value, an optional peer this module only names
 * in its type.
 *
 * ### The client your application already has
 * **Example:** Hyperdrive at runtime, the origin URL for the deploy
 * ```typescript
 * import * as SQL from "@alchemy.run/sql/Postgres";
 * import { Client } from "@potion.run/paykit/Database/Client";
 *
 * const sql = yield* SQL.Postgres({ url: hyperdrive.connectionString });
 *
 * Effect.gen(function* () {
 *   yield* Deploy.BillingStack("Billing", { ...billing, migrate: true });
 * }).pipe(Effect.provide(Client(sql, {
 *   schema: "billing",
 *   migrate: Config.redacted("POSTGRES_URL"),
 * })));
 * ```
 *
 * ### A client opened inside the effect
 * **Example:** An executor from a PGlite client, migrations off
 * ```typescript
 * const Store = Client(pgliteSqlClient, { schema: "billing", migrate: false });
 * ```
 *
 * @layer
 * @provides paykit/Database
 * @peer @effect/sql-pg
 * @peer pg
 * @product Postgres
 */
export const Client = <R = never>(
  client: SqlClient.SqlClient | Effect.Effect<SqlClient.SqlClient, never, R>,
  options: ClientOptions = {},
): Layer.Layer<Database, never, R> =>
  Layer.effect(
    Database,
    Effect.gen(function* () {
      const sql = Effect.isEffect(client) ? yield* client : client;
      const schema = options.schema ?? DEFAULT_SCHEMA;
      const migrate = yield* migrateOf(options);

      return {
        dialect: "postgres",
        schema,
        runtime: Effect.succeed(postgresExecutor(sql)),
        ...(migrate === undefined ? {} : { migrate }),
      } satisfies DatabaseService;
    }),
  );

const migrateOf = (options: ClientOptions): Effect.Effect<DatabaseService["migrate"]> => {
  const source = options.migrate;

  if (source === false) return Effect.succeed("external");

  if (source === undefined) return Effect.succeed(undefined);

  const identity = options.identity ?? { urlDigest: connectionSourceDigest(source) };

  const migrate: DatabaseMigrate = {
    identity,
    connect: Effect.succeed(
      Effect.gen(function* () {
        const SQL = yield* sqlPostgres();
        const url = yield* resolveConnectionSource(source);

        return postgresExecutor(yield* SQL.Postgres({ url }));
      }),
    ),
  };

  return Effect.succeed(migrate);
};
