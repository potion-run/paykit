// The operator half of the binary is the Api's own derived command. These cases
// pin what it decides before it reaches the network: a missing deployment URL
// is a named refusal, not a stack trace.
import { expect, it } from "@alchemy.run/test";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import { apiMain } from "../../src/Cli.ts";

const noEnv = Effect.provideService(
  ConfigProvider.ConfigProvider,
  ConfigProvider.fromEnvRecord({}),
);

it.effect("refuses an operator command with no deployment URL", () =>
  Effect.gen(function* () {
    const code = yield* apiMain(["grant-credits", "acct_1", "--amount", "250"], "0.0.0");

    expect(code).toBe(1);
  }).pipe(noEnv, Effect.provide(NodeServices.layer)),
);
