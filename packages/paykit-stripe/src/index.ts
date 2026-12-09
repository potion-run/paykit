// Stripe for paykit: one call that returns a `Payments` provider.
// This package is paykit-shaped on purpose — see ../../AGENTS.md (Providers are ports).
export {
  STRIPE_CAPABILITIES,
  Stripe,
  stripeClientBindings,
  stripeDeclaration,
  stripeEnvFromConfig,
  stripeEnvKey,
  stripeLayer,
  stripeLive,
  stripePriceOf,
  stripeTiersFromEnv,
  stripeValue,
} from "./Stripe.ts";

// The catalog's prices and the tier map a declaration takes.
export { tiersOf } from "./StripeTiers.ts";

// The port mapping `Stripe` wraps, for a caller that brings its own bindings.
export { PaymentsStripe } from "./Payments.ts";

export type { PaymentsStripeProps, StripeBindings } from "./Payments.ts";

export type {
  StripeClient,
  StripeEnv,
  StripeEnvBindings,
  StripeOrigin,
  StripeProps,
  StripeTier,
  StripeUsagePrice,
} from "./Stripe.ts";

export { distilledStripeClient, STRIPE_API_BASE_URL, stripeBaseUrl } from "./StripeClient.ts";

// The deploy half: the catalog creates the prices its tiers are sold at.
export {
  StripePrices,
  lookupKeyOf,
  declaredLookupKeys,
  meterEventNameOf,
  meteredLookupKeyOf,
  retiredPrices,
  lookupKeyPrefixOf,
  priceDeclarations,
  soldTiers,
  tierOfDeclaration,
} from "./Prices.ts";

export type { PriceDeclaration, SoldPrices, UsagePriceDeclaration } from "./Prices.ts";

export type { StripeClientConfig } from "./StripeClient.ts";

// The metered-price resource for a package or a ladder; `StripePrices` uses it.
export {
  MeteredPrice,
  MeteredPriceLookupKeyNotTransferred,
  MeteredPriceProvider,
  meteredPriceNameOf,
  stripeTiersOf,
  stripeTransformOf,
} from "./MeteredPrice.ts";

export type { MeteredPriceProps } from "./MeteredPrice.ts";

// The endpoint the deploy converges, so no dashboard step and no hand-copied
// secret: the events the decoder handles, and the resource that mints it.
export {
  DEFAULT_WEBHOOK_PATH,
  STRIPE_WEBHOOK_EVENTS,
  StripeWebhookSecretMissing,
  stripeWebhookEndpoint,
  stripeWebhookUrl,
} from "./WebhookEndpoint.ts";

// The other half of a deployment: the webhook that activates a standing.
export { stripeSignWebhook } from "./StripeSign.ts";

export { stripeWebhook } from "./Webhooks.ts";

export type { StripeWebhookError, StripeWebhookProps, StripeWebhookRequest } from "./Webhooks.ts";

export { RetiredPrices } from "./RetiredPrices.ts";

export type { ArchivedPrices } from "./RetiredPrices.ts";

// Provisioning and the provider in one call, for the common deployment.
export { StripeBilling } from "./StripeBilling.ts";

export type {
  StripeBillingProps,
  StripeBillingProvider,
  StripeBillingWebhook,
} from "./StripeBilling.ts";
