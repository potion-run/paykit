import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type { SqlExecutor } from "../Store/Sql.ts";
import { Database, type DatabaseService } from "./Database.ts";

/** What an executor target adds beyond the executor itself. */
export interface ExecutorOptions {
  /** The Postgres schema, when the executor has one. SQLite and MySQL ignore it. */
  readonly schema?: string;
  /**
   * Deploy-time migration support. `"external"` when the host owns its schema
   * and another pipeline applies paykit's DDL — the default here, because a
   * host that already opened the executor was given no connection to migrate
   * through.
   */
  readonly migrate?: DatabaseService["migrate"];
}

/**
 * A billing database over an executor the host already opened.
 *
 * The target layers (`D1`, `Postgres`, `Sqlite`, `MySQL`, `Drizzle`) each own
 * a connection source. This one takes the executor itself, which is what a test
 * has — a migrated SQLite or D1-shaped handle — and what a host that already
 * owns a pool can pass without opening a second one.
 *
 * `runtime` is the executor every time; it is not acquired or closed by the
 * layer. The caller owns the executor's lifetime, exactly as it did before the
 * layer existed.
 *
 * ### A world over a test's executor
 * **Example:** The same world, a SQLite handle
 * ```ts
 * const World = Paykit.world({
 *   ...billing,
 *   database: Executor(sql),
 *   guards: InsecureDevGuards,
 * });
 * ```
 *
 * @layer
 * @provides paykit/Database
 */
export const Executor = (
  executor: SqlExecutor,
  options: ExecutorOptions = {},
): Layer.Layer<Database> =>
  Layer.succeed(Database, {
    dialect: executor.dialect,
    ...(options.schema === undefined ? {} : { schema: options.schema }),
    runtime: Effect.succeed(executor),
    ...(options.migrate === undefined
      ? { migrate: "external" as const }
      : { migrate: options.migrate }),
  });
