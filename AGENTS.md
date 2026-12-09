# @potion.run

The repo that publishes every `@potion.run` package, the way Alchemy publishes `alchemy` and
`@alchemy.run/*`. Each package is built on Alchemy and Effect. This file is the rule set;
[PLAN.md](./packages/paykit/PLAN.md) is the design of record, the [ADRs](./docs/adr/) are the
decisions, and each package has a README for its surface.

| Directory | Package | Owns |
| --- | --- | --- |
| `packages/paykit` | `@potion.run/paykit` | the model, the tenant and admin Apis, the stores, the ports |
| `packages/paykit-stripe` | `@potion.run/paykit-stripe` | Stripe as a processor: prices, meters, webhook |
| `packages/paykit-polar` | `@potion.run/paykit-polar` | Polar as a merchant of record: products, webhook |

Every `examples/*` deployment is an advertised usage and runs under `pnpm test`, so an API change
that breaks one breaks a gate. `billing` is the full Worker on D1, `saas` the vertical (entity,
transfer, add-on, guardrail, metered), `memory` the smallest deployment. A new package is
`packages/<name>`, named `@potion.run/<name>`, added to the workspace globs and the root
`tsconfig.json` project references in the same commit, with its own tests.

## Repo rules

- **One scope.** Every published package is `@potion.run/<name>`.
- **One version line.** Packages share a version and release together, like Alchemy's
  `2.0.0-beta.N`. Internal dependencies are `workspace:*`, and an optional peer pins the matching
  range, so two packages never drift.
- **The root does not publish.** Root `package.json` holds scripts and dev dependencies;
  `packages/*` publishes, while `examples/*`, `website/*` and `docs/*` do not.
- **Two entries, split by runtime.** `.` is the runtime — the model, the bindings, the providers
  and the database seam — and `./Deploy` is the deploy-time resource, its provider group and the
  migration Action. A Worker imports `.`, a stack imports `./Deploy`. Nothing reachable from `.`
  may import `alchemy/Resource` or `alchemy/Provider`: those reach Alchemy's state layer, which
  needs `node:fs` and `node:crypto`, so one barrel that carried both made every Worker bundle a
  Node program. The four export groups still hold; only their entry points differ.
- **Project references.** Each package owns a `tsconfig.json` and a `tsconfig.test.json`, and
  `scripts/` owns `scripts/tsconfig.json`; the root one references them all, so `pnpm typecheck` is
  `tsrs -b` over the whole graph and a broken consumer cannot land.
- **Tests live with the package.** A package with no tests is not done.
- **Four export groups and nothing else**: deploy-time resources, runtime bindings, model,
  providers. If a user can import it, it is API. An opt-in integration is an optional peer plus a
  dev dependency.

## Effect discipline

Every package runs on Effect, tests and helpers included. Pure functions stay plain, so a
generator can call them a million times.

| Don't | Do |
| --- | --- |
| `async` / `await`, raw `Promise` | `Effect.gen` / `Effect.fn` |
| `node:fs`, `node:path` | `FileSystem.FileSystem`, `Path.Path` |
| `process.env` | `yield* Config.*`, so the provided `ConfigProvider` is honored |
| `fetch` | `HttpClient.HttpClient` |
| `new Promise((r) => setTimeout(r, ms))` | `Effect.sleep` |
| `Date.now()` | `Clock.currentTimeMillis` |
| bare `crypto`, `Buffer`, `process.cwd()` | `Effect.sync(() => …)` |
| `throw` | a typed error the caller can match |

The `effecttsgo/*` rules in `oxlint.config.ts` encode most of this table and report from
`pnpm lint`. A finding is fixed at its last site, which is also what raises a rule from `warn` to
`error`.

## Alchemy API conventions

The Alchemy source is the tie-breaker for API shape. Paths below are relative to
`.agent_sources/github.com/alchemy-run/alchemy/`.

- **A `Resource` owns state; a value does not.** `Resource<...>("Type")` is for something to
  `Diff` / `Read` / `Reconcile` / `Delete` with a provider to own it. A declaration another
  resource validates and records is plain `Schema.Struct` data (`src/Resource.ts`,
  `Contributions.ts`).
- **`Input` stops at the resource boundary.** Resource props may be `Output`, `Config` or `Effect`;
  plain config values stay plain (`src/Input.ts`). A Props interface states plain types.
- **Pure constructors, one validating Effect.** Declarations are total and side-effect-free; the
  effectful entry point decodes and maps schema failures to a tagged error with context.
- **Schema is the source of truth.** Serializable values are `Schema.Struct`, domain messages
  `Schema.Class`, failures `Schema.TaggedError`, and a failure channel is one `Schema.Union` of
  them (`domain/src/Command.ts`, `Rejection.ts`). An id is
  `Schema.String.pipe(Schema.brand(…))`, so a bare string cannot stand in for one.
- **Errors carry evidence and are matched by tag**, never by message. `Schema.TaggedError` when the
  error is serialized or declared as a rejection, `Data.TaggedError` otherwise, with a `cause` when
  wrapping.
- **A definition error explains itself.** An error with no handler to match it — a catalog rule, a
  stack validation, a `Verify` mismatch — carries a `message` getter built from its own fields, so
  the deploy that dies on it prints a sentence instead of a tagged struct (Alchemy's
  `Domain.DefinitionError` is the reference). `test/catalog/DefinitionErrors.test.ts` walks the
  unions and fails on a new error without one.
- **Name effectful spans; keep pure functions plain.** `Effect.fn("Namespace.operation")` for a
  handler, `Effect.fromResult` to lift a pure `Result`.
- **One Layer, provided once.** Build with `Layer.mergeAll`, provide with `Layer.provide`.
- **Secrets are redacted; payloads are not traced.** Anything secret is `Redacted`, and a span
  records only what a declaration's `attributes` returns.
- **Public primitives carry examples.** JSDoc on an exported primitive, binding, layer or resource
  has a runnable example, `###` sections, `**Example:**` labels, a field-level comment on every
  prop and attribute, and the generator tag last (`@primitive`, `@binding`, `@layer`, `@resource`).
  `website/docs/reference` is generated from that source, so a changed tagged block means
  `pnpm docs:reference` in the same commit.

## Resource providers

`paykit-stripe` and `paykit-polar` own Alchemy resources, so the rules in Alchemy's
[AGENTS.md](https://github.com/alchemy-run/alchemy/blob/main/AGENTS.md) apply. Where an ADR says
something narrower (a price is never deleted, a hold is an entity), the ADR wins.

**Lifecycle.** **Diff** decides update or replace: `undefined` for the default update,
`{ action: "replace" }` when a create-only prop changed. **Read** may run without output, so derive
the physical identity deterministically or find the object by ownership metadata; a foreign object
is `Unowned(attrs)`, a missing one is `undefined`. **Pre-create/Observe** is for a real bootstrap
identity problem only — financial resources have none. **Reconcile** converges from every starting
point. **Delete** is idempotent, and for a financial record it is retention or archival. **List**
returns what `read` returns, or sets `nuke: { skip: true }`.

**Reconciler doctrine.** `reconcile` gets `output` and `olds`, in three shapes: greenfield
(`undefined`/`undefined`), routine update (defined/defined) and adoption (defined/`undefined`).
Write one flow for all three — a create body beside an update body re-introduces every assumption
the old split made:

1. **Observe** — derive the physical identifier, read live cloud state.
2. **Ensure** — create if missing, catch `AlreadyExists` / `Conflict` as a race, wait for active.
3. **Sync** — per mutable aspect, diff *observed* cloud state against desired and apply only the
   delta, skipping the API when nothing changed.
4. **Return** — re-read and return fresh attributes.

Cloud state is authoritative and `olds` is only a hint to skip a no-op call; `output` is a cache for
stable identifiers, not proof of existence; each sync step is independently idempotent; `NotFound`
and `ResourceInUse` are races, not failures; tags diff against observed metadata. The canonical
reconcilers are `aws/src/{S3/Bucket,SQS/Queue,DynamoDB/Table,EC2/Vpc}.ts` and
`cloudflare/src/Workers/Worker.ts` — read one before writing a new lifecycle.

**Ownership and identity.** Stamp `createInternalTags(id)` on every resource, mapped to the vendor's
metadata constraints (ours: each vendor package's `Metadata.ts`). Identity is the vendor's own
field — a Stripe lookup key, a Polar `metadata.paykit_tier` plus a stage-qualified name — so a
restored state reconciles to the same object, and a vendor id is only a cache. A name derives from
the stack, stage and logical id, never from a UUID, `Date.now()` or a random suffix. A Polar product
name is capped at 64 characters and `encodeVendorPart` expands non-alphanumerics (`_` becomes
`_5f_`), so the stage and tier fit that budget together;
`patches/@distilled.cloud__polar@1.0.0-rc.23.patch` is a type-only correction for `seat_tiers` to
remove when a catalog bump lands an SDK that names the current field, with the seat case in
`test/Prices.live.test.ts` as the check.

**Tests.** Use `test.provider` with `stack.deploy`, start and end with `stack.destroy()`, and
exercise create, update, replacement and removal — a replace proves the old object is retained or
archived. Verify cloud state out of band through the vendor SDK, the assertion of deletion included.
A fast fake may sit beside the live case as a contract test if its header says so; the deployment is
the authority for the vendor path.

## Versioning and history

### Resource state

**`provider.version` is the resource's own generation**: bump it in the same change that changes
what state means, and keep it equal to the shape version in the attributes.

- **Read, diff and reconcile accept older, refuse newer.** An older record is upgraded by the next
  reconcile; a newer one is a typed refusal, because an older build must never move that state back
  to an older layout. `read` alone is not enough — it also runs on a cold start — so `diff` and
  `reconcile` refuse the same record on a normal deploy
  (`cloudflare/src/Domain/Version.ts`).
- **A version bump forces the reconcile.** `diff` returns `{ action: "update" }` whenever the
  recorded shape is older, so the new record is written even when props did not change.
- **Migration lands in `reconcile`.** `read` observes and judges; `reconcile` converges and writes
  the current shape.

### Consumers (views, projections, streams)

- **A consumer's `version` is its generation.** Alchemy folds it and the generations of every view
  it reads into a target id (`view:Entitlements#2`, `projection:BillingRead#1`). That id is what
  sources route history to; a changed id means a new consumer, not an old one with new code.
- **Backfill is the deploy's job.** `Platform.start(targets, planOf, backfill)` replays the sources
  of every target that is new or whose generation changed. A view keyed by the one aggregate it
  reads carries `ViewKit.catchUp` instead. Both are `kit.history(target, source, id, rows)`, never a
  hand-built fold.
- **Order follows the graph**, and **a changed plan needs a version bump**: a platform that finds a
  different plan under the same target id refuses the build (`Backfill.PlanChanged`).
- **`history(target)` reports completeness.** A consumer the backfill has not finished is never
  complete.
- **Generation is part of dedupe.** A consumer rebuilt from an earlier generation starts over: drop
  deliveries routed to the old generation, reset its input log and cursor.

### Events and migrations

- **Events are append-only API.** Add a field; never rename or repurpose one. A projection change is
  a rebuild through the consumer's `version`, not a rewrite of the log.
- **SQL migrations are additive and forward-only.** Append a record; never edit one already in
  `migrationFiles`. `@alchemy.run/sql/Migrations` owns the bookkeeping table, the content hashes and
  the refusal of a rewritten or removed applied file.
- **A money table is never dropped to migrate it.** A vendor object a bill references is retained or
  archived ([ADR 0003](./docs/adr/0003-the-deploy-provisions-the-vendor.md)), and the state a
  customer was sold is rewritten by reconcile.

## The paykit model

[PLAN.md](./packages/paykit/PLAN.md) is the design of record and wins where this file is silent; its
non-goals are commitments, and its `## Storage`, `## Surfaces`, `### Auth` and `## Correctness bar`
carry the rules for those areas. Read the section you are about to touch, and read [ADR
0001](./docs/adr/0001-catalog-states-the-pricing-model.md) before changing what the catalog can
express.

**Two planes: entitlement is ours, money is the provider's.** `check()` answers from one local read,
returning allowed, remaining, `resetsAt` and standing, so an entitlement is never a provider round
trip and provider vocabulary never reaches the model. Checkout, cards, tax, invoices and retries sit
behind the `Payments` port.

The public words are those in PLAN's `## Vocabulary`. `Tier` and `Allowance` are internal names
while the state migrates, not a second public API; a second spelling of an existing word is a
breaking change.

The per-command loop, under `src/`, in this order:

1. **Rejection** — `<Rejection>.rejection.ts`, one per way the command can refuse, carrying what
   an operator needs to explain it.
2. **Command** — `<Command>.command.ts`: the payload, and the catalog fields a handler must not
   invent.
3. **`decide`** — the guard, the events, and the numbers those events carry forward. Pure: no I/O,
   no clock, no provider, no `Actor`, no ambient read.
4. **`evolve`** — copy the event's outcome into state, unchanged.
5. **Views** — fold the event if it moves a number a user sees.
6. **Story** — the happy path and every rejection, one `Story` each.
7. **Property** — add the command to the generated sequence.

Done when `Domain.verify(Model)` returns empty and the stories and properties are green. A rejection
without a story is unimplemented, and a property that has never failed proves nothing: it is written
red first.

A counter is a fold of the event log — a number replaying the log cannot reproduce is a bug, not a
cache. Every price a command records travels on its event (`price`, `priceBefore`, `priceAfter`,
`UsageRecorded.charge`), so the log answers "what were we charging" without the catalog, and a
catalog price change never moves a standing that already exists. A write that would exceed a
blocking allowance is refused in the same transaction that would have recorded it, deduped by
`dedupeKey`. `decide` moves a standing only where `STANDING_PHASE_TRANSITIONS` names the edge
(`test/standing/Phase.test.ts` walks the table).

## The operator surface

`paykit-admin` is gone: there is no console package. `BillingAdminApi` is the
operator contract, and a console is a client of it, not a second billing model.
`BillingState` and `Entitlements` are the truth, `AccountEvents` the history.

- Two things answer a console. `BillingAdminApi` serves the guarded reads — the
  `Entitlements` and `BillingState` views and the `AccountEvents` stream — and
  `AdminReads` (`packages/paykit/src/Admin/Reads.ts`) serves the cross-account
  ones: `list`, `preview`, `verify`, `holds`, `providerRefs`, `overview`,
  `catalog`. A screen that wants a number neither answers asks for a new read
  there, not for a fold of its own.
- Every write is a `BillingAdmin` command carrying a `commandId` the caller
  chose, so a retry of an unknown outcome reuses it.
- A preview is a question and records nothing. A tier change is a quote, then an
  apply.
- Keep the typed failure (`Rejected`, `Denied`, `Unknown`) so an operator sees
  the evidence behind a refusal.

## Providers are ports

`Payments` is the only door to money and no provider owns its shape: `Memory`, `Manual`, `Stripe`
and `Polar` pass one conformance suite parameterized by declared capabilities (`checkout`,
`invoice`, `charge`, `refund`, `portal`, `usage`, `quantity`, `setup`). That suite, not a vendor's
docs, is the definition of the port; if the port only fits Stripe it is not a port. `Manual` is the
reference.

- **Presence is the capability.** A provider is `defineMoneyProvider({ name, kind, operations, tiers })`:
  the operations it implements are the capabilities it declares, and an absent one is
  `ProviderCapabilityMissing` naming provider and op. The layer, the `PaymentsProvider` name and the
  price maps the deploy compares are built once, so a provider file is the calls it makes and
  nothing else. `BillingVendor` is what a `*Billing` returns: the provider plus the endpoint whose
  secret the Worker installs ([ADR
  0053](./docs/adr/0053-a-provider-is-the-operations-it-implements.md)).
- The model never imports a provider. Vendor ids live in `refs`, keyed by provider, and the catalog
  carries none: the tier → vendor mapping is provider config, with `CatalogPriceMismatch` as the
  deploy-time backstop.
- A missing capability is `ProviderCapabilityMissing` naming provider and op.
- A webhook translates at the edge, with the provider's event id as the `commandId`, so a
  redelivery is a replay rather than a second charge.
- A refund is capped by the log — `RefundExceedsCharged` rather than a negative payment — and it
  moves money without touching the credit pool ([ADR
  0019](./docs/adr/0019-a-refund-names-the-charge-it-reverses.md)).
- The value a vendor package returns is a `MoneyProvider`: Alchemy owns `Provider` for the service
  that reconciles a resource.
- `paykit-stripe` and `paykit-polar` are paykit-shaped on purpose. They import `@potion.run/paykit`
  and stay the shortest path from a catalog to a working vendor; a general Stripe provider is
  `@alchemy.run/stripe`, and a general Polar one would be a new package.
- A vendor resource is retained ([ADR 0003](./docs/adr/0003-the-deploy-provisions-the-vendor.md),
  [ADR
  0010](./docs/adr/0010-a-price-that-leaves-the-catalog-is-archived-not-deleted.md)), so a tier that
  leaves the catalog leaves a financial record. **Money outlives the stack**: the ledger is
  application data, so a delete path cancels, refunds and deletes no provider state — a `destroy`
  that cancels a live subscription is a support incident.
A new provider lands as: a vendor package with the port mapping (`Payments.ts`) declared on
`defineMoneyProvider`, the webhook translation, and the provider config; `paymentsConformance` green
in the package's own tests beside `Manual`'s, plus a story that signs a webhook and reads the answer
back out of `check()`. The core names no vendor. Done when `Manual` and the new provider pass the
same cases and no `Subscription/*` file changed.

## Tests are the spec

`test/stories` covers every command's happy path and every rejection; `test/properties` the eight
properties in [the correctness bar](./packages/paykit/PLAN.md#correctness-bar) plus money as a fold
of the log, read/write agreement and delivery dedupe; `test/conformance` the core providers against
`paymentsConformance`, and each vendor package its own mapping against the same cases;
`test/surfaces` the derived MCP tool list and CLI; `test/Api.test.ts` each guard's refusals.

`test/entries` and `test/sql/{Targets,Registration}.test.ts` cover the seam instead of the model:
every published entry stays inside its runtime (no Worker entry reaches the deploy half or a driver),
every Postgres target answers one `DatabaseService` contract, and migration registration is a
decided table. A bug in the wiring lands there, as the property that would have caught it.

A bug found in the wild lands as the smallest story that reproduces it, with the event log that
produced it pasted beside it. `TestClock` everywhere, deterministic ids derived from the test name,
and bounded `Effect.repeat` + `Schedule` polling.

## Tooling

- **One catalog.** A package declares `catalog:`, never a version; `pnpm-workspace.yaml` is the only
  place a version is written.
- **One instance per peer-satisfied package.** `@alchemy.run/domain`, `alchemy` and effect name their
  own members in their declarations, so two copies in the workspace are two distinct types and the
  port shows up as `cannot be named without a reference to` or a `Provider<any>` mismatch. Hence
  `dedupePeerDependents` and an exact `vite` pin in `pnpm-workspace.yaml`: bumping `vite` alone splits
  the graph. When a version bump produces that class of error, look at
  `readlink packages/*/node_modules/alchemy` before the code.
- **anti-slop** (`tools/oxlint/anti-slop`) vendors the generic and Effect Oxlint plugins from
  `dmmulroy/anti-slop`; rule policy is `oxlint.config.ts`, provenance and the update procedure are
  `tools/oxlint/anti-slop/UPSTREAM.md`.
- **effect-tsgo** (`pnpm prepare:patch`, run by `prepare`) patches `oxlint` and `oxlint-tsgolint` in
  `node_modules` so the `effecttsgo/*` rules run type-aware. An install that skips `prepare` fails
  `pnpm lint` with `Unknown plugin: 'effecttsgo'`, and `@effect/tsgo` bumps together with `oxlint`,
  `oxlint-tsgolint` and `tsrs`. `oxlint` is pinned exactly for that reason: a caret range floats it
  past the release's supported table and `prepare:patch` refuses the install. The chain is on
  `0.67.1` until `0.74.4` can run `effecttsgo/abort-controller-in-effect`; `docs/NEXT.md` records the
  finding.
- **Manifest gates** (`pnpm exports:check`, `pnpm validate:publish-packages`) read every
  `package.json` through Effect's `FileSystem`/`Path`: the export map matches `src/`, packages share
  one version, an internal dependency is `workspace:*`.
- **husky** owns the git hooks; the pre-commit hook formats staged files.
- **A three-day cooldown** (`minimumReleaseAge: 4320` in `pnpm-workspace.yaml`) keeps a version out
  of the tree until the registry has had three days to take down a compromised release. pnpm records
  a package added inside that window in `minimumReleaseAgeExclude`; that list is pnpm's, not yours.
  pnpm 10+ also runs no dependency lifecycle script except the ones `allowBuilds` names.

## Source-first

Effect and Alchemy are read from source before their APIs are guessed. `pnpm
vendor:agent-sources` shallow-clones them under `.agent_sources/github.com/<owner>/<repo>/` at the
refs the catalog pins, with `.agent-source.json` beside each clone; `--refresh` on
`scripts/vendor-agent-sources.sh` re-clones at the current pins. Read the installed
`packages/*/node_modules/effect/AGENTS.md` first: it ships with the version and never goes stale.

| Mirror | Read for |
| --- | --- |
| `.agent_sources/github.com/Effect-TS/effect/` | Effect v4 Schema, Context.Service, Config, platform, SQL, tests |
| `.agent_sources/github.com/alchemy-run/alchemy/` | resources, Cloudflare and Stripe providers, Stack API |

The mirrors are reference material, gitignored and excluded from typecheck, lint and format.

## Formal model

The billing protocols are modelled in Quint, **one model per protocol, not one per module**
([ADR 0034](./docs/adr/0034-one-quint-model-per-protocol.md)). `specs/paykit/paykit.qnt` is the
spend path; `standing.qnt`, `windows.qnt`, `plans.qnt`, `schedules.qnt`, `balances.qnt`, `entities.qnt`,
`money.qnt` and `controls.qnt` are the other slices. `specs/paykit/README.md` maps every action to
its command, every invariant to its ADR, and says what each slice leaves out.

- **A refusing command is a disabled action.** The model checks the accept-set and a `run` checks
  the refusal; a rule that conserves nothing is a test, not an invariant.
- **The model is smaller than the code.** `int` credits, a step counter instead of a clock, three
  features, one account. The arithmetic is not modelled — `Pricing.test.ts` owns the formulas.
- **`scripts/spec-mutants.ts` proves the invariants bite**, so an invariant lands with its mutant
  in the same change. **`scripts/spec-coverage.ts` is the drift gate**: every `*.command.ts` needs
  a row.
- **`quint run` is the gate, `quint verify` is not.** Apalache is a manual run recorded in
  `specs/paykit/README.md`.
- **The spec is not a second implementation.** Run `pnpm spec` before changing a modelled command.

## Gates

Before you commit: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm spec`,
`pnpm build`, then `node scripts/smoke-artifact.mjs`. No gate before `pnpm build` compiles `lib/`,
so that build and the smoke script are what prove a published artifact loads. Formatting is
fixable in place (`pnpm format`, `pnpm lint:fix`); the type check, the tests and the manifest gates
are fixed in the code.

`.github/workflows/check.yml` runs every gate on every push and pull request.
`.github/workflows/live.yml` is the one gate that needs a vendor account: its cases skip without
`STRIPE_API_KEY` / `POLAR_API_KEY` and mutate a real test account, so a secret stays out of the path
of a pull request from a fork.

## Releasing

A release is a tag, and the tag is the only second key. `pnpm release <patch|minor|major|x.y.z>`
runs `scripts/release/prepare.ts`: it bumps the three manifests, writes the notes into
`CHANGELOG.md`, commits `chore(release): <version>` and tags `v<version>` locally, then prints the
push command. Nothing is pushed for you — read the diff, then `git push origin main --follow-tags`.

`.github/workflows/publish.yaml` runs on the tag. `verify` re-runs the gates, `build` installs with
`--ignore-scripts`, builds, smoke-loads and `pnpm pack`s the three tarballs, and `publish` downloads
them and runs `npm stage publish` in a job that installs no dependency, restores no cache and holds
the only `id-token: write`. A maintainer approves the staged release with 2FA at
<https://www.npmjs.com/settings/~/staged-packages>; that approval is the publish.

There is no npm token anywhere. Each package's npm settings allow only staged publishing from
`publish.yaml`, and the tag ruleset lets only an admin create a tag, so a compromised workflow can
at most fill the staging area. `check-workflows.yaml` runs zizmor over `.github/workflows` on every
pull request.

## Commits and PRs

- Conventional commit titles, scoped to the package: `feat(paykit): record usage in the same
  transaction that checks the allowance`.
- A PR body starts with plain prose, then snippets or bullets. `###` is the deepest heading,
  never `#`/`##`, and never a heading repeating the PR title.
- A snippet over a paragraph explaining it, and no "Test plan" section.
- Outstanding work: mark the PR draft and say in the chat that opened it what is missing.

## Further reading

- [What to build next](./docs/NEXT.md) — the queue, the traps, and the invariants a next slice
  must not break.
- [Billing surface](./docs/BILLING-SURFACE.md) — what the library, the provider and the deployment
  each own, and which gaps are still the library's.
- [ADRs](./docs/adr/) — read
  [0006](./docs/adr/0006-postpaid-usage-is-a-unit-price-in-the-catalog.md) before touching
  `unitPrice`, `moneyCap` or `UsageRecorded.charge`.
- [Alchemy AGENTS.md](https://github.com/alchemy-run/alchemy/blob/main/AGENTS.md) — engine
  concepts, the Reconciler doctrine, the Typed Error Doctrine and the binding conventions.
