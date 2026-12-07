import * as Cloudflare from "@alchemy.run/cloudflare";
import * as DomainCloudflare from "@alchemy.run/domain/Cloudflare";
import { InsecureDevGuards, Paykit } from "@potion.run/paykit";
import * as Effect from "effect/Effect";
import * as HttpServerRequest from "effect/http/HttpServerRequest";
import * as HttpServerResponse from "effect/http/HttpServerResponse";
import * as Layer from "effect/Layer";
import { billing, ProviderLive } from "./billing.config.ts";
import { toMcpHandler } from "./BillingMcp.ts";

/**
 * The world the Worker serves: the same declaration the deploy validated, on
 * the database layer the deploy migrates. `Paykit.world` builds the SQL event
 * log, platform and read store from it, so there is no second description of
 * the ledger here.
 */
const World = Paykit.world({
  ...billing,
  guards: InsecureDevGuards,
}).pipe(Layer.provide(ProviderLive));

/**
 * The five paths, served from one model hosted on one database.
 *
 * Four of them are `Paykit.handler`: the tenant Api, the console, `/checkout`
 * and `/webhooks/*`. The fifth is `/mcp`, which is this example's own — it is a
 * web handler rather than an Effect fetch, so it arrives as a route the handler
 * tries before the built-ins (ADR 0029).
 *
 * Every service this reaches is resolved from the world `serve` provides, so a
 * route cannot answer from a second copy of the model.
 */
const handle = () =>
  Effect.gen(function* () {
    // The MCP server is a web handler, not an Effect fetch. `toMcpHandler`
    // captures *these* services — the ones the world provided — so the tools
    // reach the model the routes reach, not a second copy of it.
    const mcp = yield* toMcpHandler;
    yield* Effect.addFinalizer(() => Effect.promise(mcp.dispose));

    const handler = yield* Paykit.handler({
      accountOf: (incoming) => Paykit.accountFromHeaders(incoming.headers),
      routes: [
        {
          path: "/mcp",
          handle: (incoming) =>
            Effect.gen(function* () {
              const web = yield* HttpServerRequest.toWeb(incoming).pipe(Effect.orDie);

              return HttpServerResponse.fromWeb(yield* Effect.promise(() => mcp.handler(web)));
            }),
        },
      ],
    });

    return yield* handler.fetch;
  });

/**
 * The Worker's one handler. `Paykit.world` acquires the D1 binding when the
 * world is built — on this request's scope — so the connection lives as long as
 * the execution that serves it.
 */
const serve = () => ({
  fetch: handle().pipe(
    Effect.provide(Layer.mergeAll(World, Cloudflare.D1.QueryDatabaseBinding)),
    Effect.orDie,
  ),
});

/**
 * One Worker, five paths, one model, one database:
 *
 * - `/api`      — `BillingApi`, the tenant surface. A signed-in account, scoped to itself.
 * - `/admin`    — `BillingAdminApi`, the ops console. An operator session.
 * - `/mcp`      — the same tenant Api as MCP tools, derived by `DomainAi.toMcp`.
 * - `/checkout` — ask the provider for a path to pay a tier.
 * - `/webhooks` — verify and apply a provider delivery.
 *
 * The model runs on the database declared beside this Worker: the event log,
 * every read model and the entitlement a `check()` answers from live in one
 * schema, and the migration file that creates it is generated from paykit's own
 * DDL, so a test and a release cannot disagree about the tables.
 *
 * The MCP server is the Api, not a second copy of it, so each tool call runs the
 * Api's own `Session` middleware with the MCP request's headers: an agent can
 * only reach what the account it acts for can reach.
 *
 * Without a provider key the example still bills: `Manual` answers `/checkout`
 * with an invoice id, and `/webhooks` reports that the manual provider has no
 * webhook to verify. Point `billing.config.ts` at `Polar()` with a fake client
 * in a test — or a real one in a deployment — and the same two routes carry
 * the whole loop.
 */
export default class BillingWorker extends Cloudflare.Worker<BillingWorker>()(
  "BillingWorker",
  { main: import.meta.url },
  Effect.gen(function* () {
    return serve();
  }).pipe(Effect.provide(DomainCloudflare.layerDurableObjects()), Effect.orDie),
) {}
