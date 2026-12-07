---
title: "Payments"
description: "Exports `normalizeTierPrice`, `defineMoneyProvider`, `Provider`, `providerSet`, `resolveProvider`."
---

> **Source:** [`packages/paykit/src/Payments.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/Payments.ts#L503)

## normalizeTierPrice

> **Kind:** Primitive

Read a tier price in either form the deploy accepts. Pure, so a deploy maps
a price the same way every time.

### Reading a tier's price

```ts
const pro = normalizeTierPrice({ price: proPrice, usage: { messages: messagePrice } });
const free = normalizeTierPrice(freePrice);

// `pro.kind` and `free.kind` are both "subscription", and each usage map is
// present even when the tier states none.
```

## defineMoneyProvider

> **Kind:** Primitive

Build a `MoneyProvider` from the operations a vendor implements.

The declaration is the implementation: a present operation is a capability
the provider declares, and an absent one is a typed `ProviderCapabilityMissing`
rather than a stub that quietly does nothing. The layer, the `PaymentsProvider`
name and the price maps the deploy compares with the catalog are built here
once, so a vendor package writes only the calls it makes and a third provider
does not re-derive what every provider has in common.

### Declaring a provider

```ts
const acme = defineMoneyProvider({
  name: "acme",
  kind: "processor",
  operations: {
    createCheckout: ({ account, tier }) => acme.checkout({ account, tier }),
    refund: ({ chargeId, amount }) => acme.refund({ chargeId, amount }),
  },
  tiers: { pro: { price: proPrice } },
});

// `acme.capabilities` is `new Set(["checkout", "refund"])`, `acme.prices`
// is `{ pro: proPrice }`, and `Paykit.BillingStack(…, { money: [acme] })`
// refuses a catalog that prices any other tier.
```

## Provider

> **Kind:** Primitive

Declare a provider. The tag is what the deploy reads and the world requires;
the layer is where the vendor lives.

### Declaring a provider

```ts
export class Acme extends Paykit.Provider<Acme>()("acme", {
  kind: "processor",
  capabilities: ["checkout", "refund"],
  tiers: { pro: { price: proPrice } },
}) {}
```

## providerSet

> **Kind:** Primitive

The set, with every provider's services built once, in the caller's scope.

An `Effect` because building a provider's layer acquires whatever that layer
acquires. The world builds this once, so a provider's client lives as long as
the world does — for a Worker that builds its world per request, that is the
request; for a process that builds it once, the process.

### Building a set

```ts
const set = yield* providerSet([Stripe({ ... }), Polar({ ... })]);
const chosen = resolveProvider(set, refs);
```

## resolveProvider

> **Kind:** Primitive

The provider that serves an account, with the context its world built.

A binding resolves once per call and then provides `context` — never
`provider.payments` — so a deployment with several providers builds each one
at startup instead of rebuilding a layer on every money operation.

### Providing the provider that serves one account

```ts
const chosen = resolveProvider(yield* PaymentsRouter, standing.refs);

if (chosen === null) return yield* new ProviderCapabilityMissing({ provider: "none", op: "createInvoice" });

yield* Effect.provide(invoice(chosen.provider), chosen.context);
```
