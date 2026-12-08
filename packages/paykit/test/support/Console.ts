import * as Console from "effect/Console";

/**
 * A `Console` that keeps every line a CLI writes, so a test can read its `--help`
 * instead of printing it. Only the four methods the help and error paths use are
 * real; a CLI that reaches another method gets a no-op.
 */
export const recordingConsole = (chunks: Array<string>): Console.Console => {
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
