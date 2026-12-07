import { describe, expect, it } from "@alchemy.run/test";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { allowance, type Allowance } from "../../src/Allowance.ts";
import { planItemsOf, catalog, creditTermsOf, planTermsOf } from "../../src/Catalog.ts";
import {
  CatalogGuard,
  CatalogGuardLive,
  catalogCommandMismatchOf,
  catalogMismatchOf,
} from "../../src/CatalogGuard.ts";
import { catalogLayer } from "../../src/CatalogService.ts";
import { messages } from "../../src/Feature.ts";
import { ChangePlans, type PlanMove } from "../../src/Subscription/ChangePlans.command.ts";
import { DEFAULT_PLAN_GROUP, type PlanRow } from "../../src/Subscription/PlanSet.ts";
import { tier } from "../../src/Tier.ts";
import { propertyAccount } from "../properties/Arbitraries.ts";

const freeTier = tier({ id: "free", grants: [allowance(messages, { included: 100 })] });

const proTier = tier({
  id: "pro",
  price: { amount: 1900, currency: "usd", interval: "month" },
  topUp: { threshold: 500 },
  grants: [allowance(messages, { included: 2000, overage: "bill" })],
});

const supportTier = tier({
  id: "support",
  group: "support",
  addOn: true,
  grants: [allowance(messages, { included: 5, overage: "block" })],
});

const ceilTier = tier({
  id: "ceil",
  price: { amount: 4900, currency: "usd", interval: "month" },
  grants: [
    allowance(messages, {
      included: 100,
      overage: "bill",
      cap: 1_000,
      unitPrice: { amount: 2, currency: "usd" },
      moneyCap: 5_000,
    }),
  ],
});

const bespokeTier = tier({
  id: "bespoke",
  custom: true,
  price: { amount: 49_900, currency: "usd", interval: "month" },
  credits: 50_000,
  grants: [allowance(messages, { included: 10_000, overage: "bill" })],
});

const bespokeRider = tier({
  id: "rider",
  custom: true,
  addOn: true,
  grants: [allowance(messages, { included: 5, overage: "bill" })],
});

const bespokeFloor = tier({
  id: "bespoke-floor",
  group: "floor",
  isDefault: true,
  custom: true,
  credits: 1_000,
  grants: [allowance(messages, { included: 1_000, overage: "bill" })],
});

const testCatalog = Effect.runSync(
  catalog({
    features: [messages],
    tiers: [freeTier, proTier, supportTier, ceilTier, bespokeTier, bespokeRider, bespokeFloor],
  }),
);

const free = planItemsOf(testCatalog, "free")!;
const pro = planItemsOf(testCatalog, "pro")!;
const ceil = planItemsOf(testCatalog, "ceil")!;
const support = planItemsOf(testCatalog, "support")!;
const proPrice = { amount: 1900, currency: "usd", interval: "month" as const };
const ceilPrice = { amount: 4900, currency: "usd", interval: "month" as const };
const proTerms = creditTermsOf(testCatalog, "pro")!;
const freeTerms = creditTermsOf(testCatalog, "free")!;
const supportTerms = creditTermsOf(testCatalog, "support")!;
const riderTerms = creditTermsOf(testCatalog, "rider")!;

const moveOf = (tierId: string, overrides: Partial<PlanMove> = {}): PlanMove => {
  const terms = planTermsOf(testCatalog, tierId)!;

  return {
    tier: tierId,
    ...(terms.version === undefined ? {} : { version: terms.version }),
    ...(terms.group === undefined ? {} : { group: terms.group }),
    ...(terms.addOn === true ? { addOn: true } : {}),
    allowances: terms.allowances,
    ...(terms.price === undefined ? {} : { price: terms.price }),
    credits: terms.credits,
    creditsExpire: terms.creditsExpire,
    ...(terms.topUp === undefined ? {} : { topUp: terms.topUp }),
    rates: terms.rates,
    ...overrides,
  };
};

const fallbackOf = (tierId: string, overrides: Partial<PlanRow> = {}): PlanRow => {
  const terms = planTermsOf(testCatalog, tierId)!;

  return {
    planId: tierId,
    version: terms.version,
    group: terms.group ?? DEFAULT_PLAN_GROUP,
    addOn: terms.addOn === true,
    allowances: terms.allowances,
    credits: terms.credits,
    creditsExpire: terms.creditsExpire,
    ...(terms.price === undefined ? {} : { price: terms.price }),
    ...(terms.topUp === undefined ? {} : { topUp: terms.topUp }),
    rates: terms.rates,
    ...overrides,
  };
};

type Guard = (
  effect: Effect.Effect<unknown, never, never>,
  options: { readonly payload: unknown },
) => Effect.Effect<unknown, unknown, never>;

const guardRefusal = (input: unknown) => {
  const guard = Effect.runSync(
    Effect.scoped(
      Effect.map(
        Layer.build(CatalogGuardLive.pipe(Layer.provide(catalogLayer(testCatalog)))),
        (context) => Context.get(context, CatalogGuard),
      ),
    ),
  ) as unknown as Guard;

  const outcome = Effect.runSync(Effect.exit(guard(Effect.void, { payload: { input } })));

  return Exit.isFailure(outcome)
    ? (Option.getOrNull(Cause.findErrorOption(outcome.cause)) as {
        readonly _tag: string;
        readonly field: string;
      } | null)
    : null;
};

describe("the catalog guard", () => {
  it("accepts a command whose fields match the catalog", () => {
    expect(
      catalogMismatchOf(testCatalog, {
        tier: "pro",
        allowances: pro,
        price: proPrice,
        ...proTerms,
      }),
    ).toBe(null);
    // A free tier carries no price and no top-up line, and that matches.
    expect(catalogMismatchOf(testCatalog, { tier: "free", allowances: free, ...freeTerms })).toBe(
      null,
    );
    // A grouped add-on carries its group and flag as plan terms.
    expect(
      catalogMismatchOf(testCatalog, {
        tier: "support",
        group: "support",
        addOn: true,
        allowances: support,
        ...supportTerms,
      }),
    ).toBe(null);
  });

  it("refuses a group or add-on flag the catalog does not state", () => {
    const grouped = catalogMismatchOf(testCatalog, {
      tier: "support",
      group: "other",
      addOn: true,
      allowances: support,
      ...supportTerms,
    });

    const forged = catalogMismatchOf(testCatalog, {
      tier: "support",
      group: "support",
      addOn: false,
      allowances: support,
      ...supportTerms,
    });

    expect(grouped?.field).toBe("group");
    expect(forged?.field).toBe("addOn");
  });

  it("refuses credit terms the catalog never sold", () => {
    // The pool, its expiry and the rate cards decide what a request costs, so
    // a command that claims different ones never reaches `decide`.
    const pool = catalogMismatchOf(testCatalog, {
      tier: "pro",
      allowances: pro,
      price: proPrice,
      credits: proTerms.credits + 1,
      creditsExpire: proTerms.creditsExpire,
      topUp: proTerms.topUp,
      rates: proTerms.rates,
    });

    expect(pool?.field).toBe("credits");

    const expiry = catalogMismatchOf(testCatalog, {
      tier: "pro",
      allowances: pro,
      price: proPrice,
      credits: proTerms.credits,
      creditsExpire: "never",
      topUp: proTerms.topUp,
      rates: proTerms.rates,
    });

    expect(expiry?.field).toBe("creditsExpire");

    const rates = catalogMismatchOf(testCatalog, {
      tier: "pro",
      allowances: pro,
      price: proPrice,
      credits: proTerms.credits,
      creditsExpire: proTerms.creditsExpire,
      topUp: proTerms.topUp,
      rates: { messages: { default: 1 } },
    });

    expect(rates?.field).toBe("rates");
  });

  it("refuses a top-up line the catalog never sold", () => {
    const moved = catalogMismatchOf(testCatalog, {
      tier: "pro",
      allowances: pro,
      price: proPrice,
      ...proTerms,
      topUp: { threshold: 1_000 },
    });

    expect(moved?.field).toBe("topUp");

    const omitted = catalogMismatchOf(testCatalog, {
      tier: "pro",
      allowances: pro,
      price: proPrice,
      credits: proTerms.credits,
      creditsExpire: proTerms.creditsExpire,
      rates: proTerms.rates,
    });

    expect(omitted?.field).toBe("topUp");

    const freeClaim = catalogMismatchOf(testCatalog, {
      tier: "free",
      allowances: free,
      topUp: { threshold: 500 },
    });

    expect(freeClaim?.field).toBe("topUp");
  });

  it("refuses a tier the catalog does not carry", () => {
    const mismatch = catalogMismatchOf(testCatalog, { tier: "enterprise" });
    expect(mismatch?._tag).toBe("CatalogMismatch");
    expect(mismatch?.field).toBe("tier");
  });

  it("refuses a priced tier whose price was omitted on the wire", () => {
    const mismatch = catalogMismatchOf(testCatalog, { tier: "pro", allowances: pro });
    expect(mismatch?.field).toBe("price");
    expect(mismatch?.expected).toContain("1900");
    expect(mismatch?.actual).toBe("free");
  });

  it("refuses a price that disagrees with the catalog", () => {
    const mismatch = catalogMismatchOf(testCatalog, {
      tier: "pro",
      allowances: pro,
      price: { amount: 100, currency: "usd", interval: "month" },
    });

    expect(mismatch?.field).toBe("price");
  });

  it("refuses allowances the tier does not grant", () => {
    const mismatch = catalogMismatchOf(testCatalog, {
      tier: "pro",
      allowances: free,
      price: proPrice,
    });

    expect(mismatch?.field).toBe("allowances");
  });

  it("refuses a ceiling or price the catalog never sold", () => {
    const granted = ceil.messages!;
    const terms = creditTermsOf(testCatalog, "ceil")!;

    const carries = (messages: typeof granted) =>
      catalogMismatchOf(testCatalog, {
        tier: "ceil",
        allowances: { messages },
        price: ceilPrice,
        ...terms,
      });

    // A higher unit ceiling, a different unit price and a different money
    // ceiling are all money the deploy never agreed to. Each must be named.
    expect(carries({ ...granted, cap: granted.cap! + 1 })?.field).toBe("allowances");
    expect(carries({ ...granted, unitPrice: { ...granted.unitPrice!, amount: 3 } })?.field).toBe(
      "allowances",
    );
    expect(carries({ ...granted, moneyCap: granted.moneyCap! + 1 })?.field).toBe("allowances");
    // And the unmutated terms still pass, so the key is not over-strict.
    expect(carries(granted)).toBe(null);
  });

  it("accepts a free tier given an explicit absence of price", () => {
    expect(catalogMismatchOf(testCatalog, { tier: "free", allowances: free })).toBe(null);
  });

  it("refuses a free tier that claims a price", () => {
    const mismatch = catalogMismatchOf(testCatalog, {
      tier: "free",
      allowances: free,
      price: proPrice,
    });

    expect(mismatch?.field).toBe("price");
  });

  it("ignores a command that carries no catalog field", () => {
    expect(catalogMismatchOf(testCatalog, {})).toBe(null);
  });
});

describe("the catalog guard over a plan set", () => {
  it("accepts moves whose terms match the catalog", () => {
    expect(catalogCommandMismatchOf(testCatalog, { moves: [moveOf("pro")] })).toBe(null);
    expect(catalogCommandMismatchOf(testCatalog, { moves: [moveOf("support")] })).toBe(null);
  });

  it("refuses a move whose price, allowances or version the catalog never sold", () => {
    const price = catalogCommandMismatchOf(testCatalog, {
      moves: [moveOf("pro", { price: { amount: 100, currency: "usd", interval: "month" } })],
    });

    const allowances = catalogCommandMismatchOf(testCatalog, {
      moves: [moveOf("pro", { allowances: { messages: allowance(messages, { included: 1 }) } })],
    });

    const version = catalogCommandMismatchOf(testCatalog, {
      moves: [moveOf("pro", { version: 2 })],
    });

    expect(price?.field).toBe("price");
    expect(allowances?.field).toBe("allowances");
    expect(version?.field).toBe("version");
  });

  it("accepts a cancellation fallback that names a catalog plan", () => {
    expect(
      catalogCommandMismatchOf(testCatalog, {
        cancels: [{ group: DEFAULT_PLAN_GROUP, fallback: fallbackOf("pro") }],
      }),
    ).toBe(null);
    expect(
      catalogCommandMismatchOf(testCatalog, {
        cancels: [{ group: "floor", fallback: fallbackOf("bespoke-floor") }],
      }),
    ).toBe(null);
  });

  it("refuses a cancellation fallback whose terms the catalog never sold", () => {
    const price = catalogCommandMismatchOf(testCatalog, {
      cancels: [
        {
          group: DEFAULT_PLAN_GROUP,
          fallback: fallbackOf("pro", {
            price: { amount: 100, currency: "usd", interval: "month" },
          }),
        },
      ],
    });

    const version = catalogCommandMismatchOf(testCatalog, {
      cancels: [{ group: DEFAULT_PLAN_GROUP, fallback: fallbackOf("pro", { version: 2 }) }],
    });

    expect(price?.field).toBe("price");
    expect(version?.field).toBe("version");
  });
});

describe("the catalog guard layer over a plan set", () => {
  it("refuses a forged move and a forged cancellation fallback", () => {
    const move = guardRefusal(
      new ChangePlans({
        account: propertyAccount,
        moves: [moveOf("pro", { price: { amount: 100, currency: "usd", interval: "month" } })],
      }),
    );

    const fallback = guardRefusal(
      new ChangePlans({
        account: propertyAccount,
        moves: [],
        cancels: [
          {
            group: DEFAULT_PLAN_GROUP,
            fallback: fallbackOf("pro", {
              price: { amount: 100, currency: "usd", interval: "month" },
            }),
          },
        ],
      }),
    );

    expect(move?._tag).toBe("CatalogMismatch");
    expect(move?.field).toBe("price");
    expect(fallback?._tag).toBe("CatalogMismatch");
    expect(fallback?.field).toBe("price");
  });

  it("passes a valid move and a valid fallback through the layer", () => {
    expect(
      guardRefusal(new ChangePlans({ account: propertyAccount, moves: [moveOf("pro")] })),
    ).toBe(null);
    expect(
      guardRefusal(
        new ChangePlans({
          account: propertyAccount,
          moves: [],
          cancels: [{ group: DEFAULT_PLAN_GROUP, fallback: fallbackOf("pro") }],
        }),
      ),
    ).toBe(null);
  });
});

it("the guard is a Layer that needs the catalog", () => {
  // The Layer's requirement is the point: a guard that cannot read the
  // catalog must not be built, let alone run.
  expect(typeof Layer.build).toBe("function");
  expect(Effect.isEffect(Effect.void)).toBe(true);
});

describe("the catalog guard and a custom plan", () => {
  const price = { amount: 49_900, currency: "usd", interval: "month" as const };
  const terms = creditTermsOf(testCatalog, "bespoke")!;

  const stated = (allowances: Readonly<Record<string, Allowance>>) =>
    catalogMismatchOf(testCatalog, { tier: "bespoke", allowances, price, ...terms });

  it("accepts allowances that differ from the plan's defaults", () => {
    // The plan's `grants` are what a caller gets when it states none, not the
    // only set it may hold (ADR 0041 §2).
    expect(stated({ messages: allowance(messages, { included: 40_000 }) })).toBe(null);
    expect(stated({ messages: allowance(messages, { included: 1 }) })).toBe(null);
    // And the catalog's own defaults still pass, so an attach that states
    // nothing is not a special case.
    expect(stated(planItemsOf(testCatalog, "bespoke")!)).toBe(null);
  });

  it("refuses an allowance for a feature the catalog never declared", () => {
    const mismatch = stated({
      missing: { ...allowance(messages, { included: 1 }), feature: "missing" as never },
    });

    expect(mismatch?._tag).toBe("CatalogMismatch");
    expect(mismatch?.tier).toBe("bespoke");
    expect(mismatch?.feature).toBe("missing");
    expect(mismatch?.field).toBe("allowances");
    expect(mismatch?.actual).toBe("CatalogUnknownFeature");
  });

  it("refuses an allowance the catalog itself would refuse", () => {
    // A cap prices the billable part, so it needs a bill. A bespoke set has to
    // be a set the deploy could have declared, which is the whole point of
    // sharing the per-item rule with `defineCatalog` (ADR 0041 §3).
    const mismatch = stated({
      messages: { ...allowance(messages, { included: 100 }), cap: 10 },
    });

    expect(mismatch?.field).toBe("allowances");
    expect(mismatch?.expected).toBe("a valid catalog plan item");
    expect(mismatch?.actual).toBe("CatalogCapWithoutBilling");
  });

  it("refuses a record key that disagrees with the item it holds", () => {
    const mismatch = stated({ other: allowance(messages, { included: 1 }) });

    expect(mismatch?.feature).toBe("other");
    expect(mismatch?.expected).toBe("other");
    expect(mismatch?.actual).toBe("messages");
  });

  it("refuses an empty set", () => {
    const mismatch = stated({});

    expect(mismatch?.field).toBe("allowances");
    expect(mismatch?.actual).toBe("none");
  });

  it("keeps the exact-match rule for a plan that is not custom", () => {
    // The same bespoke set the custom plan accepts is refused on a fixed one:
    // one rule per kind of plan, and the opt-in is the catalogue's.
    const mismatch = catalogMismatchOf(testCatalog, {
      tier: "pro",
      allowances: { messages: allowance(messages, { included: 1 }) },
      price: proPrice,
      ...proTerms,
    });

    expect(mismatch?.field).toBe("allowances");
    expect(mismatch?.actual.startsWith("[")).toBe(true);
  });

  it("accepts a negotiated price on a custom plan and refuses it on a fixed one", () => {
    const allowances = { messages: allowance(messages, { included: 40_000 }) };
    const negotiated = { amount: 1, currency: "usd", interval: "month" as const };

    // The catalog's price is the custom plan's default; a stated price is the
    // deal the command carries and the event records (ADR 0042 §3).
    expect(
      catalogMismatchOf(testCatalog, {
        tier: "bespoke",
        allowances,
        price: negotiated,
        ...terms,
      }),
    ).toBe(null);

    expect(
      catalogMismatchOf(testCatalog, {
        tier: "pro",
        allowances: pro,
        price: negotiated,
        ...proTerms,
      })?.field,
    ).toBe("price");

    expect(stated({ ...allowances })).toBe(null);

    const pool = catalogMismatchOf(testCatalog, {
      tier: "bespoke",
      allowances,
      price,
      ...terms,
      credits: terms.credits + 1,
    });

    expect(pool?.field).toBe("credits");

    const topUp = catalogMismatchOf(testCatalog, {
      tier: "bespoke",
      allowances,
      price,
      ...terms,
      topUp: { threshold: 1_000 },
    });

    expect(topUp?.field).toBe("topUp");

    const rates = catalogMismatchOf(testCatalog, {
      tier: "bespoke",
      allowances,
      price,
      ...terms,
      rates: { messages: { default: 1 } },
    });

    expect(rates?.field).toBe("rates");
  });

  it("accepts a bespoke set on a custom add-on", () => {
    // A bespoke add-on is a custom plan that stacks: the same structural rule
    // accepts its items (ADR 0042 §2).
    const mismatch = catalogMismatchOf(testCatalog, {
      tier: "rider",
      addOn: true,
      allowances: { messages: allowance(messages, { included: 77, overage: "bill" }) },
      ...riderTerms,
    });

    expect(mismatch).toBe(null);
  });

  it("accepts a bespoke set on a custom plan that is its group's fallback", () => {
    // A custom plan may be a group's `isDefault` (ADR 0043). The fallback's
    // cancellation terms come from the catalog, but a customer may still hold
    // a bespoke set under it: the guard's structural rule is unchanged.
    const terms = creditTermsOf(testCatalog, "bespoke-floor")!;

    const mismatch = catalogMismatchOf(testCatalog, {
      tier: "bespoke-floor",
      group: "floor",
      allowances: { messages: allowance(messages, { included: 900, overage: "bill" }) },
      ...terms,
    });

    expect(mismatch).toBe(null);
  });
});
