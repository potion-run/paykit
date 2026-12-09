import * as Effect from "effect/Effect";
import { defaultPlanOf } from "../Catalog.ts";
import { CatalogService } from "../CatalogService.ts";
import { Subscription } from "../Subscription/Subscription.aggregate.ts";
import { Subscribe } from "./Subscribe.binding.ts";

/**
 * The standing an account owns, creating the catalog's default when it has none.
 *
 * A billing page, a checkout or a seat count all need a standing before they can
 * read one, and an account that has never bought anything has none. This is the
 * sign-up path in one call: read the standing, subscribe the catalog's
 * `isDefault` plan when the log holds no `Subscribed` state, and read it back so
 * the caller never sees the state it replaced. A concurrent enrolment is not a
 * failure — `AlreadySubscribed` means the standing exists, which is the answer.
 *
 * A catalog with no `isDefault` plan is a deployment where enrolment is
 * explicit, so the account is returned unsubscribed instead of being sold a
 * plan nobody named.
 *
 * ### Reading a page an account has never visited
 * **Example:** Enrol, then read the summary
 * ```typescript
 * const standing = yield* Paykit.ensureSubscribed(account);
 *
 * if (standing._tag === "Subscribed") {
 *   const credits = Paykit.includedCreditsOf(standing);
 * }
 * ```
 *
 * @primitive
 * @product Subscription
 */
export const ensureSubscribed = Effect.fn("Paykit.ensureSubscribed")(function* (account: string) {
  const subscription = yield* Subscription;
  const catalog = yield* CatalogService;
  const ref = Subscription.ref(account);
  const standing = yield* subscription.get(ref);

  if (standing._tag === "Subscribed") return standing;

  const plan = defaultPlanOf(catalog);

  // No default is a deployment choice, not a missing record: a catalog that
  // names none wants every account to buy a plan explicitly.
  if (plan === null) return standing;

  const subscribeOf = yield* Subscribe;
  const subscribe = yield* subscribeOf(account);

  yield* subscribe({ tier: plan.id }).pipe(Effect.catchTag("AlreadySubscribed", () => Effect.void));

  return yield* subscription.get(ref);
});
