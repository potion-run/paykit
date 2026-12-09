---
title: "tiersOf"
description: "The catalog's purchasable tiers as the map a Polar declaration takes."
---

> **Source:** [`packages/paykit-polar/src/PolarTiers.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit-polar/src/PolarTiers.ts#L9)
> **Kind:** Primitive · **Product:** Polar

The catalog's purchasable tiers as the map a Polar declaration takes.

A plan with no price is not sold: a free plan has nothing for Polar to
charge, so it is left out and the deployment enrols on it locally. Every
`overage: "bill"` allowance becomes a metered price keyed by its feature,
and every priced non-consumable becomes a per-seat price, so the vendor
invoices the same numbers the ledger records.

The result states no product ids: `PolarBilling` creates the products and
fills them in, and a hand-written `Polar()` declares the ids beside it.

## Selling a catalog through Polar

```typescript
const tiers = Polar.tiersOf(catalog);

const polar = yield* PolarBilling("Polar", { origin, tiers });
```
