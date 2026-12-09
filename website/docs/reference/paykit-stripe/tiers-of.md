---
title: "tiersOf"
description: "The catalog's purchasable tiers as the map a Stripe declaration takes."
---

> **Source:** [`packages/paykit-stripe/src/StripeTiers.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit-stripe/src/StripeTiers.ts#L9)
> **Kind:** Primitive · **Product:** Stripe

The catalog's purchasable tiers as the map a Stripe declaration takes.

A plan with no price is not sold: a free plan has nothing for Stripe to
charge, so it is left out and the deployment enrols on it locally. Every
`overage: "bill"` allowance becomes a metered price keyed by its feature, and
every priced non-consumable becomes a per-seat price, so the vendor invoices
the same numbers the ledger records.

The result states no lookup keys: `StripePrices` creates the prices and
`StripeBilling` fills their keys in, and a hand-written `Stripe()` declares
the keys beside it. A pack is a single payment: Stripe cannot put a metered or
a per-seat price on a one-time price, so neither is derived for it.

## Selling a catalog through Stripe

```typescript
const tiers = Stripe.tiersOf(catalog);

const stripe = yield* StripeBilling("Stripe", { origin, secretKey, tiers });
```
