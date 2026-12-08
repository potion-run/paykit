---
title: "EffectUI"
description: "Exports `make`, `makeAdmin`."
---

> **Source:** [`packages/paykit/src/EffectUI.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/EffectUI.ts#L69)

## make

> **Kind:** Primitive · **Product:** Usage

The tenant Api as an Effect UI client: one Command per served command, the
`Entitlements` and `BillingState` View streams, and the `AccountEvents`
subscription read. `make` wires the transport, so the returned `layer` is
what a page provides.

The naming, the cache keys and the invalidation are `@alchemy.run/domain`'s:
a command invalidates the queries whose `waitsFor` its events reach, and a
View's open stream pushes a change to every reader, so a console needs no
refetch of its own. `ui` is `EffectUI.make`'s options — freshness, per-command
invalidation and optimistic patches, per-view stream TTL.

### A page over the tenant Api

```typescript
import * as EffectUI from "effect/ui";
import { make } from "@potion.run/paykit/effect-ui";

const ui = make({ url: "/api/billing", staleTime: "5 seconds" });

const page = Effect.gen(function* () {
  const track = yield* ui.TrackUsage;
  const entitlements = yield* ui.Entitlements;

  yield* track({ input: { feature: "messages", value: 1, idempotencyKey: requestId } });
  return yield* entitlements({ key: account });
}).pipe(Effect.provide(ui.layer), Effect.provide(EffectUI.Query.layer()));
```

## makeAdmin

> **Kind:** Primitive · **Product:** Console

The operator Api as an Effect UI client: every admin command, the two guarded
views, and the account events. The same shape as `make`, over the Api that
declares `Admin` — a tenant session cannot reach one.

### A console over the admin Api

```typescript
import { makeAdmin } from "@potion.run/paykit/effect-ui";

const ops = makeAdmin({ url: "/admin/billing" });

Effect.gen(function* () {
  const grant = yield* ops.GrantCredits;
  yield* grant({ input: { account, amount: 250 }, commandId: ticketId });
}).pipe(Effect.provide(ops.layer), Effect.provide(EffectUI.Query.layer()));
```
