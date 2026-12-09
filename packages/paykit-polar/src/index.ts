// Polar for paykit: one call that returns a `Payments` provider, and the
// products its tiers are sold as, provisioned from the catalog.
// This package is paykit-shaped on purpose — see ../../AGENTS.md (Providers are ports).
export {
  POLAR_CAPABILITIES,
  Polar,
  polarBindings,
  polarDeclaration,
  polarEnvBindings,
  polarEnvFromConfig,
  polarEnvKey,
  polarLayer,
  polarLive,
  polarPriceOf,
  polarTiersFromEnv,
  polarValue,
} from "./Polar.ts";

export type {
  PolarClient,
  PolarEnv,
  PolarEnvBindings,
  PolarProps,
  PolarServer,
  PolarTier,
} from "./Polar.ts";

// The catalog's prices and the vendor map a declaration takes.
export { tiersOf } from "./PolarTiers.ts";

// The port mapping `Polar` wraps, for a caller that brings its own bindings.
export { PaymentsPolar, resolvePolarProductId } from "./Payments.ts";

export type { PaymentsPolarProps, PolarBindings, PolarProductId } from "./Payments.ts";

export { distilledPolarClient, POLAR_BASE_URL, polarBaseUrl } from "./PolarClient.ts";

export type { PolarClientConfig } from "./PolarClient.ts";

// The deploy's token: `POLAR_API_KEY` in the environment, otherwise the
// selected `ALCHEMY_PROFILE`.
export {
  PolarAuth,
  POLAR_API_BASE_URL_ENV,
  POLAR_API_KEY_ENV,
  POLAR_AUTH_PROVIDER_NAME,
} from "./AuthProvider.ts";

export type { PolarAuthConfig, PolarResolvedCredentials } from "./AuthProvider.ts";

export {
  Credentials,
  CredentialsFromEnv,
  DEFAULT_API_BASE_URL,
  fromApiKey,
  fromAuthProvider,
} from "./Credentials.ts";

export type { CredentialsConfig } from "./Credentials.ts";

export {
  PolarPrices,
  declaredProductNames,
  priceDeclarations,
  productNameOf,
  productNamePrefixOf,
  retiredProducts,
  soldTiers,
} from "./Prices.ts";

export type {
  FoundProduct,
  ProductDeclaration,
  ProductUsageDeclaration,
  SoldPrices,
  SoldProduct,
} from "./Prices.ts";

// Provisioning and the provider in one call, for the common deployment.
export { PolarBilling } from "./PolarBilling.ts";

export type { PolarBillingProps, PolarBillingProvider } from "./PolarBilling.ts";

export { RetiredProducts } from "./RetiredProducts.ts";

export type { ArchivedProducts } from "./RetiredProducts.ts";

export { PAYKIT_TIER, Product } from "./Product.ts";

export type { ProductUsage } from "./Product.ts";

export {
  Meter,
  MeterProvider,
  PAYKIT_FEATURE,
  meterAggregationOf,
  meterEventNameOf,
  meterFilterOf,
  meterNameOf,
} from "./Meter.ts";

export type { MeterProps } from "./Meter.ts";

export type { ProductProps } from "./Product.ts";

export { Providers, polarProviders } from "./Providers.ts";

export type { PolarProvidersProps } from "./Providers.ts";

// The delivery destination: created by the deploy, verified by the Worker.
export {
  DEFAULT_WEBHOOK_PATH,
  POLAR_WEBHOOK_EVENTS,
  PolarWebhookSecretMissing,
  WebhookEndpoint,
  WebhookEndpointProvider,
  polarWebhookEndpoint,
  webhookEndpointNameOf,
  webhookEndpointNamePrefixOf,
  webhookEndpointUrlOf,
  webhookSecretOrFail,
} from "./WebhookEndpoint.ts";

export type { WebhookEndpointFormat, WebhookEndpointProps } from "./WebhookEndpoint.ts";

// The other half: the webhook that activates a standing.
export { polarSignWebhook } from "./PolarSign.ts";

export { polarWebhook } from "./Webhooks.ts";

export type { PolarWebhookError, PolarWebhookProps, PolarWebhookRequest } from "./Webhooks.ts";
