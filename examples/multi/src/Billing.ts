import {
  InsecureDevGuards,
  Manual,
  type MoneyProvider,
  type PaykitWorldOptions,
} from "@potion.run/paykit";
import { Polar, type PolarClient } from "@potion.run/paykit-polar";
import * as Redacted from "effect/Redacted";
import { billingCatalog, messagePrice, proPrice } from "./catalog.ts";

/**
 * The values the deploy writes into the Worker's environment. The token and
 * the webhook secret are secrets; the secret is minted by the endpoint
 * `PolarBilling` created in `alchemy.run.ts`.
 */
export interface MultiEnv {
  readonly POLAR_API_KEY: string;
  readonly POLAR_WEBHOOK_SECRET: string;
  readonly POLAR_PRODUCT_PRO: string;
  readonly POLAR_MESSAGES_METER: string;
}

/**
 * Polar, the merchant of record, exactly as the Polar example builds it.
 *
 * `client` is only for a test. A deployment omits it and Polar builds the
 * distilled client from the token, against the sandbox in this example.
 */
export const polarOf = (env: MultiEnv, client?: PolarClient): MoneyProvider<"merchant_of_record"> =>
  Polar({
    accessToken: env.POLAR_API_KEY,
    server: "sandbox",
    origin: "https://app.example.com",
    tiers: {
      pro: {
        price: proPrice,
        productId: env.POLAR_PRODUCT_PRO,
        usage: { messages: messagePrice },
      },
    },
    meters: { messages: env.POLAR_MESSAGES_METER },
    webhookSecret: Redacted.make(env.POLAR_WEBHOOK_SECRET),
    ...(client === undefined ? {} : { client }),
  });

/**
 * The two providers one deployment runs, in preference order: `Manual` is the
 * fallback for an account that holds no vendor reference, Polar the merchant of
 * record for one that bought through it.
 *
 * The order is the whole routing rule: a new account starts on the first
 * provider, and an account that already holds a `refs` entry stays on the
 * provider that entry names — so a customer sold through Polar is never
 * upgraded through Manual, and an invoiced customer never gets a checkout.
 */
export const providersOf = (env: MultiEnv, client?: PolarClient): ReadonlyArray<MoneyProvider> => [
  Manual(),
  polarOf(env, client),
];

/**
 * The world the Worker and the test build around both providers. The tenant
 * bindings supply `Paykit.Subscribe` and `Paykit.Webhook`, which the money
 * routes call; this example never mounts the Api itself.
 *
 * The return type fixes `B` to `"tenant"`, so the world provides exactly the
 * tenant bindings and a caller cannot ask this process for the operator
 * surface it never built.
 */
export const worldOptions = (
  providers: ReadonlyArray<MoneyProvider>,
): PaykitWorldOptions<never, never, "tenant"> => ({
  catalog: billingCatalog,
  providers,
  guards: InsecureDevGuards,
  bindings: "tenant",
});
