import {
  pricingOf,
  type CatalogInput,
  type Pricing,
  type TierPrice,
  type UnitPrice,
} from "@potion.run/paykit";

/**
 * The catalog's purchasable tiers as the map a Stripe declaration takes.
 *
 * A plan with no price is not sold: a free plan has nothing for Stripe to
 * charge, so it is left out and the deployment enrols on it locally. Every
 * `overage: "bill"` allowance becomes a metered price keyed by its feature, and
 * every priced non-consumable becomes a per-seat price, so the vendor invoices
 * the same numbers the ledger records.
 *
 * The result states no lookup keys: `StripePrices` creates the prices and
 * `StripeBilling` fills their keys in, and a hand-written `Stripe()` declares
 * the keys beside it. A pack is a single payment: Stripe cannot put a metered or
 * a per-seat price on a one-time price, so neither is derived for it.
 *
 * ### Selling a catalog through Stripe
 * **Example:** One tier map for the provider and its prices
 * ```typescript
 * const tiers = Stripe.tiersOf(catalog);
 *
 * const stripe = yield* StripeBilling("Stripe", { origin, secretKey, tiers });
 * ```
 *
 * @primitive
 * @product Stripe
 */
export const tiersOf = (catalog: CatalogInput) => {
  const tiers = new Map<string, TierPrice>();

  for (const plan of catalog.tiers ?? catalog.plans ?? []) {
    if (plan.price === undefined) continue;

    // A pack is a single payment: Stripe's one-time price cannot carry a
    // metered or a per-seat item, so neither is derived for it.
    if (plan.kind === "one_off") {
      tiers.set(plan.id, { price: plan.price, kind: "one_off" });
      continue;
    }

    const usage = new Map<string, Pricing>();
    const seats = new Map<string, UnitPrice>();

    for (const grant of plan.grants) {
      if (grant.kind === "non_consumable") {
        if (grant.unitPrice !== undefined) seats.set(grant.feature, grant.unitPrice);
        continue;
      }

      // Only a billed feature reaches the vendor's invoice. A blocked or an
      // allowed overage is the ledger's business, and a credit-priced feature
      // spends the local pool, so neither becomes a meter.
      if (grant.overage !== "bill") continue;

      const pricing = pricingOf(grant);

      if (pricing !== null) usage.set(grant.feature, pricing);
    }

    tiers.set(plan.id, {
      price: plan.price,
      usage: Object.fromEntries(usage),
      seats: Object.fromEntries(seats),
    });
  }

  return Object.fromEntries(tiers);
};
