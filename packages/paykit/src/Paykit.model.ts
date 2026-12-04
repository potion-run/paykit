import * as Domain from "@alchemy.run/domain";
import * as Layer from "effect/Layer";
import { OutboundEvents, OutboundEventsLive } from "./Outbound.ts";
import { AccountEvents } from "./Subscription/AccountEvents.stream.ts";
import {
  AccountEventsLive,
  AccountEventsProjection,
} from "./Subscription/AccountEventsProjection.ts";
import {
  AllowanceRollover,
  AllowanceRolloverLive,
} from "./Subscription/AllowanceRollover.policy.ts";
import { AutoTopUp, AutoTopUpLive } from "./Subscription/AutoTopUp.policy.ts";
import { BalanceExpiry, BalanceExpiryLive } from "./Subscription/BalanceExpiry.policy.ts";
import { BillingRead, BillingReadLive } from "./Subscription/BillingRead.projection.ts";
import { BillingState, BillingStateLive } from "./Subscription/BillingState.view.ts";
import { Dunning, DunningLive } from "./Subscription/Dunning.policy.ts";
import { Entitlements, EntitlementsLive } from "./Subscription/Entitlements.view.ts";
import { HoldSweep, HoldSweepLive } from "./Subscription/HoldSweep.policy.ts";
import { PeriodCloseUsage, PeriodCloseUsageLive } from "./Subscription/PeriodCloseUsage.policy.ts";
import { PeriodRollover, PeriodRolloverLive } from "./Subscription/PeriodRollover.policy.ts";
import {
  PlanPhaseSchedule,
  PlanPhaseScheduleLive,
} from "./Subscription/PlanPhaseSchedule.policy.ts";
import { Subscription } from "./Subscription/Subscription.aggregate.ts";

/**
 * The billing model: one account-keyed aggregate, the read models that answer
 * from it, and the policies that roll periods, push usage, run dunning and
 * release expired holds. Host it on a `Domain.Platform`; `Stack` validates the
 * deploy config, it does not host. A host that builds `PaykitModel.layer`
 * itself also provides `SecureRandom`, which the kernel draws ids from;
 * `Paykit.world` provides the Web Crypto one.
 */
export class PaykitModel extends Domain.Model("Paykit", {
  aggregates: [Subscription],
  views: [Entitlements, BillingState],
  streams: [AccountEvents],
  projections: [AccountEventsProjection, BillingRead],
  policies: [
    PeriodRollover,
    AllowanceRollover,
    Dunning,
    HoldSweep,
    PeriodCloseUsage,
    AutoTopUp,
    BalanceExpiry,
    PlanPhaseSchedule,
    OutboundEvents,
  ],
}) {}

/**
 * The projection and policy implementations. Provide a `BillingReadStore`;
 * the account stream and the policies need nothing else. Provide a
 * `PaymentsRouter` beside them to let `PeriodCloseUsage` push a closing
 * period's billable units to the account's provider; without one, closes are
 * local-only.
 */
export const PaykitHandlers = Layer.mergeAll(
  AccountEventsLive,
  BillingReadLive,
  PeriodRolloverLive,
  AllowanceRolloverLive,
  DunningLive,
  HoldSweepLive,
  AutoTopUpLive,
  BalanceExpiryLive,
  PlanPhaseScheduleLive,
  OutboundEventsLive,
  PeriodCloseUsageLive,
  // Who may read the two guarded views: their `validate` lives on the view's
  // own Layer now, so the model's handlers carry it.
  EntitlementsLive,
  BillingStateLive,
);
