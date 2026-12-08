import type * as Domain from "@alchemy.run/domain";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import type * as HttpClient from "effect/http/HttpClient";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import type * as Reactivity from "effect/reactivity/Reactivity";
import type { BillingAtomRemoteError, BillingMutation, BillingQuery } from "./Atom.ts";
import { accountReactivityKey, keysFor } from "./AtomKeys.ts";
import {
  EnterGrace,
  Expire,
  ExtendTrial,
  GrantCredits,
  RecordPayment,
  RecordPaymentFailure,
  Recover,
  type AdminRequest,
  type EnterGraceError,
  type EnterGraceRequest,
  type ExpireError,
  type ExtendTrialError,
  type ExtendTrialRequest,
  type GrantCreditsError,
  type GrantCreditsRequest,
  type GrantCreditsResult,
  type RecordPaymentError,
  type RecordPaymentFailureError,
  type RecordPaymentFailureRequest,
  type RecordPaymentRequest,
  type RecoverError,
  type StandingSnapshot,
} from "./Billing/Admin.binding.ts";
import { BillingAdminApiLayer } from "./Billing/BillingAdminApi.layer.ts";
import { BindingCall, callOptionsOf } from "./Billing/Bindings.ts";
import { BillingAdminApi } from "./BillingAdminApi.api.ts";
import { atLeastFor, ReceiptsLayer } from "./Receipts.ts";
import type { BillingStateView } from "./Subscription/BillingState.view.ts";
import type { EntitlementsState } from "./Subscription/Entitlements.view.ts";
import { Subscription } from "./Subscription/Subscription.aggregate.ts";

/** The command atoms `makeAdmin` exposes, named after the bindings they wrap. */
export type BillingAdminAtomVerb =
  | "grantCredits"
  | "extendTrial"
  | "enterGrace"
  | "recover"
  | "expire"
  | "recordPayment"
  | "recordPaymentFailure";

/** The service key of the admin Api client the layer provides. */
export type BillingAdminClient = Domain.Api.ClientKey<"BillingAdminApi">;

/** The services a built admin atom runtime carries: the client and every operator verb. */
export type BillingAdminAtomServices =
  | BillingAdminClient
  | Layer.Success<typeof BillingAdminApiLayer>;

/** What every `makeAdmin` form shares: the runtime and the invalidation keys. */
export interface BillingAdminAtomBaseOptions {
  /**
   * The atom runtime factory to build on. Defaults to `Atom.runtime`; supply
   * the application's own factory to share its layers and invalidation.
   */
  readonly runtime?: Atom.RuntimeFactory;
  /**
   * Extra reactivity keys a successful command invalidates, by verb. A console
   * query wrapped in `billing.runtime.factory.withReactivity` with one of these
   * keys refreshes with the paykit views.
   */
  readonly reactivityKeys?: Partial<Record<BillingAdminAtomVerb, Reactivity.KeysInput>>;
}

/**
 * `makeAdmin` over a layer you built: the transport and the operator bindings,
 * built once. A test uses `BillingAdminApi.layerClientInProcess`; a console
 * backend with a custom transport uses this form.
 */
export interface BillingAdminAtomLayerOptions<E = never> extends BillingAdminAtomBaseOptions {
  readonly layer: Layer.Layer<BillingAdminClient, E, never>;
}

/** `makeAdmin` over an HTTP Api: a console in a browser. */
export interface BillingAdminAtomUrlOptions extends BillingAdminAtomBaseOptions {
  /** The base URL of the served `BillingAdminApi`. */
  readonly url: string;
  /** The HTTP client to use. Defaults to `FetchHttpClient.layer`. */
  readonly httpClient?: Layer.Layer<HttpClient.HttpClient>;
}

/** What `makeAdmin` needs: a layer, or an HTTP Api and its URL. */
export type BillingAdminAtomOptions<E = never> =
  | BillingAdminAtomLayerOptions<E>
  | BillingAdminAtomUrlOptions;

/**
 * The atoms an operator console reads: the two guarded views, and every admin
 * command as a mutation that refreshes the account's key when it succeeds.
 */
export interface BillingAdminAtoms<E = never> {
  /** The runtime a console composes its own queries on. */
  readonly runtime: Atom.AtomRuntime<BillingAdminAtomServices, E>;
  /** One account's entitlement view, as an operator reads it. */
  readonly entitlements: (account: string) => BillingQuery<EntitlementsState, E>;
  /** One account's billing page: tier, price, period, pending change, grace. */
  readonly billing: (account: string) => BillingQuery<BillingStateView, E>;
  /** Add credits to the pool; an operator's correction, not a purchase. */
  readonly grantCredits: (
    account: string,
  ) => BillingMutation<GrantCreditsRequest, GrantCreditsResult, GrantCreditsError, E>;
  /** Move a trial deadline forward. */
  readonly extendTrial: (
    account: string,
  ) => BillingMutation<ExtendTrialRequest, StandingSnapshot, ExtendTrialError, E>;
  /** Put a standing into grace until a deadline. */
  readonly enterGrace: (
    account: string,
  ) => BillingMutation<EnterGraceRequest, StandingSnapshot, EnterGraceError, E>;
  /** Clear a grace that ended the standing. */
  readonly recover: (
    account: string,
  ) => BillingMutation<AdminRequest, StandingSnapshot, RecoverError, E>;
  /** Close a standing that ended. */
  readonly expire: (
    account: string,
  ) => BillingMutation<AdminRequest, StandingSnapshot, ExpireError, E>;
  /** Book money that arrived. */
  readonly recordPayment: (
    account: string,
  ) => BillingMutation<RecordPaymentRequest, StandingSnapshot, RecordPaymentError, E>;
  /** Record a failed payment and the grace it opens. */
  readonly recordPaymentFailure: (
    account: string,
  ) => BillingMutation<RecordPaymentFailureRequest, StandingSnapshot, RecordPaymentFailureError, E>;
}

/** A console's HTTP transport: the admin Api client over one `HttpClient`. */
const clientLayer = (
  options: BillingAdminAtomUrlOptions,
): Layer.Layer<BillingAdminClient, never, never> =>
  BillingAdminApi.layerClientHttp(options.url).pipe(
    Layer.provide(options.httpClient ?? FetchHttpClient.layer),
  );

const entitlementsAtom = <E>(
  runtime: Atom.AtomRuntime<BillingAdminAtomServices, E>,
  account: string,
): Atom.Atom<AsyncResult.AsyncResult<EntitlementsState | null, BillingAtomRemoteError | E>> => {
  const atom = runtime.atom(
    Effect.gen(function* () {
      const client = yield* BillingAdminApi.Client;
      const options = yield* callOptions;
      const atLeast = yield* atLeastFor(account);

      return yield* client.Entitlements.get(
        accountId(account),
        atLeast === undefined ? options : { ...options, atLeast },
      );
    }),
  );

  // SAFETY: `runtime.atom` is typed for the layer's channel; the view's own
  // error union is the one this module names, and the runtime carries both.
  return atom as Atom.Atom<
    AsyncResult.AsyncResult<EntitlementsState | null, BillingAtomRemoteError | E>
  >;
};

const billingAtom = <E>(
  runtime: Atom.AtomRuntime<BillingAdminAtomServices, E>,
  account: string,
): Atom.Atom<AsyncResult.AsyncResult<BillingStateView | null, BillingAtomRemoteError | E>> => {
  const atom = runtime.atom(
    Effect.gen(function* () {
      const client = yield* BillingAdminApi.Client;
      const options = yield* callOptions;
      const atLeast = yield* atLeastFor(account);

      return yield* client.BillingState.get(
        accountId(account),
        atLeast === undefined ? options : { ...options, atLeast },
      );
    }),
  );

  // SAFETY: the same runtime atom as `entitlementsAtom`, for the same reason.
  return atom as Atom.Atom<
    AsyncResult.AsyncResult<BillingStateView | null, BillingAtomRemoteError | E>
  >;
};

const accountId = (account: string) => Subscription.ref(account).id;

/**
 * The headers a binding call carries, if the deployment supplied them. A
 * same-origin console sends only its cookie; an operator backend that reaches
 * another service provides `BindingCall` beside the Api protocol.
 */
const callOptions = Effect.gen(function* () {
  const call = yield* Effect.serviceOption(BindingCall);

  return Option.isNone(call) ? {} : callOptionsOf(call)();
});

/**
 * The operator surface as Effect atoms: the two guarded views, and every admin
 * command as a mutation. `makeAdmin` mirrors `PaykitAtom.make` — one runtime
 * over the transport, one atom family per account, and a successful command
 * invalidating the account's reactivity key so the views refresh themselves.
 *
 * The console's caller comes from `BindingCall`, which a console backend
 * provides from its own operator session; a same-origin browser sends only its
 * cookie. The tenant surface is `@potion.run/paykit/Atom`; this module is that
 * Api's operator sibling, and the admin Api's `Admin` guard is what keeps a
 * tenant session out.
 *
 * ### A console panel over the admin Api
 * **Example:** Grant credit, then read the account back
 * ```typescript
 * import { makeAdmin } from "@potion.run/paykit/Atom/Admin";
 * import { RegistryProvider, useAtomValue } from "@effect/atom-react";
 *
 * export const ops = makeAdmin({ url: "/admin/billing" });
 *
 * function Account({ account }: Readonly<{ account: string }>) {
 *   const view = useAtomValue(ops.entitlements(account));
 *   const grant = useAtomSet(ops.grantCredits(account), { mode: "promise" });
 *
 *   return (
 *     <button onClick={() => grant({ amount: 250, dedupeKey: crypto.randomUUID() })}>
 *       {view._tag === "Success" ? view.value?.credits : "…"} credits
 *     </button>
 *   );
 * }
 * ```
 *
 * @primitive
 * @product Console
 */
export const makeAdmin = <E = never>(options: BillingAdminAtomOptions<E>): BillingAdminAtoms<E> => {
  const chosen = "layer" in options ? options.layer : clientLayer(options);

  // SAFETY: both `makeAdmin` forms name the same client service, and
  // `clientLayer` returns exactly it for the URL form.
  const layer = chosen as Layer.Layer<BillingAdminClient, E, never>;

  const factory = options.runtime ?? Atom.runtime;

  const built = factory(
    // `provideMerge` keeps the Api client on the runtime, so a console query
    // reaches it without rebuilding the transport. The receipts store is the
    // runtime's own, so a refresh reads the write this console just made.
    Layer.mergeAll(BillingAdminApiLayer.pipe(Layer.provideMerge(layer)), ReceiptsLayer),
  );

  // SAFETY: `provideMerge` keeps the client the layer built on the runtime.
  const runtime = built as Atom.AtomRuntime<BillingAdminAtomServices, E>;

  const withAccount = (account: string) =>
    factory.withReactivity(["paykit", accountReactivityKey(account)]);

  const entitlements = Atom.family((account: string): BillingQuery<EntitlementsState, E> =>
    Atom.withServerValueInitial(
      // SAFETY: the Api client decodes a rejection into the schema instance the
      // public query alias names, so the cast keeps the error channel readable.
      entitlementsAtom(runtime, account) as BillingQuery<EntitlementsState, E>,
    ).pipe(withAccount(account)),
  );

  const billing = Atom.family((account: string): BillingQuery<BillingStateView, E> =>
    Atom.withServerValueInitial(
      // SAFETY: the same alias as `entitlements`, for the same reason.
      billingAtom(runtime, account) as BillingQuery<BillingStateView, E>,
    ).pipe(withAccount(account)),
  );

  /** One admin command over a bound verb, refreshing the account's key on success. */
  const command =
    <Request, Result, Error>(
      verb: BillingAdminAtomVerb,
      service: (
        account: string,
      ) => Effect.Effect<
        (request: Request) => Effect.Effect<Result, Error>,
        never,
        BillingAdminAtomServices
      >,
    ) =>
    (account: string): BillingMutation<Request, Result, Error, E> =>
      runtime.fn(
        (request: Request) =>
          Effect.gen(function* () {
            const bound = yield* service(account);

            return yield* bound(request);
          }),
        { reactivityKeys: keysFor(account, options.reactivityKeys?.[verb]) },
      );

  return {
    runtime,
    entitlements,
    billing,
    grantCredits: Atom.family(
      (
        account: string,
      ): BillingMutation<GrantCreditsRequest, GrantCreditsResult, GrantCreditsError, E> =>
        command("grantCredits", GrantCredits)(account),
    ),
    extendTrial: Atom.family(
      (
        account: string,
      ): BillingMutation<ExtendTrialRequest, StandingSnapshot, ExtendTrialError, E> =>
        command("extendTrial", ExtendTrial)(account),
    ),
    enterGrace: Atom.family(
      (account: string): BillingMutation<EnterGraceRequest, StandingSnapshot, EnterGraceError, E> =>
        command("enterGrace", EnterGrace)(account),
    ),
    recover: Atom.family(
      (account: string): BillingMutation<AdminRequest, StandingSnapshot, RecoverError, E> =>
        command("recover", Recover)(account),
    ),
    expire: Atom.family(
      (account: string): BillingMutation<AdminRequest, StandingSnapshot, ExpireError, E> =>
        command("expire", Expire)(account),
    ),
    recordPayment: Atom.family(
      (
        account: string,
      ): BillingMutation<RecordPaymentRequest, StandingSnapshot, RecordPaymentError, E> =>
        command("recordPayment", RecordPayment)(account),
    ),
    recordPaymentFailure: Atom.family(
      (
        account: string,
      ): BillingMutation<
        RecordPaymentFailureRequest,
        StandingSnapshot,
        RecordPaymentFailureError,
        E
      > => command("recordPaymentFailure", RecordPaymentFailure)(account),
    ),
  };
};
