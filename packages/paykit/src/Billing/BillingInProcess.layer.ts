import * as Clock from "effect/Clock";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { asSystem } from "../Auth/Actor.ts";
import { balanceOfScope, emptyBalance } from "../Balance.ts";
import { CatalogService } from "../CatalogService.ts";
import { evaluateCheck } from "../Check.ts";
import { CUSTOMER_SCOPE, EntityId, entityScope } from "../Customer.ts";
import {
  Payments,
  PaymentsRouter,
  ProviderCapabilityMissing,
  resolveProvider,
} from "../Payments.ts";
import { ArchiveEntity as ArchiveEntityCommand } from "../Subscription/ArchiveEntity.command.ts";
import { AttachEntity as AttachEntityCommand } from "../Subscription/AttachEntity.command.ts";
import { BillingState } from "../Subscription/BillingState.view.ts";
import {
  CancelGroup as CancelGroupCommand,
  UncancelGroup as UncancelGroupCommand,
} from "../Subscription/CancelGroup.command.ts";
import { ChangeTier as ChangeTierCommand } from "../Subscription/ChangeTier.command.ts";
import { ConsumeCredits as ConsumeCreditsCommand } from "../Subscription/ConsumeCredits.command.ts";
import { CreateCustomer as CreateCustomerCommand } from "../Subscription/CreateCustomer.command.ts";
import { Entitlements } from "../Subscription/Entitlements.view.ts";
import { EntityUnknown } from "../Subscription/EntityUnknown.rejection.ts";
import { GrantBalance as GrantBalanceCommand } from "../Subscription/GrantBalance.command.ts";
import { Hold as HoldCommand } from "../Subscription/Hold.command.ts";
import { PlanNotInCatalog } from "../Subscription/PlanNotInCatalog.rejection.ts";
import { RecordQuantityProrationInvoice } from "../Subscription/QuantityProration.command.ts";
import { ReleaseHold as ReleaseHoldCommand } from "../Subscription/ReleaseHold.command.ts";
import { Resume as ResumeCommand } from "../Subscription/Resume.command.ts";
import { ScheduleCancellation as ScheduleCancellationCommand } from "../Subscription/ScheduleCancellation.command.ts";
import { ScheduleTierChange as ScheduleTierChangeCommand } from "../Subscription/ScheduleTierChange.command.ts";
import { SetBillingControls as SetBillingControlsCommand } from "../Subscription/SetBillingControls.command.ts";
import { SetQuantity as SetQuantityCommand } from "../Subscription/SetQuantity.command.ts";
import { SettleHold as SettleHoldCommand } from "../Subscription/SettleHold.command.ts";
import { SetUsage as SetUsageCommand } from "../Subscription/SetUsage.command.ts";
import { StartTrial as StartTrialCommand } from "../Subscription/StartTrial.command.ts";
import { Subscription } from "../Subscription/Subscription.aggregate.ts";
import { scopeStateOf } from "../Subscription/Subscription.state.ts";
import { allowancesOf, planIdOf, currencyOf } from "../Subscription/Subscription.state.ts";
import { TrackUsage as TrackUsageCommand } from "../Subscription/TrackUsage.command.ts";
import { TransferBalance as TransferBalanceCommand } from "../Subscription/TransferBalance.command.ts";
import { UpdateEntity as UpdateEntityCommand } from "../Subscription/UpdateEntity.command.ts";
import { WithdrawTierChange as WithdrawTierChangeCommand } from "../Subscription/WithdrawTierChange.command.ts";
import {
  planChangeTier,
  scheduleTierChangeInputOf,
  subscribeInputOf,
  withGrants,
} from "../TierCommand.ts";
import { webhookOperation } from "../Webhooks.ts";
import { AddAddOnInProcess } from "./AddAddOn.binding.ts";
import {
  AttachInProcess,
  PreviewAttachInProcess,
  PreviewUpdateInProcess,
  UpdateInProcess,
} from "./Attach.binding.ts";
import { BalancesLive, BalancesRead, toBalancesReadError } from "./Balances.layer.ts";
import { mapBindingFailure, type ReceiptRef } from "./Bindings.ts";
import {
  Resume,
  ScheduleCancellation,
  defaultPlanFor,
  toCancelError,
  toResumeError,
} from "./Cancel.binding.ts";
import { ChangeTier, toChangeTierError } from "./ChangeTier.binding.ts";
import { chargeProrationOperation } from "./ChargeProration.operation.ts";
import {
  ChargeQuantityProration,
  chargeQuantityProrationOperation,
  toChargeQuantityProrationError,
} from "./ChargeQuantityProration.binding.ts";
import { Check, CheckLockKeyMissing, toCheckError } from "./Check.binding.ts";
import { BillingCommandsLive } from "./Commands.rpc.ts";
import { ConsumeCredits, toConsumeCreditsError } from "./ConsumeCredits.binding.ts";
import {
  CreateCustomer,
  createCustomerCommandId,
  toCreateCustomerError,
} from "./CreateCustomer.binding.ts";
import { toCustomersError } from "./Customers.binding.ts";
import { CustomersLive, CustomersRead } from "./Customers.layer.ts";
import { toEntitiesError } from "./Entities.binding.ts";
import { EntitiesLive, EntitiesRead, EntityWrites } from "./Entities.layer.ts";
import { GrantBalance, toGrantBalanceError } from "./GrantBalance.binding.ts";
import { Hold, toHoldError } from "./Hold.binding.ts";
import { List, toListError } from "./List.binding.ts";
import { listOperation } from "./List.operation.ts";
import { MultiAttachInProcess, MultiUpdateInProcess } from "./MultiPlan.binding.ts";
import {
  ChargeProration,
  Portal,
  toChargeProrationError,
  toPortalError,
} from "./Portal.binding.ts";
import { portalOperation } from "./Portal.operation.ts";
import { Preview, toPreviewError } from "./Preview.binding.ts";
import { previewOperation } from "./Preview.operation.ts";
import { ReleaseHold, toReleaseHoldError } from "./ReleaseHold.binding.ts";
import {
  ScheduleTierChange,
  toScheduleTierChangeError,
  toWithdrawTierChangeError,
  WithdrawTierChange,
} from "./ScheduleTierChange.binding.ts";
import {
  SetBillingControls,
  controlFeaturesOf,
  toSetBillingControlsError,
} from "./SetBillingControls.binding.ts";
import { SetQuantity, toSetQuantityError } from "./SetQuantity.binding.ts";
import { SettleHold, toSettleHoldError } from "./SettleHold.binding.ts";
import { SetupPayment, toSetupPaymentError } from "./SetupPayment.binding.ts";
import { setupPaymentOperation } from "./SetupPayment.operation.ts";
import { SetUsage, toSetUsageError } from "./SetUsage.binding.ts";
import { StartTrial, toStartTrialError } from "./StartTrial.binding.ts";
import { Subscribe, toSubscribeError } from "./Subscribe.binding.ts";
import { subscribeOperation } from "./Subscribe.operation.ts";
import { toTrackUsageError, TrackUsage, usageOutcome } from "./TrackUsage.binding.ts";
import { toTransferBalanceError } from "./TransferBalance.binding.ts";
import { TransferBalanceLive, TransferBalanceWrite } from "./TransferBalance.layer.ts";
import { Webhook, toWebhookError } from "./Webhook.binding.ts";

/** A layer's own failure, as the union its binding declares. */
const bound = mapBindingFailure;

/** The tier a standing will move to at its boundary, or `null` when nothing is scheduled. */
const viewTier = (
  view: { readonly pendingTier?: { readonly tier: string } } | null,
): string | null => view?.pendingTier?.tier ?? null;

/** The base layer: the tenant verbs over the in-process model, before the reads are merged in. */
const BillingCore = Layer.mergeAll(
  Layer.effect(
    TrackUsage,
    Effect.gen(function* () {
      const subscription = yield* Subscription;
      const entitlements = yield* Entitlements;

      return Effect.fn("Paykit.TrackUsage")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.TrackUsage.record")(function* (request) {
          const receipt = yield* bound(toTrackUsageError)(
            asSystem(
              subscription.send(
                new TrackUsageCommand({
                  account: ref.id,
                  feature: request.featureId,
                  amount: request.value,
                  ...(request.entityId === undefined ? {} : { entity: request.entityId }),
                  ...(request.dimension === undefined ? {} : { dimension: request.dimension }),
                  ...(request.properties === undefined ? {} : { properties: request.properties }),
                  dedupeKey: request.idempotencyKey,
                }),
                { commandId: request.idempotencyKey },
              ),
            ),
          );

          const view = yield* bound(toTrackUsageError)(entitlements.get(ref, { atLeast: receipt }));

          return usageOutcome(Option.getOrNull(view), account, request);
        });
      });
    }),
  ),
  Layer.effect(
    ChargeQuantityProration,
    Effect.gen(function* () {
      const charge = yield* chargeQuantityProrationOperation();

      return Effect.fn("Paykit.ChargeQuantityProration")(function* (account) {
        return Effect.fn("Paykit.ChargeQuantityProration.account")(function* (request) {
          return yield* bound(toChargeQuantityProrationError)(charge(account, request));
        });
      });
    }).pipe(
      // SAFETY: the implementation is the binding's shape; only the host runtime differs.
      Effect.map((service) => service as never),
    ),
  ),
  Layer.effect(
    SetQuantity,
    Effect.gen(function* () {
      const subscription = yield* Subscription;
      const entitlements = yield* Entitlements;
      const router = Option.getOrNull(yield* Effect.serviceOption(PaymentsRouter));

      return Effect.fn("Paykit.SetQuantity")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.SetQuantity.set")(function* (request) {
          const receipt = yield* bound(toSetQuantityError)(
            asSystem(
              subscription.send(
                new SetQuantityCommand({
                  account: ref.id,
                  feature: request.feature,
                  quantity: request.quantity,
                  ...(request.entityId === undefined ? {} : { entity: request.entityId }),
                  dedupeKey: request.dedupeKey,
                }),
                { commandId: request.dedupeKey },
              ),
            ),
          );

          const view = yield* bound(toSetQuantityError)(
            entitlements.get(ref, { atLeast: receipt }),
          );

          const known = Option.getOrNull(view);
          // A provider that owns the subscription item's quantity is told the
          // new total. `immediate` makes it invoice the difference; `none`
          // leaves the next period to bill it. The local proration is still the
          // record; an invoice the vendor opens is recorded on it.
          const state = yield* subscription.get(ref);

          if (state._tag === "Subscribed" && router !== null) {
            const chosen = resolveProvider(router, state.refs);

            const vendorSubscription =
              chosen === null ? undefined : state.refs[chosen.provider.name]?.subscription;

            const allowance = allowancesOf(state)[request.feature];

            if (chosen !== null && vendorSubscription !== undefined && allowance !== undefined) {
              if (chosen.provider.capabilities.has("quantity")) {
                const attempt = Effect.gen(function* () {
                  const payments = yield* Effect.serviceOption(Payments);

                  if (Option.isNone(payments)) {
                    return yield* new ProviderCapabilityMissing({
                      provider: chosen.provider.name,
                      op: "setQuantity",
                    });
                  }

                  const result = yield* Option.getOrThrow(payments).setQuantity({
                    account,
                    subscription: vendorSubscription,
                    tier: planIdOf(state),
                    feature: request.feature,
                    quantity: request.quantity,
                    proration: allowance.prorate === "period_end" ? "none" : "immediate",
                    commandId: request.dedupeKey,
                  });

                  const proration = receipt.reply.proration;

                  if (result.invoiceId !== undefined && proration !== undefined) {
                    // A second attempt at the same change finds the invoice
                    // already recorded; that is the replay, not a failure.
                    yield* bound(toSetQuantityError)(
                      asSystem(
                        subscription.send(
                          new RecordQuantityProrationInvoice({
                            account: ref.id,
                            prorationId: request.dedupeKey,
                            invoiceId: result.invoiceId,
                            amount: proration.due,
                            currency: proration.currency,
                          }),
                          { commandId: `quantity-proration:${request.dedupeKey}` },
                        ),
                      ).pipe(Effect.catchTag("NoQuantityProrationDue", () => Effect.void)),
                    );
                  }
                });

                yield* chosen === null ? attempt : Effect.provide(attempt, chosen.context);
              }
            }
          }

          // A no-op decision records no event, so the reply cannot carry the
          // quantity; the read model just caught up to the change and is the
          // same number a caller reads next.
          const scoped =
            request.entityId === undefined
              ? known?.features[request.feature]
              : known?.entities?.[request.entityId]?.features[request.feature];

          return {
            quantity: scoped?.quantity ?? receipt.reply.quantityAfter,
            ...(receipt.reply.proration === undefined
              ? {}
              : { proration: receipt.reply.proration }),
          };
        });
      });
    }).pipe(
      // SAFETY: the implementation is the binding's shape; only the host runtime differs.
      Effect.map((service) => service as never),
    ),
  ),
  Layer.effect(
    GrantBalance,
    Effect.gen(function* () {
      const subscription = yield* Subscription;
      const entitlements = yield* Entitlements;

      return Effect.fn("Paykit.GrantBalance")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.GrantBalance.grant")(function* (request) {
          const commandId =
            request.idempotencyKey ??
            `grant:${request.featureId}:${yield* Effect.sync(() => crypto.randomUUID())}`;

          const receipt = yield* bound(toGrantBalanceError)(
            asSystem(
              subscription.send(
                new GrantBalanceCommand({
                  account: ref.id,
                  feature: request.featureId,
                  granted: request.granted,
                  ...(request.entityId === undefined ? {} : { entity: request.entityId }),
                  ...(request.expiresAt === undefined ? {} : { expiresAt: request.expiresAt }),
                }),
                { commandId },
              ),
            ),
          );

          const view = yield* bound(toGrantBalanceError)(
            entitlements.get(ref, { atLeast: receipt }),
          );

          const state = Option.getOrNull(view);

          return {
            featureId: request.featureId,
            granted: receipt.reply.granted,
            balance:
              (state === null
                ? null
                : balanceOfScope(state, request.featureId, request.entityId)) ??
              emptyBalance(
                account,
                request.featureId,
                request.entityId === undefined ? CUSTOMER_SCOPE : entityScope(request.entityId),
              ),
          };
        });
      });
    }),
  ),
  Layer.effect(
    SetUsage,
    Effect.gen(function* () {
      const subscription = yield* Subscription;
      const entitlements = yield* Entitlements;

      return Effect.fn("Paykit.SetUsage")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.SetUsage.set")(function* (request) {
          const commandId =
            request.idempotencyKey ??
            `usage:${request.featureId}:${request.usage}:${yield* Effect.sync(() => crypto.randomUUID())}`;

          const receipt = yield* bound(toSetUsageError)(
            asSystem(
              subscription.send(
                new SetUsageCommand({
                  account: ref.id,
                  feature: request.featureId,
                  usage: request.usage,
                  ...(request.entityId === undefined ? {} : { entity: request.entityId }),
                }),
                { commandId },
              ),
            ),
          );

          const view = yield* bound(toSetUsageError)(entitlements.get(ref, { atLeast: receipt }));

          const state = Option.getOrNull(view);

          return {
            featureId: request.featureId,
            usage: receipt.reply.usage,
            remaining: receipt.reply.remaining,
            balance:
              (state === null
                ? null
                : balanceOfScope(state, request.featureId, request.entityId)) ??
              emptyBalance(
                account,
                request.featureId,
                request.entityId === undefined ? CUSTOMER_SCOPE : entityScope(request.entityId),
              ),
          };
        });
      });
    }),
  ),
  // The write a `Customers` verb makes. It records the customer's controls and
  // answers the billing view it waited for, so `Customers.update` cannot report
  // a write the model has not recorded.
  Layer.effect(
    SetBillingControls,
    Effect.gen(function* () {
      const subscription = yield* Subscription;
      const billing = yield* BillingState;
      const catalog = yield* CatalogService;

      return Effect.fn("Paykit.SetBillingControls")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.SetBillingControls.set")(function* (request) {
          const receipt = yield* bound(toSetBillingControlsError)(
            asSystem(
              subscription.send(
                new SetBillingControlsCommand({
                  account: ref.id,
                  ...(request.billingControls === undefined
                    ? {}
                    : { billingControls: request.billingControls }),
                  features: controlFeaturesOf(catalog, request.billingControls),
                }),
              ),
            ),
          );

          const view = yield* bound(toSetBillingControlsError)(
            billing.get(ref, { atLeast: receipt }),
          );

          const state = Option.getOrNull(view);
          const billingControls = state?.billingControls;

          return {
            ...(billingControls === undefined ? {} : { billingControls }),
            view: state,
          };
        });
      });
    }),
  ),
  // The record a `Customers.create` writes. It answers the billing view it
  // waited for, so a caller cannot report a customer the model has not
  // recorded (ADR 0045).
  Layer.effect(
    CreateCustomer,
    Effect.gen(function* () {
      const subscription = yield* Subscription;
      const billing = yield* BillingState;

      return Effect.fn("Paykit.CreateCustomer")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.CreateCustomer.record")(function* (request) {
          const commandId = request.dedupeKey ?? createCustomerCommandId(account, request);

          const receipt = yield* bound(toCreateCustomerError)(
            asSystem(
              subscription.send(
                new CreateCustomerCommand({
                  account: ref.id,
                  ...(request.name === undefined ? {} : { name: request.name }),
                  ...(request.email === undefined ? {} : { email: request.email }),
                }),
                { commandId },
              ),
            ),
          );

          const view = yield* bound(toCreateCustomerError)(billing.get(ref, { atLeast: receipt }));

          const state = Option.getOrNull(view);
          const customer = state?.customer;

          return {
            ...(customer === undefined ? {} : { customer }),
            view: state,
          };
        });
      });
    }),
  ),
  // The read a `Customers` verb answers from: the billing view the page already
  // renders, so a customer and its spending cannot describe different state.
  Layer.effect(
    CustomersRead,
    Effect.gen(function* () {
      const billing = yield* BillingState;

      return {
        view: (account: string) =>
          bound(toCustomersError)(
            Effect.map(billing.get(Subscription.ref(account)), Option.getOrNull),
          ),
      };
    }),
  ),
  // The read a `Balances` verb answers from: the same entitlement view `Check`
  // uses, so a balance and a verdict cannot describe different state.
  Layer.effect(
    BalancesRead,
    Effect.gen(function* () {
      const entitlements = yield* Entitlements;

      return {
        view: (account: string, atLeast?: ReceiptRef) =>
          bound(toBalancesReadError)(
            Effect.map(
              atLeast === undefined
                ? entitlements.get(Subscription.ref(account))
                : entitlements.get(Subscription.ref(account), { atLeast }),
              Option.getOrNull,
            ),
          ),
      };
    }),
  ),
  Layer.effect(
    EntitiesRead,
    Effect.gen(function* () {
      const billing = yield* BillingState;

      return {
        view: (account: string, atLeast?: ReceiptRef) =>
          bound(toEntitiesError)(
            Effect.map(
              atLeast === undefined
                ? billing.get(Subscription.ref(account))
                : billing.get(Subscription.ref(account), { atLeast }),
              Option.getOrNull,
            ),
          ),
      };
    }),
  ),
  Layer.effect(
    EntityWrites,
    Effect.gen(function* () {
      const subscription = yield* Subscription;

      return {
        create: (account, request) =>
          bound(toEntitiesError)(
            asSystem(
              subscription.send(
                new AttachEntityCommand({
                  account: Subscription.ref(account).id,
                  entityId: request.entityId,
                  ...(request.name === undefined ? {} : { name: request.name }),
                }),
                { commandId: request.entityId },
              ),
            ),
          ),
        update: (account, request) =>
          Effect.gen(function* () {
            const commandId =
              request.idempotencyKey ??
              `entity-update:${request.entityId}:${yield* Effect.sync(() => crypto.randomUUID())}`;

            return yield* bound(toEntitiesError)(
              asSystem(
                subscription.send(
                  new UpdateEntityCommand({
                    account: Subscription.ref(account).id,
                    entityId: request.entityId,
                    ...(request.name === undefined ? {} : { name: request.name }),
                  }),
                  { commandId },
                ),
              ),
            );
          }),
        archive: (account, request) =>
          Effect.gen(function* () {
            const commandId =
              request.idempotencyKey ??
              `entity-archive:${request.entityId}:${yield* Effect.sync(() => crypto.randomUUID())}`;

            return yield* bound(toEntitiesError)(
              asSystem(
                subscription.send(
                  new ArchiveEntityCommand({
                    account: Subscription.ref(account).id,
                    entityId: request.entityId,
                  }),
                  { commandId },
                ),
              ),
            );
          }),
      };
    }),
  ),
  Layer.effect(
    TransferBalanceWrite,
    Effect.gen(function* () {
      const subscription = yield* Subscription;

      return {
        transfer: (account, request) =>
          bound(toTransferBalanceError)(
            asSystem(
              subscription.send(
                new TransferBalanceCommand({
                  account: Subscription.ref(account).id,
                  from: request.from,
                  to: request.to,
                  feature: request.featureId,
                  amount: request.amount,
                }),
                { commandId: request.idempotencyKey },
              ),
            ),
          ),
      };
    }),
  ),
  Layer.effect(
    Check,
    Effect.gen(function* () {
      const subscription = yield* Subscription;
      const entitlements = yield* Entitlements;

      return Effect.fn("Paykit.Check")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.Check.ask")(function* (request) {
          const requiredBalance = request.requiredBalance ?? 1;
          const input = { account, ...request, requiredBalance };

          const before = yield* bound(toCheckError)(entitlements.get(ref));
          const scoped = Option.getOrNull(before);

          if (
            request.entityId !== undefined &&
            scoped?.entities?.[request.entityId] === undefined
          ) {
            return yield* bound(toCheckError)(
              Effect.fail(
                new EntityUnknown({ account, entityId: EntityId.make(request.entityId) }),
              ),
            );
          }

          const answer = evaluateCheck(scoped, input);

          // A refused check places nothing: the lock exists to protect capacity
          // the account has, not to reserve what it does not.
          if (request.lock !== true || !answer.allowed) return answer;

          if (request.idempotencyKey === undefined) {
            return yield* bound(toCheckError)(
              Effect.fail(new CheckLockKeyMissing({ featureId: request.featureId })),
            );
          }

          // The lock is a hold: the same command `Hold` sends, in the same
          // transaction, so there is one reservation path and one id space.
          const receipt = yield* bound(toCheckError)(
            asSystem(
              subscription.send(
                new HoldCommand({
                  account: ref.id,
                  holdId: request.idempotencyKey,
                  feature: request.featureId,
                  amount: requiredBalance,
                  ...(request.dimension === undefined ? {} : { dimension: request.dimension }),
                  ...(request.properties === undefined ? {} : { properties: request.properties }),
                  dedupeKey: request.idempotencyKey,
                }),
                { commandId: request.idempotencyKey },
              ),
            ),
          );

          const after = yield* bound(toCheckError)(entitlements.get(ref, { atLeast: receipt }));

          return {
            ...evaluateCheck(Option.getOrNull(after), input),
            lockId: request.idempotencyKey,
          };
        });
      });
    }),
  ),
  Layer.effect(
    Hold,
    Effect.gen(function* () {
      const subscription = yield* Subscription;
      const entitlements = yield* Entitlements;

      return Effect.fn("Paykit.Hold")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.Hold.place")(function* (request) {
          const holdId = request.holdId ?? request.dedupeKey;

          const receipt = yield* bound(toHoldError)(
            asSystem(
              subscription.send(
                new HoldCommand({
                  account: ref.id,
                  holdId,
                  feature: request.feature,
                  amount: request.amount,
                  ...(request.dimension === undefined ? {} : { dimension: request.dimension }),
                  ...(request.properties === undefined ? {} : { properties: request.properties }),
                  ...(request.expiresAt === undefined ? {} : { expiresAt: request.expiresAt }),
                  dedupeKey: request.dedupeKey,
                }),
                { commandId: request.dedupeKey },
              ),
            ),
          );

          const view = yield* bound(toHoldError)(entitlements.get(ref, { atLeast: receipt }));
          const remaining = Option.getOrNull(view)?.features[request.feature]?.remaining ?? null;

          return { holdId, remaining };
        });
      });
    }),
  ),
  Layer.effect(
    SettleHold,
    Effect.gen(function* () {
      const subscription = yield* Subscription;
      const entitlements = yield* Entitlements;

      return Effect.fn("Paykit.SettleHold")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.SettleHold.hold")(function* (request) {
          const receipt = yield* bound(toSettleHoldError)(
            asSystem(
              subscription.send(
                new SettleHoldCommand({
                  account: ref.id,
                  holdId: request.holdId,
                  ...(request.amount === undefined ? {} : { amount: request.amount }),
                  dedupeKey: request.dedupeKey,
                }),
                { commandId: request.dedupeKey },
              ),
            ),
          );

          // The reply is this command's own answer, and the read is the next
          // caller's: a `Check` straight after a settle must see the usage the
          // settle recorded, so the wait is the same one `TrackUsage` makes.
          const view = yield* bound(toSettleHoldError)(entitlements.get(ref, { atLeast: receipt }));

          const state = Option.getOrNull(view);

          return {
            ...receipt.reply,
            featureId: receipt.reply.feature,
            balance:
              (state === null ? null : balanceOfScope(state, receipt.reply.feature)) ??
              emptyBalance(account, receipt.reply.feature),
          };
        });
      });
    }),
  ),
  Layer.effect(
    ReleaseHold,
    Effect.gen(function* () {
      const subscription = yield* Subscription;
      const entitlements = yield* Entitlements;

      return Effect.fn("Paykit.ReleaseHold")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.ReleaseHold.hold")(function* (request) {
          const receipt = yield* bound(toReleaseHoldError)(
            asSystem(
              subscription.send(
                new ReleaseHoldCommand({ account: ref.id, holdId: request.holdId }),
                {
                  commandId: request.dedupeKey,
                },
              ),
            ),
          );

          const view = yield* bound(toReleaseHoldError)(
            entitlements.get(ref, { atLeast: receipt }),
          );

          const state = Option.getOrNull(view);

          return {
            ...receipt.reply,
            featureId: receipt.reply.feature,
            balance:
              (state === null ? null : balanceOfScope(state, receipt.reply.feature)) ??
              emptyBalance(account, receipt.reply.feature),
          };
        });
      });
    }),
  ),
  Layer.effect(
    ConsumeCredits,
    Effect.gen(function* () {
      const subscription = yield* Subscription;
      const entitlements = yield* Entitlements;

      return Effect.fn("Paykit.ConsumeCredits")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.ConsumeCredits.spend")(function* (request) {
          const receipt = yield* bound(toConsumeCreditsError)(
            asSystem(
              subscription.send(
                new ConsumeCreditsCommand({ account: ref.id, amount: request.amount }),
                {
                  commandId: request.dedupeKey,
                },
              ),
            ),
          );

          yield* bound(toConsumeCreditsError)(entitlements.get(ref, { atLeast: receipt }));

          return receipt.reply;
        });
      });
    }),
  ),
  Layer.effect(
    ScheduleCancellation,
    Effect.gen(function* () {
      const subscription = yield* Subscription;
      const billing = yield* BillingState;
      const catalog = yield* CatalogService;

      return Effect.fn("Paykit.ScheduleCancellation")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.ScheduleCancellation.schedule")(function* (request) {
          const state = yield* subscription.get(ref);

          const fallback =
            request.group === undefined
              ? undefined
              : defaultPlanFor(
                  catalog,
                  request.group,
                  state._tag === "Subscribed" ? currencyOf(state) : undefined,
                );

          // A group-level cancellation replaces that group's plan at the
          // boundary; without a group it is the whole-account cancellation the
          // standing has always had (ADR 0039 §5).
          const receipt =
            request.group === undefined
              ? yield* bound(toCancelError)(
                  asSystem(
                    subscription.send(new ScheduleCancellationCommand({ account: ref.id }), {
                      commandId: request.dedupeKey,
                    }),
                  ),
                )
              : yield* bound(toCancelError)(
                  asSystem(
                    subscription.send(
                      new CancelGroupCommand({
                        account: ref.id,
                        group: request.group,
                        ...(fallback === undefined ? {} : { fallback }),
                      }),
                      { commandId: request.dedupeKey },
                    ),
                  ),
                );

          const view = yield* bound(toCancelError)(billing.get(ref, { atLeast: receipt }));

          return {
            cancelAtPeriodEnd: Option.getOrNull(view)?.cancelAtPeriodEnd ?? false,
            ...(request.group === undefined ? {} : { group: request.group }),
          };
        });
      });
    }),
  ),
  Layer.effect(
    Resume,
    Effect.gen(function* () {
      const subscription = yield* Subscription;
      const billing = yield* BillingState;

      return Effect.fn("Paykit.Resume")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.Resume.undo")(function* (request) {
          const receipt = yield* bound(toResumeError)(
            asSystem(
              request.group === undefined
                ? subscription.send(new ResumeCommand({ account: ref.id }), {
                    commandId: request.dedupeKey,
                  })
                : subscription.send(
                    new UncancelGroupCommand({ account: ref.id, group: request.group }),
                    {
                      commandId: request.dedupeKey,
                    },
                  ),
            ),
          );

          const view = yield* bound(toResumeError)(billing.get(ref, { atLeast: receipt }));

          return {
            cancelAtPeriodEnd: Option.getOrNull(view)?.cancelAtPeriodEnd ?? false,
            ...(request.group === undefined ? {} : { group: request.group }),
          };
        });
      });
    }),
  ),
  // The one operation binding: a tier change carries its own allowances and
  // price because `decide` is pure, and the proration is computed from the
  // standing — so the catalog and the state are read here, not carried by the
  // caller. `Preview` quotes the same plan without sending it.
  Layer.effect(
    ChangeTier,
    Effect.gen(function* () {
      const catalog = yield* CatalogService;
      const subscription = yield* Subscription;
      const entitlements = yield* Entitlements;

      return Effect.fn("Paykit.ChangeTier")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.ChangeTier.move")(function* (request) {
          const state = yield* subscription.get(ref);
          const scoped = scopeStateOf(state, request.entityId);
          const now = DateTime.makeUnsafe(yield* Clock.currentTimeMillis);

          const plan =
            state._tag === "Subscribed"
              ? planChangeTier(catalog, request.tier, scoped, now, request.price)
              : null;

          if (plan === null) {
            return yield* bound(toChangeTierError)(
              Effect.fail(new PlanNotInCatalog({ tier: request.tier })),
            );
          }

          // A bespoke set is judged by the same guard a wire caller meets, so
          // the in-process move and the Api move refuse the same things
          // (ADR 0041 §6).
          const granted = withGrants(catalog, plan.input, request.grants, request.price);
          const mismatch = granted.mismatch;

          if (mismatch !== null) {
            return yield* bound(toChangeTierError)(Effect.fail(mismatch));
          }

          const receipt = yield* bound(toChangeTierError)(
            asSystem(
              subscription.send(
                new ChangeTierCommand({
                  account: ref.id,
                  ...granted.input,
                  ...(request.entityId === undefined ? {} : { entity: request.entityId }),
                }),
                { commandId: request.dedupeKey },
              ),
            ),
          );

          // A plan move changes the entitlement view, so a caller that reads a
          // balance next must see it. The write waits for its own projection,
          // exactly as `TrackUsage` does; without this a scoped attach would
          // answer before the scope's rows existed.
          yield* bound(toChangeTierError)(entitlements.get(ref, { atLeast: receipt }));

          return { tier: request.tier, proration: plan.proration };
        });
      });
    }),
  ),
  Layer.effect(
    ScheduleTierChange,
    Effect.gen(function* () {
      const catalog = yield* CatalogService;
      const subscription = yield* Subscription;
      const billing = yield* BillingState;

      return Effect.fn("Paykit.ScheduleTierChange")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.ScheduleTierChange.schedule")(function* (request) {
          const state = yield* subscription.get(ref);

          const scheduled = scheduleTierChangeInputOf(
            catalog,
            request.tier,
            request.price === undefined && state._tag === "Subscribed"
              ? currencyOf(state)
              : undefined,
          );

          if (scheduled === null) {
            return yield* bound(toScheduleTierChangeError)(
              Effect.fail(new PlanNotInCatalog({ tier: request.tier })),
            );
          }

          const granted = withGrants(catalog, scheduled, request.grants, request.price);
          const mismatch = granted.mismatch;

          if (mismatch !== null) {
            return yield* bound(toScheduleTierChangeError)(Effect.fail(mismatch));
          }

          const receipt = yield* bound(toScheduleTierChangeError)(
            asSystem(
              subscription.send(
                new ScheduleTierChangeCommand({ ...granted.input, account: ref.id }),
                {
                  commandId: request.dedupeKey,
                },
              ),
            ),
          );

          const view = yield* bound(toScheduleTierChangeError)(
            billing.get(ref, { atLeast: receipt }),
          );

          return { pendingTier: viewTier(Option.getOrNull(view)) };
        });
      });
    }),
  ),
  Layer.effect(
    WithdrawTierChange,
    Effect.gen(function* () {
      const subscription = yield* Subscription;
      const billing = yield* BillingState;

      return Effect.fn("Paykit.WithdrawTierChange")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.WithdrawTierChange.take")(function* (request) {
          const receipt = yield* bound(toWithdrawTierChangeError)(
            asSystem(
              subscription.send(new WithdrawTierChangeCommand({ account: ref.id }), {
                commandId: request.dedupeKey,
              }),
            ),
          );

          const view = yield* bound(toWithdrawTierChangeError)(
            billing.get(ref, { atLeast: receipt }),
          );

          return { pendingTier: viewTier(Option.getOrNull(view)) };
        });
      });
    }),
  ),
  Layer.effect(
    StartTrial,
    Effect.gen(function* () {
      const catalog = yield* CatalogService;
      const subscription = yield* Subscription;
      const billing = yield* BillingState;

      return Effect.fn("Paykit.StartTrial")(function* (account) {
        const ref = Subscription.ref(account);

        return Effect.fn("Paykit.StartTrial.begin")(function* (request) {
          const grant = subscribeInputOf(catalog, request.tier, {
            ...(request.anchorTz === undefined ? {} : { anchorTz: request.anchorTz }),
            ...(request.currency === undefined ? {} : { currency: request.currency }),
          });

          if (grant === null) {
            return yield* bound(toStartTrialError)(
              Effect.fail(new PlanNotInCatalog({ tier: request.tier })),
            );
          }

          const receipt = yield* bound(toStartTrialError)(
            asSystem(
              subscription.send(
                new StartTrialCommand({
                  account: ref.id,
                  ...grant,
                  trialEndsAt: request.trialEndsAt,
                }),
                { commandId: request.dedupeKey },
              ),
            ),
          );

          const view = yield* bound(toStartTrialError)(billing.get(ref, { atLeast: receipt }));
          const standing = Option.getOrNull(view);

          return {
            tier: standing?.tier ?? request.tier,
            status: standing?.status ?? "trialing",
            trialEndsAt: standing?.trialEndsAt ?? null,
          };
        });
      });
    }),
  ),
  // The two operations a checkout page needs. Both delegate to the binding that
  // already walks the provider path, so there is one implementation of a
  // purchase and one of a quote, and this layer's job is the tag and the types.
  Layer.effect(
    Subscribe,
    Effect.gen(function* () {
      const subscribe = yield* subscribeOperation();

      return Effect.fn("Paykit.Subscribe")(function* (account) {
        return Effect.fn("Paykit.Subscribe.start")(function* (request) {
          return yield* bound(toSubscribeError)(
            subscribe({
              account,
              tier: request.tier,
              ...(request.anchorTz === undefined ? {} : { anchorTz: request.anchorTz }),
              ...(request.currency === undefined ? {} : { currency: request.currency }),
              ...(request.grants === undefined ? {} : { grants: request.grants }),
              ...(request.price === undefined ? {} : { price: request.price }),
            }),
          );
        });
      });
    }),
  ),
  Layer.effect(
    Preview,
    Effect.gen(function* () {
      const preview = yield* previewOperation();

      return Effect.fn("Paykit.Preview")(function* (account) {
        return Effect.fn("Paykit.Preview.decide")(function* (request) {
          return yield* bound(toPreviewError)(preview({ account, command: request.command }));
        });
      });
    }),
  ),
  Layer.effect(
    Portal,
    Effect.gen(function* () {
      const portal = yield* portalOperation();

      return Effect.fn("Paykit.Portal")(function* (account) {
        return Effect.fn("Paykit.Portal.open")(function* () {
          return yield* bound(toPortalError)(portal({ account }));
        });
      });
    }).pipe(
      // SAFETY: the implementation is the binding's shape; only the host runtime differs.
      Effect.map((service) => service as never),
    ),
  ),
  Layer.effect(
    SetupPayment,
    Effect.gen(function* () {
      const setupPayment = yield* setupPaymentOperation();

      return Effect.fn("Paykit.SetupPayment")(function* (account) {
        return Effect.fn("Paykit.SetupPayment.open")(function* () {
          return yield* bound(toSetupPaymentError)(setupPayment({ account }));
        });
      });
    }).pipe(
      // SAFETY: the implementation is the binding's shape; only the host runtime differs.
      Effect.map((service) => service as never),
    ),
  ),
  Layer.effect(
    ChargeProration,
    Effect.gen(function* () {
      const chargeProration = yield* chargeProrationOperation();

      return Effect.fn("Paykit.ChargeProration")(function* (account) {
        return Effect.fn("Paykit.ChargeProration.account")(function* () {
          return yield* bound(toChargeProrationError)(
            chargeProration({ account }).pipe(
              Effect.catchTag("NoProrationDue", () =>
                Effect.succeed({ outcome: "nothing" as const }),
              ),
            ),
          );
        });
      });
    }).pipe(
      // SAFETY: the implementation is the binding's shape; only the host runtime differs.
      Effect.map((service) => service as never),
    ),
  ),
  Layer.effect(
    List,
    Effect.gen(function* () {
      const list = yield* listOperation();

      return Effect.fn("Paykit.List")(function* () {
        return Effect.fn("Paykit.List.page")(function* (query) {
          return yield* bound(toListError)(list(query));
        });
      });
    }),
  ),
  Layer.effect(
    Webhook,
    Effect.gen(function* () {
      const webhook = yield* webhookOperation();

      return Effect.fn("Paykit.Webhook")(function* () {
        return Effect.fn("Paykit.Webhook.apply")(function* (event) {
          return yield* bound(toWebhookError)(webhook(event));
        });
      });
    }),
  ),
);

/**
 * Every paykit binding, implemented in the process that hosts the model.
 *
 * One layer for the whole tenant surface, because the clearance is the Api's and
 * not the operation's: a deployment that provides this layer can send exactly the
 * commands `BillingApi` serves, and nothing an operator can.
 *
 * Provide it beside the store, the catalog and the payments router. Swap it for
 * `BillingApiLayer` to host the model in a different service — no call site
 * changes.
 *
 * ### Providing the tenant surface
 * **Example:** A Worker that hosts the model
 * ```typescript
 * const World = Layer.mergeAll(
 *   BillingInProcess,
 *   catalogLayer(Catalog),
 *   paymentsRouter(provider),
 * );
 *
 * fetch: Effect.gen(function* () {
 *   const trackUsage = yield* Paykit.TrackUsage(account);
 *   yield* trackUsage({ featureId: "messages", value: 1, idempotencyKey: requestId });
 * });
 * ```
 *
 * @layer
 * @product Usage
 * @provides Paykit.TrackUsage
 */
export const BillingInProcess = Layer.mergeAll(
  BillingCore,
  BalancesLive.pipe(Layer.provide(BillingCore)),
  CustomersLive.pipe(Layer.provide(BillingCore)),
  EntitiesLive.pipe(Layer.provide(BillingCore)),
  TransferBalanceLive.pipe(Layer.provide(BillingCore)),
  AttachInProcess.pipe(Layer.provide(BillingCore)),
  UpdateInProcess.pipe(Layer.provide(BillingCore)),
  AddAddOnInProcess.pipe(Layer.provide(BillingCore)),
  MultiAttachInProcess.pipe(Layer.provide(BillingCore)),
  MultiUpdateInProcess.pipe(Layer.provide(BillingCore)),
  PreviewAttachInProcess.pipe(Layer.provide(BillingCore)),
  PreviewUpdateInProcess.pipe(Layer.provide(BillingCore)),
  // The server-expanded tenant surface the Api layer uses. A world that hosts
  // the model can serve it for a client that never sees the catalog.
  BillingCommandsLive,
);
