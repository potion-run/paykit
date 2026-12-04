import * as Effect from "effect/Effect";
import { defineMoneyProvider, type MoneyProvider } from "./Payments.ts";

/**
 * The honest first provider: an invoice payable by transfer or cash. It has
 * no hosted checkout and no portal, so asking for one is a typed
 * `ProviderCapabilityMissing`, never a silent no-op.
 *
 * The two operations it implements are the two capabilities it declares; every
 * other operation is absent, so `defineMoneyProvider` answers it by name.
 */
export const PaymentsManual = (): MoneyProvider<"manual"> => {
  let sequence = 0;
  const invoiceFor = new Map<string, string>();
  const refundFor = new Map<string, string>();

  return defineMoneyProvider({
    name: "manual",
    kind: "manual",
    operations: {
      createInvoice: ({ commandId }) =>
        Effect.sync(() => {
          // A manual invoice is inferred from a transfer: the same command id
          // must resolve to the invoice it already produced.
          const previous = commandId === undefined ? undefined : invoiceFor.get(commandId);

          if (previous !== undefined) return { invoiceId: previous };
          const invoiceId = `manual_invoice_${++sequence}`;

          if (commandId !== undefined) invoiceFor.set(commandId, invoiceId);

          return { invoiceId };
        }),
      refund: ({ commandId }) =>
        Effect.sync(() => {
          // A manual refund is a transfer back: the same dedupe key must answer
          // the refund it already recorded.
          const previous = commandId === undefined ? undefined : refundFor.get(commandId);

          if (previous !== undefined) return { refundId: previous };
          const refundId = `manual_refund_${++sequence}`;

          if (commandId !== undefined) refundFor.set(commandId, refundId);

          return { refundId };
        }),
    },
  });
};
