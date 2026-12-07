import { Paykit } from "@potion.run/paykit";
import { type BillingStackProps } from "@potion.run/paykit/Deploy";
import { billingCatalog } from "./catalog.ts";

/**
 * `Manual` sells through an invoice, so the example needs no provider key. The
 * tag is the declaration the deploy validates; the layer is the runtime the
 * world is provided.
 */
export const Provider = Paykit.ManualProvider;

/** A fresh manual provider for every world build. */
export const ProviderLive = Paykit.manualLayer();

/**
 * The one declaration the deploy, the Worker and the test read. `MemoryStore`
 * means the model runs with no database at all: a process restart is a fresh
 * ledger, which is exactly what a quickstart wants and what a deployment must
 * not keep.
 */
export const billing = {
  catalog: billingCatalog,
  money: [Provider],
  store: Paykit.MemoryStore(),
} satisfies BillingStackProps;
