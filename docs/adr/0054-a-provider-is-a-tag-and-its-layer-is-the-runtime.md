# 0054 — A provider is a tag, and its layer is the runtime

- **Status:** Accepted
- **Date:** 2026-12-07
- **Follows:** [0003](./0003-the-deploy-provisions-the-vendor.md), [0053](./0053-a-provider-is-the-operations-it-implements.md)

## Context

[ADR 0053](./0053-a-provider-is-the-operations-it-implements.md) made a provider one declaration:
`defineMoneyProvider` derives the capability set, the `Payments` layer and the price maps from the
operations. The deployment still carried the declaration as a **value**. A `MoneyProvider` is
name, kind, capabilities, prices, a webhook decoder and a `Layer`; `BillingStack`, `world` and
`handler` each took that value, and the runtime provider was rebuilt from a hand-written environment
in every vendor example. Swapping Stripe for Polar meant rewriting the value in three places, and a
test could not swap a provider without rebuilding the world.

`@alchemy.run/ai` answers the same shape with a tag and a layer: `class Fast extends Model()("fast")`
is the declaration a harness names, `AICloudflare.Model(Fast, { ... })` is the `Layer` a host
provides, and `Layer.provide` is the swap. The name is stable; the vendor is configuration.

## Decision

**1. `Paykit.Provider<Self>()(name, options)` is the declaration.** The tag's static surface is what
a deploy validates without building anything: `providerName`, `kind`, `capabilities`, `descriptor`
and `tiers`. The descriptor is the serializable `ProviderDescriptor` the stack records. A
declaration's capability list is the **upper bound** the deploy validates; a layer may implement
fewer (a test fake often does), but a layer that implements a capability the declaration does not
name is a defect at layer construction.

**2. `ProviderClass.layer(operations)` and `layerValue(value | () => value)` are the runtime.** A
thunk builds a fresh runtime value per world, so a test provider's dedupe maps are not shared between
tests. `manualLayer()` and `memoryLayer()` pass the fresh factories; `Stripe.layer(Tag, props)` and
`Polar.layer(Tag, props)` back a user's tag with a vendor value. The layer checks the runtime
provider's name, kind, capabilities and webhook presence against the declaration.

**3. `BillingStack` and `world` take the tag.** `providerDescriptor` reads the tag's static
descriptor, so the deploy validates prices and capabilities without a layer. `world` requires each
declared tag in its layer's requirements (`ProviderTags<Pv>`), resolves it from context, and builds
the router from the runtime values. A missing layer is a compile error; `handler` accepts a tag, a
name or a runtime value.

**4. The runtime value remains the lower-level form.** `MoneyProvider` and `defineMoneyProvider`
stay, because a conformance suite, a test fake and a router set need a value without a stable tag.
The four export groups do not gain a second *declaration* form; the value is the thing a tag's layer
provides, not another way to deploy.

**5. The vendor packages export the layer and the capability list.** `Stripe.layer(Tag, props)` and
`Polar.layer(Tag, props)` are the runtime; `STRIPE_CAPABILITIES` and `POLAR_CAPABILITIES` are the
declaration's upper bound. The one-call value constructor stays for a test and for conformance.

**6. The examples migrate the deployment and the Worker, not the test harness.** The memory, D1,
Saas, auth, TanStack, Postgres, MySQL, Drizzle and vendor Workers declare a `Provider` tag and
provide its layer; a test that inspects a runtime provider still uses the value. `examples/multi`
keeps the value form to demonstrate routing over more than one provider without a tuple of tags.

## Consequences

- **The swap is one `Layer.provide`.** The catalog, the world and the handler do not name a vendor;
  a Stripe tag and a Polar tag with different layers are different deployments of one graph.
- **The deploy validates before any client exists.** The tag's descriptor is static, so
  `BillingStack` refuses a price mismatch without reading a secret or opening a connection.
- **A missing provider layer is a compile error.** `ProviderTags<Pv>` restores the tag union the
  runtime resolves, and the tuple preserves the specific tags rather than widening to the base.
- **The capability declaration is a contract, not a derivation.** A vendor that declares `usage`
  and forgets the meter still fails at the call, but the deploy has already accepted the catalog;
  the alternative — building every layer at deploy — would read a secret and open a client for a
  validation.
- **The tag's price map is catalog-shaped.** The vendor handles stay in the environment and the
  vendor's tier map; `StripeBilling` / `PolarBilling` provision from `Tag.tiers`, and the Worker
  builds the runtime value from the sold handles.

## Alternatives considered

- **Keep the value and add a `layer` option to `world`.** It moves the swap without giving the
  deploy a declaration it can validate without a client; the tag is the declaration ADR 0053
  already describes.
- **Build each provider's layer at deploy to derive capabilities.** It would need the vendor
  secret at plan time and would make a deploy depend on a vendor's availability.
- **Make the tag's capabilities exact.** A test fake with a subset would fail at layer construction
  for no safety gain; the deploy only needs to know the upper bound, and the runtime refuses a
  missing operation by name.
- **Carry a deployment descriptor on the layer.** A layer is built where the runtime is; a deploy
  that wants to diff a catalog has no context to build it in. The declaration carries the
  descriptor, which is the same split Alchemy uses for a model and its layer.

## What would reopen this

- **A vendor whose capabilities depend on a runtime credential** in a way the declaration cannot
  state as an upper bound: the tag would need a credential-aware descriptor.
- **A provider whose declaration must change per environment** (a sandbox product with a different
  capability set): the tag would move behind a factory, and the tuple-of-tags inference would need a
  second form.
- **A deploy that must refuse a catalog the runtime cannot serve** rather than at the first call:
  that is a reason to build a layer at deploy, and it would change the "static descriptor"
  invariant.
