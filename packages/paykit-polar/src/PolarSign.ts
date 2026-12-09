import * as Clock from "effect/Clock";
import { Mac } from "effect/crypto";
import * as Effect from "effect/Effect";
import { Base64 } from "effect/encoding";
import * as Redacted from "effect/Redacted";
import type { PolarWebhookRequest } from "./Webhooks.ts";
import { HMAC, keysOf } from "./Webhooks.ts";

/**
 * Sign a delivery the way Polar does, for a test that wants a valid request.
 *
 * The verifier accepts two key derivations — the Standard Webhooks one after
 * `whsec_` and the legacy UTF-8 one — so a test that builds the HMAC itself can
 * pass while the decoder has moved on. This signs with the same key the decoder
 * tries first, over the same `${id}.${timestamp}.${body}` string, so a red test
 * means the request is wrong rather than the hand-rolled fixture.
 *
 * `timestamp` is optional for a test that pins the clock; omitted, it is the
 * current second, which is what a live delivery carries.
 *
 * ### Signing a delivery a test can post
 * **Example:** A checkout that upgrades the account
 * ```typescript
 * const request = yield* Polar.signWebhook({
 *   secret: "whsec_…",
 *   id: "wh_upgrade_1",
 *   body: JSON.stringify(payload),
 * });
 *
 * yield* billing.handlePolarWebhook(request);
 * ```
 *
 * @primitive
 * @product Polar
 */
export const polarSignWebhook = (props: {
  readonly secret: Redacted.Redacted<string> | string;
  readonly id: string;
  readonly body: string;
  readonly timestamp?: number;
}): Effect.Effect<PolarWebhookRequest> =>
  Effect.gen(function* () {
    const secret = Redacted.isRedacted(props.secret) ? Redacted.value(props.secret) : props.secret;
    const timestamp = props.timestamp ?? Math.floor((yield* Clock.currentTimeMillis) / 1000);
    const mac = yield* Mac.Mac;
    const key = yield* Mac.key(Mac.hmacSha256, keysOf(secret)[0]!);
    const signed = new TextEncoder().encode(`${props.id}.${timestamp}.${props.body}`);
    const tag = yield* mac.sign(key, signed);

    return {
      body: props.body,
      headers: {
        "webhook-id": props.id,
        "webhook-timestamp": String(timestamp),
        "webhook-signature": `v1,${Base64.encode(tag)}`,
      },
    };
  }).pipe(
    // A runtime without WebCrypto cannot sign anything; that is a defect in the
    // test host, not a verdict on the delivery.
    Effect.catchTag("CryptoError", (cause) => Effect.die(cause)),
    Effect.provide(HMAC),
  );
