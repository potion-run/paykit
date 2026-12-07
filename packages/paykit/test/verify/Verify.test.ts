import * as Domain from "@alchemy.run/domain";
import { expect, it } from "@alchemy.run/test";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { allowance } from "../../src/Allowance.ts";
import { Actor, system } from "../../src/Auth/Actor.ts";
import { MemoryBillingReadStore } from "../../src/BillingReadStore.ts";
import { planItemsOf, catalog, type Catalog } from "../../src/Catalog.ts";
import { catalogLayer } from "../../src/CatalogService.ts";
import { EntityId } from "../../src/Customer.ts";
import { messages } from "../../src/Feature.ts";
import { PaykitHandlers, PaykitModel } from "../../src/Paykit.model.ts";
import { PaymentsProvider } from "../../src/Payments.ts";
import { AttachProviderRef } from "../../src/Subscription/AttachProviderRef.command.ts";
import { Subscribe } from "../../src/Subscription/Subscribe.command.ts";
import { Subscription } from "../../src/Subscription/Subscription.aggregate.ts";
import type { SubscriptionState } from "../../src/Subscription/Subscription.state.ts";
import { tier } from "../../src/Tier.ts";
import { Verify, verifyState } from "../../src/Verify.ts";
import { planRow } from "../support/Plans.ts";

const freeTier = tier({ id: "free", grants: [allowance(messages, { included: 100 })] });

const proTier = tier({
  id: "pro",
  price: { amount: 1900, currency: "usd", interval: "month" },
  grants: [allowance(messages, { included: 2000, overage: "bill" })],
});

const testCatalog: Catalog = Effect.runSync(
  catalog({ features: [messages], tiers: [freeTier, proTier] }),
);

const free = planItemsOf(testCatalog, "free")!;
const pro = planItemsOf(testCatalog, "pro")!;
const proPrice = { amount: 1900, currency: "usd", interval: "month" as const };
const account = "acct_verify";
const accountId = Subscription.ref(account).id;

const proV2Tier = tier({
  id: "pro",
  version: 2,
  price: proPrice,
  grants: [allowance(messages, { included: 2000, overage: "bill" })],
});

const versionedCatalog: Catalog = Effect.runSync(
  catalog({ features: [messages], tiers: [freeTier, proV2Tier] }),
);

const attachedEntity = (version: number) => ({
  id: EntityId.make("ent_1"),
  status: "attached" as const,
  createdAt: DateTime.makeUnsafe("2030-01-01T00:00:00Z"),
  plans: {
    pro: planRow("pro", {
      version,
      allowances: planItemsOf(versionedCatalog, "pro")!,
    }),
  },
  remaining: {},
});

const subscribed = (tierId: string, state?: Partial<SubscriptionState>): SubscriptionState =>
  ({
    _tag: "Subscribed",
    plans: {
      [tierId]: planRow(tierId, {
        allowances: tierId === "free" ? free : pro,
        ...(tierId === "pro" ? { price: proPrice, currency: "usd" } : {}),
      }),
    },
    schedule: [],
    status: "active",
    period: {
      start: new Date("2030-01-01T00:00:00Z"),
      end: new Date("2030-02-01T00:00:00Z"),
      anchorTz: "UTC",
    },
    cancelAtPeriodEnd: false,
    credits: 0,
    usage: {},
    remaining: {},
    refs: {},
    trialUsed: false,
    dedupeKeys: {},
    dunningAttempts: 0,
    ...state,
  }) as unknown as SubscriptionState;

const processor = {
  name: "stripe",
  capabilities: new Set(["checkout", "refund"] as const),
} as { readonly name: string; readonly capabilities: ReadonlySet<"checkout"> };

it("a priced standing with no vendor reference is drift", () => {
  const mismatches = verifyState(account, subscribed("pro"), {
    catalog: testCatalog,
    provider: processor,
  });

  expect(mismatches.length).toBe(1);
  expect(mismatches[0]?._tag).toBe("MissingProviderRef");
});

it("a priced standing with its vendor reference is clean", () => {
  const mismatches = verifyState(
    account,
    subscribed("pro", { refs: { stripe: { customer: "cus_1" } } }),
    { catalog: testCatalog, provider: processor },
  );

  expect(mismatches).toEqual([]);
});

it("a free standing needs no vendor reference", () => {
  const mismatches = verifyState(account, subscribed("free"), {
    catalog: testCatalog,
    provider: processor,
  });

  expect(mismatches).toEqual([]);
});

it("a vendor reference with no standing is drift", () => {
  const mismatches = verifyState(
    account,
    { _tag: "Unsubscribed", refs: { stripe: { checkout: "cs_1" } } },
    { catalog: testCatalog, provider: processor },
  );

  expect(mismatches[0]?._tag).toBe("OrphanProviderRef");
});

it("a sold tier no provider can charge is drift", () => {
  const mismatches = verifyState(
    account,
    subscribed("pro", { refs: { stripe: { customer: "cus_1" } } }),
    {
      catalog: testCatalog,
      provider: { name: "stripe", capabilities: new Set(["refund"]) },
    },
  );

  expect(mismatches[0]?._tag).toBe("TierHasNoPurchasePath");
});

it("an entity plan on an older generation is outdated", () => {
  const mismatches = verifyState(
    account,
    subscribed("free", { entities: { ent_1: attachedEntity(1) } }),
    { catalog: versionedCatalog, provider: null },
  );

  expect(mismatches.map((mismatch) => mismatch._tag)).toEqual(["PlanVersionOutdated"]);
});

it("an entity plan ahead of the catalog is ahead", () => {
  const mismatches = verifyState(
    account,
    subscribed("free", { entities: { ent_1: attachedEntity(3) } }),
    { catalog: versionedCatalog, provider: null },
  );

  expect(mismatches.map((mismatch) => mismatch._tag)).toEqual(["PlanVersionAhead"]);
});

it("a removed primary plan does not hide the other plan rows", () => {
  const mismatches = verifyState(
    account,
    subscribed("pro", {
      plans: {
        legacy: planRow("legacy", { allowances: {} }),
        pro: planRow("pro", { addOn: true, allowances: pro }),
      },
    }),
    { catalog: versionedCatalog, provider: null },
  );

  expect(mismatches.map((mismatch) => mismatch._tag)).toEqual(["PlanVersionOutdated"]);
});

it("a removed primary plan is skipped when it is the only row", () => {
  const mismatches = verifyState(
    account,
    subscribed("legacy", { plans: { legacy: planRow("legacy", { allowances: {} }) } }),
    { catalog: versionedCatalog, provider: null },
  );

  expect(mismatches).toEqual([]);
});

const World = PaykitModel.layer(PaykitHandlers.pipe(Layer.provide(MemoryBillingReadStore)))
  .pipe(Layer.provide(Domain.InMemory))
  .pipe(
    Layer.provideMerge(
      Layer.mergeAll(
        Layer.succeed(Actor, system("test")),
        catalogLayer(testCatalog),
        Layer.succeed(PaymentsProvider, {
          name: "stripe",
          capabilities: new Set(["checkout", "refund"] as const),
        }),
      ),
    ),
  );

const run = <A, E, R>(effect: Effect.Effect<A, E, R>) => effect.pipe(Effect.provide(World));

it.live("verify finds a checkout that attached no vendor reference", () =>
  Effect.gen(function* () {
    const subscription = yield* Subscription;
    yield* subscription.send(
      new Subscribe({
        account: accountId,
        credits: 0,
        creditsExpire: "period",
        rates: {},
        tier: "pro",
        allowances: pro,
        price: proPrice,
      }),
    );
    const verify = yield* Verify();
    const mismatches = yield* verify({ account });
    expect(mismatches.map((mismatch) => mismatch._tag)).toEqual(["MissingProviderRef"]);
  }).pipe(run),
);

it.live("verify is clean once the vendor reference is attached", () =>
  Effect.gen(function* () {
    const subscription = yield* Subscription;
    const ref = Subscription.ref(account);
    yield* subscription.send(
      new Subscribe({
        account: ref.id,
        credits: 0,
        creditsExpire: "period",
        rates: {},
        tier: "pro",
        allowances: pro,
        price: proPrice,
      }),
    );
    yield* subscription.send(
      new AttachProviderRef({ account: ref.id, provider: "stripe", refs: { customer: "cus_1" } }),
    );
    const verify = yield* Verify();
    expect(yield* verify({ account })).toEqual([]);
  }).pipe(run),
);

it.live("a free standing verifies without a provider at all", () =>
  Effect.gen(function* () {
    const subscription = yield* Subscription;
    yield* subscription.send(
      new Subscribe({
        account: accountId,
        credits: 0,
        creditsExpire: "period",
        rates: {},
        tier: "free",
        allowances: free,
      }),
    );
    const verify = yield* Verify();
    expect(yield* verify({ account })).toEqual([]);
  }).pipe(run),
);
