---
title: "Webhooks"
description: "Exports `WEBHOOK_TRANSITIONS`, `webhookActionOf`."
---

> **Source:** [`packages/paykit/src/Webhooks.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/Webhooks.ts#L130)

## WEBHOOK_TRANSITIONS

> **Kind:** Primitive

What one provider event does to one standing phase. A total table, so the
edge's `if` chain is a lookup: an event that records nothing is `ignored`,
not a missing branch. The rows are the provider's four kinds; the columns
are the same phases `STANDING_PHASE_TRANSITIONS` uses.

Two things are decided before the table, because the table sees a kind and a
phase and not what the delivery names. A one-off pack is a purchase: it buys
credits whether or not a standing exists, so it is `purchased` in every phase
and never an activation. A completed checkout or successful payment naming
another tier than an active standing holds is a `ChangeTier` (ADR 0055 §5),
so the two `Active` cells are the delivery that repeats the tier the account
already has.

## webhookActionOf

> **Kind:** Primitive

The action one delivery names, from the event's kind and the standing it
found. A caller that has already handled `oneOff` can use this to skip the
branch chain; the operation uses it for exactly that.

### Classifying a delivery

```typescript
webhookActionOf("payment_failed", expiredState); // "ignored"
```
