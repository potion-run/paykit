import * as Aggregate from "@alchemy.run/domain/Aggregate";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import { Subscription } from "./Subscription/Subscription.aggregate.ts";

/**
 * The part of a command receipt a read waits on: the stream and the version it
 * committed. An in-process send returns the whole receipt; an Api reply carries
 * only these two, and both are enough for `atLeast`.
 */
export interface ReceiptRef {
  readonly stream: string;
  readonly version: number;
}

/** The stream one account's commands commit to, e.g. `Subscription/acct_1`. */
export const streamOf = (account: string): string => Aggregate.streamOf(Subscription.ref(account));

/**
 * The latest receipt per stream, recorded by every binding that committed a
 * write. A view read for the account passes it as `atLeast`, so a refresh that
 * follows a command sees that command instead of the row before it.
 *
 * A runtime that records nothing (a Worker calling a binding directly) simply
 * has no `Receipts`, and every read keeps the handler's own semantics.
 */
export class Receipts extends Context.Service<
  Receipts,
  {
    /** Keep `receipt` when it is newer than the one held for its stream. */
    readonly record: (receipt: ReceiptRef) => Effect.Effect<void>;
    /** The newest receipt held for `stream`, when one was recorded. */
    readonly latest: (stream: string) => Effect.Effect<ReceiptRef | undefined>;
  }
>()("paykit/Receipts") {}

/** A fresh store per runtime, so two clients never share a write's position. */
export const ReceiptsLayer = Layer.effect(
  Receipts,
  Effect.gen(function* () {
    const held = yield* Ref.make<Readonly<Record<string, ReceiptRef>>>({});

    return {
      record: (receipt) =>
        Ref.update(held, (current) => {
          const previous = current[receipt.stream];

          return previous !== undefined && previous.version >= receipt.version
            ? current
            : { ...current, [receipt.stream]: receipt };
        }),
      latest: (stream) => Effect.map(Ref.get(held), (current) => current[stream]),
    };
  }),
);

/**
 * The receipt a read for `account` must include, or `undefined` when nothing
 * recorded one or the runtime holds no store.
 */
export const atLeastFor = (account: string): Effect.Effect<ReceiptRef | undefined> =>
  Effect.flatMap(Effect.serviceOption(Receipts), (held) =>
    Option.isNone(held) ? Effect.succeed(undefined) : held.value.latest(streamOf(account)),
  );

/**
 * Record one command's receipt in the runtime that ran it. Absent a store this
 * is a no-op, so a binding keeps working outside an Atom runtime.
 */
export const recordReceipt = (receipt: ReceiptRef): Effect.Effect<void> =>
  Effect.flatMap(Effect.serviceOption(Receipts), (held) =>
    Option.isNone(held) ? Effect.void : held.value.record(receipt),
  );
