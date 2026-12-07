import * as Cloudflare from "@alchemy.run/cloudflare";
import { Paykit } from "@potion.run/paykit";
import { Deploy } from "@potion.run/paykit/Deploy";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { billing } from "./src/billing.config.ts";
import BillingWorker from "./src/BillingWorker.ts";

/**
 * The stack: one deploy-time billing stack and the Worker that serves it.
 *
 * `Deploy.BillingStack` validates the catalog and every provider price mapping
 * and records the result in Alchemy state in one call — a deploy re-runs
 * `reconcile`, a no-op deploy diffs to nothing, and `RemovalPolicy.RETAIN`
 * keeps the catalog and the ledger when the stack is destroyed.
 *
 * `Deploy.providers()` is what makes the resource callable at all: a resource
 * with no provider layer cannot reconcile.
 *
 * The `store` this records is a deploy-time kind. The database layer beside it
 * is the connection: the deploy provides it to migrate, and the Worker provides
 * the same layer to `Paykit.world` — one declaration of where the ledger lives.
 */
const BillingExample = Alchemy.Stack(
  "BillingExample",
  {
    providers: Layer.mergeAll(Cloudflare.providers(), Deploy.providers()),
    state: Alchemy.localState(),
  },
  Effect.gen(function* () {
    // The database layer is what turns `migrate: true` into the deploy Action:
    // it supplies the target's identity and its two-stage migration connection.
    const recorded = yield* Deploy.BillingStack("Billing", { ...billing, migrate: true }).pipe(
      Effect.orDie,
    );

    const worker = yield* BillingWorker;

    return {
      url: worker.url.as<string>(),
      tiers: recorded.tiers,
      model: Paykit.Model.modelName,
    };
  }),
);

export default BillingExample;
