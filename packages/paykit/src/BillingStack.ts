import * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { BillingStack as BillingStackResource } from "./BillingStack.resource.ts";
import type { BillingStore } from "./BillingStack.resource.ts";
import type { BillingStackShape } from "./BillingStack.resource.ts";
import type { Catalog, CatalogInput } from "./Catalog.ts";
import { Database } from "./Database/Database.ts";
import { registerDatabaseMigration } from "./Database/Migrate.ts";
import type { ProviderLike } from "./Payments.ts";
import { MemoryStore, type ProviderDescriptor, type Store, validateBilling } from "./Stack.ts";

/**
 * What a deploy declares: the catalog, the providers that sell it, and the
 * store its event log lives in. It is the same shape every surface takes, so a
 * deployment can export one `billing` object and pass it to `BillingStack`,
 * `world` and `PaykitAtom.make`.
 */
export interface BillingStackProps<R = never> {
  /** Plain catalog data; provider ids belong in provider config, never here. */
  readonly catalog: CatalogInput;
  /**
   * The money plane, in preference order. The first is what a new account
   * starts on; an account that already holds a vendor reference stays on the
   * provider that reference names. Every name must be distinct.
   */
  readonly money?: ReadonlyArray<ProviderLike>;
  /**
   * The database the deploy migrates. The same layer is what `world` takes as
   * `database`, so a deployment declares its ledger once. Absent, a
   * `Paykit.Database` layer in context is used, as before.
   *
   * The layer has no requirements of its own; a target that needs one (a
   * Drizzle pool built from an Effect) is provided around the call instead.
   */
  readonly database?: Layer.Layer<Database, never, R>;
  /**
   * The store kind the deploy records for drift. A host whose ledger lives in a
   * platform — D1, Durable Objects — records that kind, so a later deploy can
   * see a store change; the runtime still provides the matching layer or
   * platform.
   */
  readonly store?: Store;
  /**
   * Whether this declaration migrates its database. The default is to migrate
   * when a `Paykit.Database` layer is provided around the call — the same
   * opt-out `BetterAuth({ migrate: false })` has. `true` on a target without
   * migration support fails the call with a message naming the target.
   */
  readonly migrate?: boolean;
  /**
   * The Postgres schema migrations use. Defaults to the database layer's, then
   * `billing`. MySQL and SQLite have no separate schema.
   */
  readonly schema?: string;
}

/**
 * What the deploy call returns: the recorded resource, the catalog it
 * validated, the tier ids a console can list, and the serializable provider
 * descriptors that went into state.
 */
export interface BillingDeployment {
  /** The Alchemy resource, for a caller that needs its attributes. */
  readonly resource: BillingStackShape;
  /** The catalog the deploy validated. */
  readonly catalog: Catalog;
  /** Every tier id the catalog sells. */
  readonly tiers: ReadonlyArray<string>;
  /** The providers as state holds them. */
  readonly money: ReadonlyArray<ProviderDescriptor>;
  /** The store the deployment declared. */
  readonly store: Store;
}

/**
 * The store kind a stack records. The connection URL is a runtime binding, so
 * it never reaches state; the tag and the schema are what a later deploy diffs.
 */
const storeKindOf = (store: Store): BillingStore => {
  switch (store._tag) {
    case "MemoryStore":
      return { _tag: "MemoryStore" };
    case "PostgresStore":
      return { _tag: "PostgresStore", schema: store.schema };
    case "SqliteStore":
      return { _tag: "SqliteStore", schema: store.schema };
    case "MySQLStore":
      return { _tag: "MySQLStore" };
    case "D1Store":
      return { _tag: "D1Store" };
    case "DurableObjectStore":
      return { _tag: "DurableObjectStore" };
  }
};

/**
 * The deploy-time billing stack, in one call.
 *
 * It validates the catalog, refuses a provider price that disagrees with it,
 * refuses two providers that share a name, and refuses a priced tier nothing
 * can sell. Then it records the result in `Paykit.BillingStack` state.
 *
 * The resource defaults to `retain`: destroying it drops the recorded state
 * without calling the provider's (no-op) delete. The event log lives in the
 * store, not in this resource, so teardown never cancels a subscription,
 * refunds a charge or deletes a customer.
 *
 * The props take provider declarations because that is what a deployment has.
 * A `Provider` tag carries the descriptor the deploy validates; a runtime
 * `MoneyProvider` value is the lower-level form. The resource records
 * `ProviderDescriptor`s because state is JSON: a provider's `Layer` is runtime
 * config, and the descriptor is what a later deploy can diff. That mapping
 * happens here, once, so `providerDescriptor` never appears in user code.
 *
 * The error channel is the same tagged union `validateStack` returns, so
 * `Effect.orDie` at the stack boundary is a choice rather than a workaround.
 *
 * ### Deploying a catalog
 * **Example:** A free tier, a priced tier, and the manual provider
 * ```typescript
 * const billing = yield* Paykit.BillingStack("Billing", {
 *   catalog: { features: [messages], tiers: [free, pro] },
 *   money: [Paykit.ManualProvider],
 *   store: Paykit.MemoryStore(),
 * });
 *
 * // billing.catalog — the validated catalog
 * // billing.tiers   — ["free", "pro"]
 * ```
 *
 * @primitive
 * @product Billing
 */
export const BillingStack = Effect.fn("Paykit.BillingStack")(function* <R = never>(
  id: string,
  props: BillingStackProps<R>,
) {
  // One validating Effect for the catalog and the money plane: the same one
  // `validateStack` and `world` run, so a deploy cannot accept a declaration a
  // runtime refuses.
  const billing = yield* validateBilling(props);
  const store = props.store ?? MemoryStore();

  const resource = yield* BillingStackResource(id, {
    catalog: billing.catalog,
    providers: billing.descriptors,
    store: storeKindOf(store),
  });

  // A database layer — declared here or in context — is what turns the
  // declaration into a migration. Absent, a test or a memory host, the call
  // records the catalog and does no database work.
  const database =
    props.database === undefined
      ? yield* Effect.serviceOption(Database)
      : Option.some(yield* Effect.provide(props.database)(Database));

  if (Option.isSome(database)) {
    const effect: unknown = registerDatabaseMigration(database.value, id, {
      ...(props.migrate === undefined ? {} : { migrate: props.migrate }),
      ...(props.schema === undefined ? {} : { schema: props.schema }),
    });

    // SAFETY: the only caller-owned requirement is the database; `Stack` and
    // `RuntimeContext` are ambient at stack evaluation and the body returns
    // before touching them anywhere else.
    yield* effect as Effect.Effect<void, never>;
  }

  return {
    resource,
    catalog: billing.catalog,
    tiers: billing.catalog.tiers.map((tier) => tier.id),
    money: billing.descriptors,
    store,
  };
});
