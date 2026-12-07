import { Paykit } from "@potion.run/paykit";
import { BillingDatabaseLive } from "./BillingDatabase.ts";
import { billingCatalog } from "./catalog.ts";

/**
 * The provider the example runs by default: `Manual` sells through an invoice,
 * so the example needs no key and no account. The tag is the declaration the
 * deploy validates; `ProviderLive` is the runtime the world is provided.
 * Swapping in a Stripe or Polar tag and its layer lights up the checkout and
 * webhook routes and nothing else moves.
 *
 * It is a declaration of its own rather than a read of `providers[0]`, so the
 * type is the provider's own — `ManualProvider` — everywhere it is imported.
 */
export const Provider = Paykit.ManualProvider;

/** A fresh manual provider for every world build. */
export const ProviderLive = Paykit.manualLayer();

/**
 * The one declaration the deploy, the Worker and the tests read. The catalog is
 * plain data; the provider and the store are the example's choices.
 *
 * `store` is the deploy-time record. The Worker's runtime is the same
 * declaration carries `database: BillingDatabaseLive`, so the deploy migrates
 * through it and the Worker hosts on it — one ledger, named once.
 *
 * `satisfies` keeps the declaration's own types: `providers` stays a one-element
 * tuple whose element is `Provider`, not a widened `MoneyProvider[]`.
 */
export const billing = {
  catalog: billingCatalog,
  money: [Provider],
  database: BillingDatabaseLive,
  store: Paykit.D1Store(),
};
