import { useAtomRefresh, useAtomSet, useAtomValue } from "@effect/atom-react";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import type { BillingMutation, BillingQuery } from "./Atom.ts";

/** What a component reads from one query atom. */
export interface QueryView<A> {
  /** The value, once the read has answered; `null` before it has. */
  readonly data: A | null;
  /** The failure as one line to show, or `null` when the read is fine. */
  readonly message: string | null;
  /** Whether a read is in flight: the first one, or a refresh after a write. */
  readonly waiting: boolean;
}

/** A failure as a line, for a view that has no error component of its own. */
const messageOf = <E>(cause: Cause.Cause<E>): string => {
  // SAFETY: a squashed cause is the error the atom failed with, or a defect.
  const squashed = Cause.squash(cause) as unknown;

  if (squashed instanceof Error) return squashed.message;

  return JSON.stringify(squashed);
};

/**
 * One query atom as a component reads it: the value, a line for a failure, and
 * whether it is waiting. The `AsyncResult` is still on `useQuery`'s result for a
 * component that wants the full state.
 *
 * ### Rendering a query
 * **Example:** A balance, with the failure visible
 * ```typescript
 * const { data: view, message } = viewOf(result);
 * ```
 *
 * @primitive
 */
export const viewOf = <A, E>(result: AsyncResult.AsyncResult<A, E>): QueryView<A> => ({
  data: AsyncResult.isSuccess(result) ? result.value : null,
  message: AsyncResult.isFailure(result) ? messageOf(result.cause) : null,
  waiting: result.waiting,
});

/**
 * The React binding for one paykit query atom: `useAtomValue` plus the view a
 * component renders and the refresh a button calls.
 *
 * An account is a family member, so `useQuery(billing.entitlements(account))`
 * on every render reads one atom; the server initial value is what a streamed
 * render shows before the first read answers.
 *
 * ### A view a component renders
 * **Example:** The entitlement header
 * ```tsx
 * import { useQuery } from "@potion.run/paykit/Atom/React";
 *
 * function Header({ account }: Readonly<{ account: string }>) {
 *   const { data: view, message, waiting, refresh } = useQuery(billing.entitlements(account));
 *
 *   return (
 *     <header>
 *       <span>{view?.tier ?? "—"}</span>
 *       <span>{waiting ? "refreshing" : "live"}</span>
 *       {message === null ? null : <p role="alert">{message}</p>}
 *       <button onClick={refresh}>Refresh</button>
 *     </header>
 *   );
 * }
 * ```
 *
 * @primitive
 */
export const useQuery = <A, E>(
  atom: BillingQuery<A, E>,
): QueryView<A> & { readonly refresh: () => void } => {
  const result = useAtomValue(atom);
  const refresh = useAtomRefresh(atom);

  return { ...viewOf(result), refresh };
};

/**
 * The React binding for one paykit command atom: the setter that answers a
 * promise once the command settled, without the caller remembering
 * `{ mode: "promise" }`.
 *
 * The promise resolves with the command's settled result; a refusal is a
 * `Failure` inside it, so a component that wants to branch on the rejection
 * reads the value. A successful command invalidates the account's reactivity
 * key, so its views refresh on their own.
 *
 * ### A button that records usage
 * **Example:** Track one message
 * ```tsx
 * import { useCommand } from "@potion.run/paykit/Atom/React";
 *
 * function Send({ account }: Readonly<{ account: string }>) {
 *   const track = useCommand(billing.trackUsage(account));
 *
 *   return (
 *     <button onClick={() => track({ feature: "messages", value: 1, idempotencyKey: crypto.randomUUID() })}>
 *       Send
 *     </button>
 *   );
 * }
 * ```
 *
 * @primitive
 */
export const useCommand = <Request, Result, Error, E = never>(
  atom: BillingMutation<Request, Result, Error, E>,
) => useAtomSet(atom, { mode: "promise" });
