import * as Cloudflare from "@alchemy.run/cloudflare";
import { PolarBilling, polarProviders } from "@potion.run/paykit-polar";
import { Deploy } from "@potion.run/paykit/Deploy";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Billing, billingCatalog } from "./src/catalog.ts";

/**
 * The stack: `PolarBilling` creates the products the catalog states and
 * reconciles the webhook endpoint Polar delivers to, then returns the deploy's sold handles;
 * `BillingStack` validates the `Billing` tag, so the tier prices are declared once. The Worker
 * receives the product and meter ids and the endpoint's signing secret from
 * `billing` through its environment; nothing in `src/PolarWorker.ts` names a
 * vendor id, and no one sets `POLAR_WEBHOOK_SECRET` by hand.
 *
 * The deploy's token is resolved by the Alchemy AuthProvider: `POLAR_API_KEY`
 * from the environment, otherwise the selected `ALCHEMY_PROFILE`. The stack is
 * always pinned to Polar's sandbox, so a production token cannot create
 * production objects from this example. The Worker still receives the token in
 * its own environment, because a Worker has no profile store.
 */
const providers = Layer.mergeAll(Cloudflare.providers(), Deploy.providers()).pipe(
  Layer.provideMerge(polarProviders({ server: "sandbox" })),
);

const PolarExample = Alchemy.Stack(
  "PaykitPolarExample",
  {
    providers,
    state: Alchemy.localState(),
  },
  Effect.gen(function* () {
    const polar = yield* PolarBilling("PolarBilling", {
      server: "sandbox",
      origin: "https://app.example.com",
      tiers: Billing.tiers ?? {},
    });

    const recorded = yield* Deploy.BillingStack("Billing", {
      catalog: billingCatalog,
      money: [Billing],
    });

    const worker = yield* Cloudflare.Worker("PolarWorker", {
      main: "./src/PolarWorker.ts",
      env: polar.bindings,
    });

    return {
      url: worker.url.as<string>(),
      tiers: recorded.tiers,
      products: polar.sold.products,
      meters: polar.sold.meters,
    };
  }).pipe(Effect.orDie),
);

export default PolarExample;
