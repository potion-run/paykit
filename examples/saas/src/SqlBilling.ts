import {
  type D1Like,
  d1Executor,
  InsecureDevGuards,
  Paykit,
  type SqlExecutor,
  SqlEventLog,
} from "@potion.run/paykit";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Layer from "effect/Layer";
import { billing, ProviderLive, refill } from "./billing.config.ts";

/** What `billingOn` gives back: the log for a test's writes, and the world. */
export interface BillingOnSql {
  readonly log: SqlEventLog;
  readonly world: ReturnType<typeof worldOn>;
}

const worldOn = (sql: SqlExecutor) =>
  Paykit.world({
    ...billing,
    database: Paykit.Executor(sql),
    guards: InsecureDevGuards,
    autoTopUp: refill,
  }).pipe(Layer.provide(ProviderLive), Layer.provide(RuntimeContext.phantom));

/**
 * The model on an executor a test already opened. A deployment passes the
 * `Database` layer to `Paykit.world` instead — this is the same graph, with the
 * executor supplied rather than acquired.
 *
 * `now` stays a parameter so a test that writes through `log` pins time; the
 * world itself reads the host's `Clock`.
 */
export const billingOn = (
  sql: SqlExecutor,
  options: { readonly now: () => number },
): BillingOnSql => ({
  log: SqlEventLog(sql, { now: options.now }),
  world: worldOn(sql),
});

/** The same graph over a D1-shaped target, which is what a test passes. */
export const billingOnSql = (d1: D1Like, options: { readonly now: () => number }): BillingOnSql =>
  billingOn(d1Executor(d1), options);
