import type { HttpEffect } from "alchemy/Http";
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { BillingCommandsServer } from "./Billing/Commands.rpc.ts";
import {
  Attach,
  AttachRequest,
  PreviewAttach,
  PreviewAttachRequest,
  PreviewUpdate,
  PreviewUpdateRequest,
  Subscribe,
  Update,
  UpdateRequest,
  Webhook,
} from "./Billing/index.ts";
import { BillingAdminApi } from "./BillingAdminApi.api.ts";
import { BillingApi } from "./BillingApi.api.ts";
import { httpStatus } from "./HttpStatus.ts";
import {
  PaymentsRouter,
  ProviderCapabilityMissing,
  type AnyProvider,
  type MoneyProvider,
  type ProviderSet,
  isProvider,
} from "./Payments.ts";
import type { WebhookRequest } from "./Webhooks.ts";

/**
 * The two money paths as a binding, the way every other paykit primitive is
 * built: the services resolve once, at the edge, and each request is a call
 * into the captured bindings.
 *
 * The provider supplies the delivery decoder and the name a refusal reports; it
 * does not choose who takes a purchase. A purchase is the world's `Subscribe`,
 * which resolves the account's provider from `PaymentsRouter` and the refs it
 * already holds — the account's history is what sells it again.
 *
 * `Paykit.handler` uses it; a deployment that mounts its own paths gets the same
 * pair rather than a copy of it, which is what happened in two examples before
 * ADR 0029.
 *
 * ### Selling a tier and applying a delivery
 * **Example:** The checkout and webhook pair for one provider
 * ```typescript
 * const routes = yield* Paykit.moneyRoutes(Provider);
 *
 * const purchase = yield* routes.purchase(account, "pro");
 * const applied = yield* routes.deliver({ headers: request.headers, body });
 * ```
 *
 * @primitive
 */
export const moneyRoutes = (provider: MoneyProvider) =>
  Effect.gen(function* () {
    const applyWebhook = yield* Webhook();
    // Resolve the binding once, at the edge: the purchase verb binds an
    // account per call, so it does not ask the caller's context for it.
    const subscribeOf = yield* Subscribe;

    const purchase = Effect.fn("Paykit.moneyRoutes.purchase")(function* (
      account: string,
      tier: string,
    ) {
      const subscribe = yield* subscribeOf(account);

      return yield* subscribe({ tier });
    });

    const deliver = Effect.fn("Paykit.moneyRoutes.deliver")(function* (request: WebhookRequest) {
      const webhook = provider.webhook;

      // A provider with no decoder has no delivery to verify, which is a
      // deployment error rather than a payload paykit ignores.
      if (webhook === undefined) {
        return yield* new ProviderCapabilityMissing({
          provider: provider.name,
          op: "webhook",
        });
      }

      const decoded = yield* webhook.decode(request);

      // A `none` is a provider event paykit does not model: acknowledged, and
      // nothing recorded, so the provider stops retrying it.
      if (Option.isNone(decoded)) return { action: "ignored" as const, eventId: null };

      const action = yield* applyWebhook(decoded.value);

      return { action, eventId: decoded.value.id };
    });

    return { purchase, deliver };
  });

/** What `moneyRoutes` resolves: the purchase verb and the delivery verb. */
export type MoneyRoutes = Effect.Success<ReturnType<typeof moneyRoutes>>;

/** One path a deployment answers itself, matched exactly and tried first. */
export interface HandlerRoute {
  readonly path: string;
  readonly handle: (
    request: HttpServerRequest.HttpServerRequest,
  ) => Effect.Effect<HttpServerResponse.HttpServerResponse>;
}

/** Where each built-in surface answers. Override with `mount`. */
export interface HandlerMount {
  /** The tenant Api. Defaults to `/api`. */
  readonly tenant?: string;
  /** The operator Api. Defaults to `/admin`. */
  readonly admin?: string;
  /** The purchase path. Defaults to `/checkout`. */
  readonly checkout?: string;
  /** The prefix a provider delivery is posted under. Defaults to `/webhooks`. */
  readonly webhooks?: string;
  /** The plan-operation paths. Defaults to `/plans`. */
  readonly plans?: string;
  /** The server-expanded tenant commands. Defaults to `${tenant}/commands`. */
  readonly commands?: string;
}

/** Which Api surfaces a handler mounts. Defaults to `"both"`. */
export type HandlerSurfaces = "tenant" | "admin" | "both" | "none";

/** The request function a handler answers with, and the same paths as an `HttpEffect`. */
export interface PaykitHandler {
  /**
   * Answer one request value. A host whose world exists only inside a request —
   * a D1 binding on Cloudflare — builds the handler per request and calls this.
   */
  (request: HttpServerRequest.HttpServerRequest): HttpEffect;
  /**
   * The same paths as an `HttpEffect`: it reads the ambient request, so a
   * Worker that can build the handler once returns `{ fetch: handler.fetch }`,
   * exactly as `BetterAuth`'s `auth.fetch` is mounted.
   */
  readonly fetch: HttpEffect;
}

export interface HandlerOptions {
  /**
   * Which provider's decoder verifies a delivery, and whose name a refusal
   * reports.
   *
   * It never chooses who takes a purchase: `Subscribe` resolves the account's
   * provider from the world's `PaymentsRouter` and the refs the account already
   * holds. This option is the delivery edge only.
   *
   * Omitted, the handler takes the router's fallback — the provider a new
   * account starts on — so a deployment with one provider needs no option at
   * all. A string or a `Provider` tag names one provider in the router, for a
   * process that mounts a delivery path per provider. A `MoneyProvider` value
   * is an explicit override, for a test that provides no router.
   */
  readonly provider?: MoneyProvider | AnyProvider | string;
  /**
   * The account a `/checkout` request acts for, read from the deployment's own
   * session. Identity is the identity provider's file, so the handler will not
   * guess it: with no `accountOf`, a purchase answers 401.
   *
   * It may return an `Effect`, so a session resolver that already answers in
   * Effect (a cookie, a database, `SessionResolver`) is the same function the
   * guards use, not a synchronous copy.
   */
  readonly accountOf?: (
    request: HttpServerRequest.HttpServerRequest,
  ) => string | null | Effect.Effect<string | null>;
  /** Which Api surfaces to mount. Defaults to `"both"`. */
  readonly surfaces?: HandlerSurfaces;
  /** Where the built-in surfaces answer. */
  readonly mount?: HandlerMount;
  /**
   * The deployment's own paths, matched exactly and before the built-ins. This
   * is where an MCP server, a page, or a console's forwarding route goes.
   */
  readonly routes?: ReadonlyArray<HandlerRoute>;
}

const text = (body: string, status: number) => HttpServerResponse.text(body, { status });

const decodeAttachBody = Schema.decodeEffect(Schema.fromJsonString(AttachRequest));
const decodeUpdateBody = Schema.decodeEffect(Schema.fromJsonString(UpdateRequest));
const decodePreviewAttachBody = Schema.decodeEffect(Schema.fromJsonString(PreviewAttachRequest));
const decodePreviewUpdateBody = Schema.decodeEffect(Schema.fromJsonString(PreviewUpdateRequest));

const matchesMount = (path: string, base: string): boolean => {
  const root = base === "/" ? "" : base.replace(/\/+$/, "");

  return path === root || path.startsWith(`${root}/`);
};

/**
 * The provider a handler's money paths use. The world's router is the source of
 * truth: an omitted option takes its fallback, a name resolves through it, and a
 * value is the caller's explicit override. `null` is no provider, which is a
 * world that mounts no money paths.
 */
const providerForHandler = (
  requested: HandlerOptions["provider"],
  router: ProviderSet | null,
): MoneyProvider | null => {
  if (requested === undefined) return router?.fallback ?? null;

  if (typeof requested === "string") return router?.byName.get(requested) ?? null;

  if (isProvider(requested)) return router?.byName.get(requested.providerName) ?? null;

  return requested;
};

/**
 * The built-in paths every paykit deployment serves, as one request handler.
 *
 * The handler builds no world: it requires `BillingApi` and `BillingAdminApi`
 * and never constructs them, so the process that provides the world is the one
 * that answers, and a route cannot serve a second copy of the model. It also
 * takes the delivery decoder from the world's `PaymentsRouter` instead of a
 * second copy of the provider: omitting `provider` takes the router's fallback,
 * and a name selects one. A purchase is always the world's `Subscribe`, which
 * resolves the account's provider from its refs. A host whose bindings exist
 * only inside a request — a D1 binding, on Cloudflare — keeps its
 * `Effect.provide` at the call site.
 *
 * A refusal answers `Paykit.httpStatus`, so the examples cannot disagree
 * about what a `PlanNotInCatalog` or a spent `RefundExceedsCharged` returns. A
 * delivery answers 202 whether or not it recorded anything, because a provider
 * should not retry an event paykit does not model.
 *
 * The result is both a request function and an `HttpEffect` (`handler.fetch`),
 * the shape Alchemy's Better Auth integration uses for `auth.fetch`: a Worker
 * whose world it can build once returns `{ fetch: handler.fetch }`, and one
 * whose world exists only inside a request calls `handler(request)` with the
 * world provided there.
 *
 * ### A Worker's paths
 * **Example:** The tenant Api, the console, checkout and webhooks
 * ```typescript
 * const BillingLive = Paykit.world({ catalog, money: [Provider], guards });
 *
 * export default class BillingWorker extends Cloudflare.Worker<BillingWorker>()(
 *   "BillingWorker",
 *   { main: import.meta.url },
 *   Effect.gen(function* () {
 *     // The world holds the provider; naming one here is only for a process
 *     // that mounts a delivery path per provider.
 *     const handler = yield* Paykit.handler({
 *       accountOf: (request) => Paykit.accountFromHeaders(request.headers),
 *     });
 *
 *     return { fetch: handler.fetch };
 *   }).pipe(Effect.provide(BillingLive)),
 * ) {}
 * ```
 *
 * @primitive
 */
export const handler = (options: HandlerOptions = {}) =>
  Effect.gen(function* () {
    const surfaces = options.surfaces ?? "both";
    const tenant = surfaces === "tenant" || surfaces === "both" ? yield* BillingApi : null;
    const commands = tenant === null ? null : yield* BillingCommandsServer;
    const admin = surfaces === "admin" || surfaces === "both" ? yield* BillingAdminApi : null;

    const router = Option.getOrNull(yield* Effect.serviceOption(PaymentsRouter));
    const chosen = providerForHandler(options.provider, router);

    // A name the world does not run is a deployment mistake, not a request a
    // handler can answer: mounting no money paths would hide a Worker that
    // sells nothing.
    if (typeof options.provider === "string" && chosen === null) {
      return yield* Effect.die(
        new Error(`Paykit.handler: the world has no provider named "${options.provider}"`),
      );
    }

    // An explicit provider is the caller's promise that the tenant bindings are
    // there, as before. An implicit one mounts only when the world can sell and
    // deliver, so a world that serves one binding surface does not start
    // requiring the other's services.
    const implicit =
      options.provider === undefined &&
      (Option.isNone(yield* Effect.serviceOption(Subscribe)) ||
        Option.isNone(yield* Effect.serviceOption(Webhook)));

    const money = chosen === null || implicit ? null : yield* moneyRoutes(chosen);
    const accountOf = options.accountOf ?? (() => null);

    const accountOfEffect = (request: HttpServerRequest.HttpServerRequest) => {
      const account = accountOf(request);

      return Effect.isEffect(account) ? account : Effect.succeed(account);
    };

    const attach = Option.getOrNull(yield* Effect.serviceOption(Attach));
    const update = Option.getOrNull(yield* Effect.serviceOption(Update));
    const previewAttach = Option.getOrNull(yield* Effect.serviceOption(PreviewAttach));
    const previewUpdate = Option.getOrNull(yield* Effect.serviceOption(PreviewUpdate));

    const tenantPath = options.mount?.tenant ?? "/api";

    const mount = {
      tenant: tenantPath,
      admin: options.mount?.admin ?? "/admin",
      checkout: options.mount?.checkout ?? "/checkout",
      webhooks: options.mount?.webhooks ?? "/webhooks",
      plans: options.mount?.plans ?? "/plans",
      commands: options.mount?.commands ?? `${tenantPath}/commands`,
    };

    const handle = Effect.fn("Paykit.handler")(function* (
      request: HttpServerRequest.HttpServerRequest,
    ) {
      const url = new URL(request.url, "http://localhost");
      const path = url.pathname;

      // The deployment's own paths win, so nothing here is forced on a
      // deployment that wants a different answer for one of them.
      for (const route of options.routes ?? []) {
        if (route.path === path) return yield* route.handle(request);
      }

      // The catalog join sits under the tenant path, so it is checked before
      // the Api's prefix catches its own subpath.
      if (commands !== null && matchesMount(path, mount.commands)) return yield* commands;

      if (tenant !== null && matchesMount(path, mount.tenant)) return yield* tenant.fetch;

      if (admin !== null && matchesMount(path, mount.admin)) return yield* admin.fetch;

      if (attach !== null && path === `${mount.plans}/attach`) {
        const account = yield* accountOfEffect(request);

        if (account === null) return text("an account is required", 401);

        const body = yield* decodeAttachBody(yield* request.text).pipe(Effect.result);

        if (Result.isFailure(body)) return text("invalid attach request", 400);

        const result = yield* Effect.result((yield* attach(account))(body.success));

        return Result.isFailure(result)
          ? HttpServerResponse.jsonUnsafe(
              { error: result.failure._tag },
              { status: httpStatus(result.failure) },
            )
          : HttpServerResponse.jsonUnsafe(result.success, { status: 200 });
      }

      if (update !== null && path === `${mount.plans}/update`) {
        const account = yield* accountOfEffect(request);

        if (account === null) return text("an account is required", 401);

        const body = yield* decodeUpdateBody(yield* request.text).pipe(Effect.result);

        if (Result.isFailure(body)) return text("invalid update request", 400);

        const result = yield* Effect.result((yield* update(account))(body.success));

        return Result.isFailure(result)
          ? HttpServerResponse.jsonUnsafe(
              { error: result.failure._tag },
              { status: httpStatus(result.failure) },
            )
          : HttpServerResponse.jsonUnsafe(result.success, { status: 200 });
      }

      if (previewAttach !== null && path === `${mount.plans}/preview-attach`) {
        const account = yield* accountOfEffect(request);

        if (account === null) return text("an account is required", 401);

        const body = yield* decodePreviewAttachBody(yield* request.text).pipe(Effect.result);

        if (Result.isFailure(body)) return text("invalid preview request", 400);

        const result = yield* Effect.result((yield* previewAttach(account))(body.success));

        return Result.isFailure(result)
          ? HttpServerResponse.jsonUnsafe(
              { error: result.failure._tag },
              { status: httpStatus(result.failure) },
            )
          : HttpServerResponse.jsonUnsafe(result.success, { status: 200 });
      }

      if (previewUpdate !== null && path === `${mount.plans}/preview-update`) {
        const account = yield* accountOfEffect(request);

        if (account === null) return text("an account is required", 401);

        const body = yield* decodePreviewUpdateBody(yield* request.text).pipe(Effect.result);

        if (Result.isFailure(body)) return text("invalid preview request", 400);

        const result = yield* Effect.result((yield* previewUpdate(account))(body.success));

        return Result.isFailure(result)
          ? HttpServerResponse.jsonUnsafe(
              { error: result.failure._tag },
              { status: httpStatus(result.failure) },
            )
          : HttpServerResponse.jsonUnsafe(result.success, { status: 200 });
      }

      if (money !== null && path === mount.checkout) {
        const account = yield* accountOfEffect(request);

        if (account === null) return text("an account is required", 401);

        const tier = url.searchParams.get("tier");

        if (tier === null) return text("?tier= is required", 400);

        const purchase = yield* Effect.result(money.purchase(account, tier));

        return Result.isFailure(purchase)
          ? HttpServerResponse.jsonUnsafe(
              { error: purchase.failure._tag },
              { status: httpStatus(purchase.failure) },
            )
          : HttpServerResponse.jsonUnsafe(purchase.success, { status: 200 });
      }

      if (money !== null && matchesMount(path, mount.webhooks)) {
        const body = yield* request.text;

        const applied = yield* Effect.result(money.deliver({ headers: request.headers, body }));

        // A failure still answers a status, not a 2xx: a delivery paykit could
        // not apply is one the provider retries. A `none` from the decoder is
        // the 202 that records nothing.
        return Result.isFailure(applied)
          ? HttpServerResponse.jsonUnsafe(
              { error: applied.failure._tag },
              { status: httpStatus(applied.failure) },
            )
          : HttpServerResponse.jsonUnsafe(applied.success, { status: 202 });
      }

      return text("Not Found", 404);
    });

    const fetch = Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;

      return yield* handle(request);
    });

    // A function with `fetch`: the request form ADR 0029 records, plus the
    // ambient form Better Auth's `auth.fetch` establishes.
    return Object.assign(handle, { fetch }) satisfies PaykitHandler;
  });
