---
title: "Test"
description: "The world a test runs: Paykit.world with the two choices a test should not have to make — the development guards and both binding surfaces — and no database, so every test starts with a fresh Domain.InMemory model and a MemoryBillingReadStore."
---

> **Source:** [`packages/paykit/src/Test.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/Test.ts#L32)
> **Kind:** Primitive

The world a test runs: `Paykit.world` with the two choices a test should not
have to make — the development guards and both binding surfaces — and no
database, so every test starts with a fresh `Domain.InMemory` model and a
`MemoryBillingReadStore`.

Everything else is `Paykit.world`: the same catalog validation, the same
bindings, the same provider router. A test that needs SQL provides
`Database/Sqlite` to `Paykit.world` directly.

## The smallest test

```typescript
import { Paykit, Subscription, Test } from "@potion.run/paykit";

const World = Test.world({
  catalog: { features: [messages], tiers: [free] },
  money: [Paykit.Memory()],
});

const account = Subscription.ref("acct_1");

it.live("answers a check after a subscription", () =>
  Effect.gen(function* () {
    const subscribe = yield* Paykit.Subscribe(account.id);
    yield* subscribe({ tier: free.id });

    const check = yield* Paykit.Check(account.id);
    expect((yield* check({ featureId: messages.id })).allowed).toBe(true);
  }).pipe(Effect.provide(World)),
);
```
