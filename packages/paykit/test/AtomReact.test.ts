import { describe, expect, it } from "@alchemy.run/test";
// The React entry is two hooks over `@effect/atom-react` and one pure view, so
// the cases run both halves: `viewOf` over the three `AsyncResult` states, and
// a server render of each hook — the contract a streamed page relies on is that
// a query renders its server value and a command's setter exists, without a
// browser and without a registry the caller built.
import { RegistryProvider } from "@effect/atom-react";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import type { BillingMutation, BillingQuery } from "../src/Atom.ts";
import { useCommand, useQuery, viewOf } from "../src/AtomReact.ts";

const render = (element: ReactElement): string =>
  renderToString(createElement(RegistryProvider, null, element));

describe("the query view", () => {
  it("reads a success as its value", () => {
    expect(viewOf(AsyncResult.success(41))).toEqual({ data: 41, message: null, waiting: false });
  });

  it("reads a failure as one line", () => {
    const view = viewOf(AsyncResult.failure(Cause.fail(new Error("the Api is down"))));

    expect(view.data).toBeNull();
    expect(view.message).toBe("the Api is down");
  });

  it("names a rejection that carries no message", () => {
    const view = viewOf(AsyncResult.failure(Cause.fail({ _tag: "Unauthenticated" })));

    expect(view.message).toBe('{"_tag":"Unauthenticated"}');
  });

  it("keeps the value it has while a refresh waits", () => {
    expect(viewOf(AsyncResult.success(41, { waiting: true }))).toEqual({
      data: 41,
      message: null,
      waiting: true,
    });
  });
});

describe("the hooks under a server render", () => {
  it("renders a query's server value", () => {
    const query: BillingQuery<number> = Atom.withServerValueInitial(
      Atom.make(AsyncResult.initial<number | null>()),
    );

    const Probe = () => {
      const view = useQuery(query);

      return createElement(
        "span",
        null,
        `${String(view.data)}/${String(view.message)}/${String(view.waiting)}/${typeof view.refresh}`,
      );
    };

    expect(render(createElement(Probe))).toContain("null/null/true/function");
  });

  it("hands out a setter without the caller choosing a mode", () => {
    const mutation: BillingMutation<number, number, string> = Atom.fn((value: number) =>
      Effect.succeed(value * 2),
    );

    const Probe = () => {
      const settle = useCommand(mutation);

      return createElement("span", null, typeof settle);
    };

    expect(render(createElement(Probe))).toContain("function");
  });
});
