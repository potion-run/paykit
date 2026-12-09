import * as Domain from "@alchemy.run/domain";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { Actor, mayActOn } from "../Auth/Actor.ts";
import { Forbidden } from "../Auth/Forbidden.rejection.ts";
import { Session } from "../Auth/Guards.ts";
import { BillingControls, CustomerDetails, EntityId, EntityStatus } from "../Customer.ts";
import { Proration } from "../Proration.ts";
import { INITIAL_PLAN_VERSION, Interval, Price, TopUpTerms } from "../Tier.ts";
import {
  PlanRow,
  PlanSchedule,
  Plans,
  primaryPlan,
  withoutGroup,
  withoutGroupPhases,
  withoutPhase,
  withoutStalePhases,
  withPhase,
  withPlan,
} from "./PlanSet.ts";
import { Subscription } from "./Subscription.aggregate.ts";
import {
  chargedWith,
  MoneyByCurrency,
  refundedWith,
  SubscriptionStatus,
  TopUpFailureRecord,
} from "./Subscription.state.ts";

/**
 * The phase the page shows as "moving to X at Y". The view keeps its own shape
 * because it is a public read model: the fields are the ones a console renders,
 * and `PlanRow` is the aggregate's own storage shape.
 */
export const PendingPlanView = Schema.Struct({
  tier: Schema.String,
  /** Where the phase sits: the group it moves. */
  group: Schema.String,
  /** When the phase starts. */
  at: Schema.DateTimeUtc,
  /** The allowances the phase grants, for a preview of the next period. */
  allowances: PlanRow.fields.allowances,
  price: Schema.optionalKey(Price),
  credits: Schema.Int,
  creditsExpire: Schema.Literals(["period", "never"]),
  topUp: Schema.optionalKey(TopUpTerms),
  rates: PlanRow.fields.rates,
  interval: Schema.optionalKey(Interval),
  currency: Schema.optionalKey(Schema.String),
});

export type PendingPlanView = typeof PendingPlanView.Type;

/**
 * The phase a page shows. It is the head of the schedule, so a page cannot
 * describe a pending move the account no longer holds, and a boundary that
 * applies one phase still shows the next (ADR 0039 §3).
 */
const pendingViewOf = (schedule: PlanSchedule): PendingPlanView | undefined => {
  const head = schedule[0];

  if (head === undefined) return undefined;

  return {
    tier: head.planId,
    group: head.group,
    at: head.at,
    allowances: head.allowances,
    ...(head.price === undefined ? {} : { price: head.price }),
    credits: head.credits,
    creditsExpire: head.creditsExpire,
    ...(head.topUp === undefined ? {} : { topUp: head.topUp }),
    rates: head.rates,
    ...(head.interval === undefined ? {} : { interval: head.interval }),
    ...(head.currency === undefined ? {} : { currency: head.currency }),
  };
};

/**
 * One refund on the page: what the provider acknowledged, and how much of it a
 * provider has since returned. `amount - reversed` is what a reversal may still
 * name, which is the cap `ReverseRefund` applies (ADR 0030).
 */
export const RefundView = Schema.Struct({
  /** The provider's id for the refund. */
  refundId: Schema.String,
  /** Minor units the refund recorded. */
  amount: Schema.Int,
  currency: Schema.String,
  /** Minor units of it a provider has since returned. Absent means none. */
  reversed: Schema.optionalKey(Schema.Int),
  /** Why the money went back, as an operator would tell a customer. */
  reason: Schema.optionalKey(Schema.String),
});

export type RefundView = typeof RefundView.Type;

/** What may still come back from one refund. */
export const outstandingRefundOf = (refund: RefundView): number =>
  Math.max(0, refund.amount - (refund.reversed ?? 0));

/** One usage alert this period has recorded. */
export const AlertFiredView = Schema.Struct({
  featureId: Schema.String,
  /** The configured threshold, in the feature's own units. */
  at: Schema.Int,
  /** The period's usage after the fact that reached it. */
  usedAfter: Schema.Int,
  /** When the crossing was recorded. */
  firedAt: Schema.DateTimeUtc,
});

export type AlertFiredView = typeof AlertFiredView.Type;

/** One entity the page shows: its id, its label and where it is in its life. */
export const EntityView = Schema.Struct({
  id: EntityId,
  name: Schema.optionalKey(Schema.String),
  status: EntityStatus,
  createdAt: Schema.DateTimeUtc,
  archivedAt: Schema.optionalKey(Schema.DateTimeUtc),
});

export type EntityView = typeof EntityView.Type;

/** What a billing page shows. */
export const BillingStateView = Schema.Struct({
  account: Schema.String,
  tier: Schema.String,
  status: SubscriptionStatus,
  periodStart: Schema.DateTimeUtc,
  periodEnd: Schema.DateTimeUtc,
  interval: Interval,
  anchorTz: Schema.String,
  cancelAtPeriodEnd: Schema.Boolean,
  credits: Schema.Int,
  /**
   * The part of `credits` a one-off pack bought. It never expires at a period
   * close, so a page reporting only the pool cannot say what will survive one.
   */
  prepaidCredits: Schema.Int,
  /** `credits - prepaidCredits`: the part the standing's own plan granted. */
  includedCredits: Schema.Int,
  /** Credits at or below which a spend buys the deployment's auto top-up pack. */
  topUp: Schema.optionalKey(TopUpTerms),
  /**
   * When the last top-up's cooldown ends. Present means a crossing is deferred
   * until then, so "refilling below 5,000 credits, next refill allowed at 09:30"
   * is one sentence the page can say without reading the log.
   */
  topUpCooldownUntil: Schema.optionalKey(Schema.DateTimeUtc),
  /**
   * The last refill this account's line could not buy, cleared by the next
   * purchase. "Refilling below 5,000 credits, last attempt declined by Stripe"
   * is the sentence that separates a deferred crossing from a broken one.
   */
  topUpFailure: Schema.optionalKey(TopUpFailureRecord),
  /**
   * How many refills in a row a provider has refused. With the tier's budget it
   * is the sentence "failed twice, one attempt left"; without it an operator
   * cannot tell a policy that is still trying from one that gave up (ADR 0031).
   */
  topUpAttempts: Schema.optionalKey(Schema.Int),
  /**
   * Money this account was charged, per currency, in minor units. With
   * `refunded` it is what a console offers to send back: "charged 4,900,
   * refunded 0" is one sentence, and `Refund` caps itself by it.
   */
  charged: Schema.optionalKey(MoneyByCurrency),
  /** Money that went back, per currency. */
  refunded: Schema.optionalKey(MoneyByCurrency),
  /**
   * The refunds themselves, keyed by the provider's id for each. `refunded`
   * answers "how much went back"; this answers "which refunds can still come
   * back", which is what `ReverseRefund` names and a console offers.
   */
  refunds: Schema.optionalKey(Schema.Record(Schema.String, RefundView)),
  /**
   * How many payment failures this standing has recorded, including a failed
   * retry the dunning policy made. The billing page is where an operator sees
   * the run before extending grace.
   */
  dunningAttempts: Schema.Int,
  currency: Schema.optionalKey(Schema.String),
  /** What the account pays for the current tier. Absent on a free tier. */
  price: Schema.optionalKey(Price),
  /**
   * The money the last tier change moved. A positive `due` is what
   * `ChargeProration` bills; a negative one is a credit recorded for audit.
   * Nothing applies it automatically.
   */
  proration: Schema.optionalKey(Proration),
  /** The invoice a positive proration was billed on, once it was. */
  prorationInvoice: Schema.optionalKey(Schema.String),
  trialEndsAt: Schema.optionalKey(Schema.DateTimeUtc),
  graceUntil: Schema.optionalKey(Schema.DateTimeUtc),
  /**
   * Every active plan, one base plan per group plus any add-ons (ADR 0039).
   * `tier` and `allowances` above are the plan the account is sold under; this
   * is the whole set, which is what a multi-plan page renders.
   */
  plans: Plans,
  /** The phases the account will move through, in start order. */
  schedule: PlanSchedule,
  /**
   * The groups waiting to resolve at their boundary, keyed by group. A group
   * cancellation does not end the account, so a page shows which group is
   * leaving rather than a single standing-level flag (ADR 0039 §5).
   */
  cancellations: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  /**
   * The phase this standing moves to at the boundary. Absent when nothing is
   * scheduled, so a console renders the button that schedules one or the one
   * that withdraws it, never both.
   */
  pendingTier: Schema.optionalKey(PendingPlanView),
  /**
   * The controls the customer states: its auto top-up line, spend ceilings and
   * usage alerts. They belong to the customer, so a plan change and a close
   * leave them alone (ADR 0038).
   */
  billingControls: Schema.optionalKey(BillingControls),
  /**
   * The identity the customer recorded: its name, its email and when it was
   * created. Absent until a create records one, so a page shows the record it
   * has rather than a name it guessed (ADR 0045).
   */
  customer: Schema.optionalKey(CustomerDetails),
  /** The alerts this period has recorded, oldest first. */
  alertsFired: Schema.optionalKey(Schema.Array(AlertFiredView)),
  /**
   * Every entity under this customer, archived ones included, in id order. The
   * customer record folds this list; the plans and balances of a scope stay on
   * its `Balance`, not here (ADR 0040 §4).
   */
  entities: Schema.Array(EntityView),
});

export type BillingStateView = typeof BillingStateView.Type;

const epoch = DateTime.makeUnsafe(0);

export const initialBillingState: BillingStateView = {
  account: "",
  tier: "",
  status: "expired",
  periodStart: epoch,
  periodEnd: epoch,
  interval: "month",
  anchorTz: "UTC",
  cancelAtPeriodEnd: false,
  credits: 0,
  prepaidCredits: 0,
  includedCredits: 0,
  plans: {},
  schedule: [],
  entities: [],
  dunningAttempts: 0,
};

type ViewContext = { readonly key: { readonly id: string } };

/**
 * Stamp the account and derive what the page says about the plan set. The sold
 * plan's tier, price, cadence and currency, and the phase the page offers to
 * withdraw, are read from the set rather than stored twice, so a boundary that
 * applies one phase cannot leave the page describing the one it replaced
 * (ADR 0039 §3).
 */
const withAccount = (view: BillingStateView, context: ViewContext): BillingStateView => {
  const sold = primaryPlan(view.plans);
  const pending = pendingViewOf(view.schedule);

  // The derived fields are dropped and re-added so a plan that states no price
  // or currency clears the page's copy instead of encoding an explicit
  // `undefined` over the wire.
  const {
    price: _derivedPrice,
    currency: _derivedCurrency,
    interval: _derivedInterval,
    pendingTier: _derivedPending,
    ...rest
  } = view;

  return {
    ...rest,
    account: context.key.id,
    // The plan's share of the pool is derived, so no evolve handler can leave
    // the two numbers disagreeing after a close, a purchase or a consumption.
    includedCredits: Math.max(0, view.credits - view.prepaidCredits),
    ...(sold === undefined
      ? {
          tier: view.status === "canceled" || view.status === "expired" ? "" : view.tier,
          interval: view.interval,
        }
      : {
          tier: sold.planId,
          interval: sold.interval ?? view.interval,
          ...(sold.price === undefined ? {} : { price: sold.price }),
          ...(sold.currency === undefined ? {} : { currency: sold.currency }),
        }),
    ...(pending === undefined ? {} : { pendingTier: pending }),
  };
};

const withoutGrace = (view: BillingStateView, context: ViewContext): BillingStateView => {
  const { graceUntil: _graceUntil, ...rest } = view;

  return withAccount(rest, context);
};

/**
 * One account's billing page state, folded from its events. Guarded by
 * `Session`: an account reads only itself, an admin reads any.
 */
export class BillingState extends Domain.View("BillingState", {
  from: [Subscription],
  key: Subscription,
  state: BillingStateView,
  initial: initialBillingState,
  // The pool's prepaid split is part of the state a page reads; a state
  // written before the split is rebuilt from the log rather than served with
  // zeroes that are not true.
  version: 1,
  middleware: [Session],
  rejects: [Forbidden],
  evolve: {
    // An entity is a scope under this customer, not a second page: the list is
    // what a console renders, and its balances are read per scope.
    EntityAttached: (view, event, context): BillingStateView =>
      view.entities.some((entity) => entity.id === event.entity)
        ? withAccount(view, context)
        : withAccount(
            {
              ...view,
              entities: [
                ...view.entities,
                {
                  id: event.entity,
                  ...(event.name === undefined ? {} : { name: event.name }),
                  status: "attached" as const,
                  createdAt: event.at,
                },
              ].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)),
            },
            context,
          ),
    EntityUpdated: (view, event, context): BillingStateView =>
      withAccount(
        {
          ...view,
          entities: view.entities.map((entity) => {
            if (entity.id !== event.entity) return entity;
            const { name: _previous, ...rest } = entity;

            return { ...rest, ...(event.name === undefined ? {} : { name: event.name }) };
          }),
        },
        context,
      ),
    EntityArchived: (view, event, context): BillingStateView =>
      withAccount(
        {
          ...view,
          entities: view.entities.map((entity) =>
            entity.id === event.entity
              ? { ...entity, status: "archived" as const, archivedAt: event.at }
              : entity,
          ),
        },
        context,
      ),
    // A trial starts a fresh standing: the previous price, proration, grace
    // and dunning count do not survive it, and the pool is the one the event
    // grants. The state's `TrialStarted` builds a new object, so this fold
    // must drop the same fields rather than spread them forward.
    TrialStarted: (view, event, context): BillingStateView => {
      const {
        price: _previousPrice,
        proration: _previousProration,
        prorationInvoice: _previousInvoice,
        graceUntil: _previousGrace,
        pendingTier: _previousPending,
        topUp: _previousTopUp,
        topUpCooldownUntil: _previousCooldown,
        alertsFired: _previousAlerts,
        ...rest
      } = view;

      return withAccount(
        {
          ...rest,
          tier: event.tier,
          plans: {
            [event.tier]: {
              planId: event.tier,
              version: event.version ?? INITIAL_PLAN_VERSION,
              group: event.group ?? "default",
              addOn: event.addOn ?? false,
              allowances: event.allowances,
              credits: event.credits - (event.prepaidCredits ?? 0),
              creditsExpire: event.creditsExpire,
              ...(event.topUp === undefined ? {} : { topUp: event.topUp }),
              rates: event.rates,
              ...(event.interval === undefined ? {} : { interval: event.interval }),
              ...(event.currency === undefined ? {} : { currency: event.currency }),
              ...(event.price === undefined ? {} : { price: event.price }),
            },
          },
          schedule: [],
          status: "trialing",
          periodStart: event.periodStart,
          periodEnd: event.periodEnd,
          interval: "month",
          anchorTz: event.anchorTz,
          cancelAtPeriodEnd: false,
          trialEndsAt: event.trialEndsAt,
          credits: event.credits,
          prepaidCredits: event.prepaidCredits ?? 0,
          dunningAttempts: 0,
          ...(event.topUp === undefined ? {} : { topUp: event.topUp }),
          ...(event.price === undefined ? {} : { price: event.price }),
          ...(event.currency === undefined ? {} : { currency: event.currency }),
        },
        context,
      );
    },
    // Activation is also a new standing. It drops the trial deadline, the
    // previous tier's money and any grace window, and takes the pool the event
    // records.
    SubscriptionActivated: (view, event, context): BillingStateView => {
      const {
        price: _previousPrice,
        proration: _previousProration,
        prorationInvoice: _previousInvoice,
        trialEndsAt: _previousTrial,
        graceUntil: _previousGrace,
        currency: _previousCurrency,
        pendingTier: _previousPending,
        topUp: _previousTopUp,
        alertsFired: _previousAlerts,
        ...rest
      } = view;

      return withAccount(
        {
          ...rest,
          tier: event.tier,
          plans: {
            [event.tier]: {
              planId: event.tier,
              version: event.version ?? INITIAL_PLAN_VERSION,
              group: event.group ?? "default",
              addOn: event.addOn ?? false,
              allowances: event.allowances,
              credits: event.credits - (event.prepaidCredits ?? 0),
              creditsExpire: event.creditsExpire,
              ...(event.topUp === undefined ? {} : { topUp: event.topUp }),
              rates: event.rates,
              interval: event.interval,
              ...(event.currency === undefined ? {} : { currency: event.currency }),
              ...(event.price === undefined ? {} : { price: event.price }),
            },
          },
          schedule: [],
          status: "active",
          periodStart: event.periodStart,
          periodEnd: event.periodEnd,
          interval: event.interval,
          anchorTz: event.anchorTz,
          cancelAtPeriodEnd: false,
          credits: event.credits,
          prepaidCredits: event.prepaidCredits ?? 0,
          dunningAttempts: 0,
          ...(event.topUp === undefined ? {} : { topUp: event.topUp }),
          ...(event.currency === undefined ? {} : { currency: event.currency }),
          ...(event.price === undefined ? {} : { price: event.price }),
        },
        context,
      );
    },
    PlanChanged: (view, event, context): BillingStateView => {
      // A scope's plan set is its own. The page is the customer's standing; a
      // scoped move is read through the scope's own entitlements, so it must
      // not rewrite the tier, the plan set or the pool the page reports.
      if (event.entity !== undefined) return withAccount(view, context);

      const {
        price: _previousPrice,
        proration: _previous,
        prorationInvoice: _invoiced,
        // A move — now or at the boundary — consumes whatever was scheduled:
        // applying it is why the close emitted this event, and a mid-period
        // `ChangeTier` clears it in the aggregate for the same reason.
        pendingTier: _previousPending,
        topUp: _previousTopUp,
        ...rest
      } = view;

      const row: PlanRow = {
        planId: event.tier,
        version: event.versionAfter ?? INITIAL_PLAN_VERSION,
        group: event.group ?? "default",
        addOn: event.addOn ?? false,
        allowances: event.allowances,
        credits: event.planCredits ?? event.credits - (event.prepaidCredits ?? 0),
        creditsExpire: event.creditsExpire,
        ...(event.topUp === undefined ? {} : { topUp: event.topUp }),
        rates: event.rates,
        ...(event.interval === undefined ? {} : { interval: event.interval }),
        ...(event.currency === undefined ? {} : { currency: event.currency }),
        ...(event.priceAfter === undefined ? {} : { price: event.priceAfter }),
      };

      const plans = withPlan(view.plans, row);

      const cancellations = Object.fromEntries(
        Object.entries(view.cancellations ?? {}).filter(
          ([group]) => group !== (event.group ?? "default"),
        ),
      );

      const withoutMoved = withoutPhase(view.schedule, event.tier);

      const schedule = withoutStalePhases(
        plans,
        event.supersedesSchedule === true
          ? withoutGroupPhases(withoutMoved, event.group ?? "default")
          : withoutMoved,
      );

      const sold = primaryPlan(plans);
      const pendingTier = pendingViewOf(schedule);

      return withAccount(
        {
          ...rest,
          tier: sold?.planId ?? event.tier,
          plans,
          cancellations,
          schedule,
          ...(pendingTier === undefined ? {} : { pendingTier }),
          // A change at the boundary grants the new period's pool, so the page
          // takes the credits and the prepaid split the event records. A
          // mid-period change carries the balance it already had.
          credits: event.credits,
          prepaidCredits: event.prepaidCredits ?? Math.min(view.prepaidCredits, event.credits),
          ...(event.topUp === undefined ? {} : { topUp: event.topUp }),
          ...(event.currency === undefined ? {} : { currency: event.currency }),
          ...(event.priceAfter === undefined ? {} : { price: event.priceAfter }),
          ...(event.proration === undefined ? {} : { proration: event.proration }),
        },
        context,
      );
    },
    ProrationInvoiced: (view, event, context): BillingStateView =>
      withAccount(
        {
          ...view,
          prorationInvoice: event.invoiceId,
          charged: chargedWith(view, event.currency, event.amount),
        },
        context,
      ),
    PaymentRecorded: (view, event, context): BillingStateView =>
      // A payment settles the dunning run; the count starts over at the next
      // failure rather than carrying last quarter's.
      withoutGrace(
        {
          ...view,
          status: "active",
          dunningAttempts: 0,
          charged: chargedWith(view, event.currency, event.amount),
        },
        context,
      ),
    RefundRecorded: (view, event, context): BillingStateView =>
      withAccount(
        {
          ...view,
          refunded: refundedWith(view, event.currency, event.refundedAfter),
          // The refund is now a row the page can offer to reverse, keyed by the
          // provider's id because that is what `ReverseRefund` names.
          refunds: {
            ...view.refunds,
            [event.refundId]: {
              refundId: event.refundId,
              amount: event.amount,
              currency: event.currency,
              ...(event.reason === undefined ? {} : { reason: event.reason }),
            },
          },
        },
        context,
      ),
    // A reversal lowers the same fold, so the page's "refunded" is the money
    // that is actually back rather than everything ever acknowledged.
    RefundReversed: (view, event, context): BillingStateView => {
      const refund = view.refunds?.[event.refundId];

      return withAccount(
        {
          ...view,
          refunded: refundedWith(view, event.currency, event.refundedAfter),
          // The row keeps its place and records what came back, so "4,900
          // refunded, 4,900 returned" is one row rather than none.
          ...(refund === undefined
            ? {}
            : {
                refunds: {
                  ...view.refunds,
                  [event.refundId]: {
                    ...refund,
                    reversed: (refund.reversed ?? 0) + event.amount,
                  },
                },
              }),
        },
        context,
      );
    },
    PaymentFailed: (view, event, context): BillingStateView =>
      withAccount(
        {
          ...view,
          status: "grace",
          graceUntil: event.graceUntilAfter,
          dunningAttempts: event.attempt,
        },
        context,
      ),
    // A retry is a policy trigger, not a page value: the charge or the failure
    // that follows it is what the page shows.
    DunningRetryDue: (view, _event, context): BillingStateView => withAccount(view, context),
    GraceEntered: (view, event, context): BillingStateView =>
      withAccount({ ...view, status: "grace", graceUntil: event.graceUntil }, context),
    Recovered: (view, _event, context): BillingStateView =>
      withoutGrace({ ...view, status: "active", dunningAttempts: 0 }, context),
    CreditsGranted: (view, event, context): BillingStateView =>
      withAccount({ ...view, credits: event.balanceAfter }, context),
    CreditsPurchased: (view, event, context): BillingStateView => {
      // A purchase is the refill that was owed, so the page stops reporting the
      // failure it makes good on and the budget starts over (ADR 0027, ADR 0031).
      const { topUpFailure: _madeGood, ...rest } = view;

      return withAccount(
        {
          ...rest,
          topUpAttempts: 0,
          credits: event.balanceAfter,
          prepaidCredits: event.prepaidAfter,
          ...(event.price === undefined
            ? {}
            : { charged: chargedWith(view, event.price.currency, event.price.amount) }),
          ...(event.cooldownUntil === undefined ? {} : { topUpCooldownUntil: event.cooldownUntil }),
        },
        context,
      );
    },
    TopUpFailed: (view, event, context): BillingStateView =>
      withAccount(
        {
          ...view,
          topUpAttempts: event.attempt,
          topUpFailure: {
            tier: event.tier,
            ...(event.price === undefined ? {} : { price: event.price }),
            provider: event.provider,
            reason: event.reason,
            at: event.at,
          },
        },
        context,
      ),
    // The rung itself changes nothing a page shows; the attempt it becomes is
    // recorded by the purchase or the failure that follows it.
    TopUpRetryDue: (view, _event, context): BillingStateView => withAccount(view, context),
    TopUpCooldownCleared: (view, _event, context): BillingStateView => {
      const { topUpCooldownUntil: _cleared, ...rest } = view;

      return withAccount(rest, context);
    },
    CreditsConsumed: (view, event, context): BillingStateView =>
      withAccount(
        {
          ...view,
          credits: event.balanceAfter,
          // Expiring credits are spent first, so the protected part only moves
          // when the balance falls below it.
          prepaidCredits: Math.min(view.prepaidCredits, event.balanceAfter),
        },
        context,
      ),
    CreditsExpired: (view, event, context): BillingStateView =>
      withAccount(
        {
          ...view,
          credits: event.balanceAfter,
          prepaidCredits: Math.min(view.prepaidCredits, event.balanceAfter),
        },
        context,
      ),
    CancellationScheduled: (view, _event, context): BillingStateView =>
      withAccount({ ...view, cancelAtPeriodEnd: true }, context),
    CancellationWithdrawn: (view, _event, context): BillingStateView =>
      withAccount({ ...view, cancelAtPeriodEnd: false }, context),
    GroupCancellationScheduled: (view, event, context): BillingStateView =>
      withAccount(
        {
          ...view,
          schedule: withoutGroupPhases(view.schedule, event.group),
          cancellations: { ...view.cancellations, [event.group]: event.planId },
        },
        context,
      ),
    GroupCancellationWithdrawn: (view, event, context): BillingStateView => {
      const { [event.group]: _withdrawn, ...rest } = view.cancellations ?? {};

      return withAccount({ ...view, cancellations: rest }, context);
    },
    PlanGroupCanceled: (view, event, context): BillingStateView => {
      const { [event.group]: _resolved, ...rest } = view.cancellations ?? {};
      const plans = withoutGroup(view.plans, event.group);
      const sold = primaryPlan(plans);
      const pendingTier = pendingViewOf(view.schedule);

      return withAccount(
        {
          ...view,
          plans,
          cancellations: rest,
          ...(sold === undefined ? {} : { tier: sold.planId }),
          ...(pendingTier === undefined ? {} : { pendingTier }),
        },
        context,
      );
    },
    // The scheduled tier is part of the page: "on pro, moving to small at the
    // period end" is one sentence an operator, and the button beside it, needs.
    PlanChangeScheduled: (view, event, context): BillingStateView =>
      withAccount(
        {
          ...view,
          schedule: withPhase(view.schedule, {
            planId: event.tier,
            version: event.version ?? INITIAL_PLAN_VERSION,
            group: event.group ?? "default",
            addOn: event.addOn ?? false,
            allowances: event.allowances,
            ...(event.price === undefined ? {} : { price: event.price }),
            credits: event.credits,
            creditsExpire: event.creditsExpire,
            ...(event.topUp === undefined ? {} : { topUp: event.topUp }),
            rates: event.rates,
            ...(event.currency === undefined ? {} : { currency: event.currency }),
            ...(event.interval === undefined ? {} : { interval: event.interval }),
            at: event.at,
          }),
          pendingTier: {
            tier: event.tier,
            group: event.group ?? "default",
            at: event.at,
            allowances: event.allowances,
            ...(event.price === undefined ? {} : { price: event.price }),
            credits: event.credits,
            creditsExpire: event.creditsExpire,
            ...(event.topUp === undefined ? {} : { topUp: event.topUp }),
            rates: event.rates,
            ...(event.currency === undefined ? {} : { currency: event.currency }),
            ...(event.interval === undefined ? {} : { interval: event.interval }),
          },
        },
        context,
      ),
    TierChangeWithdrawn: (view, _event, context): BillingStateView => {
      const { pendingTier: _withdrawn, ...rest } = view;
      const next = view.schedule[0];

      return withAccount(
        {
          ...rest,
          schedule: next === undefined ? view.schedule : withoutPhase(view.schedule, next.planId),
        },
        context,
      );
    },
    PeriodClosed: (view, event, context): BillingStateView => {
      const terminal = event.statusAfter === "canceled" || event.statusAfter === "expired";
      const { pendingTier: _pending, ...rest } = view;

      return withAccount(
        {
          ...(terminal ? rest : view),
          status: event.statusAfter,
          // A terminal close drops the phases that were waiting for a period
          // the standing will not have, and the plans and cancellations with
          // them (ADR 0020, ADR 0039 §7).
          ...(terminal
            ? {
                schedule: [],
                cancellations: {},
                ...(event.cancelAtPeriodEndAfter ? {} : { plans: {} }),
              }
            : {
                schedule: withoutStalePhases(view.plans, view.schedule),
                cancellations: {},
              }),
          periodStart: event.nextPeriodStart,
          periodEnd: event.nextPeriodEnd,
          ...(event.credits === undefined ? {} : { credits: event.credits }),
          prepaidCredits:
            event.prepaidCredits ?? Math.min(view.prepaidCredits, event.credits ?? view.credits),
          cancelAtPeriodEnd: event.cancelAtPeriodEndAfter,
          // An alert is once per standing period, so a close re-arms every
          // threshold; an allowance's own reset window does not (ADR 0038).
          alertsFired: [],
        },
        context,
      );
    },
    SubscriptionExpired: (view, _event, context): BillingStateView => {
      const { pendingTier: _pending, ...rest } = view;

      return withAccount({ ...rest, status: "expired", schedule: [] }, context);
    },
    SubscriptionCanceled: (view, event, context): BillingStateView => {
      const { pendingTier: _pending, ...rest } = view;

      return withAccount(
        {
          ...rest,
          status: "canceled",
          periodEnd: event.canceledAt,
          cancelAtPeriodEnd: false,
          schedule: [],
        },
        context,
      );
    },
    TrialExtended: (view, event, context): BillingStateView =>
      withAccount({ ...view, trialEndsAt: event.trialEndsAt, periodEnd: event.periodEnd }, context),
    // A credit-priced feature spends the shared pool, so the billing page
    // moves with it. A counted feature records the same balance it already had.
    // Expiring credits are spent first, so the protected part only moves when
    // the pool falls below it.
    UsageRecorded: (view, event, context): BillingStateView =>
      withAccount(
        {
          ...view,
          credits: event.creditsAfter,
          prepaidCredits: Math.min(view.prepaidCredits, event.creditsAfter),
        },
        context,
      ),
    UsageReserved: (view, _event, context): BillingStateView => withAccount(view, context),
    UsageSettled: (view, _event, context): BillingStateView => withAccount(view, context),
    UsageReleased: (view, _event, context): BillingStateView => withAccount(view, context),
    UsageReset: (view, _event, context): BillingStateView => withAccount(view, context),
    // The customer's controls are its own: a plan change, a close and a
    // cancellation leave them where they were, and `SetBillingControls`
    // replaces the whole object (ADR 0038).
    BillingControlsSet: (view, event, context): BillingStateView => {
      const { billingControls: _previous, ...rest } = view;

      return withAccount(
        {
          ...rest,
          ...(event.billingControls === undefined
            ? {}
            : { billingControls: event.billingControls }),
        },
        context,
      );
    },
    // The identity is a latch on the customer: created once, and left alone
    // by every later event (ADR 0045).
    CustomerCreated: (view, event, context): BillingStateView =>
      withAccount(
        {
          ...view,
          customer: {
            ...(event.name === undefined ? {} : { name: event.name }),
            ...(event.email === undefined ? {} : { email: event.email }),
            createdAt: event.at,
          },
        },
        context,
      ),
    // An alert moves no page counter. It is a row in `alertsFired`, so an
    // operator sees the crossing and a console can say "90% used, paged at 80%".
    UsageAlertFired: (view, event, context): BillingStateView =>
      withAccount(
        {
          ...view,
          alertsFired: [
            ...(view.alertsFired ?? []),
            {
              featureId: event.feature,
              at: event.at,
              usedAfter: event.usedAfter,
              firedAt: event.firedAt,
            },
          ],
        },
        context,
      ),
    ProviderRefAttached: (view, _event, context): BillingStateView => withAccount(view, context),
  },
}) {}

/**
 * Who may read a billing page: the account itself, or an admin. The check runs
 * on the view's own Layer, so the engine applies it to every read of a key.
 */
export const BillingStateLive = BillingState.toLayer(
  Effect.succeed(
    Effect.fn("BillingState.validate")(function* ({
      key,
    }: {
      readonly key: { readonly id: string };
    }) {
      const actor = yield* Actor;

      if (!mayActOn(actor, key.id)) {
        return yield* new Forbidden({
          account: key.id,
          actor: actor.id,
          kind: actor.kind,
          scope: "account",
        });
      }
    }),
  ),
);
