import {
  Tier,
  TierCustomize,
  TierId,
  TierKind,
  Tier as TierSchema,
  tier,
  type TierInput,
} from "./Tier.ts";

/**
 * A purchasable plan. `Tier` is the internal schema name while the aggregate
 * still records `PlanChanged`; the public word is `Plan`.
 */
export const Plan = TierSchema;

export type Plan = typeof Plan.Type;

export type PlanInput = TierInput;

export const PlanId = TierId;

export type PlanId = typeof PlanId.Type;

export const PlanKind = TierKind;

export type PlanKind = typeof PlanKind.Type;

export const PlanCustomize = TierCustomize;

export type PlanCustomize = typeof PlanCustomize.Type;

export { PlanTrial } from "./Tier.ts";

/**
 * Declare a plan. The alias is the public spelling while commands migrate.
 *
 * The id keeps its literal, so a catalog written `as const` can derive
 * `PlanIdOf<typeof catalog>` instead of a hand-kept string list. The tier
 * constructor stays widened to `Tier`, so a helper that accepts a plan is not
 * narrowed by whichever id it was called with.
 *
 * ### Declaring a plan
 * **Example:** A plan whose id is the literal `"pro"`
 * ```typescript
 * const pro = plan({
 *   id: "pro",
 *   price: { amount: 1_900, currency: "usd", interval: "month" },
 *   grants: [planItem(messages, { included: 2_000, overage: "bill" })],
 * });
 *
 * const id: "pro" = pro.id;
 * ```
 *
 * @primitive
 */
export const plan = <const Id extends string>(input: TierInput<Id>): Tier & { readonly id: Id } => {
  const declared = tier(input);

  // SAFETY: the catalog schema validates the id when the plan is declared, and
  // `Id` is the literal the author wrote at this call site.
  return declared as Tier & { readonly id: Id };
};

/** The internal schema, exported for the migration window. */
export { Tier };
