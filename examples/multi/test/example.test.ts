import { describe, expect, it } from "@alchemy.run/test";
import { AttachProviderRef, moneyRoutes, Paykit, Subscription } from "@potion.run/paykit";
import type { PolarClient } from "@potion.run/paykit-polar";
import * as Effect from "effect/Effect";
import { providersOf, worldOptions, type MultiEnv } from "../src/Billing.ts";

const manualAccount = "acct_multi_manual";
const polarAccount = "acct_multi_polar";

const env: MultiEnv = {
  POLAR_API_KEY: "polar_test",
  POLAR_WEBHOOK_SECRET: "whsec_multi",
  POLAR_PRODUCT_PRO: "prod_multi",
  POLAR_MESSAGES_METER: "paykit_test_messages",
};

/** A stand-in for Polar: no key, no account, the same calls a deployment makes. */
const recording = (asked: Array<Record<string, unknown>> = []): PolarClient => ({
  createCheckoutSession: (request) =>
    Effect.sync(() => {
      asked.push(request);

      return { url: `https://polar.test/checkout/${request.productId}` };
    }),
  createCustomerSession: () => Effect.sync(() => ({ url: "https://polar.test/portal" })),
  createInvoice: () => Effect.sync(() => ({ invoiceId: "ord_proration" })),
  createRefund: () => Effect.sync(() => ({ refundId: "re_test" })),
  reportUsage: () => Effect.sync(() => ({})),
});

const asked: Array<Record<string, unknown>> = [];
const providers = providersOf(env, recording(asked));
const world = Paykit.world(worldOptions(providers));

describe("one catalog, two providers", () => {
  it("runs the fallback first and declares both providers to the stack", () => {
    expect(providers.map((provider) => provider.name)).toEqual(["manual", "polar"]);
    expect(providers[0]!.kind).toBe("manual");
    expect(providers[1]!.kind).toBe("merchant_of_record");
    // The catalog is the same object either way: no vendor id reaches it.
    expect(providers[1]!.prices).toEqual({
      pro: { amount: 1900, currency: "usd", interval: "month" },
    });
  });

  it.live("a new account has no refs, so the fallback invoices it", () =>
    Effect.gen(function* () {
      const routes = yield* moneyRoutes(providers[0]!);
      const purchase = yield* routes.purchase(manualAccount, "pro");

      // Manual has no hosted checkout: the account is invoiced, and the ref it
      // records is Manual's, which is what pins every later purchase.
      expect("invoiceId" in purchase).toBe(true);

      const state = yield* (yield* Subscription).get(Subscription.ref(manualAccount));
      expect(Object.keys(state.refs)).toEqual(["manual"]);
    }).pipe(Effect.provide(world)),
  );

  it.live("an account pinned to Polar checks out through it, not the fallback", () =>
    Effect.gen(function* () {
      const subscription = yield* Subscription;

      // An account that bought through Polar before this deployment existed
      // holds Polar's ref, so the merchant of record keeps it.
      yield* subscription.send(
        new AttachProviderRef({
          account: Subscription.ref(polarAccount).id,
          provider: "polar",
          refs: { customer: "cus_multi" },
        }),
      );

      // The fallback's routes are the ones asking; the account's ref decides.
      const routes = yield* moneyRoutes(providers[0]!);
      const purchase = yield* routes.purchase(polarAccount, "pro");

      expect("url" in purchase).toBe(true);

      if ("url" in purchase) expect(purchase.url).toBe("https://polar.test/checkout/prod_multi");

      expect(asked[0]?.productId).toBe("prod_multi");

      const state = yield* subscription.get(Subscription.ref(polarAccount));
      expect(Object.keys(state.refs)).toEqual(["polar"]);
    }).pipe(Effect.provide(world)),
  );
});
