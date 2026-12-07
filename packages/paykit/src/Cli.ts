import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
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

  paykit migrate --url <postgres://…> [--schema <name>]
      apply and converge the billing schema, the same work a deploy does

  paykit migrate --dry-run [--schema <name>]
      print the billing DDL and the shipped migration files

  paykit doctor --url <postgres://…> [--schema <name>]
      compare every read model with the event log it was built from

  paykit help
      this text
`;

/** A command the process understands, with the flags it read. */
type Command =
  | { readonly _tag: "migrate"; readonly dryRun: true; readonly schema: string | undefined }
  | {
      readonly _tag: "migrate";
      readonly dryRun: false;
      readonly url: string;
      readonly schema: string | undefined;
    }
  | { readonly _tag: "doctor"; readonly url: string; readonly schema: string | undefined };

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

  for (let index = 0; index < rest.length; index += 1) {
    const argument = rest[index];

    if (argument === "--dry-run") {
      dryRun = true;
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

  if (command === "migrate") {
    if (dryRun) {
      return Result.succeed({
        _tag: "command",
        command: { _tag: "migrate", dryRun: true, schema },
      });
    }

    if (url === undefined) {
      return Result.fail(
        new CliUsage({ message: "paykit migrate: --url is required, or use --dry-run" }),
      );
    }

    return Result.succeed({
      _tag: "command",
      command: { _tag: "migrate", dryRun: false, url, schema },
    });
  }

  if (command === "doctor") {
    if (url === undefined) {
      return Result.fail(new CliUsage({ message: "paykit doctor: --url is required" }));
    }

    return Result.succeed({ _tag: "command", command: { _tag: "doctor", url, schema } });
  }

  return Result.fail(new CliUsage({ message: `paykit: unknown command ${command}` }));
};

/** The one-line summary of a failure, for a process that has nowhere else to put it. */
const failureOf = (cause: Cause.Cause<unknown>): string => String(Cause.squash(cause));

const migrate = (sql: SqlExecutor, schema: string | undefined, io: CliIo) =>
  Effect.gen(function* () {
    const result = yield* sync(sql, schema === undefined ? {} : { schema });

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

const doctorOf = (sql: SqlExecutor, schema: string | undefined, io: CliIo) =>
  Effect.gen(function* () {
    const clock = yield* Clock.Clock;

    const log = SqlEventLog(sql, {
      now: () => clock.currentTimeMillisUnsafe(),
      ...(schema === undefined ? {} : { schema }),
    });

    const mismatches = yield* doctor(log);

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

const execute = (command: Command, io: CliIo) => {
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
        ? yield* migrate(sql, command.schema, io)
        : yield* doctorOf(sql, command.schema, io);
    }),
  );
};

/**
 * Run the `paykit` process: `migrate` applies and converges the billing schema,
 * `doctor` compares every read model with the event log it was built from.
 * Both answer a database URL; `migrate --dry-run` prints the DDL and the
 * shipped files without connecting.
 *
 * The exit code is the answer: `0` for success, `1` for drift or a failure the
 * command printed, `2` for a command line it could not read. Nothing throws: a
 * process that prints its own diagnosis is the whole point of these two
 * commands.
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
