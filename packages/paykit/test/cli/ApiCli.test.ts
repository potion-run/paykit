// The operator half of the binary is the Api's own derived command. These cases
// pin what it decides before it reaches the network: a missing deployment URL is
// a named refusal, and `--help` answers without one, because help is about the
// command and not about the deployment.
import { expect, it } from "@alchemy.run/test";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import { apiMain } from "../../src/Cli.ts";
import { recordingConsole } from "../support/Console.ts";

const noEnv = Effect.provideService(
  ConfigProvider.ConfigProvider,
  ConfigProvider.fromEnvRecord({}),
);

/** One operator command with no deployment URL, and what it wrote. */
const run = (argv: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const chunks: Array<string> = [];

    const code = yield* apiMain(argv, "0.0.0").pipe(
      Effect.provideService(Console.Console, recordingConsole(chunks)),
    );

    return { code, output: chunks.join("\n") };
  }).pipe(noEnv, Effect.provide(NodeServices.layer));

it.effect("refuses an operator command with no deployment URL", () =>
  Effect.gen(function* () {
    const { code, output } = yield* run(["grant-credits", "acct_1", "--amount", "250"]);

    expect(code).toBe(1);
    expect(output).toContain("PAYKIT_URL is not set");
  }),
);

it.effect("answers a command's help with no deployment URL", () =>
  Effect.gen(function* () {
    const { code, output } = yield* run(["grant-credits", "--help"]);

    expect(code).toBe(0);
    expect(output).toContain("--amount");
  }),
);
