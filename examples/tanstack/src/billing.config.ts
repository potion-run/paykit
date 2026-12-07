import { Paykit } from "@potion.run/paykit";
import { type BillingStackProps } from "@potion.run/paykit/Deploy";
import { tanstackCatalog } from "./catalog.ts";

/** `Manual` sells through an invoice; a declaration of its own, not a positional read. */
export const Provider = Paykit.ManualProvider;

/** A fresh manual provider for every world build. */
export const ProviderLive = Paykit.manualLayer();

/**
 * The one declaration every surface reads: the deploy, the Worker and the
 * server-side plan join. The catalog is plain data; the provider and the store
 * are the deployment's choices.
 */
export const billing = {
  catalog: tanstackCatalog,
  money: [Provider],
  store: Paykit.DurableObjectStore(),
} satisfies BillingStackProps;
