---
title: "Tier"
description: "Exports `priceLabel`, `monthlyEquivalentOf`."
---

> **Source:** [`packages/paykit/src/Tier.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/Tier.ts#L90)

## priceLabel

> **Kind:** Primitive

A price as a display label: integer minor units in their currency, formatted
by `Intl.NumberFormat`. The cadence is not part of the label, so a caller
that shows one adds it ("$19.00 / month"). A currency the catalog states
but `Intl` does not know falls back to the code and the minor units, rather
than throwing on a page a validated catalog produced.

### Formatting a price

```typescript
priceLabel({ amount: 1_900, currency: "usd", interval: "month" }); // "$19.00"
priceLabel({ amount: 1_900, currency: "jpy", interval: "month" }); // "¥1,900"
```

## monthlyEquivalentOf

> **Kind:** Primitive

A price's monthly equivalent in minor units: a monthly price unchanged, an
annual one divided by twelve and rounded to the nearest minor unit. It is
the number a pricing page compares when a plan is sold on both cadences,
and the same rounding `AdminReads` uses for monthly revenue.

### Comparing two cadences

```typescript
monthlyEquivalentOf({ amount: 1_900, currency: "usd", interval: "month" }); // 1_900
monthlyEquivalentOf({ amount: 24_000, currency: "usd", interval: "annual" }); // 2_000
```
