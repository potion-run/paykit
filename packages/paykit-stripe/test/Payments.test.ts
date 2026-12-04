import { describe, expect, it } from "@alchemy.run/test";
import { PaymentDeclined, Payments, ProviderCapabilityMissing } from "@potion.run/paykit";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { PaymentsStripe, type StripeBindings } from "../src/Payments.ts";

const price = { amount: 1900, currency: "usd", interval: "month" as const };
const unitPrice = { amount: 2, currency: "usd" } as const;

const stripeFixture: StripeBindings = {
  createCheckoutSession: ({ priceIds }) =>
    Effect.succeed({ url: `https://stripe.test/checkout/${priceIds.join(",")}` }),
  createCustomerSession: ({ account }) =>
    Effect.succeed({ url: `https://stripe.test/portal/${account}` }),
  createRefund: () => Effect.succeed({ refundId: "re_test" }),
};

const withProvider = <A, E, R>(
  provider: ReturnType<typeof PaymentsStripe>,
  effect: Effect.Effect<A, E, R>,
) => effect.pipe(Effect.provide(provider.payments)) as Effect.Effect<A, E, never>;

describe("the Stripe port mapping", () => {
  it.effect("passes the mapped price id to the checkout session", () =>
    Effect.gen(function* () {
      const provider = PaymentsStripe({
        bindings: stripeFixture,
        tiers: { pro: { price, priceId: "price_1" } },
      });

      const url = yield* withProvider(
        provider,
        Effect.gen(function* () {
          const checkout = yield* (yield* Payments).createCheckout({
            account: "acct_1",
            tier: "pro",
            kind: "subscription",
          });

          return checkout.url;
        }),
      );

      expect(url).toBe("https://stripe.test/checkout/price_1");
      expect(provider.prices).toEqual({ pro: price });
      expect(provider.kind).toBe("processor");
    }),
  );

  it.effect("passes a one-off kind through to the purchase", () =>
    Effect.gen(function* () {
      const asked: Array<{ readonly kind: string }> = [];

      const provider = PaymentsStripe({
        bindings: {
          ...stripeFixture,
          createCheckoutSession: ({ priceIds, kind }) => {
            asked.push({ kind });

            return Effect.succeed({ url: `https://stripe.test/checkout/${priceIds.join(",")}` });
          },
        },
        tiers: { credits: { price, priceId: "price_pack" } },
      });

      yield* withProvider(
        provider,
        Effect.gen(function* () {
          yield* (yield* Payments).createCheckout({
            account: "acct_1",
            tier: "credits",
            kind: "one_off",
          });
        }),
      );
      expect(asked).toEqual([{ kind: "one_off" }]);
    }),
  );

  it.effect("refuses a tier with no configured price", () =>
    Effect.gen(function* () {
      const provider = PaymentsStripe({ bindings: stripeFixture });

      const error = yield* Effect.flip(
        withProvider(
          provider,
          Effect.gen(function* () {
            return yield* (yield* Payments).createCheckout({
              account: "acct_1",
              tier: "pro",
              kind: "subscription",
            });
          }),
        ),
      );

      expect(error).toBeInstanceOf(PaymentDeclined);

      if (error._tag === "PaymentDeclined") {
        expect(error.code).toBe("price_not_configured");
      }
    }),
  );

  it.effect("an invoice binding is a capability, and the amount reaches the vendor", () =>
    Effect.gen(function* () {
      const asked: Array<{ account: string; amount: number; currency: string }> = [];

      const provider = PaymentsStripe({
        bindings: {
          ...stripeFixture,
          createInvoice: (args) =>
            Effect.sync(() => {
              asked.push(args);

              return { invoiceId: "in_proration" };
            }),
        },
        tiers: { pro: { price, priceId: "price_1" } },
      });

      expect(provider.capabilities.has("invoice")).toBe(true);

      const invoice = yield* withProvider(
        provider,
        Effect.gen(function* () {
          return yield* (yield* Payments).createInvoice({
            account: "acct_1",
            amount: 8_000,
            currency: "usd",
          });
        }),
      );

      expect(invoice.invoiceId).toBe("in_proration");
      expect(asked).toEqual([{ account: "acct_1", amount: 8_000, currency: "usd" }]);
    }),
  );
});

describe("the Stripe usage mapping", () => {
  it.effect("attaches the metered price and reports the period's units", () =>
    Effect.gen(function* () {
      const asked: Array<{
        account: string;
        lines: ReadonlyArray<{ feature: string; quantity: number }>;
        commandId: string;
      }> = [];

      const provider = PaymentsStripe({
        bindings: {
          ...stripeFixture,
          reportUsage: (args) =>
            Effect.sync(() => {
              asked.push(args);

              return {};
            }),
        },
        tiers: {
          pro: {
            price,
            priceId: "price_1",
            usage: { messages: { unitPrice, priceId: "price_msg" } },
          },
        },
      });

      expect(provider.capabilities.has("usage")).toBe(true);
      expect(provider.unitPrices).toEqual({ pro: { messages: unitPrice } });

      const url = yield* withProvider(
        provider,
        Effect.gen(function* () {
          const checkout = yield* (yield* Payments).createCheckout({
            account: "acct_1",
            tier: "pro",
            kind: "subscription",
          });

          return checkout.url;
        }),
      );

      // The base price and the metered price are line items on one subscription.
      expect(url).toBe("https://stripe.test/checkout/price_1,price_msg");

      const periodStart = DateTime.makeUnsafe("2030-01-01T00:00:00Z");
      const periodEnd = DateTime.makeUnsafe("2030-02-01T00:00:00Z");
      yield* withProvider(
        provider,
        Effect.gen(function* () {
          yield* (yield* Payments).reportUsage({
            account: "acct_1",
            periodStart,
            periodEnd,
            lines: [{ feature: "messages", unitPrice, quantity: 50 }],
            commandId: "period-usage:1:2",
          });
        }),
      );
      expect(asked).toEqual([
        {
          account: "acct_1",
          periodStart,
          periodEnd,
          lines: [{ feature: "messages", unitPrice, quantity: 50 }],
          commandId: "period-usage:1:2",
        },
      ]);
    }),
  );

  it.effect("maps a ladder to the full usage pricing", () =>
    Effect.gen(function* () {
      const ladder = {
        _tag: "graduated" as const,
        currency: "usd",
        bands: [
          { upTo: 100, unitPrice: { amount: 1, currency: "usd" } },
          { upTo: "inf" as const, unitPrice: { amount: 2, currency: "usd" } },
        ] as const,
      };

      const provider = PaymentsStripe({
        bindings: stripeFixture,
        tiers: {
          pro: {
            price,
            priceId: "price_1",
            usage: { messages: { pricing: ladder, priceId: "price_msg" } },
          },
        },
      });

      expect(provider.usagePrices).toEqual({ pro: { messages: ladder } });
      // A ladder has no one rate, so there is nothing for the shorthand to say.
      expect(provider.unitPrices).toBe(undefined);

      const url = yield* withProvider(
        provider,
        Effect.gen(function* () {
          const checkout = yield* (yield* Payments).createCheckout({
            account: "acct_1",
            tier: "pro",
            kind: "subscription",
          });

          return checkout.url;
        }),
      );

      expect(url).toBe("https://stripe.test/checkout/price_1,price_msg");
    }),
  );

  it.effect("a provider without a reporter refuses with a typed missing capability", () =>
    Effect.gen(function* () {
      const provider = PaymentsStripe({
        bindings: stripeFixture,
        tiers: { pro: { price, priceId: "price_1" } },
      });

      const error = yield* Effect.flip(
        withProvider(
          provider,
          Effect.gen(function* () {
            yield* (yield* Payments).reportUsage({
              account: "acct_1",
              periodStart: DateTime.makeUnsafe("2030-01-01T00:00:00Z"),
              periodEnd: DateTime.makeUnsafe("2030-02-01T00:00:00Z"),
              lines: [{ feature: "messages", unitPrice, quantity: 50 }],
              commandId: "period-usage:1:2",
            });
          }),
        ),
      );

      expect(error).toBeInstanceOf(ProviderCapabilityMissing);

      if (error._tag === "ProviderCapabilityMissing") expect(error.op).toBe("reportUsage");
    }),
  );
});
