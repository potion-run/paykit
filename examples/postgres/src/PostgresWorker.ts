import * as Cloudflare from "@alchemy.run/cloudflare";
import { InsecureDevGuards, Paykit } from "@potion.run/paykit";
import { Postgres } from "@potion.run/paykit/Database/Postgres";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { billing, ProviderLive } from "./billing.config.ts";
import { BillingHyperdrive } from "./Hyperdrive.ts";

/**
 * One Worker on Postgres through Hyperdrive:
 *
 * - `/api`      — the tenant `BillingApi`.
 * - `/checkout` — ask `Manual` for an invoice.
 * - `/webhooks` — report that the manual provider has no delivery to verify.
 *
 * The connection is Alchemy's Hyperdrive binding: `Connect` resolves it, and
 * the `Database/Postgres` layer builds the client from its connection string.
 * `Paykit.world` acquires that connection when the world is built — on this
 * request's scope — so the pool belongs to this request and closes when the
 * event settles.
 *
 * The schema is applied by the deploy's `MigrateBilling` action, never by a
 * request. A Worker that migrated on first use would race every other isolate.
 */
export default class PostgresWorker extends Cloudflare.Worker<PostgresWorker>()(
  "PaykitPostgresWorker",
  {
    main: import.meta.url,
    compatibility: { flags: ["nodejs_compat"] },
  },
  Effect.gen(function* () {
    // The resource is declared here, as Alchemy's Hyperdrive examples declare
    // it: at deploy it creates the configuration; at runtime it resolves the
    // same state, and `Connect` binds the runtime value.
    const connection = yield* BillingHyperdrive;
    const hyperdrive = yield* Cloudflare.Hyperdrive.Connect(connection);

    const World = Paykit.world({
      ...billing,
      database: Postgres(hyperdrive.connectionString, {
        schema: "billing",
        migrate: false,
      }),
      guards: InsecureDevGuards,
    }).pipe(Layer.provide(ProviderLive));

    return {
      fetch: Effect.gen(function* () {
        const handler = yield* Paykit.handler({
          accountOf: (request) => Paykit.accountFromHeaders(request.headers),
          surfaces: "tenant",
        });

        return yield* handler.fetch;
      }).pipe(Effect.provide(World), Effect.orDie),
    };
  }).pipe(Effect.provide(Cloudflare.Hyperdrive.ConnectBinding), Effect.orDie),
) {}
