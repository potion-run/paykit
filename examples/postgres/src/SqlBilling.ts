import { InsecureDevGuards, Paykit, type SqlExecutor, SqlEventLog } from "@potion.run/paykit";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Layer from "effect/Layer";
import { billing, ProviderLive } from "./billing.config.ts";

/** What `billingOnPostgres` gives back: the log for a test's reads, and the world. */
export interface BillingOnPostgres {
  readonly log: SqlEventLog;
  readonly world: ReturnType<typeof worldOn>;
}

const worldOn = (sql: SqlExecutor, schema: string) =>
  Paykit.world({
    ...billing,
    database: Paykit.Executor(sql, { schema }),
    guards: InsecureDevGuards,
  }).pipe(Layer.provide(ProviderLive), Layer.provide(RuntimeContext.phantom));

/**
 * The model on the executor a test already opened. A deployment passes the
 * same `Database` layer to `Paykit.world` from its Hyperdrive connection; this
 * is that graph with the connection supplied rather than acquired.
 *
 * `schema` names the Postgres schema both stores use, and must match the one
 * the deploy migrates. It defaults to `billing`.
 */
export const billingOnPostgres = (
  sql: SqlExecutor,
  options: { readonly now: () => number; readonly schema?: string },
): BillingOnPostgres => {
  const schema = options.schema ?? "billing";

  return {
    log: SqlEventLog(sql, { now: options.now, schema }),
    world: worldOn(sql, schema),
  };
};
