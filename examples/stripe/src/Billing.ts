import { InsecureDevGuards, type MoneyProvider } from "@potion.run/paykit";
import { Stripe, type StripeClient, type StripeEnv } from "@potion.run/paykit-stripe";
import type * as Layer from "effect/Layer";
import { Billing, billingCatalog } from "./catalog.ts";

/**
 * The runtime provider from the deploy's bindings. `Stripe.value` reads the
 * flat keys `StripeBilling` wrote; the tier map comes from the `Billing`
 * declaration, so a price is not repeated here.
 *
 * `client` is only for a test. A deployment omits it and Stripe builds the
 * distilled client from the secret key.
 */
export const providerOf = (env: StripeEnv, client?: StripeClient): MoneyProvider<"processor"> =>
  Stripe.value(Billing, env, client);

/**
 * The world the Worker and the test build around one provider. The tenant
 * bindings supply `Paykit.Subscribe` and `Paykit.Webhook`, which the money
 * routes call; this example never mounts the Api itself.
 *
 * The return type fixes `B` to `"tenant"`, so the world provides exactly the
 * tenant bindings and a caller cannot ask this process for the operator
 * surface it never built.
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

/** The Stripe runtime behind the `Billing` tag, built per world. */
export const stripeLive = (env: StripeEnv, client?: StripeClient): Layer.Layer<typeof Billing> =>
  Stripe.live(Billing, env, client);
