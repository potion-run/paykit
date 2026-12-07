import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Stripe from "@alchemy.run/stripe";
import { StripeBilling } from "@potion.run/paykit-stripe";
import { Deploy } from "@potion.run/paykit/Deploy";
import * as Alchemy from "alchemy";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Billing, billingCatalog } from "./src/catalog.ts";

/**
 * The stack: `StripeBilling` creates the products, prices, meters and webhook
 * endpoint the catalog states and returns the deploy's sold handles; `BillingStack`
 * validates the `Billing` tag, so the tier prices are declared once. The Worker receives the lookup keys and
 * meter name from `billing.sold`, and the signing secret the endpoint minted,
 * through its environment; nothing in `src/StripeWorker.ts` names a vendor id.
 *
 * `STRIPE_API_KEY` reaches both halves: `Stripe.providers()` reconciles the
 * vendor objects with it, and the runtime provider here checks out and verifies
 * deliveries with it. `STRIPE_WEBHOOK_SECRET` is the secret `StripeBilling`
 * minted when it created the endpoint at `https://app.example.com/webhooks/stripe`,
 * so the Worker verifies Stripe's own signature without a copy of the secret in
 * configuration.
 */
const StripeExample = Alchemy.Stack(
  "PaykitStripeExample",
  {
    providers: Layer.mergeAll(Cloudflare.providers(), Deploy.providers()).pipe(
      Layer.provideMerge(Stripe.providers()),
    ),
    state: Alchemy.localState(),
  },
  Effect.gen(function* () {
    const secretKey = yield* Config.Redacted("STRIPE_API_KEY");

    // The Stripe resources are declared here, so the stack's provider
    // collection is provided to the call that creates them.
    const stripe = yield* StripeBilling("StripeBilling", {
      secretKey,
      origin: "https://app.example.com",
      tiers: Billing.tiers ?? {},
    }).pipe(Effect.provide(Stripe.providers()));

    const recorded = yield* Deploy.BillingStack("Billing", {
      catalog: billingCatalog,
      money: [Billing],
    });

    const worker = yield* Cloudflare.Worker("StripeWorker", {
      main: "./src/StripeWorker.ts",
      env: stripe.bindings,
    });

    return {
      url: worker.url.as<string>(),
      tiers: recorded.tiers,
      prices: stripe.sold.prices,
      meters: stripe.sold.meters,
    };
  }).pipe(Effect.orDie),
);

export default StripeExample;
