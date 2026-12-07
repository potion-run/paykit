import * as Domain from "@alchemy.run/domain";
import { describe, expect, it } from "@alchemy.run/test";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { allowance } from "../../src/Allowance.ts";
import { Actor, system } from "../../src/Auth/Actor.ts";
import { BillingInProcess } from "../../src/Billing/BillingInProcess.layer.ts";
import { SetupPayment as SetupPaymentBinding } from "../../src/Billing/SetupPayment.binding.ts";
import { MemoryBillingReadStore } from "../../src/BillingReadStore.ts";
import { catalog } from "../../src/Catalog.ts";
import { catalogLayer } from "../../src/CatalogService.ts";
import { paymentsConformance } from "../../src/Conformance.ts";
import { messages } from "../../src/Feature.ts";
import { atModel } from "../../src/HostRuntime.ts";
import { PaykitHandlers, PaykitModel } from "../../src/Paykit.model.ts";
import {
  defineMoneyProvider,
  Payments,
  paymentsRouter,
  ProviderCapabilityMissing,
  type MoneyProvider,
} from "../../src/Payments.ts";
import { PaymentsManual } from "../../src/PaymentsManual.ts";
import { PaymentsMemory } from "../../src/PaymentsMemory.ts";
import { AttachProviderRef } from "../../src/Subscription/AttachProviderRef.command.ts";
import { Subscription } from "../../src/Subscription/Subscription.aggregate.ts";
import { tier } from "../../src/Tier.ts";

const price = { amount: 1900, currency: "usd", interval: "month" as const };

/**
 * A provider with every operation, so the suite's declared branch is exercised
 * here as well as in the vendor packages. It is not a fake of a vendor: it is
 * the port's own shape, with every capability present.
 */
const processor = (): MoneyProvider => {
  let sequence = 0;
  const next = () => `${++sequence}`;

  return defineMoneyProvider({
    name: "processor",
    kind: "processor",
    operations: {
      createCheckout: () =>
        Effect.sync(() => ({ url: `https://processor.test/checkout/${next()}` })),
      createInvoice: ({ commandId }) =>
        Effect.sync(() => ({ invoiceId: commandId ?? `in_${next()}` })),
      charge: ({ commandId }) => Effect.sync(() => ({ chargeId: commandId ?? `ch_${next()}` })),
      refund: ({ commandId }) => Effect.sync(() => ({ refundId: commandId ?? `re_${next()}` })),
      createPortal: () => Effect.succeed({ url: "https://processor.test/portal" }),
      setupPayment: () => Effect.succeed({ url: "https://processor.test/setup" }),
      reportUsage: () => Effect.succeed({}),
      setQuantity: () => Effect.succeed({}),
    },
  });
};

const operationCatalog = Effect.runSync(
  catalog({
    features: [messages],
    tiers: [tier({ id: "pro", price, grants: [allowance(messages, { included: 100 })] })],
  }),
);

const OperationModel = PaykitModel.layer(PaykitHandlers).pipe(
  Layer.provideMerge(MemoryBillingReadStore),
  Layer.provide(Domain.InMemory),
  Layer.provideMerge(Layer.succeed(Actor, system("test"))),
  Layer.provideMerge(catalogLayer(operationCatalog)),
);

const OperationProviders = paymentsRouter(processor(), PaymentsManual());

const OperationWorld = Layer.mergeAll(
  OperationModel,
  BillingInProcess.pipe(Layer.provide(OperationModel), Layer.provide(OperationProviders)),
  catalogLayer(operationCatalog),
  OperationProviders,
);

describe("Payments conformance", () => {
  for (const provider of [PaymentsMemory(), PaymentsManual(), processor()]) {
    describe(provider.name, () => {
      for (const check of paymentsConformance(provider)) {
        it.effect(check.name, () => check.run);
      }
    });
  }

  it.effect("the setup operation routes to the provider the account pays through", () =>
    Effect.gen(function* () {
      const subscription = yield* Subscription;

      yield* subscription.send(
        new AttachProviderRef({
          account: Subscription.ref("acct_setup_processor").id,
          provider: "processor",
          refs: { customer: "cus_1" },
        }),
      );

      const setup = yield* SetupPaymentBinding("acct_setup_processor");
      expect((yield* setup()).url).toBe("https://processor.test/setup");

      yield* subscription.send(
        new AttachProviderRef({
          account: Subscription.ref("acct_setup_manual").id,
          provider: "manual",
          refs: { customer: "cus_1" },
        }),
      );

      const manualSetup = yield* SetupPaymentBinding("acct_setup_manual");
      const refused = yield* Effect.flip(manualSetup());

      expect(refused).toBeInstanceOf(ProviderCapabilityMissing);

      if (refused._tag === "ProviderCapabilityMissing") {
        expect(refused.provider).toBe("manual");
        expect(refused.op).toBe("setupPayment");
      }
    }).pipe(Effect.provide(OperationWorld)),
  );

  it("Manual is the reference: it sells through an invoice and refunds", () => {
    const manual = PaymentsManual();
    expect(manual.capabilities.has("invoice")).toBe(true);
    expect(manual.capabilities.has("refund")).toBe(true);
    expect(manual.capabilities.has("checkout")).toBe(false);
  });

  it.effect("Memory meters a period once, even when the same close is replayed", () =>
    Effect.gen(function* () {
      const memory = PaymentsMemory();

      const args = {
        account: "acct_1",
        periodStart: DateTime.makeUnsafe("2030-01-01T00:00:00Z"),
        periodEnd: DateTime.makeUnsafe("2030-02-01T00:00:00Z"),
        lines: [
          { feature: "messages", unitPrice: { amount: 2, currency: "usd" }, quantity: 50 },
          { feature: "seats", unitPrice: { amount: 500, currency: "usd" }, quantity: 2 },
        ],
        commandId: "period-usage:1:2",
      } as const;

      yield* Effect.gen(function* () {
        const payments = yield* Payments;
        yield* atModel(payments.reportUsage(args));
        yield* atModel(payments.reportUsage(args));
      }).pipe(Effect.provide(memory.payments));
      expect(memory.reports).toEqual([args]);
    }),
  );
});
