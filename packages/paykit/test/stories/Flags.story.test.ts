import { Story } from "@alchemy.run/domain/Story";
import { expect, it } from "@alchemy.run/test";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { allowance, grant } from "../../src/Allowance.ts";
import { Actor, system } from "../../src/Auth/Actor.ts";
import { Check as checkBinding } from "../../src/Billing/Check.binding.ts";
import { CheckReadModel as CheckReadModelLayer } from "../../src/Billing/CheckReadModel.layer.ts";
import { TrackUsage as trackUsageBinding } from "../../src/Billing/TrackUsage.binding.ts";
import { MemoryBillingReadStore, BillingReadStore } from "../../src/BillingReadStore.ts";
import { planItemsOf, catalog } from "../../src/Catalog.ts";
import { feature, messages } from "../../src/Feature.ts";
import { PaykitHandlers, PaykitModel } from "../../src/Paykit.model.ts";
import { prorate } from "../../src/Proration.ts";
import { BillingRead } from "../../src/Subscription/BillingRead.projection.ts";
import { ChangeTier } from "../../src/Subscription/ChangeTier.command.ts";
import {
  CreditsExpired,
  PeriodClosed,
  UsageReset,
} from "../../src/Subscription/ClosePeriod.command.ts";
import { Entitlements } from "../../src/Subscription/Entitlements.view.ts";
import { Hold } from "../../src/Subscription/Hold.command.ts";
import { Subscribe, SubscriptionActivated } from "../../src/Subscription/Subscribe.command.ts";
import { Subscription } from "../../src/Subscription/Subscription.aggregate.ts";
import {
  FeatureNotMetered,
  TrackUsage,
  UsageRecorded,
} from "../../src/Subscription/TrackUsage.command.ts";
import { tier } from "../../src/Tier.ts";
import { bindingsWorld } from "../support/Bindings.ts";
import { waitForProjection } from "../support/ReadModel.ts";

const sso = feature({ id: "sso", name: "SSO", kind: "flag" });

const enterpriseTier = tier({
  id: "enterprise",
  price: { amount: 49_900, currency: "usd", interval: "month" },
  grants: [grant(sso), allowance(messages, { included: 50_000 })],
});

const basicTier = tier({ id: "basic", grants: [allowance(messages, { included: 10 })] });

const testCatalog = Effect.runSync(
  catalog({ features: [sso, messages], tiers: [basicTier, enterpriseTier] }),
);

const enterprise = planItemsOf(testCatalog, "enterprise")!;
const basic = planItemsOf(testCatalog, "basic")!;
const price = { amount: 49_900, currency: "usd", interval: "month" as const };
const account = Subscription.ref("acct_flags");
const at = (iso: string) => DateTime.makeUnsafe(iso);
const start = at("2030-01-01T00:00:00Z");
const monthLater = at("2030-02-01T00:00:00Z");
const monthAfterThat = at("2030-03-01T00:00:00Z");

const story = Story.make(PaykitModel, {
  layer: PaykitHandlers.pipe(Layer.provide(MemoryBillingReadStore)),
});

/** A flag is granted, so it carries no count while the meter beside it does. */
const activated = new SubscriptionActivated({
  tier: "enterprise",
  credits: 0,
  creditsExpire: "period",
  rates: {},
  allowances: enterprise,
  remaining: { sso: null, messages: 50_000 },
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
      tier: "enterprise",
      allowances: enterprise,
      price,
    }),
  ),
  Story.then(account, activated),
] as const;

const flagFeature = {
  included: 1,
  used: 0,
  reserved: 0,
  carried: 0,
  remaining: null,
  allowed: true,
  overage: "allow" as const,
  resets: "never" as const,
  resetsAt: null,
};

it.effect("refuses usage against a flag, however it is recorded", () =>
  story(
    ...subscribed,
    Story.when(new TrackUsage({ account: account.id, feature: "sso", amount: 1 })),
    Story.rejected(new FeatureNotMetered({ feature: "sso" })),
    Story.when(new Hold({ account: account.id, holdId: "hold_sso", feature: "sso", amount: 1 })),
    Story.rejected(new FeatureNotMetered({ feature: "sso" })),
    // The meter beside it is untouched by any of that.
    Story.when(new TrackUsage({ account: account.id, feature: "messages", amount: 10 })),
    Story.then(
      account,
      new UsageRecorded({
        feature: "messages",
        amount: 10,
        cost: 0,
        creditsAfter: 0,
        usedAfter: 10,
        remainingAfter: 49_990,
      }),
    ),
    Story.view(Entitlements, account, { features: { sso: flagFeature } }),
  ),
);

it.effect("closes the period with nothing to reset for the flag", () =>
  story(
    ...subscribed,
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
      new UsageReset({
        remaining: { sso: null, messages: 50_000 },
        carried: { sso: 0, messages: 0 },
      }),
      new CreditsExpired({ amount: 0, balanceAfter: 0 }),
    ),
    // The flag keeps no counter across the boundary: nothing was spent, and
    // `remaining: null` says there is no count rather than a fresh 1.
    Story.view(Entitlements, account, {
      periodEnd: monthAfterThat,
      features: { sso: flagFeature },
    }),
  ),
);

/** The model, its store and every tenant binding. */
const World = bindingsWorld({
  catalog: testCatalog,
  guards: Layer.succeed(Actor, system("test")),
});

it.live("check() allows a granted flag, refuses an ungranted one, and the read model agrees", () =>
  Effect.gen(function* () {
    const readAccount = Subscription.ref("acct_flags_read");
    const subscription = yield* Subscription;
    const entitlements = yield* Entitlements;
    const inProcess = yield* checkBinding(readAccount.id);

    // No grant at all: the existing missing-feature path, unchanged.
    const basicReceipt = yield* subscription.send(
      new Subscribe({
        account: readAccount.id,
        credits: 0,
        creditsExpire: "period",
        rates: {},
        tier: "basic",
        allowances: basic,
      }),
      { commandId: "flags-basic" },
    );

    yield* entitlements.get(readAccount, { atLeast: basicReceipt });
    yield* BillingRead.caughtUp(basicReceipt);
    const ungranted = yield* inProcess({ featureId: "sso" });
    expect(ungranted.allowed).toBe(false);
    expect(ungranted.balance.remaining).toBe(0);

    // A granted flag: allowed, with no count and no reset to wait for.
    const receipt = yield* subscription.send(
      new ChangeTier({
        account: readAccount.id,
        credits: 0,
        creditsExpire: "period",
        rates: {},
        tier: "enterprise",
        allowances: enterprise,
        price,
        proration:
          prorate({
            from: undefined,
            to: price,
            period: { start, end: monthLater },
            at: start,
          }) ?? undefined,
      }),
      { commandId: "flags-enterprise" },
    );

    yield* entitlements.get(readAccount, { atLeast: receipt });
    yield* BillingRead.caughtUp(receipt);

    const granted = yield* inProcess({
      featureId: "sso",
      requiredBalance: 1_000_000,
    });

    expect(granted.allowed).toBe(true);
    expect(granted.balance.remaining).toBeNull();
    expect(granted.balance.unlimited).toBe(true);
    expect(granted.balance.nextResetAt).toBeNull();
    expect(granted.standing).toBe("good");

    const readModel = yield* Effect.gen(function* () {
      // The read model answers from a row, so it needs the projection caught up.
      yield* waitForProjection(
        yield* BillingReadStore,
        readAccount.id,
        Option.getOrNull(yield* entitlements.get(readAccount)),
      );

      return yield* checkBinding(readAccount.id);
    }).pipe(Effect.provide(CheckReadModelLayer));

    expect(yield* readModel({ featureId: "sso" })).toEqual(granted);

    // The row carries the flag's judgement, not a count it invented.
    const store = yield* BillingReadStore;

    const row = yield* waitForProjection(
      store,
      readAccount.id,
      Option.getOrNull(yield* entitlements.get(readAccount, { atLeast: receipt })),
    );

    expect(row?.features.sso?.allowed).toBe(true);
    expect(row?.features.sso?.remaining).toBeNull();
    expect(row?.features.sso?.used).toBe(0);
    expect(row?.features.sso?.included).toBe(1);

    // And a Track still refuses it through the binding.
    const track = yield* trackUsageBinding(readAccount.id);

    const refused = yield* Effect.exit(
      track({ featureId: "sso", value: 1, idempotencyKey: "flags-track" }),
    );

    expect(refused._tag).toBe("Failure");
    expect(String(refused)).toContain("FeatureNotMetered");
  }).pipe(Effect.provide(World)),
);
