---
title: "plan"
description: "Declare a plan."
---

> **Source:** [`packages/paykit/src/Plan.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/Plan.ts#L35)
> **Kind:** Primitive

Declare a plan. The alias is the public spelling while commands migrate.

The id keeps its literal, so a catalog written `as const` can derive
`PlanIdOf<typeof catalog>` instead of a hand-kept string list. The tier
constructor stays widened to `Tier`, so a helper that accepts a plan is not
narrowed by whichever id it was called with.

## Declaring a plan

```typescript
const pro = plan({
  id: "pro",
  price: { amount: 1_900, currency: "usd", interval: "month" },
  grants: [planItem(messages, { included: 2_000, overage: "bill" })],
});

const id: "pro" = pro.id;
```
