import { describe, expect, it } from "@alchemy.run/test";
import { PaymentDeclined, Payments, ProviderCapabilityMissing } from "@potion.run/paykit";
import * as Output from "alchemy/Output";
import { RuntimeContext, type BaseRuntimeContext } from "alchemy/RuntimeContext";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { PaymentsPolar, type PolarBindings } from "../src/Payments.ts";

const price = { amount: 1900, currency: "usd", interval: "month" as const };
const unitPrice = { amount: 2, currency: "usd" } as const;

const polarBindings: PolarBindings = {
  createCheckoutSession: ({ productId }) =>
    Effect.succeed({ url: `https://polar.test/checkout/${productId}` }),
  createCustomerSession: ({ account }) =>
    Effect.succeed({ url: `https://polar.test/portal/${account}` }),
  createRefund: () => Effect.succeed({ refundId: "re_polar" }),
};

const withProvider = <A, E, R>(
  provider: ReturnType<typeof PaymentsPolar>,
  effect: Effect.Effect<A, E, R>,
) => effect.pipe(Effect.provide(provider.payments)) as Effect.Effect<A, E, never>;

describe("the Polar port mapping", () => {
  it.effect("passes the mapped product id and refuses a missing one", () =>
    Effect.gen(function* () {
      const provider = PaymentsPolar({
        bindings: polarBindings,
        tiers: { pro: { price, productId: "prod_1" } },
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

      expect(url).toBe("https://polar.test/checkout/prod_1");
      expect(provider.kind).toBe("merchant_of_record");
      expect(provider.prices).toEqual({ pro: price });

      const missing = yield* Effect.flip(
        withProvider(
          PaymentsPolar({ bindings: polarBindings }),
          Effect.gen(function* () {
            return yield* (yield* Payments).createCheckout({
              account: "acct_1",
              tier: "pro",
              kind: "subscription",
            });
          }),
        ),
      );

      expect(missing).toBeInstanceOf(PaymentDeclined);
    }),
  );

  it.effect("resolves a product handle minted by the deploy", () =>
    Effect.gen(function* () {
      // `PolarBilling` holds an Output until the deploy has created the
      // product. The provider boundary is where that handle becomes an id.
      const context: BaseRuntimeContext = {
        Type: "Test",
        id: "test",
        env: {},
        set: (key) => Effect.succeed(key),
        get: <T>() => Effect.succeed("prod_deferred" as T),
      };

      const provider = PaymentsPolar({
        bindings: polarBindings,
        tiers: { pro: { price, productId: Output.literal("prod_1") } },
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
      ).pipe(Effect.provideService(RuntimeContext, context));

      expect(url).toBe("https://polar.test/checkout/prod_deferred");
    }),
  );

  it.effect("passes a one-off kind through to the purchase", () =>
    Effect.gen(function* () {
      const asked: Array<{ readonly kind: string }> = [];

      const provider = PaymentsPolar({
        bindings: {
          ...polarBindings,
          createCheckoutSession: ({ productId, kind }) => {
            asked.push({ kind });

            return Effect.succeed({ url: `https://polar.test/checkout/${productId}` });
          },
        },
        tiers: { credits: { price, productId: "prod_pack" } },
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

  it.effect("declares an invoice only when its bindings carry one", () =>
    Effect.gen(function* () {
      const bare = PaymentsPolar({
        bindings: polarBindings,
        tiers: { pro: { price, productId: "prod_1" } },
      });

      expect(bare.capabilities.has("invoice")).toBe(false);

      const billing = PaymentsPolar({
        bindings: {
          ...polarBindings,
          createInvoice: () => Effect.succeed({ invoiceId: "ord_1" }),
        },
        tiers: { pro: { price, productId: "prod_1" } },
      });

      expect(billing.capabilities.has("invoice")).toBe(true);

      const invoice = yield* withProvider(
        billing,
        Effect.gen(function* () {
          return yield* (yield* Payments).createInvoice({
            account: "acct_1",
            amount: 8_000,
            currency: "usd",
          });
        }),
      );

      expect(invoice.invoiceId).toBe("ord_1");

      const missing = yield* Effect.flip(
        withProvider(
          bare,
          Effect.gen(function* () {
            return yield* (yield* Payments).createInvoice({
              account: "acct_1",
              amount: 8_000,
              currency: "usd",
            });
          }),
        ),
      );

      expect(missing).toBeInstanceOf(ProviderCapabilityMissing);
    }),
  );
});

describe("the Polar usage mapping", () => {
  it.effect("maps a tier's usage prices, and reportUsage reaches the binding", () =>
    Effect.gen(function* () {
      const asked: Array<{ lines: ReadonlyArray<{ feature: string; quantity: number }> }> = [];

      const provider = PaymentsPolar({
        bindings: {
          ...polarBindings,
          reportUsage: (args) =>
            Effect.sync(() => {
              asked.push(args);

              return {};
            }),
        },
        tiers: { pro: { price, productId: "prod_1", usage: { messages: unitPrice } } },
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

      expect(url).toBe("https://polar.test/checkout/prod_1");

      yield* withProvider(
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
      );
      expect(asked[0]).toMatchObject({
        lines: [{ feature: "messages", unitPrice, quantity: 50 }],
      });
    }),
  );

  it.effect("maps a package to both the full pricing and its one rate", () =>
    Effect.gen(function* () {
      const packagePricing = {
        _tag: "unit" as const,
        unitPrice: { amount: 500, currency: "usd", units: 1_000 },
      };

      const provider = PaymentsPolar({
        bindings: polarBindings,
        tiers: { pro: { price, productId: "prod_1", usage: { messages: packagePricing } } },
      });

      expect(provider.usagePrices).toEqual({ pro: { messages: packagePricing } });
      expect(provider.unitPrices).toEqual({
        pro: { messages: { amount: 500, currency: "usd", units: 1_000 } },
      });
    }),
  );
});
