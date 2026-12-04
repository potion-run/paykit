# 0053 — A provider is the operations it implements

- **Status:** Accepted
- **Date:** 2026-12-04
- **Follows:** [0003](./0003-the-deploy-provisions-the-vendor.md), [0018](./0018-a-saved-method-is-a-capability.md), [0046](./0046-adding-a-payment-method-is-a-port-operation.md)

## Context

The port was one contract, but every implementation restated it by hand. `PaymentsMemory`,
`PaymentsManual`, `PaymentsStripe` and `PaymentsPolar` each built the same four things: a
`Set<PaymentCapability>` from whichever bindings were supplied, `Payments.toLayer`, a `Layer.merge`
with the `PaymentsProvider` name, and the `prices` / `unitPrices` / `usagePrices` / `seatPrices` the
deploy compares with the catalog. Four copies meant four chances to disagree with itself, and a
capability list that could drift from the operations behind it. `test/properties/Payments.test.ts`
exists because "declares exactly when the binding is there" was a promise rather than a
construction.

`@alchemy.run/ai` answers the same shape of problem with one core contract and one shared builder:
`Harness` is the service, `makeHarness(engine, make)` owns registration, the open-once lifecycle and
the error wrapping, and an engine package supplies only its `make`. Paykit already had the two
pieces that package had to invent — `Payments` is the port and `MoneyProvider` the declaration — but
it had no builder, so the last mile of every provider was copy-pasted.

`StripeBilling` and `PolarBilling` had the same problem one level up. Both return a provider plus
the webhook endpoint whose secret the Worker installs, in structurally identical shapes with no name
between them.

## Decision

**1. `defineMoneyProvider` is the builder, and presence is the capability.** It takes
`{ name, kind, operations, tiers, seatScope, webhook }` and returns a `MoneyProvider`. The
operations a provider implements are the capabilities it declares; an absent operation is filled
with `ProviderCapabilityMissing` naming the provider and the op. There is no second place to
declare a capability, so a provider cannot claim one its bindings do not implement.

**2. The operation → capability mapping is a table, not a convention.** `PROVIDER_CAPABILITY` is
`satisfies Record<keyof PaymentsService, PaymentCapability>`, so a new port operation is a compile
error until it names its capability, and the capability set is a fold over the present operations in
one fixed order. Two providers that implement the same operations declare the same set.

**3. One tier shape derives the four price maps.** `PricedTier` is the catalog price plus the usage
and seat pricings; `declaredPrices` turns it into `prices`, `usagePrices`, `seatPrices`, and a
`unitPrices` entry only where the pricing is one rate — a package or a band ladder has no single
number. The vendor's handles (`priceId`, `lookupKey`, `productId`) stay in the vendor's tier map and
never reach the model.

**4. `seatScope` is recorded only when `setQuantity` is implemented.** A scope without an operation
is a descriptor field the deployment would read and act on for no reason.

**5. `BillingVendor` names the deploy-time shape.** It is a `MoneyProvider` plus the
`webhookEndpoint` and `secret` the deploy owns. `StripeBilling` and `PolarBilling` extend it, so the
two provisioners implement one contract and a third vendor has a target rather than an example.

**6. All four providers are rebuilt on it, with no behaviour change.** `Manual` and `Memory` are
their operations; `Stripe` and `Polar` are their bindings mapped onto the same builder.

**7. The name is `define*`, not `make*`.** The `effecttsgo`/anti-slop rule
`no-service-constructor-imports` refuses a project-local `make<Capability>` import outside tests, and
it is right to: `make*` is the spelling of an Effect service constructor. `defineCatalog` already
set the repo's word for a declaration.

**8. The port's contract is a value, not a test file.** `paymentsConformance(provider)` returns one
named `ConformanceCase` per promise — a capability answers when declared, refuses with
`ProviderCapabilityMissing` naming the provider and the op when not, and an idempotency key answers
the same object. A case's `run` is an `Effect` failing with `ConformanceFailed`, so a runner maps it
to a test and the library depends on no test framework. The suite names the fixture a provider under
test must map (`pro`; `messages` and `seats` when it declares `usage` or `quantity`), and a provider
that declares neither is exercised without them.

**9. A vendor's adapter lives with its vendor.** `PaymentsStripe.ts` and `PaymentsPolar.ts` moved to
`paykit-stripe` and `paykit-polar`; `@potion.run/paykit` exports the port, the builder, the
conformance value and the two honest providers (`Memory`, `Manual`). `Paykit.Stripe` and
`Paykit.PaymentsPolar` are gone, which also removes the two spellings of `StripeProps` and
`PolarProps`: each package has one constructor (`Stripe`, `Polar`) and one port mapping
(`PaymentsStripe`, `PaymentsPolar`). Core's test runs the conformance suite over its own providers;
each vendor package runs the same cases over its mapping.

## Consequences

- **A new provider is one declaration.** The layer, the provider name, the capability set and the
  price maps come from the operations and tiers it states, so a provider file is the calls it makes.
- **The capability list cannot drift from the bindings.** The property test still proves it, but it
  now proves a construction rather than a convention repeated per adapter.
- **The deploy contract has a name.** A `*Billing` that returns a provider without a
  `webhookEndpoint` no longer type-checks as a `BillingVendor`.
- **The core names no vendor.** `Stripe` and `Polar` are their packages; the core's provider group
  is `Memory`, `Manual`, `defineMoneyProvider` and `paymentsConformance`. The one suite still runs
  every implementation: a vendor's own tests call the same cases.
- **A third provider is a package, not a patch to the core.** It declares its operations with
  `defineMoneyProvider`, exports its one-call constructor, and runs `paymentsConformance` in its own
  tests.

## Alternatives considered

- **Keep the hand assembly and add a lint rule.** It would check that four copies agree instead of
  making them one, and the price-map derivation would still be copied.
- **Move the adapters into the vendor packages without moving the suite.** It would either
  duplicate the conformance suite or leave it covering only `Memory` and `Manual`, which is why the
  suite became a value first: a cross-package test import is outside the test project's `rootDir`
  and would reference the package it depends on.
- **Name it `makeMoneyProvider`.** It reads like `makeHarness`, and the repo's own Effect rule
  refuses it.
- **Derive `seatScope` from the bindings.** The scope is a fact of the vendor's subscription model,
  not of an operation's presence; a provider with `setQuantity` still has to say which one it is.

## What would reopen this

- **A conformance case that needs a vendor's own configuration** the suite cannot name (a meter, a
  customer), which would make the fixture convention a parameter rather than a fixed `pro` tier.
- **A port operation that is not a capability**, such as a read: the table would need a second
  category, and "presence is the capability" would stop being the whole rule.
- **A provider whose tier maps to several vendor objects** in a way `PricedTier` cannot state: the
  tier shape would become a union of declaration forms instead of one struct.
