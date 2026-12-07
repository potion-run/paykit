import { describe, expect, it } from "@alchemy.run/test";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import { allowance } from "../../src/Allowance.ts";
import { InsecureDevGuards } from "../../src/Auth/FromHeaders.ts";
import { Subscribe } from "../../src/Billing/Subscribe.binding.ts";
import { catalog } from "../../src/Catalog.ts";
import { messages } from "../../src/Feature.ts";
import { ManualProvider, manualLayer } from "../../src/PaymentsManual.ts";
import { PaymentsMemory } from "../../src/PaymentsMemory.ts";
import { validateStack } from "../../src/Stack.ts";
import { Subscription } from "../../src/Subscription/Subscription.aggregate.ts";
import { tier } from "../../src/Tier.ts";
import { world } from "../../src/World.ts";

const proPrice = { amount: 1_900, currency: "usd", interval: "month" as const };

const pro = tier({
  id: "pro",
  price: proPrice,
  grants: [allowance(messages, { included: 100 })],
});

const testCatalog = Effect.runSync(catalog({ features: [messages], tiers: [pro] }));

const account = Subscription.ref("acct_provider_tag");

describe("a provider declaration", () => {
  it.effect("records the descriptor a deploy validates, before any layer is built", () =>
    Effect.gen(function* () {
      const billing = yield* validateStack("Billing", {
        catalog: testCatalog,
        money: [ManualProvider],
      });

      expect(billing.descriptors[0]).toMatchObject({
        name: "manual",
        kind: "manual",
        webhook: false,
        capabilities: ["invoice", "refund"],
      });
    }),
  );

  it.live("is backed by the layer a host provides to the world", () =>
    Effect.gen(function* () {
      const World = world({
        catalog: testCatalog,
        money: [ManualProvider],
        guards: InsecureDevGuards,
      }).pipe(Layer.provide(manualLayer()));

      yield* Effect.gen(function* () {
        const subscribe = yield* Subscribe;
        const result = yield* (yield* subscribe(account.id))({ tier: "pro" });

        // Manual sells through an invoice; the tag's declared capability is
        // what routes the purchase here.
        expect("invoiceId" in result).toBe(true);
      }).pipe(Effect.provide(World));
    }),
  );

  it.effect("refuses a layer whose runtime value is another provider", () =>
    Effect.gen(function* () {
      const exit = yield* Effect.exit(Layer.build(ManualProvider.layerValue(PaymentsMemory())));

      expect(Exit.isFailure(exit)).toBe(true);

      if (Exit.isFailure(exit)) expect(String(exit.cause)).toContain('provides "memory"');
    }),
  );
});
