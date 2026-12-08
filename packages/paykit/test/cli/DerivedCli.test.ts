// The operator half of the binary is `DomainCli.toCli(BillingAdminApi)`, and it
// builds a subcommand only for the calls it is given. Two things shipped broken
// once: a missing `expose` list (a CLI with no commands) and one call the CLI
// cannot render (`ChangeTier`), which empties the whole command. This runs the
// command's own help and looks at what a person would see.
import { expect, it } from "@alchemy.run/test";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Command from "effect/cli/Command";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { BillingAdminApi } from "../../src/BillingAdminApi.api.ts";
import { BillingCli } from "../../src/Surfaces.ts";

/** A console that keeps every line the CLI writes. */
const recordingConsole = (chunks: Array<string>): Console.Console => {
  const record = (...args: ReadonlyArray<string>) => {
    chunks.push(args.map(String).join(" "));
  };

  const recorder = new Proxy(
    {},
    {
      get: (_target, property) =>
        property === "log" || property === "info" || property === "error" || property === "warn"
          ? record
          : () => undefined,
    },
  );

  // SAFETY: the help path only calls the four console methods above; the rest of
  // the `Console` interface is never reached by `Command.run`.
  return recorder as unknown as Console.Console;
};

/** The CLI's `--help`, with its output captured instead of printed. */
const helpOf = (chunks: Array<string>) => {
  const program = Command.runWith(BillingCli, { version: "0.0.0" })(["--help"]).pipe(
    Effect.provide(BillingAdminApi.layerClientHttp("http://unused")),
    Effect.provide(FetchHttpClient.layer),
    Effect.provide(NodeServices.layer),
    Effect.provideService(Console.Console, recordingConsole(chunks)),
  );

  // SAFETY: `layerClientHttp` builds the Api's `Protocol` itself, but Alchemy
  // states it as a requirement of the middleware client; the layers above are
  // the whole of what this effect still owes.
  return program as Effect.Effect<void>;
};

/** The subcommand names in the help output, without the root command. */
const subcommandsOf = (chunks: Array<string>): ReadonlyArray<string> =>
  chunks
    .join("\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^[a-z][a-z-]+(\s|$)/.test(line) && !line.startsWith("--"))
    .map((line) => line.split(/\s+/)[0] ?? "")
    .filter((name) => name !== "paykit" && name !== "");

it.effect("lists the operator commands it was given", () =>
  Effect.gen(function* () {
    const chunks: Array<string> = [];

    yield* helpOf(chunks);

    const names = subcommandsOf(chunks);

    expect(names).toContain("grant-credits");
    expect(names).toContain("record-payment");
    expect(names).toContain("entitlements");
    expect(names).toContain("withdraw-tier-change");
  }),
);

it.effect("keeps a plan move off the command line until it can carry plan terms", () =>
  Effect.gen(function* () {
    const chunks: Array<string> = [];

    yield* helpOf(chunks);

    const names = subcommandsOf(chunks);

    // `DomainCli.toCli` drops *every* subcommand when one call cannot render its
    // input, so these two are here as the guard: add them back only with a CLI
    // that can express their plan terms.
    expect(names).not.toContain("change-tier");
    expect(names).not.toContain("schedule-tier-change");
  }),
);
