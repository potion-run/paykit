import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import {
  Allowances,
  isFlagGrant,
  isQuantityGrant,
  pricingOf,
  type Allowance,
} from "./Allowance.ts";
import {
  CreditRateCards,
  Feature,
  type FeatureId,
  type FeatureKind,
  RateCard,
  cardFromRates,
} from "./Feature.ts";
import type { Plan } from "./Plan.ts";
import { currencyOfPricing, unitsOf, type Pricing } from "./Pricing.ts";
import {
  CreditsExpire,
  INITIAL_PLAN_VERSION,
  Price,
  Tier,
  priceFor,
  type PlanVersion,
  type TierId,
  type TierKind,
  type TopUpTerms,
} from "./Tier.ts";

/**
 * The deploy-time catalog: every declared feature and every purchasable tier.
 * It is plain data, so it serializes into stack state and a runtime layer
 * without functions hiding in it. It is not an Alchemy `Resource` on purpose:
 * `BillingStack` is the resource, and the catalog is its validated desired
 * state.
 */
export const Catalog = Schema.Struct({
  features: Schema.Array(Feature),
  tiers: Schema.Array(Tier),
});

export type Catalog = typeof Catalog.Type;

/** A catalog as an author writes it. */
export interface CatalogInput {
  readonly features: ReadonlyArray<Feature>;
  /** The internal spelling; `plans` is the public alias. */
  readonly tiers?: ReadonlyArray<Tier>;
  /** The public plan list. One of `plans` or `tiers` is required. */
  readonly plans?: ReadonlyArray<Plan>;
}

/** The plans a declaration states, under either the public or internal key. */
type DeclaredPlans<C> =
  | (C extends { readonly plans: readonly (infer P)[] } ? P : never)
  | (C extends { readonly tiers: readonly (infer P)[] } ? P : never);

/** The features a declaration states. */
type DeclaredFeatures<C> = C extends { readonly features: readonly (infer F)[] } ? F : never;

/** The ids in a union of declarations that carry an `id`. */
type PlanIdIn<D> = D extends { readonly id: infer Id extends string }
  ? Id extends TierId & (infer Literal extends string)
    ? Literal
    : Id
  : never;

/** A feature id with its brand stripped back to the literal a catalog states. */
type FeatureIdIn<D> = D extends { readonly id: infer Id extends string }
  ? Id extends FeatureId & (infer Literal extends string)
    ? Literal
    : Id
  : never;

/** A plan declaration whose id is the literal the catalog states. */
type PlanDeclaration<D> = D extends unknown ? Omit<D, "id"> & { readonly id: PlanIdIn<D> } : never;

/** A feature declaration whose id is the literal the catalog states. */
type FeatureDeclaration<D> = D extends unknown
  ? Omit<D, "id"> & { readonly id: FeatureIdIn<D> }
  : never;

/**
 * A catalog declaration with its literal ids kept. It is a type view of the
 * value an author writes, not the decoded `Catalog`: an `as const` catalog
 * keeps `"pro"` and `"messages"` here where a decoded one has branded
 * strings.
 *
 * ### Reading a catalog's literals
 * **Example:** The plans and features an `as const` catalog declares
 * ```typescript
 * const catalog = {
 *   features: [messages],
 *   plans: [free, pro],
 * } as const satisfies CatalogInput;
 *
 * type Plans = CatalogOf<typeof catalog>["tiers"];
 * type Features = CatalogOf<typeof catalog>["features"];
 * ```
 *
 * @primitive
 */
export type CatalogOf<C> = {
  readonly features: ReadonlyArray<FeatureDeclaration<DeclaredFeatures<C>>>;
  readonly tiers: ReadonlyArray<PlanDeclaration<DeclaredPlans<C>>>;
};

/**
 * Every plan id a catalog declaration states, as a union: `"free" | "pro"` for
 * an `as const` catalog whose plans carry those ids. It is the type a plan
 * selector, a CLI flag or a checkout endpoint can take instead of a hand-kept
 * string list.
 *
 * ### Typing a plan selector
 * **Example:** A parameter that only accepts a declared plan
 * ```typescript
 * const catalog = {
 *   features: [messages],
 *   plans: [free, pro],
 * } as const satisfies CatalogInput;
 *
 * type PlanId = PlanIdOf<typeof catalog>; // "free" | "pro"
 * const current = (id: PlanId) => planOf(catalog, id);
 * ```
 *
 * @primitive
 */
export type PlanIdOf<C> = PlanIdIn<CatalogOf<C>["tiers"][number]>;

/**
 * Every feature id a catalog declaration states, as a union: `"messages" |
 * "ai"` for an `as const` catalog that declares both. It is the same literal
 * view {@link PlanIdOf} gives plans, for the other half of the catalog.
 *
 * ### Typing a feature selector
 * **Example:** A parameter that only accepts a declared feature
 * ```typescript
 * const catalog = {
 *   features: [messages, ai],
 *   plans: [free, pro],
 * } as const satisfies CatalogInput;
 *
 * type FeatureId = FeatureIdOf<typeof catalog>; // "messages" | "ai"
 * ```
 *
 * @primitive
 */
export type FeatureIdOf<C> = FeatureIdIn<CatalogOf<C>["features"][number]>;

/** The same feature id was declared twice. */
export class CatalogDuplicateFeature extends Schema.TaggedError<CatalogDuplicateFeature>()(
  "CatalogDuplicateFeature",
  { feature: Schema.String },
) {
  override get message() {
    return `Two features are declared with the id '${this.feature}'`;
  }
}

/** The same tier id was declared twice. */
export class CatalogDuplicateTier extends Schema.TaggedError<CatalogDuplicateTier>()(
  "CatalogDuplicateTier",
  { tier: Schema.String },
) {
  override get message() {
    return `Two plans are declared with the id '${this.tier}'`;
  }
}

/** A tier quotes the same feature twice. */
export class CatalogDuplicateAllowance extends Schema.TaggedError<CatalogDuplicateAllowance>()(
  "CatalogDuplicateAllowance",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' grants '${this.feature}' twice`;
  }
}

/** A tier grants a feature the catalog never declared. */
export class CatalogUnknownFeature extends Schema.TaggedError<CatalogUnknownFeature>()(
  "CatalogUnknownFeature",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' grants '${this.feature}', which the catalog never declares`;
  }
}

/** A tier with no grants could never activate, so it is refused at deploy. */
export class CatalogEmptyTier extends Schema.TaggedError<CatalogEmptyTier>()("CatalogEmptyTier", {
  tier: Schema.String,
}) {
  override get message() {
    return `Plan '${this.tier}' grants no features, so it could never activate`;
  }
}

/**
 * An unlimited allowance names an overage. Past an allowance that never runs
 * out there is nothing to block and nothing to bill, so `block` or `bill`
 * beside `included: "unlimited"` is a contradiction the deploy refuses rather
 * than a rule `decide` has to interpret.
 */
export class CatalogUnlimitedOverage extends Schema.TaggedError<CatalogUnlimitedOverage>()(
  "CatalogUnlimitedOverage",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' gives '${this.feature}' an unlimited allowance and an overage; past an allowance that never runs out there is nothing to block or to bill`;
  }
}

/**
 * A flag was granted with a count. A `kind: "flag"` feature is on or off, so
 * its allowance is `included: 1` with `overage: "allow"` and `resets: "never"`
 * — the shape `grant()` writes. Anything else describes a counter that does
 * not exist, so the deploy refuses it rather than leaving `decide` to
 * interpret it.
 */
export class CatalogFlagNotGranted extends Schema.TaggedError<CatalogFlagNotGranted>()(
  "CatalogFlagNotGranted",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' counts the flag '${this.feature}'; a flag is granted with grant(), not with an included amount`;
  }
}

/**
 * A metered feature was granted with `grant()`. A flag grant is "granted, not
 * counted"; beside a feature that is counted it would silently stop recording
 * usage, so the deploy refuses it.
 */
export class CatalogFlagOnMetered extends Schema.TaggedError<CatalogFlagOnMetered>()(
  "CatalogFlagOnMetered",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' grants '${this.feature}' with grant(), but it is a counted feature; a flag grant would silently stop recording usage`;
  }
}

/**
 * A flag was told to carry its unspent allowance. A flag has no counter, so
 * there is nothing to carry: the setting would be a silent no-op.
 */
export class CatalogCarryOverOnFlag extends Schema.TaggedError<CatalogCarryOverOnFlag>()(
  "CatalogCarryOverOnFlag",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' gives the flag '${this.feature}' a carryOver; a flag has no counter to carry`;
  }
}

/**
 * `carryOver` on an allowance that never resets. There is no boundary for the
 * carry to happen at, so the setting would be a silent no-op; the deploy
 * refuses it instead of recording a field that does nothing.
 */
export class CatalogCarryOverNeverResets extends Schema.TaggedError<CatalogCarryOverNeverResets>()(
  "CatalogCarryOverNeverResets",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' carries '${this.feature}' over but never resets it, so there is no boundary to carry at`;
  }
}

/**
 * A credit-priced feature has no rate for the default dimension. Every rate
 * card needs a `"default"`, or a caller that names no dimension cannot be
 * priced at all.
 */
export class CatalogCreditRateMissing extends Schema.TaggedError<CatalogCreditRateMissing>()(
  "CatalogCreditRateMissing",
  { feature: Schema.String },
) {
  override get message() {
    return `Feature '${this.feature}' is priced in credits but states no "default" rate`;
  }
}

/** A rate that is not a positive integer of credits per unit. */
export class CatalogCreditRateInvalid extends Schema.TaggedError<CatalogCreditRateInvalid>()(
  "CatalogCreditRateInvalid",
  { feature: Schema.String, dimension: Schema.String },
) {
  override get message() {
    return `Feature '${this.feature}' prices its '${this.dimension}' dimension with a rate that is not a positive integer of credits`;
  }
}

/**
 * A tier grants an allowance for a feature priced in credits. A pool and a
 * counter cannot both be the answer to "how much is left", so the allowance is
 * refused rather than silently shadowed.
 */
export class CatalogCreditFeatureHasAllowance extends Schema.TaggedError<CatalogCreditFeatureHasAllowance>()(
  "CatalogCreditFeatureHasAllowance",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' grants '${this.feature}' an allowance, but the feature is priced in credits; a pool and an allowance cannot both say how much is left`;
  }
}

/** A `kind: "flag"` feature declared a rate card. A flag has nothing to spend. */
export class CatalogCreditRatesOnFlag extends Schema.TaggedError<CatalogCreditRatesOnFlag>()(
  "CatalogCreditRatesOnFlag",
  { feature: Schema.String },
) {
  override get message() {
    return `Feature '${this.feature}' is a flag and cannot be priced in credits; a flag has nothing to spend`;
  }
}

/**
 * A tier states an impossible credit grant: a negative pool, or an expiry for
 * credits it never grants.
 */
export class CatalogCreditGrantInvalid extends Schema.TaggedError<CatalogCreditGrantInvalid>()(
  "CatalogCreditGrantInvalid",
  { tier: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' grants credits it cannot: a negative pool, or an expiry for credits it never grants`;
  }
}

/**
 * A cap was stated where nothing is billed. On `"block"` an allowance already
 * stops at `included`, and on `"allow"` past it is never billed, so a cap would
 * be a number with no effect — including beside `"unlimited"`, which defaults
 * to `"allow"`.
 */
export class CatalogCapWithoutBilling extends Schema.TaggedError<CatalogCapWithoutBilling>()(
  "CatalogCapWithoutBilling",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' caps '${this.feature}' where nothing is billed, so the cap would never take effect`;
  }
}

/**
 * A one-off tier grants a feature. A pack sells credits, not a standing, so the
 * allowance would describe an entitlement nothing activates.
 */
export class CatalogOneOffGrant extends Schema.TaggedError<CatalogOneOffGrant>()(
  "CatalogOneOffGrant",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Pack '${this.tier}' grants '${this.feature}'; a pack sells credits, not a standing`;
  }
}

/** A one-off tier that sells no credits, or a negative number of them. */
export class CatalogOneOffCredits extends Schema.TaggedError<CatalogOneOffCredits>()(
  "CatalogOneOffCredits",
  { tier: Schema.String },
) {
  override get message() {
    return `Pack '${this.tier}' sells no credits; a pack needs a positive credit count`;
  }
}

/**
 * A one-off tier's credits expire at a period close. A pack is bought ahead of
 * any period, so a close must not wipe it.
 */
export class CatalogOneOffCreditsExpire extends Schema.TaggedError<CatalogOneOffCreditsExpire>()(
  "CatalogOneOffCreditsExpire",
  { tier: Schema.String },
) {
  override get message() {
    return `Pack '${this.tier}' expires its credits at a period close, but a pack is bought ahead of any period`;
  }
}

/** A one-off tier with no price could not be bought. */
export class CatalogOneOffWithoutPrice extends Schema.TaggedError<CatalogOneOffWithoutPrice>()(
  "CatalogOneOffWithoutPrice",
  { tier: Schema.String },
) {
  override get message() {
    return `Pack '${this.tier}' states no price, so it could not be bought`;
  }
}

/**
 * A one-off pack states a top-up threshold. A pack has no standing, so there is
 * no spend for the threshold to observe; the field would never be read.
 */
export class CatalogTopUpOnPack extends Schema.TaggedError<CatalogTopUpOnPack>()(
  "CatalogTopUpOnPack",
  { tier: Schema.String },
) {
  override get message() {
    return `Pack '${this.tier}' declares a top-up threshold, but a pack has no standing for it to observe`;
  }
}

/**
 * A tier's top-up line names a pack the catalog does not sell. It is a refusal
 * rather than a deferred failure because the deploy is the last place the name
 * can be checked against the catalog it came from.
 */
export class CatalogUnknownTopUpPack extends Schema.TaggedError<CatalogUnknownTopUpPack>()(
  "CatalogUnknownTopUpPack",
  { tier: Schema.String, pack: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' tops up with the pack '${this.pack}', which the catalog does not sell`;
  }
}

/**
 * A tier's top-up line states a retry budget that cannot be waited out. A zero
 * `every` would schedule every rung at the failure's own instant, which is a
 * loop against a provider rather than a retry.
 */
export class CatalogTopUpRetryInvalid extends Schema.TaggedError<CatalogTopUpRetryInvalid>()(
  "CatalogTopUpRetryInvalid",
  { tier: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' states a top-up retry that cannot be waited out; every retry needs a positive interval`;
  }
}

/** A unit price where nothing is billed. A unit price only prices an overage. */
export class CatalogUnitPriceWithoutBilling extends Schema.TaggedError<CatalogUnitPriceWithoutBilling>()(
  "CatalogUnitPriceWithoutBilling",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' prices '${this.feature}' per unit where nothing is billed; a unit price only prices an overage`;
  }
}

/** A money cap without a unit price. A ceiling in money needs a price to count it. */
export class CatalogMoneyCapWithoutUnitPrice extends Schema.TaggedError<CatalogMoneyCapWithoutUnitPrice>()(
  "CatalogMoneyCapWithoutUnitPrice",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' caps '${this.feature}' in money with no unit price to count it`;
  }
}

/**
 * A tier's postpaid prices do not agree on a currency, or disagree with the
 * tier's own price. One standing has one currency, so the bill cannot mix.
 */
export class CatalogUnitPriceCurrency extends Schema.TaggedError<CatalogUnitPriceCurrency>()(
  "CatalogUnitPriceCurrency",
  { tier: Schema.String, currency: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' prices its overages in '${this.currency}', which disagrees with its own price`;
  }
}

/** A price was stated where nothing is billed: only `overage: "bill"` prices units. */
export class CatalogPricingWithoutBilling extends Schema.TaggedError<CatalogPricingWithoutBilling>()(
  "CatalogPricingWithoutBilling",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' prices '${this.feature}' where nothing is billed; only overage: "bill" prices units`;
  }
}

/** An allowance stated both a one-rate price and a banded pricing. */
export class CatalogPricingConflict extends Schema.TaggedError<CatalogPricingConflict>()(
  "CatalogPricingConflict",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' states both a unit price and a banded pricing for '${this.feature}'`;
  }
}

/** A banded pricing's bands are empty, out of order, or do not end at `"inf"`. */
export class CatalogPricingBand extends Schema.TaggedError<CatalogPricingBand>()(
  "CatalogPricingBand",
  { tier: Schema.String, feature: Schema.String, band: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' prices '${this.feature}' with the band '${this.band}', which is empty, out of order, or does not end at "inf"`;
  }
}

/** A banded pricing's rates rise as volume grows, so a volume price is not a discount. */
export class CatalogVolumeRateRises extends Schema.TaggedError<CatalogVolumeRateRises>()(
  "CatalogVolumeRateRises",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' prices '${this.feature}' by volume with rates that rise as the volume grows, so the larger bill is never the cheaper one`;
  }
}

/** A pricing bills in a currency the tier's price does not. */
export class CatalogPricingCurrency extends Schema.TaggedError<CatalogPricingCurrency>()(
  "CatalogPricingCurrency",
  { tier: Schema.String, currency: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' prices in '${this.currency}', which its own price never states`;
  }
}

/** A feature declared both a rate map and a rate card. */
export class CatalogRateCardConflict extends Schema.TaggedError<CatalogRateCardConflict>()(
  "CatalogRateCardConflict",
  { feature: Schema.String },
) {
  override get message() {
    return `Feature '${this.feature}' declares both a rate map and a rate card`;
  }
}

/** A rate card on a flag, which has nothing to spend. */
export class CatalogRateCardOnFlag extends Schema.TaggedError<CatalogRateCardOnFlag>()(
  "CatalogRateCardOnFlag",
  { feature: Schema.String },
) {
  override get message() {
    return `Feature '${this.feature}' is a flag and cannot carry a rate card`;
  }
}

/** A tier overrides a feature's rate card, but the feature is not credit-priced. */
export class CatalogRateCardOverride extends Schema.TaggedError<CatalogRateCardOverride>()(
  "CatalogRateCardOverride",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' overrides the rate card for '${this.feature}', which the catalog does not price in credits`;
  }
}

/** A rate card states a rate that is not a positive integer. */
export class CatalogRateInvalid extends Schema.TaggedError<CatalogRateInvalid>()(
  "CatalogRateInvalid",
  { feature: Schema.String, dimension: Schema.String },
) {
  override get message() {
    return `Feature '${this.feature}' prices its '${this.dimension}' dimension with a rate that is not a positive integer of credits`;
  }
}

/** A carry cap or window was stated without `carryOver`. */
export class CatalogCarryWithoutCarry extends Schema.TaggedError<CatalogCarryWithoutCarry>()(
  "CatalogCarryWithoutCarry",
  { tier: Schema.String, feature: Schema.String, field: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' states ${this.field} on '${this.feature}' without carryOver`;
  }
}

/** `resetEvery` beside `resets: "never"`, which has no boundary to count. */
export class CatalogResetEveryNever extends Schema.TaggedError<CatalogResetEveryNever>()(
  "CatalogResetEveryNever",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' counts resetEvery on '${this.feature}', which never resets`;
  }
}

/** A variant names a base tier the catalog never declares. */
export class CatalogUnknownVariant extends Schema.TaggedError<CatalogUnknownVariant>()(
  "CatalogUnknownVariant",
  { tier: Schema.String, variantOf: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' is a variant of '${this.variantOf}', which the catalog never declares`;
  }
}

/** A variant's base chain returns to itself. */
export class CatalogVariantCycle extends Schema.TaggedError<CatalogVariantCycle>()(
  "CatalogVariantCycle",
  { tier: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' is a variant whose base chain returns to itself`;
  }
}

/** A tier states `customize` without naming a base tier. */
export class CatalogCustomizeWithoutVariant extends Schema.TaggedError<CatalogCustomizeWithoutVariant>()(
  "CatalogCustomizeWithoutVariant",
  { tier: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' states customize without naming the plan it customizes`;
  }
}

/** A one-off pack declares a variant; a pack has no base to customize. */
export class CatalogVariantOnPack extends Schema.TaggedError<CatalogVariantOnPack>()(
  "CatalogVariantOnPack",
  { tier: Schema.String },
) {
  override get message() {
    return `Pack '${this.tier}' declares a variant, but a pack has no base to customize`;
  }
}

/** An additional currency repeats the base currency or another entry. */
export class CatalogAdditionalCurrency extends Schema.TaggedError<CatalogAdditionalCurrency>()(
  "CatalogAdditionalCurrency",
  { tier: Schema.String, currency: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' states '${this.currency}' as an additional currency twice, or repeats its base currency`;
  }
}

/** A rate card on a non-consumable feature, which is priced as a quantity. */
export class CatalogRateCardOnQuantity extends Schema.TaggedError<CatalogRateCardOnQuantity>()(
  "CatalogRateCardOnQuantity",
  { feature: Schema.String },
) {
  override get message() {
    return `Feature '${this.feature}' is a quantity and cannot carry a rate card`;
  }
}

/** A non-consumable feature granted with a metered or flag allowance, or the reverse. */
export class CatalogQuantityKind extends Schema.TaggedError<CatalogQuantityKind>()(
  "CatalogQuantityKind",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' grants the quantity '${this.feature}' as a metered or flag allowance; a quantity is granted with its included count`;
  }
}

/** A quantity's included amount must be a count; "unlimited" has no quantity to set. */
export class CatalogQuantityIncluded extends Schema.TaggedError<CatalogQuantityIncluded>()(
  "CatalogQuantityIncluded",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' gives the quantity '${this.feature}' an unlimited included amount; a quantity is a count`;
  }
}

/** A quantity never resets, so a reset schedule on one is a silent no-op. */
export class CatalogQuantityResets extends Schema.TaggedError<CatalogQuantityResets>()(
  "CatalogQuantityResets",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' resets the quantity '${this.feature}', which never resets`;
  }
}

/** A field that only a metered allowance uses was stated on a quantity. */
export class CatalogQuantityField extends Schema.TaggedError<CatalogQuantityField>()(
  "CatalogQuantityField",
  { tier: Schema.String, feature: Schema.String, field: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' states ${this.field} on the quantity '${this.feature}', which only a metered allowance reads`;
  }
}

/** A quantity is priced per seat, not by a graduated or volume ladder. */
export class CatalogQuantityPricing extends Schema.TaggedError<CatalogQuantityPricing>()(
  "CatalogQuantityPricing",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' prices the quantity '${this.feature}' by a ladder; a quantity is priced per seat`;
  }
}

/** A billable quantity states no price, so additional seats would be free. */
export class CatalogQuantityWithoutPrice extends Schema.TaggedError<CatalogQuantityWithoutPrice>()(
  "CatalogQuantityWithoutPrice",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' bills extra '${this.feature}' with no price, so additional seats would be free`;
  }
}

/** A quantity cap below the free grant would make the grant unreachable. */
export class CatalogQuantityCap extends Schema.TaggedError<CatalogQuantityCap>()(
  "CatalogQuantityCap",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' caps '${this.feature}' below its free grant, so the grant is unreachable`;
  }
}

/** A proration rule on a metered allowance, which is billed by usage. */
export class CatalogProrateOnMetered extends Schema.TaggedError<CatalogProrateOnMetered>()(
  "CatalogProrateOnMetered",
  { tier: Schema.String, feature: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' prorates '${this.feature}', which is billed by usage`;
  }
}

/** A one-off pack asks to be custom; a pack grants no allowance to make bespoke. */
export class CatalogCustomPack extends Schema.TaggedError<CatalogCustomPack>()(
  "CatalogCustomPack",
  { tier: Schema.String },
) {
  override get message() {
    return `Pack '${this.tier}' asks to be customized, but a pack grants no allowance to make bespoke`;
  }
}

/**
 * A plan claims to be both an add-on and its group's default. An add-on stacks
 * beside every group and fills no slot, so it can never be the plan a
 * cancellation falls back to (ADR 0043).
 */
export class CatalogDefaultOnAddOn extends Schema.TaggedError<CatalogDefaultOnAddOn>()(
  "CatalogDefaultOnAddOn",
  { tier: Schema.String },
) {
  override get message() {
    return `Plan '${this.tier}' is both an add-on and its group's default; an add-on fills no slot to fall back to`;
  }
}

/** A value that does not satisfy the catalog schema, with its path in `message`. */
export class CatalogInvalid extends Schema.TaggedError<CatalogInvalid>()("CatalogInvalid", {
  message: Schema.String,
}) {}

/** Every way `catalog()` can refuse, as one tagged union. */
export const CatalogError = Schema.Union([
  CatalogDuplicateFeature,
  CatalogDuplicateTier,
  CatalogDuplicateAllowance,
  CatalogUnknownFeature,
  CatalogEmptyTier,
  CatalogUnlimitedOverage,
  CatalogFlagNotGranted,
  CatalogFlagOnMetered,
  CatalogCarryOverOnFlag,
  CatalogCarryOverNeverResets,
  CatalogCreditRateMissing,
  CatalogCreditRateInvalid,
  CatalogCreditFeatureHasAllowance,
  CatalogCreditRatesOnFlag,
  CatalogCreditGrantInvalid,
  CatalogCapWithoutBilling,
  CatalogOneOffGrant,
  CatalogOneOffCredits,
  CatalogOneOffCreditsExpire,
  CatalogOneOffWithoutPrice,
  CatalogTopUpOnPack,
  CatalogUnknownTopUpPack,
  CatalogTopUpRetryInvalid,
  CatalogUnitPriceWithoutBilling,
  CatalogMoneyCapWithoutUnitPrice,
  CatalogUnitPriceCurrency,
  CatalogPricingWithoutBilling,
  CatalogPricingConflict,
  CatalogPricingBand,
  CatalogVolumeRateRises,
  CatalogPricingCurrency,
  CatalogRateCardConflict,
  CatalogRateCardOnFlag,
  CatalogRateCardOverride,
  CatalogRateInvalid,
  CatalogCarryWithoutCarry,
  CatalogResetEveryNever,
  CatalogUnknownVariant,
  CatalogVariantCycle,
  CatalogCustomizeWithoutVariant,
  CatalogVariantOnPack,
  CatalogAdditionalCurrency,
  CatalogRateCardOnQuantity,
  CatalogQuantityKind,
  CatalogQuantityIncluded,
  CatalogQuantityResets,
  CatalogQuantityField,
  CatalogQuantityPricing,
  CatalogQuantityWithoutPrice,
  CatalogQuantityCap,
  CatalogProrateOnMetered,
  CatalogCustomPack,
  CatalogDefaultOnAddOn,
  CatalogInvalid,
]);

export type CatalogError = typeof CatalogError.Type;

/**
 * Validate a catalog: the schema first, then the references the schema cannot
 * see — duplicate declarations, a grant with no declared feature, a tier that
 * grants nothing, an unlimited allowance that claims an overage, a flag that
 * was given a count, a carry that cannot happen, a cap where nothing is billed.
 * Provider ids never appear here, so the same catalog runs on every provider.
 *
 * ### Validating a catalog
 * **Example:** A free and a priced tier, both quoting one declared feature
 * ```typescript
 * const messages = feature({ id: "messages", name: "Messages" });
 *
 * const free = tier({
 *   id: "free",
 *   grants: [allowance(messages, { included: 100 })],
 * });
 * const pro = tier({
 *   id: "pro",
 *   price: { amount: 1900, currency: "usd", interval: "month" },
 *   grants: [allowance(messages, { included: 2_000, overage: "bill" })],
 * });
 *
 * const result = defineCatalog({ features: [messages], tiers: [free, pro] });
 * ```
 */
const mergeVariant = (base: Tier, variant: Tier): Tier => {
  const customize = variant.customize ?? {};
  // `isDefault` is stated per plan, never inherited: a variant of a group's
  // fallback is an alternative name for it, not a second fallback (ADR 0043).
  const { isDefault: _baseDefault, ...inherited } = base;

  return {
    ...inherited,
    id: variant.id,
    ...(variant.isDefault === undefined ? {} : { isDefault: variant.isDefault }),
    ...(customize.name !== undefined
      ? { name: customize.name }
      : variant.name !== undefined
        ? { name: variant.name }
        : {}),
    ...(customize.price !== undefined
      ? { price: customize.price }
      : variant.price !== undefined
        ? { price: variant.price }
        : {}),
    ...(customize.credits !== undefined
      ? { credits: customize.credits }
      : variant.credits !== undefined
        ? { credits: variant.credits }
        : {}),
    ...(customize.creditsExpire !== undefined
      ? { creditsExpire: customize.creditsExpire }
      : variant.creditsExpire !== undefined
        ? { creditsExpire: variant.creditsExpire }
        : {}),
    ...(customize.topUp !== undefined
      ? { topUp: customize.topUp }
      : variant.topUp !== undefined
        ? { topUp: variant.topUp }
        : {}),
    ...(customize.rateCard !== undefined
      ? { rateCard: customize.rateCard }
      : variant.rateCard !== undefined
        ? { rateCard: variant.rateCard }
        : {}),
    // `tier()` always writes `grants`; an empty list on a variant means "inherit",
    // because the variant's base is where the author stated them.
    grants: customize.grants ?? (variant.grants.length > 0 ? variant.grants : base.grants),
  };
};

/**
 * Resolve every variant into a full tier. A variant is a named alternative of
 * a base: it inherits every field it does not state, so the runtime and the
 * catalog validation only ever see complete tiers. A cycle and a missing base
 * are refused here rather than left for a consumer to discover.
 */
const resolveVariants = (
  tiers: ReadonlyArray<Tier>,
): Result.Result<ReadonlyArray<Tier>, CatalogError> => {
  const byId = new Map<string, Tier>(tiers.map((tier) => [tier.id, tier]));
  const resolved = new Map<string, Tier>();
  const resolving = new Set<string>();

  const resolve = (id: string): Result.Result<Tier, CatalogError> => {
    const cached = resolved.get(id);

    if (cached !== undefined) return Result.succeed(cached);
    const tier = byId.get(id);

    if (tier === undefined)
      return Result.fail(new CatalogUnknownVariant({ tier: id, variantOf: id }));

    if (tier.variantOf === undefined) {
      resolved.set(id, tier);

      return Result.succeed(tier);
    }

    // A pack has no standing to customize, and a variant is resolved before
    // the one-off checks, so this is the only place the combination is visible.
    if (tier.kind === "one_off") return Result.fail(new CatalogVariantOnPack({ tier: id }));

    if (resolving.has(id)) return Result.fail(new CatalogVariantCycle({ tier: id }));
    resolving.add(id);
    const base = resolve(tier.variantOf);
    resolving.delete(id);

    if (Result.isFailure(base)) return Result.fail(base.failure);
    const merged = mergeVariant(base.success, tier);
    resolved.set(id, merged);

    return Result.succeed(merged);
  };

  for (const tier of tiers) {
    const answer = resolve(tier.id);

    if (Result.isFailure(answer)) return Result.fail(answer.failure);
  }

  return Result.succeed(tiers.map((tier) => resolved.get(tier.id)!));
};

/** The bands of a banded pricing are ordered, end at `inf`, and agree on currency. */
const bandErrorOf = (tier: string, feature: string, pricing: Pricing): CatalogError | null => {
  if (pricing._tag === "unit") return null;
  const bands = pricing.bands;
  let previous = 0;

  for (const [index, band] of bands.entries()) {
    const ceiling = band.upTo;

    if (ceiling !== "inf" && ceiling <= previous) {
      return new CatalogPricingBand({ tier, feature, band: String(ceiling) });
    }

    if (ceiling === "inf" && index !== bands.length - 1) {
      return new CatalogPricingBand({ tier, feature, band: "inf" });
    }

    if (band.unitPrice.currency !== pricing.currency) {
      return new CatalogPricingCurrency({ tier, currency: band.unitPrice.currency });
    }

    if (ceiling !== "inf") previous = ceiling;
  }

  if (bands[bands.length - 1]!.upTo !== "inf") {
    return new CatalogPricingBand({ tier, feature, band: "inf" });
  }

  if (pricing._tag === "volume") {
    // A volume price charges the whole total at one band's rate, so a later
    // band that costs more per unit would make buying more cost more per unit.
    // A volume catalog is a discount ladder; a rising rate is refused.
    let last = Infinity;

    for (const band of bands) {
      const normalized = band.unitPrice.amount / unitsOf(band.unitPrice);

      if (normalized > last) return new CatalogVolumeRateRises({ tier, feature });
      last = normalized;
    }
  }

  return null;
};

/** A pricing only exists where billing does, and its currency is the tier's. */
const pricingErrorOf = (tier: Tier, feature: string, allowance: Allowance): CatalogError | null => {
  const pricing = pricingOf(allowance);

  if (pricing === null) return null;

  if (allowance.pricing !== undefined && allowance.unitPrice !== undefined) {
    return new CatalogPricingConflict({ tier: tier.id, feature });
  }

  if (allowance.overage !== "bill") {
    return allowance.unitPrice !== undefined
      ? new CatalogUnitPriceWithoutBilling({ tier: tier.id, feature })
      : new CatalogPricingWithoutBilling({ tier: tier.id, feature });
  }

  const bands = bandErrorOf(tier.id, feature, pricing);

  if (bands !== null) return bands;
  const currency = currencyOfPricing(pricing);

  if (tier.price !== undefined && currency !== tier.price.currency) {
    return allowance.unitPrice !== undefined
      ? new CatalogUnitPriceCurrency({ tier: tier.id, currency })
      : new CatalogPricingCurrency({ tier: tier.id, currency });
  }

  // A postpaid price is stated in one currency, and a tier sold in several
  // would bill usage in the base one without saying so. Refuse the combination
  // rather than let a EUR customer be metered in USD.
  if (tier.price !== undefined && (tier.price.additionalCurrencies?.length ?? 0) > 0) {
    return new CatalogPricingCurrency({ tier: tier.id, currency });
  }

  return null;
};

const featureCardOf = (feature: Feature): Result.Result<RateCard | null, CatalogError> => {
  if (feature.creditRates !== undefined && feature.rateCard !== undefined) {
    return Result.fail(new CatalogRateCardConflict({ feature: feature.id }));
  }

  if (feature.kind === "flag" && feature.creditRates !== undefined) {
    return Result.fail(new CatalogCreditRatesOnFlag({ feature: feature.id }));
  }

  if (feature.kind === "flag" && feature.rateCard !== undefined) {
    return Result.fail(new CatalogRateCardOnFlag({ feature: feature.id }));
  }

  if (
    feature.kind === "non_consumable" &&
    (feature.creditRates !== undefined || feature.rateCard !== undefined)
  ) {
    return Result.fail(new CatalogRateCardOnQuantity({ feature: feature.id }));
  }

  if (feature.creditRates !== undefined) {
    const rates = feature.creditRates;

    if (!Object.hasOwn(rates, "default")) {
      return Result.fail(new CatalogCreditRateMissing({ feature: feature.id }));
    }

    for (const [dimension, rate] of Object.entries(rates)) {
      if (rate <= 0) {
        return Result.fail(new CatalogCreditRateInvalid({ feature: feature.id, dimension }));
      }
    }

    return Result.succeed(cardFromRates(rates));
  }

  if (feature.rateCard !== undefined) {
    const card = feature.rateCard;

    if (card.default <= 0) {
      return Result.fail(new CatalogRateInvalid({ feature: feature.id, dimension: "default" }));
    }

    for (const [dimension, rate] of Object.entries(card.dimensions ?? {})) {
      if (rate <= 0) {
        return Result.fail(new CatalogRateInvalid({ feature: feature.id, dimension }));
      }
    }

    for (const rule of card.rules ?? []) {
      if (rule.credits <= 0) {
        return Result.fail(
          new CatalogRateInvalid({ feature: feature.id, dimension: JSON.stringify(rule.match) }),
        );
      }
    }

    return Result.succeed(card);
  }

  return Result.succeed(null);
};

/**
 * The catalog facts one plan item is judged against: which features are
 * declared, what kind each one is, and which of them are priced in credits. It
 * is derived from a validated catalog, so `defineCatalog` and the runtime guard
 * judge an allowance from the same facts rather than each building its own.
 */
export interface CatalogFacts {
  readonly declared: ReadonlySet<string>;
  readonly kinds: ReadonlyMap<string, FeatureKind>;
  readonly creditPriced: ReadonlySet<string>;
}

/** The facts every plan item is judged against, from a validated catalog. */
export const catalogFactsOf = (catalog: Catalog): CatalogFacts => ({
  declared: new Set(catalog.features.map((feature) => feature.id)),
  kinds: new Map(catalog.features.map((feature) => [feature.id, feature.kind])),
  creditPriced: new Set(
    catalog.features
      .filter((feature) => feature.creditRates !== undefined || feature.rateCard !== undefined)
      .map((feature) => feature.id),
  ),
});

/**
 * The catalog rule one plan item breaks, or `null` when it breaks none. This is
 * the one place the per-item rules live: `defineCatalog` runs it over a plan's
 * declared `grants`, and `CatalogGuard` runs it over the bespoke items a custom
 * plan was sold with (ADR 0041), so a rule cannot exist for one and not the
 * other.
 */
export const allowanceFaultOf = (
  facts: CatalogFacts,
  tier: Tier,
  grant: Allowance,
): CatalogError | null => {
  if (!facts.declared.has(grant.feature)) {
    return new CatalogUnknownFeature({ tier: tier.id, feature: grant.feature });
  }

  // A credit-priced feature spends the pool; an allowance would be a second
  // answer to how much is left.
  if (facts.creditPriced.has(grant.feature)) {
    return new CatalogCreditFeatureHasAllowance({ tier: tier.id, feature: grant.feature });
  }

  // Unlimited means there is no end to be past, so an overage is only
  // meaningful when it allows: anything else describes a boundary that
  // cannot exist.
  if (grant.included === "unlimited" && grant.overage !== "allow") {
    return new CatalogUnlimitedOverage({ tier: tier.id, feature: grant.feature });
  }

  // A flag has nothing to count, so it is granted with `grant()` and only
  // with `grant()`; a metered feature is the mirror image. Both directions
  // are refusals, because either one silently changes what usage recording
  // means for that feature.
  const flagFeature = facts.kinds.get(grant.feature) === "flag";
  const quantityFeature = facts.kinds.get(grant.feature) === "non_consumable";

  if (quantityFeature !== isQuantityGrant(grant)) {
    return new CatalogQuantityKind({ tier: tier.id, feature: grant.feature });
  }

  if (quantityFeature) {
    if (grant.included === "unlimited") {
      return new CatalogQuantityIncluded({ tier: tier.id, feature: grant.feature });
    }

    if (grant.resets !== "never") {
      return new CatalogQuantityResets({ tier: tier.id, feature: grant.feature });
    }

    for (const field of ["resetEvery", "carryCap", "moneyCap"] as const) {
      if (grant[field] !== undefined) {
        return new CatalogQuantityField({ tier: tier.id, feature: grant.feature, field });
      }
    }

    if (grant.carryOver === true) {
      return new CatalogQuantityField({
        tier: tier.id,
        feature: grant.feature,
        field: "carryOver",
      });
    }

    const quantityPricing = pricingOf(grant);

    if (quantityPricing !== null && quantityPricing._tag !== "unit") {
      return new CatalogQuantityPricing({ tier: tier.id, feature: grant.feature });
    }

    if (grant.overage === "bill" && quantityPricing === null) {
      return new CatalogQuantityWithoutPrice({ tier: tier.id, feature: grant.feature });
    }

    if (grant.overage !== "bill" && quantityPricing !== null) {
      return new CatalogPricingWithoutBilling({ tier: tier.id, feature: grant.feature });
    }

    if (
      grant.cap !== undefined &&
      typeof grant.included === "number" &&
      grant.cap < grant.included
    ) {
      return new CatalogQuantityCap({ tier: tier.id, feature: grant.feature });
    }

    if (grant.prorate !== undefined && grant.overage !== "bill") {
      return new CatalogQuantityField({
        tier: tier.id,
        feature: grant.feature,
        field: "prorate",
      });
    }

    return null;
  }

  if (grant.prorate !== undefined) {
    return new CatalogProrateOnMetered({ tier: tier.id, feature: grant.feature });
  }

  if (flagFeature && !isFlagGrant(grant)) {
    return new CatalogFlagNotGranted({ tier: tier.id, feature: grant.feature });
  }

  if (!flagFeature && isFlagGrant(grant)) {
    return new CatalogFlagOnMetered({ tier: tier.id, feature: grant.feature });
  }

  // A carry needs something to carry and a boundary to carry it over. A
  // flag has neither; an allowance that never resets has no boundary, so
  // the setting would silently do nothing.
  if (grant.carryOver === true && flagFeature) {
    return new CatalogCarryOverOnFlag({ tier: tier.id, feature: grant.feature });
  }

  // A cap limits what is billed past `included`, so an allowance that never
  // bills past it cannot have one.
  if (grant.cap !== undefined && grant.overage !== "bill") {
    return new CatalogCapWithoutBilling({ tier: tier.id, feature: grant.feature });
  }

  // A price prices the billable part, so it needs a bill; a money cap
  // needs a price to turn units into money.
  const pricingError = pricingErrorOf(tier, grant.feature, grant);

  if (pricingError !== null) return pricingError;

  if (grant.moneyCap !== undefined && pricingOf(grant) === null) {
    return new CatalogMoneyCapWithoutUnitPrice({ tier: tier.id, feature: grant.feature });
  }

  if (grant.carryOver === true && grant.resets === "never") {
    return new CatalogCarryOverNeverResets({ tier: tier.id, feature: grant.feature });
  }

  if (grant.carryOver !== true) {
    if (grant.carryCap !== undefined) {
      return new CatalogCarryWithoutCarry({
        tier: tier.id,
        feature: grant.feature,
        field: "carryCap",
      });
    }
  }

  if (grant.resetEvery !== undefined && grant.resets === "never") {
    return new CatalogResetEveryNever({ tier: tier.id, feature: grant.feature });
  }

  return null;
};

/**
 * Validate a catalog: the schema first, then the references the schema cannot
 * see — duplicate declarations, a grant with no declared feature, a tier that
 * grants nothing, an unlimited allowance that claims an overage, a flag that
 * was given a count, a carry that cannot happen, a cap where nothing is billed,
 * bands that do not form a ladder, and a variant whose base does not exist.
 * Provider ids never appear here, so the same catalog runs on every provider.
 *
 * ### Validating a catalog
 * **Example:** A free and a priced tier, both quoting one declared feature
 * ```typescript
 * const messages = feature({ id: "messages", name: "Messages" });
 *
 * const free = tier({
 *   id: "free",
 *   grants: [allowance(messages, { included: 100 })],
 * });
 * const pro = tier({
 *   id: "pro",
 *   price: { amount: 1900, currency: "usd", interval: "month" },
 *   grants: [allowance(messages, { included: 2_000, overage: "bill" })],
 * });
 *
 * const result = defineCatalog({ features: [messages], tiers: [free, pro] });
 * ```
 */
/** What one check found: a refusal the later rules cannot read past, or every rule the catalog breaks. */
type CatalogCheck =
  | { readonly refused: CatalogError }
  | { readonly catalog: Catalog; readonly problems: ReadonlyArray<CatalogError> };

/** Every id declared more than once, in declaration order, once per id. */
const duplicatesOf = <A>(
  values: ReadonlyArray<A>,
  key: (value: A) => string,
): ReadonlyArray<string> => {
  const seen = new Set<string>();
  const duplicates = new Set<string>();

  for (const value of values) {
    const id = key(value);

    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }

  return [...duplicates];
};

/**
 * Every rule one declaration breaks. The schema and a variant's base come
 * first: an unresolved plan makes every later rule a guess, so those two
 * refusals are reported alone. Everything after them is collected, which is
 * what lets one deploy name every mistake instead of one per deploy.
 */
const checkCatalog = (input: CatalogInput): CatalogCheck => {
  const decoded = Schema.decodeResult(Catalog)({
    ...input,
    tiers: input.tiers ?? input.plans ?? [],
  });

  if (Result.isFailure(decoded)) {
    return { refused: new CatalogInvalid({ message: decoded.failure.message }) };
  }

  const variants = resolveVariants(decoded.success.tiers);

  if (Result.isFailure(variants)) return { refused: variants.failure };
  const catalog: Catalog = { ...decoded.success, tiers: variants.success };

  const problems: Array<CatalogError> = [];

  for (const feature of duplicatesOf(catalog.features, (value) => value.id)) {
    problems.push(new CatalogDuplicateFeature({ feature }));
  }

  for (const tier of duplicatesOf(catalog.tiers, (value) => value.id)) {
    problems.push(new CatalogDuplicateTier({ tier }));
  }

  const facts = catalogFactsOf(catalog);

  // A feature's rate card is validated before any tier reads it: an invalid
  // card is a catalog the runtime cannot price a spend with.
  for (const feature of catalog.features) {
    const card = featureCardOf(feature);

    if (Result.isFailure(card)) problems.push(card.failure);
  }

  // The packs an auto top-up line may name: a one-off tier is a pack by
  // definition, and the loop below already requires its credits and its price,
  // so naming one here is enough for the runtime to buy it.
  const packs = new Set(
    catalog.tiers
      .filter((tier) => (tier.kind ?? "subscription") === "one_off")
      .map((tier): string => tier.id),
  );

  for (const tier of catalog.tiers) {
    const kind = tier.kind ?? "subscription";

    if (tier.customize !== undefined && tier.variantOf === undefined) {
      problems.push(new CatalogCustomizeWithoutVariant({ tier: tier.id }));
    }

    if (kind === "one_off" && tier.variantOf !== undefined) {
      problems.push(new CatalogVariantOnPack({ tier: tier.id }));
    }

    const custom = tier.custom === true;

    if (custom && kind === "one_off") {
      problems.push(new CatalogCustomPack({ tier: tier.id }));
    }

    // A bespoke add-on is allowed: it stacks beside every group, and its items
    // are judged by the same structural rule as any other custom plan's. The
    // plan set still merges one feature into one count until the per-plan
    // balance source lands (ADR 0042 §2).

    // An add-on stacks beside every group and fills no slot, so it can never be
    // the plan a cancellation falls back to (ADR 0043). A custom plan may be a
    // fallback: `defaultPlanFor` resolves it from `planTermsOf`, so a
    // cancellation re-grants the catalog's terms rather than a bespoke set.
    if (tier.addOn === true && tier.isDefault === true) {
      problems.push(new CatalogDefaultOnAddOn({ tier: tier.id }));
    }

    if (kind === "one_off") {
      // A pack is a price and a number of credits, and nothing else: no
      // allowance (nothing activates), no expiring pool (a close must not wipe
      // it), and a price (otherwise there is no purchase).
      for (const grant of tier.grants) {
        problems.push(new CatalogOneOffGrant({ tier: tier.id, feature: grant.feature }));
      }

      if (tier.credits === undefined || tier.credits <= 0) {
        problems.push(new CatalogOneOffCredits({ tier: tier.id }));
      }

      if (tier.creditsExpire !== "never") {
        problems.push(new CatalogOneOffCreditsExpire({ tier: tier.id }));
      }

      if (tier.price === undefined) {
        problems.push(new CatalogOneOffWithoutPrice({ tier: tier.id }));
      }

      if (tier.topUp !== undefined) {
        problems.push(new CatalogTopUpOnPack({ tier: tier.id }));
      }

      continue;
    }

    if (
      (tier.credits !== undefined && tier.credits < 0) ||
      (tier.creditsExpire !== undefined && tier.credits === undefined)
    ) {
      problems.push(new CatalogCreditGrantInvalid({ tier: tier.id }));
    }

    if (tier.grants.length === 0) {
      problems.push(new CatalogEmptyTier({ tier: tier.id }));
    }

    // A line may name the pack it buys, and the name is checked here rather
    // than in the policy: a crossing is the wrong moment to discover a typo.
    const topUpPack = tier.topUp?.pack;

    if (topUpPack !== undefined && !packs.has(topUpPack)) {
      problems.push(new CatalogUnknownTopUpPack({ tier: tier.id, pack: topUpPack }));
    }

    // A retry budget a deployment cannot wait out is a loop: `every` has to be a
    // positive duration, or the rung is due at the failure's own instant.
    const retry = tier.topUp?.retry;

    if (retry !== undefined && Duration.toMillis(retry.every) <= 0) {
      problems.push(new CatalogTopUpRetryInvalid({ tier: tier.id }));
    }

    // A price may be sold in several currencies, but each one is stated once,
    // and none of them may repeat the base currency.
    if (tier.price !== undefined) {
      const seen = new Set([tier.price.currency]);
      const repeated = new Set<string>();

      for (const entry of tier.price.additionalCurrencies ?? []) {
        if (seen.has(entry.currency) && !repeated.has(entry.currency)) {
          problems.push(new CatalogAdditionalCurrency({ tier: tier.id, currency: entry.currency }));
          repeated.add(entry.currency);
        }

        seen.add(entry.currency);
      }
    }

    // A per-tier rate-card override only makes sense for a feature the catalog
    // prices in credits; anything else would be a card nothing reads.
    for (const feature of Object.keys(tier.rateCard ?? {})) {
      if (!facts.creditPriced.has(feature)) {
        problems.push(new CatalogRateCardOverride({ tier: tier.id, feature }));
      }
    }

    const granted = new Set<string>();
    const repeated = new Set<string>();

    for (const grant of tier.grants) {
      if (granted.has(grant.feature) && !repeated.has(grant.feature)) {
        problems.push(new CatalogDuplicateAllowance({ tier: tier.id, feature: grant.feature }));
        repeated.add(grant.feature);
      }

      granted.add(grant.feature);

      const fault = allowanceFaultOf(facts, tier, grant);

      if (fault !== null) problems.push(fault);
    }
  }

  return { catalog, problems };
};

/**
 * Validate a catalog: the schema first, then the references the schema cannot
 * see — duplicate declarations, a grant with no declared feature, a tier that
 * grants nothing, an unlimited allowance that claims an overage, a flag that
 * was given a count, a carry that cannot happen, a cap where nothing is billed,
 * bands that do not form a ladder, and a variant whose base does not exist.
 * Provider ids never appear here, so the same catalog runs on every provider.
 *
 * A failure is the first problem in declaration order. `catalogProblems` is the
 * same rules read to the end, for a tool that wants every mistake at once.
 *
 * ### Validating a catalog
 * **Example:** A free and a priced tier, both quoting one declared feature
 * ```typescript
 * const messages = feature({ id: "messages", name: "Messages" });
 *
 * const free = tier({
 *   id: "free",
 *   grants: [allowance(messages, { included: 100 })],
 * });
 * const pro = tier({
 *   id: "pro",
 *   price: { amount: 1900, currency: "usd", interval: "month" },
 *   grants: [allowance(messages, { included: 2_000, overage: "bill" })],
 * });
 *
 * const result = defineCatalog({ features: [messages], tiers: [free, pro] });
 * ```
 *
 * @primitive
 */
export const defineCatalog = (input: CatalogInput): Result.Result<Catalog, CatalogError> => {
  const checked = checkCatalog(input);

  if ("refused" in checked) return Result.fail(checked.refused);

  const first = checked.problems[0];

  return first === undefined ? Result.succeed(checked.catalog) : Result.fail(first);
};

/**
 * Every rule a declaration breaks, in the order a deploy reports them, so one
 * run tells a catalog author all of it instead of the first mistake per deploy.
 *
 * The schema and a variant's base are the two refusals reported alone: an
 * unresolved plan makes every later rule a guess.
 *
 * ### Reading a catalog's problems
 * **Example:** Every mistake at once, as sentences
 * ```typescript
 * const problems = catalogProblems({
 *   features: [messages],
 *   tiers: [
 *     plan({ id: "free", grants: [planItem(messages, { included: "unlimited", overage: "bill" })] }),
 *     plan({ id: "free", grants: [] }),
 *   ],
 * });
 *
 * for (const problem of problems) console.log(problem.message);
 * // Plan 'free' is declared twice
 * // Plan 'free' gives 'messages' an unlimited allowance and an overage; ...
 * // Plan 'free' grants no features, so it could never activate
 * ```
 *
 * @primitive
 */
export const catalogProblems = (input: CatalogInput): ReadonlyArray<CatalogError> => {
  const checked = checkCatalog(input);

  return "refused" in checked ? [checked.refused] : checked.problems;
};

/**
 * The effectful form, for a `Stack` or a runtime binding. A failure is the
 * same tagged union `defineCatalog()` returns.
 *
 * ### In a Stack
 * **Example:** Refuse a bad catalog at deploy time
 * ```typescript
 * const billing = yield* Stack("Billing", {
 *   catalog: { features: [messages], tiers: [free, pro] },
 *   money: [Memory()],
 * });
 * ```
 */
export const catalog = (input: CatalogInput): Effect.Effect<Catalog, CatalogError> =>
  Effect.fromResult(defineCatalog(input));

/** A declared plan, or `null` when the catalog has no such plan. */
export const planOf = (catalog: Catalog, planId: string): Tier | null =>
  catalog.tiers.find((plan) => plan.id === planId) ?? null;

/**
 * The plan an account gets when it has none: the first plan marked
 * `isDefault`. A catalog may state one default per group; the first one in the
 * catalog's order is the enrolment plan, because an account joins one group.
 *
 * `null` is a deployment where every plan is explicit: a new account stays
 * unsubscribed until a caller names the plan it buys.
 *
 * ### Finding the plan a sign-up lands on
 * **Example:** Enrol a new account
 * ```typescript
 * const plan = Paykit.defaultPlanOf(catalog);
 * if (plan !== null) yield* (yield* Paykit.Subscribe(account))({ tier: plan.id });
 * ```
 *
 * @primitive
 */
export const defaultPlanOf = (catalog: CatalogInput): Tier | null =>
  (catalog.tiers ?? catalog.plans ?? []).find((plan) => plan.isDefault === true) ?? null;

/**
 * The generation of a plan's terms the catalog currently sells, or `null` when
 * the catalog has no such plan. A standing keeps the generation it was sold at,
 * so this is the version the next move buys, not the one already in force
 * (ADR 0047).
 *
 * ### Reading the generation a move would buy
 * **Example:** A console label for a plan that moved on
 * ```typescript
 * planVersionOf(catalog, "pro"); // 2
 * ```
 *
 * @primitive
 */
export const planVersionOf = (catalog: Catalog, planId: string): PlanVersion | null => {
  const tier = planOf(catalog, planId);

  return tier === null ? null : (tier.version ?? INITIAL_PLAN_VERSION);
};

/** A declared feature, or `null` when the catalog has no such feature. */
export const featureOf = (catalog: Catalog, featureId: string): Feature | null =>
  catalog.features.find((feature) => feature.id === featureId) ?? null;

/**
 * Whether some plan in the catalog bills a feature postpaid, or `null` when the
 * catalog does not declare it at all. It is the catalog fact a customer's spend
 * limit is validated against: a limit is money, so a feature no plan prices has
 * nothing for it to bound (ADR 0038).
 */
export const pricedInCatalog = (catalog: Catalog, featureId: string): boolean | null => {
  if (featureOf(catalog, featureId) === null) return null;

  for (const tier of catalog.tiers) {
    const allowance = planItemsOf(catalog, tier.id)?.[featureId];

    if (allowance !== undefined && pricingOf(allowance) !== null) return true;
  }

  return false;
};

/**
 * Every credit-priced feature's rate card, keyed by feature id. A command
 * carries this because `decide` is pure and never sees the catalog.
 */
export const creditRatesOf = (catalog: CatalogInput): CreditRateCards => {
  const rates: Record<string, RateCard> = {};

  for (const feature of catalog.features) {
    if (feature.creditRates !== undefined) {
      rates[feature.id] = cardFromRates(feature.creditRates);
    } else if (feature.rateCard !== undefined) {
      rates[feature.id] = feature.rateCard;
    }
  }

  return rates;
};

/**
 * The rate cards a tier sells with: every feature's card, with the tier's own
 * overrides applied. A tier that states a card for one feature replaces only
 * that feature's card; everything else is the catalog's.
 */
export const ratesOf = (catalog: Catalog, tierId: string): CreditRateCards | null => {
  const tier = planOf(catalog, tierId);

  if (tier === null) return null;
  const base = creditRatesOf(catalog);

  if (tier.rateCard === undefined) return base;

  return { ...base, ...tier.rateCard };
};

/** The credit terms a tier sells: its grant, when it expires, every rate, and its top-up line. */
export interface PlanCreditTerms {
  readonly kind: TierKind;
  /** The generation of the plan's terms a move buys (ADR 0047). */
  readonly version: PlanVersion;
  readonly credits: number;
  readonly creditsExpire: CreditsExpire;
  readonly rates: CreditRateCards;
  /** Credits at or below which a spend is a crossing, and how the tier refills. Absent means never. */
  readonly topUp?: TopUpTerms;
}

/** What a tier grants in credits, with the defaults the catalog implies. */
export const creditTermsOf = (catalog: Catalog, tierId: string): PlanCreditTerms | null => {
  const tier = planOf(catalog, tierId);

  if (tier === null) return null;

  return {
    kind: tier.kind ?? "subscription",
    version: tier.version ?? INITIAL_PLAN_VERSION,
    credits: tier.credits ?? 0,
    creditsExpire: tier.creditsExpire ?? "period",
    rates: ratesOf(catalog, tierId) ?? {},
    ...(tier.topUp === undefined ? {} : { topUp: tier.topUp }),
  };
};

/**
 * Everything a `Subscribe`, `StartTrial` or `ChangeTier` carries that comes
 * from the catalog: the allowances, the price, and the credit terms. One
 * helper, so a caller cannot assemble half of a tier and forget a field the
 * guard would then refuse.
 */
export interface PlanTerms extends PlanCreditTerms {
  readonly allowances: Allowances;
  readonly price?: Price;
  /** The group the plan fills; absent means the default group (ADR 0039 §1). */
  readonly group?: string;
  /** Whether the plan stacks beside every group instead of filling one. */
  readonly addOn?: boolean;
}

/** The command fields a plan implies, or `null` when the catalog lacks it. */
export const planTermsOf = (
  catalog: Catalog,
  tierId: string,
  currency?: string,
): PlanTerms | null => {
  const tier = planOf(catalog, tierId);
  const allowances = planItemsOf(catalog, tierId);
  const terms = creditTermsOf(catalog, tierId);

  if (tier === null || allowances === null || terms === null) return null;

  const price =
    tier.price === undefined
      ? undefined
      : currency === undefined
        ? tier.price
        : (priceFor(tier.price, currency) ?? null);

  if (tier.price !== undefined && price === null) return null;

  return {
    ...terms,
    allowances,
    ...(price === undefined || price === null ? {} : { price }),
    ...(tier.group === undefined ? {} : { group: tier.group }),
    ...(tier.addOn === true ? { addOn: true } : {}),
  };
};

/** Fold a plan's `grants` into the map a command and a view carry. */
export const planItemsOf = (catalog: Catalog, tierId: string): Allowances | null => {
  const tier = planOf(catalog, tierId);

  if (tier === null) return null;
  const allowances: Record<string, Allowance> = {};

  for (const grant of tier.grants) allowances[grant.feature] = grant;

  return allowances;
};
