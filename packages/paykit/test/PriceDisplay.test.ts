import { describe, expect, it } from "@alchemy.run/test";
import { monthlyEquivalentOf, priceLabel } from "../src/Tier.ts";

describe("a price as a label", () => {
  it("formats minor units in their currency", () => {
    expect(priceLabel({ amount: 1_900, currency: "usd", interval: "month" })).toBe("$19.00");
    expect(priceLabel({ amount: 5, currency: "usd", interval: "month" })).toBe("$0.05");
    expect(priceLabel({ amount: 1_234, currency: "eur", interval: "annual" })).toBe("€12.34");
  });

  it("uses the currency's own minor-unit digits", () => {
    expect(priceLabel({ amount: 1_900, currency: "jpy", interval: "month" })).toBe("¥1,900");
    expect(priceLabel({ amount: 1_234, currency: "bhd", interval: "month" })).toMatch(
      /^BHD\s1\.234$/,
    );
  });

  it("renders a currency Intl refuses instead of throwing", () => {
    expect(priceLabel({ amount: 1_900, currency: "credits", interval: "month" })).toBe(
      "CREDITS 1900",
    );
  });
});

describe("a price's monthly equivalent", () => {
  it("leaves a monthly price unchanged", () => {
    expect(monthlyEquivalentOf({ amount: 1_900, currency: "usd", interval: "month" })).toBe(1_900);
  });

  it("divides an annual price by twelve and rounds to the minor unit", () => {
    expect(monthlyEquivalentOf({ amount: 24_000, currency: "usd", interval: "annual" })).toBe(
      2_000,
    );
    expect(monthlyEquivalentOf({ amount: 47_040, currency: "usd", interval: "annual" })).toBe(
      3_920,
    );
    expect(monthlyEquivalentOf({ amount: 19_000, currency: "usd", interval: "annual" })).toBe(
      1_583,
    );
  });
});
