import { describe, expect, it } from "@alchemy.run/test";
import * as Effect from "effect/Effect";
import { allowance } from "../../src/Allowance.ts";
import { ensureSubscribed } from "../../src/Billing/EnsureSubscribed.operation.ts";
import { catalog, defaultPlanOf, planItemsOf, type Catalog } from "../../src/Catalog.ts";
import { messages } from "../../src/Feature.ts";
import { PaymentsMemory } from "../../src/PaymentsMemory.ts";
import { Subscription } from "../../src/Subscription/Subscription.aggregate.ts";
import {
  ceilingOf,
  includedCreditsOf,
  planIdOf,
  prepaidCreditsOf,
  type SubscribedState,
} from "../../src/Subscription/Subscription.state.ts";
import { tier } from "../../src/Tier.ts";
import { bindingsWorld } from "../support/Bindings.ts";
import { planRow } from "../support/Plans.ts";

const freeTier = tier({
  id: "free",
  isDefault: true,
  grants: [allowance(messages, { included: 100 })],
});

const proTier = tier({
  id: "pro",
  price: { amount: 1_900, currency: "usd", interval: "month" },
  grants: [allowance(messages, { included: 1_000, overage: "bill", cap: 500 })],
});

const testCatalog = Effect.runSync(catalog({ features: [messages], tiers: [freeTier, proTier] }));

const explicitCatalog = Effect.runSync(
  catalog({
    features: [messages],
    tiers: [
      tier({
        id: "pro",
        price: { amount: 1_900, currency: "usd", interval: "month" },
        grants: [allowance(messages, { included: 1_000 })],
      }),
    ],
  }),
);

const at = new Date("2030-01-01T00:00:00Z");

const subscribed = (state: Partial<SubscribedState> = {}): SubscribedState =>
  ({
    _tag: "Subscribed",
    plans: { free: planRow("free", { allowances: planItemsOf(testCatalog, "free")! }) },
    schedule: [],
    status: "active",
    period: { start: at, end: at, anchorTz: "UTC" },
    cancelAtPeriodEnd: false,
    credits: 1_000,
    prepaidCredits: 400,
    usage: {},
    remaining: {},
    refs: {},
    trialUsed: false,
    dedupeKeys: {},
    dunningAttempts: 0,
    topUpAttempts: 0,
    ...state,
  }) as SubscribedState;

describe("the standing reads a page needs", () => {
  it("splits the pool into what the plan granted and what a pack bought", () => {
    const state = subscribed();

    expect(prepaidCreditsOf(state)).toBe(400);
    expect(includedCreditsOf(state)).toBe(600);
  });

  it("never reports a negative grant for a pool below the protected part", () => {
    expect(includedCreditsOf(subscribed({ credits: 100, prepaidCredits: 400 }))).toBe(0);
  });

  it("reads the plan the account is sold under", () => {
    expect(planIdOf(subscribed())).toBe("free");
  });
});

describe("ceilingOf", () => {
  it("is the included count for a blocking allowance", () => {
    expect(ceilingOf({ included: 5, overage: "block" })).toBe(5);
  });

  it("is null for an allowance that keeps granting or keeps billing", () => {
    expect(ceilingOf({ included: 5, overage: "allow" })).toBeNull();
    expect(ceilingOf({ included: 5, overage: "bill" })).toBeNull();
  });

  it("is included + cap for a capped bill", () => {
    expect(ceilingOf({ included: 5, overage: "bill", cap: 20 })).toBe(25);
  });

  it("is null for an unlimited allowance", () => {
    expect(ceilingOf({ included: "unlimited", overage: "allow" })).toBeNull();
  });
});

describe("defaultPlanOf", () => {
  it("finds the plan a new account lands on", () => {
    expect(defaultPlanOf(testCatalog)?.id).toBe("free");
  });

  it("is null when the catalog names none", () => {
    expect(defaultPlanOf(explicitCatalog)).toBeNull();
  });
});

describe("ensureSubscribed", () => {
  const world = (value: Catalog) =>
    bindingsWorld({ catalog: value, payments: PaymentsMemory().payments });

  it.live("enrols an account on the default plan, then leaves it alone", () =>
    Effect.gen(function* () {
      const account = Subscription.ref("acct_ensure").id;

      const first = yield* ensureSubscribed(account);

      expect(first._tag).toBe("Subscribed");
      expect(first._tag === "Subscribed" ? planIdOf(first) : null).toBe("free");

      // A second call reads the standing it created instead of selling it again.
      const second = yield* ensureSubscribed(account);

      expect(second._tag === "Subscribed" ? planIdOf(second) : null).toBe("free");
    }).pipe(Effect.provide(world(testCatalog))),
  );

  it.live("leaves an account unsubscribed when the catalog names no default", () =>
    Effect.gen(function* () {
      const state = yield* ensureSubscribed(Subscription.ref("acct_explicit").id);

      expect(state._tag).toBe("Unsubscribed");
    }).pipe(Effect.provide(world(explicitCatalog))),
  );
});
