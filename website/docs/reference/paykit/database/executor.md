---
title: "Executor"
description: "A billing database over an executor the host already opened."
---

> **Source:** [`packages/paykit/src/Database/Executor.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/Database/Executor.ts#L18)
> **Kind:** Layer · **Provides:** `paykit/Database`

A billing database over an executor the host already opened.

The target layers (`D1`, `Postgres`, `Sqlite`, `MySQL`, `Drizzle`) each own
a connection source. This one takes the executor itself, which is what a test
has — a migrated SQLite or D1-shaped handle — and what a host that already
owns a pool can pass without opening a second one.

`runtime` is the executor every time; it is not acquired or closed by the
layer. The caller owns the executor's lifetime, exactly as it did before the
layer existed.

## A world over a test's executor

```ts
const World = Paykit.world({
  ...billing,
  database: Executor(sql),
  guards: InsecureDevGuards,
});
```
