// A command's invalidation refetches a view, and the refetch can reach the read
// model before the projection that carries the write. The runtime records the
// receipt a binding returned and every view read passes it as `atLeast`, so a
// refresh waits for its own write. These cases pin the store and the stream the
// paykit aggregate commits to.
import { expect, it } from "@alchemy.run/test";
import * as Effect from "effect/Effect";
import { atLeastFor, Receipts, ReceiptsLayer, recordReceipt, streamOf } from "../src/Receipts.ts";

it("names the stream an account's commands commit to", () => {
  expect(streamOf("acct_1")).toBe("Subscription/acct_1");
});

it.effect("keeps the newest receipt per stream", () =>
  Effect.gen(function* () {
    const held = yield* Receipts;
    const stream = streamOf("acct_1");

    yield* held.record({ stream, version: 2 });
    // An older receipt cannot move the read backwards.
    yield* held.record({ stream, version: 1 });

    expect(yield* held.latest(stream)).toEqual({ stream, version: 2 });
    expect(yield* atLeastFor("acct_1")).toEqual({ stream, version: 2 });
    expect(yield* atLeastFor("acct_2")).toBeUndefined();
  }).pipe(Effect.provide(ReceiptsLayer)),
);

it.effect("records through the helper a binding calls", () =>
  Effect.gen(function* () {
    yield* recordReceipt({ stream: streamOf("acct_1"), version: 7 });

    expect(yield* atLeastFor("acct_1")).toEqual({ stream: streamOf("acct_1"), version: 7 });
  }).pipe(Effect.provide(ReceiptsLayer)),
);

it.effect("is silent when the runtime holds no store", () =>
  Effect.gen(function* () {
    // A Worker that calls a binding directly records nothing, and every read
    // keeps the handler's own semantics.
    yield* recordReceipt({ stream: streamOf("acct_1"), version: 3 });

    expect(yield* atLeastFor("acct_1")).toBeUndefined();
  }),
);
