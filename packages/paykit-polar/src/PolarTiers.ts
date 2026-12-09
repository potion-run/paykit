import {
  pricingOf,
  type CatalogInput,
  type Pricing,
  type TierPrice,
  type UnitPrice,
} from "@potion.run/paykit";

/**
 * The catalog's purchasable tiers as the map a Polar declaration takes.
 *
 * A plan with no price is not sold: a free plan has nothing for Polar to
 * charge, so it is left out and the deployment enrols on it locally. Every
 * `overage: "bill"` allowance becomes a metered price keyed by its feature,
 * and every priced non-consumable becomes a per-seat price, so the vendor
 * invoices the same numbers the ledger records.
 *
 * The result states no product ids: `PolarBilling` creates the products and
 * fills them in, and a hand-written `Polar()` declares the ids beside it.
 *
 * ### Selling a catalog through Polar
 * **Example:** One tier map for the provider and its products
 * ```typescript
 * const tiers = Polar.tiersOf(catalog);
 *
 * const polar = yield* PolarBilling("Polar", { origin, tiers });
 * ```
 *
 * @primitive
 * @product Polar
 */
export const tiersOf = (catalog: CatalogInput) => {
  const tiers = new Map<string, TierPrice>();

  for (const plan of catalog.tiers ?? catalog.plans ?? []) {
    if (plan.price === undefined) continue;

    // A pack is a single payment: Polar's one-time product cannot carry a
    // metered or a per-seat price, so neither is derived for it.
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
