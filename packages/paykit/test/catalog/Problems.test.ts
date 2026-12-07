// A catalog author should learn every mistake at once, not one per deploy.
// `catalogProblems` is the same rules as `defineCatalog`, read to the end.
import { describe, expect, it } from "@alchemy.run/test";
import { catalogProblems, defineCatalog } from "../../src/Catalog.ts";
import { feature } from "../../src/Feature.ts";
import { plan } from "../../src/Plan.ts";
import { planItem } from "../../src/PlanItem.ts";
import { rawAllowance, rawFeature, rawTier } from "../support/Raw.ts";

const messages = feature({ id: "messages", name: "Messages" });
const ghost = feature({ id: "ghost", name: "Ghost" });

/** Four mistakes a deploy would otherwise report one at a time. */
const broken = {
  features: [messages, rawFeature({ id: "messages", name: "Messages, again" })],
  tiers: [
    rawTier({
      id: "free",
      grants: [rawAllowance(messages, { included: "unlimited", overage: "bill" })],
    }),
    rawTier({ id: "team", grants: [] }),
    rawTier({ id: "pro", grants: [rawAllowance(ghost, { included: 1 })] }),
  ],
};

const valid = {
  features: [messages],
  tiers: [plan({ id: "free", grants: [planItem(messages, { included: 100 })] })],
};

describe("catalog problems", () => {
  it("reports every rule the declaration breaks", () => {
    const problems = catalogProblems(broken);

    expect(problems.map((problem) => problem._tag)).toEqual([
      "CatalogDuplicateFeature",
      "CatalogUnlimitedOverage",
      "CatalogEmptyTier",
      "CatalogUnknownFeature",
    ]);
  });

  it("explains each one", () => {
    for (const problem of catalogProblems(broken)) {
      expect(problem.message.length).toBeGreaterThan(0);
    }
  });

  it("is the same order `defineCatalog` fails in", () => {
    const problems = catalogProblems(broken);
    const result = defineCatalog(broken);

    expect(result._tag).toBe("Failure");
    expect(result._tag === "Failure" ? result.failure._tag : undefined).toBe(problems[0]?._tag);
  });

  it("reports a valid catalog as no problems", () => {
    expect(catalogProblems(valid)).toEqual([]);
    expect(defineCatalog(valid)._tag).toBe("Success");
  });
});
