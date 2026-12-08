// The deploy-time half of the package: the resource that records a catalog, the
// provider group that resource needs, and the migration Action. It is a separate
// entry because a Worker must never bundle it — `alchemy/Resource` reaches
// `node:fs` and `node:crypto` through Alchemy's state layer, which no Worker
// runtime has. Importing `@potion.run/paykit` stays runtime-only for that reason.

import { BillingStack } from "./BillingStack.ts";
import { registerMigrations } from "./Database/Migrate.ts";
import { providers } from "./Providers.ts";

export { BillingStack } from "./BillingStack.ts";

export type { BillingDeployment, BillingStackProps } from "./BillingStack.ts";

export { providers } from "./Providers.ts";

export {
  BILLING_STACK_VERSION,
  BillingStack as BillingStackResource,
  BillingStackAttrs,
  BillingStackProvider,
  BillingStackRecord,
  BillingStackVersionTooNew,
  diffBillingStack,
  BillingStore,
  readBillingStack,
  reconcileBillingStack,
} from "./BillingStack.resource.ts";

// The resource's shape, so a stack's inferred output is nameable from here. A
// deploy that declares `Deploy.providers()` carries it in the stack's
// requirements, and a declaration file cannot name it from `src/`.
export type { BillingStackShape } from "./BillingStack.resource.ts";

export {
  registerMigrations,
  type MigrateOutput,
  type RegisterMigrationsOptions,
} from "./Database/Migrate.ts";

export { migrationEnvKey, type MigrationEnv } from "./Env.ts";

/**
 * The deploy-time verbs as one namespace, so a stack reads `Deploy.BillingStack`
 * the way a Worker reads `Paykit.Check`.
 *
 * Nothing here is importable from `@potion.run/paykit` on purpose: the resource
 * and its provider group pull Alchemy's deploy half, which reaches Node's
 * filesystem and crypto modules. A Worker imports the runtime entry, a stack
 * imports this one, and the two trees never meet in one bundle.
 *
 * ### A stack that records a catalog
 * **Example:** The provider group beside Cloudflare's, then the declaration
 * ```typescript
 * import { Deploy } from "@potion.run/paykit/Deploy";
 *
 * export default Alchemy.Stack(
 *   "MyApp",
 *   { providers: Layer.mergeAll(Cloudflare.providers(), Deploy.providers()) },
 *   Effect.gen(function* () {
 *     const billing = yield* Deploy.BillingStack("Billing", {
 *       catalog: { features: [messages], tiers: [free, pro] },
 *       money: [Paykit.ManualProvider],
 *       store: Paykit.MemoryStore(),
 *     });
 *
 *     return { tiers: billing.tiers };
 *   }),
 * );
 * ```
 *
 * @primitive
 * @product Billing
 */
export const Deploy = {
  BillingStack,
  providers,
  registerMigrations,
} as const;
