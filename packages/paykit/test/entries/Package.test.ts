// The two bugs this property reproduces, both of which shipped:
//
// 1. `import { Check } from "@potion.run/paykit"` dragged the deploy half in:
//    `BillingStack.resource` → `alchemy/Resource` → Alchemy's state layer →
//    `node:fs`, `node:crypto`, `@effect/platform-node`. A Worker could not
//    bundle the runtime entry at all.
// 2. An optional driver was imported at module load, so an entry that only
//    mentions a target failed with `ERR_MODULE_NOT_FOUND` before the layer was
//    ever built.
//
// So the property is over the export map: every entry stays inside its runtime
// (its statically loaded graph reaches no deploy or driver module), every entry
// loads, and every peer range admits the Effect the workspace runs.
import { describe, expect, it } from "@alchemy.run/test";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

/** The package root, from `test/entries`. */
const packageRoot = `${import.meta.dirname}/../..`;

/** A specifier only the deploy half, a Node process, or a worker may load. */
// `alchemy/RuntimeContext` is the execution context a Worker does have; the
// deploy-only modules are the ones that reach Alchemy’s state layer.
const forbidden: ReadonlyArray<RegExp> = [
  /^alchemy$/,
  /^alchemy\/(Provider|Resource|Stack|Secrets|Auth|State)$/,
  /^@effect\/platform-/,
  /^node:/,
  /^bun:/,
];

/** The entries that are allowed to reach them: the deploy half is the point. */
const deployEntries: ReadonlySet<string> = new Set(["./Deploy"]);

/** The entries that may reach a driver, because their whole job is one. */
const driverEntries: ReadonlySet<string> = new Set();

/** Every `import … from "x"` and `export … from "x"` in a module, in order. */
const staticSpecifiers = (source: string): ReadonlyArray<string> =>
  [
    ...source.matchAll(
      /^[ \t]*(?:import|export)([^\n]*?)from[ \t]+["']([^"']+)["']|^[ \t]*import[ \t]+["']([^"']+)["']/gm,
    ),
  ]
    // A type-only import is erased, so it cannot pull a runtime into the bundle.
    .filter((match) => !/^\s*type\b/.test(match[1] ?? ""))
    .map((match) => match[2] ?? match[3])
    .filter((specifier): specifier is string => specifier !== undefined);

/** The external specifiers a module's static graph reaches, and its local files. */
const graphOf = (fs: FileSystem.FileSystem, path: Path.Path, entry: string) =>
  Effect.gen(function* () {
    const specifiers = new Set<string>();
    const files = new Set<string>();
    const pending: Array<string> = [entry];

    while (pending.length > 0) {
      const file = pending.pop();

      if (file === undefined || files.has(file)) continue;
      files.add(file);

      const source = yield* fs.readFileString(file);

      for (const specifier of staticSpecifiers(source)) {
        if (specifier.startsWith(".")) {
          const target = path.resolve(path.dirname(file), specifier);
          // A specifier without an extension is a directory import in this
          // tree; both shapes end in `.ts` or `/index.ts`.
          pending.push(target.endsWith(".ts") ? target : `${target}/index.ts`);
          continue;
        }

        specifiers.add(specifier);
      }
    }

    return { specifiers, files };
  });

/** Whether one caret range admits one version, by semver's rules for `^`. */
const admits = (version: string, range: string): boolean => {
  if (!range.startsWith("^")) return version === range;
  const [major = 0, minor = 0, patch = 0] = version.split(".").map(Number);
  const [rangeMajor = 0, rangeMinor = 0, rangePatch = 0] = range.slice(1).split(".").map(Number);
  const upperMajor = rangeMajor === 0 ? 0 : rangeMajor + 1;
  const upperMinor = rangeMajor === 0 ? rangeMinor + 1 : 0;

  const atLeast =
    major > rangeMajor ||
    (major === rangeMajor && (minor > rangeMinor || (minor === rangeMinor && patch >= rangePatch)));

  const below =
    major < upperMajor || (major === upperMajor && (upperMajor === 0 ? minor < upperMinor : true));

  return atLeast && below;
};

const withFs = <A, E>(effect: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path>) =>
  effect.pipe(Effect.provide(NodeServices.layer));

describe("the published entries", () => {
  it.effect("resolve and load, so an entry cannot name a package it does not ship", () =>
    withFs(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const raw = yield* fs.readFileString(`${packageRoot}/package.json`);
        // SAFETY: package.json is JSON; only its `exports` keys are read.
        const manifest = JSON.parse(raw) as { readonly exports: Record<string, string> };

        const names = Object.keys(manifest.exports)
          .filter((name) => name !== "./package.json")
          .map((name) =>
            name === "." ? "@potion.run/paykit" : `@potion.run/paykit${name.slice(1)}`,
          );

        const failures: Array<string> = [];

        for (const name of names) {
          const loaded = yield* Effect.exit(Effect.tryPromise(() => import(name)));

          if (loaded._tag === "Failure") failures.push(name);
        }

        expect(failures).toEqual([]);
      }),
    ),
  );

  it.effect("stay inside their runtime: no entry but `Deploy` reaches the deploy half", () =>
    withFs(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const raw = yield* fs.readFileString(`${packageRoot}/package.json`);
        // SAFETY: package.json is JSON; only its `exports` map is read.
        const manifest = JSON.parse(raw) as { readonly exports: Record<string, string> };
        const offenders: Array<string> = [];

        for (const [name, target] of Object.entries(manifest.exports)) {
          if (name === "./package.json" || deployEntries.has(name)) continue;

          const graph = yield* graphOf(fs, path, path.resolve(packageRoot, target));

          const deployish = [...graph.specifiers].filter((specifier) =>
            forbidden.some((rule) => rule.test(specifier)),
          );

          if (driverEntries.has(name)) continue;

          if (deployish.length > 0) offenders.push(`${name}: ${deployish.join(", ")}`);
        }

        expect(offenders).toEqual([]);
      }),
    ),
  );

  it.effect("declares a peer range that admits the Effect the workspace runs", () =>
    withFs(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const raw = yield* fs.readFileString(`${packageRoot}/package.json`);
        const workspace = yield* fs.readFileString(`${packageRoot}/../../pnpm-workspace.yaml`);

        const installed = yield* fs.readFileString(
          `${packageRoot}/node_modules/effect/package.json`,
        );

        // SAFETY: package.json is JSON; only the peer entry is read.
        const manifest = JSON.parse(raw) as { readonly peerDependencies: Record<string, string> };
        // SAFETY: see above.
        const effect = JSON.parse(installed) as { readonly version: string };
        const range = /^\s*effect:\s*"([^"]+)"/m.exec(workspace)?.[1];

        // The manifest names the catalog; the catalog is what a publish turns
        // into the peer range a consumer installs against.
        expect(manifest.peerDependencies.effect).toBe("catalog:");
        expect(range).toBeDefined();
        expect(range === undefined ? false : admits(effect.version, range)).toBe(true);
      }),
    ),
  );
});
