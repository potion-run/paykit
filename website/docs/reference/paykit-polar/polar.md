---
title: "Polar"
description: "Exports `polarEnvFromConfig`, `Polar`."
---

> **Source:** [`packages/paykit-polar/src/Polar.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit-polar/src/Polar.ts#L483)

## polarEnvFromConfig

> **Kind:** Primitive · **Product:** Polar

The flat environment `Polar.live` reads, resolved through `Config` so a
provided `ConfigProvider` is honored.

A deployment that runs without a Polar token gets `none` rather than a
provider with an empty token, so the same Worker can build a local world in
development and a Polar one where `POLAR_API_KEY` is set. Every key is the
one `polarEnvBindings` writes; the origin is `POLAR_ORIGIN`, and a tier's
product id is `POLAR_PRODUCT_<TIER>`.

### A Worker that sells through Polar when it has a token

```typescript
const env = yield* Polar.envFromConfig(Tag.tiers);

const world = Option.match(env, {
  onNone: () => manualWorld,
  onSome: (env) => polarWorld.pipe(Layer.provide(Polar.live(Tag, env))),
});
```

## Polar

> **Kind:** Primitive

Polar as a merchant of record, ready for `Deploy.BillingStack`.

One call, no bindings to wire: `Polar()` returns the `Provider` the catalog
needs, with the tier → product mapping and the price the catalog states, so
`BillingStack` can refuse a mapping that disagrees at deploy time.

It owns tax, receipts and payments; paykit keeps the entitlement. Polar's
benefits are written as a consequence of a tier change and never read back —
`check()` answers from paykit's own read model.

Polar is the one vendor with no Alchemy package, which is why paykit publishes
this one. It is paykit-shaped on purpose: a general provider would need its
own users and release train to justify the same maintenance.

A deployment declares a `Provider` tag and backs it with `Polar.live`; the
value form below is the lower-level provider a test or conformance suite uses.

### Examples

```typescript
const polar = Polar({
  accessToken: yield* Config.String("POLAR_API_KEY"),
  origin: "https://app.example.com",
  tiers: { pro: { price: proPrice, productId: "prod_123" } },
});

yield* Deploy.BillingStack("Billing", { money: [polar], catalog });
```
