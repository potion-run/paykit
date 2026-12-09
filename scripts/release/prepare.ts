/**
 * Prepare a release: bump the shared version, write the notes, commit, tag.
 *
 * Publishing is not here. `.github/workflows/publish.yaml` starts from the tag
 * this leaves behind, and even there CI only *stages* the tarballs: a maintainer
 * approves them with 2FA. So the tag is the only second key, and this script
 * does not push it — the commit and the tag land locally so the diff can be read
 * before `git push origin main --follow-tags` makes them the release.
 *
 * Usage: `node scripts/release/prepare.ts patch|minor|major|x.y.z`
 */
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Config from "effect/Config";
import * as Console from "effect/Console";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Stream from "effect/Stream";

/** A child that exited non-zero, carrying what it said so the cause is readable. */
class CommandFailed extends Data.TaggedError("CommandFailed")<{
  readonly message: string;
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly exitCode: number;
  readonly stderr: string;
}> {}

/** A release commit must be the only change in the tree, so the tag names it alone. */
class DirtyWorkingTree extends Data.TaggedError("DirtyWorkingTree")<{
  readonly message: string;
}> {}

/** The tag ruleset allows an admin to create a tag on `main`; a branch is not a release. */
class NotOnMain extends Data.TaggedError("NotOnMain")<{
  readonly message: string;
}> {}

/** `bump.ts` owns the version arithmetic; if its answer cannot be read, nothing is tagged. */
class UnreadableVersion extends Data.TaggedError("UnreadableVersion")<{
  readonly message: string;
  readonly stdout: string;
}> {}

const run = Effect.fn("Release.run")(function* (
  command: string,
  args: ReadonlyArray<string>,
  options?: { readonly cwd?: string; readonly env?: Record<string, string> },
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

  return yield* Effect.scoped(
    Effect.gen(function* () {
      const handle = yield* spawner.spawn(
        ChildProcess.make(command, [...args], {
          stdout: "pipe",
          stderr: "pipe",
          ...(options?.cwd === undefined ? {} : { cwd: options.cwd }),
          // `extendEnv` merges rather than replaces, so a child still sees
          // `PATH` and whatever the ConfigProvider supplied.
          ...(options?.env === undefined ? {} : { env: options.env, extendEnv: true }),
        }),
      );

      const [stdout, stderr, exitCode] = yield* Effect.all(
        [
          handle.stdout.pipe(Stream.decodeText(), Stream.mkString),
          handle.stderr.pipe(Stream.decodeText(), Stream.mkString),
          handle.exitCode,
        ],
        { concurrency: "unbounded" },
      );

      return { stdout, stderr, exitCode: Number(exitCode) };
    }),
  );
});

const git = Effect.fn("Release.git")(function* (root: string, args: ReadonlyArray<string>) {
  return yield* run("git", args, { cwd: root });
});

const requireGit = Effect.fn("Release.requireGit")(function* (
  root: string,
  args: ReadonlyArray<string>,
) {
  const result = yield* git(root, args);

  if (result.exitCode !== 0) {
    return yield* new CommandFailed({
      message: `git ${args.join(" ")} failed: ${result.stderr.trim()}`,
      command: "git",
      args,
      exitCode: result.exitCode,
      stderr: result.stderr,
    });
  }

  return result;
});

/** Runs a sibling release script through the same `node` that runs this one. */
const releaseScript = Effect.fn("Release.script")(function* (
  root: string,
  script: string,
  args: ReadonlyArray<string>,
  env?: Record<string, string>,
) {
  const path = yield* Path.Path;
  const file = path.join(root, "scripts", "release", script);
  const result = yield* run(process.execPath, [file, ...args], { cwd: root, env });

  if (result.exitCode !== 0) {
    return yield* new CommandFailed({
      message: `${script} failed: ${result.stderr.trim()}`,
      command: process.execPath,
      args: [file, ...args],
      exitCode: result.exitCode,
      stderr: result.stderr,
    });
  }

  return result;
});

const prepare = Effect.fn("Release.prepare")(function* (input: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = path.resolve(import.meta.dirname, "../..");

  const status = yield* requireGit(root, ["status", "--porcelain"]);

  if (status.stdout.trim() !== "") {
    return yield* new DirtyWorkingTree({
      message:
        "the working tree has uncommitted changes; commit or stash them, so the release commit is the only change the tag names",
    });
  }

  const branch = yield* requireGit(root, ["rev-parse", "--abbrev-ref", "HEAD"]);
  const name = branch.stdout.trim();

  if (name !== "main") {
    return yield* new NotOnMain({
      message: `releases are cut from main, and this is "${name}"; publish.yaml only accepts a tag on main`,
    });
  }

  const repo = yield* Config.String("PAYKIT_REPO").pipe(Config.withDefault("potion-run/paykit"));

  // `bump.ts` prints `version=…` on stdout and its human log on stderr.
  const bumped = yield* releaseScript(root, "bump.ts", [input]);
  const version = /^version=(.+)$/m.exec(bumped.stdout)?.[1]?.trim();

  if (version === undefined) {
    return yield* new UnreadableVersion({
      message: "bump.ts did not report `version=…`; nothing was committed or tagged",
      stdout: bumped.stdout,
    });
  }

  const tag = `v${version}`;

  // The notes cover main up to HEAD, and name the tag they are about to be
  // published as: the release commit below is not part of its own changelog.
  yield* releaseScript(root, "release-notes.ts", [tag], { PAYKIT_REPO: repo });

  const manifests = (yield* fs.readDirectory(path.join(root, "packages")))
    .map((entry) => path.join("packages", entry, "package.json"))
    .sort();

  yield* requireGit(root, ["add", "--", ...manifests, "CHANGELOG.md"]);

  // A version that is already current rewrites the same bytes, so there is
  // nothing to commit and the tag step below is a no-op too.
  const staged = yield* git(root, ["diff", "--cached", "--quiet"]);

  if (staged.exitCode !== 0) {
    yield* requireGit(root, ["commit", "-m", `chore(release): ${version}`]);
  }

  const existing = yield* git(root, ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`]);

  if (existing.exitCode !== 0) {
    yield* requireGit(root, ["tag", "-a", tag, "-m", `Release ${tag}`]);
  }

  yield* Console.log(
    [
      "",
      `${tag} is committed and tagged locally. Pushing it is the release:`,
      "",
      "  git push origin main --follow-tags",
      "",
      `publish.yaml then runs the gates, packs the three tarballs and stages them on npm.`,
      "Approve them with 2FA at https://www.npmjs.com/settings/~/staged-packages",
      `(actions: https://github.com/${repo}/actions)`,
      "",
    ].join("\n"),
  );

  return version;
});

const input = process.argv[2];

if (input === undefined) {
  console.error("usage: prepare.ts patch|minor|major|x.y.z");
  process.exit(1);
}

prepare(input).pipe(Effect.provide(NodeServices.layer), NodeRuntime.runMain);
