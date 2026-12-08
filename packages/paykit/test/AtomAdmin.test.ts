// The operator Atom client is the tenant client's sibling: the same families,
// the same account key, the same refresh after a write. These cases build both
// clients over one context — one in-memory model — so a standing seeded through
// the tenant surface is the standing the operator reads and grants against.
//
// A view is a read model, and the projection lands a beat after the command that
// fed it. The runtime records each command's receipt and the view atoms read
// with it as `atLeast`, so the refresh a command triggers waits for the write
// instead of racing it: the grant case reads the new row immediately.
import { expect, it } from "@alchemy.run/test";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as PaykitAtom from "../src/Atom.ts";
import { makeAdmin } from "../src/AtomAdmin.ts";
import {
  account,
  adminClientLayer,
  ClientLayer,
  seedStanding,
  settled,
  valueOf,
} from "./support/World.ts";

/** Both clients over one built context, so the two runtimes share one model. */
const sharedClients = Effect.gen(function* () {
  const context = yield* Layer.build(Layer.mergeAll(ClientLayer, adminClientLayer));

  return {
    tenant: PaykitAtom.make({ layer: Layer.succeedContext(context) }),
    ops: makeAdmin({ layer: Layer.succeedContext(context) }),
  };
});

it.live("an operator grant lands in the ledger and refreshes the account's view", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { tenant, ops } = yield* sharedClients;
      const registry = AtomRegistry.make();

      yield* seedStanding(registry, tenant);

      const entitlements = ops.entitlements(account);
      const unmount = registry.mount(entitlements);
      yield* Effect.addFinalizer(() => Effect.sync(unmount));

      const before = yield* valueOf(yield* settled(registry, entitlements));
      expect(before?.credits).toBe(0);

      const grant = ops.grantCredits(account);
      const unmountGrant = registry.mount(grant);
      yield* Effect.addFinalizer(() => Effect.sync(unmountGrant));
      registry.set(grant, { amount: 250, dedupeKey: "grant_1" });

      const granted = yield* valueOf(yield* settled(registry, grant));
      expect(granted.balance).toBe(250);

      // The command invalidated the account's reactivity key; the mounted query
      // refetched with the command's own receipt, so it reads the new row.
      const after = yield* valueOf(yield* settled(registry, entitlements));
      expect(after?.credits).toBe(250);
    }),
  ),
);

it.live("a refusal arrives as the model's rejection, not a transport error", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const { ops } = yield* sharedClients;
      const registry = AtomRegistry.make();

      // No standing: `GrantCredits` refuses with `NotSubscribed`, and the atom
      // fails with that tag rather than the RPC error a wrong route would give.
      const grant = ops.grantCredits(account);
      registry.mount(grant);
      registry.set(grant, { amount: 10, dedupeKey: "grant_unsubscribed" });

      const result = yield* settled(registry, grant);
      const failure = yield* Effect.flip(valueOf(result));

      expect(failure._tag).toBe("NotSubscribed");
    }),
  ),
);

it.live("the operator surface names every admin verb, and no tenant one", () =>
  Effect.gen(function* () {
    const { ops } = yield* sharedClients;

    expect(typeof ops.entitlements(account)).toBe("object");
    expect(typeof ops.billing(account)).toBe("object");

    for (const verb of [
      ops.grantCredits,
      ops.extendTrial,
      ops.enterGrace,
      ops.recover,
      ops.expire,
      ops.recordPayment,
      ops.recordPaymentFailure,
    ]) {
      expect(typeof verb(account)).toBe("object");
    }

    // `subscribe`/`trackUsage` are the tenant's; the admin runtime carries only
    // the operator bindings.
    expect("subscribe" in ops).toBe(false);
    expect("trackUsage" in ops).toBe(false);
  }),
);
