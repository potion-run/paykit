import { describe, expect, it } from "@alchemy.run/test";
import * as Arbitrary from "effect/Arbitrary";
import * as Schema from "effect/Schema";
import { capacityOf, type JudgedFeature } from "../../src/Subscription/Allowance.verdict.ts";
import { ceilingOf } from "../../src/Subscription/Subscription.state.ts";
import { assertProperty } from "../support/Property.ts";

/**
 * A counted allowance as the catalog can write one: a count or `"unlimited"`,
 * the overage rule, and a cap only where `"bill"` allows one. The cap is not
 * generated on a `block` or an `allow` because the catalog refuses it there, so
 * the property stays inside the states a deploy can record.
 */
const AllowanceSpec = Schema.Struct({
  included: Schema.Union([
    Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 0, maximum: 200 }))),
    Schema.Literal("unlimited"),
  ]),
  overage: Schema.Literals(["block", "bill", "allow"]),
  cap: Schema.optionalKey(
    Schema.Int.pipe(Schema.check(Schema.isBetween({ minimum: 1, maximum: 100 }))),
  ),
});

type AllowanceSpec = typeof AllowanceSpec.Type;

/** Whether the catalog can express this pair at all. */
const expressible = (spec: AllowanceSpec): boolean =>
  spec.included === "unlimited" ? spec.overage === "allow" : true;

/** The allowance the page reads, with the cap only where it is meaningful. */
const allowanceOf = (spec: AllowanceSpec) => ({
  included: spec.included,
  overage: spec.overage,
  ...(spec.overage === "bill" && spec.cap !== undefined ? { cap: spec.cap } : {}),
});

/** The same allowance as the spend path judges it at the start of a period. */
const featureOf = (spec: AllowanceSpec): JudgedFeature => ({
  overage: spec.overage,
  included: spec.included,
  ...(spec.overage === "bill" && spec.cap !== undefined ? { cap: spec.cap } : {}),
  remaining: spec.included === "unlimited" ? null : spec.included,
  carried: 0,
  used: 0,
  reserved: 0,
  billed: 0,
});

const allows = (feature: JudgedFeature, amount: number): boolean =>
  capacityOf({ standing: "good", feature, ask: { amount } })._tag === "Allowed";

describe("a page's ceiling is the spend path's ceiling", () => {
  it.effect("refuses the unit past the ceiling it renders, and allows the ceiling", () => {
    const spec = Arbitrary.schema(AllowanceSpec);

    return assertProperty(spec, (generated) => {
      if (!expressible(generated)) return true;

      const ceiling = ceilingOf(allowanceOf(generated));
      const feature = featureOf(generated);

      // No ceiling on the page means the spend path never refuses a counted
      // unit: `"allow"` keeps granting and an uncapped `"bill"` keeps billing.
      if (ceiling === null) return allows(feature, 1_000);

      return allows(feature, ceiling) && !allows(feature, ceiling + 1);
    });
  });

  it.effect("never renders a ceiling below the included count", () => {
    const spec = Arbitrary.schema(AllowanceSpec);

    return assertProperty(spec, (generated) => {
      const ceiling = ceilingOf(allowanceOf(generated));

      return (
        ceiling === null || generated.included === "unlimited" || ceiling >= generated.included
      );
    });
  });
});

describe("the catalog's own states", () => {
  it("lets a blocking allowance run out at its included count", () => {
    expect(ceilingOf({ included: 2, overage: "block" })).toBe(2);
  });

  it("bills past the included count until the cap, then stops", () => {
    const allowance = { included: 10, overage: "bill" as const, cap: 5 };

    expect(ceilingOf(allowance)).toBe(15);
    expect(allows(featureOf({ ...allowance, included: 10 }), 15)).toBe(true);
    expect(allows(featureOf({ ...allowance, included: 10 }), 16)).toBe(false);
  });
});
