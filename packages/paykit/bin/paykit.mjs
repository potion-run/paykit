#!/usr/bin/env node
// The `paykit` binary: the local half (`migrate`, `doctor`, `tools`) from
// `lib/Cli.js`, and every operator command the admin Api serves, derived by
// `@alchemy.run/domain/Cli` and run here over `PAYKIT_URL`. This file only
// wires the process to them, so a test can run the same functions with a
// captured buffer.
import { readFileSync } from "node:fs";
import * as Effect from "effect/Effect";
import { apiMain, connectPostgres, main } from "../lib/Cli.js";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const argv = process.argv.slice(2);

/** The subcommands this process answers itself; anything else is the ops Api. */
const local = new Set(["migrate", "doctor", "tools", "help", "--help", "-h"]);

const io = {
  out: (line) => console.log(line),
  connect: connectPostgres,
};

const program =
  argv[0] === undefined || local.has(argv[0])
    ? main(argv, io)
    : Effect.provide(
        apiMain(argv, version),
        (await import("@effect/platform-node/NodeServices")).layer,
      );

Effect.runPromise(program).then(
  (code) => {
    process.exitCode = code;
  },
  (cause) => {
    console.error(cause);
    process.exitCode = 1;
  },
);
