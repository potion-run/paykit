import {
  asPricing,
  defineMoneyProvider,
  PaymentDeclined,
  soleUnitPriceOf,
  type MoneyProvider,
  type PaymentError,
  type PaymentsWebhook,
  type Price,
  type PricedTier,
  type Pricing,
  type PricingValue,
  type TierKind,
  type UnitPrice,
  type UsageLine,
} from "@potion.run/paykit";
import type * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

/** The Stripe calls this adapter consumes, supplied by a vendor package. */
export interface StripeBindings {
  readonly createCheckoutSession: (args: {
    readonly account: string;
    readonly tier: string;
    /** The base price first, then one metered price per billable feature. */
    readonly priceIds: ReadonlyArray<string>;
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
   * Optional: resolve a tier's `lookupKey` to the price that answers for it
   * right now. Required to configure a tier by key instead of by id.
   */
  readonly resolvePrice?: (lookupKey: string) => Effect.Effect<string, PaymentError>;
  /**
   * Optional: bill an amount on its own, which is how a mid-cycle proration is
   * collected. A caller that cannot bill an amount on its own declares no
   * `invoice` capability.
   */
  readonly createInvoice?: (args: {
    readonly account: string;
    readonly amount: number;
    readonly currency: string;
    /** Stable across retries; a provider that can dedupe must use it. */
    readonly commandId?: string;
  }) => Effect.Effect<{ readonly invoiceId: string }, PaymentError>;
  /** Optional: a caller that cannot refund declares no `refund` capability. */
  readonly createRefund?: (args: {
    readonly chargeId: string;
    readonly amount: number;
    /** Stable across retries; a provider that can dedupe must use it. */
    readonly commandId?: string;
  }) => Effect.Effect<{ readonly refundId: string }, PaymentError>;
  /**
   * Optional: take an amount from the customer's saved method, off-session.
   * A caller that cannot declares no `charge` capability, and the auto top-up
   * falls back to `createInvoice`.
   */
  readonly charge?: (args: {
    readonly account: string;
    readonly amount: number;
    readonly currency: string;
    /** Stable across retries; a provider that can dedupe must use it. */
    readonly commandId?: string;
  }) => Effect.Effect<{ readonly chargeId: string }, PaymentError>;
  /**
   * Optional: set a subscription item's quantity. A caller that cannot declares
   * no `quantity` capability, and a seat change stays a local proration.
   */
  readonly setQuantity?: (args: {
    readonly subscription: string;
    readonly priceId: string;
    readonly quantity: number;
    readonly proration: "immediate" | "none";
    readonly commandId: string;
  }) => Effect.Effect<{ readonly invoiceId?: string }, PaymentError>;
  /**
   * Optional: report a closed period's billable units to the vendor's meters.
   * A caller that cannot report declares no `usage` capability, and a close
   * that needs one fails with `ProviderCapabilityMissing`.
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
 * Where a tier lives in Stripe, and the same price the catalog states.
 *
 * A tier is configured by one of two handles. A `priceId` is what a dashboard
 * gives you; a `lookupKey` is what this library creates and what survives a
 * restore, because it names the tier rather than one price object. With a key,
 * the provider resolves it to whichever price currently answers for that tier,
 * so a catalog price change needs no config change.
 */
export type StripeUsagePrice =
  | UnitPrice
  | Pricing
  | {
      /** What one billable unit costs, for a one-rate price. */
      readonly unitPrice?: UnitPrice;
      /** The full pricing, for a package or a band ladder. */
      readonly pricing?: Pricing;
      readonly priceId?: string;
      readonly lookupKey?: string;
    };

/** Read a usage mapping in any of the forms the provider config accepts. */
const pricingOfUsage = (usage: StripeUsagePrice): Pricing => {
  if ("pricing" in usage && usage.pricing !== undefined) return usage.pricing;

  if ("unitPrice" in usage && usage.unitPrice !== undefined) {
    return { _tag: "unit", unitPrice: usage.unitPrice };
  }

  // SAFETY: after the `pricing` and `unitPrice` checks, the remaining usage is the one-rate input shape.
  return asPricing(usage as PricingValue);
};

/** The handle a checkout needs, when the usage mapping states one. */
const handleOf = (
  usage: StripeUsagePrice,
): { readonly priceId?: string; readonly lookupKey?: string } =>
  "priceId" in usage || "lookupKey" in usage
    ? {
        ...("priceId" in usage && usage.priceId !== undefined ? { priceId: usage.priceId } : {}),
        ...("lookupKey" in usage && usage.lookupKey !== undefined
          ? { lookupKey: usage.lookupKey }
          : {}),
      }
    : {};

export interface StripeTier {
  readonly price: Price;
  readonly priceId?: string;
  readonly lookupKey?: string;
  /**
   * One metered price per billable feature. The price is created by
   * `StripePrices`; a tier with a postpaid allowance must map every feature so
   * the checkout attaches the meter rather than billing only locally.
   */
  readonly usage?: Readonly<Record<string, StripeUsagePrice>>;
  /**
   * One recurring seat price per non-consumable feature. The subscription item
   * quantity is what `SetQuantity` updates; the price is what the vendor
   * invoices.
   */
  readonly seats?: Readonly<Record<string, StripeUsagePrice>>;
}

export interface PaymentsStripeProps {
  /**
   * How this provider reports a payment, when the deployment has a signing
   * secret for it. `Stack` records whether one is present.
   */
  readonly webhook?: PaymentsWebhook;
  readonly bindings: StripeBindings;
  readonly tiers?: Readonly<Record<string, StripeTier>>;
}

/** The one-unit price of each seat mapping that states one, by feature. */
const seatPricesOf = (seats: Readonly<Record<string, StripeUsagePrice>>) => {
  const prices: Record<string, UnitPrice> = {};

  for (const [feature, seat] of Object.entries(seats)) {
    const sole = soleUnitPriceOf(pricingOfUsage(seat));

    if (sole !== null) prices[feature] = sole;
  }

  return prices;
};

/**
 * The catalog-price view of a Stripe tier map: what the deploy compares with
 * the catalog, and what the descriptor records. The Stripe handles stay in the
 * tier map, because they are the vendor's and never reach the model.
 */
const declaredTiers = (
  tiers: Readonly<Record<string, StripeTier>> | undefined,
): Readonly<Record<string, PricedTier>> =>
  Object.fromEntries(
    Object.entries(tiers ?? {}).map(([tier, mapped]) => {
      const seats = mapped.seats === undefined ? {} : seatPricesOf(mapped.seats);

      return [
        tier,
        {
          price: mapped.price,
          ...(mapped.usage === undefined
            ? {}
            : {
                usage: Object.fromEntries(
                  Object.entries(mapped.usage).map(([feature, usage]) => [
                    feature,
                    pricingOfUsage(usage),
                  ]),
                ),
              }),
          ...(Object.keys(seats).length === 0 ? {} : { seats }),
        } satisfies PricedTier,
      ];
    }),
  );

/**
 * A Stripe processor. It moves money; paykit keeps the entitlement. The price
 * the catalog states is the price Stripe charges, checked by `Stack`.
 *
 * The tier map is the only Stripe-specific declaration: a catalog price and the
 * handle Stripe sells it by. Everything else is the port, so `defineMoneyProvider`
 * derives the capabilities from the bindings this adapter was given and refuses
 * the ones it was not.
 */
export const PaymentsStripe = (props: PaymentsStripeProps): MoneyProvider<"processor"> => {
  const bindings = props.bindings;

  return defineMoneyProvider({
    name: "stripe",
    kind: "processor",
    tiers: declaredTiers(props.tiers),
    seatScope: "feature",
    operations: {
      createCheckout: ({ account, tier, kind }) => {
        const mapped = props.tiers?.[tier];

        if (mapped === undefined) {
          return Effect.fail(
            new PaymentDeclined({
              provider: "stripe",
              code: "price_not_configured",
              message: `no Stripe price for ${tier}`,
            }),
          );
        }

        // The base price and every metered price are line items on the same
        // subscription. Without the metered prices, a meter event has no price
        // to charge and the vendor invoice would omit the usage.
        const handles: ReadonlyArray<{ readonly priceId?: string; readonly lookupKey?: string }> = [
          mapped,
          ...Object.values(mapped.usage ?? {}).map(handleOf),
        ];

        return Effect.forEach(
          handles,
          (handle): Effect.Effect<string, PaymentError> => {
            if (handle.priceId !== undefined) return Effect.succeed(handle.priceId);

            // Configured by key: ask Stripe which price answers for the tier
            // now, so a replaced price needs no config change.
            if (handle.lookupKey !== undefined && bindings.resolvePrice !== undefined) {
              return bindings.resolvePrice(handle.lookupKey);
            }

            return Effect.fail(
              new PaymentDeclined({
                provider: "stripe",
                code: "price_not_configured",
                message: `tier ${tier} has a price with no priceId and no resolvable lookupKey`,
              }),
            );
          },
          { concurrency: 1 },
        ).pipe(
          Effect.flatMap((priceIds) =>
            bindings.createCheckoutSession({ account, tier, priceIds, kind }),
          ),
        );
      },
      createPortal: ({ account }) => bindings.createCustomerSession({ account }),
      ...(bindings.createSetupSession === undefined
        ? {}
        : {
            setupPayment: ({ account, commandId }) =>
              bindings.createSetupSession!({
                account,
                ...(commandId === undefined ? {} : { commandId }),
              }),
          }),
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
      ...(bindings.charge === undefined
        ? {}
        : {
            charge: ({ account, amount, currency, commandId }) =>
              bindings.charge!({
                account,
                amount,
                currency,
                ...(commandId === undefined ? {} : { commandId }),
              }),
          }),
      ...(bindings.createRefund === undefined
        ? {}
        : {
            refund: ({ chargeId, amount, commandId }) =>
              bindings.createRefund!({
                chargeId,
                amount,
                ...(commandId === undefined ? {} : { commandId }),
              }),
          }),
      ...(bindings.setQuantity === undefined
        ? {}
        : {
            setQuantity: ({ subscription, tier, feature, quantity, proration, commandId }) => {
              const seat = props.tiers?.[tier]?.seats?.[feature];

              if (seat === undefined) {
                return Effect.fail(
                  new PaymentDeclined({
                    provider: "stripe",
                    code: "price_not_configured",
                    message: `no Stripe seat price for ${tier}/${feature}`,
                  }),
                );
              }

              const handle = handleOf(seat);

              const price =
                handle.priceId !== undefined
                  ? Effect.succeed(handle.priceId)
                  : handle.lookupKey !== undefined && bindings.resolvePrice !== undefined
                    ? bindings.resolvePrice(handle.lookupKey)
                    : Effect.fail(
                        new PaymentDeclined({
                          provider: "stripe",
                          code: "price_not_configured",
                          message: `seat ${tier}/${feature} has no priceId and no resolvable lookupKey`,
                        }),
                      );

              return price.pipe(
                Effect.flatMap((priceId) =>
                  bindings.setQuantity!({
                    subscription,
                    priceId,
                    quantity,
                    proration,
                    commandId,
                  }),
                ),
              );
            },
          }),
      ...(bindings.reportUsage === undefined
        ? {}
        : { reportUsage: (args) => bindings.reportUsage!(args) }),
    },
    ...(props.webhook === undefined ? {} : { webhook: props.webhook }),
  });
};
