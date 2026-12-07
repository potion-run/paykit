import * as Domain from "@alchemy.run/domain";
import type { RuntimeContext } from "alchemy/RuntimeContext";
import * as Clock from "effect/Clock";
import * as SecureRandom from "effect/crypto/SecureRandom";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Scope from "effect/Scope";
import type { Admin, Session } from "./Auth/Guards.ts";
import { BillingAdminInProcess } from "./Billing/BillingAdminInProcess.layer.ts";
import { BillingInProcess } from "./Billing/BillingInProcess.layer.ts";
import type { BillingReadStore } from "./BillingReadStore.ts";
import { MemoryBillingReadStore } from "./BillingReadStore.ts";
import type { Catalog, CatalogInput } from "./Catalog.ts";
import { CatalogGuardLive } from "./CatalogGuard.ts";
import { catalogLayer } from "./CatalogService.ts";
import { Database, type DatabaseService } from "./Database/Database.ts";
import { PaykitHandlers, PaykitModel } from "./Paykit.model.ts";
import {
  type AnyProvider,
  type MoneyProvider,
  type ProviderLike,
  PaymentsRouter,
  isProvider,
  providerSet,
} from "./Payments.ts";
import type { BillingValidationError } from "./Stack.ts";
import { validateBilling } from "./Stack.ts";
import { SqlBillingReadStore } from "./Store/SqlBillingReadStore.ts";
import { SqlEventLog } from "./Store/SqlEventLog.ts";
import { SqlPlatform } from "./Store/SqlPlatform.ts";
import { autoTopUp } from "./Subscription/AutoTopUp.policy.ts";

/** The binding surfaces a world can serve. */
export type PaykitBindings = "tenant" | "admin" | "both" | "none";

/** The services a binding surface adds to the world. */
type BindingServices<B extends PaykitBindings> =
  | (B extends "tenant" | "both" ? Layer.Success<typeof BillingInProcess> : never)
  | (B extends "admin" | "both" ? Layer.Success<typeof BillingAdminInProcess> : never);

/** The tags a tuple of declarations requires; a runtime value requires nothing. */
type ProviderTags<P extends ReadonlyArray<ProviderLike>> = {
  [K in keyof P]: P[K] extends AnyProvider ? P[K] : never;
}[number];

/**
 * What a paykit deployment needs, in the order it is declared.
 *
 * Only `catalog` is required. Every other field is a seam the deployment
 * chooses: the database the model runs on, the platform and read store it uses
 * when no database supplies them, the guards that authenticate a caller, the
 * providers that move money, and which binding surface the process serves.
 */
export interface PaykitWorldOptions<
  R = never,
  P = never,
  B extends PaykitBindings = PaykitBindings,
  D = never,
  Pv extends ReadonlyArray<ProviderLike> = ReadonlyArray<ProviderLike>,
> {
  /** The catalog the deploy declared; the world validates it. */
  readonly catalog: CatalogInput;
  /**
   * The database the model runs on. When given, the world builds the SQL event
   * log, platform and read store from it, so a SQL host supplies one layer and
   * nothing else. An explicit `platform` or `readStore` still wins.
   *
   * The `Database` service's `runtime` is acquired when the world is built, so
   * the host provides the `RuntimeContext`, `Scope` and binding layers that
   * target needs. A Worker has them for the request; a test provides
   * `Database/Sqlite` and runs the world on its scope.
   */
  readonly database?: Layer.Layer<Database, never, D>;
  /**
   * The platform the model runs on. Defaults to the platform a `database`
   * target builds, then `Domain.InMemory`, which is what a test and
   * `alchemy dev` use; a Worker that does not use SQL provides
   * `DomainCloudflare.layerDurableObjects()`.
   */
  readonly platform?: Layer.Layer<Domain.Platform, never, R>;
  /**
   * The read store the model's projections write and `List` reads. Defaults to
   * the store a `database` target builds, then `MemoryBillingReadStore`.
   */
  readonly readStore?: Layer.Layer<BillingReadStore, never, R>;
  /**
   * The auth guards, `Session` and `Admin`. Omitted when the host provides them
   * beside the world — a Worker that resolves its own session. There is no
   * development default: a deployment must choose, so the header guard cannot
   * reach production by accident.
   */
  readonly guards?: Layer.Layer<Session | Admin, never, R>;
  /**
   * The money providers, in preference order. A `Provider` tag is a
   * declaration the world requires from its context; a `MoneyProvider` value is
   * the lower-level runtime form a test can hand over directly. None means a
   * local-only world.
   *
   * Keep the array literal (or `as const`): the world reads the tuple to require
   * the specific tags, not the base `Provider` class.
   */
  readonly money?: Pv;
  /**
   * A pre-built money layer, `Payments` or `PaymentsProvider`, for a test fake
   * that is not a `MoneyProvider`. Merged beside the router, not instead of it.
   * Its services are part of the world's output, so a caller keeps them typed.
   */
  readonly payments?: Layer.Layer<P, never, R>;
  /**
   * Which bindings the world provides. Defaults to `"tenant"`; a process that
   * serves the operator surface as well asks for `"both"`.
   */
  readonly bindings?: B;
  /**
   * Install the auto top-up policy. A tier's `topUp` line states when to refill
   * and which pack to buy, but the pack is a catalog id and a deployment has to
   * say which one its policy resolves when the tier names none. Omitted, a
   * crossing records nothing: a tier that states a line still never refills.
   *
   * The tier's own `pack` and `cooldown` win over these; this is the fallback a
   * line without them uses, and the budget for every line that states neither.
   */
  readonly autoTopUp?: {
    /** The `kind: "one_off"` pack a tier buys when its line names none. */
    readonly pack: string;
    /** The shortest time between two policy-opened purchases, for every tier. */
    readonly cooldown?: Duration.Duration;
  };
}

/** Resolve each declaration from context; a runtime value is already one. */
const resolveProviders = <Pv extends ReadonlyArray<ProviderLike>>(
  providers: Pv,
): Effect.Effect<ReadonlyArray<MoneyProvider>, never, ProviderTags<Pv>> =>
  // SAFETY: a tag's `Effect.service` requires the tag itself; the fold over the
  // tuple is exactly the union `ProviderTags` names, restored below.
  Effect.forEach(providers, (provider): Effect.Effect<MoneyProvider, never, never> =>
    isProvider(provider)
      ? Effect.flatMap(Effect.serviceOption(provider), (held) =>
          Option.isSome(held)
            ? Effect.succeed(held.value)
            : Effect.die(new Error(`Paykit.world: no layer provides ${provider.providerName}`)),
        )
      : // SAFETY: the false branch of `isProvider` is the runtime value.
        Effect.succeed(provider as MoneyProvider),
  ) as Effect.Effect<ReadonlyArray<MoneyProvider>, never, ProviderTags<Pv>>;

/** The stores a `database` target supplies, built once for one world. */
interface SqlHost {
  readonly platform: Layer.Layer<Domain.Platform>;
  readonly reads: Layer.Layer<BillingReadStore>;
}

/**
 * The SQL stores one database target implies: the event log, the platform that
 * hosts the model on it, and the read store that reads the same schema. The
 * connection is acquired on the world's scope, so it lives as long as the
 * world does.
 */
const sqlHost = (
  database: DatabaseService,
): Effect.Effect<SqlHost, never, RuntimeContext | Scope.Scope> =>
  Effect.gen(function* () {
    const clock = yield* Clock.Clock;
    const executor = yield* database.runtime;
    const now = () => clock.currentTimeMillisUnsafe();

    const log = SqlEventLog(executor, {
      now,
      ...(database.schema === undefined ? {} : { schema: database.schema }),
    });

    const hosted = SqlPlatform(executor, log, {
      now,
      pollMillis: 50,
      ...(database.schema === undefined ? {} : { schema: database.schema }),
    });

    return {
      platform: Layer.succeed(Domain.Platform, hosted.platform),
      reads: SqlBillingReadStore(log),
    };
  });

/** Everything a world accepts except the database: the stores are already built. */
type CoreWorldOptions<
  R = never,
  P = never,
  B extends PaykitBindings = PaykitBindings,
  Pv extends ReadonlyArray<ProviderLike> = ReadonlyArray<ProviderLike>,
> = Omit<PaykitWorldOptions<R, P, B, never, Pv>, "database">;

const buildWorld = <
  R = never,
  P = never,
  B extends PaykitBindings = "tenant",
  Pv extends ReadonlyArray<ProviderLike> = ReadonlyArray<ProviderLike>,
>(
  parsed: Catalog,
  options: CoreWorldOptions<R, P, B, Pv>,
  host: SqlHost | null = null,
) =>
  // Scoped because the provider set builds each provider's `Payments` layer
  // once, here: its finalizers belong to the world, not to a single command.
  Layer.unwrap(
    Effect.gen(function* () {
      const catalog = catalogLayer(parsed);
      const reads = options.readStore ?? host?.reads ?? MemoryBillingReadStore;
      const platform = options.platform ?? host?.platform ?? Domain.InMemory;
      const declared = options.money;

      const providers = declared === undefined ? [] : yield* resolveProviders(declared);

      const set = yield* providerSet(providers);
      const router = Layer.succeed(PaymentsRouter, set);
      const guards = options.guards === undefined ? [] : [options.guards];
      const payments = options.payments === undefined ? [] : [options.payments];

      const middleware = Layer.mergeAll(
        CatalogGuardLive.pipe(Layer.provideMerge(catalog)),
        router,
        ...guards,
        ...payments,
      );

      // A tier's top-up line is catalog data, but the policy that acts on it is
      // a deployment's choice: without this layer a crossing records nothing and
      // the line is inert. The pack is resolved once, here, so a crossing never
      // reads the catalog.
      const refill =
        options.autoTopUp === undefined
          ? undefined
          : autoTopUp({
              catalog: parsed,
              pack: options.autoTopUp.pack,
              ...(options.autoTopUp.cooldown === undefined
                ? {}
                : { cooldown: options.autoTopUp.cooldown }),
            }).pipe(Layer.orDie);

      // The close-time usage policy resolves the account's provider from this
      // router; without it a postpaid close is local-only.
      const handlers = PaykitHandlers.pipe(Layer.provide(reads), Layer.provideMerge(router));

      const model = PaykitModel.layer(
        refill === undefined ? handlers : handlers.pipe(Layer.provide(refill)),
      ).pipe(
        Layer.provideMerge(reads),
        Layer.provide(platform),
        Layer.provideMerge(middleware),
        Layer.provideMerge(catalog),
        // The kernel draws ids and backfill cursors from SecureRandom; every
        // host that runs a world has Web Crypto, so the world provides it.
        Layer.provideMerge(SecureRandom.layerWebCrypto),
      );

      const bindings = options.bindings ?? "tenant";

      const tenant =
        bindings === "tenant" || bindings === "both"
          ? [
              BillingInProcess.pipe(
                Layer.provide(model),
                Layer.provide(router),
                Layer.provide(catalog),
              ),
            ]
          : [];

      const admin =
        bindings === "admin" || bindings === "both"
          ? [
              BillingAdminInProcess.pipe(
                Layer.provide(model),
                // The refund resolves the account's provider when the layer is
                // built, exactly as `BillingInProcess` does for its money verbs.
                Layer.provide(router),
                Layer.provide(catalog),
              ),
            ]
          : [];

      const only = providers.length === 1 ? providers[0] : undefined;

      // The single provider's services, built once above. A route beside the
      // world reads the same context a command resolves, so there is no second
      // build and no second client.
      const solePayments =
        only === undefined
          ? []
          : [
              // SAFETY: `providerSet` built a context for every provider it
              // registered, and `only` is one of them.
              Layer.succeedContext(set.contexts.get(only.name)!),
            ];

      // The common half — the model, the catalog, the router and the host's
      // services — is what every surface sees. The cast is the one place the
      // runtime `bindings` choice narrows the type: a `"tenant"` world does not
      // build the operator layer, so the union the merge would infer is wider
      // than what exists.
      const base = Layer.mergeAll(model, catalog, router, ...guards, ...payments, ...solePayments);

      // SAFETY: the merge provides exactly the services the layer union names.
      return Layer.mergeAll(base, ...tenant, ...admin) as Layer.Layer<
        Layer.Success<typeof base> | BindingServices<B>,
        never,
        R | ProviderTags<Pv>
      >;
    }),
  );

type BuiltWorld<
  R,
  P,
  B extends PaykitBindings,
  Pv extends ReadonlyArray<ProviderLike>,
> = ReturnType<typeof buildWorld<R, P, B, Pv>>;

type ValidatedWorld<
  R,
  P,
  B extends PaykitBindings,
  Pv extends ReadonlyArray<ProviderLike>,
> = Layer.Layer<
  Layer.Success<BuiltWorld<R, P, B, Pv>>,
  BillingValidationError,
  Layer.Services<BuiltWorld<R, P, B, Pv>>
>;

/**
 * One deployment graph, built from the parts a host chooses.
 *
 * The model is the centre: the catalog guard, the read store, the platform and
 * the provider router are provided to it, and the tenant and operator bindings
 * are provided from it. A caller that provides this layer can send exactly the
 * commands the chosen bindings serve, and a test, an example and a Worker differ
 * only in the options — the graph is the same one.
 *
 * The catalog and every declared provider mapping are validated here, in the
 * layer's error channel: a catalog that does not decode, a provider price that
 * disagrees with it, two providers that share a name, or — when the world
 * declares providers — a priced tier none of them can sell refuses the build. A
 * local-only world with no providers and a pre-built `payments` fake are the two
 * exemptions: neither is a deployment, so there is nothing to prove sellable. A
 * deploy validates the same declaration with `Deploy.BillingStack`; a runtime
 * that cannot decode it is a defect the host handles once, at its boundary,
 * instead of an `Effect.runSync` that throws at module load.
 *
 * The store is provided both to the handlers and outward, because `List` reads
 * the projection directly rather than through a view. A single provider's built
 * services are merged too — the same context a command resolves, not a second
 * build — so a route beside the world can call `Payments`; with two providers
 * the router is the only answer, because merging both would shadow one by merge
 * order.
 *
 * A tier's `topUp` line is catalog data, but the policy that acts on it is the
 * deployment's: `autoTopUp` installs it and names the pack a line without one
 * buys. Omitted, a crossing records nothing and the line is inert.
 *
 * A `database` supplies the event log, the platform and the read store in one
 * layer, the way `@alchemy.run/ai`'s host layer supplies the place sessions
 * run. A memory host keeps the in-process defaults; a SQL host passes
 * `D1(Db)`, `Postgres(...)` or `Sqlite(...)` and nothing else changes.
 *
 * ### A Worker's world
 * **Example:** The model, the catalog, the guards and both binding surfaces
 * ```typescript
 * const World = Paykit.world({
 *   catalog: billingCatalog,
 *   platform: DomainCloudflare.layerDurableObjects(),
 *   guards: CookieGuards,
 *   money: [Provider],
 *   bindings: "both",
 * });
 * ```
 *
 * **Example:** The same world on the deployment's database
 * ```typescript
 * const World = Paykit.world({
 *   catalog: billingCatalog,
 *   database: D1(BillingDatabase),
 *   guards: CookieGuards,
 *   money: [Provider],
 * });
 * ```
 *
 * @primitive
 */
export function world<
  R = never,
  P = never,
  B extends PaykitBindings = "tenant",
  const Pv extends ReadonlyArray<ProviderLike> = readonly [],
>(
  options: PaykitWorldOptions<R, P, B, never, Pv> & { readonly database?: undefined },
): ValidatedWorld<R, P, B, Pv>;
export function world<
  R = never,
  P = never,
  B extends PaykitBindings = "tenant",
  D = never,
  const Pv extends ReadonlyArray<ProviderLike> = readonly [],
>(
  options: PaykitWorldOptions<R, P, B, D, Pv> & {
    readonly database: Layer.Layer<Database, never, D>;
  },
): Layer.Layer<
  Layer.Success<BuiltWorld<R, P, B, Pv>>,
  BillingValidationError,
  Layer.Services<BuiltWorld<R, P, B, Pv>> | D | RuntimeContext | Scope.Scope
>;
/**
 * Options the deployment already typed. A value whose `database` is optional
 * may still carry one, so this overload is the no-database type; the literal
 * forms above are the ones that add what a database needs.
 */
export function world<
  R = never,
  P = never,
  B extends PaykitBindings = "tenant",
  Pv extends ReadonlyArray<ProviderLike> = ReadonlyArray<ProviderLike>,
>(options: PaykitWorldOptions<R, P, B, never, Pv>): ValidatedWorld<R, P, B, Pv>;
export function world<
  R = never,
  P = never,
  B extends PaykitBindings = "tenant",
  D = never,
  Pv extends ReadonlyArray<ProviderLike> = ReadonlyArray<ProviderLike>,
>(
  options: PaykitWorldOptions<R, P, B, D, Pv>,
): Layer.Layer<
  Layer.Success<BuiltWorld<R, P, B, Pv>>,
  BillingValidationError,
  Layer.Services<BuiltWorld<R, P, B, Pv>> | D | RuntimeContext | Scope.Scope
> {
  const validated = validateBilling(options, {
    // A local-only world declares no provider, and a pre-built money layer
    // is a fake whose capabilities are not declared: neither can prove a
    // priced tier is sellable, and neither is a deployment.
    requirePurchasePath: options.payments === undefined && (options.money?.length ?? 0) > 0,
  });

  if (options.database === undefined) {
    // SAFETY: no database, so nothing acquires a runtime context or a scope;
    // the cast only drops those two from the implementation signature.
    return Layer.unwrap(
      Effect.map(validated, (billing) => buildWorld(billing.catalog, options)),
    ) as ValidatedWorld<R, P, B, Pv>;
  }

  const database = options.database;

  return Layer.unwrap(
    Effect.gen(function* () {
      const billing = yield* validated;
      const service = yield* Database;
      // SAFETY: `DatabaseService.runtime` acquires on the host's execution
      // scope. A host that supplies a database supplies the `RuntimeContext`
      // and `Scope` its target needs when it provides this world.
      // oxlint-disable-next-line effecttsgo/unsafe-effect-type-assertion -- the world's overload restores RuntimeContext | Scope for a database host
      const host = yield* sqlHost(service) as Effect.Effect<SqlHost, never, never>;

      return buildWorld(billing.catalog, options, host);
    }),
  ).pipe(Layer.provide(database));
}
