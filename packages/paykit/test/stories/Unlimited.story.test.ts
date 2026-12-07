import { Story } from "@alchemy.run/domain/Story";
import { expect, it } from "@alchemy.run/test";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { allowance } from "../../src/Allowance.ts";
import { Actor, system } from "../../src/Auth/Actor.ts";
import { Check as checkBinding } from "../../src/Billing/Check.binding.ts";
import { CheckReadModel as CheckReadModelLayer } from "../../src/Billing/CheckReadModel.layer.ts";
import { TrackUsage as trackUsageBinding } from "../../src/Billing/TrackUsage.binding.ts";
import { MemoryBillingReadStore, BillingReadStore } from "../../src/BillingReadStore.ts";
import { planItemsOf, catalog } from "../../src/Catalog.ts";
import { messages } from "../../src/Feature.ts";
import { PaykitHandlers, PaykitModel } from "../../src/Paykit.model.ts";
import { BillingRead } from "../../src/Subscription/BillingRead.projection.ts";
import {
  CreditsExpired,
  PeriodClosed,
  UsageReset,
} from "../../src/Subscription/ClosePeriod.command.ts";
import { Entitlements } from "../../src/Subscription/Entitlements.view.ts";
import { Hold, UsageReserved } from "../../src/Subscription/Hold.command.ts";
import { SettleHold, UsageSettled } from "../../src/Subscription/SettleHold.command.ts";
import { Subscribe, SubscriptionActivated } from "../../src/Subscription/Subscribe.command.ts";
import { Subscription } from "../../src/Subscription/Subscription.aggregate.ts";
import { TrackUsage, UsageRecorded } from "../../src/Subscription/TrackUsage.command.ts";
import { tier } from "../../src/Tier.ts";
import { bindingsWorld } from "../support/Bindings.ts";
import { waitForProjection } from "../support/ReadModel.ts";

const unlimitedTier = tier({
  id: "unlimited",
  price: { amount: 9_900, currency: "usd", interval: "month" },
  grants: [allowance(messages, { included: "unlimited" })],
});

const testCatalog = Effect.runSync(catalog({ features: [messages], tiers: [unlimitedTier] }));
const unlimited = planItemsOf(testCatalog, "unlimited")!;
const price = { amount: 9_900, currency: "usd", interval: "month" as const };
const account = Subscription.ref("acct_unlimited");
const at = (iso: string) => DateTime.makeUnsafe(iso);
const start = at("2030-01-01T00:00:00Z");
const monthLater = at("2030-02-01T00:00:00Z");
const monthAfterThat = at("2030-03-01T00:00:00Z");

const story = Story.make(PaykitModel, {
  layer: PaykitHandlers.pipe(Layer.provide(MemoryBillingReadStore)),
});

/** An account on the unlimited tier: no count, but still a period. */
const activated = new SubscriptionActivated({
  tier: "unlimited",
  credits: 0,
  creditsExpire: "period",
  rates: {},
  allowances: unlimited,
  remaining: { messages: null },
  periodStart: start,
  periodEnd: monthLater,
  anchorTz: "UTC",
  interval: "month",
  currency: "usd",
  price,
  statusAfter: "active",
});

const subscribed = [
  Story.provide(Actor, system("test")),
  Story.clock(start),
  Story.when(
    new Subscribe({
      account: account.id,
      credits: 0,
      creditsExpire: "period",
      rates: {},
      tier: "unlimited",
      allowances: unlimited,
      price,
    }),
  ),
  Story.then(account, activated),
] as const;

const unlimitedFeature = (resetsAt: DateTime.Utc) => ({
  included: "unlimited" as const,
  used: 0,
  reserved: 0,
  carried: 0,
  allowed: true,
  remaining: null,
  overage: "allow" as const,
  resets: "month" as const,
  resetsAt,
});

it.effect("records usage that never blocks, and keeps no count to report", () =>
  story(
    ...subscribed,
    Story.when(new TrackUsage({ account: account.id, feature: "messages", amount: 1_000_000 })),
    Story.then(
      account,
      new UsageRecorded({
        feature: "messages",
        amount: 1_000_000,
        cost: 0,
        creditsAfter: 0,
        usedAfter: 1_000_000,
        remainingAfter: null,
      }),
    ),
    // A second million still records: there is nothing left to run out of.
    Story.when(new TrackUsage({ account: account.id, feature: "messages", amount: 1_000_000 })),
    Story.then(
      account,
      new UsageRecorded({
        feature: "messages",
        amount: 1_000_000,
        cost: 0,
        creditsAfter: 0,
        usedAfter: 2_000_000,
        remainingAfter: null,
      }),
    ),
    Story.view(Entitlements, account, {
      features: { messages: { ...unlimitedFeature(monthLater), used: 2_000_000 } },
    }),
  ),
);

it.effect("holds, settles and releases unlimited units without refusing", () =>
  story(
    ...subscribed,
    Story.when(
      new Hold({ account: account.id, holdId: "hold_1", feature: "messages", amount: 5_000_000 }),
    ),
    Story.then(
      account,
      new UsageReserved({
        holdId: "hold_1",
        feature: "messages",
        amount: 5_000_000,
        rate: 0,
        cost: 0,
        at: start,
        expiresAt: at("2030-01-01T00:15:00Z"),
        remainingAfter: null,
      }),
    ),
    // One call bills what ran and returns the rest.
    Story.when(new SettleHold({ account: account.id, holdId: "hold_1", amount: 4_000_000 })),
    Story.then(
      account,
      new UsageRecorded({
        feature: "messages",
        amount: 4_000_000,
        cost: 0,
        creditsAfter: 0,
        usedAfter: 4_000_000,
        remainingAfter: null,
      }),
      new UsageSettled({
        holdId: "hold_1",
        feature: "messages",
        amount: 4_000_000,
        released: 1_000_000,
        cost: 0,
        remainingAfter: null,
      }),
    ),
    Story.view(Entitlements, account, {
      features: { messages: { ...unlimitedFeature(monthLater), used: 4_000_000, reserved: 0 } },
    }),
  ),
);

it.effect("closes the period: usage resets, the count stays absent, the period still moves", () =>
  story(
    ...subscribed,
    Story.when(new TrackUsage({ account: account.id, feature: "messages", amount: 5 })),
    Story.then(
      account,
      new UsageRecorded({
        feature: "messages",
        amount: 5,
        cost: 0,
        creditsAfter: 0,
        usedAfter: 5,
        remainingAfter: null,
      }),
    ),
    // The rollover policy fires `PeriodEnded` when the clock reaches the period
    // end; it runs the same `closePeriodEvents` an explicit `ClosePeriod` does.
    Story.clock(monthLater),
    Story.then(
      account,
      new PeriodClosed({
        periodStart: start,
        periodEnd: monthLater,
        nextPeriodStart: monthLater,
        nextPeriodEnd: monthAfterThat,
        statusAfter: "active",
        standingAfter: "good",
        cancelAtPeriodEndAfter: false,
      }),
      new UsageReset({ remaining: { messages: null }, carried: { messages: 0 } }),
      new CreditsExpired({ amount: 0, balanceAfter: 0 }),
    ),
    Story.view(Entitlements, account, {
      periodEnd: monthAfterThat,
      features: { messages: unlimitedFeature(monthAfterThat) },
    }),
  ),
);

/** The model, its store and every tenant binding. */
const World = bindingsWorld({
  catalog: testCatalog,
  guards: Layer.succeed(Actor, system("test")),
});

it.live("check() answers remaining: null, and the read model keeps it", () =>
  Effect.gen(function* () {
    const subscription = yield* Subscription;
    const entitlements = yield* Entitlements;

    const receipt = yield* subscription.send(
      new Subscribe({
        account: account.id,
        credits: 0,
        creditsExpire: "period",
        rates: {},
        tier: "unlimited",
        allowances: unlimited,
        price,
      }),
    );

    yield* entitlements.get(Subscription.ref(account.id), { atLeast: receipt });
    yield* BillingRead.caughtUp(receipt);

    const track = yield* trackUsageBinding(account.id);

    const tracked = yield* track({
      featureId: "messages",
      value: 1_000_000,
      idempotencyKey: "unlimited-track",
    });

    expect(tracked.balance.usage).toBe(1_000_000);

    const inProcess = yield* checkBinding(account.id);
    const answer = yield* inProcess({ featureId: "messages" });
    expect(answer.allowed).toBe(true);
    // Unlimited is the absence of a count, not a large one.
    expect(answer.balance.remaining).toBeNull();
    expect(answer.balance.unlimited).toBe(true);
    // The period still exists, so it still answers when it ends.
    expect(answer.balance.nextResetAt).not.toBeNull();
    expect(answer.standing).toBe("good");

    // The row round-trips the absence of a count, not a zero. Wait for the
    // projection first: the read-model path below reads that row, and under a
    // loaded suite it can trail the view a `caughtUp` already reported.
    const store = yield* BillingReadStore;

    const row = yield* waitForProjection(
      store,
      account.id,
      Option.getOrNull(yield* entitlements.get(Subscription.ref(account.id))),
    );

    // The read-model path and the in-process path agree, as they do for a count.
    const readModel = yield* Effect.provide(checkBinding(account.id), CheckReadModelLayer);
    expect(yield* readModel({ featureId: "messages" })).toEqual(answer);

    expect(row?.features.messages?.included).toBe("unlimited");
    expect(row?.features.messages?.remaining).toBeNull();
    expect(row?.features.messages?.used).toBe(1_000_000);
  }).pipe(Effect.provide(World)),
);
