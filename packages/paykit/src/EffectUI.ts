import type * as Domain from "@alchemy.run/domain";
import * as EffectUI from "@alchemy.run/domain/EffectUI";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import type * as HttpClient from "effect/http/HttpClient";
import * as Layer from "effect/Layer";
import { BillingAdminApi } from "./BillingAdminApi.api.ts";
import { BillingApi } from "./BillingApi.api.ts";

/** The operator Api as `effect/ui` commands, queries and View streams. */
export type BillingAdminUi = Omit<
  EffectUI.ClientOf<typeof BillingAdminApi, EffectUI.MakeOptions<typeof BillingAdminApi>>,
  "layer"
> & {
  /** Every command and query implementation, with its transport provided. */
  readonly layer: Layer.Layer<
    Layer.Success<
      EffectUI.ClientOf<
        typeof BillingAdminApi,
        EffectUI.MakeOptions<typeof BillingAdminApi>
      >["layer"]
    >
  >;
};

/** The tenant Api as `effect/ui` commands, queries and View streams. */
export type BillingUi = Omit<
  EffectUI.ClientOf<typeof BillingApi, EffectUI.MakeOptions<typeof BillingApi>>,
  "layer"
> & {
  /** Every command and query implementation, with its transport provided. */
  readonly layer: Layer.Layer<
    Layer.Success<
      EffectUI.ClientOf<typeof BillingApi, EffectUI.MakeOptions<typeof BillingApi>>["layer"]
    >
  >;
};

/** A UI client over an HTTP Api: a console or a page that talks to the Worker. */
export interface BillingUiUrlOptions extends EffectUI.MakeOptions<typeof BillingApi> {
  /** The base URL of the served `BillingApi`. */
  readonly url: string;
  /** The HTTP client to use. Defaults to `FetchHttpClient.layer`. */
  readonly httpClient?: Layer.Layer<HttpClient.HttpClient>;
}

/** A UI client over a layer you built: a server render, or a test with the in-process client. */
export interface BillingUiLayerOptions extends EffectUI.MakeOptions<typeof BillingApi> {
  /** The transport's layer, whose success is the Api's client. */
  readonly layer: Layer.Layer<Domain.Api.ClientKey<"BillingApi">, never, never>;
}

/** A UI client over the admin Api. */
export interface BillingAdminUiUrlOptions extends EffectUI.MakeOptions<typeof BillingAdminApi> {
  /** The base URL of the served `BillingAdminApi`. */
  readonly url: string;
  /** The HTTP client to use. Defaults to `FetchHttpClient.layer`. */
  readonly httpClient?: Layer.Layer<HttpClient.HttpClient>;
}

/** A UI client over the admin Api and a layer you built. */
export interface BillingAdminUiLayerOptions extends EffectUI.MakeOptions<typeof BillingAdminApi> {
  /** The transport's layer, whose success is the admin Api's client. */
  readonly layer: Layer.Layer<Domain.Api.ClientKey<"BillingAdminApi">, never, never>;
}

const httpLayer = (httpClient: Layer.Layer<HttpClient.HttpClient> | undefined) =>
  httpClient ?? FetchHttpClient.layer;

/**
 * The tenant Api as an Effect UI client: one Command per served command, the
 * `Entitlements` and `BillingState` View streams, and the `AccountEvents`
 * subscription read. `make` wires the transport, so the returned `layer` is
 * what a page provides.
 *
 * The naming, the cache keys and the invalidation are `@alchemy.run/domain`'s:
 * a command invalidates the queries whose `waitsFor` its events reach, and a
 * View's open stream pushes a change to every reader, so a console needs no
 * refetch of its own. `ui` is `EffectUI.make`'s options — freshness, per-command
 * invalidation and optimistic patches, per-view stream TTL.
 *
 * ### A page over the tenant Api
 * **Example:** The client, and the layer a renderer provides
 * ```typescript
 * import * as EffectUI from "effect/ui";
 * import { make } from "@potion.run/paykit/effect-ui";
 *
 * const ui = make({ url: "/api/billing", staleTime: "5 seconds" });
 *
 * const page = Effect.gen(function* () {
 *   const track = yield* ui.TrackUsage;
 *   const entitlements = yield* ui.Entitlements;
 *
 *   yield* track({ input: { feature: "messages", value: 1, idempotencyKey: requestId } });
 *   return yield* entitlements({ key: account });
 * }).pipe(Effect.provide(ui.layer), Effect.provide(EffectUI.Query.layer()));
 * ```
 *
 * @primitive
 * @product Usage
 */
export const make = (options: BillingUiUrlOptions | BillingUiLayerOptions): BillingUi => {
  if ("layer" in options) {
    const { layer, ...ui } = options;
    const client = EffectUI.make(BillingApi, ui);

    return { ...client, layer: client.layer.pipe(Layer.provide(layer)) };
  }

  const { url, httpClient, ...ui } = options;
  const client = EffectUI.make(BillingApi, ui);

  return {
    ...client,
    layer: client.layer.pipe(
      Layer.provide(BillingApi.layerClientHttp(url).pipe(Layer.provide(httpLayer(httpClient)))),
    ),
  };
};

/**
 * The operator Api as an Effect UI client: every admin command, the two guarded
 * views, and the account events. The same shape as `make`, over the Api that
 * declares `Admin` — a tenant session cannot reach one.
 *
 * ### A console over the admin Api
 * **Example:** Grant credit from an operator page
 * ```typescript
 * import { makeAdmin } from "@potion.run/paykit/effect-ui";
 *
 * const ops = makeAdmin({ url: "/admin/billing" });
 *
 * Effect.gen(function* () {
 *   const grant = yield* ops.GrantCredits;
 *   yield* grant({ input: { account, amount: 250 }, commandId: ticketId });
 * }).pipe(Effect.provide(ops.layer), Effect.provide(EffectUI.Query.layer()));
 * ```
 *
 * @primitive
 * @product Console
 */
export const makeAdmin = (
  options: BillingAdminUiUrlOptions | BillingAdminUiLayerOptions,
): BillingAdminUi => {
  if ("layer" in options) {
    const { layer, ...ui } = options;
    const client = EffectUI.make(BillingAdminApi, ui);

    return { ...client, layer: client.layer.pipe(Layer.provide(layer)) };
  }

  const { url, httpClient, ...ui } = options;
  const client = EffectUI.make(BillingAdminApi, ui);

  return {
    ...client,
    layer: client.layer.pipe(
      Layer.provide(
        BillingAdminApi.layerClientHttp(url).pipe(Layer.provide(httpLayer(httpClient))),
      ),
    ),
  };
};
