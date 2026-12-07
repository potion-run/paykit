import type { RuntimeContext } from "alchemy/RuntimeContext";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { atModel } from "./HostRuntime.ts";
import {
  Payments,
  type MoneyProvider,
  type PaymentCapability,
  type PaymentError,
  type PaymentOperation,
  type PaymentsService,
} from "./Payments.ts";

/** One check the port's contract states, in the form a test name reads. */
export interface ConformanceCase {
  /** What the case proves. */
  readonly name: string;
  /**
   * The check, run against one provider's layer. It fails with
   * `ConformanceFailed` on the first disagreement, so a runner maps the error
   * to a failing test without decoding a provider's own error type.
   */
  readonly run: Effect.Effect<void, ConformanceFailed>;
}

/**
 * A provider disagreed with the port's contract. Carries the case and the
 * provider so a failure says which implementation and which promise broke,
 * never only that a test failed.
 */
export class ConformanceFailed extends Schema.TaggedError<ConformanceFailed>()(
  "ConformanceFailed",
  {
    /** The provider's name, from its `MoneyProvider`. */
    provider: Schema.String,
    /** The case that failed, as its test name reads. */
    case: Schema.String,
    /** What disagreed, with what the provider answered. */
    message: Schema.String,
  },
) {}

/** The account, tier and features the cases name. A provider under test maps them. */
const ACCOUNT = "conformance";

/** The one tier every case sells. A provider under test maps it. */
const TIER = "pro";

/** The feature a usage report bills. A provider that declares `usage` maps it. */
const USAGE_FEATURE = "messages";

/** The feature a quantity needs. A provider that declares `quantity` maps it. */
const SEAT_FEATURE = "seats";

/** One operation's answer: its value, or the port's error. */
type Answer<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly error: PaymentError };

/** Run a port operation and keep its answer, so a case can judge either side. */
const answer = <A>(effect: Effect.Effect<A, PaymentError>): Effect.Effect<Answer<A>> =>
  effect.pipe(
    Effect.map((value) => ({ ok: true as const, value })),
    Effect.catch((error) => Effect.succeed({ ok: false as const, error })),
  );

/** A provider's own error, in the one line a case reports. */
const said = (error: PaymentError): string =>
  error._tag === "ProviderCapabilityMissing"
    ? `ProviderCapabilityMissing(${error.provider}, ${error.op})`
    : `PaymentDeclined(${error.code}: ${error.message})`;

/** Judge one case: a false condition fails with the provider and the case named. */
const expects =
  (provider: MoneyProvider, name: string) =>
  (condition: boolean, message: string): Effect.Effect<void, ConformanceFailed> =>
    condition
      ? Effect.void
      : Effect.fail(new ConformanceFailed({ provider: provider.name, case: name, message }));

/** The error a declared operation's own failure becomes: a conformance failure. */
const conforms =
  (provider: MoneyProvider, name: string) =>
  <A>(effect: Effect.Effect<A, PaymentError>): Effect.Effect<A, ConformanceFailed> =>
    effect.pipe(
      Effect.mapError(
        (error) =>
          new ConformanceFailed({
            provider: provider.name,
            case: name,
            message: `the operation failed: ${said(error)}`,
          }),
      ),
    );

/** A case that is the same shape for every operation: answers, or refuses as declared. */
const declared = <A>(options: {
  readonly provider: MoneyProvider;
  readonly name: string;
  /** The capability whose presence decides which answer is expected. */
  readonly capability: PaymentCapability;
  /** The port operation a refusal must name. */
  readonly operation: PaymentOperation;
  /** The call to make, with the provider's services in hand. */
  readonly run: (payments: PaymentsService) => Effect.Effect<A, PaymentError, RuntimeContext>;
  /** Whether an answer is a real one, not an empty string or a zero id. */
  readonly accepts: (value: A) => boolean;
}): ConformanceCase => ({
  name: options.name,
  run: Effect.gen(function* () {
    const expect = expects(options.provider, options.name);

    const result = yield* answer(
      atModel(
        Effect.flatMap(Payments, options.run).pipe(Effect.provide(options.provider.payments)),
      ),
    );

    if (!options.provider.capabilities.has(options.capability)) {
      yield* expect(
        !result.ok,
        `a provider that does not declare ${options.capability} must refuse ${options.operation}`,
      );

      if (result.ok) return;

      yield* expect(
        result.error._tag === "ProviderCapabilityMissing" &&
          result.error.provider === options.provider.name &&
          result.error.op === options.operation,
        `the refusal must name the provider and the operation, got ${said(result.error)}`,
      );

      return;
    }

    yield* expect(
      result.ok,
      `a provider that declares ${options.capability} must answer ${options.operation}`,
    );

    if (!result.ok) return;

    yield* expect(
      options.accepts(result.value),
      `${options.operation} answered nothing a caller can use`,
    );
  }),
});

/**
 * The `Payments` port's contract, as cases any runner can run against one
 * provider.
 *
 * The suite is a value, not a test file: a vendor package runs it from its own
 * tests, so the definition of the port stays one suite even though each
 * provider's adapter lives with its vendor. A case asserts an operation answers
 * when its capability is declared and refuses with `ProviderCapabilityMissing`
 * naming the provider and the op when it is not, and that an idempotency key
 * answers the same object when it is repeated.
 *
 * A provider under test maps the tier `pro` and, when it declares `usage` or
 * `quantity`, the features `messages` and `seats`. A provider that declares
 * neither is exercised without them: the suite asks for exactly what the
 * provider says it can do, and a refusal is a pass when the capability is
 * absent.
 *
 * ### Running the port's contract against a provider
 * **Example:** One test per case, in the provider's own package
 * ```ts
 * import { paymentsConformance } from "@potion.run/paykit";
 *
 * for (const check of paymentsConformance(provider)) {
 *   it.effect(check.name, () => check.run);
 * }
 * ```
 *
 * @primitive
 */
export const paymentsConformance = (provider: MoneyProvider): ReadonlyArray<ConformanceCase> => {
  const name = "declares a purchase path";

  return [
    {
      name,
      run: expects(provider, name)(
        provider.capabilities.has("checkout") || provider.capabilities.has("invoice"),
        "a provider must declare `checkout` or `invoice`, or it cannot sell a priced tier",
      ),
    },
    declared({
      provider,
      name: "createCheckout answers as declared",
      capability: "checkout",
      operation: "createCheckout",
      run: (payments) =>
        payments.createCheckout({ account: ACCOUNT, tier: TIER, kind: "subscription" }),
      accepts: (value) => value.url.length > 0,
    }),
    declared({
      provider,
      name: "createInvoice answers as declared",
      capability: "invoice",
      operation: "createInvoice",
      run: (payments) =>
        payments.createInvoice({ account: ACCOUNT, amount: 1900, currency: "usd" }),
      accepts: (value) => value.invoiceId.length > 0,
    }),
    {
      name: "an invoice command id is the same invoice",
      run: Effect.gen(function* () {
        const name = "an invoice command id is the same invoice";
        const expect = expects(provider, name);

        if (!provider.capabilities.has("invoice")) return;

        const payments = yield* Payments;

        const request = {
          account: ACCOUNT,
          amount: 1900,
          currency: "usd",
          commandId: "conformance:invoice",
        } as const;

        const first = yield* conforms(provider, name)(atModel(payments.createInvoice(request)));
        const second = yield* conforms(provider, name)(atModel(payments.createInvoice(request)));

        yield* expect(
          second.invoiceId === first.invoiceId,
          "a retried invoice must answer the invoice it already opened",
        );
      }).pipe(Effect.provide(provider.payments)),
    },
    declared({
      provider,
      name: "charge answers as declared",
      capability: "charge",
      operation: "charge",
      run: (payments) => payments.charge({ account: ACCOUNT, amount: 1900, currency: "usd" }),
      accepts: (value) => value.chargeId.length > 0,
    }),
    {
      name: "a charge command id is the same charge",
      run: Effect.gen(function* () {
        const name = "a charge command id is the same charge";
        const expect = expects(provider, name);

        if (!provider.capabilities.has("charge")) return;

        const payments = yield* Payments;

        const request = {
          account: ACCOUNT,
          amount: 1900,
          currency: "usd",
          commandId: "conformance:charge",
        } as const;

        const first = yield* conforms(provider, name)(atModel(payments.charge(request)));
        const second = yield* conforms(provider, name)(atModel(payments.charge(request)));

        yield* expect(
          second.chargeId === first.chargeId,
          "a retried charge must answer the charge it already took",
        );
      }).pipe(Effect.provide(provider.payments)),
    },
    declared({
      provider,
      name: "refund answers as declared",
      capability: "refund",
      operation: "refund",
      run: (payments) => payments.refund({ chargeId: "ch_conformance", amount: 100 }),
      accepts: (value) => value.refundId.length > 0,
    }),
    declared({
      provider,
      name: "reportUsage answers as declared",
      capability: "usage",
      operation: "reportUsage",
      run: (payments) =>
        payments.reportUsage({
          account: ACCOUNT,
          periodStart: DateTime.makeUnsafe("2030-01-01T00:00:00Z"),
          periodEnd: DateTime.makeUnsafe("2030-02-01T00:00:00Z"),
          lines: [
            {
              feature: USAGE_FEATURE,
              unitPrice: { amount: 2, currency: "usd" },
              quantity: 50,
            },
          ],
          commandId: "conformance:usage",
        }),
      accepts: () => true,
    }),
    declared({
      provider,
      name: "createPortal answers as declared",
      capability: "portal",
      operation: "createPortal",
      run: (payments) => payments.createPortal({ account: ACCOUNT }),
      accepts: (value) => value.url.length > 0,
    }),
    declared({
      provider,
      name: "setupPayment answers as declared",
      capability: "setup",
      operation: "setupPayment",
      run: (payments) =>
        payments.setupPayment({ account: ACCOUNT, commandId: "conformance:setup" }),
      accepts: (value) => value.url.length > 0,
    }),
    declared({
      provider,
      name: "setQuantity answers as declared",
      capability: "quantity",
      operation: "setQuantity",
      run: (payments) =>
        payments.setQuantity({
          account: ACCOUNT,
          subscription: "sub_conformance",
          tier: TIER,
          feature: SEAT_FEATURE,
          quantity: 2,
          proration: "none",
          commandId: "conformance:quantity",
        }),
      accepts: () => true,
    }),
  ];
};
