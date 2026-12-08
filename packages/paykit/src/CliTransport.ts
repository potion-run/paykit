import * as Domain from "@alchemy.run/domain";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import type * as HttpClient from "effect/http/HttpClient";
import * as Layer from "effect/Layer";
import type { Protocol } from "effect/rpc/RpcClient";
import { BillingAdminApi } from "./BillingAdminApi.api.ts";

/** What `layerClientHttp` builds and the middleware client still names. */
type Erased = Domain.Api.ClientKey<"BillingAdminApi"> | Protocol | HttpClient.HttpClient;

/**
 * Run an effect over the admin Api at `url`, with the transport provided.
 *
 * Alchemy's `layerClientHttp` builds the Api's `Protocol` itself, but states it
 * as a requirement of the middleware client, so the effect it satisfies never
 * loses `Protocol` in the type. This is the one place that gap is erased; the
 * CLI and its test both go through it, so a change in Alchemy's typing lands
 * here.
 */
export const provideAdminTransport = <A, E, R>(
  url: string,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, Exclude<R, Erased>> => {
  const transport = BillingAdminApi.layerClientHttp(url).pipe(Layer.provide(FetchHttpClient.layer));

  // SAFETY: the layer provides the Api client and builds its own `Protocol`; the
  // only requirement it leaves is the platform the caller provides.
  // oxlint-disable-next-line effecttsgo/unsafe-effect-type-assertion -- Alchemy states the middleware's Protocol as a requirement
  return Effect.provide(effect, transport) as Effect.Effect<A, E, Exclude<R, Erased>>;
};
