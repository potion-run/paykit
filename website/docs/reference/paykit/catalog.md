---
title: "Catalog"
description: "Exports `CatalogOf`, `PlanIdOf`, `FeatureIdOf`, `defineCatalog`, `catalogProblems`, `defaultPlanOf`, `planVersionOf`."
---

> **Source:** [`packages/paykit/src/Catalog.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/Catalog.ts#L87)

## CatalogOf

> **Kind:** Primitive

A catalog declaration with its literal ids kept. It is a type view of the
value an author writes, not the decoded `Catalog`: an `as const` catalog
keeps `"pro"` and `"messages"` here where a decoded one has branded
strings.

### Reading a catalog's literals

```typescript
const catalog = {
  features: [messages],
  plans: [free, pro],
} as const satisfies CatalogInput;

type Plans = CatalogOf<typeof catalog>["tiers"];
type Features = CatalogOf<typeof catalog>["features"];
```

## PlanIdOf

> **Kind:** Primitive

Every plan id a catalog declaration states, as a union: `"free" | "pro"` for
an `as const` catalog whose plans carry those ids. It is the type a plan
selector, a CLI flag or a checkout endpoint can take instead of a hand-kept
string list.

### Typing a plan selector

```typescript
const catalog = {
  features: [messages],
  plans: [free, pro],
} as const satisfies CatalogInput;

type PlanId = PlanIdOf<typeof catalog>; // "free" | "pro"
const current = (id: PlanId) => planOf(catalog, id);
```

## FeatureIdOf

> **Kind:** Primitive

Every feature id a catalog declaration states, as a union: `"messages" |
"ai"` for an `as const` catalog that declares both. It is the same literal
view `PlanIdOf` gives plans, for the other half of the catalog.

### Typing a feature selector

```typescript
const catalog = {
  features: [messages, ai],
  plans: [free, pro],
} as const satisfies CatalogInput;

type FeatureId = FeatureIdOf<typeof catalog>; // "messages" | "ai"
```

## defineCatalog

> **Kind:** Primitive

Validate a catalog: the schema first, then the references the schema cannot
see — duplicate declarations, a grant with no declared feature, a tier that
grants nothing, an unlimited allowance that claims an overage, a flag that
was given a count, a carry that cannot happen, a cap where nothing is billed,
bands that do not form a ladder, and a variant whose base does not exist.
Provider ids never appear here, so the same catalog runs on every provider.

A failure is the first problem in declaration order. `catalogProblems` is the
same rules read to the end, for a tool that wants every mistake at once.

### Validating a catalog

```typescript
const messages = feature({ id: "messages", name: "Messages" });

const free = tier({
  id: "free",
  grants: [allowance(messages, { included: 100 })],
});
const pro = tier({
  id: "pro",
  price: { amount: 1900, currency: "usd", interval: "month" },
  grants: [allowance(messages, { included: 2_000, overage: "bill" })],
});

const result = defineCatalog({ features: [messages], tiers: [free, pro] });
```

## catalogProblems

> **Kind:** Primitive

Every rule a declaration breaks, in the order a deploy reports them, so one
run tells a catalog author all of it instead of the first mistake per deploy.

The schema and a variant's base are the two refusals reported alone: an
unresolved plan makes every later rule a guess.

### Reading a catalog's problems

```typescript
const problems = catalogProblems({
  features: [messages],
  tiers: [
    plan({ id: "free", grants: [planItem(messages, { included: "unlimited", overage: "bill" })] }),
    plan({ id: "free", grants: [] }),
  ],
});

for (const problem of problems) console.log(problem.message);
// Plan 'free' is declared twice
// Plan 'free' gives 'messages' an unlimited allowance and an overage; ...
// Plan 'free' grants no features, so it could never activate
```

## defaultPlanOf

> **Kind:** Primitive

The plan an account gets when it has none: the first plan marked
`isDefault`. A catalog may state one default per group; the first one in the
catalog's order is the enrolment plan, because an account joins one group.

`null` is a deployment where every plan is explicit: a new account stays
unsubscribed until a caller names the plan it buys.

### Finding the plan a sign-up lands on

```typescript
const plan = Paykit.defaultPlanOf(catalog);
if (plan !== null) yield* (yield* Paykit.Subscribe(account))({ tier: plan.id });
```

## planVersionOf

> **Kind:** Primitive

The generation of a plan's terms the catalog currently sells, or `null` when
the catalog has no such plan. A standing keeps the generation it was sold at,
so this is the version the next move buys, not the one already in force
(ADR 0047).

### Reading the generation a move would buy

```typescript
planVersionOf(catalog, "pro"); // 2
```
