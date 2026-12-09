import {
  normalizeTierPrice,
  PaymentDeclined,
  type MoneyProvider,
  type PaymentCapability,
  type PlanKind,
  type Price,
  type ProviderClass,
  type ProviderOptions,
  type TierPrice,
  type UnitPrice,
  type UsageLine,
  unitPriceKey,
} from "@potion.run/paykit";
import type * as Output from "alchemy/Output";
import * as Config from "effect/Config";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import { PaymentsPolar, type PolarBindings, type PolarTier } from "./Payments.ts";
import { distilledPolarClient } from "./PolarClient.ts";
import { polarSignWebhook } from "./PolarSign.ts";
import { tiersOf } from "./PolarTiers.ts";
import { polarWebhook } from "./Webhooks.ts";

/** Where a tier lives in Polar, and the price the catalog states. */
export type { PolarTier, UnitPrice };

/** Which Polar the token belongs to. Sandbox products are not production's. */
export type PolarServer = "production" | "sandbox";

/**
 * The Polar calls this package makes, as an interface so a test can stand in.
 * The error channel is the vendor's own, as a parameter rather than `unknown`:
 * `polarBindings` maps whatever Polar raises into a `PaymentDeclined`, so
 * paykit's failure channel stays typed.
 */
export interface PolarClient {
  /** Create a checkout session for a product, for one customer. */
  readonly createCheckoutSession: (request: {
    readonly productId: string;
    readonly customerExternalId: string;
    readonly successUrl: string;
    readonly returnUrl: string;
    /** A subscription product opens a period; a one-off product does not. */
    readonly kind: PlanKind;
  }) => Effect.Effect<{ readonly url: string; readonly reference?: string }, PaymentDeclined>;
  /** A customer session, which is Polar's way into the customer portal. */
  readonly createCustomerSession: (request: {
    readonly customerExternalId: string;
    readonly returnUrl: string;
  }) => Effect.Effect<{ readonly url: string }, PaymentDeclined>;
  /**
   * A customer session where the customer adds or replaces a payment method,
   * with no purchase. Polar owns the portal, so this is the same call as
   * `createCustomerSession`; a client that cannot open one declares no `setup`
   * capability. Polar has no idempotency key for a customer session.
   */
  readonly createSetupSession?: (request: {
    readonly customerExternalId: string;
    readonly returnUrl: string;
  }) => Effect.Effect<{ readonly url: string }, PaymentDeclined>;
  /**
   * Bill one amount on its own: a one-off order on the configured product,
   * finalized so Polar charges the customer's saved payment method. This is
   * what collects a mid-cycle proration.
   */
  readonly createInvoice: (request: {
    readonly customerExternalId: string;
    readonly productId: string;
    readonly amount: number;
    readonly currency: string;
    readonly description: string;
    /** Stable across retries. Polar has no idempotency key; a client may dedupe. */
    readonly commandId?: string;
  }) => Effect.Effect<{ readonly invoiceId: string }, PaymentDeclined>;
  /** Refund a Polar order. */
  readonly createRefund: (request: {
    readonly orderId: string;
    readonly amount: number;
    readonly commandId?: string;
  }) => Effect.Effect<{ readonly refundId: string }, PaymentDeclined>;
  /**
   * Set the subscription's seat count. Polar's count is one number on the
   * subscription, and the update is `next_period`: the local collector bills
   * an immediate proration as its own order.
   */
  readonly setSubscriptionSeats?: (request: {
    readonly subscription: string;
    readonly seats: number;
    readonly commandId: string;
  }) => Effect.Effect<{}, PaymentDeclined>;
  /**
   * Ingest one metered-usage event. `externalId` is the idempotency key; Polar
   * dedupes by it, so a retried close is the same event.
   */
  readonly reportUsage?: (request: {
    readonly eventName: string;
    readonly externalCustomerId: string;
    readonly quantity: number;
    readonly externalId: string;
    readonly timestamp: string;
  }) => Effect.Effect<unknown, PaymentDeclined>;
}

/** What `Polar()` needs to stand up a merchant of record. */
export interface PolarProps {
  /** The Polar access token. Redacted, because it is a secret. */
  readonly accessToken: string;
  /** Which Polar this token belongs to. Defaults to `production`. */
  readonly server?: PolarServer;
  /** Override the API base URL, for a proxy or a local Polar. */
  readonly baseUrl?: string;
  /** The app's origin: checkout returns here. */
  readonly origin: string;
  /** Tier → Polar product, and the price the catalog already states. */
  readonly tiers?: Readonly<Record<string, PolarTier>>;
  /**
   * Feature → meter event name, from `PolarPrices`. The meter is what the
   * closing period's billable units are sent to; without it the provider
   * declares no `usage` capability.
   */
  readonly meters?: Readonly<Record<string, string>>;
  /**
   * The id of the one-time product a proration is billed as. Without it the
   * provider declares no `invoice` capability, so `ChargeProration` fails with
   * `ProviderCapabilityMissing` rather than silently collecting nothing.
   */
  readonly invoiceProductId?: string;
  /** What the invoice line says. Defaults to `Plan change`. */
  readonly invoiceDescription?: string;
  /**
   * The webhook endpoint's signing secret. With it, the provider carries the
   * decoder, so a deployment wires the tier mapping and the secret once.
   *
   * An `Output` is the deploy's form: `PolarBilling` has the endpoint's secret
   * attribute before the endpoint exists, so the decoder reads it when a
   * delivery needs it. A Worker builds its provider from the environment and
   * passes a plain `Redacted`.
   */
  readonly webhookSecret?:
    | Redacted.Redacted<string>
    | Output.Output<Redacted.Redacted<string>, never>;
  /** How old a signed delivery may be. Polar's spec recommends five minutes. */
  readonly webhookToleranceSeconds?: number;
  /** Where a completed checkout returns to. Defaults to `/welcome`. */
  readonly successPath?: string;
  /** Where the portal returns to. Defaults to `/billing`. */
  readonly billingPath?: string;
  /**
   * The Polar calls, for a test or an embedding. Omitted in a deployment: the
   * distilled client is built from `accessToken` and `server`.
   */
  readonly client?: PolarClient;
}

// SAFETY: a thrown value is untyped; an empty layer satisfies any service requirement, and the error formatter reads the one field it reports.
const declined = (op: string, cause: unknown): PaymentDeclined =>
  new PaymentDeclined({
    provider: "polar",
    code: "polar_error",
    message: `${op} failed: ${String((cause as { message?: unknown })?.message ?? cause)}`,
  });

/** Map the Polar client onto the `Payments` port's shape. */
export const polarBindings = (
  client: PolarClient,
  where: {
    readonly origin: string;
    readonly successPath?: string;
    readonly billingPath?: string;
    readonly invoiceProductId?: string;
    readonly invoiceDescription?: string;
    readonly meters?: Readonly<Record<string, string>>;
  },
): PolarBindings => {
  const success = `${where.origin}${where.successPath ?? "/welcome"}`;
  const billing = `${where.origin}${where.billingPath ?? "/billing"}`;

  return {
    createCheckoutSession: ({ account, productId, kind }) =>
      client
        .createCheckoutSession({
          productId,
          customerExternalId: account,
          successUrl: success,
          returnUrl: billing,
          kind,
        })
        .pipe(
          Effect.mapError((cause) => declined("createCheckoutSession", cause)),
          Effect.map((session) => ({
            url: session.url,
            ...(session.reference === undefined ? {} : { reference: session.reference }),
          })),
        ),
    createCustomerSession: ({ account }) =>
      client.createCustomerSession({ customerExternalId: account, returnUrl: billing }).pipe(
        Effect.mapError((cause) => declined("createCustomerSession", cause)),
        Effect.map((session) => ({ url: session.url })),
      ),
    ...(client.createSetupSession === undefined
      ? {}
      : {
          // Polar has no idempotency key for a customer session, so the port's
          // command id is accepted and not sent.
          createSetupSession: ({ account }: { account: string; commandId?: string }) =>
            client.createSetupSession!({
              customerExternalId: account,
              returnUrl: billing,
            }).pipe(
              Effect.mapError((cause) => declined("createSetupSession", cause)),
              Effect.map((session) => ({ url: session.url })),
            ),
        }),
    // No invoice product, no invoice capability: a proration charge that
    // silently collected nothing would be worse than a typed refusal.
    ...(where.invoiceProductId === undefined
      ? {}
      : {
          createInvoice: ({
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
            client
              .createInvoice({
                customerExternalId: account,
                productId: where.invoiceProductId!,
                amount,
                currency,
                description: where.invoiceDescription ?? "Plan change",
                ...(commandId === undefined ? {} : { commandId }),
              })
              .pipe(
                Effect.mapError((cause) => declined("createInvoice", cause)),
                Effect.map((invoice) => ({ invoiceId: invoice.invoiceId })),
              ),
        }),
    createRefund: ({ chargeId, amount, commandId }) =>
      client
        .createRefund({
          orderId: chargeId,
          amount,
          ...(commandId === undefined ? {} : { commandId }),
        })
        .pipe(
          Effect.mapError((cause) => declined("createRefund", cause)),
          Effect.map((refund) => ({ refundId: refund.refundId })),
        ),
    ...(client.setSubscriptionSeats === undefined
      ? {}
      : {
          setQuantity: ({
            subscription,
            seats,
            commandId,
          }: {
            subscription: string;
            seats: number;
            proration: "immediate" | "none";
            commandId: string;
          }) =>
            client.setSubscriptionSeats!({ subscription, seats, commandId }).pipe(
              Effect.mapError((cause) => declined("setSubscriptionSeats", cause)),
              Effect.map(() => ({})),
            ),
        }),
    ...(client.reportUsage === undefined || where.meters === undefined
      ? {}
      : {
          reportUsage: ({
            account,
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
                      provider: "polar",
                      code: "meter_not_configured",
                      message: `no Polar meter for ${line.feature}`,
                    }),
                  );
                }

                return client.reportUsage!({
                  eventName,
                  externalCustomerId: account,
                  quantity: line.quantity,
                  // The period plus the account, feature and price: two accounts
                  // closing one period must not collide, and one period can
                  // record a feature at two prices after a mid-period change.
                  externalId: `${commandId}:${account}:${line.feature}:${unitPriceKey(line.unitPrice)}`,
                  timestamp: DateTime.formatIso(periodEnd),
                }).pipe(
                  Effect.as({}),
                  Effect.mapError((cause) => declined("reportUsage", cause)),
                );
              },
              { concurrency: 1 },
            ).pipe(Effect.as({})),
        }),
  };
};

const polarProvider = (props: PolarProps): MoneyProvider<"merchant_of_record"> => {
  const client =
    props.client ??
    distilledPolarClient({
      accessToken: Redacted.make(props.accessToken),
      ...(props.server === undefined ? {} : { server: props.server }),
      ...(props.baseUrl === undefined ? {} : { baseUrl: props.baseUrl }),
    });

  const webhook =
    props.webhookSecret === undefined
      ? undefined
      : {
          provider: "polar",
          decode: polarWebhook({
            secret: props.webhookSecret,
            ...(props.tiers === undefined ? {} : { tiers: props.tiers }),
            ...(props.webhookToleranceSeconds === undefined
              ? {}
              : { toleranceSeconds: props.webhookToleranceSeconds }),
          }),
        };

  return PaymentsPolar({
    bindings: polarBindings(client, props),
    ...(props.tiers === undefined ? {} : { tiers: props.tiers }),
    ...(webhook === undefined ? {} : { webhook }),
  });
};

/** The capabilities a Polar deployment can declare. */
export const POLAR_CAPABILITIES: ReadonlyArray<PaymentCapability> = [
  "checkout",
  "invoice",
  "refund",
  "portal",
  "setup",
  "usage",
  "quantity",
];

/** Back a provider declaration with Polar. */
export const polarLayer = <Self>(
  tag: ProviderClass<Self, string>,
  props: PolarProps,
): Layer.Layer<Self> => tag.layerValue(() => polarProvider(props));

/** The environment keys the deploy writes and the Worker reads. */
const envPart = (value: string): string => value.toUpperCase().replace(/[^A-Z0-9]/g, "_");

export const polarEnvKey = {
  apiKey: "POLAR_API_KEY",
  server: "POLAR_SERVER",
  origin: "POLAR_ORIGIN",
  webhookSecret: "POLAR_WEBHOOK_SECRET",
  /** The one-time product a proration is billed as; absent means no invoice capability. */
  invoiceProductId: "POLAR_INVOICE_PRODUCT_ID",
  product: (tier: string) => `POLAR_PRODUCT_${envPart(tier)}`,
  meter: (feature: string) => `POLAR_METER_${envPart(feature)}`,
} as const;

/** The runtime environment: the keys `polarBindings` writes, as strings. */
export type PolarEnv = Readonly<Record<string, string>>;

/** The deploy's bindings: the same keys, with Outputs the deploy resolves. */
export type PolarEnvBindings = Readonly<
  Record<
    string,
    | Output.Output<string, never>
    | Output.Output<Redacted.Redacted<string>, never>
    | Redacted.Redacted<string>
    | string
  >
>;

type PolarBindingValue =
  | Output.Output<string, never>
  | Output.Output<Redacted.Redacted<string>, never>
  | Redacted.Redacted<string>
  | string;

/** The flat env a deploy installs for the Worker, derived from the sold products. */
export const polarEnvBindings = (
  props: Pick<PolarProps, "server" | "origin" | "invoiceProductId">,
  sold: {
    readonly products: Readonly<Record<string, Output.Output<string>>>;
    readonly meters: Readonly<Record<string, string>>;
  },
  webhookSecret: Output.Output<Redacted.Redacted<string>, never>,
  accessToken: Redacted.Redacted<string>,
) => {
  const bindings = new Map<string, PolarBindingValue>([
    [polarEnvKey.apiKey, accessToken],
    [polarEnvKey.server, props.server ?? "production"],
    [polarEnvKey.origin, props.origin],
    [polarEnvKey.webhookSecret, webhookSecret],
  ]);

  if (props.invoiceProductId !== undefined) {
    bindings.set(polarEnvKey.invoiceProductId, props.invoiceProductId);
  }

  for (const [tier, product] of Object.entries(sold.products)) {
    // SAFETY: a sold product is an Output from a resource with no error channel.
    bindings.set(polarEnvKey.product(tier), product as Output.Output<string, never>);
  }

  for (const [feature, meter] of Object.entries(sold.meters)) {
    bindings.set(polarEnvKey.meter(feature), meter);
  }

  return Object.fromEntries(bindings);
};

/** The runtime tier map the declaration states, filled with the deploy's products. */
export const polarTiersFromEnv = (
  tiers: Readonly<Record<string, TierPrice>> | undefined,
  env: PolarEnv,
): Readonly<Record<string, PolarTier>> =>
  Object.fromEntries(
    Object.entries(tiers ?? {}).map(([tier, value]) => {
      const mapped = normalizeTierPrice(value);

      return [
        tier,
        {
          price: mapped.price,
          productId: env[polarEnvKey.product(tier)] ?? "",
          ...(mapped.kind === "one_off" || Object.keys(mapped.usage).length === 0
            ? {}
            : { usage: mapped.usage }),
          ...(mapped.kind === "one_off" || Object.keys(mapped.seats).length === 0
            ? {}
            : { seats: mapped.seats }),
        } satisfies PolarTier,
      ];
    }),
  );

/** The usage features a tier map meters, in declaration order. */
const usageFeaturesOf = (
  tiers: Readonly<Record<string, TierPrice>> | undefined,
): ReadonlySet<string> =>
  new Set(
    Object.values(tiers ?? {}).flatMap((value) => Object.keys(normalizeTierPrice(value).usage)),
  );

/** The meters the declaration's usage features name, filled from the environment. */
const polarRuntimeMeters = (
  tiers: Readonly<Record<string, TierPrice>> | undefined,
  env: PolarEnv,
): Readonly<Record<string, string>> =>
  Object.fromEntries(
    [...usageFeaturesOf(tiers)].map((feature) => [feature, env[polarEnvKey.meter(feature)] ?? ""]),
  );

/**
 * The flat environment `Polar.live` reads, resolved through `Config` so a
 * provided `ConfigProvider` is honored.
 *
 * A deployment that runs without a Polar token gets `none` rather than a
 * provider with an empty token, so the same Worker can build a local world in
 * development and a Polar one where `POLAR_API_KEY` is set. Every key is the
 * one `polarEnvBindings` writes; the origin is `POLAR_ORIGIN`, and a tier's
 * product id is `POLAR_PRODUCT_<TIER>`.
 *
 * ### A Worker that sells through Polar when it has a token
 * **Example:** One environment, two worlds
 * ```typescript
 * const env = yield* Polar.envFromConfig(Tag.tiers);
 *
 * const world = Option.match(env, {
 *   onNone: () => manualWorld,
 *   onSome: (env) => polarWorld.pipe(Layer.provide(Polar.live(Tag, env))),
 * });
 * ```
 *
 * @primitive
 * @product Polar
 */
export const polarEnvFromConfig = (
  tiers: Readonly<Record<string, TierPrice>> | undefined,
): Effect.Effect<Option.Option<PolarEnv>> =>
  Effect.gen(function* () {
    const read = (key: string) => Config.String(key).pipe(Config.withDefault(""));
    const apiKey = (yield* read(polarEnvKey.apiKey)).trim();

    if (apiKey === "") return Option.none();

    const env = new Map<string, string>([
      [polarEnvKey.apiKey, apiKey],
      [polarEnvKey.server, (yield* read(polarEnvKey.server)).trim() || "production"],
      [polarEnvKey.origin, (yield* read(polarEnvKey.origin)).trim() || "http://localhost"],
    ]);

    const secret = (yield* read(polarEnvKey.webhookSecret)).trim();

    if (secret !== "") env.set(polarEnvKey.webhookSecret, secret);

    const invoiceProductId = (yield* read(polarEnvKey.invoiceProductId)).trim();

    if (invoiceProductId !== "") env.set(polarEnvKey.invoiceProductId, invoiceProductId);

    for (const tier of Object.keys(tiers ?? {})) {
      const productId = (yield* read(polarEnvKey.product(tier))).trim();

      if (productId !== "") env.set(polarEnvKey.product(tier), productId);
    }

    for (const feature of usageFeaturesOf(tiers)) {
      const meter = (yield* read(polarEnvKey.meter(feature))).trim();

      if (meter !== "") env.set(polarEnvKey.meter(feature), meter);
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
 * can hand this to `moneyRoutes`; a Worker provides `Polar.live`.
 */
export const polarValue = <Self>(
  tag: ProviderClass<Self, string>,
  env: PolarEnv,
  client?: PolarClient,
): MoneyProvider<"merchant_of_record"> =>
  polarProvider({
    accessToken: env[polarEnvKey.apiKey] ?? "",
    server: env[polarEnvKey.server] === "production" ? "production" : "sandbox",
    origin: env[polarEnvKey.origin] ?? "http://localhost",
    tiers: polarTiersFromEnv(tag.tiers, env),
    meters: polarRuntimeMeters(tag.tiers, env),
    ...(env[polarEnvKey.invoiceProductId] === undefined
      ? {}
      : { invoiceProductId: env[polarEnvKey.invoiceProductId] }),
    ...(env[polarEnvKey.webhookSecret] === undefined
      ? {}
      : { webhookSecret: Redacted.make(env[polarEnvKey.webhookSecret]) }),
    ...(client === undefined ? {} : { client }),
  });

/** The layer behind a declaration, from the Worker's environment. */
export const polarLive = <Self>(
  tag: ProviderClass<Self, string>,
  env: PolarEnv,
  client?: PolarClient,
): Layer.Layer<Self> => tag.layerValue(() => polarValue(tag, env, client));

/** The declaration a Polar tag starts from: kind, capabilities, webhook, tiers. */
export const polarDeclaration = (tiers: Readonly<Record<string, TierPrice>>): ProviderOptions => ({
  kind: "merchant_of_record",
  capabilities: POLAR_CAPABILITIES,
  tiers,
  webhook: true,
});

/**
 * Polar as a merchant of record, ready for `Deploy.BillingStack`.
 *
 * One call, no bindings to wire: `Polar()` returns the `Provider` the catalog
 * needs, with the tier → product mapping and the price the catalog states, so
 * `BillingStack` can refuse a mapping that disagrees at deploy time.
 *
 * It owns tax, receipts and payments; paykit keeps the entitlement. Polar's
 * benefits are written as a consequence of a tier change and never read back —
 * `check()` answers from paykit's own read model.
 *
 * Polar is the one vendor with no Alchemy package, which is why paykit publishes
 * this one. It is paykit-shaped on purpose: a general provider would need its
 * own users and release train to justify the same maintenance.
 *
 * A deployment declares a `Provider` tag and backs it with `Polar.live`; the
 * value form below is the lower-level provider a test or conformance suite uses.
 *
 * **Example:** A merchant of record behind the catalog
 * ```typescript
 * const polar = Polar({
 *   accessToken: yield* Config.String("POLAR_API_KEY"),
 *   origin: "https://app.example.com",
 *   tiers: { pro: { price: proPrice, productId: "prod_123" } },
 * });
 *
 * yield* Deploy.BillingStack("Billing", { money: [polar], catalog });
 * ```
 *
 * @primitive
 */
export const Polar = Object.assign(polarProvider, {
  layer: polarLayer,
  value: polarValue,
  live: polarLive,
  envKey: polarEnvKey,
  envFromConfig: polarEnvFromConfig,
  tiersOf,
  tiersFromEnv: polarTiersFromEnv,
  signWebhook: polarSignWebhook,
  capabilities: POLAR_CAPABILITIES,
  declaration: polarDeclaration,
});

/** The price a tier is sold at, or `null` when Polar has no mapping for it. */
export const polarPriceOf = (props: Pick<PolarProps, "tiers">, tier: string): Price | null =>
  props.tiers?.[tier]?.price ?? null;
