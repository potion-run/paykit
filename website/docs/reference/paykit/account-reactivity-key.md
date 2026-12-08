---
title: "accountReactivityKey"
description: "The key every query for one account registers, so one mutation refreshes them all."
---

> **Source:** [`packages/paykit/src/AtomKeys.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/AtomKeys.ts#L3)
> **Kind:** Primitive

The key every query for one account registers, so one mutation refreshes them
all. Shared by the tenant and the operator Atom clients, so a console and the
page it supervises invalidate the same family.
