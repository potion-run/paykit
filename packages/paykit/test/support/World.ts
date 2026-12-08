import * as Domain from "@alchemy.run/domain";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Latch from "effect/Latch";
import * as Layer from "effect/Layer";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as Scope from "effect/Scope";
import { allowance } from "../../src/Allowance.ts";
import * as PaykitAtom from "../../src/Atom.ts";
import { InsecureDevGuards } from "../../src/Auth/FromHeaders.ts";
import { BindingCall } from "../../src/Billing/Bindings.ts";
import { BillingCommandsLive } from "../../src/Billing/Commands.rpc.ts";
import { BillingAdminApi } from "../../src/BillingAdminApi.api.ts";
import { BillingApi } from "../../src/BillingApi.api.ts";
import { MemoryBillingReadStore } from "../../src/BillingReadStore.ts";
import { catalog, planTermsOf } from "../../src/Catalog.ts";
import { CatalogGuardLive } from "../../src/CatalogGuard.ts";
import { catalogLayer } from "../../src/CatalogService.ts";
import { messages } from "../../src/Feature.ts";
import { PaykitHandlers, PaykitModel as Model } from "../../src/Paykit.model.ts";
import { PaymentsManual } from "../../src/PaymentsManual.ts";
import { Subscription } from "../../src/Subscription/Subscription.aggregate.ts";
import { tier } from "../../src/Tier.ts";

export const free = tier({ id: "free", grants: [allowance(messages, { included: 100 })] });

export const pro = tier({
  id: "pro",
  price: { amount: 1900, currency: "usd", interval: "month" },
  grants: [allowance(messages, { included: 1_000, overage: "bill" })],
});

export const testCatalog = Effect.runSync(catalog({ features: [messages], tiers: [free, pro] }));

export const account = "acct_atom";
export const actorHeader = { "x-paykit-actor": account };

const Provider = PaymentsManual();

/**
 * The model, the catalog and the development guard. It is the same world the
 * examples build; the atom client only ever sees the Api client and the
 * catalog, so the transport can be swapped without touching this test.
 */
export const World = Layer.mergeAll(
  CatalogGuardLive.pipe(Layer.provideMerge(catalogLayer(testCatalog))),
  Provider.payments,
).pipe(
  Layer.provideMerge(InsecureDevGuards),
  Layer.provideMerge(Model.layer(PaykitHandlers.pipe(Layer.provide(MemoryBillingReadStore)))),
  Layer.provideMerge(MemoryBillingReadStore),
  Layer.provideMerge(catalogLayer(testCatalog)),
  Layer.provideMerge(Domain.InMemory),
);

/** The in-process Api client the atom runtime is built on, with the account's headers. */
export const ClientLayer = Layer.mergeAll(
  BillingApi.layerClientInProcess.pipe(
    Layer.provide(World),
    Layer.provideMerge(catalogLayer(testCatalog)),
    Layer.provideMerge(Layer.succeed(BindingCall, { headers: actorHeader })),
  ),
  // The server-side join the Api layer resolves. It is built from the same
  // model, so this test's client never reads a catalog copy of its own.
  BillingCommandsLive.pipe(Layer.provide(World), Layer.provideMerge(catalogLayer(testCatalog))),
);

/**
 * A real HTTP round trip against a served `BillingApi`: the outgoing request is
 * turned into a `Request`, handed to the Api's own `fetch`, and its response
 * turned back into a client response. Nothing is faked in between, so the Api's
 * `Session` middleware, its NDJSON framing and its reply decoding all run.
 */
export const httpClient = (server: { readonly fetch: unknown }) =>
  HttpClient.make(
    (request) =>
      Effect.gen(function* () {
        const web = yield* HttpClientRequest.toWeb(request);

        const served = yield* (
          server.fetch as unknown as Effect.Effect<
            HttpServerResponse.HttpServerResponse,
            never,
            HttpServerRequest.HttpServerRequest | Scope.Scope
          >
        ).pipe(
          Effect.provideService(
            HttpServerRequest.HttpServerRequest,
            HttpServerRequest.fromWeb(web),
          ),
          Effect.scoped,
        );

        return HttpClientResponse.fromWeb(request, HttpServerResponse.toWeb(served));
      }) as never,
  );

/** Wait until an effect-backed atom stops waiting, then return its result. */
export const settled = <A, E>(
  registry: AtomRegistry.AtomRegistry,
  atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
): Effect.Effect<AsyncResult.AsyncResult<A, E>> =>
  Effect.gen(function* () {
    const latch = Latch.makeUnsafe();
    const current = registry.get(atom);

    if (!current.waiting && current._tag !== "Initial") return current;

    const unsubscribe = registry.subscribe(atom, (value) => {
      if (!value.waiting && value._tag !== "Initial") latch.openUnsafe();
    });

    yield* latch.await;
    yield* Effect.sync(unsubscribe);

    return registry.get(atom);
  });

/** A successful value, or the cause the atom failed with. */
export const valueOf = <A, E>(result: AsyncResult.AsyncResult<A, E>): Effect.Effect<A, E> => {
  if (AsyncResult.isSuccess(result)) return Effect.succeed(result.value);

  if (AsyncResult.isFailure(result)) return Effect.failCause(result.cause);

  return Effect.die(new Error("the atom did not settle"));
};

/**
 * Seed a standing through the same Api client the runtime holds. The atom
 * surface is the tenant commands; a purchase is an operation the deployment
 * owns, so the test starts from a standing the way a checkout would leave one.
 */
export const seedStanding = <E>(
  registry: AtomRegistry.AtomRegistry,
  billing: PaykitAtom.BillingAtoms<E>,
): Effect.Effect<void, E> =>
  Effect.gen(function* () {
    // Keep the runtime mounted: it owns the layer (and the in-memory model)
    // the test's queries read from.
    registry.mount(billing.runtime);
    const built = yield* settled(registry, billing.runtime);
    const context = yield* valueOf(built);
    const client = Context.get(context, BillingApi.Client);
    const terms = planTermsOf(testCatalog, "free");

    if (terms === null) return yield* Effect.die(new Error("the test catalog has no free tier"));

    const receipt = yield* client
      .Subscribe(
        { account: Subscription.ref(account).id, tier: "free", ...terms },
        { headers: actorHeader },
      )
      .pipe(Effect.orDie);

    // The purchase is a command; wait on the view it committed before the
    // query reads, exactly as the binding would after a tracked usage.
    yield* client.Entitlements.get(Subscription.ref(account).id, {
      atLeast: receipt,
      headers: actorHeader,
    }).pipe(Effect.orDie);
  });

/** The operator the development guard reads: the admin kind, and an id. */
export const adminHeaders = { "x-paykit-actor": "operator_atom", "x-paykit-kind": "admin" };

/** The in-process admin Api client, which the operator bindings resolve. */
export const adminClientLayer = BillingAdminApi.layerClientInProcess.pipe(
  Layer.provide(World),
  Layer.provideMerge(catalogLayer(testCatalog)),
  Layer.provideMerge(Layer.succeed(BindingCall, { headers: adminHeaders })),
);
