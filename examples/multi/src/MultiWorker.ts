import { Paykit } from "@potion.run/paykit";
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import { providersOf, worldOptions, type MultiEnv } from "./Billing.ts";

/** The account a request acts for. A deployment reads its own session here. */
const accountOf = (request: HttpServerRequest.HttpServerRequest): string | null =>
  Paykit.accountFromHeaders(request.headers);

/** What this deployment serves, offered at `/` so a deployed Worker explains itself. */
const home = (names: ReadonlyArray<string>) =>
  HttpServerResponse.jsonUnsafe(
    {
      providers: names,
      routes: names.flatMap((name) => [`POST /checkout/${name}`, `POST /webhooks/${name}`]),
    },
    { status: 200 },
  );

/**
 * One Worker, two providers, one catalog.
 *
 * The path says which provider is being asked: `/checkout/manual` and
 * `/webhooks/manual` are the fallback's, `/checkout/polar` and
 * `/webhooks/polar` are the merchant of record's. Each mounts `Paykit.handler`
 * with its own provider; the world holds both, so a purchase still routes to
 * the provider the account's `refs` name — the path chooses who takes the
 * request, the account's history chooses who it is sold through.
 *
 * `surfaces: "none"` because this Worker mounts no Api: it is a checkout and a
 * delivery, and `Paykit.world`'s tenant bindings are what those two routes
 * reach.
 */
const handle = (request: Request, env: MultiEnv) => {
  const providers = providersOf(env);
  const incoming = HttpServerRequest.fromWeb(request);
  const path = new URL(request.url).pathname;

  // The provider whose money route the path names; the home page and anything
  // else fall to the first (the fallback that would serve a new account).
  const chosen =
    providers.find(
      (provider) =>
        path.startsWith(`/checkout/${provider.name}`) ||
        path.startsWith(`/webhooks/${provider.name}`),
    ) ?? providers[0]!;

  return Effect.gen(function* () {
    // The path names the provider; the world holds both. The handler resolves
    // the decoder by name instead of carrying a second copy of the provider.
    const handler = yield* Paykit.handler({
      provider: chosen.name,
      accountOf,
      surfaces: "none",
      mount: {
        checkout: `/checkout/${chosen.name}`,
        webhooks: `/webhooks/${chosen.name}`,
      },
      routes: [
        {
          path: "/",
          handle: () => Effect.succeed(home(providers.map((provider) => provider.name))),
        },
      ],
    });

    const response = yield* handler.fetch.pipe(
      Effect.provideService(HttpServerRequest.HttpServerRequest, incoming),
    );

    return HttpServerResponse.toWeb(response);
  }).pipe(Effect.provide(Paykit.world(worldOptions(providers))), Effect.orDie);
};

export default {
  fetch(request: Request, env: MultiEnv): Promise<Response> {
    // The request is built from a web `Request`, which allocates a scoped body,
    // so the boundary closes that scope once the response is in hand.
    return Effect.runPromise(Effect.scoped(handle(request, env)));
  },
};
