import type * as Reactivity from "effect/reactivity/Reactivity";

/**
 * The key every query for one account registers, so one mutation refreshes them
 * all. Shared by the tenant and the operator Atom clients, so a console and the
 * page it supervises invalidate the same family.
 *
 * @primitive
 */
export const accountReactivityKey = (account: string): string => `paykit/account/${account}`;

/**
 * The keys one command invalidates: the paykit-wide key, the account's key, and
 * whatever the deployment added for that verb.
 */
export const keysFor = (
  account: string,
  extra: Reactivity.KeysInput | undefined,
): Reactivity.KeysInput => {
  if (Array.isArray(extra)) return ["paykit", accountReactivityKey(account), ...extra];

  return Object.assign({ paykit: [], [accountReactivityKey(account)]: [] }, extra);
};
