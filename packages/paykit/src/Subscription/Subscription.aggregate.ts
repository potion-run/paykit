import * as Domain from "@alchemy.run/domain";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import { type Allowance, isFlagGrant, isQuantityGrant, pricingOf } from "../Allowance.ts";
import {
  controlsKey,
  normalizeBillingControls,
  scopeEntityId,
  type BillingControls,
  type CustomerDetails,
  type EntityId,
  type ScopeRef,
} from "../Customer.ts";
import { soleUnitPriceOf } from "../Pricing.ts";
import { prorate, prorateQuantity, sameProration } from "../Proration.ts";
import { INITIAL_PLAN_VERSION } from "../Tier.ts";
import {
  capacityOf,
  downgradeOf,
  effectiveMoneyCapOf,
  moneyCapacityOf,
  moneyOverflowOf,
  type Capacity,
  type JudgedFeature,
} from "./Allowance.verdict.ts";
import { AlreadyCanceled } from "./AlreadyCanceled.rejection.ts";
import { AlreadySubscribed } from "./AlreadySubscribed.rejection.ts";
import { ApplyPlanPhase } from "./ApplyPlanPhase.command.ts";
import { ArchiveEntity, EntityArchivedEvent } from "./ArchiveEntity.command.ts";
import { AttachEntity, EntityAttached } from "./AttachEntity.command.ts";
import { AttachProviderRef, ProviderRefAttached } from "./AttachProviderRef.command.ts";
import {
  CancelGroup,
  DefaultPlanNotCancelable,
  GroupCancellationScheduled,
  GroupCancellationWithdrawn,
  PlanGroupCanceled,
  PlanGroupEmpty,
  UncancelGroup,
} from "./CancelGroup.command.ts";
import { CancelImmediately, SubscriptionCanceled } from "./CancelImmediately.command.ts";
import { ChangePlans, type PlanMove } from "./ChangePlans.command.ts";
import {
  ChangeTier,
  DowngradeBelowCeiling,
  DowngradeBelowSpend,
  DowngradeBelowUsage,
  PlanChanged,
} from "./ChangeTier.command.ts";
import {
  ClosePeriod,
  CreditsExpired,
  PeriodClosed,
  PeriodNotClosed,
  UsageReset,
  canClosePeriod,
} from "./ClosePeriod.command.ts";
import { ConsumeCredits, CreditExceedsBalance, CreditsConsumed } from "./ConsumeCredits.command.ts";
import { CreateCustomer, CustomerCreated } from "./CreateCustomer.command.ts";
import { CurrencyMismatch } from "./CurrencyMismatch.rejection.ts";
import { CustomerExists } from "./CustomerExists.rejection.ts";
import { DunningRetry, DunningRetryDue } from "./DunningRetry.command.ts";
import {
  AlreadyInGrace,
  EnterGrace,
  GraceDeadlineNotLater,
  GraceEntered,
} from "./EnterGrace.command.ts";
import { EntityArchived } from "./EntityArchived.rejection.ts";
import { EntityExists } from "./EntityExists.rejection.ts";
import { EntityHasOccupancy } from "./EntityHasOccupancy.rejection.ts";
import { EntityUnknown } from "./EntityUnknown.rejection.ts";
import { Expire, SubscriptionExpired } from "./Expire.command.ts";
import { BalanceExpired, ExpireGrant } from "./ExpireGrant.command.ts";
import { ExtendTrial, TrialExtended, TrialNotActive } from "./ExtendTrial.command.ts";
import { FeatureNotConsumable } from "./FeatureNotConsumable.rejection.ts";
import { FeaturePricedInCredits } from "./FeaturePricedInCredits.rejection.ts";
import { GraceElapsed } from "./GraceElapsed.command.ts";
import {
  BalanceGranted,
  FeatureNotCounted,
  GrantBalance,
  GrantExpiryNotLater,
} from "./GrantBalance.command.ts";
import { CreditsGranted, GrantCredits } from "./GrantCredits.command.ts";
import {
  Hold,
  HoldExceeded,
  HoldExpired,
  HoldSettled,
  HoldUnknown,
  UsageReserved,
  defaultHoldExpiry,
} from "./Hold.command.ts";
import { HoldElapsed } from "./HoldElapsed.command.ts";
import { nextHoldStatus } from "./HoldPhase.ts";
import { NotInGrace } from "./NotInGrace.rejection.ts";
import { NotScheduled } from "./NotScheduled.rejection.ts";
import { NotSubscribed } from "./NotSubscribed.rejection.ts";
import { PeriodEnded } from "./PeriodEnded.command.ts";
import { PlanGroupOccupied } from "./PlanGroupOccupied.rejection.ts";
import { PlanNotInCatalog } from "./PlanNotInCatalog.rejection.ts";
import { PlanPhaseAtSameInstant } from "./PlanPhaseAtSameInstant.rejection.ts";
import { PlanPhaseNamesAddOn } from "./PlanPhaseNamesAddOn.rejection.ts";
import { PlanPhaseNotFuture } from "./PlanPhaseNotFuture.rejection.ts";
import {
  DEFAULT_PLAN_GROUP,
  mergeAllowances,
  phasesOfGroup,
  primaryPlan,
  type PlanPhase,
  type PlanRow,
  type Plans,
  planInGroup,
  withoutGroup,
  withoutGroupPhases,
  withoutPhase,
  withoutStalePhases,
  withPhase,
  withPlan,
} from "./PlanSet.ts";
import { PlanVersionStale } from "./PlanVersionStale.rejection.ts";
import { PooledItemOnEntity } from "./PooledItemOnEntity.rejection.ts";
import { ProrationMismatch } from "./ProrationMismatch.rejection.ts";
import { CreditsPurchased, PurchaseCredits } from "./PurchaseCredits.command.ts";
import {
  ApplyQuantityCredit,
  NoQuantityProrationDue,
  QuantityCreditApplied,
  QuantityProrationInvoiced,
  QuantityProrationMismatch,
  QuantityProrationNotBillable,
  RecordQuantityProrationInvoice,
} from "./QuantityProration.command.ts";
import { PaymentRecorded, RecordPayment } from "./RecordPayment.command.ts";
import { PaymentFailed, RecordPaymentFailure } from "./RecordPaymentFailure.command.ts";
import {
  NoProrationDue,
  ProrationInvoiced,
  ProrationInvoiceMismatch,
  RecordProrationInvoice,
} from "./RecordProrationInvoice.command.ts";
import { RecordTopUpFailure, TopUpFailed } from "./RecordTopUpFailure.command.ts";
import { Recover, Recovered } from "./Recover.command.ts";
import { Refund, RefundExceedsCharged, RefundRecorded } from "./Refund.command.ts";
import { ReleaseHold, UsageReleased } from "./ReleaseHold.command.ts";
import { PlanItemReset, ResetAllowance } from "./ResetAllowance.command.ts";
import { Resume, CancellationWithdrawn } from "./Resume.command.ts";
import { RetryTopUp, TopUpRetryDue } from "./RetryTopUp.command.ts";
import {
  RefundNotFound,
  RefundReversed,
  RefundReversalExceedsRefunded,
  ReverseRefund,
} from "./ReverseRefund.command.ts";
import { CancellationScheduled, ScheduleCancellation } from "./ScheduleCancellation.command.ts";
import { ScheduleTierChange, PlanChangeScheduled } from "./ScheduleTierChange.command.ts";
import {
  BillingControlsSet,
  ControlsDuplicate,
  ControlsFeatureNotPriced,
  ControlsFeatureUnknown,
  SetBillingControls,
  type ControlFeature,
} from "./SetBillingControls.command.ts";
import {
  QuantityCapExceeded,
  QuantityChanged,
  QuantityExceeded,
  QuantityInvalid,
  QuantityProrationAlreadyBilled,
  SetQuantity,
} from "./SetQuantity.command.ts";
import { SettleHold, UsageSettled } from "./SettleHold.command.ts";
import { UsageInvalid } from "./SetUsage.command.ts";
import { SetUsage, UsageSet } from "./SetUsage.command.ts";
import { SpendLimitExceeded } from "./SpendLimitExceeded.rejection.ts";
import {
  activationOf,
  carriedPrepaidOf,
  resetWindowsOf,
  startingRemaining,
  standingFrom,
  unitPriceCurrencyOf,
} from "./Standing.ts";
import { StandingEnded } from "./StandingEnded.rejection.ts";
import { StartTrial, TrialStarted } from "./StartTrial.command.ts";
import { Subscribe, SubscriptionActivated } from "./Subscribe.command.ts";
import { AccountId } from "./Subscription.id.ts";
import { withSurvivingGrants } from "./Subscription.state.ts";
import {
  addInterval,
  alertThresholdsOf,
  alertsFiredOf,
  allowsUsage,
  chargedWith,
  availableOf,
  billedOf,
  billableUnitsOf,
  canEnterGrace,
  chargeOf,
  creditRateOf,
  creditsOf,
  expiringCreditsOf,
  grantedWith,
  grantTotalOf,
  grantsAfterReturn,
  grantsAfterSpend,
  grantsForSpend,
  allowancesOf,
  creditsExpireOf,
  currencyOf,
  intervalOf,
  planIdOf,
  priceOf,
  ratesOf,
  scheduleOf,
  duePhasesOf,
  grantsOf,
  grantsReturnedFor,
  entityOf,
  entityRecordsOf,
  pooledOf,
  pooledRemainingOf,
  poolSpentOf,
  scopeStateOf,
  grantsWithout,
  holdOf,
  includedRemainingOf,
  initialSubscriptionState,
  quantityAfterTierChange,
  quantityCreditUsesOf,
  quantityCreditsOf,
  quantityOf,
  occupiedOf,
  isTerminalStatus,
  periodFrom,
  prepaidCreditsOf,
  pricedOf,
  protectedAfterSpending,
  remainingAfterRelease,
  remainingAfterSpending,
  nextResetAt,
  remainingOf,
  openHoldsOf,
  periodTiedReset,
  refundedOf,
  refundedWith,
  refundOfProviderId,
  reversedWith,
  refundableOf,
  closingHold,
  recordedCount,
  reservedCreditsOf,
  reservedOf,
  resetOf,
  resetOfFeature,
  standingOf,
  spendLimitOf,
  topUpAttemptsOf,
  topUpOf,
  statusOf,
  SubscriptionState,
  usedOf,
  type BalanceGrants,
  type EntityRecord,
  type HoldRecord,
  type SubscribedState,
  type SubscriptionStatus,
} from "./Subscription.state.ts";
import { TopUpCooldownCleared, TopUpCooldownElapsed } from "./TopUpCooldownElapsed.command.ts";
import {
  AllowanceExceeded,
  CreditExceeded,
  FeatureNotMetered,
  MoneyCapExceeded,
  SpendCapExceeded,
  StandingBlocksUsage,
  TrackUsage,
  UsageRecorded,
} from "./TrackUsage.command.ts";
import {
  BalanceTransferred,
  TransferBalance,
  TransferExceedsBalance,
  TransferOfCreditSystem,
  TransferOfPooledSource,
} from "./TransferBalance.command.ts";
import { TrialAlreadyUsed } from "./TrialAlreadyUsed.rejection.ts";
import { TrialDeadlineNotLater } from "./TrialDeadlineNotLater.rejection.ts";
import { UpdateEntity, EntityUpdated } from "./UpdateEntity.command.ts";
import { UsageAlertFired } from "./UsageAlertFired.event.ts";
import {
  NoTierChangeScheduled,
  TierChangeWithdrawn,
  WithdrawTierChange,
} from "./WithdrawTierChange.command.ts";

const emptyAllowances = (allowances: Readonly<Record<string, unknown>>): boolean =>
  Object.keys(allowances).length === 0;

/**
 * What every feature has left after one plan in a set moves. A feature the
 * moved plans grant is re-derived from the merged set; every other group's
 * counter is preserved, so a move in one group cannot reset another group's
 * balance (ADR 0039 §1–2).
 */
const remainingAfterPlanMove = (
  state: SubscribedState,
  plans: Plans,
  moved: ReadonlyArray<PlanRow>,
): Record<string, number | null> => {
  const movedFeatures = new Set(moved.flatMap((row) => Object.keys(row.allowances)));

  return Object.fromEntries(
    Object.entries(mergeAllowances(plans)).map(([feature, allowance]) => {
      if (!movedFeatures.has(feature)) {
        const kept = recordedCount(state.remaining, feature);

        return [feature, kept === undefined ? includedRemainingOf(allowance) : kept];
      }

      if (isQuantityGrant(allowance)) {
        const included = typeof allowance.included === "number" ? allowance.included : 0;
        const quantity = quantityAfterTierChange(state.quantities?.[feature] ?? included, included);

        return [feature, quantity - occupiedOf(state, feature)];
      }

      const spendable = includedRemainingOf(allowance);

      const remaining =
        spendable === null ? null : spendable - usedOf(state, feature) - reservedOf(state, feature);

      return [feature, withSurvivingGrants(state, feature, allowance, remaining)];
    }),
  );
};

/** The plan row a move writes, before its event exists. */
const rowOfMove = (move: PlanMove, state: SubscribedState): PlanRow => ({
  planId: move.tier,
  version: move.version ?? INITIAL_PLAN_VERSION,
  group: move.group ?? DEFAULT_PLAN_GROUP,
  addOn: move.addOn === true,
  allowances: move.allowances,
  credits: move.credits,
  creditsExpire: move.creditsExpire,
  ...(move.topUp === undefined ? {} : { topUp: move.topUp }),
  rates: move.rates,
  ...(move.price?.interval === undefined ? {} : { interval: move.price.interval }),
  ...((move.price?.currency ?? currencyOf(state)) === undefined
    ? {}
    : { currency: (move.price?.currency ?? currencyOf(state))! }),
  ...(move.price === undefined ? {} : { price: move.price }),
});

/**
 * The version fields an event records. The first generation is the log's
 * ordinary case and stays unwritten, like a default group, so an event for an
 * unbumped plan does not grow a field (ADR 0047).
 */
const versionField = (version: number) => (version === INITIAL_PLAN_VERSION ? {} : { version });

const versionFields = (before: number, after: number) => ({
  ...(before === INITIAL_PLAN_VERSION ? {} : { versionBefore: before }),
  ...(after === INITIAL_PLAN_VERSION ? {} : { versionAfter: after }),
});

const subscribed = (state: SubscriptionState, account: string): SubscribedState | NotSubscribed =>
  state._tag === "Subscribed" ? state : new NotSubscribed({ account });

/**
 * The refusal an entity scope earns, or `null` when the scope may be read.
 * An unknown id and an archived one are different answers: the first never
 * existed, the second is terminal (ADR 0040 §7).
 */
const entityRefusalOf = (
  state: SubscriptionState,
  entityId: EntityId | undefined,
  account: string,
): EntityUnknown | EntityArchived | null => {
  if (entityId === undefined) return null;
  const record = entityOf(state, entityId);

  if (record === undefined) return new EntityUnknown({ account, entityId });

  return record.status === "archived"
    ? new EntityArchived({ entityId, archivedAt: record.archivedAt ?? record.createdAt })
    : null;
};

/**
 * The event that returns an open hold's units (or credits) to a standing. A
 * release and a sweep record the same event, because an expired hold is a
 * cleanup and not a charge; `reason` is what tells the two apart in the log.
 */
const releaseEvent = (
  state: SubscribedState,
  hold: HoldRecord,
  reason: "released" | "expired" | "reset",
): UsageReleased => {
  // A credit-priced hold returns what it took — `cost` credits, not `amount`
  // units — so the log's remaining stays in one unit of account.
  const returns = ratesOf(state)[hold.feature] === undefined ? hold.amount : hold.cost;

  return new UsageReleased({
    holdId: hold.id,
    feature: hold.feature,
    amount: hold.amount,
    cost: hold.cost,
    remainingAfter: remainingAfterRelease(availableOf(state, hold.feature), returns),
    reason,
    ...(hold.grantsUsed === undefined ? {} : { grantsReturned: hold.grantsUsed }),
  });
};

const closePeriodEvents = (state: SubscribedState, periodEnd: DateTime.Utc) => {
  const prepaid = prepaidCreditsOf(state);

  // Every phase due at the boundary lands first, in start order: `UsageReset`
  // reads the allowances in state, so the plans have to be in the log before
  // the counters reset onto them (ADR 0039 §3). A cancellation wins its own
  // group's boundary; a whole-account cancellation wins every group and ends
  // the standing (ADR 0039 §5 and §7).
  const due = state.cancelAtPeriodEnd
    ? []
    : duePhasesOf(state, periodEnd).filter(
        (phase) => state.cancellations?.[phase.group] === undefined,
      );

  const cancellations = state.cancelAtPeriodEnd ? [] : Object.entries(state.cancellations ?? {});

  // A group's cancellation resolves to its default plan at the boundary. The
  // fallback terms were frozen on the cancellation, so the close needs no
  // catalog; a group with no default is emptied (ADR 0039 §5).
  let workingPlans = state.plans;
  const cancellationEvents: Array<PlanChanged | PlanGroupCanceled> = [];

  for (const [group, cancellation] of cancellations) {
    const current = planInGroup(workingPlans, group);

    if (current === undefined) continue;

    if (cancellation.fallback === undefined) {
      workingPlans = withoutGroup(workingPlans, group);
      cancellationEvents.push(new PlanGroupCanceled({ group, planId: current.planId }));
      continue;
    }

    const row: PlanRow = { ...cancellation.fallback, group, addOn: false };
    workingPlans = withPlan(workingPlans, row);
    const remaining = remainingAfterPlanMove(state, workingPlans, [row]);

    cancellationEvents.push(
      new PlanChanged({
        tier: row.planId,
        ...versionFields(current.version, row.version),
        ...(group === DEFAULT_PLAN_GROUP ? {} : { group }),
        allowances: row.allowances,
        remaining,
        // A fallback in the default group is the plan the next period runs on,
        // so it grants its pool the way a landing phase does. A fallback in
        // another group leaves the pool alone.
        credits: group === DEFAULT_PLAN_GROUP ? row.credits + prepaid : state.credits,
        ...(group === DEFAULT_PLAN_GROUP && prepaid > 0 ? { prepaidCredits: prepaid } : {}),
        planCredits: row.credits,
        creditsExpire: row.creditsExpire,
        ...(row.topUp === undefined ? {} : { topUp: row.topUp }),
        rates: row.rates,
        ...(row.currency === undefined ? {} : { currency: row.currency }),
        ...(row.interval === undefined ? {} : { interval: row.interval }),
        ...(row.price === undefined ? {} : { priceAfter: row.price }),
        ...(() => {
          const resetAt = {
            ...state.resetAt,
            ...resetWindowsOf(row.allowances, periodEnd, row.interval ?? intervalOf(state)),
          };

          return Object.keys(resetAt).length === 0 ? {} : { resetAt };
        })(),
      }),
    );
  }

  // The plan the next period runs on. A phase scheduled beyond this boundary is
  // not due and stays in the schedule. A default-group fallback is a landing
  // too: its cancellation event already moved the plan, but the pool and the
  // reset still have to start from it.
  const fallbackLanding = cancellations.find(
    ([group, cancellation]) => group === DEFAULT_PLAN_GROUP && cancellation.fallback !== undefined,
  )?.[1].fallback;

  const appliedLanding =
    state.lastPhaseAppliedAt !== undefined &&
    DateTime.toEpochMillis(state.lastPhaseAppliedAt) === DateTime.toEpochMillis(periodEnd)
      ? primaryPlan(workingPlans)
      : undefined;

  const landing = due[due.length - 1] ?? fallbackLanding ?? appliedLanding;
  const nextPeriodStart = periodEnd;

  // The boundary is a new period, so it grants the pool the way an activation
  // does: the landing plan's credits plus whatever one-off pack the account
  // still holds. Replacing the pool with the grant alone would spend a pack the
  // customer paid for, and dropping `prepaidCredits` would stop protecting it.
  const credits = landing === undefined ? state.credits : landing.credits + prepaid;

  // A phase keeps the quantity a non-consumable feature holds, so its new
  // remaining is the new cap less that quantity — not the new grant.
  const remainingOfPhase = (phase: PlanPhase | PlanRow) =>
    Object.fromEntries(
      Object.entries(startingRemaining(phase.allowances, state.quantities, state.occupied)).map(
        ([feature, remaining]) => {
          const allowance = phase.allowances[feature];

          return [
            feature,
            allowance === undefined
              ? remaining
              : withSurvivingGrants(
                  state,
                  feature,
                  allowance,
                  remaining,
                  isQuantityGrant(allowance),
                ),
          ];
        },
      ),
    );

  const moved = due.map(
    (phase) =>
      new PlanChanged({
        tier: phase.planId,
        ...versionFields(
          planInGroup(state.plans, phase.group)?.version ?? phase.version,
          phase.version,
        ),
        ...(phase.group === DEFAULT_PLAN_GROUP ? {} : { group: phase.group }),
        ...(phase.addOn ? { addOn: true } : {}),
        allowances: phase.allowances,
        remaining: remainingOfPhase(phase),
        credits,
        ...(prepaid === 0 ? {} : { prepaidCredits: prepaid }),
        creditsExpire: phase.creditsExpire,
        planCredits: phase.credits,
        ...(phase.topUp === undefined ? {} : { topUp: phase.topUp }),
        rates: phase.rates,
        ...(phase.currency === undefined ? {} : { currency: phase.currency }),
        ...(phase.interval === undefined ? {} : { interval: phase.interval }),
        ...(phase.price === undefined ? {} : { priceAfter: phase.price }),
        ...(() => {
          const resetAt = {
            ...state.resetAt,
            ...resetWindowsOf(
              phase.allowances,
              nextPeriodStart,
              phase.interval ?? primaryPlan(workingPlans)?.interval ?? "month",
            ),
          };

          return Object.keys(resetAt).length === 0 ? {} : { resetAt };
        })(),
      }),
  );

  const allowances = landing?.allowances ?? mergeAllowances(workingPlans);

  const nextPeriodEnd = addInterval(
    nextPeriodStart,
    primaryPlan(workingPlans)?.interval ?? "month",
  );

  const stillOpen = Object.values(workingPlans).some((row) => !row.addOn);

  const statusAfter: SubscriptionStatus =
    state.cancelAtPeriodEnd || !stillOpen
      ? "canceled"
      : state.status === "trialing"
        ? "active"
        : state.status;

  // One reset per allowance, so `remaining` and `carried` cannot disagree about
  // what the closing period left behind.
  const resets = [
    ...Object.entries(allowances).map(([feature, allowance]) => {
      const reset =
        landing === undefined
          ? resetOf(state, feature, allowance)
          : {
              remaining: remainingOfPhase(landing)[feature] ?? null,
              carried: 0,
              kept: isQuantityGrant(allowance),
            };

      return [
        feature,
        {
          ...reset,
          // A grant is not reset by the plan's boundary. A scheduled change's
          // `pendingRemaining` already carries the surviving grants; a close
          // without one adds them here. A kept counter already includes them,
          // because `resetOf` read it from the standing.
          remaining:
            landing === undefined
              ? withSurvivingGrants(state, feature, allowance, reset.remaining, reset.kept)
              : reset.remaining,
        },
      ] as const;
    }),
    // A grant-only feature is not in the plan's allowances, but its usage still
    // restarts with the period. The grant source itself is untouched.
    ...(() => {
      const seen = new Set<string>();

      return Object.values(state.grants ?? {}).flatMap((grant) => {
        const feature = grant.feature;

        if (seen.has(feature) || allowances[feature] !== undefined) return [];
        seen.add(feature);

        return [
          [feature, { remaining: grantTotalOf(state, feature), carried: 0, kept: false }] as const,
        ];
      });
    })(),
  ];

  // A `resets: "never"` feature keeps its usage, holds and remainder, so the
  // reset does not touch it.
  const kept = Object.fromEntries(
    resets.flatMap(([feature, reset]) => (reset.kept ? [[feature, true]] : [])),
  );

  // Expiry is a property of the grant that is ending. With no scheduled change,
  // that is the plan's own credits for the period just closed: a one-off pack
  // bought from a period pool is never expired, and a `"never"` pool has
  // nothing to return. With a scheduled change the old grant is replaced by the
  // new tier's grant at the boundary, so this close expires nothing of its own:
  // the new grant's `creditsExpire` rule applies at the *next* close.
  const effective = { ...state, plans: workingPlans };
  const expiring = landing === undefined ? expiringCreditsOf(effective) : 0;
  // A boundary clears the holds of every feature that does not keep its
  // counters. Record the return per hold, so the timeline says what left the
  // allowance instead of only `UsageReset` dropping the entities.
  const resetRunning = new Map<string, number | null>();
  const resetReleases: Array<UsageReleased> = [];

  for (const hold of Object.values(state.holds)) {
    if (hold.status !== "open" || kept[hold.feature] === true) continue;
    const returns = ratesOf(state)[hold.feature] === undefined ? hold.amount : hold.cost;

    const current = resetRunning.has(hold.feature)
      ? resetRunning.get(hold.feature)!
      : availableOf(state, hold.feature);

    const remainingAfter = remainingAfterRelease(current, returns);
    resetRunning.set(hold.feature, remainingAfter);
    resetReleases.push(
      new UsageReleased({
        holdId: hold.id,
        feature: hold.feature,
        amount: hold.amount,
        cost: hold.cost,
        remainingAfter,
        reason: "reset",
        ...(hold.grantsUsed === undefined ? {} : { grantsReturned: hold.grantsUsed }),
      }),
    );
  }

  // Every attached entity's own period closes with the customer's: its plan
  // sources reset, its lifetime grants stay, and an archived scope is skipped
  // (ADR 0040 §3). A `PlanItemReset` per feature keeps the entity's reset a
  // fold of the log, exactly as the customer's `UsageReset` does.
  const entityResets = entityRecordsOf(state).flatMap((record) => {
    if (record.status !== "attached" || Object.keys(record.plans).length === 0) return [];
    const scoped = scopeStateOf(state, record.id);

    return Object.entries(allowancesOf(scoped)).flatMap(([feature, allowance]) => {
      const reset = resetOf(scoped, feature, allowance);

      // A window the period does not own keeps its counters; its own boundary
      // resets it through `ResetAllowance`.
      if (reset.kept) return [];

      return [
        new PlanItemReset({
          entity: record.id,
          feature,
          remaining: withSurvivingGrants(scoped, feature, allowance, reset.remaining),
          carried: reset.carried,
          resetAt: periodTiedReset(allowance, intervalOf(scoped))
            ? nextPeriodEnd
            : nextResetAt(nextPeriodStart, allowance),
        }),
      ];
    });
  });

  return [
    ...cancellationEvents,
    ...moved,
    ...entityResets,
    ...resetReleases,
    new PeriodClosed({
      periodStart: state.period.start,
      periodEnd: state.period.end,
      nextPeriodStart,
      nextPeriodEnd,
      statusAfter,
      standingAfter: standingOf(statusAfter),
      cancelAtPeriodEndAfter: state.cancelAtPeriodEnd,
      ...(landing === undefined ? {} : { credits }),
      ...(landing === undefined || prepaid === 0 ? {} : { prepaidCredits: prepaid }),
    }),
    new UsageReset({
      remaining: Object.fromEntries(resets.map(([feature, reset]) => [feature, reset.remaining])),
      carried: Object.fromEntries(resets.map(([feature, reset]) => [feature, reset.carried])),
      ...(Object.keys(kept).length === 0 ? {} : { kept }),
    }),
    // Expiry is a property of the grant: a "never" pool survives the boundary,
    // a one-off pack bought from a period pool is never expired, and a scheduled
    // change's new grant is for the period that starts here.
    ...(landing === undefined && creditsExpireOf(effective) === "period"
      ? [
          new CreditsExpired({
            amount: expiring,
            balanceAfter: state.credits - expiring,
          }),
        ]
      : []),
  ];
};

/** The per-feature facts a judgement reads, from the standing itself. */
const judgedOf = (
  state: SubscribedState,
  feature: string,
  over: {
    readonly remaining?: number | null;
    readonly carried?: number;
    readonly reserved?: number;
    /** The allowance to judge with, when the source is not the scope's own. */
    readonly allowance?: Allowance;
    /** The count this source has already spent this window. */
    readonly used?: number;
    /** Money already billed, when the counter belongs to the customer. */
    readonly billed?: number;
  } = {},
): JudgedFeature => {
  const allowance = over.allowance ?? allowancesOf(state)[feature];
  const rates = ratesOf(state)[feature];
  const included = allowance?.included ?? null;
  const remaining = over.remaining === undefined ? availableOf(state, feature) : over.remaining;
  const used = over.used ?? usedOf(state, feature);

  // A credit-priced feature shares one pool: its `reserved` is the credits
  // every open hold kept out, not the units held on this feature. An entity
  // scope owns no holds — they belong to the customer — so it reserves none of
  // its own cap; a pooled draw is already lowered on the pool itself.
  const reserved =
    over.reserved ?? (rates === undefined ? reservedOf(state, feature) : reservedCreditsOf(state));

  const spendLimit = spendLimitOf(state, feature);

  // The write path knows `included`, a read model knows `carried`; the ceiling
  // is written from `remaining`, so the rollover part is derived here.
  const carried =
    over.carried ??
    (typeof included === "number" && remaining !== null
      ? Math.max(0, remaining + used + reserved - included)
      : 0);

  return {
    overage: allowance?.overage ?? "block",
    included,
    ...(allowance?.cap === undefined ? {} : { cap: allowance.cap }),
    carried,
    ...(allowance?.moneyCap === undefined ? {} : { moneyCap: allowance.moneyCap }),
    ...(pricingOf(allowance ?? {}) === null ? {} : { pricing: pricingOf(allowance ?? {})! }),
    ...(spendLimit === null ? {} : { spendLimit }),
    billed: over.billed ?? billedOf(state, feature),
    used,
    reserved,
    remaining,
    ...(rates === undefined ? {} : { creditRates: rates }),
  };
};

/**
 * The money evidence a `MoneyCapExceeded` carries. The verdict judged the total;
 * this is the split the rejection states — what the event bills, and what the
 * open holds promise — so a caller reads the same numbers `Hold` and `Track`
 * always reported.
 */
const moneyCapRefusalOf = (
  verdict: Extract<Capacity, { readonly _tag: "Money" }>,
  state: SubscribedState,
  feature: string,
  amount: number,
): MoneyCapExceeded => {
  const allowance = allowancesOf(state)[feature];
  const used = usedOf(state, feature);
  const reserved = reservedOf(state, feature);

  const reservedCharge = chargeOf(
    pricingOf(allowance ?? {}),
    allowance?.included ?? null,
    used,
    reserved,
  );

  return new MoneyCapExceeded({
    feature,
    cap: verdict.cap,
    billed: verdict.billed,
    ...(reservedCharge === 0 ? {} : { reserved: reservedCharge }),
    charge: chargeOf(
      pricingOf(allowance ?? {}),
      allowance?.included ?? null,
      used + reserved,
      amount,
    ),
  });
};

/**
 * The alerts a usage fact reaches. One per configured threshold the period has
 * now passed and has not latched, delivered with the fact that crossed it: an
 * alert alone would have no usage event to attach to, and a redelivery would
 * fire it twice (ADR 0038).
 */
const alertsFor = (
  state: SubscribedState,
  feature: string,
  usedAfter: number,
  firedAt: DateTime.Utc,
): ReadonlyArray<UsageAlertFired> => {
  const fired = alertsFiredOf(state, feature);

  return alertThresholdsOf(state, feature)
    .filter((at) => usedAfter >= at && !fired.includes(at))
    .map((at) => new UsageAlertFired({ feature, at, usedAfter, firedAt }));
};

/**
 * The refusal a `SetBillingControls` payload means, or `null` when it is valid.
 * The catalog facts ride the command, so a control survives a plan that does
 * not grant its feature; `decide` never reads the catalog (ADR 0038).
 */
const controlsRefusalOf = (command: {
  readonly billingControls?: BillingControls;
  readonly features: Readonly<Record<string, ControlFeature>>;
}): ControlsFeatureUnknown | ControlsFeatureNotPriced | ControlsDuplicate | null => {
  const controls = normalizeBillingControls(command.billingControls);

  if (controls === undefined) return null;

  const seenLimits = new Set<string>();

  for (const limit of controls.spendLimits ?? []) {
    if (seenLimits.has(limit.featureId)) {
      return new ControlsDuplicate({ list: "spendLimits", featureId: limit.featureId });
    }

    seenLimits.add(limit.featureId);

    const fact = command.features[limit.featureId];

    if (fact === undefined) return new ControlsFeatureUnknown({ featureId: limit.featureId });

    if (!fact.priced) return new ControlsFeatureNotPriced({ featureId: limit.featureId });
  }

  const seenAlerts = new Set<string>();

  for (const alert of controls.usageAlerts ?? []) {
    const key = `${alert.featureId}@${alert.at}`;

    if (seenAlerts.has(key)) {
      return new ControlsDuplicate({
        list: "usageAlerts",
        featureId: alert.featureId,
        at: alert.at,
      });
    }

    seenAlerts.add(key);

    if (command.features[alert.featureId] === undefined) {
      return new ControlsFeatureUnknown({ featureId: alert.featureId });
    }
  }

  return null;
};

/** The money evidence a capacity `Limit` verdict carries, in the command's split. */
const spendLimitRefusalOf = (
  verdict: Extract<Capacity, { readonly _tag: "Limit" }>,
  state: SubscribedState,
  feature: string,
  amount: number,
): SpendLimitExceeded => {
  const allowance = allowancesOf(state)[feature];
  const used = usedOf(state, feature);
  const reserved = reservedOf(state, feature);

  const reservedCharge = chargeOf(
    pricingOf(allowance ?? {}),
    allowance?.included ?? null,
    used,
    reserved,
  );

  return new SpendLimitExceeded({
    feature,
    limit: verdict.limit,
    billed: verdict.billed,
    ...(reservedCharge === 0 ? {} : { reserved: reservedCharge }),
    charge: chargeOf(
      pricingOf(allowance ?? {}),
      allowance?.included ?? null,
      used + reserved,
      amount,
    ),
  });
};

/** Every refusal a capacity verdict means for `TrackUsage`. */
type UsageRefusal =
  | AllowanceExceeded
  | StandingBlocksUsage
  | SpendCapExceeded
  | MoneyCapExceeded
  | SpendLimitExceeded
  | CreditExceeded;

/** The rejection a capacity verdict means for `TrackUsage`, or `null` when it allowed. */
const usageRefusalOf = (
  verdict: Capacity,
  state: SubscribedState,
  feature: string,
  amount: number,
): UsageRefusal | null => {
  switch (verdict._tag) {
    case "Allowed":
      return null;
    case "Standing":
      return new StandingBlocksUsage({ standing: verdict.standing, status: state.status });
    case "Remaining": {
      const included = allowancesOf(state)[feature]?.included;

      return new AllowanceExceeded({
        feature,
        included: typeof included === "number" ? included : 0,
        used: usedOf(state, feature),
        requested: verdict.requested,
        remaining: verdict.remaining,
      });
    }

    case "Ceiling":
      return new SpendCapExceeded({
        feature,
        cap: verdict.cap,
        used: usedOf(state, feature),
        reserved: reservedOf(state, feature),
        requested: verdict.requested,
      });
    case "Money":
      return moneyCapRefusalOf(verdict, state, feature, amount);
    case "Limit":
      return spendLimitRefusalOf(verdict, state, feature, amount);
    case "Credits": {
      const reserved = reservedCreditsOf(state);

      return new CreditExceeded({
        feature,
        cost: verdict.cost,
        balance: state.credits,
        ...(reserved === 0 ? {} : { reserved }),
      });
    }
  }
};

/** Every refusal a capacity verdict means for `Hold`. */
type HoldRefusal =
  | HoldExceeded
  | StandingBlocksUsage
  | SpendCapExceeded
  | MoneyCapExceeded
  | SpendLimitExceeded;

/** The rejection a capacity verdict means for `Hold`, or `null` when it allowed. */
const holdRefusalOf = (
  verdict: Capacity,
  state: SubscribedState,
  feature: string,
  amount: number,
): HoldRefusal | null => {
  switch (verdict._tag) {
    case "Allowed":
      return null;
    case "Standing":
      return new StandingBlocksUsage({ standing: verdict.standing, status: state.status });
    case "Remaining":
      return new HoldExceeded({
        feature,
        requested: verdict.requested,
        held: 0,
        remaining: verdict.remaining,
      });
    case "Credits":
      return new HoldExceeded({
        feature,
        requested: verdict.cost,
        held: 0,
        remaining: verdict.available,
      });
    case "Ceiling":
      return new SpendCapExceeded({
        feature,
        cap: verdict.cap,
        used: usedOf(state, feature),
        reserved: reservedOf(state, feature),
        requested: verdict.requested,
      });
    case "Money":
      return moneyCapRefusalOf(verdict, state, feature, amount);
    case "Limit":
      return spendLimitRefusalOf(verdict, state, feature, amount);
  }
};

/**
 * One account's standing: subscription state and usage counters in one
 * aggregate, so a `TrackUsage` that would exceed a blocking allowance is
 * refused in the same transaction that would have recorded it.
 */
/**
 * Apply a scoped event's outcome to the entity a command named. An entity the
 * log never wrote (or one that has since been archived) is left alone rather
 * than invented: its record is the only place its scope state lives.
 */
const withScope = (
  state: SubscribedState,
  entityId: EntityId | undefined,
  update: (record: EntityRecord) => EntityRecord,
): SubscribedState => {
  if (entityId === undefined) return state;
  const record = state.entities?.[entityId];

  if (record === undefined) return state;

  return { ...state, entities: { ...state.entities, [entityId]: update(record) } };
};

/**
 * Whether a create would record exactly the identity the account already holds.
 * Compared field by field on purpose: an absent name and the empty string are
 * different payloads, so the comparison is exact rather than normalized.
 */
const sameCustomerDetails = (
  existing: Pick<CustomerDetails, "name" | "email">,
  command: { readonly name?: string; readonly email?: string },
): boolean =>
  (existing.name ?? null) === (command.name ?? null) &&
  (existing.email ?? null) === (command.email ?? null);

export class Subscription extends Domain.Aggregate("Subscription", {
  id: AccountId,
  state: SubscriptionState,
  initial: initialSubscriptionState,
  // The account is the command's key: every command carries the instance it addresses, and the
  // binding still refuses a command that names an account it was not bound to.
  keyOf: (command) => command.account,
  commands: [
    StartTrial,
    Subscribe,
    ChangeTier,
    ChangePlans,
    ApplyPlanPhase,
    TrackUsage,
    RecordPayment,
    RecordPaymentFailure,
    EnterGrace,
    Recover,
    Hold,
    SettleHold,
    ReleaseHold,
    HoldElapsed,
    RecordProrationInvoice,
    GrantBalance,
    ExpireGrant,
    GrantCredits,
    PurchaseCredits,
    Refund,
    ReverseRefund,
    RecordTopUpFailure,
    RetryTopUp,
    TopUpCooldownElapsed,
    ConsumeCredits,
    CancelImmediately,
    CancelGroup,
    UncancelGroup,
    ScheduleCancellation,
    ScheduleTierChange,
    WithdrawTierChange,
    Resume,
    ClosePeriod,
    Expire,
    ExtendTrial,
    AttachProviderRef,
    PeriodEnded,
    GraceElapsed,
    DunningRetry,
    ResetAllowance,
    SetQuantity,
    ApplyQuantityCredit,
    SetUsage,
    SetBillingControls,
    CreateCustomer,
    RecordQuantityProrationInvoice,
    AttachEntity,
    UpdateEntity,
    ArchiveEntity,
    TransferBalance,
  ],
  decide: {
    StartTrial: (state, command, { id, now }) => {
      if (state._tag === "Subscribed" && state.trialUsed) {
        return new TrialAlreadyUsed({ account: id });
      }

      if (emptyAllowances(command.allowances)) {
        return new PlanNotInCatalog({ tier: command.tier });
      }

      const currentCurrency = state._tag === "Subscribed" ? currencyOf(state) : undefined;
      const currency = command.price?.currency ?? unitPriceCurrencyOf(command.allowances);

      if (currentCurrency !== undefined && currency !== undefined && currentCurrency !== currency) {
        return new CurrencyMismatch({ expected: currentCurrency, actual: currency });
      }

      // The deadline is the end of the first period, so it has to be ahead of
      // the start. A trial that ends before it begins opens a period the engine
      // would close on its next tick, and every `resetsAt` after it inherits the
      // mistake.
      if (DateTime.toEpochMillis(command.trialEndsAt) <= DateTime.toEpochMillis(now)) {
        return new TrialDeadlineNotLater({ current: now, requested: command.trialEndsAt });
      }

      // A pack the account already bought survives a new activation; the
      // plan's own grant is the only part that starts fresh.
      const prepaid = prepaidCreditsOf(state);

      return [
        new TrialStarted({
          ...activationOf({
            tier: command.tier,
            version: command.version ?? INITIAL_PLAN_VERSION,
            allowances: command.allowances,
            credits: command.credits + prepaid,
            prepaidCredits: prepaid,
            creditsExpire: command.creditsExpire,
            ...(command.topUp === undefined ? {} : { topUp: command.topUp }),
            rates: command.rates,
            ...(command.price === undefined ? {} : { price: command.price }),
            period: {
              start: now,
              end: command.trialEndsAt,
              anchorTz: command.anchorTz ?? "UTC",
            },
            interval: command.price?.interval ?? "month",
            previousCurrency: currentCurrency,
            statusAfter: "trialing",
          }),
          trialEndsAt: command.trialEndsAt,
        }),
      ];
    },
    Subscribe: (state, command, { id, now }) => {
      if (emptyAllowances(command.allowances)) {
        return new PlanNotInCatalog({ tier: command.tier });
      }

      // A second activation on an open standing would reset the period, the
      // counters and the holds. Only a terminal standing may be replaced by a
      // fresh purchase; an active change is `ChangeTier`, and a trial is
      // `StartTrial`.
      if (state._tag === "Subscribed" && !isTerminalStatus(state.status)) {
        return new AlreadySubscribed({ account: id, status: state.status });
      }

      const currentCurrency = state._tag === "Subscribed" ? currencyOf(state) : undefined;
      const priceCurrency = command.price?.currency ?? unitPriceCurrencyOf(command.allowances);

      if (
        currentCurrency !== undefined &&
        priceCurrency !== undefined &&
        currentCurrency !== priceCurrency
      ) {
        return new CurrencyMismatch({ expected: currentCurrency, actual: priceCurrency });
      }

      const interval =
        command.price?.interval ?? (state._tag === "Subscribed" ? intervalOf(state) : "month");

      const period = periodFrom(now, interval, command.anchorTz ?? "UTC");
      // A pack the account already bought survives a new activation; the
      // plan's own grant is the only part that starts fresh.
      const prepaid = prepaidCreditsOf(state);

      return [
        new SubscriptionActivated({
          ...activationOf({
            tier: command.tier,
            version: command.version ?? INITIAL_PLAN_VERSION,
            group: command.group,
            addOn: command.addOn,
            allowances: command.allowances,
            credits: command.credits + prepaid,
            prepaidCredits: prepaid,
            creditsExpire: command.creditsExpire,
            ...(command.topUp === undefined ? {} : { topUp: command.topUp }),
            rates: command.rates,
            ...(command.price === undefined ? {} : { price: command.price }),
            ...(command.chargeId === undefined ? {} : { chargeId: command.chargeId }),
            period,
            interval,
            previousCurrency: currentCurrency,
            statusAfter: "active",
          }),
          interval,
        }),
      ];
    },
    ChangeTier: (state, command, { id, now }) => {
      if (emptyAllowances(command.allowances)) {
        return new PlanNotInCatalog({ tier: command.tier });
      }

      const current = subscribed(state, id);

      if (Schema.is(NotSubscribed)(current)) return current;

      // A terminal standing has no open period to move through. The tier is
      // replaced by a new activation, not by a change that leaves it expired.
      if (isTerminalStatus(current.status)) {
        return new StandingEnded({ account: id, status: current.status });
      }

      // A move names either the customer's scope or one of its entities. An
      // entity holds its own plan set and its own sources; the customer's
      // aggregate decides and commits both (ADR 0040 §2–3).
      const scopeRefusal = entityRefusalOf(current, command.entity, id);

      if (scopeRefusal !== null) return scopeRefusal;

      const scoped = scopeStateOf(current, command.entity);
      const requestedVersion = command.version ?? INITIAL_PLAN_VERSION;
      const heldVersion = scoped.plans?.[command.tier]?.version;

      // A deploy that is older than the state it serves must not write the
      // older generation over the newer one (ADR 0047 §5).
      if (heldVersion !== undefined && heldVersion > requestedVersion) {
        return new PlanVersionStale({
          tier: command.tier,
          current: heldVersion,
          requested: requestedVersion,
        });
      }

      for (const [feature, allowance] of Object.entries(command.allowances)) {
        // A pooled grant belongs to the customer: attaching one on an entity
        // would be a second pool (ADR 0040 §3).
        if (command.entity !== undefined && allowance.pooled === true) {
          return new PooledItemOnEntity({
            entityId: command.entity,
            planId: command.tier,
            feature,
          });
        }

        // Only a blocking allowance can be oversubscribed: below its count,
        // every later request is refused and the read model reports a negative
        // `remaining` for a feature that stops at zero. A billed or allowed
        // allowance is in the ordinary state when `used > included` — that is
        // what overage means — so the change is allowed, and it is how a
        // mid-period price change reaches the standing. Open holds are owed
        // too: moving below them oversubscribes the allowance just the same.
        //
        // The two ceilings are kept across a change as well, and a ceiling
        // already passed is a standing no command can leave: every later
        // `TrackUsage` and `Hold` refuses until the period resets the counters.
        // Money and units are refused separately because the evidence a console
        // shows is a different sentence in each.
        const refusal = downgradeOf(allowance, {
          used: usedOf(scoped, feature),
          // Holds and money are the customer's: an entity has no hold stream
          // and no billed counter of its own in this slice.
          reserved: command.entity === undefined ? reservedOf(current, feature) : 0,
          billed: command.entity === undefined ? billedOf(current, feature) : 0,
        });

        switch (refusal._tag) {
          case "Allowed":
            break;
          case "Usage":
            return new DowngradeBelowUsage({
              feature,
              included: refusal.included,
              used: refusal.used,
              ...(refusal.reserved === undefined ? {} : { reserved: refusal.reserved }),
            });
          case "Spend":
            return new DowngradeBelowSpend({
              feature,
              moneyCap: refusal.moneyCap,
              billed: refusal.billed,
            });
          case "Ceiling":
            return new DowngradeBelowCeiling({
              feature,
              ceiling: refusal.ceiling,
              used: refusal.used,
              ...(refusal.reserved === undefined ? {} : { reserved: refusal.reserved }),
            });
        }
      }

      const priceCurrency = command.price?.currency ?? unitPriceCurrencyOf(command.allowances);

      const currentCurrency = currencyOf(scoped);

      if (
        currentCurrency !== undefined &&
        priceCurrency !== undefined &&
        currentCurrency !== priceCurrency
      ) {
        return new CurrencyMismatch({ expected: currentCurrency, actual: priceCurrency });
      }

      // The proration is money the event will carry, so it is judged here, in
      // the pure decision, against the prices and the period the model holds.
      // A caller that sends a number the model did not compute is refused
      // rather than trusted: an unverifiable charge is worse than no charge.
      const expected = prorate({
        from: priceOf(scoped),
        to: command.price,
        period: { start: current.period.start, end: current.period.end },
        at: now,
      });

      if (sameProration(expected, command.proration ?? null) === false) {
        return new ProrationMismatch({
          expected,
          actual: command.proration ?? null,
        });
      }

      const row = rowOfMove(command, scoped);
      const plans = withPlan(scoped.plans, row);

      return [
        new PlanChanged({
          tier: command.tier,
          ...versionFields(
            planInGroup(scoped.plans, command.group ?? DEFAULT_PLAN_GROUP)?.version ??
              command.version ??
              INITIAL_PLAN_VERSION,
            command.version ?? INITIAL_PLAN_VERSION,
          ),
          ...(command.group === undefined || command.group === DEFAULT_PLAN_GROUP
            ? {}
            : { group: command.group }),
          ...(command.addOn === true ? { addOn: true } : {}),
          allowances: command.allowances,
          // A move re-derives the feature from the whole plan set, not from the
          // one row it writes: an add-on stacks its grant beside the plans
          // already there, and a feature two plans grant is still one balance
          // (ADR 0039 §2).
          remaining: remainingAfterPlanMove(scoped, plans, [row]),
          ...(command.entity === undefined ? {} : { entity: command.entity }),
          ...((priceCurrency ?? currentCurrency) === undefined
            ? {}
            : { currency: (priceCurrency ?? currentCurrency)! }),
          ...(command.price?.interval === undefined ? {} : { interval: command.price.interval }),
          // A tier change does not re-grant: the pool the account already holds
          // is what the event records, while the expiry rule and the rate cards
          // move to the new tier's. The one-off part stays protected.
          credits: current.credits,
          ...carriedPrepaidOf(current, current.credits),
          // The plan's own pool grant, carried only when it is not already
          // implied by the event's pool (see `PlanChanged`'s fallback).
          ...(command.credits ===
          current.credits - (carriedPrepaidOf(current, current.credits).prepaidCredits ?? 0)
            ? {}
            : { planCredits: command.credits }),
          // An explicit move supersedes the phases its group still had waiting
          // (ADR 0039 §6). Nothing waiting means nothing to say.
          ...(command.entity !== undefined || scheduleOf(current).length === 0
            ? {}
            : { supersedesSchedule: true }),
          creditsExpire: command.creditsExpire,
          ...(command.topUp === undefined ? {} : { topUp: command.topUp }),
          rates: command.rates,
          ...(priceOf(scoped) === undefined ? {} : { priceBefore: priceOf(scoped) }),
          ...(command.price === undefined ? {} : { priceAfter: command.price }),
          ...(command.proration === undefined ? {} : { proration: command.proration }),
          ...(() => {
            const resetAt = resetWindowsOf(
              command.allowances,
              now,
              command.price?.interval ?? intervalOf(scoped),
            );

            return Object.keys(resetAt).length === 0 ? {} : { resetAt };
          })(),
        }),
      ];
    },
    ChangePlans: (state, command, { id, now }) => {
      if (
        command.moves.length === 0 &&
        (command.cancels ?? []).length === 0 &&
        (command.uncancels ?? []).length === 0
      ) {
        return [];
      }

      const current = subscribed(state, id);

      if (Schema.is(NotSubscribed)(current)) return current;

      if (isTerminalStatus(current.status)) {
        return new StandingEnded({ account: id, status: current.status });
      }

      const currentCurrency = currencyOf(current);
      const seenGroups = new Map<string, string>();

      const seenInstants = new Map<number, string>();

      const staged: Array<{
        readonly move: PlanMove;
        readonly row: PlanRow;
        readonly at: DateTime.Utc | undefined;
      }> = [];

      // The whole list is judged against the standing before the operation:
      // one refusal refuses every move (ADR 0039 §8).
      for (const move of command.moves) {
        if (emptyAllowances(move.allowances)) {
          return new PlanNotInCatalog({ tier: move.tier });
        }

        const requestedVersion = move.version ?? INITIAL_PLAN_VERSION;
        const heldVersion = current.plans?.[move.tier]?.version;

        if (heldVersion !== undefined && heldVersion > requestedVersion) {
          return new PlanVersionStale({
            tier: move.tier,
            current: heldVersion,
            requested: requestedVersion,
          });
        }

        const priceCurrency = move.price?.currency ?? unitPriceCurrencyOf(move.allowances);

        if (
          currentCurrency !== undefined &&
          priceCurrency !== undefined &&
          currentCurrency !== priceCurrency
        ) {
          return new CurrencyMismatch({ expected: currentCurrency, actual: priceCurrency });
        }

        if (move.at !== undefined) {
          if (move.addOn === true) return new PlanPhaseNamesAddOn({ tier: move.tier });

          const atMs = DateTime.toEpochMillis(move.at);

          if (
            atMs <= DateTime.toEpochMillis(now) &&
            atMs < DateTime.toEpochMillis(current.period.end)
          ) {
            return new PlanPhaseNotFuture({ tier: move.tier, at: move.at, now });
          }

          const occupying = seenInstants.get(atMs);

          if (occupying !== undefined) {
            return new PlanPhaseAtSameInstant({ tier: move.tier, occupying, at: move.at });
          }

          seenInstants.set(atMs, move.tier);
        } else if (move.addOn !== true) {
          const group = move.group ?? DEFAULT_PLAN_GROUP;
          const occupying = seenGroups.get(group);

          if (occupying !== undefined) {
            return new PlanGroupOccupied({ group, tier: move.tier, occupying });
          }

          seenGroups.set(group, move.tier);

          for (const [feature, allowance] of Object.entries(move.allowances)) {
            const refusal = downgradeOf(allowance, {
              used: usedOf(current, feature),
              reserved: reservedOf(current, feature),
              billed: billedOf(current, feature),
            });

            switch (refusal._tag) {
              case "Allowed":
                break;
              case "Usage":
                return new DowngradeBelowUsage({
                  feature,
                  included: refusal.included,
                  used: refusal.used,
                  ...(refusal.reserved === undefined ? {} : { reserved: refusal.reserved }),
                });
              case "Spend":
                return new DowngradeBelowSpend({
                  feature,
                  moneyCap: refusal.moneyCap,
                  billed: refusal.billed,
                });
              case "Ceiling":
                return new DowngradeBelowCeiling({
                  feature,
                  ceiling: refusal.ceiling,
                  used: refusal.used,
                  ...(refusal.reserved === undefined ? {} : { reserved: refusal.reserved }),
                });
            }
          }
        }

        staged.push({ move, row: rowOfMove(move, current), at: move.at });
      }

      const cancellations = command.cancels ?? [];
      const uncancels = command.uncancels ?? [];
      const seenCancels = new Set<string>();

      for (const cancellation of cancellations) {
        const group = cancellation.group;
        const currentPlan = planInGroup(current.plans, group);

        if (currentPlan === undefined) return new PlanGroupEmpty({ group });

        if (current.cancellations?.[group] !== undefined || seenCancels.has(group)) {
          return new AlreadyCanceled();
        }

        if (cancellation.fallback?.planId === currentPlan.planId) {
          return new DefaultPlanNotCancelable({ group, planId: currentPlan.planId });
        }

        seenCancels.add(group);
      }

      // An uncancel in the same operation as a new cancellation is a request
      // that contradicts itself: the list is judged against the standing
      // before the operation, so there is nothing to take back yet.
      for (const group of uncancels) {
        if (seenCancels.has(group) || current.cancellations?.[group] === undefined) {
          return new NotScheduled();
        }
      }

      let working = current;
      let workingPlans = current.plans;
      const prepaid = prepaidCreditsOf(current);

      // Every move is recorded in the operation's order, and an immediate move
      // folds its row into the working set so the next move sees the group it
      // changed. No move re-grants the pool: a multi move is a plan-set move,
      // not a new purchase.
      const moveEvents = staged.map(({ move, row, at }) => {
        if (at !== undefined) {
          return new PlanChangeScheduled({
            tier: move.tier,
            ...versionField(move.version ?? INITIAL_PLAN_VERSION),
            ...(row.group === DEFAULT_PLAN_GROUP ? {} : { group: row.group }),
            allowances: move.allowances,
            ...(move.price === undefined ? {} : { price: move.price }),
            credits: move.credits,
            creditsExpire: move.creditsExpire,
            ...(move.topUp === undefined ? {} : { topUp: move.topUp }),
            rates: move.rates,
            ...(row.currency === undefined ? {} : { currency: row.currency }),
            ...(row.interval === undefined ? {} : { interval: row.interval }),
            at,
          });
        }

        const plans = withPlan(workingPlans, row);
        const remaining = remainingAfterPlanMove(working, plans, [row]);
        workingPlans = plans;
        working = { ...working, plans, remaining };

        return new PlanChanged({
          tier: move.tier,
          ...versionFields(
            planInGroup(current.plans, row.group)?.version ?? move.version ?? INITIAL_PLAN_VERSION,
            move.version ?? INITIAL_PLAN_VERSION,
          ),
          ...(row.group === DEFAULT_PLAN_GROUP ? {} : { group: row.group }),
          ...(row.addOn ? { addOn: true } : {}),
          allowances: move.allowances,
          remaining,
          credits: current.credits,
          ...(prepaid === 0 ? {} : { prepaidCredits: prepaid }),
          ...(move.credits === current.credits - prepaid ? {} : { planCredits: move.credits }),
          // A move in a group supersedes the phases that group had waiting;
          // an add-on fills no group, so it supersedes nothing (ADR 0039 §6).
          ...(row.addOn || phasesOfGroup(current.schedule, row.group).length === 0
            ? {}
            : { supersedesSchedule: true }),
          creditsExpire: move.creditsExpire,
          ...(move.topUp === undefined ? {} : { topUp: move.topUp }),
          rates: move.rates,
          ...(row.currency === undefined ? {} : { currency: row.currency }),
          ...(row.interval === undefined ? {} : { interval: row.interval }),
          ...(priceOf(current) === undefined ? {} : { priceBefore: priceOf(current) }),
          ...(move.price === undefined ? {} : { priceAfter: move.price }),
          ...(() => {
            const resetAt = {
              ...current.resetAt,
              ...resetWindowsOf(move.allowances, now, intervalOf(current)),
            };

            return Object.keys(resetAt).length === 0 ? {} : { resetAt };
          })(),
        });
      });

      return [
        ...moveEvents,
        ...cancellations.map(
          (cancellation) =>
            new GroupCancellationScheduled({
              group: cancellation.group,
              planId: planInGroup(current.plans, cancellation.group)!.planId,
              ...(cancellation.fallback === undefined
                ? {}
                : {
                    fallback: {
                      ...cancellation.fallback,
                      group: cancellation.group,
                      addOn: false,
                    },
                  }),
            }),
        ),
        ...uncancels.map((group) => new GroupCancellationWithdrawn({ group })),
      ];
    },
    ApplyPlanPhase: (state, command, { now }) => {
      if (state._tag !== "Subscribed") return [];

      // A terminal standing has no plan to move, so a leftover deadline is a
      // no-op rather than a move (ADR 0020, ADR 0039 §7).
      if (isTerminalStatus(state.status)) return [];

      // The deadline applies exactly the phase it names. A withdrawal, a later
      // move in the group or a cancellation leaves the deadline to fire as a
      // no-op, the same guard `RetryTopUp` uses for a stale rung (ADR 0031).
      const phase = duePhasesOf(state, now)[0];

      if (phase === undefined) return [];

      if (phase.planId !== command.planId) return [];

      if (DateTime.toEpochMillis(phase.at) !== DateTime.toEpochMillis(command.at)) return [];

      const plans = withPlan(state.plans, phase);
      const remaining = remainingAfterPlanMove(state, plans, [phase]);
      const prepaid = prepaidCreditsOf(state);

      return [
        new PlanChanged({
          tier: phase.planId,
          ...versionFields(
            planInGroup(state.plans, phase.group)?.version ?? phase.version,
            phase.version,
          ),
          ...(phase.group === DEFAULT_PLAN_GROUP ? {} : { group: phase.group }),
          ...(phase.addOn ? { addOn: true } : {}),
          allowances: phase.allowances,
          remaining,
          // The phase moves the plan, it does not re-grant the pool; the close
          // that follows at the boundary grants the new plan's pool and resets
          // the counters onto it (ADR 0039 §9).
          credits: state.credits,
          ...(prepaid === 0 ? {} : { prepaidCredits: prepaid }),
          planCredits: phase.credits,
          creditsExpire: phase.creditsExpire,
          ...(phase.topUp === undefined ? {} : { topUp: phase.topUp }),
          rates: phase.rates,
          ...(phase.currency === undefined ? {} : { currency: phase.currency }),
          ...(phase.interval === undefined ? {} : { interval: phase.interval }),
          ...(phase.price === undefined ? {} : { priceAfter: phase.price }),
          appliedPhaseAt: phase.at,
          ...(() => {
            const resetAt = {
              ...state.resetAt,
              ...resetWindowsOf(phase.allowances, now, intervalOf(state)),
            };

            return Object.keys(resetAt).length === 0 ? {} : { resetAt };
          })(),
        }),
      ];
    },
    TrackUsage: (state, command, { id, now }) => {
      // A scope is resolved before the standing is: an archived entity refuses
      // even when the customer is healthy, and an unknown id is not a scope to
      // create on write (ADR 0040 §6–7).
      const scopeRefusal = entityRefusalOf(state, command.entity, id);

      if (scopeRefusal !== null) return scopeRefusal;

      if (state._tag === "Unsubscribed") {
        // An entity has no plan and no sources of its own before the customer
        // subscribes, and the customer's pack is not entity-scoped: a pack is
        // reached through a pooled plan item.
        if (command.entity !== undefined) {
          return new StandingBlocksUsage({ standing: "blocked", status: "none" });
        }

        // A pack can be spent before a plan exists. The purchase captured the
        // catalog's rate cards, so this is the same credit math as a standing,
        // with the whole pool spendable and no allowance to consult.
        const rates = state.rates?.[command.feature];

        if (rates === undefined) {
          return new StandingBlocksUsage({ standing: "blocked", status: "none" });
        }

        if (command.amount <= 0) return [];

        if (command.dedupeKey !== undefined && state.dedupeKeys?.[command.dedupeKey] === true) {
          return [];
        }

        const cost =
          command.amount *
          creditRateOf(rates, { dimension: command.dimension, properties: command.properties });

        const balance = state.credits ?? 0;

        if (cost > balance) {
          return new CreditExceeded({ feature: command.feature, cost, balance });
        }

        return [
          new UsageRecorded({
            feature: command.feature,
            amount: command.amount,
            cost,
            creditsAfter: balance - cost,
            usedAfter: (state.usage?.[command.feature] ?? 0) + cost,
            remainingAfter: balance - cost,
            ...(command.dedupeKey === undefined ? {} : { dedupeKey: command.dedupeKey }),
          }),
        ];
      }

      // The scope's own plan set and counters. The customer scope is the
      // standing itself; an entity's is its record (ADR 0040 §2).
      const scoped = scopeStateOf(state, command.entity);
      const allowance = allowancesOf(scoped)[command.feature];

      // Credits are one pool per customer (ADR 0002): an entity reaches them
      // through a pooled plan item, never by spending the pool directly.
      if (command.entity !== undefined && ratesOf(scoped)[command.feature] !== undefined) {
        return new FeaturePricedInCredits({ feature: command.feature });
      }

      // A flag is granted, not metered, and a quantity is occupied, not spent.
      // Both are refused before the capacity rule so a seat out of balance says
      // what it is instead of looking like a spent allowance.
      if (allowance !== undefined && isFlagGrant(allowance)) {
        return new FeatureNotMetered({ feature: command.feature });
      }

      if (allowance !== undefined && isQuantityGrant(allowance)) {
        return new FeatureNotConsumable({ feature: command.feature });
      }

      // What the scope may spend: its own sources, plus the pooled row when the
      // customer's item is shared. The pool is one number, so the judgement and
      // the event read the same figure (ADR 0040 §3–4).
      const ownRemaining = remainingOf(scoped, command.feature);
      const pool = command.entity === undefined ? null : pooledRemainingOf(state, command.feature);

      const pooled =
        command.entity === undefined ? undefined : allowancesOf(state)[command.feature];

      const drawsPool = command.entity !== undefined && pool !== null && pooled !== undefined;
      const customerOnPool = command.entity === undefined && allowance?.pooled === true;

      const shared =
        command.entity === undefined || pool === null
          ? undefined
          : ownRemaining === null
            ? null
            : ownRemaining + pool;

      // A scope spends what it owns before the shared pool. Its own units and
      // the rest are judged against their own source's unit terms; the money
      // ceiling is judged once for the whole request when both sources are
      // drawn. The pool's `used` is its own counter, not the scope's, because
      // the pool's included amount is one window (ADR 0040 §3). A customer
      // drawing a pooled item is the pool's half alone.
      const fromOwn =
        drawsPool && ownRemaining !== null
          ? Math.min(command.amount, Math.max(0, ownRemaining))
          : command.amount;

      const fromPool = drawsPool ? command.amount - fromOwn : 0;
      const poolUsed = poolSpentOf(state, command.feature);
      const split = drawsPool && fromOwn > 0 && fromPool > 0;

      const ownFeature = judgedOf(scoped, command.feature, {
        ...(customerOnPool
          ? { used: poolUsed }
          : drawsPool
            ? { remaining: ownRemaining, billed: billedOf(state, command.feature) }
            : shared === undefined
              ? {}
              : { remaining: shared }),
        ...(command.entity === undefined ? {} : { carried: 0, reserved: 0 }),
      });

      const poolFeature =
        drawsPool && fromPool > 0
          ? judgedOf(state, command.feature, {
              remaining: pool,
              used: poolUsed,
              carried: 0,
              reserved: 0,
            })
          : null;

      const ownVerdict = capacityOf({
        standing: standingOf(state.status),
        feature: split ? { ...ownFeature, moneyCap: undefined, spendLimit: undefined } : ownFeature,
        ask: {
          amount: fromOwn,
          ...(command.dimension === undefined ? {} : { dimension: command.dimension }),
          ...(command.properties === undefined ? {} : { properties: command.properties }),
        },
      });

      const poolVerdict =
        poolFeature === null
          ? null
          : capacityOf({
              standing: standingOf(state.status),
              feature: split
                ? { ...poolFeature, moneyCap: undefined, spendLimit: undefined }
                : poolFeature,
              ask: {
                amount: fromPool,
                ...(command.dimension === undefined ? {} : { dimension: command.dimension }),
                ...(command.properties === undefined ? {} : { properties: command.properties }),
              },
            });

      if (ownVerdict._tag === "Standing") {
        return new StandingBlocksUsage({ standing: ownVerdict.standing, status: state.status });
      }

      if (poolVerdict?._tag === "Standing") {
        return new StandingBlocksUsage({ standing: poolVerdict.standing, status: state.status });
      }

      if (command.amount <= 0) return [];

      if (command.dedupeKey !== undefined && state.dedupeKeys[command.dedupeKey] === true) {
        return [];
      }

      const ownRefusal = usageRefusalOf(ownVerdict, state, command.feature, fromOwn);

      if (ownRefusal !== null) return ownRefusal;

      const poolRefusal =
        poolVerdict === null ? null : usageRefusalOf(poolVerdict, state, command.feature, fromPool);

      if (poolRefusal !== null) return poolRefusal;

      if (split) {
        const ownCharge = chargeOf(
          pricingOf(allowance ?? {}),
          allowance?.included ?? null,
          usedOf(scoped, command.feature),
          fromOwn,
        );

        const poolCharge = chargeOf(
          pricingOf(pooled ?? {}),
          pooled?.included ?? null,
          poolUsed,
          fromPool,
        );

        const billed = billedOf(state, command.feature);
        const charge = ownCharge + poolCharge;

        const moneyCap = effectiveMoneyCapOf([
          {
            drawn: fromOwn > 0,
            ...(allowance?.moneyCap === undefined ? {} : { moneyCap: allowance.moneyCap }),
          },
          {
            drawn: fromPool > 0,
            ...(pooled?.moneyCap === undefined ? {} : { moneyCap: pooled.moneyCap }),
          },
        ]);

        const spendLimit = spendLimitOf(state, command.feature);

        const money = moneyCapacityOf({
          billed,
          charge,
          ...(moneyCap === undefined ? {} : { moneyCap }),
          ...(spendLimit === null ? {} : { spendLimit }),
        });

        if (money._tag === "Money") {
          return new MoneyCapExceeded({
            feature: command.feature,
            cap: money.cap,
            billed: money.billed,
            charge,
          });
        }

        if (money._tag === "Limit") {
          return new SpendLimitExceeded({
            feature: command.feature,
            limit: money.limit,
            billed: money.billed,
            charge,
          });
        }
      }

      // A credit-priced feature spends the account's one pool: the event carries
      // the cost and the balance after it, so the pool is a fold of the log.
      const rates = ratesOf(scoped)[command.feature];

      if (rates !== undefined) {
        const cost =
          command.amount *
          creditRateOf(rates, { dimension: command.dimension, properties: command.properties });

        const usedAfter = usedOf(scoped, command.feature) + cost;

        return [
          new UsageRecorded({
            feature: command.feature,
            amount: command.amount,
            cost,
            creditsAfter: state.credits - cost,
            // `used` counts credits spent on this feature, and `remaining` is
            // the one pool every credit-priced feature shares.
            usedAfter,
            remainingAfter: state.credits - cost,
            ...(command.dedupeKey === undefined ? {} : { dedupeKey: command.dedupeKey }),
          }),
          ...alertsFor(state, command.feature, usedAfter, now),
        ];
      }

      // A counted or priced feature: the scope spends its own sources first and
      // draws the pooled source for the rest, so an entity's own remaining and
      // the shared pool move by different amounts in one event. Each part bills
      // against the terms of the source it spends, with that source's own spent
      // count.
      const used = usedOf(scoped, command.feature);
      const billed = billedOf(state, command.feature);

      const grants = drawsPool
        ? grantsForSpend(scoped, command.feature, fromOwn)
        : grantsForSpend(scoped, command.feature, command.amount);

      const ownAmount = drawsPool ? fromOwn : command.amount;
      const ownUsed = customerOnPool ? poolUsed : used;
      const pricing = pricingOf(allowance ?? {});
      const included = allowance?.included ?? null;
      const ownCharge = chargeOf(pricing, included, ownUsed, ownAmount);
      const ownPriced = pricedOf(pricing, included, ownUsed, ownAmount);

      const poolPricing = drawsPool ? pricingOf(pooled ?? {}) : null;
      const poolIncluded = drawsPool ? (pooled?.included ?? null) : null;
      const poolCharge = drawsPool ? chargeOf(poolPricing, poolIncluded, poolUsed, fromPool) : 0;
      const poolPriced = drawsPool ? pricedOf(poolPricing, poolIncluded, poolUsed, fromPool) : [];

      const charge = ownCharge + poolCharge;
      const priced = [...ownPriced, ...poolPriced];

      const billable =
        billableUnitsOf(included, ownUsed, ownAmount) +
        (drawsPool ? billableUnitsOf(poolIncluded, poolUsed, fromPool) : 0);

      // A sole unit price is what the one-rate shorthand says; with two
      // allowances in play the lines are the only lossless form.
      const sole = drawsPool || pricing === null ? null : soleUnitPriceOf(pricing);

      const poolDrawn = drawsPool ? fromPool : customerOnPool ? command.amount : 0;
      const money = pricing !== null || poolPricing !== null;

      return [
        new UsageRecorded({
          feature: command.feature,
          amount: command.amount,
          // A feature counted in its own units spends no credits.
          cost: 0,
          creditsAfter: state.credits,
          usedAfter: used + command.amount,
          remainingAfter: remainingAfterSpending(
            ownRemaining,
            drawsPool ? fromOwn : command.amount,
          ),
          ...(command.entity === undefined ? {} : { entity: command.entity }),
          ...(drawsPool && fromPool > 0 ? { poolAfter: pool! - fromPool } : {}),
          ...(poolDrawn <= 0 ? {} : { poolDrawn }),
          ...(money
            ? {
                charge,
                billedAfter: billed + charge,
                // The lines this event was priced at, and the part of it past
                // the free grant. Captured here because the source's spent
                // count is the only place the running total lives: the close
                // never has to work out which units the grant covered.
                ...(sole === null ? (priced.length === 0 ? {} : { priced }) : { unitPrice: sole }),
                billable,
              }
            : {}),
          ...(Object.keys(grants).length === 0 ? {} : { grantsUsed: grants }),
          ...(command.dedupeKey === undefined ? {} : { dedupeKey: command.dedupeKey }),
        }),
        ...alertsFor(state, command.feature, used + command.amount, now),
      ];
    },
    AttachEntity: (state, command, { now }) => {
      const existing = entityOf(state, command.entityId);

      if (existing !== undefined) {
        // Terminal wins: an archived id is never reopened, and a live one is a
        // second create rather than a rename (ADR 0040 §7).
        return existing.status === "archived"
          ? new EntityArchived({
              entityId: command.entityId,
              archivedAt: existing.archivedAt ?? existing.createdAt,
            })
          : new EntityExists({ entityId: command.entityId });
      }

      return [
        new EntityAttached({
          entity: command.entityId,
          ...(command.name === undefined ? {} : { name: command.name }),
          at: now,
        }),
      ];
    },
    UpdateEntity: (state, command, { id }) => {
      const record = entityOf(state, command.entityId);

      if (record === undefined)
        return new EntityUnknown({ account: id, entityId: command.entityId });

      if (record.status === "archived") {
        return new EntityArchived({
          entityId: command.entityId,
          archivedAt: record.archivedAt ?? record.createdAt,
        });
      }

      // A rename to the name the record already holds moves nothing, so the
      // write is idempotent without relying on the command id.
      if ((record.name ?? undefined) === command.name) return [];

      return [
        new EntityUpdated({
          entity: command.entityId,
          ...(command.name === undefined ? {} : { name: command.name }),
        }),
      ];
    },
    ArchiveEntity: (state, command, { id, now }) => {
      const record = entityOf(state, command.entityId);

      if (record === undefined)
        return new EntityUnknown({ account: id, entityId: command.entityId });

      if (record.status === "archived") {
        return new EntityArchived({
          entityId: command.entityId,
          archivedAt: record.archivedAt ?? record.createdAt,
        });
      }

      // Evicting a user is never a billing side effect: an operator sets
      // occupancy to zero first (ADR 0036, ADR 0040 §7).
      const occupancy = Object.entries(record.occupied ?? {}).flatMap(([featureId, occupied]) =>
        occupied > 0 ? [{ featureId, occupied }] : [],
      );

      if (occupancy.length > 0) {
        return new EntityHasOccupancy({ entityId: command.entityId, occupancy });
      }

      const scoped = scopeStateOf(state, command.entityId);
      const allowances = allowancesOf(scoped);

      // A feature the scope holds only a grant for is not in its plan set, so
      // the sweep reads both.
      const features = new Set([
        ...Object.keys(allowances),
        ...Object.values(record.grants ?? {}).map((grant) => grant.feature),
      ]);

      const returned: Array<{
        feature: string;
        kind: "plan" | "rollover" | "grant";
        amount: number;
        interval: string;
        expiresAt?: DateTime.Utc;
        grantId?: string;
      }> = [];

      for (const feature of features) {
        const own = remainingOf(scoped, feature);

        if (own === null || own <= 0) continue;
        // A lifetime grant is moved as a grant so it keeps its class and its
        // deadline; the plan and rollover part moves as the plan source.
        const planPart = Math.max(0, own - grantTotalOf(scoped, feature));

        if (planPart > 0) {
          returned.push({
            feature,
            kind: "plan",
            amount: planPart,
            interval: allowances[feature]?.resets ?? "never",
          });
        }

        for (const grant of grantsOf(scoped, feature)) {
          if (grant.remaining <= 0) continue;
          returned.push({
            feature,
            kind: "grant",
            amount: grant.remaining,
            interval: "never",
            ...(grant.expiresAt === undefined ? {} : { expiresAt: grant.expiresAt }),
            grantId: grant.id,
          });
        }
      }

      // A purchase nobody occupies moves to the customer; the bill stays where
      // it was written.
      const returnedQuantities = Object.entries(record.quantities ?? {}).flatMap(
        ([feature, quantity]) => (quantity > 0 ? [{ feature, quantity }] : []),
      );

      return [
        new EntityArchivedEvent({
          entity: command.entityId,
          at: now,
          returned,
          returnedQuantities,
        }),
      ];
    },
    TransferBalance: (state, command, { id, commandId }) => {
      if (state._tag !== "Subscribed") return new NotSubscribed({ account: id });

      const fromEntity = scopeEntityId(command.from);
      const toEntity = scopeEntityId(command.to);

      // Both endpoints are scopes of this customer; a foreign id is
      // indistinguishable from an unknown one (ADR 0040 §1–2).
      const fromRefusal = entityRefusalOf(state, fromEntity, id);

      if (fromRefusal !== null) return fromRefusal;
      const toRefusal = entityRefusalOf(state, toEntity, id);

      if (toRefusal !== null) return toRefusal;

      // The binding refuses a self-transfer at the schema; decide treats it as
      // nothing to move.
      if (fromEntity === toEntity) return [];

      const feature = command.feature;

      // Credits are one pool per customer, not a scope's balance (ADR 0002).
      if (ratesOf(state)[feature] !== undefined) {
        return new TransferOfCreditSystem({ feature });
      }

      if (command.amount <= 0) return [];

      // A pooled source belongs to the customer and is one shared row: a
      // transfer writes own sources only (ADR 0040 §6).
      if (
        pooledOf(state, feature) &&
        (command.from.kind === "customer" || command.to.kind === "customer")
      ) {
        return new TransferOfPooledSource({ from: command.from, to: command.to, feature });
      }

      const fromState = scopeStateOf(state, fromEntity);
      const available = remainingOf(fromState, feature) ?? 0;

      if (command.amount > available) {
        return new TransferExceedsBalance({
          from: command.from,
          feature,
          amount: command.amount,
          available,
        });
      }

      // Plan and rollover are spent first, a grant last: the same order a spend
      // takes, so the class each unit keeps is the class it had (ADR 0037).
      const used = grantsForSpend(fromState, feature, command.amount);
      const grant = Object.values(used).reduce((sum, amount) => sum + amount, 0);
      const plan = command.amount - grant;

      const deadline = grantsOf(fromState, feature)
        .filter((entry) => (used[entry.id] ?? 0) > 0 && entry.expiresAt !== undefined)
        .map((entry) => entry.expiresAt!)
        .sort((left, right) => left.epochMilliseconds - right.epochMilliseconds)[0];

      const toState = scopeStateOf(state, toEntity);

      return [
        new BalanceTransferred({
          transferId: commandId,
          from: command.from,
          to: command.to,
          feature,
          amount: command.amount,
          plan,
          grant,
          interval: allowancesOf(fromState)[feature]?.resets ?? "never",
          ...(deadline === undefined ? {} : { expiresAt: deadline }),
          ...(grant <= 0 ? {} : { grantsUsed: used }),
          fromAfter: available - command.amount,
          toAfter: (remainingOf(toState, feature) ?? 0) + command.amount,
        }),
      ];
    },
    SetBillingControls: (state, command) => {
      const refusal = controlsRefusalOf(command);

      if (refusal !== null) return refusal;

      const billingControls = normalizeBillingControls(command.billingControls);

      if (controlsKey(billingControls) === controlsKey(state.billingControls)) return [];

      return [new BillingControlsSet(billingControls === undefined ? {} : { billingControls })];
    },
    // The identity is stated once. Equal details are a replay even when the
    // command id differs, so a retry that missed the first receipt records
    // nothing; a different identity is a refusal, not a rename (ADR 0045).
    CreateCustomer: (state, command, { id, now }) => {
      const existing = state.customer;

      if (existing !== undefined) {
        return sameCustomerDetails(existing, command)
          ? []
          : new CustomerExists({
              account: id,
              ...(existing.name === undefined ? {} : { name: existing.name }),
              ...(existing.email === undefined ? {} : { email: existing.email }),
            });
      }

      return [
        new CustomerCreated({
          ...(command.name === undefined ? {} : { name: command.name }),
          ...(command.email === undefined ? {} : { email: command.email }),
          at: now,
        }),
      ];
    },
    SetQuantity: (state, command, { id, now }) => {
      const scopeRefusal = entityRefusalOf(state, command.entity, id);

      if (scopeRefusal !== null) return scopeRefusal;

      if (state._tag !== "Subscribed") return new NotSubscribed({ account: id });
      const scoped = scopeStateOf(state, command.entity);
      const allowance = allowancesOf(scoped)[command.feature];

      if (allowance === undefined || !isQuantityGrant(allowance)) {
        return new FeatureNotConsumable({ feature: command.feature });
      }

      if (command.quantity < 0) {
        return new QuantityInvalid({ feature: command.feature, quantity: command.quantity });
      }

      const included = typeof allowance.included === "number" ? allowance.included : 0;

      if (allowance.cap !== undefined && command.quantity > allowance.cap) {
        return new QuantityCapExceeded({
          feature: command.feature,
          cap: allowance.cap,
          quantity: command.quantity,
        });
      }

      if (allowance.overage === "block" && command.quantity > included) {
        return new QuantityExceeded({
          feature: command.feature,
          included,
          quantity: command.quantity,
        });
      }

      const before = quantityOf(scoped, command.feature, allowance);

      if (before === command.quantity) return [];

      // The key owns one change. A retry with the same quantity already
      // returned above; a different quantity under the same key would replace
      // the change and erase the invoice the first one recorded, so it is a new
      // key, not a replay.
      const existing = state.quantityProrations?.[command.dedupeKey];

      if (existing !== undefined) {
        return new QuantityProrationAlreadyBilled({
          account: id,
          feature: command.feature,
          prorationId: command.dedupeKey,
          due: existing.proration.due,
          ...(existing.invoiceId === undefined ? {} : { invoiceId: existing.invoiceId }),
        });
      }

      // A blocked standing may give seats back; it may not take more.
      if (!allowsUsage(state.status) && command.quantity > before) {
        return new StandingBlocksUsage({
          standing: standingOf(state.status),
          status: state.status,
        });
      }

      const pricing = pricingOf(allowance);
      const unitPrice = pricing === null ? null : soleUnitPriceOf(pricing);

      const proration =
        allowance.prorate === "period_end" || unitPrice === null
          ? null
          : prorateQuantity({
              from: before,
              to: command.quantity,
              included,
              unitPrice,
              period: state.period,
              at: now,
            });

      return [
        new QuantityChanged({
          feature: command.feature,
          quantityBefore: before,
          quantityAfter: command.quantity,
          ...(command.entity === undefined ? {} : { entity: command.entity }),
          ...(proration === null ? {} : { proration, prorationId: command.dedupeKey }),
        }),
      ];
    },
    SetUsage: (state, command, { id }) => {
      const scopeRefusal = entityRefusalOf(state, command.entity, id);

      if (scopeRefusal !== null) return scopeRefusal;

      if (state._tag !== "Subscribed") return new NotSubscribed({ account: id });
      const scoped = scopeStateOf(state, command.entity);
      const allowance = allowancesOf(scoped)[command.feature];

      if (allowance === undefined || !isQuantityGrant(allowance)) {
        return new FeatureNotConsumable({ feature: command.feature });
      }

      if (command.usage < 0) {
        return new UsageInvalid({ feature: command.feature, usage: command.usage });
      }

      const before = occupiedOf(scoped, command.feature);

      if (before === command.usage) return [];

      // A blocked standing may free a seat; it may not occupy a new one.
      if (!allowsUsage(state.status) && command.usage > before) {
        return new StandingBlocksUsage({
          standing: standingOf(state.status),
          status: state.status,
        });
      }

      return [
        new UsageSet({
          feature: command.feature,
          occupiedBefore: before,
          occupiedAfter: command.usage,
          remainingAfter: quantityOf(scoped, command.feature, allowance) - command.usage,
          ...(command.entity === undefined ? {} : { entity: command.entity }),
        }),
      ];
    },
    ApplyQuantityCredit: (state, command, { id }) => {
      if (state._tag !== "Subscribed") {
        return new NoQuantityProrationDue({
          account: id,
          prorationId: command.prorationId,
          reason: "none",
        });
      }

      const entry = state.quantityProrations?.[command.prorationId];

      if (entry === undefined) {
        return new NoQuantityProrationDue({
          account: id,
          prorationId: command.prorationId,
          reason: "none",
        });
      }

      if (entry.invoiceId !== undefined) {
        return new NoQuantityProrationDue({
          account: id,
          prorationId: command.prorationId,
          reason: "billed",
        });
      }

      // A reduction is a credit, not a charge: it has nothing to apply and is
      // never billed. A charge already settled by a credit is a no-op.
      if (entry.proration.due < 0) {
        return new QuantityProrationNotBillable({
          account: id,
          prorationId: command.prorationId,
          due: entry.proration.due,
        });
      }

      if (entry.proration.due === 0) return [];

      const credits = quantityCreditsOf(state, entry.proration.currency, command.prorationId);
      const uses = quantityCreditUsesOf(entry.proration.due, credits);

      // Nothing to spend is an accepted no-op: a collector may have read the
      // credits before another charge consumed them.
      if (uses.length === 0) return [];
      const amount = uses.reduce((sum, use) => sum + use.amount, 0);

      return [
        new QuantityCreditApplied({
          prorationId: command.prorationId,
          feature: entry.feature,
          credits: uses,
          amount,
          currency: entry.proration.currency,
          charge: entry.proration.due,
          dueAfter: entry.proration.due - amount,
        }),
      ];
    },
    RecordQuantityProrationInvoice: (state, command, { id }) => {
      if (state._tag !== "Subscribed") {
        return new NoQuantityProrationDue({
          account: id,
          prorationId: command.prorationId,
          reason: "none",
        });
      }

      const entry = state.quantityProrations?.[command.prorationId];

      if (entry === undefined) {
        return new NoQuantityProrationDue({
          account: id,
          prorationId: command.prorationId,
          reason: "none",
        });
      }

      if (entry.invoiceId !== undefined) {
        return new NoQuantityProrationDue({
          account: id,
          prorationId: command.prorationId,
          reason: "billed",
        });
      }

      // A reduction is a credit: the standing records it for audit, and paying
      // it out is a refund, not a subscription charge.
      if (entry.proration.due <= 0) {
        return new QuantityProrationNotBillable({
          account: id,
          prorationId: command.prorationId,
          due: entry.proration.due,
        });
      }

      // The invoice settles the change it names. The binding computes the
      // amount from the standing, but the command is the model boundary.
      if (command.amount !== entry.proration.due || command.currency !== entry.proration.currency) {
        return new QuantityProrationMismatch({
          account: id,
          prorationId: command.prorationId,
          expected: entry.proration,
          requestedAmount: command.amount,
          requestedCurrency: command.currency,
        });
      }

      return [
        new QuantityProrationInvoiced({
          prorationId: command.prorationId,
          invoiceId: command.invoiceId,
          amount: command.amount,
          currency: command.currency,
        }),
      ];
    },
    RecordPayment: (state, command) => {
      if (state._tag !== "Subscribed" || state.status !== "grace") {
        return new NotInGrace({ status: statusOf(state) });
      }

      return [
        new PaymentRecorded({
          amount: command.amount,
          currency: command.currency,
          ...(command.chargeId === undefined ? {} : { chargeId: command.chargeId }),
          statusAfter: "active",
        }),
      ];
    },
    RecordPaymentFailure: (state, command, { now }) => {
      if (state._tag !== "Subscribed") return [];

      if (state.status === "expired" || state.status === "canceled") return [];

      const graceUntil =
        state.graceUntil !== undefined &&
        DateTime.toEpochMillis(state.graceUntil) > DateTime.toEpochMillis(command.graceUntil)
          ? state.graceUntil
          : command.graceUntil;

      // A webhook can arrive after the deadline it proposed. With no live
      // window that is a no-op rather than a grace that opens already lapsed;
      // with one, the existing deadline is kept and the failure still counts.
      if (DateTime.toEpochMillis(graceUntil) <= DateTime.toEpochMillis(now)) return [];

      // A failure that opens a new run starts the ladder now; a second failure
      // in the same run keeps the first one, so every rung stays measured from
      // the failure the deployment is actually dunning.
      const dunningStartedAt = state.dunningAttempts === 0 ? now : (state.dunningStartedAt ?? now);

      return [
        new PaymentFailed({
          reason: command.reason,
          graceUntilAfter: graceUntil,
          statusAfter: "grace",
          attempt: state.dunningAttempts + 1,
          dunningStartedAt,
        }),
      ];
    },
    DunningRetry: (state, command, { now }) => {
      if (state._tag !== "Subscribed" || state.status !== "grace") return [];

      if (state.graceUntil === undefined) return [];

      // The deadline is the hard stop: a retry that is only being handled after
      // grace passed belongs to `GraceElapsed`, not to the card.
      if (DateTime.toEpochMillis(now) >= DateTime.toEpochMillis(state.graceUntil)) return [];

      if (state.dunningAttempts !== command.afterAttempt) return [];

      if (state.dunningStartedAt === undefined) return [];

      if (
        DateTime.toEpochMillis(state.dunningStartedAt) !== DateTime.toEpochMillis(command.startedAt)
      ) {
        return [];
      }

      const price = priceOf(state);

      if (price === undefined) return [];

      return [
        new DunningRetryDue({
          attempt: state.dunningAttempts + 1,
          startedAt: state.dunningStartedAt,
          amount: price.amount,
          currency: price.currency,
        }),
      ];
    },
    EnterGrace: (state, command, { id, now }) => {
      if (state._tag !== "Subscribed") return new NotSubscribed({ account: id });

      if (state.status === "grace") return new AlreadyInGrace();

      if (!canEnterGrace(state.status)) return new NotInGrace({ status: state.status });

      // Grace is a forward window. A deadline at or before now would open a
      // standing `standingPhaseOf` already reports as overdue, and the clock
      // would expire it on the next tick.
      if (DateTime.toEpochMillis(command.graceUntil) <= DateTime.toEpochMillis(now)) {
        return new GraceDeadlineNotLater({ current: now, requested: command.graceUntil });
      }

      return [new GraceEntered({ graceUntil: command.graceUntil, statusAfter: "grace" })];
    },
    Recover: (state) => {
      if (state._tag !== "Subscribed" || state.status !== "grace") {
        return new NotInGrace({ status: statusOf(state) });
      }

      return [new Recovered({ statusAfter: "active" })];
    },
    Hold: (state, command, { now }) => {
      if (state._tag === "Unsubscribed") {
        return new StandingBlocksUsage({ standing: "blocked", status: "none" });
      }

      if (!allowsUsage(state.status)) {
        return new StandingBlocksUsage({
          standing: standingOf(state.status),
          status: state.status,
        });
      }

      // A flag has no counter and no pool: it is granted or it is not. A
      // quantity is occupied, not held. Both are refused before the capacity
      // rule, so a seat is never mistaken for a spent allowance.
      const allowance = allowancesOf(state)[command.feature];
      const rates = ratesOf(state)[command.feature];

      if (allowance !== undefined && isFlagGrant(allowance)) {
        return new FeatureNotMetered({ feature: command.feature });
      }

      if (allowance !== undefined && isQuantityGrant(allowance)) {
        return new FeatureNotConsumable({ feature: command.feature });
      }

      const verdict = capacityOf({
        standing: standingOf(state.status),
        feature: judgedOf(state, command.feature),
        ask: {
          amount: command.amount,
          ...(command.dimension === undefined ? {} : { dimension: command.dimension }),
          ...(command.properties === undefined ? {} : { properties: command.properties }),
        },
      });

      if (verdict._tag === "Standing") {
        return new StandingBlocksUsage({ standing: verdict.standing, status: state.status });
      }

      // A hold with the id this standing already has is a replay: the retry
      // holds once, and the caller gets the same id back.
      if (holdOf(state, command.holdId) !== null) return [];

      if (command.amount <= 0) return [];

      if (command.dedupeKey !== undefined && state.dedupeKeys[command.dedupeKey] === true) {
        return [];
      }

      const refusal = holdRefusalOf(verdict, state, command.feature, command.amount);

      if (refusal !== null) return refusal;

      // The rate is captured here, so the bill at settle is the price the work
      // was priced at, not whatever the catalog says when it finishes.
      const rate =
        rates === undefined
          ? 0
          : creditRateOf(rates, {
              dimension: command.dimension,
              properties: command.properties,
            });

      const cost = command.amount * rate;
      const remaining = availableOf(state, command.feature);
      // A credit-priced hold takes credits out of the pool; a counted one takes
      // its own units.
      const held = rates === undefined ? command.amount : cost;

      return [
        new UsageReserved({
          holdId: command.holdId,
          feature: command.feature,
          amount: command.amount,
          ...(command.dimension === undefined ? {} : { dimension: command.dimension }),
          rate,
          cost,
          at: now,
          expiresAt: command.expiresAt ?? defaultHoldExpiry(now),
          remainingAfter: remainingAfterSpending(remaining, held),
          ...(Object.keys(grantsForSpend(state, command.feature, command.amount)).length === 0
            ? {}
            : { grantsUsed: grantsForSpend(state, command.feature, command.amount) }),
          ...(command.dedupeKey === undefined ? {} : { dedupeKey: command.dedupeKey }),
        }),
      ];
    },
    SettleHold: (state, command, { now }) => {
      if (state._tag === "Unsubscribed") return new HoldUnknown({ holdId: command.holdId });
      const hold = holdOf(state, command.holdId);

      if (hold === null) return new HoldUnknown({ holdId: command.holdId });

      // The work is already billed: a replay records nothing rather than
      // charging twice, and the id makes the command id derivable.
      if (hold.status === "settled") return [];

      // A released or swept hold was never billed. A settle after the fact is
      // an idempotent no-op, not a refusal that makes a cleanup look like a
      // failed charge.
      if (hold.status === "released" || hold.status === "expired") return [];

      if (!allowsUsage(state.status)) {
        return new StandingBlocksUsage({
          standing: standingOf(state.status),
          status: state.status,
        });
      }

      if (DateTime.toEpochMillis(now) >= DateTime.toEpochMillis(hold.expiresAt)) {
        return new HoldExpired({
          holdId: hold.id,
          feature: hold.feature,
          expiresAt: hold.expiresAt,
          now,
        });
      }

      const billed = command.amount ?? hold.amount;

      if (billed < 0 || billed > hold.amount) {
        return new HoldExceeded({
          holdId: hold.id,
          feature: hold.feature,
          requested: billed,
          held: hold.amount,
          remaining: availableOf(state, hold.feature) ?? 0,
        });
      }

      // Whatever was not billed returns in the same command, so the common
      // path is two calls and there is no third one to forget.
      const released = hold.amount - billed;
      const creditPriced = ratesOf(state)[hold.feature] !== undefined;
      const cost = billed * hold.rate;
      const allowance = allowancesOf(state)[hold.feature];
      const used = usedOf(state, hold.feature);
      const pricing = pricingOf(allowance ?? {});
      const charge = chargeOf(pricing, allowance?.included ?? null, used, billed);
      const billedMoney = billedOf(state, hold.feature);
      // The other open holds are promises to bill too; this one is being
      // billed now, so it is in `charge`, not in `reservedCharge`.
      const otherReserved = Math.max(0, reservedOf(state, hold.feature) - hold.amount);

      const reservedCharge = chargeOf(
        pricing,
        allowance?.included ?? null,
        used + billed,
        otherReserved,
      );

      // The other open holds are promises to bill too; this one is being
      // billed now, so it is in `charge`, not in `reservedCharge`. The money
      // rule judges the total, and the evidence stays this command's own split.
      const overflow = moneyOverflowOf(
        { ...judgedOf(state, hold.feature), reserved: otherReserved },
        billed,
      );

      if (overflow !== null) {
        return new MoneyCapExceeded({
          feature: hold.feature,
          cap: overflow.cap,
          billed: overflow.billed,
          ...(reservedCharge === 0 ? {} : { reserved: reservedCharge }),
          charge,
        });
      }

      // The hold took its units (or credits) out when it was placed; what it
      // did not bill comes back here. An unlimited allowance stays `null`.
      const available = availableOf(state, hold.feature);

      const alerts = alertsFor(state, hold.feature, used + (creditPriced ? cost : billed), now);

      const remaining = remainingAfterRelease(
        available,
        creditPriced ? released * hold.rate : released,
      );

      return [
        new UsageRecorded({
          feature: hold.feature,
          amount: billed,
          // The rate captured at hold time, not the catalog's current one.
          cost,
          creditsAfter: state.credits - cost,
          // A credit-priced feature counts credits spent; a counted one counts
          // its units.
          usedAfter: usedOf(state, hold.feature) + (creditPriced ? cost : billed),
          // The units left `remaining` when they were held; the released ones
          // come back here.
          remainingAfter: remaining,
          ...(pricing === null
            ? {}
            : {
                charge,
                billedAfter: billedMoney + charge,
                ...(soleUnitPriceOf(pricing) === null
                  ? { priced: pricedOf(pricing, allowance?.included ?? null, used, billed) }
                  : { unitPrice: soleUnitPriceOf(pricing)! }),
                billable: billableUnitsOf(allowance?.included ?? null, used, billed),
              }),
          ...(command.dedupeKey === undefined ? {} : { dedupeKey: command.dedupeKey }),
          // A feature with grants needs the marker: the hold already took its
          // grant units when it was placed, so the settle must not take them
          // again. A feature without grants keeps the event unchanged.
          ...(grantsOf(state, hold.feature).length === 0 ? {} : { holdId: hold.id }),
        }),
        new UsageSettled({
          holdId: hold.id,
          feature: hold.feature,
          amount: billed,
          released,
          cost: hold.cost,
          remainingAfter: remaining,
          ...(hold.grantsUsed === undefined
            ? {}
            : { grantsReturned: grantsReturnedFor(hold.grantsUsed, released) }),
        }),
        ...alerts,
      ];
    },
    ReleaseHold: (state, command) => {
      if (state._tag === "Unsubscribed") return new HoldUnknown({ holdId: command.holdId });
      const hold = holdOf(state, command.holdId);

      if (hold === null) return new HoldUnknown({ holdId: command.holdId });

      // A released hold is a replay; a settled one was billed, so the units
      // are not there to give back.
      if (hold.status === "released" || hold.status === "expired") return [];

      if (hold.status === "settled") {
        return new HoldSettled({ holdId: hold.id, feature: hold.feature });
      }

      // A late release is a cleanup, not a charge: expiry does not refuse it.
      return [releaseEvent(state, hold, "released")];
    },
    HoldElapsed: (state, command, { now }) => {
      // The deadline is scheduled, so none of these is an operator's mistake:
      // an unknown id, a hold that already closed, and a fire before the
      // deadline all record nothing.
      if (state._tag === "Unsubscribed") return [];
      const hold = holdOf(state, command.holdId);

      if (hold === null || hold.status !== "open") return [];

      if (DateTime.toEpochMillis(now) < DateTime.toEpochMillis(hold.expiresAt)) return [];

      // Releasing here is the same cleanup `ReleaseHold` performs, but the
      // reason is the deadline: the hold expired rather than being released.
      return [releaseEvent(state, hold, "expired")];
    },
    RecordProrationInvoice: (state, command, { id }) => {
      if (state._tag !== "Subscribed") return new NoProrationDue({ account: id, reason: "none" });
      const proration = state.proration;

      // Only a positive `due` is money to collect; a credit is recorded for
      // audit and nothing applies it, so there is nothing to invoice.
      if (proration === undefined || proration.due <= 0 || state.prorationId === undefined) {
        return new NoProrationDue({ account: id, reason: "none" });
      }

      if (state.prorationInvoice !== undefined) {
        return new NoProrationDue({ account: id, reason: "billed" });
      }

      // The invoice settles the change it names. A stale id belongs to a change
      // a later tier move replaced; a different amount or currency is not the
      // money that change moved.
      if (
        command.prorationId !== state.prorationId ||
        command.amount !== proration.due ||
        command.currency !== proration.currency
      ) {
        return new ProrationInvoiceMismatch({
          account: id,
          expectedId: state.prorationId,
          expected: proration,
          requestedId: command.prorationId,
          requestedAmount: command.amount,
          requestedCurrency: command.currency,
        });
      }

      return [
        new ProrationInvoiced({
          prorationId: state.prorationId,
          invoiceId: command.invoiceId,
          amount: command.amount,
          currency: command.currency,
        }),
      ];
    },
    GrantCredits: (state, command, { id }) => {
      if (state._tag !== "Subscribed") return new NotSubscribed({ account: id });

      if (command.amount <= 0) return [];

      return [
        new CreditsGranted({
          amount: command.amount,
          balanceAfter: state.credits + command.amount,
        }),
      ];
    },
    GrantBalance: (state, command, { id, now, commandId }) => {
      if (state._tag !== "Subscribed") return new NotSubscribed({ account: id });

      const scopeRefusal = entityRefusalOf(state, command.entity, id);

      if (scopeRefusal !== null) return scopeRefusal;

      const scoped = scopeStateOf(state, command.entity);
      const allowance = allowancesOf(scoped)[command.feature];

      if (ratesOf(scoped)[command.feature] !== undefined) {
        return new FeaturePricedInCredits({ feature: command.feature });
      }

      if (allowance !== undefined && isQuantityGrant(allowance)) {
        return new FeatureNotConsumable({ feature: command.feature });
      }

      if (allowance !== undefined && isFlagGrant(allowance)) {
        return new FeatureNotMetered({ feature: command.feature });
      }

      // A grant needs a count to add to; an unlimited allowance has none.
      if (allowance?.included === "unlimited") {
        return new FeatureNotCounted({ feature: command.feature });
      }

      if (command.granted <= 0) return [];

      if (
        command.expiresAt !== undefined &&
        DateTime.toEpochMillis(command.expiresAt) <= DateTime.toEpochMillis(now)
      ) {
        return new GrantExpiryNotLater({ expiresAt: command.expiresAt, now });
      }

      return [
        new BalanceGranted({
          feature: command.feature,
          grantId: commandId,
          granted: command.granted,
          ...(command.expiresAt === undefined ? {} : { expiresAt: command.expiresAt }),
          ...(planIdOf(scoped) === "" ? {} : { planId: planIdOf(scoped) }),
          remainingAfter: (remainingOf(scoped, command.feature) ?? 0) + command.granted,
          ...(command.entity === undefined ? {} : { entity: command.entity }),
        }),
      ];
    },
    ExpireGrant: (state, command, { now }) => {
      if (state._tag !== "Subscribed") return [];
      const scoped = scopeStateOf(state, command.entity);
      const grant = scoped.grants?.[command.grantId];

      if (grant === undefined || grant.feature !== command.feature) return [];

      // A scheduled deadline is not an operator's mistake: a grant with no
      // deadline, a deadline not yet reached, and a grant already gone all
      // record nothing.
      if (
        grant.expiresAt === undefined ||
        DateTime.toEpochMillis(now) < DateTime.toEpochMillis(grant.expiresAt)
      ) {
        return [];
      }

      return [
        new BalanceExpired({
          feature: grant.feature,
          grantId: grant.id,
          amount: grant.remaining,
          balanceAfter: (remainingOf(scoped, grant.feature) ?? 0) - grant.remaining,
          ...(command.entity === undefined ? {} : { entity: command.entity }),
        }),
      ];
    },
    PurchaseCredits: (state, command) => {
      // A pack is bought with or without a plan: the pool can exist alone, and
      // a later subscribe carries it in. The purchase never creates a standing.
      if (command.amount <= 0) return [];

      return [
        new CreditsPurchased({
          tier: command.tier,
          amount: command.amount,
          ...(command.price === undefined ? {} : { price: command.price }),
          ...(command.rates === undefined ? {} : { rates: command.rates }),
          ...(command.invoiceId === undefined ? {} : { invoiceId: command.invoiceId }),
          ...(command.chargeId === undefined ? {} : { chargeId: command.chargeId }),
          ...(command.cooldownUntil === undefined ? {} : { cooldownUntil: command.cooldownUntil }),
          balanceAfter: creditsOf(state) + command.amount,
          prepaidAfter: prepaidCreditsOf(state) + command.amount,
        }),
      ];
    },
    Refund: (state, command, { commandId }) => {
      // A non-positive refund records nothing, like every other money command.
      if (command.amount <= 0) return [];
      // The ceiling is the money the log knows: a refund cannot exceed what
      // this account was charged in its currency, minus what already went back.
      const refundable = refundableOf(state, command.currency);

      if (command.amount > refundable) {
        return new RefundExceedsCharged({
          currency: command.currency,
          charged: refundable + (refundedOf(state)[command.currency] ?? 0),
          refunded: refundedOf(state)[command.currency] ?? 0,
          requested: command.amount,
        });
      }

      // A revocation is a second ceiling and a second fact. Both are checked
      // before either is recorded, so a refused refund sends no money and burns
      // no credits (ADR 0032).
      const revoke = command.revokeCredits ?? 0;
      const reserved = state._tag === "Subscribed" ? reservedCreditsOf(state) : 0;

      if (revoke > 0 && revoke > (state._tag === "Subscribed" ? state.credits - reserved : 0)) {
        return new CreditExceedsBalance({
          balance: state._tag === "Subscribed" ? state.credits : 0,
          requested: revoke,
          ...(reserved === 0 ? {} : { reserved }),
        });
      }

      return [
        new RefundRecorded({
          chargeId: command.chargeId,
          refundId: command.refundId,
          amount: command.amount,
          currency: command.currency,
          commandId,
          ...(command.reason === undefined ? {} : { reason: command.reason }),
          refundedAfter: (refundedOf(state)[command.currency] ?? 0) + command.amount,
        }),
        // The money first, then the pool: a reader sees what went back before it
        // sees what stopped being spendable.
        ...(revoke <= 0 || state._tag !== "Subscribed"
          ? []
          : [new CreditsConsumed({ amount: revoke, balanceAfter: state.credits - revoke })]),
      ];
    },
    RecordTopUpFailure: (state, command, { commandId, now }) => {
      // A failure with no pack to name is a policy that lost a race with a
      // purchase that succeeded, not a fact about money. Recording nothing is
      // the honest answer; the purchase is already the log's record.
      if (command.tier.length === 0) return [];

      return [
        new TopUpFailed({
          tier: command.tier,
          ...(command.price === undefined ? {} : { price: command.price }),
          provider: command.provider,
          reason: command.reason,
          at: now,
          commandId,
          // The count lives on the standing so a replay reproduces it, and a
          // failure is the only thing that moves it.
          attempt: topUpAttemptsOf(state) + 1,
        }),
      ];
    },
    RetryTopUp: (state, command) => {
      // A retry is only worth recording where it can still be acted on, and
      // every guard here is a way the rung went stale: the standing ended, the
      // line moved, the pool recovered, a cooldown took over, or the count says
      // a success or a newer failure already happened (ADR 0031).
      if (state._tag !== "Subscribed") return [];

      if (isTerminalStatus(state.status)) return [];

      const line = topUpOf(state);

      if (line === null) return [];

      if (topUpAttemptsOf(state) !== command.attempt) return [];

      if (state.topUpCooldownUntil !== undefined) return [];

      if (creditsOf(state) > line.threshold) return [];

      return [new TopUpRetryDue({ attempt: command.attempt })];
    },
    ReverseRefund: (state, command, { commandId }) => {
      // A non-positive reversal records nothing, like every other money command.
      if (command.amount <= 0) return [];

      const found = refundOfProviderId(state, command.refundId);

      if (found === null) return new RefundNotFound({ refundId: command.refundId });

      const { record } = found;
      const reversed = record.reversed ?? 0;
      const outstanding = record.amount - reversed;

      // The cap is the refund, not the currency: two refunds of one charge are
      // two facts, and reversing the second must not be refused because the
      // first is still standing.
      if (command.amount > outstanding) {
        return new RefundReversalExceedsRefunded({
          refundId: command.refundId,
          refunded: record.amount,
          reversed,
          requested: command.amount,
        });
      }

      return [
        new RefundReversed({
          refundId: command.refundId,
          amount: command.amount,
          currency: record.currency,
          refundedAfter: (refundedOf(state)[record.currency] ?? 0) - command.amount,
          ...(command.reason === undefined ? {} : { reason: command.reason }),
          commandId,
        }),
      ];
    },
    TopUpCooldownElapsed: (state, _command, { now }) => {
      // The deadline is scheduled, so an account with no cooldown and a fire
      // before the deadline are both ordinary states, not operator mistakes.
      if (state._tag !== "Subscribed") return [];
      const until = state.topUpCooldownUntil;

      if (until === undefined) return [];

      if (DateTime.toEpochMillis(now) < DateTime.toEpochMillis(until)) return [];

      return [new TopUpCooldownCleared()];
    },
    ConsumeCredits: (state, command, { id }) => {
      if (state._tag !== "Subscribed") return new NotSubscribed({ account: id });

      if (isTerminalStatus(state.status)) {
        return new StandingEnded({ account: id, status: state.status });
      }

      if (command.amount <= 0) return [];
      // Credits an open hold reserved are not spendable here: settle still has
      // to bill them, and a negative pool is a state no read can explain.
      const reserved = reservedCreditsOf(state);

      if (command.amount > state.credits - reserved) {
        return new CreditExceedsBalance({
          balance: state.credits,
          requested: command.amount,
          ...(reserved === 0 ? {} : { reserved }),
        });
      }

      return [
        new CreditsConsumed({
          amount: command.amount,
          balanceAfter: state.credits - command.amount,
        }),
      ];
    },
    CancelImmediately: (state, command, { id, commandId, now }) => {
      if (state._tag !== "Subscribed") return new NotSubscribed({ account: id });

      if (isTerminalStatus(state.status)) {
        return new StandingEnded({ account: id, status: state.status });
      }

      const refund = command.refund;

      if (refund !== undefined && refund.amount > refundableOf(state, refund.currency)) {
        return new RefundExceedsCharged({
          currency: refund.currency,
          charged: refundableOf(state, refund.currency) + (refundedOf(state)[refund.currency] ?? 0),
          refunded: refundedOf(state)[refund.currency] ?? 0,
          requested: refund.amount,
        });
      }

      const released = openHoldsOf(state).map((hold) => releaseEvent(state, hold, "released"));
      const expiring = expiringCreditsOf(state);

      return [
        ...released,
        new SubscriptionCanceled({ canceledAt: now, statusAfter: "canceled" }),
        ...(expiring > 0
          ? [new CreditsExpired({ amount: expiring, balanceAfter: state.credits - expiring })]
          : []),
        ...(refund === undefined
          ? []
          : [
              new RefundRecorded({
                chargeId: refund.chargeId,
                refundId: refund.refundId,
                amount: refund.amount,
                currency: refund.currency,
                commandId,
                ...(refund.reason === undefined ? {} : { reason: refund.reason }),
                refundedAfter: (refundedOf(state)[refund.currency] ?? 0) + refund.amount,
              }),
            ]),
      ];
    },
    ScheduleTierChange: (state, command, { id, now }) => {
      if (state._tag !== "Subscribed") return new NotSubscribed({ account: id });

      // A schedule only has a boundary to apply at if the standing still has
      // one. Scheduling on a terminal standing records a change no close will
      // ever read.
      if (isTerminalStatus(state.status)) {
        return new StandingEnded({ account: id, status: state.status });
      }

      // The payload is the catalog's terms and the close applies it from the log
      // alone, so it is checked here exactly as `ChangeTier` checks it. An
      // empty allowance is what a one-off pack carries: scheduling one would
      // move the standing onto a pack at the boundary and overwrite its pool
      // with the pack's credits.
      if (emptyAllowances(command.allowances)) {
        return new PlanNotInCatalog({ tier: command.tier });
      }

      const requestedVersion = command.version ?? INITIAL_PLAN_VERSION;
      const heldVersion = state.plans?.[command.tier]?.version;

      if (heldVersion !== undefined && heldVersion > requestedVersion) {
        return new PlanVersionStale({
          tier: command.tier,
          current: heldVersion,
          requested: requestedVersion,
        });
      }

      const priceCurrency = command.price?.currency ?? unitPriceCurrencyOf(command.allowances);
      const currentCurrency = currencyOf(state);

      if (
        currentCurrency !== undefined &&
        priceCurrency !== undefined &&
        currentCurrency !== priceCurrency
      ) {
        return new CurrencyMismatch({ expected: currentCurrency, actual: priceCurrency });
      }

      // A phase replaces a group's plan, and an add-on replaces nothing
      // (ADR 0039 §4).
      if (command.addOn === true) {
        return new PlanPhaseNamesAddOn({ tier: command.tier });
      }

      // A phase starts in the future or it is a move the caller should have
      // made with `ChangeTier` (ADR 0039 §3). The default is the boundary, the
      // only instant a caller has to know about. The boundary itself is allowed
      // while the close has not run: an overdue period is still open, and its
      // own end is the instant a schedule means.
      const at = command.at ?? state.period.end;
      const atMs = DateTime.toEpochMillis(at);

      if (atMs <= DateTime.toEpochMillis(now) && atMs < DateTime.toEpochMillis(state.period.end)) {
        return new PlanPhaseNotFuture({ tier: command.tier, at, now });
      }

      return [
        new PlanChangeScheduled({
          tier: command.tier,
          ...versionField(command.version ?? INITIAL_PLAN_VERSION),
          ...(command.group === undefined || command.group === DEFAULT_PLAN_GROUP
            ? {}
            : { group: command.group }),
          // A phase that named an add-on was refused above, so the phase is a
          // group's plan and the field stays at its default.

          allowances: command.allowances,
          ...(command.price === undefined ? {} : { price: command.price }),
          credits: command.credits,
          creditsExpire: command.creditsExpire,
          ...(command.topUp === undefined ? {} : { topUp: command.topUp }),
          rates: command.rates,
          ...(currentCurrency === undefined ? {} : { currency: currentCurrency }),
          interval: command.price?.interval ?? intervalOf(state),
          at,
        }),
      ];
    },
    WithdrawTierChange: (state, command, { id }) => {
      if (state._tag !== "Subscribed") return new NotSubscribed({ account: id });

      // Nothing pending is a refusal rather than a no-op, for the same reason
      // `Resume` refuses: the caller asked to withdraw something that is not
      // there, and the log should not record an intent that never existed.
      const next = state.schedule[0];

      if (next === undefined) return new NoTierChangeScheduled();

      return [new TierChangeWithdrawn({ tier: next.planId })];
    },
    CancelGroup: (state, command, { id }) => {
      if (state._tag !== "Subscribed") return new NotSubscribed({ account: id });

      if (isTerminalStatus(state.status)) {
        return new StandingEnded({ account: id, status: state.status });
      }

      const group = command.group ?? DEFAULT_PLAN_GROUP;
      const current = planInGroup(state.plans, group);

      // A group with no plan has no cancellation to wait for. The add-ons and
      // the other groups are not a cancellation's operand (ADR 0039 §5).
      if (current === undefined) return new PlanGroupEmpty({ group });

      if (state.cancellations?.[group] !== undefined) return new AlreadyCanceled();

      // The fallback is the group's default plan. A cancellation that resolves
      // to the plan it cancels records an intent with no effect, so it is a
      // refusal rather than a no-op (ADR 0039 §5).
      if (command.fallback?.planId === current.planId) {
        return new DefaultPlanNotCancelable({ group, planId: current.planId });
      }

      return [
        new GroupCancellationScheduled({
          group,
          planId: current.planId,
          ...(command.fallback === undefined
            ? {}
            : { fallback: { ...command.fallback, group, addOn: false } }),
        }),
      ];
    },
    UncancelGroup: (state, command, { id }) => {
      if (state._tag !== "Subscribed") return new NotSubscribed({ account: id });

      if (isTerminalStatus(state.status)) {
        return new StandingEnded({ account: id, status: state.status });
      }

      const group = command.group ?? DEFAULT_PLAN_GROUP;

      if (state.cancellations?.[group] === undefined) return new NotScheduled();

      return [new GroupCancellationWithdrawn({ group })];
    },
    ScheduleCancellation: (state, command, { id }) => {
      if (state._tag !== "Subscribed") return new NotSubscribed({ account: id });

      if (state.status === "canceled" || state.status === "expired" || state.cancelAtPeriodEnd) {
        return new AlreadyCanceled();
      }

      return [new CancellationScheduled({ cancelAtPeriodEndAfter: true })];
    },
    Resume: (state, command, { id }) => {
      if (state._tag !== "Subscribed") return new NotSubscribed({ account: id });

      if (!state.cancelAtPeriodEnd) return new NotScheduled();

      return [new CancellationWithdrawn({ cancelAtPeriodEndAfter: false })];
    },
    ClosePeriod: (state, command, { id, now }) => {
      if (state._tag !== "Subscribed") return new NotSubscribed({ account: id });

      if (!canClosePeriod(state, command.periodEnd, now)) {
        return new PeriodNotClosed({ periodEnd: command.periodEnd, now });
      }

      return closePeriodEvents(state, command.periodEnd);
    },
    PeriodEnded: (state, command, { now }) => {
      if (state._tag !== "Subscribed") return [];

      if (!canClosePeriod(state, command.periodEnd, now)) return [];

      return closePeriodEvents(state, command.periodEnd);
    },
    ResetAllowance: (state, command, { now }) => {
      if (state._tag !== "Subscribed") return [];

      // A terminal standing has no open period, so its windows have no next
      // boundary. The scheduled fire is a leftover, not a reset.
      if (isTerminalStatus(state.status)) return [];

      const scoped = scopeStateOf(state, command.entity);
      const allowance = allowancesOf(scoped)[command.feature];

      if (allowance === undefined) return [];
      const boundary = scoped.resetAt?.[command.feature];

      if (boundary === undefined) return [];

      // A boundary a later tier change replaced is stale: the new chain owns
      // the feature, and this command must not close the new window early.
      if (DateTime.toEpochMillis(boundary) !== DateTime.toEpochMillis(command.at)) return [];

      if (DateTime.toEpochMillis(now) < DateTime.toEpochMillis(boundary)) return [];
      const reset = resetOfFeature(scoped, command.feature, allowance);

      // Holds are the customer's: an entity's own window has none to release.
      const releases =
        command.entity === undefined
          ? Object.values(state.holds)
              .filter((hold) => hold.status === "open" && hold.feature === command.feature)
              .map((hold) => releaseEvent(state, hold, "reset"))
          : [];

      return [
        ...releases,
        new PlanItemReset({
          feature: command.feature,
          remaining: withSurvivingGrants(scoped, command.feature, allowance, reset.remaining),
          carried: reset.carried,
          resetAt: nextResetAt(now, allowance),
          ...(command.entity === undefined ? {} : { entity: command.entity }),
        }),
      ];
    },
    GraceElapsed: (state, _command, { now }) => {
      if (state._tag !== "Subscribed" || state.status !== "grace") return [];

      if (
        state.graceUntil === undefined ||
        DateTime.toEpochMillis(now) < DateTime.toEpochMillis(state.graceUntil)
      ) {
        return [];
      }

      return [new SubscriptionExpired({ statusAfter: "expired" })];
    },
    Expire: (state) => {
      if (state._tag !== "Subscribed") return new NotInGrace({ status: "none" });

      if (state.status === "expired") return [];

      if (state.status !== "grace") return new NotInGrace({ status: state.status });

      return [new SubscriptionExpired({ statusAfter: "expired" })];
    },
    ExtendTrial: (state, command, { id }) => {
      if (state._tag !== "Subscribed") return new NotSubscribed({ account: id });

      if (state.status !== "trialing") return new TrialNotActive();
      // `ExtendTrial` moves a deadline forward. A deadline that is not later
      // would shorten the trial and bring the period's close with it — the
      // opposite of the command's name — so it is refused rather than applied.
      const current = state.trialEndsAt ?? state.period.end;

      if (DateTime.toEpochMillis(command.trialEndsAt) <= DateTime.toEpochMillis(current)) {
        return new TrialDeadlineNotLater({ current, requested: command.trialEndsAt });
      }

      return [
        new TrialExtended({
          trialEndsAt: command.trialEndsAt,
          periodEnd: command.trialEndsAt,
        }),
      ];
    },
    AttachProviderRef: (_state, command) => [
      new ProviderRefAttached({
        provider: command.provider,
        refs: command.refs,
        ...(command.pending === undefined ? {} : { pending: command.pending }),
      }),
    ],
  },
  evolve: {
    TrialStarted: (state, event) => standingFrom(event, state, { trialUsed: true }),
    SubscriptionActivated: (state, event) =>
      standingFrom(event, state, {
        trialUsed: state._tag === "Subscribed" ? state.trialUsed : false,
      }),
    SubscriptionCanceled: (state, event) => {
      if (state._tag !== "Subscribed") return state;

      return {
        ...state,
        // A terminal standing carries no future: the schedule it was holding is
        // dropped with the cancellation, and the plan rows remain as history
        // for the read model (ADR 0020, ADR 0039 §7).
        schedule: [],
        cancellations: {},
        status: event.statusAfter,
        cancelAtPeriodEnd: false,
        period: { ...state.period, end: event.canceledAt },
      };
    },
    PlanChanged: (state, event) => {
      if (state._tag !== "Subscribed") return state;

      // A move in a group supersedes a cancellation waiting in it. Every other
      // group's cancellation is untouched (ADR 0039 §5–6).
      const cancellations = Object.fromEntries(
        Object.entries(state.cancellations ?? {}).filter(
          ([group]) => group !== (event.group ?? DEFAULT_PLAN_GROUP),
        ),
      );

      const {
        proration: _previousProration,
        prorationInvoice: _previousInvoice,
        prorationId: _previousProrationId,
        ...rest
      } = state;

      // Every prorated change takes the next id, including an identical change
      // in the same period: the seq is what makes a second charge a second
      // charge rather than a retry of the first.
      const prorationSeq =
        event.proration === undefined ? (state.prorationSeq ?? 0) : (state.prorationSeq ?? 0) + 1;

      // The plan row this change leaves behind. The pool it promises for the
      // next boundary is `planCredits`; the live pool is the event's `credits`.
      const row: PlanRow = {
        planId: event.tier,
        version: event.versionAfter ?? INITIAL_PLAN_VERSION,
        group: event.group ?? DEFAULT_PLAN_GROUP,
        addOn: event.addOn ?? false,
        allowances: event.allowances,
        credits: event.planCredits ?? event.credits - (event.prepaidCredits ?? 0),
        creditsExpire: event.creditsExpire,
        ...(event.topUp === undefined ? {} : { topUp: event.topUp }),
        rates: event.rates,
        ...(event.interval === undefined ? {} : { interval: event.interval }),
        ...((event.currency ?? currencyOf(state)) === undefined
          ? {}
          : { currency: (event.currency ?? currencyOf(state))! }),
        ...(event.priceAfter === undefined ? {} : { price: event.priceAfter }),
      };

      // A move replaces its group's plan; an add-on stacks beside it (ADR 0039
      // §1–2). A move to a plan drops every phase naming that plan, whichever
      // group scheduled it: writing the newer generation supersedes them. An
      // explicit move also drops every phase its group still had waiting (§6).
      const withoutMoved = withoutPhase(state.schedule, event.tier);

      const schedule = withoutStalePhases(
        state.plans,
        event.supersedesSchedule === true
          ? withoutGroupPhases(withoutMoved, event.group ?? DEFAULT_PLAN_GROUP)
          : withoutMoved,
      );

      if (event.entity !== undefined) {
        return {
          ...withScope(state, event.entity, (record) => ({
            ...record,
            plans: withPlan(record.plans, row),
            // A feature the new plan drops stays only while the scope still holds
            // a grant for it: a lifetime grant is not the plan's to remove.
            remaining: {
              ...Object.fromEntries(
                Object.entries(record.remaining).filter(
                  ([feature]) =>
                    event.remaining[feature] === undefined &&
                    Object.values(record.grants ?? {}).some((grant) => grant.feature === feature),
                ),
              ),
              ...event.remaining,
            },
            resetAt: event.resetAt ?? {},
            quantities: Object.fromEntries(
              Object.entries(event.allowances).flatMap(([feature, allowance]) => {
                if (!isQuantityGrant(allowance)) return [];
                const included = typeof allowance.included === "number" ? allowance.included : 0;
                const held = record.quantities?.[feature] ?? included;

                return [[feature, quantityAfterTierChange(held, included)]];
              }),
            ),
          })),
          cancellations,
        };
      }

      return {
        ...rest,
        plans: withPlan(state.plans, row),
        cancellations,
        schedule,
        // A change re-establishes the line and the pool — a fresh line with a
        // new pool deserves a fresh refill budget (ADR 0031). The failure is
        // history and stays, so a console can still say what happened.
        topUpAttempts: 0,
        // New plan features come from the event. A feature the new plan drops
        // stays only if it still holds a grant — a lifetime grant is not the
        // plan's to remove (ADR 0037). A feature whose pool the move
        // re-establishes starts its spent count over.
        remaining: {
          ...Object.fromEntries(
            Object.entries(state.remaining).filter(
              ([feature]) =>
                event.remaining[feature] === undefined && grantsOf(state, feature).length > 0,
            ),
          ),
          ...event.remaining,
        },
        poolSpent: Object.fromEntries(
          Object.entries(state.poolSpent ?? {}).filter(
            ([feature]) => event.remaining[feature] === undefined,
          ),
        ),
        credits: event.credits,
        prepaidCredits: event.prepaidCredits ?? 0,
        ...(event.appliedPhaseAt === undefined ? {} : { lastPhaseAppliedAt: event.appliedPhaseAt }),
        resetAt: event.resetAt ?? {},
        quantities: {
          ...state.quantities,
          ...Object.fromEntries(
            Object.entries(event.allowances).flatMap(([feature, allowance]) => {
              if (!isQuantityGrant(allowance)) return [];
              const included = typeof allowance.included === "number" ? allowance.included : 0;

              return [
                [
                  feature,
                  quantityAfterTierChange(state.quantities?.[feature] ?? included, included),
                ],
              ];
            }),
          ),
        },
        // A new tier change replaces what the old one owed; it does not add to
        // it, and an invoice for the old amount no longer applies.
        ...(event.proration === undefined ? {} : { proration: event.proration }),
        ...(event.proration === undefined ? {} : { prorationId: String(prorationSeq) }),
        ...(prorationSeq === 0 ? {} : { prorationSeq }),
      };
    },
    UsageRecorded: (state, event) => {
      if (state._tag === "Subscribed" && event.entity !== undefined) {
        const scoped = withScope(state, event.entity, (record) => ({
          ...record,
          usage: { ...record.usage, [event.feature]: event.usedAfter },
          remaining: { ...record.remaining, [event.feature]: event.remainingAfter },
          ...(event.grantsUsed === undefined
            ? {}
            : { grants: grantsAfterSpend(record.grants, event.grantsUsed) }),
        }));

        return {
          ...scoped,
          // Money and the shared pool stay the customer's: a scope's spend folds
          // into the billed total, and a pool draw moves the one pooled source
          // and its spent count.
          ...(event.billedAfter === undefined
            ? {}
            : { billed: { ...state.billed, [event.feature]: event.billedAfter } }),
          ...(event.poolAfter === undefined
            ? {}
            : { remaining: { ...state.remaining, [event.feature]: event.poolAfter } }),
          ...(event.poolDrawn === undefined
            ? {}
            : {
                poolSpent: {
                  ...state.poolSpent,
                  [event.feature]: (state.poolSpent?.[event.feature] ?? 0) + event.poolDrawn,
                },
              }),
          dedupeKeys:
            event.dedupeKey === undefined
              ? state.dedupeKeys
              : { ...state.dedupeKeys, [event.dedupeKey]: true },
        };
      }

      return state._tag === "Subscribed"
        ? {
            ...state,
            credits: event.creditsAfter,
            prepaidCredits: protectedAfterSpending(state, event.creditsAfter),
            usage: { ...state.usage, [event.feature]: event.usedAfter },
            ...(event.billedAfter === undefined
              ? {}
              : { billed: { ...state.billed, [event.feature]: event.billedAfter } }),
            remaining: { ...state.remaining, [event.feature]: event.remainingAfter },
            ...(event.poolDrawn === undefined
              ? {}
              : {
                  poolSpent: {
                    ...state.poolSpent,
                    [event.feature]: (state.poolSpent?.[event.feature] ?? 0) + event.poolDrawn,
                  },
                }),
            ...(event.grantsUsed === undefined
              ? {}
              : { grants: grantsAfterSpend(state.grants, event.grantsUsed) }),
            dedupeKeys:
              event.dedupeKey === undefined
                ? state.dedupeKeys
                : { ...state.dedupeKeys, [event.dedupeKey]: true },
          }
        : {
            ...state,
            credits: event.creditsAfter,
            prepaidCredits: Math.max(0, Math.min(prepaidCreditsOf(state), event.creditsAfter)),
            usage: { ...state.usage, [event.feature]: event.usedAfter },
            remaining: { ...state.remaining, [event.feature]: event.remainingAfter },
            ...(event.dedupeKey === undefined
              ? {}
              : { dedupeKeys: { ...state.dedupeKeys, [event.dedupeKey]: true } }),
          };
    },
    UsageReserved: (state, event) =>
      state._tag === "Subscribed"
        ? {
            ...state,
            // The hold is the entity; `reserved` and `reservedCredits` are
            // folds of these, not counters a command writes.
            holds: {
              ...state.holds,
              [event.holdId]: {
                id: event.holdId,
                feature: event.feature,
                amount: event.amount,
                ...(event.dimension === undefined ? {} : { dimension: event.dimension }),
                rate: event.rate,
                cost: event.cost,
                at: event.at,
                expiresAt: event.expiresAt,
                status: "open" as const,
                ...(event.grantsUsed === undefined ? {} : { grantsUsed: event.grantsUsed }),
              },
            },
            remaining: { ...state.remaining, [event.feature]: event.remainingAfter },
            ...(event.grantsUsed === undefined
              ? {}
              : { grants: grantsAfterSpend(state.grants, event.grantsUsed) }),
            dedupeKeys:
              event.dedupeKey === undefined
                ? state.dedupeKeys
                : { ...state.dedupeKeys, [event.dedupeKey]: true },
          }
        : state,
    UsageSettled: (state, event) => {
      if (state._tag !== "Subscribed") return state;
      const hold = holdOf(state, event.holdId);

      return {
        ...state,
        holds:
          hold === null
            ? state.holds
            : {
                ...state.holds,
                [hold.id]: closingHold(hold, nextHoldStatus(hold.status, "settle")),
              },
        remaining: { ...state.remaining, [event.feature]: event.remainingAfter },
        grants: grantsAfterReturn(
          state.grants,
          hold?.grantsUsed,
          Object.values(event.grantsReturned ?? {}).reduce((sum, amount) => sum + amount, 0),
        ),
      };
    },
    UsageReleased: (state, event) => {
      if (state._tag !== "Subscribed") return state;
      const hold = holdOf(state, event.holdId);

      return {
        ...state,
        holds:
          hold === null
            ? state.holds
            : {
                ...state.holds,
                [hold.id]: closingHold(
                  hold,
                  nextHoldStatus(hold.status, event.reason === "expired" ? "expire" : "release"),
                ),
              },
        remaining: { ...state.remaining, [event.feature]: event.remainingAfter },
        grants: grantsAfterReturn(
          state.grants,
          hold?.grantsUsed,
          Object.values(event.grantsReturned ?? {}).reduce((sum, amount) => sum + amount, 0),
        ),
      };
    },
    PaymentRecorded: (state, event) => {
      if (state._tag !== "Subscribed") return state;
      const { dunningStartedAt: _finishedRun, ...rest } = state;

      return {
        ...rest,
        status: event.statusAfter,
        graceUntil: undefined,
        dunningAttempts: 0,
        charged: chargedWith(state, event.currency, event.amount),
        ...(event.chargeId === undefined ? {} : { lastChargeId: event.chargeId }),
      };
    },
    PaymentFailed: (state, event, envelope) =>
      state._tag === "Subscribed"
        ? {
            ...state,
            status: event.statusAfter,
            graceUntil: event.graceUntilAfter,
            dunningAttempts: event.attempt,
            dunningStartedAt: event.dunningStartedAt ?? state.dunningStartedAt ?? envelope.at,
          }
        : state,
    GraceEntered: (state, event) =>
      state._tag === "Subscribed"
        ? { ...state, status: event.statusAfter, graceUntil: event.graceUntil }
        : state,
    Recovered: (state, event) => {
      if (state._tag !== "Subscribed") return state;
      const { dunningStartedAt: _finishedRun, ...rest } = state;

      return {
        ...rest,
        status: event.statusAfter,
        graceUntil: undefined,
        dunningAttempts: 0,
      };
    },
    DunningRetryDue: (state) => state,
    CreditsGranted: (state, event) =>
      state._tag === "Subscribed"
        ? {
            ...state,
            credits: event.balanceAfter,
            prepaidCredits: protectedAfterSpending(state, event.balanceAfter),
          }
        : state,
    BalanceGranted: (state, event) => {
      if (state._tag !== "Subscribed") return state;

      const grant = {
        id: event.grantId,
        feature: event.feature,
        granted: event.granted,
        remaining: event.granted,
        ...(event.expiresAt === undefined ? {} : { expiresAt: event.expiresAt }),
        ...(event.planId === undefined ? {} : { planId: event.planId }),
      };

      if (event.entity !== undefined) {
        return withScope(state, event.entity, (record) => ({
          ...record,
          grants: grantedWith(record.grants, grant),
          remaining: { ...record.remaining, [event.feature]: event.remainingAfter },
        }));
      }

      return {
        ...state,
        grants: grantedWith(state.grants, grant),
        remaining: { ...state.remaining, [event.feature]: event.remainingAfter },
      };
    },
    BalanceExpired: (state, event) => {
      if (state._tag !== "Subscribed") return state;

      if (event.entity !== undefined) {
        return withScope(state, event.entity, (record) => ({
          ...record,
          grants: grantsWithout(record.grants, event.grantId),
          remaining: { ...record.remaining, [event.feature]: event.balanceAfter },
        }));
      }

      return {
        ...state,
        grants: grantsWithout(state.grants, event.grantId),
        remaining: { ...state.remaining, [event.feature]: event.balanceAfter },
      };
    },
    CreditsPurchased: (state, event) => {
      // A purchase is money charged, with or without a standing: the ceiling a
      // refund is measured against has to count a pack bought before a plan.
      const charged =
        event.price === undefined
          ? state.charged
          : chargedWith(state, event.price.currency, event.price.amount);

      if (state._tag !== "Subscribed") {
        return {
          ...state,
          credits: event.balanceAfter,
          prepaidCredits: event.prepaidAfter,
          ...(event.rates === undefined ? {} : { rates: event.rates }),
          ...(charged === undefined ? {} : { charged }),
        };
      }

      // A purchase is the refill that was owed, so the standing stops reporting
      // a failure it has since made good on, and the budget starts over: the
      // retries it spent bought this pack (ADR 0027, ADR 0031).
      const { topUpFailure: _madeGood, ...rest } = state;

      return {
        ...rest,
        topUpAttempts: 0,
        credits: event.balanceAfter,
        prepaidCredits: event.prepaidAfter,
        ...(charged === undefined ? {} : { charged }),
        ...(event.cooldownUntil === undefined ? {} : { topUpCooldownUntil: event.cooldownUntil }),
      };
    },
    RefundRecorded: (state, event) => ({
      ...state,
      refunded: refundedWith(state, event.currency, event.refundedAfter),
      refunds: {
        ...state.refunds,
        [event.commandId]: {
          refundId: event.refundId,
          amount: event.amount,
          currency: event.currency,
          refundedAfter: event.refundedAfter,
        },
      },
    }),
    TopUpFailed: (state, event) =>
      state._tag === "Subscribed"
        ? {
            ...state,
            topUpAttempts: event.attempt,
            topUpFailure: {
              tier: event.tier,
              ...(event.price === undefined ? {} : { price: event.price }),
              provider: event.provider,
              reason: event.reason,
              at: event.at,
            },
          }
        : state,
    RefundReversed: (state, event) => ({
      ...state,
      // The headroom comes back by exactly what returned, so a refund the
      // account is still owed is no longer refused by a refund that never
      // settled (ADR 0030).
      refunded: refundedWith(state, event.currency, event.refundedAfter),
      refunds: reversedWith(state.refunds, event.refundId, event.amount),
    }),
    // A rung that fired is a trigger, not a counter: the attempt it becomes is
    // recorded by the purchase or the failure that follows it.
    TopUpRetryDue: (state) => state,
    TopUpCooldownCleared: (state) => {
      if (state._tag !== "Subscribed" || state.topUpCooldownUntil === undefined) return state;
      const { topUpCooldownUntil: _cleared, ...rest } = state;

      return rest;
    },
    CreditsConsumed: (state, event) =>
      state._tag === "Subscribed"
        ? {
            ...state,
            credits: event.balanceAfter,
            prepaidCredits: protectedAfterSpending(state, event.balanceAfter),
          }
        : state,
    PlanChangeScheduled: (state, event) =>
      state._tag === "Subscribed"
        ? {
            ...state,
            // A phase is one entry in an ordered list (ADR 0039 §3). Scheduling
            // the same plan again moves its phase; another plan appends.
            schedule: withPhase(state.schedule, {
              planId: event.tier,
              version: event.version ?? INITIAL_PLAN_VERSION,
              group: event.group ?? DEFAULT_PLAN_GROUP,
              addOn: event.addOn ?? false,
              allowances: event.allowances,
              ...(event.price === undefined ? {} : { price: event.price }),
              credits: event.credits,
              creditsExpire: event.creditsExpire,
              ...(event.topUp === undefined ? {} : { topUp: event.topUp }),
              rates: event.rates,
              ...(event.interval === undefined ? {} : { interval: event.interval }),
              ...(event.currency === undefined ? {} : { currency: event.currency }),
              at: event.at,
            }),
          }
        : state,
    TierChangeWithdrawn: (state) => {
      if (state._tag !== "Subscribed") return state;
      // A withdrawal drops the next phase. Everything else — the plans, the
      // counters, the pool — is what the account already had.
      const next = state.schedule[0];

      return next === undefined
        ? state
        : { ...state, schedule: withoutPhase(state.schedule, next.planId), withdrawals: 0 };
    },
    CancellationScheduled: (state, event) =>
      state._tag === "Subscribed"
        ? { ...state, cancelAtPeriodEnd: event.cancelAtPeriodEndAfter }
        : state,
    CancellationWithdrawn: (state, event) =>
      state._tag === "Subscribed"
        ? { ...state, cancelAtPeriodEnd: event.cancelAtPeriodEndAfter }
        : state,
    GroupCancellationScheduled: (state, event) =>
      state._tag === "Subscribed"
        ? {
            ...state,
            // A cancellation wins its group's boundary, so the phases that
            // group still had waiting are dropped with it (ADR 0039 §5).
            schedule: withoutGroupPhases(state.schedule, event.group),
            cancellations: {
              ...state.cancellations,
              [event.group]: {
                planId: event.planId,
                ...(event.fallback === undefined ? {} : { fallback: event.fallback }),
              },
            },
          }
        : state,
    GroupCancellationWithdrawn: (state, event) => {
      if (state._tag !== "Subscribed") return state;
      const { [event.group]: _withdrawn, ...rest } = state.cancellations ?? {};

      return { ...state, cancellations: rest };
    },
    PlanGroupCanceled: (state, event) => {
      if (state._tag !== "Subscribed") return state;
      const { [event.group]: _resolved, ...rest } = state.cancellations ?? {};

      return {
        ...state,
        plans: withoutGroup(state.plans, event.group),
        cancellations: rest,
      };
    },
    PeriodClosed: (state, event) =>
      state._tag === "Subscribed"
        ? {
            ...state,
            status: event.statusAfter,
            // A terminal standing carries no future, so a close into one drops
            // the phases and cancellations that were waiting for a period it
            // will not have. A close with nothing left in any group drops the
            // plan set too; a whole-account cancellation keeps it as history
            // (ADR 0039 §7). A phase the held generation has outrun cannot
            // apply and leaves with the boundary it missed (ADR 0047 §5).
            ...(event.statusAfter === "canceled" || event.statusAfter === "expired"
              ? {
                  schedule: [],
                  cancellations: {},
                  ...(event.cancelAtPeriodEndAfter ? {} : { plans: {} }),
                }
              : {
                  schedule: withoutStalePhases(state.plans, state.schedule),
                  cancellations: {},
                }),
            period: {
              start: event.nextPeriodStart,
              end: event.nextPeriodEnd,
              anchorTz: state.period.anchorTz,
            },
            ...(event.credits === undefined ? {} : { credits: event.credits }),
            ...(event.prepaidCredits === undefined ? {} : { prepaidCredits: event.prepaidCredits }),
            cancelAtPeriodEnd: event.cancelAtPeriodEndAfter,
            lastClosedPeriodStart: event.periodStart,
            // The period reset the pool, so a failure from the last one is not
            // this account's current problem and its budget is spent.
            topUpAttempts: 0,
            // An alert is once per standing period, so a close re-arms every
            // threshold (ADR 0038). An allowance's own reset window does not.
            alertsFired: {},
          }
        : state,
    PlanItemReset: (state, event) => {
      if (state._tag !== "Subscribed") return state;

      // A scope's own window: only its counter and boundary move. Holds are the
      // customer's, so an entity's reset releases none.
      if (event.entity !== undefined) {
        return withScope(state, event.entity, (record) => {
          const resetAt = Object.fromEntries(
            Object.entries(record.resetAt ?? {}).filter(([feature]) => feature !== event.feature),
          );

          return {
            ...record,
            usage: { ...record.usage, [event.feature]: 0 },
            remaining: { ...record.remaining, [event.feature]: event.remaining },
            ...(event.resetAt === null
              ? {}
              : { resetAt: { ...resetAt, [event.feature]: event.resetAt } }),
          };
        });
      }

      const resetAt = Object.fromEntries(
        Object.entries(state.resetAt ?? {}).filter(([feature]) => feature !== event.feature),
      );

      return {
        ...state,
        usage: { ...state.usage, [event.feature]: 0 },
        billed: { ...state.billed, [event.feature]: 0 },
        poolSpent: { ...state.poolSpent, [event.feature]: 0 },
        remaining: { ...state.remaining, [event.feature]: event.remaining },
        ...(event.resetAt === null
          ? {}
          : { resetAt: { ...resetAt, [event.feature]: event.resetAt } }),
        holds: Object.fromEntries(
          Object.entries(state.holds).filter(
            ([, hold]) => hold.feature !== event.feature || hold.status !== "open",
          ),
        ),
      };
    },
    QuantityChanged: (state, event, envelope) => {
      if (state._tag !== "Subscribed") return state;

      if (event.entity !== undefined) {
        const scoped = withScope(state, event.entity, (record) => ({
          ...record,
          quantities: { ...record.quantities, [event.feature]: event.quantityAfter },
          remaining: {
            ...record.remaining,
            [event.feature]: event.quantityAfter - (record.occupied?.[event.feature] ?? 0),
          },
        }));

        return event.proration === undefined || event.prorationId === undefined
          ? scoped
          : {
              ...scoped,
              quantityProrations: {
                ...scoped.quantityProrations,
                [event.prorationId]: {
                  feature: event.feature,
                  proration: event.proration,
                  recordedAt: envelope.at,
                },
              },
            };
      }

      return {
        ...state,
        quantities: { ...state.quantities, [event.feature]: event.quantityAfter },
        remaining: {
          ...state.remaining,
          [event.feature]: event.quantityAfter - occupiedOf(state, event.feature),
        },
        ...(event.proration === undefined || event.prorationId === undefined
          ? {}
          : {
              quantityProrations: {
                ...state.quantityProrations,
                [event.prorationId]: {
                  feature: event.feature,
                  proration: event.proration,
                  recordedAt: envelope.at,
                },
              },
            }),
      };
    },
    QuantityCreditApplied: (state, event) => {
      if (state._tag !== "Subscribed") return state;
      const entry = state.quantityProrations?.[event.prorationId];

      if (entry === undefined) return state;

      // The charge now owes the net. Every credit it spent records the part it
      // gave up, so a replay has nothing left to apply (ADR 0042).
      const charged = {
        ...state.quantityProrations,
        [event.prorationId]: {
          ...entry,
          proration: {
            ...entry.proration,
            credit: entry.proration.credit + event.amount,
            due: event.dueAfter,
          },
        },
      };

      const applied = event.credits.flatMap((use) => {
        const credit = charged[use.prorationId];

        if (credit === undefined) return [];

        return [
          [
            use.prorationId,
            { ...credit, creditApplied: (credit.creditApplied ?? 0) + use.amount },
          ] as const,
        ];
      });

      const quantityProrations = { ...charged, ...Object.fromEntries(applied) };

      return { ...state, quantityProrations };
    },
    UsageSet: (state, event) => {
      if (state._tag !== "Subscribed") return state;

      if (event.entity !== undefined) {
        return withScope(state, event.entity, (record) => ({
          ...record,
          occupied: { ...record.occupied, [event.feature]: event.occupiedAfter },
          remaining: { ...record.remaining, [event.feature]: event.remainingAfter },
        }));
      }

      return {
        ...state,
        occupied: { ...state.occupied, [event.feature]: event.occupiedAfter },
        remaining: { ...state.remaining, [event.feature]: event.remainingAfter },
      };
    },
    QuantityProrationInvoiced: (state, event) => {
      if (state._tag !== "Subscribed") return state;
      const entry = state.quantityProrations?.[event.prorationId];

      if (entry === undefined) return state;

      return {
        ...state,
        quantityProrations: {
          ...state.quantityProrations,
          [event.prorationId]: { ...entry, invoiceId: event.invoiceId },
        },
        // An invoice is money the customer was charged, exactly as a tier
        // change's invoice is: the refund ceiling folds both.
        charged: chargedWith(state, event.currency, event.amount),
      };
    },
    UsageReset: (state, event) => {
      if (state._tag !== "Subscribed") return state;
      const kept = event.kept ?? {};

      // A kept feature keeps its usage, open holds and billing for the period;
      // everything else starts the next period at zero.
      return {
        ...state,
        usage: Object.fromEntries(
          Object.entries(state.usage).filter(([feature]) => kept[feature] === true),
        ),
        billed: Object.fromEntries(
          Object.entries(state.billed ?? {}).filter(([feature]) => kept[feature] === true),
        ),
        poolSpent: Object.fromEntries(
          Object.entries(state.poolSpent ?? {}).filter(([feature]) => kept[feature] === true),
        ),
        holds: Object.fromEntries(
          Object.entries(state.holds).filter(([, hold]) => kept[hold.feature] === true),
        ),
        remaining: event.remaining,
      };
    },
    // The invoice is the outcome: the log now says what was billed and on what.
    ProrationInvoiced: (state, event) =>
      state._tag === "Subscribed"
        ? {
            ...state,
            prorationInvoice: event.invoiceId,
            charged: chargedWith(state, event.currency, event.amount),
          }
        : state,
    CreditsExpired: (state, event) =>
      state._tag === "Subscribed"
        ? {
            ...state,
            credits: event.balanceAfter,
            prepaidCredits: protectedAfterSpending(state, event.balanceAfter),
          }
        : state,
    SubscriptionExpired: (state, event) =>
      state._tag === "Subscribed"
        ? {
            ...state,
            status: event.statusAfter,
            // A terminal standing has no next boundary and no change to apply,
            // so a scheduled phase does not survive it (ADR 0020).
            schedule: [],
            cancellations: {},
          }
        : state,
    TrialExtended: (state, event) =>
      state._tag === "Subscribed"
        ? {
            ...state,
            trialEndsAt: event.trialEndsAt,
            period: { ...state.period, end: event.periodEnd },
          }
        : state,
    ProviderRefAttached: (state, event) => ({
      ...state,
      refs: { ...state.refs, [event.provider]: event.refs },
      // A quote is keyed by the purchase it was quoted for: the same reference
      // overwrites, a different one adds, and a reference attached without one
      // (a customer id from a portal, say) leaves every standing quote alone
      // (ADR 0044 §1).
      ...(event.pending === undefined
        ? {}
        : {
            pendingActivations: {
              ...state.pendingActivations,
              [event.pending.reference]: event.pending.terms,
            },
          }),
    }),
    // The customer's controls are its own: a plan change, a close and a
    // cancellation leave them where they were. `SetBillingControls` replaces
    // the whole object, so the last write is the state (ADR 0038).
    BillingControlsSet: (state, event) => {
      if (event.billingControls === undefined) {
        const { billingControls: _cleared, ...rest } = state;

        return rest;
      }

      return { ...state, billingControls: event.billingControls };
    },
    // The identity is a latch: the create that recorded it is the only event
    // that writes it, and every later event spreads the state, so a plan
    // change, a close and a cancellation leave it alone (ADR 0045).
    CustomerCreated: (state, event) => ({
      ...state,
      customer: {
        ...(event.name === undefined ? {} : { name: event.name }),
        ...(event.email === undefined ? {} : { email: event.email }),
        createdAt: event.at,
      },
    }),
    // An alert moves no counter. It latches its threshold under the feature so
    // a redelivery and a second fact past the same threshold record once.
    UsageAlertFired: (state, event) =>
      state._tag === "Subscribed"
        ? {
            ...state,
            alertsFired: {
              ...state.alertsFired,
              [event.feature]: [...(state.alertsFired?.[event.feature] ?? []), event.at],
            },
          }
        : state,
    // A new scope starts empty: no plan, no count and no source. A duplicate is
    // left alone, so a replayed create is the same scope.
    EntityAttached: (state, event) => {
      if (state.entities?.[event.entity] !== undefined) return state;

      return {
        ...state,
        entities: {
          ...state.entities,
          [event.entity]: {
            id: event.entity,
            ...(event.name === undefined ? {} : { name: event.name }),
            status: "attached" as const,
            createdAt: event.at,
            plans: {},
            remaining: {},
          },
        },
      };
    },
    EntityUpdated: (state, event) => {
      const record = state.entities?.[event.entity];

      if (record === undefined) return state;
      const { name: _previous, ...rest } = record;

      return {
        ...state,
        entities: {
          ...state.entities,
          [event.entity]: {
            ...rest,
            ...(event.name === undefined ? {} : { name: event.name }),
          },
        },
      };
    },
    // The archive is terminal and its sweep is the only record of the move:
    // what the scope owned lands on the customer, the scope holds nothing, and
    // the record stays for the bills that name it.
    EntityArchived: (state, event) => {
      const record = state.entities?.[event.entity];

      if (record === undefined) return state;

      // The archive is terminal and holds nothing: plans, counts, grants,
      // purchases and occupancy all left the scope in this event. The record
      // stays for the bills that name it (ADR 0003, ADR 0040 §7).
      const archived: EntityRecord = {
        ...record,
        status: "archived",
        archivedAt: event.at,
        plans: {},
        remaining: {},
        grants: {},
        quantities: {},
        occupied: {},
      };

      // An entity may be archived before the customer buys anything. It holds
      // no source then, so there is nothing to sweep and no standing to write.
      if (state._tag !== "Subscribed") {
        return { ...state, entities: { ...state.entities, [event.entity]: archived } };
      }

      const remaining = { ...state.remaining };
      const grants = { ...state.grants };

      for (const returned of event.returned) {
        remaining[returned.feature] = (remaining[returned.feature] ?? 0) + returned.amount;

        if (returned.kind === "grant" && returned.grantId !== undefined) {
          grants[returned.grantId] = {
            id: returned.grantId,
            feature: returned.feature,
            granted: returned.amount,
            remaining: returned.amount,
            ...(returned.expiresAt === undefined ? {} : { expiresAt: returned.expiresAt }),
          };
        }
      }

      const quantities = { ...state.quantities };

      for (const returned of event.returnedQuantities) {
        quantities[returned.feature] = (quantities[returned.feature] ?? 0) + returned.quantity;
        remaining[returned.feature] = (remaining[returned.feature] ?? 0) + returned.quantity;
      }

      return {
        ...state,
        remaining,
        ...(Object.keys(grants).length === 0 ? {} : { grants }),
        ...(Object.keys(quantities).length === 0 ? {} : { quantities }),
        entities: { ...state.entities, [event.entity]: archived },
      };
    },
    // One event, both sides: the source loses what the target gains, in the
    // class it had. `fromAfter`/`toAfter` are the scopes' own remains, so a
    // replay needs no second read.
    BalanceTransferred: (state, event) => {
      if (state._tag !== "Subscribed") return state;

      const write = (
        current: SubscribedState,
        scope: ScopeRef,
        remaining: number,
        grants: BalanceGrants,
      ): SubscribedState => {
        if (scope.kind === "customer") {
          return {
            ...current,
            remaining: { ...current.remaining, [event.feature]: remaining },
            grants,
          };
        }

        return withScope(current, scope.entityId, (record) => ({
          ...record,
          remaining: { ...record.remaining, [event.feature]: remaining },
          grants,
        }));
      };

      const source = scopeStateOf(state, scopeEntityId(event.from));
      const target = scopeStateOf(state, scopeEntityId(event.to));

      // A unit that arrived by transfer keeps its class: a lifetime grant
      // arrives as a grant with its deadline, never as an expiring plan source.
      const arrived: BalanceGrants =
        event.grant <= 0
          ? (target.grants ?? {})
          : grantedWith(target.grants ?? {}, {
              id: `${event.transferId}:grant`,
              feature: event.feature,
              granted: event.grant,
              remaining: event.grant,
              ...(event.expiresAt === undefined ? {} : { expiresAt: event.expiresAt }),
            });

      const debited = write(
        state,
        event.from,
        event.fromAfter,
        event.grantsUsed === undefined
          ? (source.grants ?? {})
          : grantsAfterSpend(source.grants, event.grantsUsed),
      );

      return write(debited, event.to, event.toAfter, arrived);
    },
  },
  reply: {
    SetQuantity: (_state, events) => {
      const changed = events.find((event) => event._tag === "QuantityChanged");

      return changed?._tag === "QuantityChanged"
        ? {
            quantityAfter: changed.quantityAfter,
            ...(changed.proration === undefined ? {} : { proration: changed.proration }),
          }
        : { quantityAfter: 0 };
    },
    SettleHold: (_state, events) => {
      const settled = events.find((event) => event._tag === "UsageSettled");

      return settled?._tag === "UsageSettled"
        ? { billed: settled.amount, released: settled.released, feature: settled.feature }
        : { billed: 0, released: 0, feature: "" };
    },
    ReleaseHold: (_state, events) => {
      const released = events.find((event) => event._tag === "UsageReleased");

      return released?._tag === "UsageReleased"
        ? { released: released.amount, feature: released.feature }
        : { released: 0, feature: "" };
    },
    SetUsage: (_state, events) => {
      const set = events.find((event) => event._tag === "UsageSet");

      return set?._tag === "UsageSet"
        ? { usage: set.occupiedAfter, remaining: set.remainingAfter }
        : { usage: 0, remaining: 0 };
    },
    GrantCredits: (state) => ({ balance: state._tag === "Subscribed" ? state.credits : 0 }),
    GrantBalance: (_state, events) => {
      const granted = events.find((event) => event._tag === "BalanceGranted");

      return granted?._tag === "BalanceGranted"
        ? { granted: granted.granted, balance: granted.remainingAfter }
        : { granted: 0, balance: 0 };
    },
    ConsumeCredits: (state) => ({ balance: state._tag === "Subscribed" ? state.credits : 0 }),
  },
}) {}

/** The account's aggregate reference, for bindings and views. */
export const subscriptionRef = (account: string) => Subscription.ref(account);
