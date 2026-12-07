---
title: "paymentsConformance"
description: "The Payments port's contract, as cases any runner can run against one provider."
---

> **Source:** [`packages/paykit/src/Conformance.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/Conformance.ts#L152)
> **Kind:** Primitive

The `Payments` port's contract, as cases any runner can run against one
provider.

The suite is a value, not a test file: a vendor package runs it from its own
tests, so the definition of the port stays one suite even though each
provider's adapter lives with its vendor. A case asserts an operation answers
when its capability is declared and refuses with `ProviderCapabilityMissing`
naming the provider and the op when it is not, and that an idempotency key
answers the same object when it is repeated.

A provider under test maps the tier `pro` and, when it declares `usage` or
`quantity`, the features `messages` and `seats`. A provider that declares
neither is exercised without them: the suite asks for exactly what the
provider says it can do, and a refusal is a pass when the capability is
absent.

## Running the port's contract against a provider

```ts
import { paymentsConformance } from "@potion.run/paykit";

for (const check of paymentsConformance(provider)) {
  it.effect(check.name, () => check.run);
}
```
