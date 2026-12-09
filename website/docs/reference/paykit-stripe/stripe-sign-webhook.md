---
title: "stripeSignWebhook"
description: "Sign a delivery the way Stripe does, for a test that wants a valid request."
---

> **Source:** [`packages/paykit-stripe/src/StripeSign.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit-stripe/src/StripeSign.ts#L15)
> **Kind:** Primitive · **Product:** Stripe

Sign a delivery the way Stripe does, for a test that wants a valid request.

Stripe's scheme is not Standard Webhooks: the `Stripe-Signature` header is
`t=<epoch seconds>` beside one or more `v1=<hex>` entries, the signed string
is `${timestamp}.${body}`, and the key is the UTF-8 bytes of the endpoint's
secret with no prefix stripped. This signs exactly that, so a hand-rolled
fixture cannot pass while the decoder has moved on.

The event id is not part of the signature — Stripe carries it inside the body
it signs, so the body is the caller's and this function never rewrites it.

`timestamp` is optional for a test that pins the clock, in epoch seconds
because that is what the header carries. Omitted, it is the current second,
which is what a live delivery carries; the decoder's default tolerance is
five minutes either side. A fractional instant is floored, because the
header has no room for one and the verifier reads a whole number.

## Signing a delivery a test can post

```typescript
const request = yield* Stripe.signWebhook({
  secret: "whsec_…",
  body: JSON.stringify({ id: "evt_upgrade_1", type: "checkout.session.completed", data }),
});

// The same request a route hands the decoder, so this one is accepted.
const translated = yield* stripeWebhook({ secret, tiers })(request);
if (Option.isSome(translated)) yield* handleWebhook(translated.value);
```
