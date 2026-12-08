// Explores the Subscription aggregate: runs sequences of its commands on a new
// instance, and reports the shortest story to each event, rejection and state.
//
//   pnpm explore                       # depth 1, one sequence
//   pnpm explore --depth 2 --budget 50
//
// Node only. Alchemy's explorer solves its paths with `z3-solver`, whose wasm
// aborts under Bun (`Aborted(Assertion failed)` in its pthread bootstrap), and
// the test runner here is Bun — so this is a script, not a `paykit explore`
// command, and no gate runs it. Node finishes a depth-1, one-sequence run in
// about twenty seconds; depth and budget multiply from there.
//
// The report starts from `initial`, and every paykit command refuses there: an
// account needs a standing before any of them applies, and `Explore` has no
// `seed` option yet. A fresh instance therefore reaches nothing at any depth,
// and the report is the list of what it could not reach. `pnpm spec` is the
// gate that covers the reachable protocol until the explorer can start from a
// standing.
import * as Explore from "@alchemy.run/domain/Explore";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Subscription } from "@potion.run/paykit";
import * as Effect from "effect/Effect";

/** One `--flag value` from the command line, or the fallback. */
const readFlag = (name: string, fallback: number): number => {
  const at = process.argv.indexOf(`--${name}`);

  if (at === -1) return fallback;

  const parsed = Number(process.argv[at + 1]);

  return Number.isFinite(parsed) ? parsed : fallback;
};

const depth = readFlag("depth", 1);
const budget = readFlag("budget", 1);

const report = await Effect.runPromise(
  Explore.report(Subscription, {
    source: new URL(
      "../packages/paykit/src/Subscription/Subscription.aggregate.ts",
      import.meta.url,
    ),
    depth,
    budget,
  }).pipe(Effect.provide(NodeServices.layer)),
);

console.log(Explore.render(report));
