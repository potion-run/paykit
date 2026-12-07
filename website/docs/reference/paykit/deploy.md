---
title: "Deploy"
description: "The deploy-time verbs as one namespace, so a stack reads Deploy.BillingStack the way a Worker reads Paykit.Check."
---

> **Source:** [`packages/paykit/src/Deploy.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/Deploy.ts#L41)
> **Kind:** Primitive · **Product:** Billing

The deploy-time verbs as one namespace, so a stack reads `Deploy.BillingStack`
the way a Worker reads `Paykit.Check`.

Nothing here is importable from `@potion.run/paykit` on purpose: the resource
and its provider group pull Alchemy's deploy half, which reaches Node's
filesystem and crypto modules. A Worker imports the runtime entry, a stack
imports this one, and the two trees never meet in one bundle.

## A stack that records a catalog

```typescript
import { Deploy } from "@potion.run/paykit/Deploy";

export default Alchemy.Stack(
  "MyApp",
  { providers: Layer.mergeAll(Cloudflare.providers(), Deploy.providers()) },
  Effect.gen(function* () {
    const billing = yield* Deploy.BillingStack("Billing", {
      catalog: { features: [messages], tiers: [free, pro] },
      money: [Paykit.ManualProvider],
      store: Paykit.MemoryStore(),
    });

    return { tiers: billing.tiers };
  }),
);
```
