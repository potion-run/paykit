import { InsecureDevGuards, Paykit } from "@potion.run/paykit";
import * as Layer from "effect/Layer";
import { billing, ProviderLive } from "./billing.config.ts";

/**
 * The world the Worker and the test both serve: the model, the catalog, the
 * provider router and the tenant bindings, on `Domain.InMemory` and
 * `MemoryStore`.
 *
 * The only thing a real deployment changes is the database — `examples/billing`
 * adds `database: BillingDatabaseLive` and the same graph runs on D1. The
 * guards are the development header guards; a production deployment provides
 * its own session.
 */
export const MemoryLive = Paykit.world({
  ...billing,
  guards: InsecureDevGuards,
}).pipe(Layer.provide(ProviderLive));
