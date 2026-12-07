#!/usr/bin/env node
// The `paykit` binary: `migrate` and `doctor` against a Postgres URL. The
// commands and their exit codes live in `lib/Cli.js`; this file only wires the
// process to them, so a test can run the same main with a captured buffer.
import * as Effect from "effect/Effect";
import { connectPostgres, main } from "../lib/Cli.js";

const io = {
  out: (line) => console.log(line),
  connect: connectPostgres,
};

Effect.runPromise(main(process.argv.slice(2), io)).then(
  (code) => {
    process.exitCode = code;
  },
  (cause) => {
    console.error(cause);
    process.exitCode = 1;
  },
);
