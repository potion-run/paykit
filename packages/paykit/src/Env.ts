import type { MigrateOutput } from "./Migrations/index.ts";

/**
 * The environment key a deploy binds the migration output under.
 *
 * `Deploy.BillingStack` records the Action's output into the host environment,
 * so a Worker's first request can never race the schema it needs. The key is
 * the deploy id plus `Migration`, sanitized the way Alchemy sanitizes every
 * runtime key (a non-alphanumeric becomes `_`), so `Billing` binds
 * `BillingMigration` and `billing-db` binds `billing_dbMigration`.
 *
 * ### Reading the migration a deploy applied
 * **Example:** A Worker env typed from the binding
 * ```typescript
 * import type { MigrationEnv } from "@potion.run/paykit";
 *
 * type Env = Cloudflare.InferEnv<typeof Worker> & MigrationEnv<"Billing">;
 *
 * const migration = (env: Env) => env.BillingMigration; // MigrateOutput
 * ```
 *
 * @primitive
 */
export const migrationEnvKey = (id: string): string =>
  `${id.replaceAll(/[^a-zA-Z0-9]/g, "_")}Migration`;

/**
 * A Worker's environment, extended with the migration output a deploy bound for
 * `Id`. The mapped key is the one {@link migrationEnvKey} returns for an
 * alphanumeric id; an id with a separator binds a sanitized key the type cannot
 * spell, so use `migrationEnvKey` for those.
 *
 * @primitive
 */
export type MigrationEnv<Id extends string> = Readonly<Record<`${Id}Migration`, MigrateOutput>>;
