import { describe, expect, it } from "@alchemy.run/test";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { atModel } from "../../src/HostRuntime.ts";
import { defineMoneyProvider, Payments, ProviderCapabilityMissing } from "../../src/Payments.ts";
import { PaymentsManual } from "../../src/PaymentsManual.ts";
import { PaymentsMemory } from "../../src/PaymentsMemory.ts";

/** The price a tier is sold at, in every test that compares one. */
const price = { amount: 1900, currency: "usd", interval: "month" as const };

describe("the core providers", () => {
  it.effect("Manual sells an invoice and refuses every op it does not own", () =>
    Effect.gen(function* () {
      const manual = PaymentsManual();

      const result = yield* Effect.gen(function* () {
        const payments = yield* Payments;

        const first = yield* payments.createInvoice({
          account: "acct_1",
          amount: 1900,
          currency: "usd",
        });

        const second = yield* payments.createInvoice({
          account: "acct_1",
          amount: 1900,
          currency: "usd",
        });

        return [first.invoiceId, second.invoiceId] as const;
      }).pipe(Effect.provide(manual.payments)) as Effect.Effect<
        readonly [string, string],
        never,
        never
      >;

      expect(result).toEqual(["manual_invoice_1", "manual_invoice_2"]);

      for (const op of ["createCheckout", "createPortal"] as const) {
        const error = yield* Effect.flip(
          Effect.gen(function* () {
            const payments = yield* Payments;

            if (op === "createCheckout") {
              return yield* payments.createCheckout({
                account: "acct_1",
                tier: "pro",
                kind: "subscription",
              });
            }

            return yield* payments.createPortal({ account: "acct_1" });
          }).pipe(Effect.provide(manual.payments)) as Effect.Effect<never, unknown, never>,
        );

        expect(error).toBeInstanceOf(ProviderCapabilityMissing);
      }
    }),
  );

  it.effect("Memory refuses an invoice with no positive amount", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(
        Effect.gen(function* () {
          return yield* (yield* Payments).createInvoice({
            account: "acct_1",
            amount: 0,
            currency: "usd",
          });
        }).pipe(Effect.provide(PaymentsMemory().payments)) as Effect.Effect<
          unknown,
          unknown,
          never
        >,
      );

      expect(Exit.isFailure(exit)).toBe(true);

      if (Exit.isFailure(exit)) expect(String(exit.cause)).toContain("PaymentDeclined");
    }),
  );
});

describe("defineMoneyProvider", () => {
  const proPrice = { amount: 1900, currency: "usd", interval: "month" as const };
  const messagePrice = { amount: 2, currency: "usd" } as const;
  const seatPrice = { amount: 500, currency: "usd" } as const;

  it("declares a capability exactly when its operation is present", () => {
    const provider = defineMoneyProvider({
      name: "acme",
      kind: "processor",
      operations: {
        createCheckout: () => Effect.succeed({ url: "https://acme.test/checkout" }),
        refund: () => Effect.succeed({ refundId: "re_1" }),
      },
    });

    expect([...provider.capabilities]).toEqual(["checkout", "refund"]);
  });

  it.effect("refuses an absent operation by name, never by a stub", () =>
    Effect.gen(function* () {
      const provider = defineMoneyProvider({ name: "acme", kind: "processor", operations: {} });

      const refused = yield* Effect.flip(
        Effect.gen(function* () {
          return yield* atModel(
            (yield* Payments).createCheckout({
              account: "acct_1",
              tier: "pro",
              kind: "subscription",
            }),
          );
        }).pipe(Effect.provide(provider.payments)),
      );

      expect(refused).toBeInstanceOf(ProviderCapabilityMissing);

      if (refused._tag === "ProviderCapabilityMissing") {
        expect(refused.provider).toBe("acme");
        expect(refused.op).toBe("createCheckout");
      }
    }),
  );

  it("declares the catalog prices the deploy compares", () => {
    const provider = defineMoneyProvider({
      name: "acme",
      kind: "merchant_of_record",
      operations: {
        createCheckout: () => Effect.succeed({ url: "https://acme.test/checkout" }),
        setQuantity: () => Effect.succeed({}),
      },
      tiers: {
        pro: {
          price: proPrice,
          usage: { messages: messagePrice },
          seats: { seats: seatPrice },
        },
      },
      seatScope: "subscription",
    });

    expect(provider.prices).toEqual({ pro: proPrice });
    expect(provider.unitPrices).toEqual({ pro: { messages: messagePrice } });
    expect(provider.usagePrices).toEqual({
      pro: { messages: { _tag: "unit", unitPrice: messagePrice } },
    });
    expect(provider.seatPrices).toEqual({ pro: { seats: seatPrice } });
    expect(provider.seatScope).toBe("subscription");
  });

  it("carries a seat scope only when the provider sets a quantity", () => {
    const provider = defineMoneyProvider({
      name: "acme",
      kind: "processor",
      operations: { createCheckout: () => Effect.succeed({ url: "https://acme.test/checkout" }) },
      seatScope: "feature",
    });

    expect(provider.seatScope).toBeUndefined();
  });

  it("records the name the router and refs are keyed by", () => {
    const provider = defineMoneyProvider({ name: "acme", kind: "manual", operations: {} });

    expect(provider.name).toBe("acme");
    expect(provider.kind).toBe("manual");
  });

  it("derives the price maps from one tier shape", () => {
    const provider = defineMoneyProvider({
      name: "acme",
      kind: "processor",
      operations: { createCheckout: () => Effect.succeed({ url: "https://acme.test/checkout" }) },
      tiers: { pro: { price } },
    });

    expect(provider.prices).toEqual({ pro: price });
    expect(provider.unitPrices).toBeUndefined();
    expect(provider.usagePrices).toBeUndefined();
    expect(provider.seatPrices).toBeUndefined();
  });
});
