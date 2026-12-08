// The `effect-ui` entry is the `@alchemy.run/domain` Effect UI client for the
// two paykit Apis, with the transport paykit ships. These cases pin the shape a
// page imports (`TrackUsage`, `Entitlements`, the layer) and that the layer
// builds over an in-process transport.
import { expect, it } from "@alchemy.run/test";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { make, makeAdmin } from "../src/EffectUI.ts";
import { adminClientLayer, ClientLayer } from "./support/World.ts";

it("exposes the tenant Api as commands, View streams and the events read", () => {
  const ui = make({ url: "/api/billing" });

  expect(ui.TrackUsage).toBeDefined();
  expect(ui.Entitlements).toBeDefined();
  expect(ui.BillingState).toBeDefined();
  expect(ui.AccountEvents).toBeDefined();
  expect(typeof ui.layer).toBe("object");
});

it("exposes the operator Api the same way", () => {
  const ops = makeAdmin({ url: "/admin/billing" });

  expect(ops.GrantCredits).toBeDefined();
  expect(ops.RecordPayment).toBeDefined();
  expect(ops.Entitlements).toBeDefined();
  expect(typeof ops.layer).toBe("object");
});

it.effect("builds the tenant layer over an in-process transport", () =>
  Effect.gen(function* () {
    const ui = make({ layer: ClientLayer });

    yield* Effect.scoped(Layer.build(ui.layer));
  }),
);

it.effect("builds the operator layer over an in-process transport", () =>
  Effect.gen(function* () {
    const ops = makeAdmin({ layer: adminClientLayer });

    yield* Effect.scoped(Layer.build(ops.layer));
  }),
);
