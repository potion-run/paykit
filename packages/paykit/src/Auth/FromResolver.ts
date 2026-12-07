import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Headers from "effect/http/Headers";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { Actor, type ActorValue, mayActOn } from "./Actor.ts";
import { CrossOrigin } from "./CrossOrigin.rejection.ts";
import { Forbidden } from "./Forbidden.rejection.ts";
import { Admin, Session } from "./Guards.ts";
import { Unauthenticated } from "./Unauthenticated.rejection.ts";

/**
 * The part of a request a guard resolves the caller from: the headers, and the
 * decoded payload whose `target` scopes an account to itself.
 */
export interface GuardRequest {
  /** The request headers, as the Api received them. */
  readonly headers: Headers.Input;
  /** The decoded request body. A command and a read carry a `target`. */
  readonly payload: unknown;
}

/**
 * Resolve the caller a request carries, from whatever the deployment uses as a
 * session: a cookie, a bearer token, an identity provider SDK.
 *
 * Return `null` for an anonymous request. A **failure** is a broken identity
 * store, not an anonymous caller, and becomes a defect: answering
 * `Unauthenticated` would sign a valid caller out because a database was slow.
 *
 * ### Resolving a caller from a session
 * **Example:** A Better Auth session in a Worker
 * ```typescript
 * import * as Effect from "effect/Effect";
 *
 * const resolve: Paykit.ActorResolver = ({ headers }) =>
 *   auth.getSession(headers).pipe(
 *     Effect.map((session) =>
 *       session === null ? null : Paykit.actorAccount(session.user.id),
 *     ),
 *   );
 *
 * const guards = Paykit.GuardsFrom(resolve);
 * ```
 *
 * @primitive
 */
export type ActorResolver<E = never, R = never> = (
  request: GuardRequest,
) => Effect.Effect<ActorValue | null, E, R>;

/** What a guard names as the place it looked for a caller. */
export interface FromResolverOptions {
  /**
   * The source an `Unauthenticated` names: a cookie, a bearer token, the
   * deployment's session service. Defaults to `"session"`.
   */
  readonly source?: string;
  /**
   * The origins an unsafe request may come from, when the deployment serves a
   * browser. Absent, no origin is checked — the answer for an Api that a server
   * or a same-origin page calls (ADR 0033).
   */
  readonly allowOrigins?: ReadonlyArray<string>;
}

/** Methods a page may send without a body, and so without a CSRF risk. */
const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Refuse a cross-origin unsafe request before the resolver runs.
 *
 * A browser attaches the session cookie to a cross-site `POST` but not the
 * deployment's own page's consent, so the origin is what tells the two apart. A
 * request with no `Origin` is not a browser's cross-site request — a server or a
 * CLI — and is allowed. When the stack does not expose the request's method (a
 * transport that is not HTTP, a test), the method is treated as unsafe so a
 * deployment that named `allowOrigins` fails closed (ADR 0033).
 */
const originRefusalOf = (
  options: FromResolverOptions,
  request: GuardRequest,
  method: string | null,
): CrossOrigin | null => {
  const allowed = options.allowOrigins;

  if (allowed === undefined) return null;

  const origin = headerOf(request.headers, "origin");

  // No origin is not a browser's cross-site request: a server, a CLI, a test.
  if (origin === null) return null;

  const unsafe = method === null || !safeMethods.has(method.toUpperCase());

  if (!unsafe || allowed.includes(origin)) return null;

  return new CrossOrigin({ origin, method: method ?? "unknown" });
};

/** One header's value, from whichever shape the transport handed the guard. */
const headerOf = (headers: Headers.Input, name: string): string | null =>
  Option.getOrNull(Headers.get(Headers.fromInput(headers), name));

/**
 * The request's method, from the HTTP request the handler is running in. A
 * transport that is not HTTP has none, which `originRefusalOf` treats as unsafe.
 */
const methodOf = Effect.map(
  Effect.serviceOption(HttpServerRequest.HttpServerRequest),
  Option.match({ onNone: () => null, onSome: (request) => request.method }),
);

/**
 * The account a payload acts on, when it carries one. A read names it as
 * `target`; a command carries it in its input, beside everything `decide`
 * reads, since 2.0.0-beta.88.
 */
const targetOf = (payload: unknown): string | null => {
  // SAFETY: the payload is an untrusted request body; the guard reads its target before any schema decode.
  const envelope = payload as {
    readonly target?: unknown;
    readonly input?: { readonly account?: unknown };
  } | null;

  const target = envelope?.target ?? envelope?.input?.account;

  return typeof target === "string" ? target : null;
};

/**
 * The tenant guard over a resolver. Every command and read a signed-in account
 * may reach declares it: it provides the resolved `Actor`, refuses an
 * anonymous request, and pins an `account` actor to its own account while an
 * `admin` or the `system` may target any.
 *
 * This is the provider-neutral half of `InsecureSessionFromHeaders`: the billing model
 * never learns which identity provider answered. Better Auth, yielded/auth,
 * Clerk or a deployment's own session service all reduce to one resolver.
 *
 * ### Guarding the tenant surface with Better Auth
 * **Example:** One resolver, one guard
 * ```typescript
 * const session = (headers: Headers.Input) =>
 *   auth.getSession(headers).pipe(
 *     Effect.map((found) => (found === null ? null : Paykit.actorAccount(found.user.id))),
 *   );
 *
 * const Tenant = Paykit.SessionFrom(session);
 * ```
 *
 * @primitive
 */
export const SessionFrom = <E, R>(
  resolve: ActorResolver<E, R>,
  options: FromResolverOptions = {},
): Layer.Layer<Session, never, R> =>
  Layer.effect(
    Session,
    Effect.gen(function* () {
      const context: Context.Context<R> = yield* Effect.context<R>();
      const source = options.source ?? "session";

      return (effect, request) =>
        Effect.gen(function* () {
          // The origin is checked before the session is looked up: a request we
          // will not honour should not read the deployment's identity store.
          const refused = originRefusalOf(options, request, yield* methodOf);

          if (refused !== null) return yield* refused;

          const actor = yield* resolve(request).pipe(Effect.provideContext(context), Effect.orDie);

          if (actor === null) return yield* new Unauthenticated({ source });

          const target = targetOf(request.payload);

          if (target !== null && !mayActOn(actor, target)) {
            return yield* new Forbidden({
              account: target,
              actor: actor.id,
              kind: actor.kind,
              scope: "account",
            });
          }

          return yield* Effect.provideService(effect, Actor, actor);
        });
    }),
  );

/**
 * Resolve the caller for a route that is not an Api: a checkout, a page, a
 * webhook dashboard. It is the same resolver the guards use and the same
 * `Unauthenticated` refusal, so a deployment has one identity mapping.
 *
 * Unlike {@link SessionFrom} it does not pin the caller to a target; the route
 * decides what the actor may do with {@link mayActOn}.
 *
 * ### Resolving the caller for a checkout
 * **Example:** One resolver, two surfaces
 * ```typescript
 * const actor = yield* Paykit.authenticate(resolve)({ headers, payload: null });
 * const subscribe = yield* Paykit.Subscribe(actor.id);
 * ```
 *
 * @primitive
 */
export const authenticate = <E = never, R = never>(
  resolve: ActorResolver<E, R>,
  options: FromResolverOptions = {},
): ((request: GuardRequest) => Effect.Effect<ActorValue, Unauthenticated, R>) => {
  const source = options.source ?? "session";

  return (request) =>
    Effect.gen(function* () {
      const actor = yield* resolve(request).pipe(Effect.orDie);

      if (actor === null) return yield* new Unauthenticated({ source });

      return actor;
    });
};

/**
 * The operator guard over the same resolver. It requires an actor whose kind is
 * `admin`, so a tenant session cannot reach a command that grants credit,
 * expires a standing or replays a charge.
 *
 * An `admin` actor may target any account, so unlike {@link SessionFrom} the
 * payload's target is not checked: acting across accounts is the point.
 *
 * ### Reaching the operator surface
 * **Example:** An admin email becomes an operator actor
 * ```typescript
 * const admins = new Set(["ops@example.com"]);
 * const resolve: Paykit.ActorResolver = ({ headers }) =>
 *   auth.getSession(headers).pipe(
 *     Effect.map((session) =>
 *       session === null
 *         ? null
 *         : admins.has(session.user.email)
 *           ? Paykit.actorAdmin(session.user.id)
 *           : Paykit.actorAccount(session.user.id),
 *     ),
 *   );
 *
 * const Operator = Paykit.AdminFrom(resolve);
 * ```
 *
 * @primitive
 */
export const AdminFrom = <E, R>(
  resolve: ActorResolver<E, R>,
  options: FromResolverOptions = {},
): Layer.Layer<Admin, never, R> =>
  Layer.effect(
    Admin,
    Effect.gen(function* () {
      const context: Context.Context<R> = yield* Effect.context<R>();
      const source = options.source ?? "session";

      return (effect, request) =>
        Effect.gen(function* () {
          const refused = originRefusalOf(options, request, yield* methodOf);

          if (refused !== null) return yield* refused;

          const actor = yield* resolve(request).pipe(Effect.provideContext(context), Effect.orDie);

          if (actor === null) return yield* new Unauthenticated({ source });

          if (actor.kind !== "admin") {
            return yield* new Forbidden({
              account: actor.id,
              actor: actor.id,
              kind: actor.kind,
              scope: "admin",
            });
          }

          return yield* Effect.provideService(effect, Actor, actor);
        });
    }),
  );

/**
 * Both guards over one resolver, for a Worker that serves the tenant and the
 * operator surfaces from the same session.
 *
 * ### Serving both surfaces from one session
 * **Example:** One Worker, two clearances
 * ```typescript
 * const Guards = Paykit.GuardsFrom(resolve);
 *
 * if (path.startsWith("/api")) return yield* tenant.fetch;
 * if (path.startsWith("/admin")) return yield* admin.fetch;
 * ```
 *
 * @primitive
 */
export const GuardsFrom = <E, R>(
  resolve: ActorResolver<E, R>,
  options: FromResolverOptions = {},
): Layer.Layer<Session | Admin, never, R> =>
  Layer.mergeAll(SessionFrom(resolve, options), AdminFrom(resolve, options));
