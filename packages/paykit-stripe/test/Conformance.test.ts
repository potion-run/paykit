import { describe, it } from "@alchemy.run/test";
import { paymentsConformance } from "@potion.run/paykit";
import * as Effect from "effect/Effect";
import { PaymentsStripe } from "../src/Payments.ts";

const price = { amount: 1900, currency: "usd", interval: "month" as const };
const unitPrice = { amount: 2, currency: "usd" } as const;
const seatPrice = { amount: 500, currency: "usd" } as const;

/**
 * The adapter with every operation its bindings can supply, so the suite runs
 * its declared branch against the real mapping rather than a fake. A provider
 * that declares a capability the vendor cannot implement would fail here.
 */
const provider = PaymentsStripe({
  bindings: {
    createCheckoutSession: ({ priceIds }) =>
      Effect.succeed({ url: `https://stripe.test/checkout/${priceIds.join(",")}` }),
    createCustomerSession: ({ account }) =>
      Effect.succeed({ url: `https://stripe.test/portal/${account}` }),
    createSetupSession: () => Effect.succeed({ url: "https://stripe.test/setup" }),
    createRefund: () => Effect.succeed({ refundId: "re_conformance" }),
    createInvoice: () => Effect.succeed({ invoiceId: "in_conformance" }),
    charge: () => Effect.succeed({ chargeId: "ch_conformance" }),
    reportUsage: () => Effect.succeed({}),
    setQuantity: () => Effect.succeed({}),
  },
  tiers: {
    pro: {
      price,
      priceId: "price_1",
      usage: { messages: { unitPrice, priceId: "price_msg" } },
      seats: { seats: { unitPrice: seatPrice, priceId: "price_seat" } },
    },
  },
});

describe("Stripe conformance", () => {
  for (const check of paymentsConformance(provider)) {
    it.effect(check.name, () => check.run);
  }
});
