// A definition error is read by whoever deployed it, through `Effect.orDie` —
// there is no handler to match the tag. So every one of them carries a
// sentence, the way `@alchemy.run/domain`'s `DefinitionError`s do, and the
// deploy says what is wrong instead of printing a tagged struct.
import { describe, expect, it } from "@alchemy.run/test";
import { CatalogError, CatalogInvalid, CatalogUnknownFeature } from "../../src/Catalog.ts";
import { ProviderCapabilityMissing } from "../../src/Payments.ts";
import { CatalogPriceMismatch, NoPurchasePath, ProviderDuplicate } from "../../src/Stack.ts";
import { VerifyMismatch } from "../../src/Verify.ts";

/** An error class, as a `Schema.Union` keeps it. */
interface ErrorClass {
  readonly name: string;
  readonly prototype: object;
}

/** The errors that carry the cause as a `message` field rather than a getter. */
const messageFields: ReadonlySet<string> = new Set([
  "CatalogInvalid",
  "PaymentDeclined",
  "ConformanceFailed",
]);

/** The member classes of a `Schema.Union`, for a test that walks all of them. */
const membersOf = (union: unknown): ReadonlyArray<ErrorClass> =>
  // SAFETY: a `Schema.Union` keeps its member classes on `members`; this reads their names and prototypes only.
  (union as { readonly members: ReadonlyArray<ErrorClass> }).members;

/** Whether an error explains itself in a sentence. */
const explained = (error: ErrorClass): boolean =>
  typeof Object.getOwnPropertyDescriptor(error.prototype, "message")?.get === "function" ||
  messageFields.has(error.name);

/** The members of `union` that would print a tagged struct instead of a sentence. */
const unexplained = (union: ReadonlyArray<ErrorClass>): ReadonlyArray<string> =>
  union.filter((error) => !explained(error)).map((error) => error.name);

describe("definition errors explain themselves", () => {
  it("names every catalog rule in one sentence", () => {
    expect(unexplained(membersOf(CatalogError))).toEqual([]);
  });

  it("names every standing mismatch and provider failure", () => {
    expect(unexplained(membersOf(VerifyMismatch))).toEqual([]);
    expect(unexplained([CatalogPriceMismatch, NoPurchasePath, ProviderDuplicate])).toEqual([]);
    expect(unexplained([ProviderCapabilityMissing])).toEqual([]);
  });

  it("builds the message from the error's own fields", () => {
    const error = new CatalogUnknownFeature({ tier: "pro", feature: "ghost" });

    expect(error.message).toBe("Plan 'pro' grants 'ghost', which the catalog never declares");
    expect(String(error)).toBe(
      "CatalogUnknownFeature: Plan 'pro' grants 'ghost', which the catalog never declares",
    );
  });

  it("keeps a schema failure's own message", () => {
    expect(String(new CatalogInvalid({ message: "plans.0.price: Expected number" }))).toBe(
      "CatalogInvalid: plans.0.price: Expected number",
    );
  });
});
