import { InsecureDevGuards, type MoneyProvider } from "@potion.run/paykit";
import { Polar, type PolarClient, type PolarEnv } from "@potion.run/paykit-polar";
import type * as Layer from "effect/Layer";
import { Billing, billingCatalog } from "./catalog.ts";

/**
 * The runtime provider from the deploy's bindings. `Polar.value` reads the flat
 * keys `PolarBilling` wrote; the tier map comes from the `Billing` declaration,
 * so a price is not repeated here.
 *
 * `client` is only for a test. A deployment omits it and Polar builds the
 * distilled client from the token, always against the sandbox in this example.
 */
export const providerOf = (
  env: PolarEnv,
  client?: PolarClient,
): MoneyProvider<"merchant_of_record"> => Polar.value(Billing, env, client);

/**
 * The world the Worker and the test build around one provider. The tenant
 * bindings supply `Paykit.Subscribe` and `Paykit.Webhook`, which the money
 * routes call; this example never mounts the Api itself.
 *
 * The return type is the options type with `B` fixed to `"tenant"`, so the
 * world provides exactly the tenant bindings and a caller cannot ask this
 * process for the operator surface it never built.
 */
export const worldOptions = (provider: MoneyProvider) => ({
  catalog: billingCatalog,
  money: [provider],
  guards: InsecureDevGuards,
  bindings: "tenant" as const,
});

/** The deploy's declaration, with the runtime the Worker provides. */
export const taggedWorldOptions = () => ({
  catalog: billingCatalog,
  money: [Billing],
  guards: InsecureDevGuards,
  bindings: "tenant" as const,
});

/** The Polar runtime behind the `Billing` tag, built per world. */
export const polarLive = (env: PolarEnv, client?: PolarClient): Layer.Layer<typeof Billing> =>
  Billing.layerValue(() => providerOf(env, client));
