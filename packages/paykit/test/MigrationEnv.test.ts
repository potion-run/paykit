// A deploy binds the migration Action's output into the host environment, and a
// Worker reads it to know the schema it depends on. The key is the deploy id
// plus `Migration`, sanitized the way Alchemy sanitizes every runtime key, so
// this pins the helper to Alchemy's own sanitizer instead of a second spelling.
import { expect, it } from "@alchemy.run/test";
import { sanitizeKey } from "alchemy/RuntimeContext";
import { migrationEnvKey, type MigrationEnv } from "../src/Env.ts";

it("binds the key Alchemy would bind", () => {
  for (const id of ["Billing", "billing", "billing-db", "a/b", "A_b", "x y"]) {
    expect(migrationEnvKey(id)).toBe(sanitizeKey(`${id}Migration`));
  }
});

it("types the env a deploy bound", () => {
  const env: MigrationEnv<"Billing"> = {
    BillingMigration: { applied: [], created: [], columns: [], indexes: [], extra: [] },
  };

  expect(env.BillingMigration.applied).toEqual([]);
});
