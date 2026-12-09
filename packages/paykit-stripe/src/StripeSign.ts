import * as Clock from "effect/Clock";
import { Mac, SecureRandom } from "effect/crypto";
import * as Effect from "effect/Effect";
import { Hex } from "effect/encoding";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";
import type { StripeWebhookRequest } from "./Webhooks.ts";

/**
 * The WebCrypto HMAC a Worker runs. Signing is the only op used, so the layer
 * is built once here and provided at the one signature.
 */
const HMAC = Mac.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto));

/**
 * Sign a delivery the way Stripe does, for a test that wants a valid request.
 *
 * Stripe's scheme is not Standard Webhooks: the `Stripe-Signature` header is
 * `t=<epoch seconds>` beside one or more `v1=<hex>` entries, the signed string
 * is `${timestamp}.${body}`, and the key is the UTF-8 bytes of the endpoint's
 * secret with no prefix stripped. This signs exactly that, so a hand-rolled
 * fixture cannot pass while the decoder has moved on.
 *
 * The event id is not part of the signature — Stripe carries it inside the body
 * it signs, so the body is the caller's and this function never rewrites it.
 *
 * `timestamp` is optional for a test that pins the clock, in epoch seconds
 * because that is what the header carries. Omitted, it is the current second,
 * which is what a live delivery carries; the decoder's default tolerance is
 * five minutes either side. A fractional instant is floored, because the
 * header has no room for one and the verifier reads a whole number.
 *
 * ### Signing a delivery a test can post
 * **Example:** A checkout that upgrades the account
 * ```typescript
 * const request = yield* Stripe.signWebhook({
 *   secret: "whsec_…",
 *   body: JSON.stringify({ id: "evt_upgrade_1", type: "checkout.session.completed", data }),
 * });
 *
 * // The same request a route hands the decoder, so this one is accepted.
 * const translated = yield* stripeWebhook({ secret, tiers })(request);
 * if (Option.isSome(translated)) yield* handleWebhook(translated.value);
 * ```
 *
 * @primitive
 * @product Stripe
 */
export const stripeSignWebhook = (props: {
  /** The endpoint's signing secret: the same secret the decoder verifies with. */
  readonly secret: Redacted.Redacted<string> | string;
  /** The exact body the delivery carries. The signature covers it byte for byte. */
  readonly body: string;
  /** Epoch seconds to sign at, floored to the second. Omitted, it is the current second. */
  readonly timestamp?: number;
}): Effect.Effect<StripeWebhookRequest> =>
  Effect.gen(function* () {
    const secret = Redacted.isRedacted(props.secret) ? Redacted.value(props.secret) : props.secret;
    const timestamp = Math.floor(props.timestamp ?? (yield* Clock.currentTimeMillis) / 1000);
    const mac = yield* Mac.Mac;
    const key = yield* Mac.key(Mac.hmacSha256, new TextEncoder().encode(secret));
    const tag = yield* mac.sign(key, new TextEncoder().encode(`${timestamp}.${props.body}`));

    return {
      body: props.body,
      headers: {
        // Stripe's own order, `t` first: a `v1` the header lists beside it is
        // what the decoder compares, and the timestamp is what its tolerance
        // reads.
        "stripe-signature": `t=${timestamp},v1=${Hex.encode(tag)}`,
      },
    };
  }).pipe(
    // A runtime without WebCrypto cannot sign anything; that is a defect in the
    // test host, not a verdict on the delivery.
    Effect.catchTag("CryptoError", (cause) => Effect.die(cause)),
    Effect.provide(HMAC),
  );
