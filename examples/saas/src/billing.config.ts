import { Paykit } from "@potion.run/paykit";
import { BillingDatabaseLive } from "./BillingDatabase.ts";
import { credits100k, saasCatalog } from "./catalog.ts";

/**
 * The money provider the example runs by default.
 *
 * `Memory()` has the whole capability set and moves no money, which is what a
 * keyless example needs: the purchase, the refill, the portal and the refund
 * all answer, and the deploy still validates every plan's price against a
 * provider that can sell it. It is not a production provider — swap it for
 * `Stripe({ tiers, meters, webhookSecret })` from `@potion.run/paykit-stripe`
 * and nothing else in this file moves (`examples/stripe` is that deploy).
 *
 * `Manual()` is the other honest keyless choice, but it sells through an
 * invoice and cannot charge a saved method, so the refill line would record
 * `TopUpFailed` instead of buying the pack.
 */
export const Provider = Paykit.MemoryProvider;

/** A fresh in-memory provider for every world build. */
export const ProviderLive = Paykit.memoryLayer();

/**
 * The auto top-up policy's fallback: the pack a tier buys when its own line
 * names none. A tier's line is catalog data, but installing the policy is the
 * deployment's call — without it a crossing records nothing and the line is
 * inert. The tier's own `pack` and `cooldown` win over these.
 */
export const refill = { pack: credits100k.id } as const;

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
  catalog: saasCatalog,
  money: [Provider],
  database: BillingDatabaseLive,
  store: Paykit.D1Store(),
};
