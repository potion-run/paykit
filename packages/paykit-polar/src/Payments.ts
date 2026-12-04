import {
  defineMoneyProvider,
  PaymentDeclined,
  type MoneyProvider,
  type PaymentError,
  type PaymentsWebhook,
  type Price,
  type PricingValue,
  type TierKind,
  type UnitPrice,
  type UsageLine,
} from "@potion.run/paykit";
import * as Output from "alchemy/Output";
import { RuntimeContext } from "alchemy/RuntimeContext";
import type * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

/** The `@potion.run/paykit-polar` bindings paykit consumes. */
export interface PolarBindings {
  readonly createCheckoutSession: (args: {
    readonly account: string;
    readonly tier: string;
    readonly productId: string;
    /** A subscription opens a period; a one-off pack is a single payment. */
    readonly kind: TierKind;
  }) => Effect.Effect<{ readonly url: string; readonly reference?: string }, PaymentError>;
  readonly createCustomerSession: (args: {
    readonly account: string;
  }) => Effect.Effect<{ readonly url: string }, PaymentError>;
  /**
   * Optional: open a hosted page where the customer adds a payment method
   * without a purchase. A caller that cannot declares no `setup` capability.
   */
  readonly createSetupSession?: (args: {
    readonly account: string;
    /** Stable across retries; a provider that can dedupe must use it. */
    readonly commandId?: string;
  }) => Effect.Effect<{ readonly url: string }, PaymentError>;
  /**
   * Optional: bill an amount on its own, which is how a mid-cycle proration is
   * collected. A merchant of record that can sell a tier can usually also open
   * a one-off charge, but not always, so the adapter declares it only when it
   * is supplied.
   */
  readonly createInvoice?: (args: {
    readonly account: string;
    readonly amount: number;
    readonly currency: string;
    /** Stable across retries; a provider that can dedupe must use it. */
    readonly commandId?: string;
  }) => Effect.Effect<{ readonly invoiceId: string }, PaymentError>;
  readonly createRefund: (args: {
    readonly chargeId: string;
    readonly amount: number;
    readonly commandId?: string;
  }) => Effect.Effect<{ readonly refundId: string }, PaymentError>;
  /**
   * Optional: set the subscription's seat count. Polar's count is one number on
   * the subscription, so the provider declares `seatScope: "subscription"`.
   */
  readonly setQuantity?: (args: {
    readonly subscription: string;
    readonly seats: number;
    readonly proration: "immediate" | "none";
    readonly commandId: string;
  }) => Effect.Effect<{ readonly invoiceId?: string }, PaymentError>;
  /**
   * Optional: report a closed period's billable units to the vendor's meters.
   * A merchant of record that can ingest usage declares it; one that cannot
   * leaves the close with `ProviderCapabilityMissing`.
   */
  readonly reportUsage?: (args: {
    readonly account: string;
    readonly periodStart: DateTime.Utc;
    readonly periodEnd: DateTime.Utc;
    readonly lines: ReadonlyArray<UsageLine>;
    readonly commandId: string;
  }) => Effect.Effect<{}, PaymentError>;
}

/**
 * A Polar product id, or the deferred handle `PolarPrices` returns while a
 * deploy is still planning. A product id is minted by Polar, so a stack can
 * only know it after the product resource applies; the provider resolves the
 * handle at the one place it is used, never at declaration time.
 */
export type PolarProductId = string | Output.Output<string>;

/** Where a tier lives in Polar, and the same price the catalog states. */
export interface PolarTier {
  readonly price: Price;
  readonly productId: PolarProductId;
  /**
   * One metered price per billable feature, embedded in the product. The deploy
   * checks each unit price against the catalog before anything is billed.
   */
  readonly usage?: Readonly<Record<string, PricingValue>>;
  /**
   * The per-seat price of the product's seat-based price. Polar's seat count is
   * subscription-wide, so a tier may map only one billable seat feature.
   */
  readonly seats?: Readonly<Record<string, UnitPrice>>;
}

export interface PaymentsPolarProps {
  /**
   * How this provider reports a payment, when the deployment has a signing
   * secret for it. `Stack` records whether one is present.
   */
  readonly webhook?: PaymentsWebhook;
  readonly bindings: PolarBindings;
  readonly tiers?: Readonly<Record<string, PolarTier>>;
}

/**
 * Resolve a tier's product handle to the id Polar's API expects.
 *
 * A hand-written config already holds the string; `PolarBilling` holds the
 * `Output` for the product its deploy created. Resolving here, at the provider
 * boundary, keeps the deploy from needing an id that does not exist yet.
 *
 * ### Resolving a provisioned product
 * **Example:** Turn the deploy's output into the id checkout sends
 * ```typescript
 * const productId = yield* resolvePolarProductId(sold.products.pro);
 * ```
 *
 * @primitive
 * @product Polar
 */
export const resolvePolarProductId = (productId: PolarProductId): Effect.Effect<string> =>
  typeof productId === "string"
    ? Effect.succeed(productId)
    : Effect.gen(function* () {
        if (!Output.isOutput(productId)) {
          return yield* Effect.die("a Polar productId must be a string or an Output");
        }

        // The accessor reads the applied product from the ambient runtime
        // context. Asking for the context optionally keeps the `Payments` port
        // free of a requirement; a provider created by `PolarBilling` is used
        // in the deployment, where that context exists.
        const context = yield* Effect.serviceOption(RuntimeContext);

        if (Option.isNone(context)) {
          return yield* Effect.die("a deferred Polar productId needs a runtime context");
        }

        // Yielding an Output binds it to the context and hands back the
        // accessor that reads the applied resource's attribute. Alchemy leaves
        // an Output's `Req` as `any`, so name the context it actually needs.
        // SAFETY: Alchemy leaves an Output's requirement as `any`; this names the runtime context the output needs.
        const deferred = productId as Output.Output<string, RuntimeContext>;

        return yield* Effect.gen(function* () {
          const read = yield* deferred;

          return yield* read;
        }).pipe(Effect.provideService(RuntimeContext, context.value));
      });

/**
 * A Polar merchant of record. It owns tax, receipts and the portal; paykit
 * still owns the entitlement. Polar embeds prices in products, so the handle
 * is a product, never a separate price.
 *
 * It implements no `charge`: `createInvoice` finalizes an order, which is
 * itself an off-session attempt on the saved method, and a second way to take
 * one payment would be a second spelling of the same capability.
 */
export const PaymentsPolar = (props: PaymentsPolarProps): MoneyProvider<"merchant_of_record"> => {
  const bindings = props.bindings;

  return defineMoneyProvider({
    name: "polar",
    kind: "merchant_of_record",
    ...(props.tiers === undefined ? {} : { tiers: props.tiers }),
    seatScope: "subscription",
    operations: {
      createCheckout: ({ account, tier, kind }) => {
        const mapped = props.tiers?.[tier];

        if (mapped === undefined) {
          return Effect.fail(
            new PaymentDeclined({
              provider: "polar",
              code: "product_not_configured",
              message: `no Polar product for ${tier}`,
            }),
          );
        }

        return Effect.gen(function* () {
          return yield* bindings.createCheckoutSession({
            account,
            tier,
            productId: yield* resolvePolarProductId(mapped.productId),
            kind,
          });
        });
      },
      refund: ({ chargeId, amount, commandId }) =>
        bindings.createRefund({
          chargeId,
          amount,
          ...(commandId === undefined ? {} : { commandId }),
        }),
      createPortal: ({ account }) => bindings.createCustomerSession({ account }),
      ...(bindings.createInvoice === undefined
        ? {}
        : {
            createInvoice: ({ account, amount, currency, commandId }) =>
              bindings.createInvoice!({
                account,
                amount,
                currency,
                ...(commandId === undefined ? {} : { commandId }),
              }),
          }),
      ...(bindings.createSetupSession === undefined
        ? {}
        : {
            setupPayment: ({ account, commandId }) =>
              bindings.createSetupSession!({
                account,
                ...(commandId === undefined ? {} : { commandId }),
              }),
          }),
      ...(bindings.setQuantity === undefined
        ? {}
        : {
            setQuantity: ({ subscription, quantity, proration, commandId }) =>
              bindings.setQuantity!({
                subscription,
                seats: quantity,
                proration,
                commandId,
              }),
          }),
      ...(bindings.reportUsage === undefined
        ? {}
        : { reportUsage: (args) => bindings.reportUsage!(args) }),
    },
    ...(props.webhook === undefined ? {} : { webhook: props.webhook }),
  });
};
