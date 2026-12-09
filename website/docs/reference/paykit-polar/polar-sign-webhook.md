---
title: "polarSignWebhook"
description: "Sign a delivery the way Polar does, for a test that wants a valid request."
---

> **Source:** [`packages/paykit-polar/src/PolarSign.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit-polar/src/PolarSign.ts#L9)
> **Kind:** Primitive · **Product:** Polar

Sign a delivery the way Polar does, for a test that wants a valid request.

The verifier accepts two key derivations — the Standard Webhooks one after
`whsec_` and the legacy UTF-8 one — so a test that builds the HMAC itself can
pass while the decoder has moved on. This signs with the same key the decoder
tries first, over the same `${id}.${timestamp}.${body}` string, so a red test
means the request is wrong rather than the hand-rolled fixture.

`timestamp` is optional for a test that pins the clock; omitted, it is the
current second, which is what a live delivery carries.

## Signing a delivery a test can post

```typescript
const request = yield* Polar.signWebhook({
  secret: "whsec_…",
  id: "wh_upgrade_1",
  body: JSON.stringify(payload),
});

yield* billing.handlePolarWebhook(request);
```
