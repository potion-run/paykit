import * as Domain from "@alchemy.run/domain";
import type * as Output from "alchemy/Output";
import type { RuntimeContext } from "alchemy/RuntimeContext";
import * as Context from "effect/Context";
import type * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import type * as Scope from "effect/Scope";
import { UnitPrice } from "./Allowance.ts";
import { Pricing, asPricing, soleUnitPriceOf, type PricingValue } from "./Pricing.ts";
import { Price, TierKind } from "./Tier.ts";
import type { PaymentsWebhook } from "./Webhooks.ts";

/**
 * One line of a usage report: the billable units a closed period recorded at
 * one price. A period can have several lines for one feature, because a
 * standing's unit price may change mid-period, and the vendor has to price each
 * unit at the price it was recorded at.
 */
export const UsageLine = Schema.Struct({
  feature: Schema.String,
  unitPrice: UnitPrice,
  quantity: Schema.Int.pipe(Schema.check(Schema.isGreaterThan(0))),
});

export type UsageLine = typeof UsageLine.Type;

/** A provider did not implement the operation a binding asked for. */
export class ProviderCapabilityMissing extends Schema.TaggedError<ProviderCapabilityMissing>()(
  "ProviderCapabilityMissing",
  {
    provider: Schema.String,
    op: Schema.String,
  },
) {
  override get message() {
    return `Provider '${this.provider}' does not implement ${this.op}`;
  }
}

/** The vendor refused a money operation. */
export class PaymentDeclined extends Schema.TaggedError<PaymentDeclined>()("PaymentDeclined", {
  provider: Schema.String,
  code: Schema.String,
  message: Schema.String,
}) {}

/** The only errors a `Payments` operation may return. */
export type PaymentError = ProviderCapabilityMissing | PaymentDeclined;

/** The optional surface a provider may add to the required port. */
export const PaymentCapability = Schema.Literals([
  "checkout",
  "invoice",
  /**
   * Take an amount from the customer's saved method, without a checkout and
   * without the vendor's collection schedule. An auto top-up prefers it and
   * falls back to `invoice`; a dunning retry requires it.
   */
  "charge",
  "refund",
  "portal",
  "usage",
  /**
   * Open a hosted page where the customer adds a payment method without a
   * purchase. A provider that cannot declares no `setup`, and asking for one is
   * `ProviderCapabilityMissing` rather than a URL that cannot take a card.
   */
  "setup",
  /**
   * Set a subscription item's quantity, which is how a seat change reaches the
   * vendor's next invoice. A provider that cannot declares no `quantity`, and
   * the seat change stays a local proration for `ChargeQuantityProration`.
   */
  "quantity",
]);

export type PaymentCapability = typeof PaymentCapability.Type;

export const PaymentCapabilities = Schema.Array(PaymentCapability);

/**
 * The money plane as a port. The required surface is what every provider can
 * do: sell through a purchase path and refund. The rest is declared by the
 * provider and surfaced as capabilities.
 */
export const Payments = Domain.ExternalSystem("Payments", {
  createCheckout: {
    args: { account: Schema.String, tier: Schema.String, kind: TierKind },
    success: {
      url: Schema.String,
      /**
       * The vendor's own id for the checkout session, when it can name one. It
       * is what a webhook completion quotes back to find the terms that were
       * sold (ADR 0044 §1); a provider that cannot name one omits it.
       */
      reference: Schema.optionalKey(Schema.String),
    },
    error: [ProviderCapabilityMissing, PaymentDeclined],
  },
  createInvoice: {
    args: {
      account: Schema.String,
      amount: Schema.Int,
      currency: Schema.String,
      /**
       * Idempotency key for the charge. A provider that supports one returns the
       * invoice it already opened when the same key is sent again, so a retry
       * after a crash is not a second invoice. Optional because a manual invoice
       * or a vendor with no idempotency contract cannot honor one.
       */
      commandId: Schema.optionalKey(Schema.String),
    },
    success: { invoiceId: Schema.String },
    error: [ProviderCapabilityMissing, PaymentDeclined],
  },
  charge: {
    args: {
      account: Schema.String,
      amount: Schema.Int,
      currency: Schema.String,
      /** The same idempotency key the invoice would have used: the crossing. */
      commandId: Schema.optionalKey(Schema.String),
    },
    success: { chargeId: Schema.String },
    error: [ProviderCapabilityMissing, PaymentDeclined],
  },
  refund: {
    args: {
      chargeId: Schema.String,
      amount: Schema.Int,
      /**
       * Idempotency key for the refund: the operator's dedupe key, so a retry
       * is the refund the provider already took rather than a second one.
       */
      commandId: Schema.optionalKey(Schema.String),
    },
    success: { refundId: Schema.String },
    error: [ProviderCapabilityMissing, PaymentDeclined],
  },
  createPortal: {
    args: { account: Schema.String },
    success: { url: Schema.String },
    error: [ProviderCapabilityMissing, PaymentDeclined],
  },
  setupPayment: {
    args: {
      account: Schema.String,
      /** Idempotency key for the session, when the provider supports one. */
      commandId: Schema.optionalKey(Schema.String),
    },
    success: { url: Schema.String },
    error: [ProviderCapabilityMissing, PaymentDeclined],
  },
  setQuantity: {
    args: {
      account: Schema.String,
      /** The vendor subscription the quantity belongs to. */
      subscription: Schema.String,
      /** The tier the seat price belongs to. */
      tier: Schema.String,
      /** The non-consumable feature whose quantity changed. */
      feature: Schema.String,
      /** The total quantity to hold, including the free grant. */
      quantity: Schema.Int.pipe(Schema.check(Schema.isGreaterThanOrEqualTo(0))),
      /**
       * What the vendor does with the difference: `immediate` invoices the
       * proration now, `none` lets the next period bill the new quantity.
       */
      proration: Schema.Literals(["immediate", "none"]),
      /** Idempotency key: the quantity change, so a retry is one update. */
      commandId: Schema.String,
    },
    success: {
      /** The invoice the vendor opened for an immediate proration, when it did. */
      invoiceId: Schema.optionalKey(Schema.String),
    },
    error: [ProviderCapabilityMissing, PaymentDeclined],
  },
  reportUsage: {
    args: {
      account: Schema.String,
      /** The closed period the quantities belong to. */
      periodStart: Schema.DateTimeUtc,
      periodEnd: Schema.DateTimeUtc,
      /** The billable units, one line per price they were recorded at. */
      lines: Schema.Array(UsageLine),
      /** Idempotency key: the closing period, so a redelivery is the same report. */
      commandId: Schema.String,
    },
    success: {},
    error: [ProviderCapabilityMissing, PaymentDeclined],
  },
});

/** What `yield* Payments` gives a binding. */
export interface PaymentsService {
  readonly createCheckout: (args: {
    readonly account: string;
    readonly tier: string;
    /** A subscription opens a period; a one-off pack is a single payment. */
    readonly kind: TierKind;
  }) => Effect.Effect<
    { readonly url: string; readonly reference?: string },
    PaymentError,
    RuntimeContext
  >;
  readonly createInvoice: (args: {
    readonly account: string;
    readonly amount: number;
    readonly currency: string;
    /** Stable across retries; a provider that can dedupe must use it. */
    readonly commandId?: string;
  }) => Effect.Effect<{ readonly invoiceId: string }, PaymentError, RuntimeContext>;
  readonly charge: (args: {
    readonly account: string;
    readonly amount: number;
    readonly currency: string;
    /** Stable across retries; a provider that can dedupe must use it. */
    readonly commandId?: string;
  }) => Effect.Effect<{ readonly chargeId: string }, PaymentError, RuntimeContext>;
  readonly refund: (args: {
    readonly chargeId: string;
    readonly amount: number;
    /** Stable across retries; a provider that can dedupe must use it. */
    readonly commandId?: string;
  }) => Effect.Effect<{ readonly refundId: string }, PaymentError, RuntimeContext>;
  readonly createPortal: (args: {
    readonly account: string;
  }) => Effect.Effect<{ readonly url: string }, PaymentError, RuntimeContext>;
  readonly setupPayment: (args: {
    readonly account: string;
    /** Stable across retries; a provider that can dedupe must use it. */
    readonly commandId?: string;
  }) => Effect.Effect<{ readonly url: string }, PaymentError, RuntimeContext>;
  readonly reportUsage: (args: {
    readonly account: string;
    readonly periodStart: DateTime.Utc;
    readonly periodEnd: DateTime.Utc;
    /** The billable units, one line per price they were recorded at. */
    readonly lines: ReadonlyArray<UsageLine>;
    readonly commandId: string;
  }) => Effect.Effect<{}, PaymentError, RuntimeContext>;
  readonly setQuantity: (args: {
    readonly account: string;
    /** The vendor subscription the quantity belongs to. */
    readonly subscription: string;
    readonly tier: string;
    readonly feature: string;
    /** The total quantity to hold, including the free grant. */
    readonly quantity: number;
    /** `immediate` invoices the difference; `none` bills it next period. */
    readonly proration: "immediate" | "none";
    /** Stable across retries; a provider that can dedupe must use it. */
    readonly commandId: string;
  }) => Effect.Effect<{ readonly invoiceId?: string }, PaymentError, RuntimeContext>;
}

/** The provider behind the `Payments` service: its name and declared ops. */
export class PaymentsProvider extends Context.Service<
  PaymentsProvider,
  {
    readonly name: string;
    readonly capabilities: ReadonlySet<PaymentCapability>;
  }
>()("paykit/PaymentsProvider") {}

/** A provider is a processor or a merchant of record, or an honest fake. */
export const MoneyProviderKind = Schema.Literals([
  "processor",
  "merchant_of_record",
  "manual",
  "memory",
]);

export type MoneyProviderKind = typeof MoneyProviderKind.Type;

/**
 * The layer a provider's `payments` field carries: the `Payments` port, built
 * from the provider's own props. Spelling out the parameters matters — a bare
 * `ReturnType<typeof Payments.toLayer>` leaves them `unknown`, which then leaks
 * `unknown` into every requirement of the stack that merges the provider.
 */
export type PaymentsLayer = ReturnType<typeof Payments.toLayer<never, never>>;

/**
 * One provider's `Payments` port, built into a context. A world builds each
 * provider's layer once, so a command provides the context it resolved instead
 * of building a layer per call.
 */
export type PaymentsContext = Context.Context<Layer.Success<PaymentsLayer>>;

/**
 * What `Paykit.<Provider>()` returns: a name, a kind, its ops, its webhook and
 * the adapter.
 *
 * Not `Provider` — Alchemy owns that word for the service that reconciles a
 * resource (`alchemy/Provider`), and the two live in the same file here
 * (`BillingStack.resource.ts`). This is the money plane's provider: a value the
 * catalog is checked against and the router dispatches to, never a lifecycle.
 */
export interface MoneyProvider<Kind extends MoneyProviderKind = MoneyProviderKind> {
  /**
   * What this provider is called in `refs`, and how a router finds it. Stable:
   * an account's vendor references are keyed by it, so renaming one orphans
   * every standing it described.
   */
  readonly name: string;
  readonly kind: Kind;
  readonly capabilities: ReadonlySet<PaymentCapability>;
  readonly payments: PaymentsLayer;
  /** The provider's price handle per tier. The catalog stays provider-free. */
  readonly prices?: Readonly<Record<string, Price>>;
  /**
   * What the provider charges per billable unit, per tier and feature. Kept for
   * a one-rate price; a
   * provider that can hold a ladder states the whole pricing there instead.
   */
  readonly unitPrices?: UnitPriceMap;
  /**
   * The full pricing a provider holds per billable feature: one rate, a package
   * or a band ladder. The deploy compares it with the catalog's `pricingOf`; a
   * disagreement is a refusal, never a runtime conversion.
   */
  readonly usagePrices?: UsagePricingMap;
  /**
   * What the provider charges per seat, per tier and feature. A provider that
   * declares `quantity` must map every billable seat; a disagreement is a
   * deploy refusal, like a unit price.
   */
  readonly seatPrices?: UnitPriceMap;
  /**
   * Whether the vendor's seat count is per feature or per subscription. A
   * subscription-wide count can only own one seat feature per tier; Stripe's
   * subscription items are per feature, Polar's `seats` is one number.
   */
  readonly seatScope?: "feature" | "subscription";
  /**
   * How this provider reports a payment, when it can. A provider that sells a
   * priced tier but cannot say it was paid leaves the account waiting for a
   * webhook that never comes; carrying the decoder here keeps the secret and
   * the tier mapping to one config.
   */
  readonly webhook?: PaymentsWebhook;
}

/**
 * A provider the deploy provisioned, with the delivery destination it owns.
 *
 * `StripeBilling` and `PolarBilling` both return this shape: the provider the
 * catalog is validated against, plus the endpoint whose signing secret the
 * Worker's environment receives. A third vendor's `*Billing` is the same
 * contract, so swapping the provider package is a change of one import and a
 * change of the environment, not a change of the deployment.
 */
export interface BillingVendor<
  Kind extends MoneyProviderKind = MoneyProviderKind,
> extends MoneyProvider<Kind> {
  /** The delivery destination this deploy reconciled, and the secret it minted. */
  readonly webhookEndpoint: {
    /**
     * The endpoint resource the deploy owns. Absent when the deployment supplied
     * the secret and manages the endpoint by hand.
     */
    readonly resource: unknown;
    /** The signing secret the Worker verifies deliveries with. */
    readonly secret: Output.Output<Redacted.Redacted<string>, never>;
  };
}

/** A provider's unit prices, keyed by tier and then by feature. */
export type UnitPriceMap = Readonly<Record<string, Readonly<Record<string, UnitPrice>>>>;

/** A provider's full usage pricings, keyed by tier and then by feature. */
export type UsagePricingMap = Readonly<Record<string, Readonly<Record<string, Pricing>>>>;

/**
 * The capability each operation of the port declares. A provider that
 * implements the operation declares the capability; one that does not is
 * refused by name.
 */
export const PROVIDER_CAPABILITY = {
  /** Opens a hosted purchase path: a checkout session. */
  createCheckout: "checkout",
  /** Bills an amount on its own: an invoice or a one-off order. */
  createInvoice: "invoice",
  /** Takes an amount from the saved method, off the vendor's schedule. */
  charge: "charge",
  /** Reverses a charge, fully or partially. */
  refund: "refund",
  /** Opens the vendor's own customer portal. */
  createPortal: "portal",
  /** Opens a page that adds a payment method without a purchase. */
  setupPayment: "setup",
  /** Reports a closed period's billable units to the vendor's meter. */
  reportUsage: "usage",
  /** Sets a subscription item's quantity. */
  setQuantity: "quantity",
} as const satisfies Record<keyof PaymentsService, PaymentCapability>;

/** One operation of the port, by the capability it declares. */
export type PaymentOperation = keyof typeof PROVIDER_CAPABILITY;

/**
 * The operations in the order their capabilities are declared. A provider's
 * capability set is a fold over the present operations in this order, so two
 * providers that implement the same operations declare the same set.
 */
const OPERATIONS: ReadonlyArray<PaymentOperation> = [
  "createCheckout",
  "createInvoice",
  "charge",
  "refund",
  "createPortal",
  "setupPayment",
  "reportUsage",
  "setQuantity",
];

/**
 * The operations a provider implements. An absent one is a capability it does
 * not declare, and asking for it is `ProviderCapabilityMissing` rather than a
 * silent no-op.
 */
export type ProviderOperations = Partial<Pick<PaymentsService, PaymentOperation>>;

/** One tier as a provider charges it: the catalog price, its usage and its seats. */
export interface PricedTier {
  /** The catalog price the provider charges for the tier itself. */
  readonly price: Price;
  /** What the provider charges per billable feature, in any accepted pricing form. */
  readonly usage?: Readonly<Record<string, PricingValue>>;
  /** What the provider charges per seat, per billable feature. */
  readonly seats?: Readonly<Record<string, UnitPrice>>;
}

/** The price maps a provider declares, from its tier → catalog-price mapping. */
type DeclaredPrices = Pick<MoneyProvider, "prices" | "unitPrices" | "usagePrices" | "seatPrices">;

/**
 * Read a provider's declared prices. A tier's price is what the deploy compares
 * with the catalog; a usage line contributes a unit price only where the
 * pricing is one rate, because a package or a ladder has no single number.
 */
const declaredPrices = (tiers: Readonly<Record<string, TierPrice>>): DeclaredPrices => {
  const prices: Record<string, Price> = {};
  const unitPrices: Record<string, Record<string, UnitPrice>> = {};
  const usagePrices: Record<string, Record<string, Pricing>> = {};
  const seatPrices: Record<string, Record<string, UnitPrice>> = {};

  for (const [tier, value] of Object.entries(tiers)) {
    const mapped = normalizeTierPrice(value);
    prices[tier] = mapped.price;

    for (const [feature, usage] of Object.entries(mapped.usage)) {
      const pricing = asPricing(usage);
      (usagePrices[tier] ??= {})[feature] = pricing;
      const sole = soleUnitPriceOf(pricing);

      if (sole !== null) (unitPrices[tier] ??= {})[feature] = sole;
    }

    if (Object.keys(mapped.seats).length > 0) seatPrices[tier] = { ...mapped.seats };
  }

  return {
    ...(Object.keys(prices).length === 0 ? {} : { prices }),
    ...(Object.keys(unitPrices).length === 0 ? {} : { unitPrices }),
    ...(Object.keys(usagePrices).length === 0 ? {} : { usagePrices }),
    ...(Object.keys(seatPrices).length === 0 ? {} : { seatPrices }),
  };
};

/**
 * A tier's price in a vendor's config: the catalog price itself, or the price
 * with how the vendor sells it and the meters it carries.
 *
 * The two forms are the same declaration, because a free tier with no usage
 * and a metered tier with seats are both "a tier and its meters". A vendor's
 * own handle (a lookup key, a product id) stays in the vendor's tier map.
 */
export type TierPrice =
  | Price
  | {
      /** The catalog price the tier is sold at. */
      readonly price: Price;
      /** How the vendor sells it. A subscription unless stated. */
      readonly kind?: TierKind;
      /** One unit price per billable feature. */
      readonly usage?: Readonly<Record<string, PricingValue>>;
      /** One per-seat price per non-consumable feature. */
      readonly seats?: Readonly<Record<string, UnitPrice>>;
    };

/** One tier's declaration, read in either accepted form. */
export interface NormalizedTierPrice extends PricedTier {
  /** How the vendor sells the tier. */
  readonly kind: TierKind;
  /** The usage pricings, an empty map when the tier states none. */
  readonly usage: Readonly<Record<string, PricingValue>>;
  /** The seat prices, an empty map when the tier states none. */
  readonly seats: Readonly<Record<string, UnitPrice>>;
}

/**
 * Read a tier price in either form the deploy accepts. Pure, so a deploy maps
 * a price the same way every time.
 *
 * ### Reading a tier's price
 * **Example:** The shorthand and the full form agree
 * ```ts
 * const pro = normalizeTierPrice({ price: proPrice, usage: { messages: messagePrice } });
 * const free = normalizeTierPrice(freePrice);
 *
 * // `pro.kind` and `free.kind` are both "subscription", and each usage map is
 * // present even when the tier states none.
 * ```
 *
 * @primitive
 */
export const normalizeTierPrice = (value: TierPrice): NormalizedTierPrice =>
  "price" in value
    ? {
        price: value.price,
        kind: value.kind ?? "subscription",
        usage: value.usage ?? {},
        seats: value.seats ?? {},
      }
    : { price: value, kind: "subscription", usage: {}, seats: {} };

/** What `defineMoneyProvider` needs: a name, a kind, and the operations it implements. */
export interface MoneyProviderOptions<Kind extends MoneyProviderKind = MoneyProviderKind> {
  /**
   * What this provider is called in `refs`, and how the router finds it. Stable:
   * an account's vendor references are keyed by it.
   */
  readonly name: string;
  /** A processor, a merchant of record, or an honest fake. */
  readonly kind: Kind;
  /**
   * The operations this provider implements. The present ones are the
   * capabilities it declares; an absent one answers `ProviderCapabilityMissing`.
   */
  readonly operations: ProviderOperations;
  /** Tier → the price the catalog states and how the vendor charges it. */
  readonly tiers?: Readonly<Record<string, PricedTier>>;
  /**
   * Whether the vendor's quantity is per feature or per subscription. Read only
   * when `setQuantity` is implemented, because only then does it mean anything.
   */
  readonly seatScope?: MoneyProvider["seatScope"];
  /** How this provider reports a payment, when it can. */
  readonly webhook?: PaymentsWebhook;
}

/**
 * Build a `MoneyProvider` from the operations a vendor implements.
 *
 * The declaration is the implementation: a present operation is a capability
 * the provider declares, and an absent one is a typed `ProviderCapabilityMissing`
 * rather than a stub that quietly does nothing. The layer, the `PaymentsProvider`
 * name and the price maps the deploy compares with the catalog are built here
 * once, so a vendor package writes only the calls it makes and a third provider
 * does not re-derive what every provider has in common.
 *
 * ### Declaring a provider
 * **Example:** Two operations and a price
 * ```ts
 * const acme = defineMoneyProvider({
 *   name: "acme",
 *   kind: "processor",
 *   operations: {
 *     createCheckout: ({ account, tier }) => acme.checkout({ account, tier }),
 *     refund: ({ chargeId, amount }) => acme.refund({ chargeId, amount }),
 *   },
 *   tiers: { pro: { price: proPrice } },
 * });
 *
 * // `acme.capabilities` is `new Set(["checkout", "refund"])`, `acme.prices`
 * // is `{ pro: proPrice }`, and `Deploy.BillingStack(…, { money: [acme] })`
 * // refuses a catalog that prices any other tier.
 * ```
 *
 * @primitive
 */
export const defineMoneyProvider = <Kind extends MoneyProviderKind>(
  options: MoneyProviderOptions<Kind>,
): MoneyProvider<Kind> => {
  const { name, operations } = options;

  const missing = (op: PaymentOperation) =>
    Effect.fail(new ProviderCapabilityMissing({ provider: name, op }));

  const service: PaymentsService = {
    createCheckout: operations.createCheckout ?? (() => missing("createCheckout")),
    createInvoice: operations.createInvoice ?? (() => missing("createInvoice")),
    charge: operations.charge ?? (() => missing("charge")),
    refund: operations.refund ?? (() => missing("refund")),
    createPortal: operations.createPortal ?? (() => missing("createPortal")),
    setupPayment: operations.setupPayment ?? (() => missing("setupPayment")),
    reportUsage: operations.reportUsage ?? (() => missing("reportUsage")),
    setQuantity: operations.setQuantity ?? (() => missing("setQuantity")),
  };

  const capabilities: ReadonlySet<PaymentCapability> = new Set(
    OPERATIONS.flatMap((op) => (operations[op] === undefined ? [] : [PROVIDER_CAPABILITY[op]])),
  );

  const payments = Layer.merge(
    Payments.toLayer(Effect.succeed(service)),
    Layer.succeed(PaymentsProvider, { name, capabilities }),
  );

  return {
    name,
    kind: options.kind,
    capabilities,
    payments,
    ...declaredPrices(options.tiers ?? {}),
    ...(operations.setQuantity === undefined || options.seatScope === undefined
      ? {}
      : { seatScope: options.seatScope }),
    ...(options.webhook === undefined ? {} : { webhook: options.webhook }),
  };
};

/** A provider as deploy state can hold it: no layer, no HTTP. */
export const ProviderDescriptor = Schema.Struct({
  /** The name `refs` are keyed by, and the router's key. */
  name: Schema.String,
  kind: Schema.String,
  /** Whether this provider can report a payment, which a priced tier needs. */
  webhook: Schema.Boolean,
  capabilities: Schema.Array(PaymentCapability),
  prices: Schema.optional(Schema.Record(Schema.String, Price)),
  /** What the provider charges per billable unit, per tier and feature. */
  unitPrices: Schema.optional(
    Schema.Record(Schema.String, Schema.Record(Schema.String, UnitPrice)),
  ),
  /** The full pricing a provider holds per billable feature. */
  usagePrices: Schema.optional(Schema.Record(Schema.String, Schema.Record(Schema.String, Pricing))),
  /** What the provider charges per seat, per tier and feature. */
  seatPrices: Schema.optional(
    Schema.Record(Schema.String, Schema.Record(Schema.String, UnitPrice)),
  ),
  /** Whether the vendor's seat count is per feature or per subscription. */
  seatScope: Schema.optional(Schema.Literals(["feature", "subscription"])),
});

export type ProviderDescriptor = typeof ProviderDescriptor.Type;

const ProviderTypeId = "~paykit/Provider" as const;

/** What a provider declares before any layer is built. */
export interface ProviderOptions {
  /** A processor, a merchant of record, or an honest fake. */
  readonly kind: MoneyProviderKind;
  /**
   * The operations the provider implements, as the capabilities the deploy
   * validates. The layer must implement exactly this set; a mismatch is a
   * defect at layer construction, not a runtime surprise.
   */
  readonly capabilities: ReadonlyArray<PaymentCapability>;
  /** Tier → the catalog price and how the vendor sells it. */
  readonly tiers?: Readonly<Record<string, TierPrice>>;
  /** Whether the vendor's quantity is per feature or per subscription. */
  readonly seatScope?: MoneyProvider["seatScope"];
  /** Whether the provider carries a delivery decoder. */
  readonly webhook?: boolean;
}

/** What a provider's layer supplies beyond the operations. */
export interface ProviderLayerOptions {
  /** The provider's webhook decoder, when the declaration says it has one. */
  readonly webhook?: PaymentsWebhook;
  /** Whether the vendor's quantity is per feature or per subscription. */
  readonly seatScope?: MoneyProvider["seatScope"];
}

/**
 * A provider declared as a tag, the way `@alchemy.run/ai` declares a model.
 * The tag carries what the deploy validates — name, kind, capabilities and
 * prices — and the layer supplies the runtime value. Consumers name the tag;
 * which vendor answers is the layer provided.
 */
export interface ProviderClass<Self, Name extends string> extends Context.ServiceClass<
  Self,
  `Paykit.Provider/${Name}`,
  MoneyProvider
> {
  readonly [ProviderTypeId]: true;
  readonly providerName: Name;
  readonly kind: MoneyProviderKind;
  readonly capabilities: ReadonlySet<PaymentCapability>;
  /** The descriptor a deploy records and validates. */
  readonly descriptor: ProviderDescriptor;
  /** Tier → the catalog price and how the vendor sells it. */
  readonly tiers?: Readonly<Record<string, TierPrice>>;
  /** Build the runtime value from the operations a provider implements. */
  layer(
    operations: ProviderOperations | (() => ProviderOperations),
    options?: ProviderLayerOptions,
  ): Layer.Layer<Self>;
  /** Back the tag with a runtime value, or a thunk that builds a fresh one. */
  layerValue(value: MoneyProvider | (() => MoneyProvider)): Layer.Layer<Self>;
}

/** A provider declaration. */
export type AnyProvider = ProviderClass<any, string>;

/** A provider as a consumer sees it: a declaration or a runtime value. */
export type ProviderLike = MoneyProvider | AnyProvider;

export const isProvider = (u: unknown): u is AnyProvider =>
  typeof u === "function" && u !== null && ProviderTypeId in u;

/**
 * Declare a provider. The tag is what the deploy reads and the world requires;
 * the layer is where the vendor lives.
 *
 * ### Declaring a provider
 * **Example:** A processor, with two capabilities
 * ```ts
 * export class Acme extends Paykit.Provider<Acme>()("acme", {
 *   kind: "processor",
 *   capabilities: ["checkout", "refund"],
 *   tiers: { pro: { price: proPrice } },
 * }) {}
 * ```
 *
 * @primitive
 */
export const Provider =
  <Self>() =>
  <const Name extends string>(name: Name, options: ProviderOptions): ProviderClass<Self, Name> => {
    const capabilities: ReadonlySet<PaymentCapability> = new Set(options.capabilities);
    const declared = declaredPrices(options.tiers ?? {});
    const webhook = options.webhook ?? false;

    const descriptor: ProviderDescriptor = {
      name,
      kind: options.kind,
      webhook,
      capabilities: [...capabilities],
      ...declared,
      ...(options.seatScope === undefined ? {} : { seatScope: options.seatScope }),
    };

    /** The runtime value must be the one the declaration promised. */
    const checked = (value: MoneyProvider): Effect.Effect<MoneyProvider> =>
      Effect.suspend(() => {
        if (value.name !== name) {
          return Effect.die(
            new Error(`Paykit.Provider("${name}"): the layer provides "${value.name}"`),
          );
        }

        if (value.kind !== options.kind) {
          return Effect.die(
            new Error(
              `Paykit.Provider("${name}"): the layer is a ${value.kind}, the declaration a ${options.kind}`,
            ),
          );
        }

        // The declaration is the upper bound the deploy validates. A layer may
        // implement fewer capabilities — a test fake often does — but a capability
        // the declaration does not name would be invisible to the deploy.
        const extra = [...value.capabilities].filter((capability) => !capabilities.has(capability));

        if (extra.length > 0) {
          return Effect.die(
            new Error(
              `Paykit.Provider("${name}"): the layer implements [${extra.join(", ")}], ` +
                `which the declaration does not name`,
            ),
          );
        }

        if ((value.webhook !== undefined) !== webhook) {
          return Effect.die(
            new Error(
              `Paykit.Provider("${name}"): the layer ${webhook ? "has no" : "carries a"} webhook decoder`,
            ),
          );
        }

        return Effect.succeed(value);
      });

    const Tag = Context.Service<Self, MoneyProvider>()(`Paykit.Provider/${name}`);

    const checkedValue = (
      input: MoneyProvider | (() => MoneyProvider),
    ): Effect.Effect<MoneyProvider> =>
      Effect.flatMap(
        Effect.sync(() => (typeof input === "function" ? input() : input)),
        checked,
      );

    const layerValue = (value: MoneyProvider | (() => MoneyProvider)): Layer.Layer<Self> =>
      Layer.effect(Tag, checkedValue(value));

    const layer = (
      operations: ProviderOperations | (() => ProviderOperations),
      layerOptions: ProviderLayerOptions = {},
    ): Layer.Layer<Self> => {
      const build = typeof operations === "function" ? operations : () => operations;

      return layerValue(() =>
        defineMoneyProvider({
          name,
          kind: options.kind,
          operations: build(),
          ...(layerOptions.webhook === undefined ? {} : { webhook: layerOptions.webhook }),
          ...(layerOptions.seatScope === undefined ? {} : { seatScope: layerOptions.seatScope }),
        }),
      );
    };

    // SAFETY: the class extends the tag and declares every static member the
    // interface names, with the values computed above.
    // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- the class expression's statics are not inferred as the interface's
    return class extends Tag {
      static readonly [ProviderTypeId] = true;
      static readonly providerName = name;
      static readonly kind = options.kind;
      static readonly capabilities = capabilities;
      static readonly descriptor = descriptor;
      static readonly tiers = options.tiers;
      static layer = layer;
      static layerValue = layerValue;
    } as unknown as ProviderClass<Self, Name>;
  };

/** The providers a deployment runs, and the one that serves a new account. */
export interface ProviderSet {
  readonly all: ReadonlyArray<MoneyProvider>;
  readonly byName: ReadonlyMap<string, MoneyProvider>;
  /** The provider a purchase starts on while the account holds no refs. */
  readonly fallback: MoneyProvider | null;
  /**
   * Each provider's services, built once when the set was built. Keyed by
   * `name`, so a resolved provider always has one.
   */
  readonly contexts: ReadonlyMap<string, PaymentsContext>;
}

/**
 * Every provider a deployment runs, in preference order. Provide this instead
 * of merging provider layers — merging two would leave one `Payments` in
 * context and the other shadowed by merge order.
 */
export class PaymentsRouter extends Context.Service<PaymentsRouter, ProviderSet>()(
  "paykit/PaymentsRouter",
) {}

/**
 * The set, with every provider's services built once, in the caller's scope.
 *
 * An `Effect` because building a provider's layer acquires whatever that layer
 * acquires. The world builds this once, so a provider's client lives as long as
 * the world does — for a Worker that builds its world per request, that is the
 * request; for a process that builds it once, the process.
 *
 * ### Building a set
 * **Example:** Every provider a deployment runs
 * ```ts
 * const set = yield* providerSet([Stripe({ ... }), Polar({ ... })]);
 * const chosen = resolveProvider(set, refs);
 * ```
 *
 * @primitive
 */
export const providerSet = (
  providers: ReadonlyArray<MoneyProvider>,
): Effect.Effect<ProviderSet, never, Scope.Scope> =>
  Effect.gen(function* () {
    const contexts = new Map<string, PaymentsContext>();

    for (const provider of providers) {
      contexts.set(provider.name, yield* Layer.build(provider.payments));
    }

    return {
      all: providers,
      byName: new Map(providers.map((provider) => [provider.name, provider])),
      fallback: providers[0] ?? null,
      contexts,
    };
  });

/** One layer holding every provider a deployment runs, first one preferred. */
export const paymentsRouter = (
  ...providers: ReadonlyArray<MoneyProvider>
): Layer.Layer<PaymentsRouter> =>
  Layer.unwrap(Effect.map(providerSet(providers), (set) => Layer.succeed(PaymentsRouter, set)));

/**
 * The provider that serves an account: the one its `refs` name, else the
 * fallback. Pure, so a binding resolves and then provides exactly one context.
 */
export const providerFor = (
  set: ProviderSet,
  refs: Readonly<Record<string, unknown>>,
): MoneyProvider | null => {
  for (const name of Object.keys(refs)) {
    const found = set.byName.get(name);

    if (found !== undefined) return found;
  }

  return set.fallback;
};

/** A provider and the services its world built for it, ready to provide to one call. */
export interface ResolvedProvider {
  readonly provider: MoneyProvider;
  readonly context: PaymentsContext;
}

/**
 * The provider that serves an account, with the context its world built.
 *
 * A binding resolves once per call and then provides `context` — never
 * `provider.payments` — so a deployment with several providers builds each one
 * at startup instead of rebuilding a layer on every money operation.
 *
 * ### Providing the provider that serves one account
 * **Example:** Resolve, then provide the built context
 * ```ts
 * const chosen = resolveProvider(yield* PaymentsRouter, standing.refs);
 *
 * if (chosen === null) return yield* new ProviderCapabilityMissing({ provider: "none", op: "createInvoice" });
 *
 * yield* Effect.provide(invoice(chosen.provider), chosen.context);
 * ```
 *
 * @primitive
 */
export const resolveProvider = (
  set: ProviderSet,
  refs: Readonly<Record<string, unknown>>,
): ResolvedProvider | null => {
  const provider = providerFor(set, refs);

  if (provider === null) return null;

  // A set built by hand — rather than by `paymentsRouter` or `providerSet` —
  // has no build to resolve. Answering `null` refuses the operation the way a
  // world with no provider does, instead of providing an empty context.
  const context = set.contexts.get(provider.name);

  if (context === undefined) return null;

  return { provider, context };
};
