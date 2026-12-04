import { describe, it } from "@alchemy.run/test";
import { paymentsConformance } from "@potion.run/paykit";
import * as Effect from "effect/Effect";
import { PaymentsPolar } from "../src/Payments.ts";

const price = { amount: 1900, currency: "usd", interval: "month" as const };
const unitPrice = { amount: 2, currency: "usd" } as const;
const seatPrice = { amount: 500, currency: "usd" } as const;

/**
 * The adapter with every operation its bindings can supply, so the suite runs
 * its declared branch against the real mapping rather than a fake. A provider
 * that declares a capability the vendor cannot implement would fail here.
 */
const provider = PaymentsPolar({
  bindings: {
    createCheckoutSession: ({ productId }) =>
      Effect.succeed({ url: `https://polar.test/checkout/${productId}` }),
    createCustomerSession: ({ account }) =>
      Effect.succeed({ url: `https://polar.test/portal/${account}` }),
    createSetupSession: () => Effect.succeed({ url: "https://polar.test/setup" }),
    createRefund: () => Effect.succeed({ refundId: "re_conformance" }),
    createInvoice: () => Effect.succeed({ invoiceId: "ord_conformance" }),
    reportUsage: () => Effect.succeed({}),
    setQuantity: () => Effect.succeed({}),
  },
  tiers: {
    pro: {
      price,
      productId: "prod_conformance",
      usage: { messages: unitPrice },
      seats: { seats: seatPrice },
    },
  },
});

describe("Polar conformance", () => {
  for (const check of paymentsConformance(provider)) {
    it.effect(check.name, () => check.run);
  }
});
