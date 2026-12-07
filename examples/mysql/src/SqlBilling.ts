import { InsecureDevGuards, Paykit, type SqlExecutor, SqlEventLog } from "@potion.run/paykit";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { billing, ProviderLive } from "./billing.config.ts";

/** What `billingOnMysql` gives back: the log for a test's reads, and the world. */
export interface BillingOnMySQL {
  readonly log: SqlEventLog;
  readonly world: ReturnType<typeof worldOn>;
}

const worldOn = (sql: SqlExecutor) =>
  Paykit.world({
    ...billing,
    database: Layer.succeed(Paykit.Database, {
      dialect: "mysql",
      runtime: Effect.succeed(sql),
    }),
    guards: InsecureDevGuards,
  }).pipe(Layer.provide(ProviderLive), Layer.provide(RuntimeContext.phantom));

/**
 * The model on MySQL. MySQL's namespace is the connection's database, so no
 * schema is passed: every table is quoted with backticks and lives in the
 * database the URL names.
 *
 * A deployment passes the `Database` layer to `Paykit.world`; this is the same
 * graph with the executor supplied rather than acquired.
 */
export const billingOnMysql = (
  sql: SqlExecutor,
  options: { readonly now: () => number },
): BillingOnMySQL => ({
  log: SqlEventLog(sql, { now: options.now }),
  world: worldOn(sql),
});
