// The process is a pure function of the command line and the database it is
// given, so these cases run the real commands against a SQLite executor and a
// captured buffer: no socket, no spawn, and the exit code is the assertion.
import { describe, expect, it } from "@alchemy.run/test";
import * as Effect from "effect/Effect";
import { main, type CliIo } from "../../src/Cli.ts";
import { SqliteDriver } from "../../src/Store/SqliteDriver.ts";

/** One database the run shares, so two commands see the same schema. */
const database = SqliteDriver();

const lines: Array<string> = [];

const io: CliIo = {
  out: (line) => lines.push(line),
  // The driver is owned by the test, so `connect` neither opens nor closes it.
  connect: () => Effect.succeed(database),
};

/** Run one command, and hand back only what this run printed. */
const run = (argv: ReadonlyArray<string>) =>
  Effect.map(main(argv, io), (code) => ({ code, lines: lines.splice(0) }));

describe("paykit migrate", () => {
  it.effect("applies the schema once, then reports nothing pending", () =>
    Effect.gen(function* () {
      const first = yield* run(["migrate", "--url", "postgres://unused"]);
      expect(first.code).toBe(0);
      expect(first.lines.some((line) => line.startsWith("applied "))).toBe(true);

      const second = yield* run(["migrate", "--url", "postgres://unused"]);
      expect(second.code).toBe(0);
      expect(second.lines).toContain("no pending migrations");
    }),
  );

  it.effect("prints the DDL and the shipped files without a connection", () =>
    Effect.gen(function* () {
      const result = yield* run(["migrate", "--dry-run", "--schema", "billing"]);

      expect(result.code).toBe(0);
      expect(result.lines.join("\n")).toContain(
        "-- paykit billing schema (postgres, schema billing)",
      );
    }),
  );

  it.effect("refuses a command line with no URL and no --dry-run", () =>
    Effect.gen(function* () {
      const result = yield* run(["migrate"]);

      expect(result.code).toBe(2);
      expect(result.lines.join("\n")).toContain("--url is required");
    }),
  );
});

describe("paykit doctor", () => {
  it.effect("reports no drift on a schema it just migrated", () =>
    Effect.gen(function* () {
      yield* run(["migrate", "--url", "postgres://unused"]);

      const result = yield* run(["doctor", "--url", "postgres://unused"]);

      expect(result.code).toBe(0);
      expect(result.lines).toContain("no mismatches");
    }),
  );

  it.effect("refuses a value flag with no value", () =>
    Effect.gen(function* () {
      const result = yield* run(["doctor", "--url"]);

      expect(result.code).toBe(2);
      expect(result.lines.join("\n")).toContain("--url needs a value");
    }),
  );
});

describe("the command line", () => {
  it.effect("answers help for nothing, `help`, and `--help`", () =>
    Effect.gen(function* () {
      for (const argv of [[], ["help"], ["--help"]]) {
        const result = yield* run(argv);
        expect(result.code).toBe(0);
        expect(result.lines.join("\n")).toContain("paykit migrate --url");
      }
    }),
  );

  it.effect("refuses a command it does not have, and prints the usage beside it", () =>
    Effect.gen(function* () {
      const result = yield* run(["reconcile"]);

      expect(result.code).toBe(2);
      expect(result.lines.join("\n")).toContain("unknown command reconcile");
      expect(result.lines.join("\n")).toContain("paykit doctor --url");
    }),
  );

  it.effect("refuses an argument a command does not take", () =>
    Effect.gen(function* () {
      const result = yield* run(["migrate", "--dry-run", "--turbo"]);

      expect(result.code).toBe(2);
      expect(result.lines.join("\n")).toContain("unknown argument --turbo");
    }),
  );
});

describe("the JSON output", () => {
  it.effect("prints a migrate result as one object", () =>
    Effect.gen(function* () {
      const result = yield* run(["migrate", "--url", "postgres://unused", "--json"]);
      const parsed = JSON.parse(result.lines.join("\n"));

      expect(result.code).toBe(0);
      expect(Array.isArray(parsed.applied)).toBe(true);
      expect(Array.isArray(parsed.columns)).toBe(true);
      expect(Array.isArray(parsed.indexes)).toBe(true);
    }),
  );

  it.effect("prints the doctor result as one object", () =>
    Effect.gen(function* () {
      const result = yield* run(["doctor", "--url", "postgres://unused", "--json"]);

      expect(result.code).toBe(0);
      expect(JSON.parse(result.lines.join("\n"))).toEqual({ mismatches: [] });
    }),
  );
});

describe("paykit tools", () => {
  it.effect("lists the tenant and the operator tools", () =>
    Effect.gen(function* () {
      const result = yield* run(["tools", "--json"]);
      const manifest = JSON.parse(result.lines.join("\n"));

      expect(result.code).toBe(0);
      expect(manifest.tenant.length).toBeGreaterThan(0);
      expect(manifest.admin.length).toBeGreaterThan(0);
      expect(manifest.tenant[0].name.startsWith("BillingApi_")).toBe(true);
      // The manifest carries the schemas, so a host that does not speak MCP can
      // still validate a call.
      expect(manifest.tenant[0].parameters.type).toBe("object");
      expect(manifest.tenant[0].success).toBeDefined();
    }),
  );

  it.effect("prints one tool per line without --json", () =>
    Effect.gen(function* () {
      const result = yield* run(["tools"]);

      expect(result.code).toBe(0);
      expect(result.lines.some((line) => line.startsWith("BillingApi_"))).toBe(true);
    }),
  );

  it.effect("refuses a database flag it does not take", () =>
    Effect.gen(function* () {
      const result = yield* run(["tools", "--url", "postgres://unused"]);

      expect(result.code).toBe(2);
      expect(result.lines.join("\n")).toContain("no --url or --schema");
    }),
  );
});
