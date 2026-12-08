// The operator Atom client is the tenant client's sibling: the same families,
// the same account key, the same refresh after a write. These cases build both
// clients over one context — one in-memory model — so a standing seeded through
// the tenant surface is the standing the operator reads and grants against.
//
// A view is a read model, and the projection lands a beat after the command
// that fed it: the invalidation a command fires can read the previous row, and
// nothing refetches afterwards. A console that needs the new row refreshes (or
// the next write invalidates); the grant case polls with a refresh and says so.
// Closing the window is a receipt on the read (the Api’s `atLeast`), which the
// binding does not expose yet.
import { expect, it } from "@alchemy.run/test";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as PaykitAtom from "../src/Atom.ts";
import type { BillingQuery } from "../src/Atom.ts";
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

/** The view once it shows `credits`, bounded: a projection is not synchronous. */
const untilCredits = <A extends { readonly credits?: number } | null, E>(
  registry: AtomRegistry.AtomRegistry,
  atom: BillingQuery<A, E>,
  credits: number,
) =>
  Effect.gen(function* () {
    for (let attempt = 0; attempt < 50; attempt += 1) {
      registry.refresh(atom);
      const view = yield* valueOf(yield* settled(registry, atom));

      if ((view?.credits ?? 0) === credits) return view;

      yield* Effect.sleep("10 millis");
    }

    return yield* Effect.die(new Error(`the view never showed ${credits} credits`));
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
      // refetched, and the projection it reads catches up.
      const after = yield* untilCredits(registry, entitlements, 250);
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
