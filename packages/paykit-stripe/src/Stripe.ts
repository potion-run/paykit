import {
  asPricing,
  normalizeTierPrice,
  PaymentDeclined,
  type MoneyProvider,
  type PaymentCapability,
  type PlanKind,
  type Price,
  type PricedTier,
  type ProviderClass,
  type ProviderOptions,
  type TierPrice,
  type UsageLine,
  unitPriceKey,
} from "@potion.run/paykit";
import * as Output from "alchemy/Output";
import * as Config from "effect/Config";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import {
  PaymentsStripe,
  type StripeBindings,
  type StripeTier,
  type StripeUsagePrice,
} from "./Payments.ts";
import type { SoldPrices } from "./Prices.ts";
import { distilledStripeClient } from "./StripeClient.ts";
import { stripeSignWebhook } from "./StripeSign.ts";
import { tiersOf } from "./StripeTiers.ts";
import { stripeWebhook } from "./Webhooks.ts";

/** Where a tier lives in Stripe, and the price the catalog states. */
export type { StripeTier, StripeUsagePrice };

/**
 * The Stripe calls this package makes, as an interface so a test can stand in.
 * The error channel is paykit's `PaymentDeclined`, so the adapter and the model
 * never learn a Stripe error class.
 */
export interface StripeClient {
  /** A hosted Checkout Session for one price, tagged with its tier. */
  readonly createCheckoutSession: (request: {
    /** The base price first, then one metered price per billable feature. */
    readonly priceIds: ReadonlyArray<string>;
    readonly tier: string;
    /** A subscription opens a period; a one-off pack is a single payment. */
    readonly kind: PlanKind;
    readonly customerExternalId: string;
    readonly successUrl: string;
    readonly cancelUrl: string;
  }) => Effect.Effect<{ readonly url: string; readonly reference?: string }, PaymentDeclined>;
  /** A billing portal session, which is Stripe's way into the customer portal. */
  readonly createBillingPortalSession: (request: {
    readonly customerExternalId: string;
    readonly returnUrl: string;
  }) => Effect.Effect<{ readonly url: string }, PaymentDeclined>;
  /**
   * A Checkout Session in `setup` mode, where the customer adds a payment
   * method without a purchase. A client that cannot open one declares no
   * `setup` capability, so the port answers `ProviderCapabilityMissing` rather
   * than a URL that cannot take a card.
   */
  readonly createSetupSession?: (request: {
    readonly customerExternalId: string;
    /** Where Stripe returns the customer after the method is saved. */
    readonly successUrl: string;
    /** Where an abandoned setup returns to. */
    readonly cancelUrl: string;
    /** Stable across retries, for the vendor's idempotency key. */
    readonly commandId?: string;
  }) => Effect.Effect<{ readonly url: string }, PaymentDeclined>;
  /**
   * Bill one amount on its own: an invoice with a single line item, finalized
   * so Stripe attempts the card. This is what collects a mid-cycle proration;
   * `invoice.paid` or `invoice.payment_failed` arrives later and the model
   * records it.
   */
  readonly createInvoice: (request: {
    readonly customerExternalId: string;
    readonly amount: number;
    readonly currency: string;
    readonly description: string;
    /** Stable across retries, for the vendor's idempotency key. */
    readonly commandId?: string;
  }) => Effect.Effect<{ readonly invoiceId: string }, PaymentDeclined>;
  /**
   * Resolve a tier's lookup key to the price that answers for it now. A price is
   * replaced when its amount changes, so the key is the stable handle and the id
   * is not.
   */
  readonly resolvePrice?: (lookupKey: string) => Effect.Effect<string, PaymentDeclined>;
  /** Refund a charge, fully or partially. */
  readonly createRefund?: (request: {
    readonly chargeId: string;
    readonly amount: number;
    /** Stable across retries, for the vendor's idempotency key. */
    readonly commandId?: string;
  }) => Effect.Effect<{ readonly refundId: string }, PaymentDeclined>;
  /**
   * Take one amount from the customer's saved method, off-session: a confirmed
   * `PaymentIntent` rather than an invoice Stripe collects on its own schedule.
   * This is what an auto top-up prefers; without it the policy invoices.
   */
  readonly charge?: (request: {
    readonly customerExternalId: string;
    readonly amount: number;
    readonly currency: string;
    readonly description: string;
    /** Stable across retries, for the vendor's idempotency key. */
    readonly commandId?: string;
  }) => Effect.Effect<{ readonly chargeId: string }, PaymentDeclined>;
  /**
   * Set one subscription item's quantity, which is how a seat change reaches
   * the vendor invoice. `proration` says whether Stripe invoices the
   * difference now or leaves it to the next period.
   */
  readonly setSubscriptionItemQuantity?: (request: {
    readonly subscription: string;
    readonly priceId: string;
    readonly quantity: number;
    readonly proration: "immediate" | "none";
    /** Stable across retries, for the vendor's idempotency key. */
    readonly commandId: string;
  }) => Effect.Effect<{ readonly invoiceId?: string }, PaymentDeclined>;
  /**
   * Send one meter event. `identifier` is the vendor idempotency key, and
   * `timestamp` is in seconds since the epoch, as Stripe's API expects.
   */
  readonly reportUsage?: (request: {
    readonly eventName: string;
    readonly customerExternalId: string;
    readonly quantity: number;
    readonly identifier: string;
    readonly timestamp: number;
  }) => Effect.Effect<{}, PaymentDeclined>;
}

/** What `Stripe()` needs to stand up a processor. */
export interface StripeProps {
  /** The Stripe secret key. Redacted, because it is a secret. */
  readonly secretKey: Redacted.Redacted<string>;
  /** Override the API base URL, for a proxy or a local Stripe. */
  readonly apiBaseUrl?: string;
  /** The app's origin: checkout returns here. */
  readonly origin: string;
  /** Tier → Stripe price, and the price the catalog already states. */
  readonly tiers?: Readonly<Record<string, StripeTier>>;
  /**
   * Feature → meter event name, from `StripePrices`. The meter is what the
   * closing period's billable units are sent to; without it the provider
   * declares no `usage` capability.
   */
  readonly meters?: Readonly<Record<string, string>>;
  /** Where a completed checkout returns to. Defaults to `/welcome`. */
  readonly successPath?: string;
  /** Where an abandoned checkout returns to. Defaults to `/pricing`. */
  readonly cancelPath?: string;
  /** Where the portal returns to. Defaults to `/billing`. */
  readonly billingPath?: string;
  /** What a proration line says. Defaults to `Plan change`. */
  readonly invoiceDescription?: string;
  /**
   * The endpoint's signing secret. With it, the provider carries the decoder,
   * so a deployment wires the tier mapping and the secret once.
   *
   * An `Output` is the deploy's form: `StripeBilling` has the endpoint's secret
   * attribute before the endpoint exists, so the decoder reads it when a
   * delivery needs it. A Worker builds its provider from the environment and
   * passes a plain `Redacted`.
   */
  readonly webhookSecret?:
    | Redacted.Redacted<string>
    | Output.Output<Redacted.Redacted<string>, never>;
  /** How old a signed delivery may be. Stripe's own default is five minutes. */
  readonly webhookToleranceSeconds?: number;
  /**
   * The Stripe calls, for a test or an embedding. Omitted in a deployment: the
   * distilled client is built from `secretKey`.
   */
  readonly client?: StripeClient;
}

// SAFETY: a thrown value is untyped; this reads the one field a payment error reports and falls back to `String(cause)`.
const declined = (op: string, cause: unknown): PaymentDeclined =>
  new PaymentDeclined({
    provider: "stripe",
    code: "stripe_error",
    message: `${op} failed: ${String((cause as { message?: unknown })?.message ?? cause)}`,
  });

/** Where a checkout, the portal and an invoice send the buyer back to. */
export interface StripeOrigin {
  readonly origin: string;
  readonly successPath?: string;
  readonly cancelPath?: string;
  readonly billingPath?: string;
  readonly invoiceDescription?: string;
  /** Feature → meter event name, from `StripePrices`. */
  readonly meters?: Readonly<Record<string, string>>;
}

/**
 * Map the distilled client onto paykit's `StripeBindings`.
 *
 * Every op the client implements becomes a declared capability, and the ones it
 * does not are left out rather than stubbed: paykit answers
 * `ProviderCapabilityMissing` for those, which is a refusal a caller can see.
 */
export const stripeClientBindings = (client: StripeClient, where: StripeOrigin) => {
  const success = `${where.origin}${where.successPath ?? "/welcome"}`;
  const cancel = `${where.origin}${where.cancelPath ?? "/pricing"}`;
  const billing = `${where.origin}${where.billingPath ?? "/billing"}`;

  const bindings: StripeBindings = {
    createCheckoutSession: ({ account, tier, priceIds, kind }) =>
      client
        .createCheckoutSession({
          priceIds,
          tier,
          kind,
          customerExternalId: account,
          successUrl: success,
          cancelUrl: cancel,
        })
        .pipe(
          Effect.mapError((cause) => declined("createCheckoutSession", cause)),
          Effect.map((session) => ({
            url: session.url,
            ...(session.reference === undefined ? {} : { reference: session.reference }),
          })),
        ),
    createCustomerSession: ({ account }) =>
      client.createBillingPortalSession({ customerExternalId: account, returnUrl: billing }).pipe(
        Effect.mapError((cause) => declined("createBillingPortalSession", cause)),
        Effect.map((session) => ({ url: session.url })),
      ),
    ...(client.createSetupSession === undefined
      ? {}
      : {
          createSetupSession: ({ account, commandId }: { account: string; commandId?: string }) =>
            client.createSetupSession!({
              customerExternalId: account,
              successUrl: billing,
              cancelUrl: billing,
              ...(commandId === undefined ? {} : { commandId }),
            }).pipe(
              Effect.mapError((cause) => declined("createSetupSession", cause)),
              Effect.map((session) => ({ url: session.url })),
            ),
        }),
    createInvoice: ({ account, amount, currency, commandId }) =>
      client
        .createInvoice({
          customerExternalId: account,
          amount,
          currency,
          description: where.invoiceDescription ?? "Plan change",
          ...(commandId === undefined ? {} : { commandId }),
        })
        .pipe(
          Effect.mapError((cause) => declined("createInvoice", cause)),
          Effect.map((invoice) => ({ invoiceId: invoice.invoiceId })),
        ),
    ...(client.resolvePrice === undefined
      ? {}
      : {
          resolvePrice: (lookupKey: string) =>
            client.resolvePrice!(lookupKey).pipe(
              Effect.mapError((cause) => declined("resolvePrice", cause)),
            ),
        }),
    ...(client.charge === undefined
      ? {}
      : {
          charge: ({
            account,
            amount,
            currency,
            commandId,
          }: {
            account: string;
            amount: number;
            currency: string;
            commandId?: string;
          }) =>
            client.charge!({
              customerExternalId: account,
              amount,
              currency,
              description: where.invoiceDescription ?? "Plan change",
              ...(commandId === undefined ? {} : { commandId }),
            }).pipe(Effect.mapError((cause) => declined("charge", cause))),
        }),
    ...(client.createRefund === undefined
      ? {}
      : {
          createRefund: ({
            chargeId,
            amount,
            commandId,
          }: {
            chargeId: string;
            amount: number;
            commandId?: string;
          }) =>
            client.createRefund!({
              chargeId,
              amount,
              ...(commandId === undefined ? {} : { commandId }),
            }).pipe(Effect.mapError((cause) => declined("createRefund", cause))),
        }),
    ...(client.setSubscriptionItemQuantity === undefined
      ? {}
      : {
          setQuantity: (request: {
            subscription: string;
            priceId: string;
            quantity: number;
            proration: "immediate" | "none";
            commandId: string;
          }) =>
            client.setSubscriptionItemQuantity!(request).pipe(
              Effect.mapError((cause) => declined("setSubscriptionItemQuantity", cause)),
            ),
        }),
    ...(client.reportUsage === undefined || where.meters === undefined
      ? {}
      : {
          reportUsage: ({
            account,
            periodStart: _periodStart,
            periodEnd,
            lines,
            commandId,
          }: {
            account: string;
            periodStart: DateTime.Utc;
            periodEnd: DateTime.Utc;
            lines: ReadonlyArray<UsageLine>;
            commandId: string;
          }) =>
            Effect.forEach(
              lines,
              (line) => {
                const eventName = where.meters?.[line.feature];

                if (eventName === undefined) {
                  return Effect.fail(
                    new PaymentDeclined({
                      provider: "stripe",
                      code: "meter_not_configured",
                      message: `no Stripe meter for ${line.feature}`,
                    }),
                  );
                }

                return client.reportUsage!({
                  eventName,
                  customerExternalId: account,
                  quantity: line.quantity,
                  // The period plus the account, feature and price. Two accounts
                  // can close the same period, and one period can record a
                  // feature at two prices after a mid-period change: without the
                  // price in the key the second line is a redelivery of the
                  // first and its units never arrive.
                  identifier: `${commandId}:${account}:${line.feature}:${unitPriceKey(line.unitPrice)}`,
                  timestamp: Math.floor(DateTime.toEpochMillis(periodEnd) / 1000),
                }).pipe(
                  Effect.as({}),
                  Effect.mapError((cause) => declined("reportUsage", cause)),
                );
              },
              { concurrency: 1 },
            ).pipe(Effect.as({})),
        }),
  };

  return { bindings };
};

const stripeProvider = (props: StripeProps): MoneyProvider<"processor"> => {
  const client =
    props.client ??
    distilledStripeClient({
      secretKey: props.secretKey,
      ...(props.apiBaseUrl === undefined ? {} : { apiBaseUrl: props.apiBaseUrl }),
    });

  const webhook =
    props.webhookSecret === undefined
      ? undefined
      : {
          provider: "stripe",
          decode: stripeWebhook({
            secret: props.webhookSecret,
            ...(props.tiers === undefined ? {} : { tiers: props.tiers }),
            ...(props.webhookToleranceSeconds === undefined
              ? {}
              : { toleranceSeconds: props.webhookToleranceSeconds }),
          }),
        };

  return PaymentsStripe({
    ...stripeClientBindings(client, props),
    ...(props.tiers === undefined ? {} : { tiers: props.tiers }),
    ...(webhook === undefined ? {} : { webhook }),
  });
};

/** The environment keys the deploy writes and the Worker reads. */
const envPart = (value: string): string => value.toUpperCase().replace(/[^A-Z0-9]/g, "_");

export const stripeEnvKey = {
  secret: "STRIPE_SECRET_KEY",
  origin: "STRIPE_ORIGIN",
  webhookSecret: "STRIPE_WEBHOOK_SECRET",
  price: (tier: string) => `STRIPE_PRICE_${envPart(tier)}`,
  usage: (tier: string, feature: string) => `STRIPE_USAGE_${envPart(tier)}_${envPart(feature)}`,
  seat: (tier: string, feature: string) => `STRIPE_SEAT_${envPart(tier)}_${envPart(feature)}`,
  meter: (feature: string) => `STRIPE_METER_${envPart(feature)}`,
} as const;

/** The runtime environment: the keys `stripeBindings` writes, as strings. */
export type StripeEnv = Readonly<Record<string, string>>;

/** The deploy's bindings: the same keys, with Outputs the deploy resolves. */
export type StripeEnvBindings = Readonly<
  Record<
    string,
    | Output.Output<string, never>
    | Output.Output<Redacted.Redacted<string>, never>
    | Redacted.Redacted<string>
    | string
  >
>;

type StripeBindingValue =
  | Output.Output<string, never>
  | Output.Output<Redacted.Redacted<string>, never>
  | Redacted.Redacted<string>
  | string;

/** The flat env a deploy installs for the Worker, derived from the sold handles. */
export const stripeBindings = (
  props: Pick<StripeProps, "secretKey" | "origin">,
  sold: SoldPrices,
  webhookSecret: Output.Output<Redacted.Redacted<string>, never> | Redacted.Redacted<string>,
) => {
  const bindings = new Map<string, StripeBindingValue>([
    [stripeEnvKey.secret, props.secretKey],
    [stripeEnvKey.origin, props.origin],
    [stripeEnvKey.webhookSecret, webhookSecret],
  ]);

  for (const [tier, key] of Object.entries(sold.prices)) {
    bindings.set(stripeEnvKey.price(tier), key);
  }

  for (const [tier, byFeature] of Object.entries(sold.usage)) {
    for (const [feature, key] of Object.entries(byFeature)) {
      bindings.set(stripeEnvKey.usage(tier, feature), key);
    }
  }

  for (const [tier, byFeature] of Object.entries(sold.seats)) {
    for (const [feature, key] of Object.entries(byFeature)) {
      bindings.set(stripeEnvKey.seat(tier, feature), key);
    }
  }

  for (const [feature, meter] of Object.entries(sold.meters)) {
    bindings.set(stripeEnvKey.meter(feature), meter);
  }

  return Object.fromEntries(bindings);
};

/**
 * The runtime tier map the declaration states, filled with the deploy's handles.
 *
 * `Stripe.live` reads the environment through this, so a Worker never restates
 * the lookup keys `StripeBilling` installed: a tier's base price is
 * `STRIPE_PRICE_<TIER>`, its metered price for a feature is
 * `STRIPE_USAGE_<TIER>_<FEATURE>`, and its seat price is
 * `STRIPE_SEAT_<TIER>_<FEATURE>`. A handle the environment does not carry is
 * left off, so the provider answers for it rather than being handed `undefined`.
 *
 * The values are Stripe's own `StripeTier`: the price the catalog states beside
 * the lookup key, never a price id, because a replaced price keeps its key and
 * loses its id. A one-off tier keeps only its price, matching the deploy: a
 * one-time Stripe price carries neither a meter nor a seat.
 *
 * `tiers` is the map `StripeBilling` was declared with, and `env` is the flat
 * environment that call installed.
 *
 * ### Resolving a deployment's handles
 * **Example:** The tier map a Worker builds from its environment
 * ```typescript
 * const tiers = Stripe.tiersFromEnv(Tag.tiers, env);
 * ```
 *
 * @primitive
 * @product Stripe
 */
export const stripeTiersFromEnv = (
  tiers: Readonly<Record<string, TierPrice>> | undefined,
  env: StripeEnv,
): Readonly<Record<string, StripeTier>> =>
  Object.fromEntries(
    Object.entries(tiers ?? {}).map(([tier, value]) => {
      const mapped = normalizeTierPrice(value);
      const priceKey = env[stripeEnvKey.price(tier)];

      const usage = Object.fromEntries(
        Object.entries(mapped.usage).map(([feature, pricing]) => {
          const lookupKey = env[stripeEnvKey.usage(tier, feature)];

          return [
            feature,
            {
              pricing: asPricing(pricing),
              ...(lookupKey === undefined ? {} : { lookupKey }),
            },
          ];
        }),
      );

      const seats = Object.fromEntries(
        Object.entries(mapped.seats).map(([feature, unitPrice]) => {
          const lookupKey = env[stripeEnvKey.seat(tier, feature)];

          return [feature, { unitPrice, ...(lookupKey === undefined ? {} : { lookupKey }) }];
        }),
      );

      return [
        tier,
        {
          price: mapped.price,
          ...(priceKey === undefined ? {} : { lookupKey: priceKey }),
          ...(mapped.kind === "one_off" || Object.keys(usage).length === 0 ? {} : { usage }),
          ...(mapped.kind === "one_off" || Object.keys(seats).length === 0 ? {} : { seats }),
        } satisfies StripeTier,
      ];
    }),
  );

/** The features a tier map meters, in declaration order. */
const usageFeaturesOf = (
  tiers: Readonly<Record<string, TierPrice>> | undefined,
): ReadonlySet<string> =>
  new Set(
    Object.values(tiers ?? {}).flatMap((value) => Object.keys(normalizeTierPrice(value).usage)),
  );

/** The meters the declaration's usage features name, filled from the environment. */
const stripeRuntimeMeters = (
  tiers: Readonly<Record<string, TierPrice>> | undefined,
  env: StripeEnv,
): Readonly<Record<string, string>> =>
  Object.fromEntries(
    [...usageFeaturesOf(tiers)].map((feature) => [feature, env[stripeEnvKey.meter(feature)] ?? ""]),
  );

/**
 * The flat environment `Stripe.live` reads, resolved through `Config` so a
 * provided `ConfigProvider` is honored.
 *
 * A deployment that runs without a Stripe secret key gets `none` rather than a
 * provider with an empty key, so the same Worker can build a local world in
 * development and a Stripe one where `STRIPE_SECRET_KEY` is set. Every key is
 * the one `stripeBindings` writes: the origin is `STRIPE_ORIGIN`, the endpoint's
 * secret is `STRIPE_WEBHOOK_SECRET`, and a tier's handles are
 * `STRIPE_PRICE_<TIER>`, `STRIPE_USAGE_<TIER>_<FEATURE>`, `STRIPE_SEAT_<TIER>_<FEATURE>`
 * and `STRIPE_METER_<FEATURE>`.
 *
 * ### A Worker that sells through Stripe when it has a key
 * **Example:** One environment, two worlds
 * ```typescript
 * const env = yield* Stripe.envFromConfig(Tag.tiers);
 *
 * const world = Option.match(env, {
 *   onNone: () => manualWorld,
 *   onSome: (env) => stripeWorld.pipe(Layer.provide(Stripe.live(Tag, env))),
 * });
 * ```
 *
 * @primitive
 * @product Stripe
 */
export const stripeEnvFromConfig = (
  tiers: Readonly<Record<string, TierPrice>> | undefined,
): Effect.Effect<Option.Option<StripeEnv>> =>
  Effect.gen(function* () {
    const read = (key: string) => Config.String(key).pipe(Config.withDefault(""));
    const secretKey = (yield* read(stripeEnvKey.secret)).trim();

    if (secretKey === "") return Option.none();

    const env = new Map<string, string>([
      [stripeEnvKey.secret, secretKey],
      [stripeEnvKey.origin, (yield* read(stripeEnvKey.origin)).trim() || "http://localhost"],
    ]);

    const webhookSecret = (yield* read(stripeEnvKey.webhookSecret)).trim();

    if (webhookSecret !== "") env.set(stripeEnvKey.webhookSecret, webhookSecret);

    for (const [tier, value] of Object.entries(tiers ?? {})) {
      const price = (yield* read(stripeEnvKey.price(tier))).trim();

      if (price !== "") env.set(stripeEnvKey.price(tier), price);

      const mapped = normalizeTierPrice(value);

      // A one-time price carries no meter and no seat, so the deploy writes no
      // key for one and reading a stale one would claim a price that is not
      // sold.
      if (mapped.kind === "one_off") continue;

      for (const feature of Object.keys(mapped.usage)) {
        const lookupKey = (yield* read(stripeEnvKey.usage(tier, feature))).trim();

        if (lookupKey !== "") env.set(stripeEnvKey.usage(tier, feature), lookupKey);
      }

      for (const feature of Object.keys(mapped.seats)) {
        const lookupKey = (yield* read(stripeEnvKey.seat(tier, feature))).trim();

        if (lookupKey !== "") env.set(stripeEnvKey.seat(tier, feature), lookupKey);
      }
    }

    for (const feature of usageFeaturesOf(tiers)) {
      const meter = (yield* read(stripeEnvKey.meter(feature))).trim();

      if (meter !== "") env.set(stripeEnvKey.meter(feature), meter);
    }

    return Option.some(Object.fromEntries(env));
  }).pipe(
    // A string key cannot fail validation, so the only `ConfigError` left is a
    // broken provider — a deployment defect, not a reason to fall back to a
    // local world with the money plane switched off.
    Effect.orDie,
  );

/**
 * The runtime value behind a declaration, from the Worker's environment. A test
 * can hand this to `moneyRoutes`; a Worker provides `Stripe.live`.
 */
export const stripeValue = <Self>(
  tag: ProviderClass<Self, string>,
  env: StripeEnv,
  client?: StripeClient,
): MoneyProvider<"processor"> =>
  stripeProvider({
    secretKey: Redacted.make(env[stripeEnvKey.secret] ?? ""),
    origin: env[stripeEnvKey.origin] ?? "http://localhost",
    tiers: stripeTiersFromEnv(tag.tiers, env),
    meters: stripeRuntimeMeters(tag.tiers, env),
    ...(env[stripeEnvKey.webhookSecret] === undefined
      ? {}
      : { webhookSecret: Redacted.make(env[stripeEnvKey.webhookSecret]) }),
    ...(client === undefined ? {} : { client }),
  });

/** The layer behind a declaration, from the Worker's environment. */
export const stripeLive = <Self>(
  tag: ProviderClass<Self, string>,
  env: StripeEnv,
  client?: StripeClient,
): Layer.Layer<Self> => tag.layerValue(() => stripeValue(tag, env, client));

/** The capabilities a Stripe deployment can declare. */
export const STRIPE_CAPABILITIES: ReadonlyArray<PaymentCapability> = [
  "checkout",
  "invoice",
  "charge",
  "refund",
  "portal",
  "setup",
  "usage",
  "quantity",
];

/**
 * Back a provider declaration with Stripe. The tag is the deploy's declaration;
 * this layer is the runtime the world is provided.
 */
export const stripeLayer = <Self>(
  tag: ProviderClass<Self, string>,
  props: StripeProps,
): Layer.Layer<Self> => tag.layerValue(() => stripeProvider(props));

export const stripeDeclaration = (
  tiers: Readonly<Record<string, PricedTier>>,
): ProviderOptions => ({
  kind: "processor",
  capabilities: STRIPE_CAPABILITIES,
  tiers,
  webhook: true,
});

/**
 * Stripe as a processor, ready for `Deploy.BillingStack`.
 *
 * One call, no bindings to wire: `Stripe()` returns the `Provider` the catalog
 * needs, with the tier → price mapping and the price the catalog states, so
 * `BillingStack` can refuse a mapping that disagrees at deploy time.
 *
 * It moves money; paykit keeps the entitlement, and `check()` answers from
 * paykit's own read model rather than from anything read back out of Stripe.
 *
 * A deployment declares a `Provider` tag and backs it with `Stripe.layer`; the
 * value form above is the lower-level provider a test or conformance suite uses.
 *
 * ```typescript
 * export class Billing extends Paykit.Provider<Billing>()("stripe", {
 *   kind: "processor",
 *   capabilities: STRIPE_CAPABILITIES,
 *   tiers: stripeTiers,
 *   webhook: true,
 * }) {}
 *
 * const World = Paykit.world({ ...billing, money: [Billing] }).pipe(
 *   Layer.provide(Stripe.layer(Billing, stripeProps)),
 * );
 * ```
 *
 * ### Selling a tier with Stripe
 * **Example:** A processor behind the catalog
 * ```typescript
 * const stripe = Stripe({
 *   secretKey: yield* Config.redacted("STRIPE_SECRET_KEY"),
 *   origin: "https://app.example.com",
 *   tiers: { pro: { price: proPrice, priceId: "price_123" } },
 * });
 *
 * yield* Deploy.BillingStack("Billing", { money: [stripe], catalog });
 * ```
 *
 * @primitive
 */

/** The declaration a Stripe tag starts from: kind, capabilities, webhook, tiers. */
export const Stripe = Object.assign(stripeProvider, {
  layer: stripeLayer,
  value: stripeValue,
  live: stripeLive,
  envKey: stripeEnvKey,
  envFromConfig: stripeEnvFromConfig,
  tiersOf,
  tiersFromEnv: stripeTiersFromEnv,
  signWebhook: stripeSignWebhook,
  capabilities: STRIPE_CAPABILITIES,
  declaration: stripeDeclaration,
});

/** The price a tier is sold at, or `null` when Stripe has no mapping for it. */
export const stripePriceOf = (props: Pick<StripeProps, "tiers">, tier: string): Price | null =>
  props.tiers?.[tier]?.price ?? null;
