import { describe, expect, it } from "@alchemy.run/test";
import type { CatalogInput, CatalogOf, FeatureIdOf, PlanIdOf } from "../src/Catalog.ts";
import { feature } from "../src/Feature.ts";
import { plan } from "../src/Plan.ts";
import { planItem } from "../src/PlanItem.ts";

/** Type equality, not assignability: both directions have to hold. */
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/** A compile-time assertion that stays a real value the test can read. */
const expectType = <T extends true>(value: T): T => value;

const messages = feature({ id: "messages", name: "Messages" });

const free = plan({
  id: "free",
  grants: [planItem(messages, { included: 100 })],
});

const pro = plan({
  id: "pro",
  price: { amount: 1_900, currency: "usd", interval: "month" },
  grants: [planItem(messages, { included: 2_000, overage: "bill" })],
});

const declared = {
  features: [messages],
  plans: [free, pro],
} as const satisfies CatalogInput;

describe("literal ids in a catalog declaration", () => {
  it("keeps a plan's literal id through plan()", () => {
    const id: "pro" = pro.id;

    expect(id).toBe("pro");
    expectType<Equal<PlanIdOf<{ readonly plans: readonly [typeof pro] }>, "pro">>(true);
  });

  it("keeps a feature's literal id through feature()", () => {
    const id: "messages" = messages.id;

    expect(id).toBe("messages");
    expectType<Equal<FeatureIdOf<{ readonly features: readonly [typeof messages] }>, "messages">>(
      true,
    );
  });

  it("keeps the feature a plan item quotes", () => {
    const item = planItem(messages, { included: 100 });
    const featureId: "messages" = item.feature;

    expect(featureId).toBe("messages");
  });

  it("derives the plan and feature unions from an as-const catalog", () => {
    expectType<Equal<PlanIdOf<typeof declared>, "free" | "pro">>(true);
    expectType<Equal<FeatureIdOf<typeof declared>, "messages">>(true);

    const planId: PlanIdOf<typeof declared> = "pro";
    // @ts-expect-error "enterprise" is not a plan the catalog declares
    const unknownPlan: PlanIdOf<typeof declared> = "enterprise";
    const featureId: FeatureIdOf<typeof declared> = "messages";
    // @ts-expect-error "seats" is not a feature the catalog declares
    const unknownFeature: FeatureIdOf<typeof declared> = "seats";

    expect(planId).toBe("pro");
    expect(unknownPlan).toBe("enterprise");
    expect(featureId).toBe("messages");
    expect(unknownFeature).toBe("seats");
  });

  it("reads the internal tiers key as well as the public plans key", () => {
    const tiersOnly = {
      features: [messages],
      tiers: [free, pro],
    } as const satisfies CatalogInput;

    expectType<Equal<PlanIdOf<typeof tiersOnly>, "free" | "pro">>(true);
    expectType<Equal<FeatureIdOf<typeof tiersOnly>, "messages">>(true);
  });

  it("keeps the declaration shape and its literal ids in CatalogOf", () => {
    type Declared = CatalogOf<typeof declared>;

    expectType<Equal<Declared["tiers"][number]["id"], "free" | "pro">>(true);
    expectType<Equal<Declared["features"][number]["id"], "messages">>(true);
  });
});
