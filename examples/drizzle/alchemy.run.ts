import { Paykit } from "@potion.run/paykit";
import { Drizzle } from "@potion.run/paykit/Database/Drizzle";
import { Deploy } from "@potion.run/paykit/Deploy";
import * as Alchemy from "alchemy";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import { billing } from "./src/billing.config.ts";
import { openDrizzle } from "./src/Drizzle.ts";

/**
 * A stack whose deploy-time work is the billing schema on the Postgres pool a
 * Drizzle instance already opened.
 *
 * paykit never uses Drizzle's query builder: `BILLING_SCHEMA` is still the
 * source of the DDL and the stores still write SQL. What the application gains
 * is one connection — the pool Drizzle holds — with paykit's migration Action
 * and its stores running on it.
 */
const DrizzleExample = Alchemy.Stack(
  "PaykitDrizzleExample",
  {
    providers: Deploy.providers(),
    state: Alchemy.localState(),
  },
  Effect.gen(function* () {
    const url = yield* Config.Redacted("POSTGRES_URL");
    const { db } = openDrizzle(Redacted.value(url));

    // The layer unwraps `db.$client` and gives paykit the pool's executor, so a
    // migration and a request share one connection boundary.
    const recorded = yield* Deploy.BillingStack("Billing", { ...billing, migrate: true }).pipe(
      Effect.provide(Drizzle(db, { schema: "billing" })),
    );

    return { tiers: recorded.tiers, model: Paykit.Model.modelName };
  }).pipe(Effect.orDie),
);

export default DrizzleExample;
