import * as Cause from "effect/Cause";
import type { Environment } from "effect/cli/Command";
import * as Clock from "effect/Clock";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import type * as Scope from "effect/Scope";
import { sqlPostgres } from "./Database/Drivers.ts";
import { doctor } from "./Doctor.ts";
import { migrateDryRun, sync } from "./Migrations/index.ts";
import { postgresExecutor } from "./Store/PostgresDriver.ts";
import type { SqlExecutor } from "./Store/Sql.ts";
import { SqlEventLog } from "./Store/SqlEventLog.ts";

/**
 * Where the process writes, and how it reaches a database. Both are injected so
 * a test runs the commands against a SQLite file and a captured buffer, and so
 * the module itself names no `console` and no driver.
 */
export interface CliIo {
  /** One line of output, without a trailing newline. */
  readonly out: (line: string) => void;
  /** Open a connection to `url` on the command's scope. */
  readonly connect: (url: string) => Effect.Effect<SqlExecutor, never, Scope.Scope>;
}

/** A command line the process could not read. */
export class CliUsage extends Data.TaggedError("CliUsage")<{
  readonly message: string;
}> {}

const USAGE = `paykit

  paykit migrate --url <postgres://…> [--schema <name>] [--json]
      apply and converge the billing schema, the same work a deploy does

  paykit migrate --dry-run [--schema <name>]
      print the billing DDL and the shipped migration files

  paykit doctor --url <postgres://…> [--schema <name>] [--json]
      compare every read model with the event log it was built from

  paykit tools [--json]
      list the tools the tenant and operator agent surfaces register

  paykit <api command> …
      every operator command the admin Api serves, over PAYKIT_URL:
      PAYKIT_URL=https://billing.example.com/api PAYKIT_ACTOR=ops_1 \\
        paykit grant-credits acct_123 --amount 250

  paykit help
      this text
`;

/** A command the process understands, with the flags it read. */
type Command =
  | {
      readonly _tag: "migrate";
      readonly dryRun: true;
      readonly schema: string | undefined;
      readonly json: boolean;
    }
  | {
      readonly _tag: "migrate";
      readonly dryRun: false;
      readonly url: string;
      readonly schema: string | undefined;
      readonly json: boolean;
    }
  | {
      readonly _tag: "doctor";
      readonly url: string;
      readonly schema: string | undefined;
      readonly json: boolean;
    }
  | { readonly _tag: "tools"; readonly json: boolean };

type Parsed = { readonly _tag: "help" } | { readonly _tag: "command"; readonly command: Command };

/** The value flags a command reads; anything else is a usage error. */
const valueFlags = new Set(["--url", "--schema"]);

/**
 * Read one command line. Pure: the flags a command does not take, a value flag
 * with no value, and a missing `--url` are refusals, not defaults.
 */
const parseArgs = (argv: ReadonlyArray<string>): Result.Result<Parsed, CliUsage> => {
  const [command, ...rest] = argv;

  if (command === undefined || command === "help" || command === "--help" || command === "-h") {
    return Result.succeed({ _tag: "help" });
  }

  const values = new Map<string, string>();
  let dryRun = false;
  let json = false;

  for (let index = 0; index < rest.length; index += 1) {
    const argument = rest[index];

    if (argument === "--dry-run") {
      dryRun = true;
      continue;
    }

    if (argument === "--json") {
      json = true;
      continue;
    }

    if (argument !== undefined && valueFlags.has(argument)) {
      const value = rest[index + 1];

      if (value === undefined || value.startsWith("--")) {
        return Result.fail(
          new CliUsage({ message: `paykit ${command}: ${argument} needs a value` }),
        );
      }

      values.set(argument, value);
      index += 1;
      continue;
    }

    return Result.fail(
      new CliUsage({ message: `paykit ${command}: unknown argument ${argument}` }),
    );
  }

  const url = values.get("--url");
  const schema = values.get("--schema");

  if (command === "tools") {
    if (url !== undefined || schema !== undefined) {
      return Result.fail(new CliUsage({ message: "paykit tools: no --url or --schema" }));
    }

    return Result.succeed({ _tag: "command", command: { _tag: "tools", json } });
  }

  if (command === "migrate") {
    if (dryRun) {
      return Result.succeed({
        _tag: "command",
        command: { _tag: "migrate", dryRun: true, schema, json },
      });
    }

    if (url === undefined) {
      return Result.fail(
        new CliUsage({ message: "paykit migrate: --url is required, or use --dry-run" }),
      );
    }

    return Result.succeed({
      _tag: "command",
      command: { _tag: "migrate", dryRun: false, url, schema, json },
    });
  }

  if (command === "doctor") {
    if (url === undefined) {
      return Result.fail(new CliUsage({ message: "paykit doctor: --url is required" }));
    }

    return Result.succeed({ _tag: "command", command: { _tag: "doctor", url, schema, json } });
  }

  return Result.fail(new CliUsage({ message: `paykit: unknown command ${command}` }));
};

/** The one-line summary of a failure, for a process that has nowhere else to put it. */
const failureOf = (cause: Cause.Cause<unknown>): string => String(Cause.squash(cause));

const migrate = (sql: SqlExecutor, command: Extract<Command, { _tag: "migrate" }>, io: CliIo) =>
  Effect.gen(function* () {
    const result = yield* sync(sql, command.schema === undefined ? {} : { schema: command.schema });

    if (command.json) {
      io.out(
        JSON.stringify({
          applied: result.applied,
          columns: result.columns,
          indexes: result.indexes,
          extra: result.extra,
        }),
      );

      return 0;
    }

    io.out(
      result.applied.length === 0
        ? "no pending migrations"
        : `applied ${result.applied.join(", ")}`,
    );
    io.out(
      `converged: ${result.columns.length} column(s), ${result.indexes.length} index(es)` +
        (result.extra.length === 0 ? "" : `, ${result.extra.length} extra`),
    );

    return 0;
  });

const doctorOf = (sql: SqlExecutor, command: Extract<Command, { _tag: "doctor" }>, io: CliIo) =>
  Effect.gen(function* () {
    const clock = yield* Clock.Clock;

    const log = SqlEventLog(sql, {
      now: () => clock.currentTimeMillisUnsafe(),
      ...(command.schema === undefined ? {} : { schema: command.schema }),
    });

    const mismatches = yield* doctor(log);

    if (command.json) {
      io.out(JSON.stringify({ mismatches }));

      return mismatches.length === 0 ? 0 : 1;
    }

    for (const mismatch of mismatches) {
      io.out(
        `${mismatch.account}: the read model disagrees with ${mismatch.commandIds.length} event(s)`,
      );
    }

    io.out(
      mismatches.length === 0 ? "no mismatches" : `${mismatches.length} account(s) with drift`,
    );

    return mismatches.length === 0 ? 0 : 1;
  });

const toolsOf = (command: Extract<Command, { _tag: "tools" }>, io: CliIo) =>
  Effect.gen(function* () {
    // The toolkit builds Effect AI tools, so the surface loads only when a
    // caller asks for it — `migrate` never pays for it.
    const { BillingAdminManifest, BillingManifest } = yield* Effect.promise(
      () => import("./Surfaces.ts"),
    );

    if (command.json) {
      io.out(JSON.stringify({ tenant: BillingManifest, admin: BillingAdminManifest }));

      return 0;
    }

    for (const tool of [...BillingManifest, ...BillingAdminManifest]) io.out(tool.name);

    return 0;
  });

const execute = (command: Command, io: CliIo) => {
  if (command._tag === "tools") return toolsOf(command, io);

  if (command._tag === "migrate" && command.dryRun) {
    return Effect.sync(() => {
      io.out(
        migrateDryRun(
          command.schema === undefined
            ? { dialect: "postgres" }
            : { dialect: "postgres", schema: command.schema },
        ),
      );

      return 0;
    });
  }

  return Effect.scoped(
    Effect.gen(function* () {
      const sql = yield* io.connect(command.url);

      return command._tag === "migrate"
        ? yield* migrate(sql, command, io)
        : yield* doctorOf(sql, command, io);
    }),
  );
};

/**
 * Run the local half of the `paykit` process: `migrate` applies and converges
 * the billing schema, `doctor` compares every read model with the event log it
 * was built from, and `tools` lists the agent surfaces' tools. The first two
 * answer a database URL; `migrate --dry-run` prints the DDL and the shipped
 * files without connecting.
 *
 * The exit code is the answer: `0` for success, `1` for drift or a failure the
 * command printed, `2` for a command line it could not read. Nothing throws: a
 * process that prints its own diagnosis is the whole point of these commands.
 *
 * `--json` prints one JSON object instead of prose, for a pipeline that would
 * otherwise parse it. The operator commands live in `apiMain`.
 *
 * ### Running it against a database
 * **Example:** Migrate, then check the read models
 * ```sh
 * paykit migrate --url "$POSTGRES_URL"
 * paykit doctor --url "$POSTGRES_URL"
 * ```
 *
 * ### Reading it dry
 * **Example:** The DDL a deploy would apply, for a review
 * ```sh
 * paykit migrate --dry-run --schema billing
 * ```
 *
 * @primitive
 */
export const main = (argv: ReadonlyArray<string>, io: CliIo): Effect.Effect<number> => {
  const parsed = parseArgs(argv);

  if (Result.isFailure(parsed)) {
    return Effect.sync(() => {
      io.out(parsed.failure.message);
      io.out(USAGE);

      return 2;
    });
  }

  if (parsed.success._tag === "help") {
    return Effect.sync(() => {
      io.out(USAGE);

      return 0;
    });
  }

  return execute(parsed.success.command, io).pipe(
    Effect.catchCause((cause) =>
      Effect.sync(() => {
        io.out(failureOf(cause));

        return 1;
      }),
    ),
  );
};

/**
 * Run the operator half of the `paykit` process: every command the admin Api
 * serves, over the deployment at `PAYKIT_URL`, with the session `BillingCli`
 * reads from the environment.
 *
 * The command line is `effect/cli`'s own derived command, so `--help`, `--json`
 * and the flag names are the ones the Api declares. It needs the platform
 * services `@effect/platform-node` provides, which is why the binary provides
 * them and this function only states the requirement.
 *
 * ### Reaching a deployment
 * **Example:** Grant credit from a terminal
 * ```sh
 * PAYKIT_URL=https://billing.example.com/api PAYKIT_ACTOR=ops_1 \\
 *   paykit grant-credits acct_123 --amount 250
 * ```
 *
 * @primitive
 */
export const apiMain = (
  argv: ReadonlyArray<string>,
  version: string,
): Effect.Effect<number, never, Environment> =>
  Effect.gen(function* () {
    const url = yield* Config.String("PAYKIT_URL").pipe(Effect.option);

    // Help and version are about the command, not the deployment; a person
    // reading them should not need a URL they cannot get yet.
    const aboutItself = argv.some((argument) =>
      ["--help", "-h", "--version", "-v"].includes(argument),
    );

    if (Option.isNone(url) && !aboutItself) {
      yield* Console.error(
        "paykit: PAYKIT_URL is not set. Point it at the deployment's billing Api, " +
          "e.g. PAYKIT_URL=https://billing.example.com/api paykit grant-credits …",
      );

      return 1;
    }

    const [{ BillingCli }, Command, { BillingAdminApi }, FetchHttpClient] = yield* Effect.promise(
      () =>
        Promise.all([
          import("./Surfaces.ts"),
          import("effect/cli/Command"),
          import("./BillingAdminApi.api.ts"),
          import("effect/http/FetchHttpClient"),
        ]),
    );

    // A help run never calls the transport, so it never connects.
    const transport = BillingAdminApi.layerClientHttp(
      Option.getOrElse(url, () => "http://unused"),
    ).pipe(Layer.provide(FetchHttpClient.layer));

    const program = Command.runWith(BillingCli, { version })(argv).pipe(
      Effect.provide(transport),
      Effect.as(0),
    );

    // SAFETY: `layerClientHttp` builds the Api's `Protocol` itself, but Alchemy
    // states it as a requirement of the middleware client; the transport above
    // is the whole of what this effect still owes.
    // oxlint-disable-next-line effecttsgo/unsafe-effect-type-assertion -- Alchemy states the middleware's Protocol as a requirement
    const runnable = program as Effect.Effect<number, never, never>;
    const exit = yield* Effect.exit(runnable);

    if (Exit.isSuccess(exit)) return 0;

    yield* Console.error(failureOf(exit.cause));

    return 1;
  });

/**
 * A Postgres connection from a URL, for the `paykit` binary: an
 * `@effect/sql-pg` pool opened on the command's scope and closed when it ends.
 *
 * Import it from `@potion.run/paykit/Cli` only in a Node or Bun process. A
 * Worker uses `Database/Postgres`, where the pool belongs to the request.
 *
 * @primitive
 */
export const connectPostgres = (url: string): Effect.Effect<SqlExecutor, never, Scope.Scope> =>
  Effect.gen(function* () {
    const SQL = yield* sqlPostgres();

    return postgresExecutor(yield* SQL.Postgres({ url: Redacted.make(url) }));
  });
