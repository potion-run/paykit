import * as Data from "effect/Data";
import * as Effect from "effect/Effect";

// A driver package is an optional peer, so it is loaded at the point a host
// opens a connection rather than when the module that names it is imported.
// Alchemy's own `Drizzle.Postgres` defers its driver imports the same way: the
// export map resolves without the peer installed, and only the path that needs
// the driver asks for it.

/** A driver package the host did not install. */
export class DriverUnavailable extends Data.TaggedError("DriverUnavailable")<{
  /** The package that is missing, as the install line names it. */
  readonly driver: string;
  /** What the runtime threw while loading it. */
  readonly cause: unknown;
}> {}

/** Install the driver, or give the host an executor it already opened. */
const unavailable =
  (driver: string, install: string) =>
  (error: DriverUnavailable): Effect.Effect<never> =>
    Effect.die(
      new Error(
        `Paykit: ${install} ${driver === "bun:sqlite" ? "is" : "are"} optional ` +
          `${driver === "bun:sqlite" ? "for this target and" : "peers and"} was not found. ` +
          "Install it beside `@potion.run/paykit`, or supply an executor the application " +
          "already opened (`Database/Client` for a Postgres client, `Database.Executor` for " +
          "any executor).",
        { cause: error.cause },
      ),
    );

/** `@alchemy.run/sql/Postgres` — an `@effect/sql-pg` pool — loaded on demand. */
export const sqlPostgres = () =>
  Effect.tryPromise({
    try: () => import("@alchemy.run/sql/Postgres"),
    catch: (cause) => new DriverUnavailable({ driver: "@effect/sql-pg", cause }),
  }).pipe(
    Effect.catchTag(
      "DriverUnavailable",
      unavailable("@effect/sql-pg", "`@effect/sql-pg` and `pg`"),
    ),
  );

/** `@alchemy.run/sql/MySQL` — an `@effect/sql-mysql2` pool — loaded on demand. */
export const sqlMySQL = () =>
  Effect.tryPromise({
    try: () => import("@alchemy.run/sql/MySQL"),
    catch: (cause) => new DriverUnavailable({ driver: "@effect/sql-mysql2", cause }),
  }).pipe(
    Effect.catchTag(
      "DriverUnavailable",
      unavailable("@effect/sql-mysql2", "`@effect/sql-mysql2` and `mysql2`"),
    ),
  );
