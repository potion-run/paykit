import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Database, type DatabaseService } from "./Database.ts";
import { DriverUnavailable } from "./Drivers.ts";

/** What a SQLite target needs: a file, or `:memory:` (the default). */
export interface SqliteOptions {
  /**
   * The database file. Absent means `:memory:`, which is right for a test and
   * wrong for a deployment — a Worker cannot open a local file.
   */
  readonly filename?: string;
}

/**
 * A `bun:sqlite` billing database — development, tests, and a single-process
 * host. The same file is opened for the runtime and for migrations, so
 * `Paykit.sync` and the model read one database.
 *
 * `bun:sqlite` is loaded when the layer is built, not when this module is
 * imported, so a Node process can import the package graph that mentions
 * SQLite and still fail only where it asks for the driver. Under a runtime
 * without it the layer dies with a message naming the alternative.
 *
 * Import it from `@potion.run/paykit/Database/Sqlite`, not the barrel: it pulls
 * `bun:sqlite`, which a Node consumer must not load.
 *
 * ### A durable model in one process
 * **Example:** Migrate the file, then serve from it
 * ```ts
 * import { Sqlite } from "@potion.run/paykit/Database/Sqlite";
 *
 * const SqliteDb = Sqlite({ filename: "billing.db" });
 *
 * Effect.gen(function* () {
 *   const database = yield* Paykit.Database;
 *   yield* Paykit.sync(yield* database.runtime); // or a deploy step
 * }).pipe(Effect.provide(SqliteDb));
 * ```
 *
 * @layer
 * @provides paykit/Database
 * @product SQLite
 */
export const Sqlite = (options: SqliteOptions = {}): Layer.Layer<Database> => {
  const filename = options.filename ?? ":memory:";

  return Layer.effect(
    Database,
    Effect.gen(function* () {
      const { SqliteDriver } = yield* deferredSqliteDriver();

      const open = () =>
        Effect.acquireRelease(
          Effect.sync(() => SqliteDriver({ filename })),
          (sql) => Effect.sync(() => sql.close()),
        );

      return {
        dialect: "sqlite",
        runtime: open(),
        migrate: {
          identity: { filename },
          connect: Effect.succeed(open()),
        },
      } satisfies DatabaseService;
    }),
  );
};

/**
 * `bun:sqlite` is not a Node or Worker module, so the driver loads at the point
 * a host asks for a file. A missing runtime is a defect with a named
 * alternative, not a module resolution failure at import time.
 */
const deferredSqliteDriver = () =>
  Effect.tryPromise({
    try: () => import("../Store/SqliteDriver.ts"),
    catch: (cause) => new DriverUnavailable({ driver: "bun:sqlite", cause }),
  }).pipe(
    Effect.catchTag("DriverUnavailable", () =>
      Effect.die(
        new Error(
          "Paykit(Database.Sqlite): `bun:sqlite` is not available in this runtime. " +
            "Run under Bun, or open the executor yourself and provide " +
            "`Database/Client` (Postgres) or `Database.Executor`.",
        ),
      ),
    ),
  );
