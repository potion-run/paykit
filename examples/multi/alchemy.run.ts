import * as Cloudflare from "@alchemy.run/cloudflare";
import { Paykit } from "@potion.run/paykit";
import { PolarBilling, polarProviders } from "@potion.run/paykit-polar";
import { Deploy } from "@potion.run/paykit/Deploy";
import * as Alchemy from "alchemy";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { billingCatalog, polarTiers } from "./src/catalog.ts";

/**
 * The stack: one catalog, two providers.
 *
 * `PolarBilling` provisions the products the catalog states and reconciles the
 * webhook endpoint, and returns the provider `BillingStack` validates. `Manual`
 * is the fallback for an account that holds no vendor reference. Both are
 * declared to the same stack, so the deploy records which plans each can sell
 * and refuses a catalog with no purchase path.
 *
 * The deploy's Polar token comes from the Alchemy AuthProvider (`POLAR_API_KEY`
 * or the selected profile), and the stack is pinned to the sandbox.
 */
const providers = Layer.mergeAll(Cloudflare.providers(), Deploy.providers()).pipe(
  Layer.provideMerge(polarProviders({ server: "sandbox" })),
);

const MultiExample = Alchemy.Stack(
  "PaykitMultiExample",
  {
    providers,
    state: Alchemy.localState(),
  },
  Effect.gen(function* () {
    const polar = yield* PolarBilling("PolarBilling", {
      server: "sandbox",
      origin: "https://app.example.com",
      tiers: polarTiers,
    });

    // Manual is the fallback, Polar the merchant of record. A purchase routes by
    // the account's `refs`, so the order here is what a new account starts on,
    // not what an existing one moves to.
    const recorded = yield* Deploy.BillingStack("Billing", {
      catalog: billingCatalog,
      money: [Paykit.Manual(), polar],
    });

    const worker = yield* Cloudflare.Worker("MultiWorker", {
      main: "./src/MultiWorker.ts",
      env: {
        POLAR_API_KEY: polar.accessToken,
        POLAR_WEBHOOK_SECRET: polar.webhookEndpoint.secret,
        POLAR_PRODUCT_PRO: polar.sold.products.pro,
        POLAR_MESSAGES_METER: polar.sold.meters.messages,
      },
    });

    return {
      url: worker.url.as<string>(),
      tiers: recorded.tiers,
      providers: recorded.money.map((provider) => provider.name),
      products: polar.sold.products,
      meters: polar.sold.meters,
    };
  }).pipe(Effect.orDie),
);

export default MultiExample;
