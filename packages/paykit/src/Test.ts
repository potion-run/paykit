import type * as Domain from "@alchemy.run/domain";
import * as Layer from "effect/Layer";
import { InsecureDevGuards } from "./Auth/FromHeaders.ts";
import type { Admin, Session } from "./Auth/Guards.ts";
import type { BillingReadStore } from "./BillingReadStore.ts";
import type { CatalogInput } from "./Catalog.ts";
import type { ProviderLike } from "./Payments.ts";
import { world } from "./World.ts";

/** What a test world takes: the same declaration a deploy records, minus the database. */
export interface TestWorldOptions<Pv extends ReadonlyArray<ProviderLike> = readonly []> {
  /** The catalog under test; the world validates it, so a bad catalog fails the test's layer. */
  readonly catalog: CatalogInput;
  /**
   * The runtime providers, in preference order — `Paykit.Memory()`,
   * `Paykit.Manual()`, or a fake a test built. A `Provider` tag would need its
   * layer provided beside it; a test hands over the value instead.
   */
  readonly money?: Pv;
  /** The platform the model runs on. Defaults to `Domain.InMemory`. */
  readonly platform?: Layer.Layer<Domain.Platform>;
  /** The read store. Defaults to `MemoryBillingReadStore`. */
  readonly readStore?: Layer.Layer<BillingReadStore>;
  /**
   * The guards. Defaults to `InsecureDevGuards`, which reads the account from a
   * header — a development guard that must never reach a deployment, which is
   * exactly why the test world can choose it and a deployment cannot.
   */
  readonly guards?: Layer.Layer<Session | Admin>;
}

/**
 * The world a test runs: `Paykit.world` with the two choices a test should not
 * have to make — the development guards and both binding surfaces — and no
 * database, so every test starts with a fresh `Domain.InMemory` model and a
 * `MemoryBillingReadStore`.
 *
 * Everything else is `Paykit.world`: the same catalog validation, the same
 * bindings, the same provider router. A test that needs SQL provides
 * `Database/Sqlite` to `Paykit.world` directly.
 *
 * ### The smallest test
 * **Example:** A free plan, a subscription, and one check
 * ```typescript
 * import { Paykit, Subscription, Test } from "@potion.run/paykit";
 *
 * const World = Test.world({
 *   catalog: { features: [messages], tiers: [free] },
 *   money: [Paykit.Memory()],
 * });
 *
 * const account = Subscription.ref("acct_1");
 *
 * it.live("answers a check after a subscription", () =>
 *   Effect.gen(function* () {
 *     const subscribe = yield* Paykit.Subscribe(account.id);
 *     yield* subscribe({ tier: free.id });
 *
 *     const check = yield* Paykit.Check(account.id);
 *     expect((yield* check({ featureId: messages.id })).allowed).toBe(true);
 *   }).pipe(Effect.provide(World)),
 * );
 * ```
 *
 * @primitive
 */
export const Test = {
  world: <const Pv extends ReadonlyArray<ProviderLike> = readonly []>(
    options: TestWorldOptions<Pv>,
  ) =>
    world({
      ...options,
      guards: options.guards ?? InsecureDevGuards,
      bindings: "both",
    }),
} as const;
