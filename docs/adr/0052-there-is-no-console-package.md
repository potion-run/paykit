# 0052 — There is no console package

- **Status:** Accepted
- **Date:** 2026-12-03
- **Follows:** [0046](./0046-adding-a-payment-method-is-a-port-operation.md), [0040](./0040-an-entity-is-a-scope-not-a-customer.md)

## Context

`@potion.run/paykit-admin` was a Foldkit application: a Model, a Message union, routes, a view kit and
a DevTools overlay, built on `@foldkit/ui` and `@foldkit/vite-plugin`, and deployed by
`examples/admin` as a Cloudflare Website. It was the fourth package on the version line, so it
released with the library and its browser bundle pinned the library's exact Effect and Alchemy
versions.

Two costs came with it.

**The library carried a framework.** `packages/paykit/src/Foldkit.ts` imported `foldkit` and
`@alchemy.run/domain/Foldkit` and derived the console's Commands from `BillingAdminApi`. That made
`foldkit` an optional peer of `@potion.run/paykit`, put a UI framework in the catalog, and made the
"four export groups and nothing else" rule carry a fifth: a client adapter for one rendering library.

**The package's surface was the deployment's, not the library's.** Every screen was a rendering of a
read the library already answers — `BillingState`, `Entitlements`, `AccountEvents`, `List`,
`Preview`, `Verify`. The console owned no billing fact. What it owned was a Model shape, a router, a
button kit and a colour palette: decisions a deployment makes about its own operator UI, on its own
release cadence, against its own design system.

`docs/NEXT.md` already said the library owes the read model and not the screens. The package was that
sentence's exception, and it moved with the library's version line, which meant a chart padding change
could ship a billing release.

## Decision

**1. The console package is removed.** `@potion.run/paykit-admin`, `examples/admin` and
`packages/paykit/src/Foldkit.ts` are gone, with `@foldkit/*` and `foldkit` out of the catalog and the
`@foldkit/foldkit` source mirror out of `scripts/vendor-agent-sources.sh`. Three packages publish
together: `paykit`, `paykit-polar`, `paykit-stripe`.

**2. The operator contract stays, and it is the whole surface.** `BillingAdminApi` is the declaration
a console is written against: the admin commands, the shared commands `Session` guards, the
`Entitlements` and `BillingState` views, the `AccountEvents` stream, and the reads in
`packages/paykit/src/Admin/Reads.ts` — list, preview, verify, holds, provider refs, overview and
catalog. A read a screen wants and the Api does not answer is a new read here, not a fold in a client.

**3. `AdminConsoleRpcs` and `AdminRefundClient` remain.** They are transport, not UI: the refund
handler that runs the in-process `Paykit.Refund` binding, and the browser half a deployment mounts
beside its own screens. Removing the screens does not remove the only path that moves money out.

**4. A deployment that wants a console builds one.** It is an `@alchemy.run/domain` Api client over
`BillingAdminApi`, served by whichever runtime the deployment already has: `@alchemy.run/domain`'s
`Foldkit` adapter still exists for a Foldkit app, and an app on any other framework calls the same
commands through the RPC client. Nothing in this repo needs to know which.

## Consequences

- `foldkit` is no longer an optional peer of `@potion.run/paykit`, and the catalog has no UI
  framework in it. `AGENTS.md`'s console section is now the operator-surface rule, and
  `docs/NEXT.md`'s "the library owes the read model" has no exception.
- The reference has three package pages instead of four, and `scripts/generate-reference.ts` orders
  three. `publish.yaml` packs and smoke-loads three artifacts.
- `AdminReads` is now the only place a console-shaped read can be added, so the reads a screen needs
  are testable without a browser and cannot drift from the model. `test/Api.test.ts` and
  `test/bindings/AdminBindings.test.ts` cover them in process and over the Api.
- A console that rendered a number no read answered was a bug this removal makes impossible:
  `test/admin/Reads.test.ts` is the spec for the contract now, and the screens are a deployment's.
- The version line is shorter, so `0.1.x` releases stop moving a package nobody's billing depends on.
