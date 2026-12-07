import { Database as Sqlite } from "bun:sqlite";
import { describe, expect, it } from "@alchemy.run/test";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Effect from "effect/Effect";
import type * as Scope from "effect/Scope";
import { allowance } from "../../src/Allowance.ts";
import { InsecureDevGuards } from "../../src/Auth/FromHeaders.ts";
import { BillingApi } from "../../src/BillingApi.api.ts";
import { catalog } from "../../src/Catalog.ts";
import { Executor } from "../../src/Database/Executor.ts";
import { messages } from "../../src/Feature.ts";
import { sync } from "../../src/Migrations/index.ts";
import { PaymentsMemory } from "../../src/PaymentsMemory.ts";
import { Entitlements } from "../../src/Subscription/Entitlements.view.ts";
import { Subscription } from "../../src/Subscription/Subscription.aggregate.ts";
import { tier } from "../../src/Tier.ts";
import { subscribeInputOf } from "../../src/TierCommand.ts";
import { world } from "../../src/World.ts";
import { sqliteExecutor } from "../support/Sqlite.ts";

const free = tier({ id: "free", grants: [allowance(messages, { included: 100 })] });

const testCatalog = Effect.runSync(catalog({ features: [messages], tiers: [free] }));

const account = Subscription.ref("acct_world_database");
const asAccount = { headers: { "x-paykit-actor": account.id } };

/** Run a world on a scope, with the runtime context its database acquisition needs. */
const run = <A, E>(effect: Effect.Effect<A, E, Scope.Scope | RuntimeContext>) =>
  Effect.scoped(effect).pipe(Effect.provide(RuntimeContext.phantom));

describe("a world on the deployment's database", () => {
  it.live("builds the event log, platform and read store from the database layer", () =>
    run(
      Effect.gen(function* () {
        const sqlite = new Sqlite(":memory:");
        const sql = sqliteExecutor(sqlite);

        yield* sync(sql);

        // One executor for the log and the platform, as a Worker's binding is
        // one connection.
        const World = world({
          catalog: testCatalog,
          database: Executor(sql),
          money: [PaymentsMemory()],
          guards: InsecureDevGuards,
        });

        yield* Effect.gen(function* () {
          const tenant = yield* BillingApi.clientInProcess;
          const input = subscribeInputOf(testCatalog, "free");

          if (input === null) return yield* Effect.die("free is not in the catalog");

          const receipt = yield* tenant.Subscribe({ account: account.id, ...input }, asAccount);
          const entitlements = yield* Entitlements;

          yield* entitlements.get(account, { atLeast: receipt });
        }).pipe(Effect.provide(World));

        // The truth and the read model are rows in the database the world was
        // given, not in the in-process defaults.
        const event = sqlite
          .query('SELECT COUNT(*) AS n FROM "billing_event" WHERE aggregate = ?')
          .get("Subscription") as { n: number };

        expect(event.n).toBe(1);

        const view = sqlite
          .query('SELECT state FROM "billing_rm_view_state" WHERE view = ? AND key = ?')
          .get("Entitlements", account.id) as { state: string };

        expect(JSON.parse(view.state).features.messages.remaining).toBe(100);
      }),
    ),
  );
});
