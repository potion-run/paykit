import { expect, it } from "@alchemy.run/test";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as Layer from "effect/Layer";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import * as PaykitAtom from "../src/Atom.ts";
import { BindingCall } from "../src/Billing/Bindings.ts";
import { BillingCommandsClient } from "../src/Billing/Commands.rpc.ts";
import { BillingApi } from "../src/BillingApi.api.ts";
import { EntityId } from "../src/Customer.ts";
import {
  account,
  ClientLayer,
  httpClient,
  seedStanding,
  settled,
  valueOf,
  World,
} from "./support/World.ts";

it.live("a command refreshes the account's views without a manual subscription", () =>
  Effect.gen(function* () {
    const billing = PaykitAtom.make({ layer: ClientLayer });
    const registry = AtomRegistry.make();
    const entitlements = billing.entitlements(account);

    yield* seedStanding(registry, billing);
    const unmountEntitlements = registry.mount(entitlements);
    yield* Effect.addFinalizer(() => Effect.sync(unmountEntitlements));

    const afterSubscribe = yield* valueOf(yield* settled(registry, entitlements));
    expect(afterSubscribe?.tier).toBe("free");
    expect(afterSubscribe?.features.messages?.remaining).toBe(100);

    const trackUsage = billing.trackUsage(account);
    const unmountTrack = registry.mount(trackUsage);
    yield* Effect.addFinalizer(() => Effect.sync(unmountTrack));
    registry.set(trackUsage, {
      featureId: "messages",
      value: 40,
      idempotencyKey: "atom-usage-1",
    });
    const recorded = yield* valueOf(yield* settled(registry, trackUsage));
    expect(recorded.balance.remaining).toBe(60);
    expect(recorded.balance.usage).toBe(40);

    // The mutation refreshed the view; no `refresh` call anywhere in the test.
    const afterUsage = yield* valueOf(yield* settled(registry, entitlements));
    expect(afterUsage?.features.messages?.remaining).toBe(60);
    expect(afterUsage?.features.messages?.used).toBe(40);
  }),
);

it.live("check is a command atom, so the amount is part of the question", () =>
  Effect.gen(function* () {
    const billing = PaykitAtom.make({ layer: ClientLayer });
    const registry = AtomRegistry.make();
    const check = billing.check(account);

    yield* seedStanding(registry, billing);
    const unmountCheck = registry.mount(check);
    yield* Effect.addFinalizer(() => Effect.sync(unmountCheck));

    registry.set(check, { featureId: "messages", requiredBalance: 100 });
    const allowed = yield* valueOf(yield* settled(registry, check));
    expect(allowed.allowed).toBe(true);
    expect(allowed.balance.remaining).toBe(100);

    const trackUsage = billing.trackUsage(account);
    const unmountTrack = registry.mount(trackUsage);
    yield* Effect.addFinalizer(() => Effect.sync(unmountTrack));
    registry.set(trackUsage, {
      featureId: "messages",
      value: 95,
      idempotencyKey: "atom-usage-2",
    });
    yield* valueOf(yield* settled(registry, trackUsage));

    // Reset the command's previous answer before asking again; an AtomResultFn
    // keeps its last result until the next write.
    registry.set(check, Atom.Reset);
    registry.set(check, { featureId: "messages", requiredBalance: 10 });
    const refused = yield* valueOf(yield* settled(registry, check));
    expect(refused.allowed).toBe(false);
    expect(refused.balance.remaining).toBe(5);
  }),
);

it.live("entity mutations refresh the account's entity list", () =>
  Effect.gen(function* () {
    const billing = PaykitAtom.make({ layer: ClientLayer });
    const registry = AtomRegistry.make();
    const entities = billing.entities(account);

    yield* seedStanding(registry, billing);
    const unmountEntities = registry.mount(entities);
    yield* Effect.addFinalizer(() => Effect.sync(unmountEntities));

    expect(yield* valueOf(yield* settled(registry, entities))).toEqual([]);

    const createEntity = billing.createEntity(account);
    const unmountCreate = registry.mount(createEntity);
    yield* Effect.addFinalizer(() => Effect.sync(unmountCreate));
    registry.set(createEntity, {
      entityId: EntityId.make("ent_atom"),
      name: "Atom team",
    });
    const created = yield* valueOf(yield* settled(registry, createEntity));
    expect(created.name).toBe("Atom team");

    const listed = yield* valueOf(yield* settled(registry, entities));
    expect(listed?.map((entity) => entity.id)).toEqual(["ent_atom"]);

    const archiveEntity = billing.archiveEntity(account);
    const unmountArchive = registry.mount(archiveEntity);
    yield* Effect.addFinalizer(() => Effect.sync(unmountArchive));
    registry.set(archiveEntity, {
      entityId: EntityId.make("ent_atom"),
      idempotencyKey: "archive-atom",
    });
    yield* valueOf(yield* settled(registry, archiveEntity));

    const archived = yield* valueOf(yield* settled(registry, entities));
    expect(archived?.map((entity) => entity.status)).toEqual(["archived"]);
  }),
);

it.live("creating a customer refreshes the customer query", () =>
  Effect.gen(function* () {
    const billing = PaykitAtom.make({ layer: ClientLayer });
    const registry = AtomRegistry.make();
    const customer = billing.customer(account);

    yield* seedStanding(registry, billing);
    const unmountCustomer = registry.mount(customer);
    yield* Effect.addFinalizer(() => Effect.sync(unmountCustomer));

    expect((yield* valueOf(yield* settled(registry, customer)))?.name).toBeUndefined();

    const createCustomer = billing.createCustomer(account);
    const unmountCreate = registry.mount(createCustomer);
    yield* Effect.addFinalizer(() => Effect.sync(unmountCreate));
    registry.set(createCustomer, { name: "Ada", email: "ada@example.com" });
    const created = yield* valueOf(yield* settled(registry, createCustomer));

    expect(created.name).toBe("Ada");
    expect(created.email).toBe("ada@example.com");

    // The mutation refreshed the query; no manual subscription anywhere.
    const refreshed = yield* valueOf(yield* settled(registry, customer));

    expect(refreshed?.name).toBe("Ada");
    expect(refreshed?.email).toBe("ada@example.com");
  }),
);

it.live("a foreign account is a typed failure, not a second account's read", () =>
  Effect.gen(function* () {
    const billing = PaykitAtom.make({ layer: ClientLayer });
    const registry = AtomRegistry.make();
    const foreign = billing.entitlements("acct_someone_else");
    const unmount = registry.mount(foreign);
    yield* Effect.addFinalizer(() => Effect.sync(unmount));

    const result = yield* settled(registry, foreign);
    expect(AsyncResult.isFailure(result)).toBe(true);

    if (AsyncResult.isFailure(result)) {
      const error = Cause.findErrorOption(result.cause);
      expect(String(error)).toContain("Forbidden");
    }
  }),
);

it.live("the atom client speaks the Api's HTTP protocol", () =>
  Effect.gen(function* () {
    const server = yield* BillingApi;

    // The request carries a different actor than the account it targets, so
    // the Api's Session guard refuses it over the wire; the atom decodes the
    // refusal into the class a caller matches, not a transport error.
    const HttpAtoms = Layer.mergeAll(
      BillingCommandsClient("http://billing.test/api/commands").pipe(
        Layer.provide(Layer.succeed(HttpClient.HttpClient, httpClient(server))),
      ),
      BillingApi.layerClientHttp("http://billing.test/api").pipe(
        Layer.provide(Layer.succeed(HttpClient.HttpClient, httpClient(server))),
        Layer.provideMerge(
          Layer.succeed(BindingCall, { headers: { "x-paykit-actor": "acct_someone_else" } }),
        ),
      ),
    );

    const billing = PaykitAtom.make({ layer: HttpAtoms });
    const registry = AtomRegistry.make();
    const trackUsage = billing.trackUsage(account);
    const unmount = registry.mount(trackUsage);
    yield* Effect.addFinalizer(() => Effect.sync(unmount));

    registry.set(trackUsage, { featureId: "messages", value: 1, idempotencyKey: "http-atom" });
    const result = yield* settled(registry, trackUsage);
    expect(AsyncResult.isFailure(result)).toBe(true);

    if (AsyncResult.isFailure(result)) {
      const error = Cause.squash(result.cause);
      expect(String(error)).toContain("Forbidden");
    }
  }).pipe(Effect.provide(World)),
);
