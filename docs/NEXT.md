# What to build next

A handoff for whoever (or whatever) picks this up cold. The state, the queue, the traps, and how the
last few slices were done. Nothing here overrides the ADRs in [`docs/adr/`](./adr/); where they
disagree, the ADR wins and this file is wrong.

The [billing surface](./BILLING-SURFACE.md) separates what the library owns from what the provider
and the deployment own, and names the gaps that are still ours.

## Where it stands

The plan/customer/balance API landed in
[ADR 0035](./adr/0035-plans-plan-items-and-balance-sources.md),
[ADR 0036](./adr/0036-a-seat-is-purchased-and-occupied.md) and
[ADR 0037](./adr/0037-a-lifetime-grant-is-a-balance-source.md). The public words are `Plan`,
`PlanItem`, `Customer` and `Balance`; `attach` and `update` replace the command list; a seat has a
purchased quantity and an occupied count; a lifetime grant is a balance source. `attach`,
`update`, their previews, immediate cancellation, the typed HTTP routes, the entitlement reads and
the occupancy write are in. `check` answers with a `Balance`, `track` takes a `value` and an
idempotency key, and `Paykit.Balances` lists, reads, updates occupancy, finalizes a lock and
creates a standalone grant. The balance ledger is real: `balances.qnt` models a plan, a rollover,
an expiring grant and a lifetime grant, `Balance.breakdown` reports each source, and a spend takes
from the plan and rollover before a grant. The
internal event and helper words are `PlanChanged` / `PlanChangeScheduled` / `PlanNotInCatalog` /
`PlanItemReset`; `Tier` and `Allowance` remain the schema names the state is written in. The
command-level notes below are the advanced surface. The working plan was
[the API brief](./briefs/plan-customer-balance-api.md).

Customer controls landed after it ([ADR 0038](./adr/0038-customer-controls-are-state.md)):
`controls.qnt` models a money ceiling and a usage alert, `SetBillingControls` writes the customer's
`autoTopUp`, `spendLimits` and `usageAlerts`, `Paykit.Customers(account)` reads them, a limit is a
`capacityOf` variant (`SpendLimitExceeded`) and an alert is `UsageAlertFired`. The customer's own
identity landed beside them ([ADR 0045](./adr/0045-a-customer-is-created-before-it-buys.md)):
`customers.create` / `getOrCreate` record a name and an email before a plan exists. The plan set is in
the standing: [ADR 0039](./adr/0039-one-plan-per-group-and-add-ons-stack.md) and `schedules.qnt`
became `plans` plus `schedule`, one row per active plan and ordered phases, with the close applying
the phases due at the boundary. The entity scope landed with `entities.qnt` and
[ADR 0040](./adr/0040-an-entity-is-a-scope-not-a-customer.md): `Paykit.Entities`, its scoped
balance reads, the four commands and `Paykit.TransferBalance` are the surface. Custom plans landed beside them
([ADR 0041](./adr/0041-a-custom-plan-is-a-catalog-opt-in.md)): a plan may declare `custom: true`, and
a bespoke allowance set travels on the plan command and into the event.

`@potion.run/paykit` is at `0.1.1`. Three packages publish together (`paykit`, `paykit-polar`,
`paykit-stripe`) on one version line: `pnpm release <version>` commits the bump and its
`CHANGELOG.md` entry and tags `v<version>`, and pushing the tag runs `publish.yaml`, which stages
the three tarballs for a 2FA approval. Nothing publishes on a push; the `chore(release)` commit, the
`CHANGELOG.md` entry and the tag are the record of what shipped. The gates are green: `format:check`, `exports:check`, `validate:publish-packages`, `lint`,
`typecheck`, `test` (every project; the vendor live cases skip without a key), `spec`, `build`.

Every provider is now built by `defineMoneyProvider` in `packages/paykit/src/Payments.ts`, the
equivalent of Alchemy's `makeHarness` ([ADR
0053](./adr/0053-a-provider-is-the-operations-it-implements.md)): the operations a provider
implements are the capabilities it declares, an absent one is `ProviderCapabilityMissing` naming
provider and op, and the layer, `PaymentsProvider` name and price maps the deploy compares are
derived once. `PaymentsManual`, `PaymentsStripe` and `PaymentsPolar` are now the calls they make and
nothing else, and a third provider is one declaration rather than a copy of four. `BillingVendor`
names what a `*Billing` returns, so `StripeBilling` and `PolarBilling` implement one contract.

A provider is also a `Provider` tag. The declaration carries the name, kind, capabilities and price
map the deploy validates; a layer (`manualLayer()`, `memoryLayer()`, `Stripe.layer`,
`Polar.layer`) backs it with the runtime value. `BillingStack` and `world` take the tag, and
`Layer.provide` is the swap. The `MoneyProvider` value stays the lower-level form a test or a
conformance suite uses, and `defineMoneyProvider` remains the builder for it.

The composition root is one object. `BillingStackProps` and `PaykitWorldOptions` name the money
plane as `money`, and both accept the same `database` layer: `BillingStack` migrates through it and
`world` hosts on it, so a D1 declaration is a deploy and a Worker without `Effect.provide` in
between. `Database/Executor` layers an executor a test already opened, which is what replaces the
`billingOn*` assembly. A vendor `*Billing` returns `bindings` (the flat environment with the sold
handles) and the package exports `Stripe.live` / `Polar.live` (plus `value` for a test), so the
Worker's environment is the deploy's record and no price map is repeated. `handler.accountOf` may
return an Effect, so the session resolver the guards use is the checkout's resolver too.

The other half landed with it: `PaymentsStripe.ts` and `PaymentsPolar.ts` moved into
`paykit-stripe` and `paykit-polar`, so `@potion.run/paykit` names no vendor. The blocker was the
conformance suite — it ran every implementation from one test file, and a test cannot import across
packages. The unblock was to make the suite a value: `paymentsConformance(provider)` returns one
named case per promise, each an `Effect` that fails with `ConformanceFailed`, with no test-framework
dependency. Core runs it over `Memory`, `Manual` and a builder fixture; each vendor package runs
the same cases over its own mapping. `BillingVendor` gained the same treatment from the other side:
`StripeBilling` and `PolarBilling` implement one contract.

A plan now states its generation ([ADR
0047](./adr/0047-a-plan-is-versioned-and-a-move-is-its-migration.md)). `Plan.version` is the catalog
generation a new move buys; every plan row, phase and activation event keeps the generation it was
sold at, and a version move is the ordinary `attach` / `update` / scheduled phase. `Verify` reports
`PlanVersionOutdated` (the account is on an older generation), `PlanVersionAhead` (the deploy is
behind the state) and `PlanVersionDrift` (a fixed plan's terms changed without a bump), for the
customer and for every entity scope. A phase older than the generation it would write is never
applied, and a move to a newer generation drops the phases naming that plan. No deploy rewrites a
standing and there is no automatic migration.

`BillingStack` records D1 and Durable Object ledgers as their own store kinds, so the deploy
state names the store the Worker actually uses rather than defaulting to `MemoryStore`.

## Dependencies: what is held, and why

The catalog is at `alchemy` / `@alchemy.run/*` `2.0.0-beta.88`, the Effect line `^4.2.0` and
`@distilled.cloud/*` `1.0.0-rc.23`. The Effect entries carry a caret on purpose: `packages/*`
declares them as `catalog:` peers, so the catalog *is* the range a consumer is promised, while the
lockfile pins the resolved 4.2.1. The range starts at 4.2.0 because 4.2.1 adds no entry points — its
changelog is `Arbitrary` and `Route` fixes — and a consumer on 4.2.0 is a real deployment, not a
stale one; a peer of `^4.2.1` refused it at install time for nothing. `alchemy` stays exact because
it is a beta, and every `@alchemy.run/*` package moves with it.

`1.0.0-rc.23` still declares `effect ~4.1.7` — its own dev range copied into `peerDependencies` —
while beta.88 peers `~4.2.0`, so `pnpm-workspace.yaml` states the pair we actually run in
`peerDependencyRules`: one `effect` copy is installed, rc.23's declarations typecheck against 4.2.1,
and both vendor suites run it. Remove the rule when a distilled release widens its peer.

`@alchemy.run/domain` and `alchemy` name their own members in their declarations, so two physical
copies in the workspace are two distinct types and the port reports `cannot be named without a
reference to 'Internals'` and `Provider<any>` mismatches. The workspace sets `dedupePeerDependents`
and pins `vite` to one exact version for that reason; with one instance those errors disappear, and
the two that remain are `Paykit.world`'s success type leaking `Internals`, which only Alchemy can fix
by exporting it.

### What the beta.88 port changed

- **A command carries its account.** `Domain.Command` no longer has a `target`: every command's
  `input` gains `account`, `Subscription` declares `keyOf: (command) => command.account`, and
  `send`/`schedule` take the command alone. `Session` reads the account from `payload.input.account`
  (a view read still names a `target`), so "the account is the bind" survives the move: a binding
  builds the command from the account it was called with, and the guard refuses a payload that names
  another.
- **`Domain.Platform` requires `keys`.** `SqlPlatform` provides an in-memory `KeyStore`; paykit's
  model declares no `Vault`, so nothing reads it. A deployment that starts signing receipts must
  replace it with a durable store — a per-isolate key cannot verify another isolate's.
- **Reads and external systems state `RuntimeContext`.** `Domain.Read` and `Domain.ExternalSystem`
  put it in their requirements so a user hook may reach the host. paykit's reads are SQL and its
  providers HTTP, so `src/HostRuntime.ts` (`atModel`, `atModelFn`, `atModelService`,
  `atModelBinding`) drops it once per boundary — the same cast Alchemy's Api makes, with the reason
  written down.
- **Smaller renames.** `ViewSnapshot` is `StoredViewSnapshot` on `Platform`; `predict` no longer
  takes `id` (it derives the instance from the command); `Story.when` takes the command alone; and a
  `commandId` reused with a different input fails with `CommandIdReused` instead of silently
  replaying — the admin `changeTier` surfaces it, and `PaymentsMemory` now returns the invoice it
  already opened so a retried `SetQuantity` is the same change.
- **Distilled rc.23.** `PolarProtocol`/`StripeProtocol` are values baked into each operation, not
  layers; a Stripe idempotency key is a request field, not `withRequestOptions`; Polar's `Credentials`
  resolves per request and declares no error channel, so a resolution failure is a defect; Polar's
  orders take `{ body }`; and the webhook format gained `mcp`. The `seat_tiers` patch is re-cut for
  rc.23, which still reports `tiers`/`minimum_units` for a seat-based price.

Tooling moved and one item did not. `oxfmt` is `0.81.0`, and `quint` `0.35.0`, `blume` `2.2.7`,
`better-auth` `1.7.29`, `mysql2` `3.26.1`, `pg` `8.23.1` and the type packages are current, all green.
`quint` `0.35.0` deprecates `run --witnesses` in favour of declaring observations in the spec. The
gate keeps `--witnesses`, because `--observation` stops at the first trace that reaches *any* of the
names it is given and the gate needs every major action reached; that migration belongs in
`specs/paykit/*.qnt`, not in `scripts/spec.ts`.
`@effect/tsgo` stays at `0.67.1` and `oxlint` is now pinned exactly at `1.91.0` (it was `^1.91.0`,
which floated to `1.96.0` on a fresh resolution and made `pnpm prepare:patch` refuse): `0.74.4`
supports Oxlint `1.93`-`1.96`, `oxlint-tsgolint` `7.0.2006`/`7.0.2009` and `tsrs` `7.1.0-beta.tsrs8`,
and on that exact chain `pnpm lint` fails with `unknown rule:
effecttsgo/abort-controller-in-effect` even though the rule is in the release's own preset and in the
patched `tsgolint` binary. It needs an upstream answer before the chain moves.

The billing database is a port now. `Paykit.Database` gives a target one `DatabaseService` with a
per-execution `runtime` connection and, when the target can migrate, a separate deploy-time
`migrate.connect`; `Database/Sqlite`, `Database/Postgres`, `Database/MySQL`, `Database/D1` and
`Database/Drizzle` are imported from their own export condition because the driver is a peer. The
schema is a description (`BILLING_SCHEMA`), a frozen baseline (`BILLING_SCHEMA_V1`) is what
`migrationFiles()` renders, and a test pins its hash — no `.sql` file is committed. A deploy applies
the baseline through `@alchemy.run/sql/Migrations` and then converges the live database, adding
missing tables, columns and indexes and refusing every drop, rename or retype. `BillingStack(id, {
migrate })` registers one Action per target keyed by `{ identity, schemaFingerprint,
migrationFingerprint, dialect }`, so a description change or a replaced database re-runs it, an
unchanged deploy is a no-op, and the Worker depends on its output. It is the same boolean shape as
`BetterAuth({ migrate })`. A database
Drizzle already opened is a connection, not a schema owner: `Database/Drizzle` unwraps its `pg` pool
and gives paykit the same executor, while `BILLING_SCHEMA` stays the source of truth.
`examples/auth/test/coexistence.test.ts` runs both migrators — Better Auth's and paykit's — against
one SQLite handle and proves the two table families never touch. MySQL is a target: key and index
columns render as `VARCHAR(191)` because MySQL rejects `TEXT` in a key, convergence checks
`information_schema.statistics` because MySQL 8 has no `CREATE INDEX IF NOT EXISTS`, and
`Store/Upsert.ts` is the one place the three `ON CONFLICT` / `ON DUPLICATE KEY UPDATE` spellings
live. `examples/mysql` and `examples/drizzle` are the two new hosts, each with a live case gated on
its connection URL. The record is [ADR
0049](./adr/0049-the-billing-schema-is-a-description-and-the-deploy-converges-it.md).

What the catalog can express today: units with `block | bill | allow`, `"unlimited"`, `kind: "flag"`
grants, `carryOver` with a `carryCap`, credits with a rate card (a `creditRates` shorthand, or a
`rateCard` with property `rules` and `multipliers`, overridable per tier), a spend cap (`cap`), a
postpaid price with a `moneyCap` — one rate, a package (`units`), or a `graduated` / `volume` band
ladder — every reset interval from `hour` to `annual` with a `resetEvery` multiplier, a per-tier auto
top-up line (`topUp`), a `kind: "one_off"` credit pack, additional currencies on a tier price, and a
`variantOf` / `customize` tier variant, and a `kind: "non_consumable"` quantity (seats) with a
free grant, a cap, a per-seat price and `SetQuantity` / `ChargeQuantityProration`. A reset the
period does not own is its own command (`ResetAllowance`), and the plan's cadence decides which
those are: a monthly allowance beside an annual price opens a window of its own ([ADR
0055](./adr/0055-the-period-owns-only-its-own-cadence.md)). A banded price records one
`PricedLine` per price an event crossed. What the runtime can do, as
command-named bindings: `Check` from local state, `TrackUsage`, `SetQuantity` for a seat change
(the vendor's subscription-item quantity when the provider declares `quantity`, otherwise
`ChargeQuantityProration` collecting the local proration), `Hold`/`SettleHold`/`ReleaseHold` as
addressable entities, a policy that releases a hold on its own deadline,
proration, dunning (an opt-in retry ladder that charges the saved method and records each
attempt before grace expires), trials, credits, bought packs whose credits survive a period close
and are spendable before a plan exists, auto top-up (a spend that crosses the standing tier's line charges
the saved method, or invoices it, and records the pack against that charge or invoice, with an
optional cooldown that defers the next refill to a scheduled deadline), a usage timeline folded from
the account's events (one
entry per
billing fact, plus a per-period, per-feature rollup), postpaid usage priced per unit with a money
cap, an outbound edge
that signs and retries every committed event, and a provider-port edge with webhook decoders for
Stripe and Polar, which archiving sweeps keep a retired price or product from being sold
(`RetiredPrices` in Stripe, `RetiredProducts` in Polar), and the Stripe seat prices and Polar seat count that let
the subscription own a seat quantity. What the deploy does: validates the catalog
into `BillingStack`, and `StripePrices` / `PolarPrices` create the base prices and products its tiers
are sold under, plus a meter and a metered price for every postpaid feature — a package as the
vendor's quantity transform, a ladder as its tiered price. What the close does: `PeriodCloseUsage` sends the closing
period's billable units to the account's provider once, with the period as the idempotency key.

The client surface has a first-class Effect Atom module (`@potion.run/paykit/Atom`): `make` builds
one runtime over the tenant Api, `entitlements(account)`, `balances(account)` and `billing(account)`
are queries memoized per account, every tenant verb is a command atom (`updateBalance` and
`finalizeBalance` included), and a successful command invalidates `paykit/account/<id>` so the
queries refresh without a manual call. `examples/tanstack` deploys it in
a TanStack Start app on Alchemy, with the purchase operation left in the Worker that owns the
provider.

A deployment serves itself with `Paykit.handler`, which mounts the built-in paths every deployment
has and leaves the rest to `routes`. Two money facts the log used to lose are recorded now: `TopUpFailed`,
when a provider will not collect a refill, and `RefundReversed`, when a provider takes a refund back.
Both are evidence that moves no counter, and both fold into the timeline.

The billing machine is modelled in Quint ([ADR
0034](./adr/0034-one-quint-model-per-protocol.md)) as seven protocols: `specs/paykit/paykit.qnt` is
the spend path, `standing.qnt` the phase machine (trial, grace, dunning, cancellation, a scheduled
tier change and the refill budget), `windows.qnt` the clocks the period does not own (reset windows,
seats, cooldowns and retry rungs), `plans.qnt` the attach/update plan operation, `balances.qnt` the
sources behind one count and the order a spend consumes them, `entities.qnt` the child scopes, the
shared pool, the transfer and the archive ([ADR
0040](./adr/0040-an-entity-is-a-scope-not-a-customer.md)), `schedules.qnt` the plan set and its
phases, `controls.qnt` the customer's spend ceiling and usage alerts, and `money.qnt` the refund,
reversal and proration-invoice identity rules. `pnpm spec` simulates every invariant with its
witnesses on every push; `pnpm spec:test` runs nine scenario modules; `scripts/spec-mutants.ts`
kills 77 mutants across the nine, so no invariant can survive as a tautology;
`scripts/spec-coverage.ts` holds all 49 commands against the nine action tables, so a command
lands modelled or with a written reason. Two spend-path findings are still recorded rather than
fixed: a credit-priced feature's stored `remaining` is stale after
`ConsumeCredits` (nothing observable reads it), and `used` is per-period so a source's own law needs
its own `spent`. The pool's counter is in: `SubscribedState.poolSpent` folds
`UsageRecorded.poolDrawn`, and a pooled item that bills is judged — and charged — from the child
scope that spends it, against the pool's terms ([ADR
0050](./adr/0050-a-pooled-draw-is-judged-by-the-pools-terms.md)). A split draw's combined charge is
judged once against the lower applicable ceiling ([ADR
0051](./adr/0051-a-pooled-draw-has-one-money-ceiling.md)). The lifecycle audit's twelve findings
are in [`specs/paykit/FINDINGS.md`](../specs/paykit/FINDINGS.md). F4, F5 and F7 are fixed by later
ADRs; F1, F2, F3, F6, F8, F10, F11 and F12 are implemented in code (proration identity and
`charged`, a single owner per quantity key, a fresh refill budget on `PlanChanged`, terminal windows
and pending phases dropped, a forward-only grace deadline, and cancellation winning the boundary).
F9 is fixed by [ADR 0042](./adr/0042-a-quantity-credit-settles-the-next-charge.md):
`ApplyQuantityCredit` spends a reduction's credit against the next quantity charge, capped by that
charge and never paid out. The file records the probes, the re-run audit and the tests that pin them.

The first seven records behind that: [0001](./adr/0001-catalog-states-the-pricing-model.md) (pricing is
catalog data, the deploy provisions the vendor), [0002](./adr/0002-credits-are-the-unit-of-account.md)
(credits are a unit of account, one pool per account), [0003](./adr/0003-the-deploy-provisions-the-vendor.md)
(identity in the vendor's own field, replace on change, never delete), [0004](./adr/0004-a-hold-is-one-call-and-an-id.md)
(a hold is an entity, one call settles it), [0005](./adr/0005-a-spend-cap-is-a-ceiling-in-units.md)
(a cap is a count, not money), [0006](./adr/0006-postpaid-usage-is-a-unit-price-in-the-catalog.md)
(postpaid usage is a unit price in the catalog, and a money cap is a separate ceiling), and
[0007](./adr/0007-outbound-events-are-a-policy-over-a-port.md) (outbound events are a policy over a
delivery port; paykit signs and keys, the app sends). Newer decisions are named beside the slice
they shaped.

The entitlement plane reads one balance: `Balance.ts` derives `{ granted, remaining, usage,
breakdown, purchased, occupied }` from the view, and `check`, `track` and `balances` all use that
one function, so they cannot describe different state. `SetUsage` writes occupancy as its own
command (`UsageSet`), `SetQuantity` writes the purchase, and `SetQuantity` may land below occupancy:
`remaining` goes negative and `check` blocks a new seat without evicting anyone. The windows model
already carried `setUsage`; the code now implements it.

The standing's phases are now a read contract beside the model:
`Subscription/StandingPhase.ts` names `Unsubscribed | Trialing | Active | Grace | Expired | Canceled`
with the deadline that moves each and an `overdue` flag for the window between the clock and the
scheduled command. `STANDING_PHASE_TRANSITIONS` is a total table in the shape of Alchemy's
`SQLITE_TRANSITIONS`; `STANDING_PHASE_EDGES` is its annotated view. [ADR
0020](./adr/0020-a-terminal-standing-is-replaced-not-moved.md) makes the terminal edges refusals
(`StandingEnded`) and [ADR 0021](./adr/0021-hold-expiry-is-a-state.md) gives a hold an `expired`
status and a release reason, so a close no longer drops one silently. The table and
`test/standing/Phase.test.ts` are the gate on both.

## The queue

This section is the record of the API-migration slice: every item below landed, and it is kept as
the reasoning behind the shape rather than as open work. The gaps that are still ours live in
[BILLING-SURFACE.md](./BILLING-SURFACE.md#what-is-actually-ours-to-build).

The vendor meter landed in [ADR 0006](./adr/0006-postpaid-usage-is-a-unit-price-in-the-catalog.md) §2:
the quantity pushed at close is the period's *billable* units (`used - included`), not `billed`
money, because the vendor applies its own metered price. `decide` still never reads the provider;
the push is a policy after the close. A mid-period price change is split per vendor price now
([ADR 0008](./adr/0008-a-report-names-the-price-each-unit-was-recorded-at.md)): `UsageRecorded` carries
the price and its billable units, and the report carries one line per price.

The rule that made the split observable landed too
([ADR 0009](./adr/0009-only-a-blocking-allowance-refuses-a-move-below-its-usage.md)): only a blocking
allowance refuses a move below its usage, because only a blocking one can be oversubscribed. A billed
or allowed feature may change its unit price mid-period, and the close reports the units at both
prices. The money ceiling closed too ([ADR
0011](./adr/0011-a-tier-change-cannot-move-into-a-ceiling-already-passed.md)): a change into a cap the
period has already billed past is refused with `DowngradeBelowSpend`, and a change into a unit ceiling
it has already passed with `DowngradeBelowCeiling`. Both were previously reachable, and both produced a
standing no command could leave until the period reset.

### 0. The API migration

The migration below landed; the order it was done in is:

1. **Vocabulary and catalog** — `Plan` and `PlanItem` public aliases are in, with `plan()` and
   `planItem()`, `plans` on the catalog, and plan `group`, `addOn`, `isDefault` and `trial` fields.
   `Customer` and `Balance` schemas and the `resetOf`/`prorationOf`/`rolloverOf` views are in. The
   old public names are gone; the events are `PlanChanged` / `PlanChangeScheduled` /
   `PlanItemReset` and the refusals use `PlanNotInCatalog`. The advanced command bindings
   (`ChangeTier`, `ScheduleTierChange`, `WithdrawTierChange`) keep their names; they are the
   low-level surface, and the plan operations are what a caller uses. `Tier` and `Allowance` remain
   the schema names the state is written in until the state migration lands.
2. **Plan operations** — `billing.attach`, `billing.update`, `previewAttach`, `previewUpdate`.
   A downgrade is scheduled by default; a cancellation drops a pending change; `uncancel` removes
   either a cancellation or a scheduled change. Fold the proration charge into the operation.
3. **Entitlement reads — done.** `check` returns a balance object; `track` takes `value` and an
   idempotency key; `balances.list/get/update` and `balances.finalize` are in, and
   `balances.update({ usage })` writes occupancy for seats. `balances.create` (Phase 4) writes a
   standalone grant as a source, never as a direct change to `remaining`.
4. **Balance sources — landed.** `balances.qnt` models plan, rollover, an expiring grant and a
   lifetime grant. The code has a real `Balance.breakdown`, plan/rollover-before-grant deduction,
   `balances.create` (`GrantBalance`), an expiry policy (`BalanceExpiry` -> `ExpireGrant`), and
   grants that survive a close and a plan change. Customer controls landed in item 5; the remaining
   source is a resetting standalone grant, which is an add-on plan item in Phase 5.
5. **Customer controls — landed.** [ADR 0038](./adr/0038-customer-controls-are-state.md) makes
   controls state on the customer: `controls.qnt` models the money ceiling and the usage alert, and
   `SetBillingControls` / `Paykit.Customers(account)` write and read `autoTopUp`, `spendLimits` and
   `usageAlerts`. A limit is a `capacityOf` variant (`SpendLimitExceeded`) and `check`, `allowed`
   and `decide` share it; an alert is `UsageAlertFired`, evidence that never refuses. The write is
   canonical and idempotent (`normalizeBillingControls` / `controlsKey`), and it works before a
   plan exists because the command carries the catalog's `features` facts past `CatalogGuard`.
6. **Multiple plans and schedules — landed.** [ADR
   0039](./adr/0039-one-plan-per-group-and-add-ons-stack.md) and `schedules.qnt` became the plan set
   in `SubscribedState` (`plans` plus `schedule`), one row per active plan, an add-on stacking beside
   every group, and a close that applies the phases due at the boundary in order. `ChangePlans`
   carries several moves, cancellations and uncancels under one command id; `Balance.breakdown`
   reports one plan source per plan; `CancelGroup` / `UncancelGroup` resolve a group to its
   `isDefault` plan or leave it empty; `ApplyPlanPhase` fires at the phase's own instant and
   `PlanPhaseSchedule` schedules it; `AddAddOn` is the named verb. `multiAttach` / `multiUpdate`,
   `MultiAttach` / `MultiUpdate` layers and the `Attach`/`Update` group-aware cancellation carry it
   to the binding surface.
7. **Entities and transfer — landed.** The ADR
   ([0040](./adr/0040-an-entity-is-a-scope-not-a-customer.md)) and `entities.qnt` decide a child
   scope, a pooled plan item, `billing.transfer` and the archive. The implementation is in:
   `ScopeState` / `EntityRecord` sit on both state tags with their own plan set and sources;
   `AttachEntity`, `UpdateEntity`, `ArchiveEntity` (sweeping `returned` / `returnedQuantities`) and
   `TransferBalance` are commands; `GrantBalance`, `TrackUsage`, `SetQuantity` and `SetUsage` take
   `entity`, and a pooled item is spent only after the scope's own sources. The close resets every
   attached scope's plan and leaves its lifetime grants. The reads carry the scope: `Balance.scope`,
   `BalanceSource.scope` / `pooled`, `balanceOfEntity`, `Entitlements.entities`,
   `BillingStateView.entities`, `Customer.entities`, `BillingReadRow.entities` and the additive
   entities column. The surface is in too: `Paykit.Entities` and
   `Paykit.TransferBalance` with their layers, `entityId` on `Balances`, `Attach`, `Update` and the
   previews, the four Api commands, `Atom.entities` / `createEntity` / `updateEntity` /
   `archiveEntity` / `transferBalance`, and `check` for a scope over both transports. Tests:
   `test/billing/Entities.test.ts`, `test/billing/Transfer.test.ts`,
   `test/billing/EntitySurface.test.ts` and `test/sql/SqlEventLog.test.ts`. The generated entity
   histories and the per-scope `Agreement` / `Idempotence` rows the brief lists landed beside them:
   `test/properties/Entities.test.ts` now checks `totalConservedAcrossScopes`, `pooledGrantShared`,
   `archivedEntityHoldsNothing` and `noSpendAfterArchive` against the read model, `Agreement.test.ts`
   compares `decide`, the entity's `Entitlements` row, its `Balance` and `allowed` scope by scope,
   and `Idempotence.test.ts` replays every entity command by its command id.

Each step starts with its Quint model and its named scenarios. The command coverage table is not
the source of truth for this slice; `plans.qnt`, `balances.qnt`, `entities.qnt` and the updated
`windows.qnt` are.

**Immediate next actions**

- Landed: the internal words are renamed. `PlanChanged`, `PlanChangeScheduled`,
  `PlanNotInCatalog` and `PlanItemReset` are the events and refusals; `planOf`, `planTermsOf` and
  `planItemsOf` are the source helpers. The `Tier` and `Allowance` schemas keep their names — they
  are the state migration, not the vocabulary.
- Landed: Phase 3. `check({ featureId, requiredBalance, lock?, idempotencyKey? })` answers
  `{ allowed, balance, standing, lockId? }`; `track({ featureId, value, idempotencyKey })` answers
  `{ customerId, featureId, value, balance }`; `Paykit.Balances(account)` lists, gets, writes seat
  occupancy and finalizes a lock. `SetUsage` is the command behind `balances.update` and writes
  `UsageSet`; `remaining` is `purchased - occupied` and may be negative (ADR 0036). The lock is a
  hold, so `finalize` is `SettleHold` / `ReleaseHold` and the old verbs stay the advanced surface.
- Landed: Phase 4's balance sources. `balances.qnt` and its scenarios are green; grants are a real
  source in state and on the read model, `balances.create` creates a lifetime or expiring grant,
  the plan and rollover are spent before a grant, and a lifetime grant survives a close and a plan
  change. `BalanceExpiry` schedules `ExpireGrant` at a grant's deadline.
- Landed: customer controls. `controls.qnt` and its scenarios are green; `SetBillingControls` writes
  the customer's auto top-up override, spend ceilings and usage alerts, `Paykit.Customers(account)`
  reads them, `SpendLimitExceeded` is a `capacityOf` variant so `check`, `allowed` and `decide`
  agree, and `UsageAlertFired` is evidence that never refuses. The write is canonical and
  idempotent, works before a plan exists, and survives a plan change and a close.
- Landed: the customer's own identity. [ADR 0045](./adr/0045-a-customer-is-created-before-it-buys.md)
  adds `CreateCustomer` / `CustomerCreated`, so a deployment records a name and an email before the
  customer buys anything; `customers.create` is idempotent on equal details and refuses a different
  identity (`CustomerExists`), `customers.getOrCreate` is the sign-up path, and `Customer` /
  `BillingState` read the record back. It is a latch no billing decision reads, so its
  `spec-coverage` row is a written reason rather than a model action.
- Landed: the plan set in state. `SubscribedState.plans` is one row per active plan keyed by plan
  id (`planId`, `group`, `addOn`, allowances, pool grant, expiry rule, top-up line, rate cards,
  cadence, currency, price) and `SubscribedState.schedule` is the ordered phase list `pendingTier`
  became, so `state.tier`/`state.allowances`/`state.pendingTier` are gone and every read names the
  plan set (`planIdOf`, `allowancesOf`, `ratesOf`, `pendingPlanOf`, `planRowsOf`). `ScheduleTierChange`
  appends a future phase (`PlanPhaseNotFuture`, `PlanPhaseNamesAddOn`), the close applies every phase
  due at the boundary in order before the counters reset, and `PlanChanged`/`PlanChangeScheduled`
  carry the group and the add-on flag. `BillingState` describes the set (`plans`, `schedule`, the
  pending phase) and `Customer.plans` is the set, not one row. Implemented in
  `packages/paykit` with `test/billing/PlanSet.test.ts` beside `test/subscribe/ScheduledTierChange.test.ts`;
  ADR [0039](./adr/0039-one-plan-per-group-and-add-ons-stack.md) is the record.
- Landed: the rest of the plan-set slice. `ChangePlans` is one transaction and one command id for
  several moves, phases, group cancellations and uncancels; `MultiAttach` / `MultiUpdate` bind it.
  `Balance.breakdown` reports a plan row per plan through `FeatureEntitlement.planSources`, so two
  plans that grant one feature no longer merge into one count. `CancelGroup` / `UncancelGroup` are
  `isDefault`-aware (`DefaultPlanNotCancelable`, `PlanGroupEmpty`) and drop the group's phases;
  `Attach`/`Update` and `Preview` carry `cancelGroup`. `ApplyPlanPhase` applies the named phase at
  its own instant and `PlanPhaseSchedule` schedules it; the close still applies overdue phases.
  `AddAddOn` is the named add-on verb. Tests: `test/billing/PlanSetMulti.test.ts` and
  `test/billing/PlanSetBindings.test.ts`.
- Landed: the entity model and its implementation. `entities.qnt` and its 14 scenarios are green;
  ADR [0040](./adr/0040-an-entity-is-a-scope-not-a-customer.md) decides a child scope, a pooled plan
  item, the transfer and the archive. The code has `ScopeState`/`EntityRecord` on both state tags,
  the four commands (`AttachEntity`, `UpdateEntity`, `ArchiveEntity`, `TransferBalance`), `entity`
  on the four scoped commands, the per-scope close, and the scoped read model down to the
  entities SQL column. The `Entities` / `TransferBalance` bindings and layers, `entityId` on
  `Balances` / `Attach` / `Update` / previews, the `Atom` verbs and the Api/SQL tests landed after
  it; the property generators cover the entity and transfer surface.

### 1. The remaining surfaces

- **Scheduled tier changes**: done
  ([ADR 0012](./adr/0012-a-tier-change-can-be-scheduled-for-the-boundary.md)). The standing carries
  a phase schedule (`SubscribedState.schedule`), the close applies the phases due at the boundary
  before the reset, and `WithdrawTierChange` takes the next one back.
  `actionsFor` offers the schedule for tiers `ChangeTier` refuses and the withdrawal only while one is
  pending; `Preview` decides both; `BillingState` carries `pendingTier` so a page can say "on pro,
  moving to small at the period end".
- **Refund** has its decision ([ADR
  0019](./adr/0019-a-refund-names-the-charge-it-reverses.md), [brief](./briefs/refund.md)) and its
  model: `Refund` records `RefundRecorded`, the ceiling is what the log recorded as charged per
  currency, and the `Paykit.Refund` binding takes the money through `Payments.refund` before the
  command. `AdminConsoleRpcs` carries a `Refund` op whose handler runs the in-process binding, and a
  console offers the action whenever a currency still has money to send back — even for a terminal
  standing, because a refund is money, not a move on the standing. The Api layer still cannot move
  money; the Worker that serves `AdminConsoleServer` must be the one provided `Paykit.Refund`. A refund the provider later
  reverses is its own fact ([ADR 0030](./adr/0030-a-reversed-refund-is-a-second-fact.md)):
  `ReverseRefund` writes `RefundReversed`, capped by the refund it names rather than by the currency,
  and `refunded` moves down so the headroom comes back. It is on the operator Api: `BillingState` carries `refunds`, so a
  console shows what each one returned, and a row with money left opens a pre-filled reversal. `Refund` also takes
  `revokeCredits` ([ADR 0032](./adr/0032-a-refund-may-revoke-credits-in-one-call.md)): the money and
  the pool move in one command, capped by the refund it names. The next
  money decision is a `RefundFailed` fact for a provider that accepts the request and fails the refund
  later ([ADR 0019](./adr/0019-a-refund-names-the-charge-it-reverses.md) names it).
- **Banded and package prices** are no longer local-only: [ADR
  0024](./adr/0024-a-vendor-meter-can-carry-a-package-and-a-ladder.md) makes
  `usagePrices` the provider contract and maps a package to Stripe's
  `transform_quantity` and both vendors' metered tiers.
- **Archived prices** ([ADR 0010](./adr/0010-a-price-that-leaves-the-catalog-is-archived-not-deleted.md)):
  a retired Stripe price is retained but stays `active: true`, and a retired Polar product stays
  purchasable. Both halves landed: `retiredPrices` decides and `RetiredPrices` lists and deactivates
  in `paykit-stripe`; `retiredProducts` decides and `RetiredProducts` lists and archives in
  `paykit-polar`. The Stripe live case has run and proves a price is archived rather than deleted;
  the Polar live case ran green on 2026-11-09 — [run
  42587268198](https://github.com/potion-run/paykit/actions/runs/42587268198), 71 passed and none
  skipped — so a Polar product is created, retired and archived against the real sandbox.

### 2. Worth building next

**Auto top-up** is done ([ADR
0013](./adr/0013-an-auto-top-up-is-a-purchase-on-a-crossing.md),
[0016](./adr/0016-a-top-up-threshold-is-a-tier-field.md)):
`Paykit.autoTopUp({ catalog, pack })` is a policy over `UsageRecorded` and `CreditsConsumed` that
buys a one-off pack when a spend takes the pool from above the standing tier's `topUp` line to at or
below it. The line is catalog data carried on the standing, so a free tier and an enterprise tier
refill where their own grants run low. The balance before the spend is on the event, so a second
spend below the line is not a second crossing; the pack's price is opened as a provider invoice keyed
by the crossing, and the credits are recorded with that invoice id. What was left landed as two
ADR-first slices: a time cooldown ([ADR
0017](./adr/0017-a-top-up-cooldown-is-a-deadline-on-the-standing.md)) — `Paykit.autoTopUp({ catalog,
pack, cooldown })` records `cooldownUntil` on the purchase, defers a crossing inside the window, and
clears it with a scheduled `TopUpCooldownElapsed` at the deadline — and an off-session charge ([ADR
0018](./adr/0018-a-saved-method-is-a-capability.md)) — an optional `charge` capability the policy
prefers and falls back from to the invoice, recorded as `CreditsPurchased.chargeId`. A provider with
neither capability is still `ProviderCapabilityMissing`, never a free pack. The last three landed
together: [ADR 0026](./adr/0026-a-tier-states-its-whole-top-up-line.md) makes `Tier.topUp` the whole
line — `{ threshold, cooldown?, pack? }` — so a tier states when it refills, how often, and with
which pack, and the deployment's `Paykit.autoTopUp({ pack, cooldown })` is the fallback for a tier
that names neither; [ADR 0027](./adr/0027-a-failed-top-up-is-a-fact-in-the-log.md) records
`TopUpFailed` when the provider refuses both the saved method and the invoice, carries it on the
standing as `topUpFailure`, renders it on the timeline, and leaves the cooldown to retry it. The
retry budget landed as [ADR 0031](./adr/0031-a-failed-top-up-retries-on-a-budget.md): the standing
counts consecutive failures in `topUpAttempts`, a `RetryTopUp` rung is scheduled at the failure's own
time, and a rung that no longer matches the count records nothing. What remains is a deployment's own
paging on consecutive failures, which reads `topUpAttempts` and `topUpFailure` from the read model.

**A usage timeline** is done ([ADR
0014](./adr/0014-a-usage-timeline-is-a-fold-over-the-account-log.md)): `timelineOf` /
`appendTimeline` in `Timeline.ts` fold the account's `AccountEvents` into one entry per billing fact
(usage, hold, settle, release, credit moves, payments, tiers, periods), each stamped with the period
it happened in, plus a per-period and per-feature rollup of units, credits and money. It is a fold,
not a table: `lastSeq` makes a redelivery a no-op, the raw stream stays the audit trail, and a
console renders it from the feed it already watches. What is left is a server-side paged timeline
for an account bigger than a browser should hold, and a per-dimension breakdown (the dimension is
on the hold, not on `UsageRecorded`).

One thing the model is one step away from, and why it belongs in a library rather than in a hosted
service. A console is not one of them, and since [ADR
0052](./adr/0052-there-is-no-console-package.md) this repo ships none: what a library owes is the
read model a console renders, and `Preview`, `List`, `BillingRead`, `AccountEvents` and the timeline
are that. The screens are the deployment's.

**Setup payment — landed.** [ADR
0046](./adr/0046-adding-a-payment-method-is-a-port-operation.md) adds `Payments.setupPayment` and the
`"setup"` capability, `Paykit.SetupPayment(account)` as an in-process operation binding beside
`Portal`, Stripe's setup-mode Checkout Session and Polar's customer session. A provider without
`setup` answers `ProviderCapabilityMissing`, and the log records nothing: adding a method is not a
standing change.

- **Per-customer custom plans — landed.** [ADR 0041](./adr/0041-a-custom-plan-is-a-catalog-opt-in.md)
  makes `custom: true` a catalog opt-in: the plan's `grants` are the quote, and `CatalogGuard` accepts
  a bespoke set that is structurally valid instead of requiring equality. `Paykit.Attach(account)({
  planId, grants, price })`, `previewAttach` and the three plan verbs carry the items and the
  negotiated price; they ride the command, the event and therefore the read model, so replay
  reproduces a deal and a catalog deploy never rewrites one. [ADR
  0042](./adr/0042-quoted-terms-bespoke-add-ons-and-a-negotiated-price.md) closes the three gaps: a
  priced activation stores its `PendingActivation` beside the provider reference and the webhook
  activates exactly that quote (a missing or stale quote is `PendingActivationMissing` /
  `PendingActivationStale`); a bespoke add-on is a custom `addOn` plan that stacks through the same
  attach path; and a negotiated price is the operation's explicit override, with the event carrying
  it. [ADR 0043](./adr/0043-a-custom-plan-may-be-a-groups-fallback.md) lets a custom plan be a
  group's `isDefault` — a cancellation re-grants the catalog's terms, never a bespoke set — and
  refuses an add-on default; [ADR
  0044](./adr/0044-a-quote-is-keyed-by-the-purchase-it-was-quoted-for.md) keys a quote by the
  provider reference of its purchase, so concurrent checkouts keep their own terms and a completion
  that names no quote while several are held is `PendingActivationAmbiguous`. A custom plan is still
  refused as a pack. The brief is [custom-plans](./briefs/custom-plans.md). The per-plan balance
  source landed beside it: every active plan, a bespoke add-on included, is its own
  `Balance.breakdown` row, and a spend consumes those rows in plan-set order before a standalone
  grant.

### 3. The configuration surface

Landed ([the configuration brief](./briefs/billing-configuration.md)). The examples export one
`billing.config.ts` and pass it to three one-call surfaces: `Deploy.BillingStack` validates and
records, `Paykit.world` builds the runtime graph with the catalog in the layer's error channel, and
`PaykitAtom.make({ url })` builds the browser client over the tenant Api and the server-expanded
command surface. The catalog constructors are discriminated unions, so `"unlimited"` beside
`overage: "bill"`, a cap without a bill, a flag with a rate card, and a one-off pack with grants are
editor errors; the runtime validator still refuses the serialized path. `StripeBilling` joins
`StripePrices` and `Stripe` into one call, and `PolarBilling` does the same for Polar: its product
ids are `Output<string>`s, so the provider keeps the handle and resolves it at checkout or webhook
time. The browser holds no catalog at all: it sends a plan id and the deployment joins it (ADR
0048), so a stale bundle cannot supply terms the server refuses with `CatalogMismatch`.

`Paykit.handler` landed beside it ([ADR
0029](./adr/0029-the-request-handler-is-a-primitive.md)): it mounts `/api`, `/api/commands`, `/admin`,
`/checkout` and `/webhooks`, answers a refusal with `Paykit.httpStatus`, takes the deployment's own
paths through `routes`, and builds no world — it requires the Api services, so one process stays one
model. The result is a request function and `handler.fetch`, an `HttpEffect` that reads the ambient
request (the shape Alchemy's `auth.fetch` uses), so a Worker whose world it builds once returns
`{ fetch: handler.fetch }`. The D1 example builds its world per request because
`Database.runtime` is a per-execution binding; a lazy executor port would let it build once, and the
Postgres examples pay the same cost for a per-execution pool. The handler itself is stateless, so
that is a connection-lifecycle choice, not a second model.
`Paykit.moneyRoutes(provider)` is promoted beside it, which is where the copy the billing and polar
examples each carried went. The *join* landed beside it ([ADR
0048](./adr/0048-the-api-names-a-plan-and-the-deployment-joins-it.md)): `BillingCommandsRpcs` takes
the plan id and the deployment expands it with `CatalogService` before the model `send`, because a
model command's payload cannot be enriched between the RPC and `decide`. `BillingApiLayer` resolves
`BillingCommands` instead of the catalog for the four commands that join it, and `Paykit.handler`
mounts the surface at `${tenant}/commands`. `examples/polar` is on the handler now, `/` included; the
tanstack example keeps its own adapter because it is a framework entry point, not a path table.

### 4. Auth

The actor model and the resolver seam are in `PLAN.md`; [the auth brief](./briefs/auth.md) records
what landed — `Insecure*` dev guard names, `Forbidden.scope`, and `authenticate(resolve)` for a
route that is not an Api — and the decisions still open: team accounts (`Actor.accounts`), whether
paykit should own a signed session cookie at all, and CSRF/origin checks (which need
`GuardRequest` to carry the method).

## The live cases

Both provisioning packages carry a live test that is gated on a vendor key and reports **skipped** in
every other run. They are the only proof each helper works against a real API, and the only place
the "replace keeps the old one" claim is actually tested.

**Stripe ran green on 2026-11-05**, from `main`, on a test-mode account — [run
41971381878](https://github.com/potion-run/paykit/actions/runs/41971381878), 48 passed and none
skipped. So the price the catalog states is created, replaced on a change, and the replaced one is
retained and still retrievable; the meter and the metered price are created from the same unit price.
**Polar ran green on 2026-11-09**, from `main`, against the sandbox — [run
42587268198](https://github.com/potion-run/paykit/actions/runs/42587268198), 71 passed and none
skipped. Its first runs failed, and every failure was in the case rather than the provider: two cases
sold one tier on one stage (a product's identity is `(stage, tier)`, so only one of them could own
it), a meter could never converge because Polar reports `metadata.units` back as `units`, and two
assertions spelled Polar's encodings as Stripe's. The suite now gives each case its own tier, feature
and logical id, and runs the archive sweep in a stage of its own.

They run from `.github/workflows/live.yml` — a manual dispatch, from `main`, with a `vendor` input of
`both`, `stripe` or `polar`. It is separate from `check.yml` for two reasons: the cases mutate a real
test account, and a secret must not be in the path of a pull request from a fork. A missing secret
**fails** that workflow rather than skipping it, because a manual run whose only purpose is the live
case should not report green having done nothing.

```sh
# The same thing locally, against the same kind of account.
STRIPE_API_KEY=sk_test_… pnpm --filter @potion.run/paykit-stripe test
POLAR_API_KEY=… pnpm --filter @potion.run/paykit-polar test
```

Expect them to create and retire prices/products in those test accounts; both start with
`stack.destroy()` and leave retained objects behind, which is the point of the rule and a mess in a
shared account. Use dedicated test accounts — once `RetiredPrices` lands, a sweep over
`paykit:<stage>:*` archives what it thinks the catalog abandoned, which is only safe where everything
in the account came from the sweep. The Polar case is pinned to `server: "sandbox"`, so a production
token cannot reach production.

## How the last slices were done

Each landed as an ADR first, then a brief, then an implementation in a separate agent pane, then an
independent review by the person who wrote the brief — which caught three real bugs the delegate's own
summary did not: a lookup key that collided across stages, a `RemovalPolicy.retain` that was claimed
but not wired, and a credit release that returned units where it owed credits.

The briefs are the useful artefact: they name the files to read, the exact API to produce, the tagged
refusals, the tests required, the gates, and the instruction to stop at a green step-1 rather than
finish red. Two live in `/tmp` from this session and are worth copying into `docs/briefs/` if this
continues.

## Model exploration

`pnpm explore` runs Alchemy’s symbolic explorer over the `Subscription` aggregate: every
sequence of up to `--depth` commands from `initial`, with the shortest story to each event,
rejection and state, and what it could not reach.

```sh
pnpm explore                        # depth 1, one sequence: about 20 seconds
pnpm explore --depth 2 --budget 50
```

Two things keep it a script instead of a `paykit explore` command. `z3-solver`’ wasm aborts
under Bun (`Aborted(Assertion failed)` in its pthread bootstrap) and the suite runs under Bun, so
this is Node-only and no gate runs it. And the search starts from `initial`, where every paykit
command refuses: an account needs a standing first, and `Explore` has no `seed` option. A depth-1
run therefore reports `Reached 0 of 245 outcomes`. It becomes useful when the explorer can start
from a standing; until then `pnpm spec` is the gate that covers the reachable protocol.

## Upstream asks

Each of these is an Alchemy change paykit works around. The reproduction is here
so it can be filed without re-deriving it.

- **`DomainCli.toCli` drops the whole CLI when one call cannot render.**
  `toCli(BillingAdminApi, { expose: ["GrantCredits"] })` has a `grant-credits`;
  adding `"ChangeTier"` (whose input carries plan terms) leaves `--help` with no
  subcommands and no error. The CLI already accepts a `--json` payload, so a call
  whose fields cannot be flags could still be served that way.
- **A read should wait for the write it follows.** `EffectUI` names this
  (alchemy-run/alchemy#3800): the Domain client should remember its receipts.
  paykit's `Receipts` store is the workaround — the view refresh passes the
  command's receipt as `atLeast`.
- **`Explore` has no seed.** `Explore.report(Subscription, { depth: 1, budget: 1 })`
  reads `Reached 0 of 245 outcomes` because every paykit command refuses from
  `initial`; a `seed`/`given` would make the explorer useful for a model whose
  standing is the precondition of every command.
- **`z3-solver` aborts under Bun.** `Aborted(Assertion failed)` in its pthread
  bootstrap, reproduced on a one-command aggregate. `pnpm explore` is Node-only
  for that reason.
- **`layerClientHttp` states `Protocol`** through `MiddlewareClients<Serves>`, a
  service the layer builds itself. `CliTransport.provideAdminTransport` is the one
  place the mismatch is erased.
- **A toolkit has no declarations.** `DomainAi.toToolkit` returns
  `{ toolkit, layer }`, while `@alchemy.run/ai/Declarations.manifestOf` wants a
  `DeclaredNamespace`; `Surfaces` renders JSON Schema from `toolkit.tools` itself.
- **`Model.Internals` is not exported**, so `Paykit.world`'s success type is not
  nameable from a declaration file (noted under dependencies above).

## Invariants not to break

- **`decide` is pure.** No clock, no provider, no ambient read; anything it needs travels in the
  command, then the event, then the state.
- **One writer per account, not one plan.** An account may hold a plan plus add-ons; every command for the account still has one writer. A credit system is a feature, and a balance is a list of sources.
- **Events carry the money.** `UsageRecorded.cost` and `.charge`/`.billedAfter`,
  `Pricing`/`PlanChanged` prices, the captured hold rate — a replay must reproduce every number, and
  a catalog change must never reprice history.
- **A cap is a purchase ceiling, not a standing.** `allowed: false` at a quantity or money ceiling while `standing` stays `good`. For seats, `cap` limits what may be purchased; `remaining` is `purchased - occupied` and may be negative.
- **A deadline is a command, not a timer.** A policy schedules a command that never rejects, and
  `decide` reads the clock from its context: past the deadline it acts, before it or after the entity
  closed it records nothing. That is how `PeriodEnded`, `GraceElapsed` and `HoldElapsed` stay
  replayable.
- **A lifetime grant outlives the period and the plan.** A one-off or standalone grant is a
  `one_off` source: it is spent after the plan and rollover sources, and a plan change leaves it
  alone. A plan's own allowance is replaced or expired at the boundary.
- **A timeline is a fold, not a log.** `timelineOf` / `appendTimeline` read `AccountEvents`; they
  store nothing, add no number an event did not carry, and nothing in `decide` or `check` reads
  them. `lastSeq` makes a redelivered event a no-op.
- **A refund is money, not a standing command.** It is offered while `charged - refunded` is
  positive in a currency, even after the standing ends, and its command id is the provider's
  idempotency key. The Api layer has no refund; only the process that holds the provider does.
- **A top-up is a crossing, not a level.** The line is the standing tier's `topUp`, carried on the
  activation, change and schedule events; a tier without one never refills. The balance before the
  spend is on the event (`creditsAfter + cost`, `balanceAfter + amount`), so one crossing buys one
  pack and a spend that is already below the line does not buy a second. The invoice id is on the
  event that records the purchase.
- **A missing capability is a tag.** `ProviderCapabilityMissing`, never a silent no-op.
- **A collection that failed is a fact, a missing capability is a defect.** A declined charge or
  invoice writes `TopUpFailed` (or `PaymentFailed`) and the standing is untouched; a provider that
  declares no way to collect is a deployment error and dies at boot. A failure does not retry by
  itself: a pool already below its line cannot cross it again.
- **A reversal is capped by the refund it names, not by the currency.** Two refunds of one charge are
  two facts, so reversing the second is never refused because the first still stands. `refunded`
  moves down by exactly what came back, and the credit pool is untouched either way.
- **The handler builds no world.** `Paykit.handler` requires `BillingApi` and `BillingAdminApi` and
  never constructs them, so a route cannot answer from a second copy of the model.
- **Nothing is deleted that a bill references.** Prices and products are retained; the event log is
  the record.
