---
title: "ensureSubscribed"
description: "The standing an account owns, creating the catalog's default when it has none."
---

> **Source:** [`packages/paykit/src/Billing/EnsureSubscribed.operation.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/Billing/EnsureSubscribed.operation.ts#L7)
> **Kind:** Primitive · **Product:** Subscription

The standing an account owns, creating the catalog's default when it has none.

A billing page, a checkout or a seat count all need a standing before they can
read one, and an account that has never bought anything has none. This is the
sign-up path in one call: read the standing, subscribe the catalog's
`isDefault` plan when the log holds no `Subscribed` state, and read it back so
the caller never sees the state it replaced. A concurrent enrolment is not a
failure — `AlreadySubscribed` means the standing exists, which is the answer.

A catalog with no `isDefault` plan is a deployment where enrolment is
explicit, so the account is returned unsubscribed instead of being sold a
plan nobody named.

## Reading a page an account has never visited

```typescript
const standing = yield* Paykit.ensureSubscribed(account);

if (standing._tag === "Subscribed") {
  const credits = Paykit.includedCreditsOf(standing);
}
```
