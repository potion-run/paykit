import { RuntimeContext } from "alchemy/RuntimeContext";
import type * as Effect from "effect/Effect";

/**
 * Alchemy 2.0.0-beta.88 states `RuntimeContext` in the requirements of every
 * view read (`Domain.Read`) and every external-system operation
 * (`Domain.ExternalSystem`), so a hook a deployment writes — a read's
 * `validate`, a provider's op — may reach the host it runs in. paykit's reads
 * are SQL and its providers are HTTP, so the model never yields it; the
 * requirement is a contract, not a service the model uses. Alchemy's own Api
 * states the same thing and casts the requirement away ("the Api runs inside
 * its runtime, which provides RuntimeContext"); these helpers do that cast once
 * per boundary, with the reason written down.
 *
 * @internal
 */
export const atModel = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, Exclude<R, RuntimeContext>> =>
  // SAFETY: nothing in this package yields `RuntimeContext`; the host that runs the model provides it.
  effect as never;

/**
 * The same, for a function that returns such an effect.
 *
 * @internal
 */
export const atModelFn = <Args extends ReadonlyArray<unknown>, A, E>(
  fn: (...args: Args) => Effect.Effect<A, E, RuntimeContext>,
): ((...args: Args) => Effect.Effect<A, E>) =>
  // SAFETY: the same cast as `atModel`, on the effect the function returns.
  fn as never;

/**
 * The same, for a service whose calls each declare the host runtime.
 *
 * @internal
 */
export const atModelService = <S extends object>(service: S): S =>
  // SAFETY: each call is an external-system op that declares the host runtime; `atModelFn` drops it,
  // and the keys and arities are the service's own.
  Object.fromEntries(
    Object.entries(service).map(([key, value]) => [
      key,
      typeof value === "function"
        ? atModelFn(
            value as (
              ...args: ReadonlyArray<unknown>
            ) => Effect.Effect<unknown, unknown, RuntimeContext>,
          )
        : value,
    ]),
  ) as never;

/**
 * The same, for a binding: `(account) => Effect<verb>`, where the verb's effect
 * declares the host runtime. The account effect is untouched — only the verb
 * the model calls carries the cast.
 *
 * @internal
 */
export const atModelBinding = <Account, Args extends ReadonlyArray<unknown>, A, E>(
  service: (
    account: Account,
  ) => Effect.Effect<(...args: Args) => Effect.Effect<A, E, RuntimeContext>>,
): ((account: Account) => Effect.Effect<(...args: Args) => Effect.Effect<A, E>>) =>
  // SAFETY: the same cast as `atModel`, on the verb the account effect returns.
  service as never;
