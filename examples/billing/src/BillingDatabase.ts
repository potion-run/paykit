import * as Cloudflare from "@alchemy.run/cloudflare";
import { D1 } from "@potion.run/paykit/Database/D1";

/**
 * The billing database. The schema is no longer a directory of `.sql` files:
 * the deploy applies `Paykit.migrationFiles()` through the D1 HTTP API and then
 * converges it, so the DDL a test runs and the DDL a deploy runs are the same
 * rendering of `BILLING_SCHEMA`.
 *
 * Do not give this resource a `migrations` prop as well — that would be a second
 * migrator for one schema.
 */
export const BillingDatabase = Cloudflare.D1.Database("BillingDatabase");

/**
 * The database port, declared once on `billing`: `BillingStack` migrates
 * through it and `Paykit.world` hosts on it. The binding is per execution, so
 * the same layer serves both without either side reading a URL.
 */
export const BillingDatabaseLive = D1(BillingDatabase);
