---
title: "Paykit Polar"
description: "Polar for paykit: a merchant of record in one call."
sidebar:
  label: Overview
---

Polar for paykit: a merchant of record in one call.

## Entry points

| Import | Source |
| --- | --- |
| `@potion.run/paykit-polar` | [`src/index.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit-polar/src/index.ts) |
| `@potion.run/paykit-polar/Contributions` | [`src/Contributions.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit-polar/src/Contributions.ts) |

## Modules

- [fromAuthProvider](/reference/paykit-polar/from-auth-provider): Build a Polar Credentials layer that resolves credentials via the Alchemy AuthProvider using the configured profile (defaults to default, overridable with the ALCHEMY_PROFILE env/config value).
- [Meter](/reference/paykit-polar/meter): A Polar meter that sums one feature's billable units.
- [Polar](/reference/paykit-polar/polar): Exports `polarEnvFromConfig`, `Polar`.
- [PolarAuth](/reference/paykit-polar/polar-auth): Layer that registers the Polar {@link AuthProvider} into the {@link AuthProviders} registry.
- [PolarBilling](/reference/paykit-polar/polar-billing): Polar provisioning and the Polar provider in one call.
- [PolarPrices](/reference/paykit-polar/polar-prices): The Polar products a tier is sold through, reconciled from the catalog.
- [polarProviders](/reference/paykit-polar/polar-providers): Register the Polar provider a stack needs to reconcile PolarPrices.
- [polarSignWebhook](/reference/paykit-polar/polar-sign-webhook): Sign a delivery the way Polar does, for a test that wants a valid request.
- [polarWebhook](/reference/paykit-polar/polar-webhook): Verify and translate one Polar webhook into paykit's provider-neutral event.
- [Product](/reference/paykit-polar/product): A Polar product that sells one tier at the price the catalog states.
- [resolvePolarProductId](/reference/paykit-polar/resolve-polar-product-id): Resolve a tier's product handle to the id Polar's API expects.
- [RetiredProducts](/reference/paykit-polar/retired-products): Archive the Polar products a stage still sells that its catalog no longer declares.
- [tiersOf](/reference/paykit-polar/tiers-of): The catalog's purchasable tiers as the map a Polar declaration takes.
- [WebhookEndpoint](/reference/paykit-polar/webhook-endpoint): Exports `WebhookEndpoint`, `polarWebhookEndpoint`.
