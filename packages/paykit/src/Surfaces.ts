import * as DomainAi from "@alchemy.run/domain/Ai";
import * as DomainCli from "@alchemy.run/domain/Cli";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { ACTOR_HEADER, KIND_HEADER } from "./Auth/FromHeaders.ts";
import { BillingAdminApi } from "./BillingAdminApi.api.ts";
import { BillingApi } from "./BillingApi.api.ts";

/**
 * The tenant calls an agent may reach: every command the Api serves, the two
 * guarded reads, and the account stream's one-shot read. A surface exposes
 * nothing by default, so a command added to the Api never reaches an agent by
 * accident — it is listed here on purpose.
 */
const TENANT_CALLS = [
  "StartTrial",
  "Subscribe",
  "TrackUsage",
  "SetBillingControls",
  "CreateCustomer",
  "AttachEntity",
  "UpdateEntity",
  "ArchiveEntity",
  "TransferBalance",
  "Hold",
  "GrantBalance",
  "SetQuantity",
  "SetUsage",
  "SettleHold",
  "ReleaseHold",
  "ConsumeCredits",
  "CancelImmediately",
  "ChangeTier",
  "ScheduleTierChange",
  "WithdrawTierChange",
  "ScheduleCancellation",
  "CancelGroup",
  "UncancelGroup",
  "Resume",
  "Entitlements.get",
  "BillingState.get",
  "AccountEvents.peek",
] as const satisfies ReadonlyArray<DomainAi.Exposable<typeof BillingApi>>;

/** The ops calls an operator's agent may reach: every admin command and read. */
const ADMIN_CALLS = [
  "GrantCredits",
  "ExtendTrial",
  "EnterGrace",
  "Recover",
  "Expire",
  "RecordPayment",
  "RecordPaymentFailure",
  "ReverseRefund",
  "ScheduleCancellation",
  "Resume",
  "ChangeTier",
  "ScheduleTierChange",
  "WithdrawTierChange",
  "Entitlements.get",
  "BillingState.get",
  "AccountEvents.peek",
] as const satisfies ReadonlyArray<DomainAi.Exposable<typeof BillingAdminApi>>;

/**
 * The surfaces an Api projects onto, without a second declaration.
 *
 * This module is a separate entry point (`@potion.run/paykit/Surfaces`)
 * because it loads `effect/ai` and `effect/cli`. An app that serves only HTTP
 * never imports it, and never pays for them.
 *
 * An Api is the unit of authorization: `toMcp` runs every tool call through
 * the Api's own middleware, using the MCP request's headers, so the tenant MCP
 * server authenticates exactly as the tenant HTTP surface does. Serve the two
 * Apis at two paths; never merge them.
 *
 * ### Serving tools to an agent
 * **Example:** A Worker with a tenant API and an MCP server for it
 * ```typescript
 * import { McpProtocol, McpServer } from "effect/ai";
 * import * as HttpRouter from "effect/http/HttpRouter";
 * import { BillingMcp } from "@potion.run/paykit/Surfaces";
 * import { BillingLive } from "./Billing.ts";
 *
 * const Mcp = BillingMcp.pipe(
 *   Layer.provide(
 *     McpServer.layerHttp({ name: "billing", version: "1.0.0", path: "/mcp", protocols: [McpProtocol.v2025_11_25] }),
 *   ),
 *   Layer.provide(BillingLive),
 * );
 *
 * export const { handler } = HttpRouter.toWebHandler(Mcp);
 * ```
 *
 * @layer
 */
export const BillingMcp = DomainAi.toMcp(BillingApi, { expose: TENANT_CALLS });

/** The same, for the ops console's agent: one tool per admin command and read. */
export const BillingAdminMcp = DomainAi.toMcp(BillingAdminApi, { expose: ADMIN_CALLS });

/** The tenant Api's tools, for an in-app agent that runs in the same Worker. */
export const BillingToolkit = DomainAi.toToolkit(BillingApi, { expose: TENANT_CALLS });

/** The ops Api's tools. */
export const BillingAdminToolkit = DomainAi.toToolkit(BillingAdminApi, { expose: ADMIN_CALLS });

/** A JSON Schema, as an MCP server or an agent host describes a tool. */
export type BillingJsonSchema = { readonly [key: string]: unknown } | boolean;

/** One tool an agent host may call, as the toolkit registers it. */
export interface BillingTool {
  /** The tool name a model calls, e.g. `BillingApi_TrackUsage_send`. */
  readonly name: string;
  /** What the tool does, as the Api's annotation states it. */
  readonly description?: string;
  /** The tool's parameters, as JSON Schema (draft 2020-12). */
  readonly parameters: BillingJsonSchema;
  /** What a successful call returns, as JSON Schema. */
  readonly success: BillingJsonSchema;
}

/** One schema as JSON Schema, with the definitions a `$ref` needs. */
const jsonSchemaOf = (schema: Schema.Top): BillingJsonSchema => {
  const document = Schema.toJsonSchemaDocument(schema);

  return Object.keys(document.definitions).length === 0
    ? document.schema
    : { ...document.schema, $defs: document.definitions };
};

/** The tools a toolkit registers, by the names a model calls. */
const toolsOf = (toolkit: {
  readonly tools: Record<
    string,
    {
      readonly name: string;
      readonly description?: string;
      readonly parametersSchema: Schema.Top;
      readonly successSchema: Schema.Top;
    }
  >;
}): ReadonlyArray<BillingTool> =>
  Object.values(toolkit.tools).map(({ name, description, parametersSchema, successSchema }) => ({
    name,
    ...(description === undefined ? {} : { description }),
    parameters: jsonSchemaOf(parametersSchema),
    success: jsonSchemaOf(successSchema),
  }));

/**
 * The tenant toolkit's tools, for an agent host that lists before it calls:
 * each one's parameters and success as JSON Schema, so a host that does not
 * speak MCP can still validate a call.
 *
 * `paykit tools --json` prints this and the operator manifest, so a host that
 * does not speak MCP can still discover the surface without reading source.
 *
 * ### Listing the tenant tools
 * **Example:** What `paykit tools --json` prints
 * ```json
 * { "tenant": [{ "name": "BillingApi_TrackUsage_send", "description": "..." }], "admin": [] }
 * ```
 *
 * @primitive
 */
export const BillingManifest = toolsOf(BillingToolkit.toolkit);

/** The operator toolkit's tools, the other half of `paykit tools --json`. */
export const BillingAdminManifest = toolsOf(BillingAdminToolkit.toolkit);

/** The calls the derived CLI serves. `ChangeTier` and `ScheduleTierChange` are not
 * here: their input carries plan terms the command line cannot express, and
 * `DomainCli.toCli` drops every subcommand when one call cannot render — an
 * empty CLI rather than a missing one. A plan move goes through the Api or the
 * MCP surface until the CLI can take those terms. */
const CLI_CALLS = ADMIN_CALLS.filter(
  (call) => call !== "ChangeTier" && call !== "ScheduleTierChange",
);

/**
 * `paykit` on the command line, one subcommand per thing the ops Api serves,
 * talking to a deployed Api over its HTTP protocol.
 *
 * The session comes from the environment, read once per call: `PAYKIT_ACTOR`
 * names the operator, `PAYKIT_KIND` its actor kind (an admin unless stated),
 * and `PAYKIT_TOKEN` sends `Authorization: Bearer` when a deployment checks
 * one. The headers are the development guard's; a deployment with its own
 * session passes `headers` to `DomainCli.toCli` instead.
 *
 * `@potion.run/paykit/Cli` runs this command for the `paykit` binary, so a
 * terminal reaches the ops Api and `migrate`/`doctor` through one executable.
 *
 * A plan move is not on the command line. `ChangeTier` and `ScheduleTierChange`
 * carry the plan terms the command expands with, which a flag set cannot
 * express, and `DomainCli.toCli` drops every subcommand when one call cannot
 * render — so the CLI serves the other fourteen and a plan move goes through
 * the Api or the MCP surface.
 *
 * ### Running an operator command
 * **Example:** Grant credit from a terminal
 * ```sh
 * PAYKIT_URL=https://billing.example.com/api \
 * PAYKIT_ACTOR=ops_1 PAYKIT_KIND=admin \
 *   paykit grant-credits acct_123 --amount 250
 * ```
 */
export const BillingCli = DomainCli.toCli(BillingAdminApi, {
  name: "paykit",
  description: "Operate a paykit deployment.",
  expose: CLI_CALLS,
  headers: Effect.gen(function* () {
    const actor = yield* Config.String("PAYKIT_ACTOR");
    const kind = yield* Config.String("PAYKIT_KIND").pipe(Config.withDefault("admin"));
    const token = yield* Config.Redacted("PAYKIT_TOKEN").pipe(Config.option);

    return {
      [ACTOR_HEADER]: actor,
      [KIND_HEADER]: kind,
      ...(token._tag === "None" ? {} : { authorization: `Bearer ${Redacted.value(token.value)}` }),
    };
  }),
});
