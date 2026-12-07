// The two bugs this property reproduces:
//
// 1. A hosted target built from a runtime-only connection (a Hyperdrive
//    string) had no deploy connection, so registration recorded the catalog and
//    migrated nothing: the first request read an empty ledger.
// 2. `migrate: true` on a target that states another pipeline owns the schema
//    was ignored, because the "external" branch returned before the flag was
//    read.
//
// So the property is the whole table: every migrate shape × every flag has a
// decided outcome — a no-op, or a named refusal — and no cell is a silent skip.
import { describe, expect, it } from "@alchemy.run/test";
import { RuntimeContext } from "alchemy/RuntimeContext";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import {
  Database,
  type DatabaseMigrate,
  type DatabaseService,
} from "../../src/Database/Database.ts";
import { registerMigrations } from "../../src/Database/Migrate.ts";

/** A deploy connection that is never opened: no stack evaluates here. */
const connection: DatabaseMigrate = {
  identity: { target: "test" },
  connect: Effect.succeed(Effect.die("the connection is only opened inside a stack")),
};

const shapes = ["connection", "external", "none"] as const;

type Shape = (typeof shapes)[number];

const flags = [undefined, true, false] as const;

type Flag = (typeof flags)[number];

const serviceOf = (shape: Shape): DatabaseService => ({
  dialect: "postgres",
  schema: "billing",
  runtime: Effect.die("the runtime is not read by registration"),
  ...(shape === "connection"
    ? { migrate: connection }
    : shape === "external"
      ? { migrate: "external" as const }
      : {}),
});

/** What the table says: a no-op, or a refusal naming the reason. */
type Outcome = { readonly _tag: "noop" } | { readonly _tag: "refused"; readonly reason: string };

const expected = (shape: Shape, flag: Flag): Outcome => {
  if (shape === "connection") return { _tag: "noop" };

  if (shape === "external") {
    return flag === true ? { _tag: "refused", reason: "applies its own schema" } : { _tag: "noop" };
  }

  if (flag === false) return { _tag: "noop" };

  return {
    _tag: "refused",
    reason:
      flag === true ? "does not support automatic migrations" : "declares no deploy connection",
  };
};

const label = (shape: Shape, flag: Flag): string =>
  `${shape} target with ${flag === undefined ? "no flag" : `migrate: ${flag}`}`;

describe("migrate registration", () => {
  for (const shape of shapes) {
    for (const flag of flags) {
      const outcome = expected(shape, flag);

      it.effect(`${label(shape, flag)} is ${outcome._tag === "noop" ? "a no-op" : "refused"}`, () =>
        Effect.gen(function* () {
          const exit = yield* Effect.exit(
            registerMigrations("Billing", flag === undefined ? {} : { migrate: flag }).pipe(
              Effect.provideService(Database, serviceOf(shape)),
              Effect.provide(RuntimeContext.phantom),
            ),
          );

          if (outcome._tag === "noop") {
            expect(Exit.isSuccess(exit)).toBe(true);

            return;
          }

          expect(Exit.isFailure(exit)).toBe(true);
          expect(String(exit)).toContain("Paykit(Billing)");
          expect(String(exit)).toContain(outcome.reason);
        }),
      );
    }
  }
});
