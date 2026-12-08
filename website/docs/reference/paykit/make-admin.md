---
title: "makeAdmin"
description: "The operator surface as Effect atoms: the two guarded views, and every admin command as a mutation."
---

> **Source:** [`packages/paykit/src/AtomAdmin.ts`](https://github.com/potion-run/paykit/blob/main/packages/paykit/src/AtomAdmin.ts#L208)
> **Kind:** Primitive · **Product:** Console

The operator surface as Effect atoms: the two guarded views, and every admin
command as a mutation. `makeAdmin` mirrors `PaykitAtom.make` — one runtime
over the transport, one atom family per account, and a successful command
invalidating the account's reactivity key so the views refresh themselves.

The console's caller comes from `BindingCall`, which a console backend
provides from its own operator session; a same-origin browser sends only its
cookie. The tenant surface is `@potion.run/paykit/Atom`; this module is that
Api's operator sibling, and the admin Api's `Admin` guard is what keeps a
tenant session out.

## A console panel over the admin Api

```typescript
import { makeAdmin } from "@potion.run/paykit/Atom/Admin";
import { RegistryProvider, useAtomValue } from "@effect/atom-react";

export const ops = makeAdmin({ url: "/admin/billing" });

function Account({ account }: Readonly<{ account: string }>) {
  const view = useAtomValue(ops.entitlements(account));
  const grant = useAtomSet(ops.grantCredits(account), { mode: "promise" });

  return (
    <button onClick={() => grant({ amount: 250, dedupeKey: crypto.randomUUID() })}>
      {view._tag === "Success" ? view.value?.credits : "…"} credits
    </button>
  );
}
```
