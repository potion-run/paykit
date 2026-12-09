---
title: "Stripe"
description: "Exports `stripeTiersFromEnv`, `stripeEnvFromConfig`, `Stripe`."
---

> **Source:** [`packages/paykit-stripe/src/Stripe.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit-stripe/src/Stripe.ts#L481)

## stripeTiersFromEnv

> **Kind:** Primitive · **Product:** Stripe

The runtime tier map the declaration states, filled with the deploy's handles.

`Stripe.live` reads the environment through this, so a Worker never restates
the lookup keys `StripeBilling` installed: a tier's base price is
`STRIPE_PRICE_<TIER>`, its metered price for a feature is
`STRIPE_USAGE_<TIER>_<FEATURE>`, and its seat price is
`STRIPE_SEAT_<TIER>_<FEATURE>`. A handle the environment does not carry is
left off, so the provider answers for it rather than being handed `undefined`.

The values are Stripe's own `StripeTier`: the price the catalog states beside
the lookup key, never a price id, because a replaced price keeps its key and
loses its id. A one-off tier keeps only its price, matching the deploy: a
one-time Stripe price carries neither a meter nor a seat.

`tiers` is the map `StripeBilling` was declared with, and `env` is the flat
environment that call installed.

### Resolving a deployment's handles

```typescript
const tiers = Stripe.tiersFromEnv(Tag.tiers, env);
```

## stripeEnvFromConfig

> **Kind:** Primitive · **Product:** Stripe

The flat environment `Stripe.live` reads, resolved through `Config` so a
provided `ConfigProvider` is honored.

A deployment that runs without a Stripe secret key gets `none` rather than a
provider with an empty key, so the same Worker can build a local world in
development and a Stripe one where `STRIPE_SECRET_KEY` is set. Every key is
the one `stripeBindings` writes: the origin is `STRIPE_ORIGIN`, the endpoint's
secret is `STRIPE_WEBHOOK_SECRET`, and a tier's handles are
`STRIPE_PRICE_<TIER>`, `STRIPE_USAGE_<TIER>_<FEATURE>`, `STRIPE_SEAT_<TIER>_<FEATURE>`
and `STRIPE_METER_<FEATURE>`.

### A Worker that sells through Stripe when it has a key

```typescript
const env = yield* Stripe.envFromConfig(Tag.tiers);

const world = Option.match(env, {
  onNone: () => manualWorld,
  onSome: (env) => stripeWorld.pipe(Layer.provide(Stripe.live(Tag, env))),
});
```

## Stripe

> **Kind:** Primitive

Stripe as a processor, ready for `Deploy.BillingStack`.

One call, no bindings to wire: `Stripe()` returns the `Provider` the catalog
needs, with the tier → price mapping and the price the catalog states, so
`BillingStack` can refuse a mapping that disagrees at deploy time.

It moves money; paykit keeps the entitlement, and `check()` answers from
paykit's own read model rather than from anything read back out of Stripe.

A deployment declares a `Provider` tag and backs it with `Stripe.layer`; the
value form above is the lower-level provider a test or conformance suite uses.

```typescript
export class Billing extends Paykit.Provider<Billing>()("stripe", {
  kind: "processor",
  capabilities: STRIPE_CAPABILITIES,
  tiers: stripeTiers,
  webhook: true,
}) {}

const World = Paykit.world({ ...billing, money: [Billing] }).pipe(
  Layer.provide(Stripe.layer(Billing, stripeProps)),
);
```

### Selling a tier with Stripe

```typescript
const stripe = Stripe({
  secretKey: yield* Config.redacted("STRIPE_SECRET_KEY"),
  origin: "https://app.example.com",
  tiers: { pro: { price: proPrice, priceId: "price_123" } },
});

yield* Deploy.BillingStack("Billing", { money: [stripe], catalog });
```
